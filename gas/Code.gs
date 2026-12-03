const API_VERSION = 1;

const REGISTRATION_SHEET = 'registrations';
const SETTINGS_SHEET = 'settings';
const REGISTRATION_HEADERS = [
  '時間', '查詢碼', '狀態', '姓名', 'Email', '電話', '吉他來源', '程度', '租借占用'
];
const DEFAULT_SETTINGS = {
  capacity: '5',
  deadline: '2027-02-28T23:59:00+08:00',
  open: 'true',
  guitarRentalCapacity: '2'
};
const ACTIVE_STATUSES = ['正取', '候補'];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Run once from the bound spreadsheet to create the sheets and initial settings. */
function setup() {
  return withScriptLock_(function () {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) throw new Error('Run setup from a spreadsheet-bound Apps Script project.');
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());

    var registrations = ss.getSheetByName(REGISTRATION_SHEET);
    if (!registrations) registrations = ss.insertSheet(REGISTRATION_SHEET);
    if (registrations.getLastRow() === 0) {
      registrations.getRange(1, 1, 1, REGISTRATION_HEADERS.length).setValues([REGISTRATION_HEADERS]);
    } else if (registrations.getRange(1, 1, 1, REGISTRATION_HEADERS.length).getValues()[0].join('|') !== REGISTRATION_HEADERS.join('|')) {
      throw new Error('registrations header does not match the expected columns.');
    }
    registrations.setFrozenRows(1);

    var settings = ss.getSheetByName(SETTINGS_SHEET);
    if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
    if (settings.getLastRow() === 0) settings.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
    else if (settings.getRange(1, 1, 1, 2).getValues()[0].join('|') !== 'key|value') {
      throw new Error('settings header must be key,value.');
    }
    var rows = settings.getLastRow() > 1 ? settings.getRange(2, 1, settings.getLastRow() - 1, 2).getValues() : [];
    var present = {};
    rows.forEach(function (row) { present[String(row[0])] = true; });
    Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
      if (!present[key]) settings.appendRow([key, DEFAULT_SETTINGS[key]]);
    });
    settings.setFrozenRows(1);
    return { ok: true, apiVersion: API_VERSION };
  });
}

function doGet(e) {
  try {
    return jsonOutput_(handleInfo_());
  } catch (err) {
    return jsonOutput_(serverError_(err));
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string') {
      return jsonOutput_(failure_('INVALID', 'request'));
    }
    var body;
    try { body = JSON.parse(e.postData.contents); }
    catch (_) { return jsonOutput_(failure_('INVALID', 'request')); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonOutput_(failure_('INVALID', 'request'));

    switch (body.action) {
      case 'info': return jsonOutput_(handleInfo_());
      case 'register': return jsonOutput_(withScriptLock_(function () { return handleRegister_(body); }));
      case 'lookup': return jsonOutput_(handleLookup_(body));
      case 'cancel': return jsonOutput_(withScriptLock_(function () { return handleCancel_(body); }));
      case 'adminList': return jsonOutput_(handleAdminList_(body));
      case 'adminSet': return jsonOutput_(withScriptLock_(function () { return handleAdminSet_(body); }));
      default: return jsonOutput_(failure_('INVALID', 'action'));
    }
  } catch (err) {
    return jsonOutput_(serverError_(err));
  }
}

function handleInfo_() {
  var state = readState_();
  var active = state.entries.filter(function (entry) { return ACTIVE_STATUSES.indexOf(entry.status) !== -1; });
  var rentalCount = active.filter(function (entry) { return entry.guitarSource === '租借'; }).length;
  var now = new Date();
  var deadline = new Date(state.settings.deadline);
  var isOpen = String(state.settings.open).toLowerCase() === 'true' && !isNaN(deadline.getTime()) && now <= deadline;
  return {
    ok: true,
    apiVersion: API_VERSION,
    capacity: numberSetting_(state.settings.capacity, 5),
    accepted: active.filter(function (entry) { return entry.status === '正取'; }).length,
    waitlist: active.filter(function (entry) { return entry.status === '候補'; }).length,
    deadline: state.settings.deadline,
    open: isOpen,
    guitarRentalCapacity: numberSetting_(state.settings.guitarRentalCapacity, 2),
    guitarRentalRemaining: Math.max(0, numberSetting_(state.settings.guitarRentalCapacity, 2) - rentalCount)
  };
}

function handleRegister_(body) {
  var invalid = validateRegistration_(body);
  if (invalid) return failure_('INVALID', invalid);
  var state = readState_();
  if (!isRegistrationOpen_(state.settings)) return failure_('CLOSED');

  var email = String(body.email).trim().toLowerCase();
  if (state.entries.some(function (entry) { return entry.email.toLowerCase() === email && ACTIVE_STATUSES.indexOf(entry.status) !== -1; })) {
    return failure_('DUPLICATE');
  }
  var active = state.entries.filter(function (entry) { return ACTIVE_STATUSES.indexOf(entry.status) !== -1; });
  if (body.guitarSource === '租借') {
    var rented = active.filter(function (entry) { return entry.guitarSource === '租借'; }).length;
    if (rented >= numberSetting_(state.settings.guitarRentalCapacity, 2)) {
      return failure_('RENTAL_FULL', undefined, '租借吉他已額滿，請改選自備。');
    }
  }

  var capacity = numberSetting_(state.settings.capacity, 5);
  var status = active.length < capacity ? '正取' : '候補';
  var code = uniqueCode_(state.entries);
  var sheet = state.registrations;
  var row = [new Date(), code, status, String(body.name).trim(), email, "'" + String(body.phone).trim(), body.guitarSource, body.level, body.guitarSource === '租借' ? '是' : '否'];
  sheet.appendRow(row);
  var waitlistPosition = status === '候補' ? state.entries.filter(function (entry) { return entry.status === '候補'; }).length + 1 : null;
  return { ok: true, code: code, status: status, waitlistPosition: waitlistPosition, guitarRentalRemaining: rentalRemaining_(state, body.guitarSource) };
}

function handleLookup_(body) {
  var invalid = validateIdentity_(body);
  if (invalid) return failure_('INVALID', invalid);
  var entry = findEntry_(body.code, body.email);
  if (!entry || entry.status === '已取消') return failure_('NOT_FOUND');
  var state = readState_();
  var waitlistPosition = null;
  if (entry.status === '候補') {
    waitlistPosition = state.entries.filter(function (x) { return x.status === '候補' && x.row <= entry.row; }).length;
  }
  return {
    ok: true,
    registration: {
      code: entry.code,
      status: entry.status,
      name: maskName_(entry.name),
      guitarSource: entry.guitarSource,
      level: entry.level,
      waitlistPosition: waitlistPosition
    }
  };
}

function handleCancel_(body) {
  var invalid = validateIdentity_(body);
  if (invalid) return failure_('INVALID', invalid);
  var entry = findEntry_(body.code, body.email);
  if (!entry || entry.status === '已取消') return failure_('NOT_FOUND');
  var wasAccepted = entry.status === '正取';
  entry.sheet.getRange(entry.row, 3).setValue('已取消');
  var promoted = null;
  if (wasAccepted) {
    var next = readState_().entries.filter(function (x) { return x.status === '候補'; })[0];
    if (next) {
      next.sheet.getRange(next.row, 3).setValue('正取');
      promoted = next.code;
    }
  }
  var after = readState_();
  return { ok: true, status: '已取消', promotedCode: promoted, guitarRentalRemaining: handleInfo_().guitarRentalRemaining };
}

function handleAdminList_(body) {
  var auth = authorizeAdmin_(body.password);
  if (auth) return auth;
  var state = readState_();
  return {
    ok: true,
    registrations: state.entries.map(function (entry) {
      return { time: entry.time, code: entry.code, status: entry.status, name: entry.name, email: entry.email,
        phone: entry.phone, guitarSource: entry.guitarSource, level: entry.level, rentalOccupied: entry.rentalOccupied };
    }),
    info: handleInfo_()
  };
}

function handleAdminSet_(body) {
  var auth = authorizeAdmin_(body.password);
  if (auth) return auth;
  if (typeof body.open !== 'boolean') return failure_('INVALID', 'open');
  var settings = readState_().settingsSheet;
  setSetting_(settings, 'open', String(body.open));
  return { ok: true, open: body.open, info: handleInfo_() };
}

function validateRegistration_(body) {
  if (!validText_(body.name, 1, 80)) return 'name';
  if (!validEmail_(body.email)) return 'email';
  if (!validText_(body.phone, 5, 30) || !/^[0-9+()\- .]+$/.test(String(body.phone).trim())) return 'phone';
  if (body.consent !== true) return 'consent';
  if (body.guitarSource !== '自備' && body.guitarSource !== '租借') return 'guitarSource';
  if (body.level !== '完全沒學過' && body.level !== '會幾個和弦') return 'level';
  return null;
}

function validateIdentity_(body) {
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(String(body.code || '').toUpperCase())) return 'code';
  if (!validEmail_(body.email)) return 'email';
  return null;
}

function readState_() {
  var ss = getSpreadsheet_();
  var registrations = ss.getSheetByName(REGISTRATION_SHEET);
  var settingsSheet = ss.getSheetByName(SETTINGS_SHEET);
  if (!registrations || !settingsSheet) throw new Error('Run setup() before using the API.');
  var settings = {};
  if (settingsSheet.getLastRow() > 1) {
    settingsSheet.getRange(2, 1, settingsSheet.getLastRow() - 1, 2).getValues().forEach(function (row) {
      if (row[0] !== '') settings[String(row[0])] = String(row[1]);
    });
  }
  var entries = [];
  if (registrations.getLastRow() > 1) {
    registrations.getRange(2, 1, registrations.getLastRow() - 1, REGISTRATION_HEADERS.length).getValues().forEach(function (r, index) {
      if (!r[1]) return;
      entries.push({ row: index + 2, time: r[0], code: String(r[1]), status: String(r[2]), name: String(r[3]), email: String(r[4]),
        phone: String(r[5]).replace(/^'/, ''), guitarSource: String(r[6]), level: String(r[7]), rentalOccupied: String(r[8]), sheet: registrations });
    });
  }
  return { spreadsheet: ss, registrations: registrations, settingsSheet: settingsSheet, settings: settings, entries: entries };
}

function findEntry_(code, email) {
  var normalizedCode = String(code).toUpperCase();
  var normalizedEmail = String(email).trim().toLowerCase();
  return readState_().entries.filter(function (entry) {
    return entry.code.toUpperCase() === normalizedCode && entry.email.toLowerCase() === normalizedEmail;
  })[0] || null;
}

function getSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('Spreadsheet ID missing. Run setup() from the bound spreadsheet.');
  return active;
}

function setSetting_(sheet, key, value) {
  var last = sheet.getLastRow();
  if (last > 1) {
    var rows = sheet.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === key) { sheet.getRange(i + 2, 2).setValue(value); return; }
    }
  }
  sheet.appendRow([key, value]);
}

function authorizeAdmin_(password) {
  var saved = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!saved) return failure_('ADMIN_PASSWORD_NOT_SET');
  if (typeof password !== 'string' || !constantTimeEquals_(password, saved)) return failure_('UNAUTHORIZED');
  return null;
}

function constantTimeEquals_(a, b) {
  var mismatch = a.length ^ b.length;
  var length = Math.max(a.length, b.length);
  for (var i = 0; i < length; i++) mismatch |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return mismatch === 0;
}

function uniqueCode_(entries) {
  var used = {};
  entries.forEach(function (entry) { used[entry.code] = true; });
  for (var attempt = 0; attempt < 20; attempt++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random());
    var code = '';
    for (var i = 0; i < 8; i++) code += CODE_ALPHABET[(bytes[i] & 255) % CODE_ALPHABET.length];
    if (!used[code]) return code;
  }
  throw new Error('Could not generate a unique lookup code.');
}

function rentalRemaining_(state, newlySelected) {
  var current = state.entries.filter(function (entry) { return ACTIVE_STATUSES.indexOf(entry.status) !== -1 && entry.guitarSource === '租借'; }).length;
  if (newlySelected === '租借') current++;
  return Math.max(0, numberSetting_(state.settings.guitarRentalCapacity, 2) - current);
}

function isRegistrationOpen_(settings) {
  var deadline = new Date(settings.deadline);
  return String(settings.open).toLowerCase() === 'true' && !isNaN(deadline.getTime()) && new Date() <= deadline;
}

function numberSetting_(value, fallback) {
  var number = Number(value);
  return isFinite(number) && number >= 0 ? Math.floor(number) : fallback;
}

function validText_(value, min, max) {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
}

function validEmail_(value) {
  return typeof value === 'string' && value.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function maskName_(name) {
  var chars = Array.from(String(name));
  if (chars.length <= 1) return chars[0] || '';
  if (chars.length === 2) return chars[0] + 'Ｏ';
  return chars[0] + 'Ｏ' + chars.slice(2).join('');
}

function withScriptLock_(callback) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return callback(); }
  finally { lock.releaseLock(); }
}

function failure_(error, field, message) {
  var response = { ok: false, error: error };
  if (field) response.field = field;
  if (message) response.message = message;
  return response;
}

function serverError_(err) {
  console.error(err && err.stack ? err.stack : err);
  return failure_('SERVER');
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
