const API_VERSION = 3;

const REG_SHEET = 'registrations';
const SETTINGS_SHEET = 'settings';
const STATUS_CONFIRMED = '正取';
const STATUS_WAITLIST = '候補';
const STATUS_CANCELLED = '已取消';
const DEFAULT_SETTINGS = [
  ['capacity', '5'],
  ['deadline', '2027-02-28T23:59:00+08:00'],
  ['open', 'true'],
  ['guitarRentalLimit', '2']
];
const REG_HEADERS = [
  '時間', '查詢碼', '狀態', '姓名', 'Email', '電話',
  '吉他來源', '程度', '租借名額占用'
];

function setup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) throw new Error('請在目標 Google 試算表中開啟 Apps Script。');
    let registrations = ss.getSheetByName(REG_SHEET);
    if (!registrations) registrations = ss.insertSheet(REG_SHEET);
    if (registrations.getLastRow() === 0) {
      registrations.getRange(1, 1, 1, REG_HEADERS.length).setValues([REG_HEADERS]);
      registrations.setFrozenRows(1);
    }
    let settings = ss.getSheetByName(SETTINGS_SHEET);
    if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
    if (settings.getLastRow() === 0) {
      settings.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
      settings.getRange(2, 1, DEFAULT_SETTINGS.length, 2).setValues(DEFAULT_SETTINGS);
      settings.setFrozenRows(1);
    } else {
      const existing = readSettings_(settings);
      DEFAULT_SETTINGS.forEach(function (entry) {
        if (!Object.prototype.hasOwnProperty.call(existing, entry[0])) {
          settings.appendRow(entry);
        }
      });
    }
    return { ok: true };
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return { ok: false, error: 'SERVER' };
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  try {
    return jsonOutput_(handleInfo_());
  } catch (err) {
    return jsonOutput_(serverError_(err));
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string') {
      return jsonOutput_({ ok: false, error: 'INVALID', field: 'body' });
    }
    let payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return jsonOutput_({ ok: false, error: 'INVALID', field: 'body' });
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return jsonOutput_({ ok: false, error: 'INVALID', field: 'body' });
    }
    switch (payload.action) {
      case 'info': return jsonOutput_(handleInfo_());
      case 'register': return jsonOutput_(handleRegister_(payload));
      case 'lookup': return jsonOutput_(handleLookup_(payload));
      case 'cancel': return jsonOutput_(handleCancel_(payload));
      case 'adminList': return jsonOutput_(handleAdminList_(payload));
      case 'adminSet': return jsonOutput_(handleAdminSet_(payload));
      default: return jsonOutput_({ ok: false, error: 'INVALID', field: 'action' });
    }
  } catch (err) {
    return jsonOutput_(serverError_(err));
  }
}

function handleInfo_() {
  const settings = getSettings_();
  const rows = getRegistrationRows_();
  const active = rows.filter(isActive_);
  const confirmed = active.filter(function (row) { return row.status === STATUS_CONFIRMED; }).length;
  const waiting = active.filter(function (row) { return row.status === STATUS_WAITLIST; }).length;
  const rentalLimit = positiveInt_(settings.guitarRentalLimit, 2);
  const rentalCount = active.filter(function (row) { return row.guitarSource === '租借'; }).length;
  const deadline = String(settings.deadline || '');
  const deadlineMs = Date.parse(deadline);
  const openSetting = String(settings.open).toLowerCase() === 'true';
  const isOpen = openSetting && !isNaN(deadlineMs) && Date.now() <= deadlineMs;
  return {
    ok: true,
    apiVersion: API_VERSION,
    capacity: positiveInt_(settings.capacity, 5),
    confirmedCount: confirmed,
    waitlistCount: waiting,
    deadline: deadline,
    open: isOpen,
    guitarRentalLimit: rentalLimit,
    guitarRentalAvailable: Math.max(0, rentalLimit - rentalCount)
  };
}

function handleRegister_(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const invalid = validateRegistration_(p);
    if (invalid) return invalid;
    const settings = getSettings_();
    const deadlineMs = Date.parse(String(settings.deadline || ''));
    if (String(settings.open).toLowerCase() !== 'true' || isNaN(deadlineMs) || Date.now() > deadlineMs) {
      return { ok: false, error: 'CLOSED' };
    }
    const rows = getRegistrationRows_();
    const emailKey = p.email.trim().toLowerCase();
    if (rows.some(function (r) { return isActive_(r) && r.email.trim().toLowerCase() === emailKey; })) {
      return { ok: false, error: 'DUPLICATE' };
    }
    if (p.guitarSource === '租借') {
      const limit = positiveInt_(settings.guitarRentalLimit, 2);
      const used = rows.filter(function (r) { return isActive_(r) && r.guitarSource === '租借'; }).length;
      if (used >= limit) return { ok: false, error: 'RENTAL_FULL', message: '社團可租借的吉他已滿，請改選「自備」。', guitarRentalAvailable: 0 };
    }
    const capacity = positiveInt_(settings.capacity, 5);
    const confirmedCount = rows.filter(function (r) { return r.status === STATUS_CONFIRMED; }).length;
    const status = confirmedCount < capacity ? STATUS_CONFIRMED : STATUS_WAITLIST;
    const waitlistPosition = status === STATUS_WAITLIST
      ? rows.filter(function (r) { return r.status === STATUS_WAITLIST; }).length + 1
      : null;
    const code = generateCode_(rows);
    const now = new Date();
    getSheet_(REG_SHEET).appendRow([
      now, code, status, p.name.trim(), p.email.trim(), "'" + p.phone.trim(),
      p.guitarSource, p.level, p.guitarSource === '租借' ? '是' : '否'
    ]);
    const rentalCountAfter = rows.filter(function (r) { return isActive_(r) && r.guitarSource === '租借'; }).length + (p.guitarSource === '租借' ? 1 : 0);
    return {
      ok: true, code: code, status: status, waitlistPosition: waitlistPosition,
      guitarRentalAvailable: Math.max(0, positiveInt_(settings.guitarRentalLimit, 2) - rentalCountAfter)
    };
  } finally {
    lock.releaseLock();
  }
}

function handleLookup_(p) {
  const credentials = validateCredentials_(p);
  if (credentials) return credentials;
  const row = findByCode_(p.code.trim());
  if (!row || row.email.trim().toLowerCase() !== p.email.trim().toLowerCase()) return { ok: false, error: 'NOT_FOUND' };
  return { ok: true, registration: {
    code: row.code, status: row.status, name: maskName_(row.name),
    guitarSource: row.guitarSource, level: row.level
  } };
}

function handleCancel_(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const credentials = validateCredentials_(p);
    if (credentials) return credentials;
    const row = findByCode_(p.code.trim());
    if (!row || row.email.trim().toLowerCase() !== p.email.trim().toLowerCase() || row.status === STATUS_CANCELLED) {
      return { ok: false, error: 'NOT_FOUND' };
    }
    const sheet = getSheet_(REG_SHEET);
    const wasConfirmed = row.status === STATUS_CONFIRMED;
    sheet.getRange(row.rowNumber, 3).setValue(STATUS_CANCELLED);
    if (wasConfirmed) promoteFirstWaitlist_();
    const settings = getSettings_();
    const activeRentals = getRegistrationRows_().filter(function (r) { return isActive_(r) && r.guitarSource === '租借'; }).length;
    return { ok: true, status: STATUS_CANCELLED, guitarRentalAvailable: Math.max(0, positiveInt_(settings.guitarRentalLimit, 2) - activeRentals) };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminList_(p) {
  const auth = authorizeAdmin_(p);
  if (auth) return auth;
  return { ok: true, registrations: getRegistrationRows_().map(function (r) {
    return { time: r.time, code: r.code, status: r.status, name: r.name, email: r.email,
      phone: r.phone, guitarSource: r.guitarSource, level: r.level, rentalSlot: r.rentalSlot };
  }) };
}

function handleAdminSet_(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const auth = authorizeAdmin_(p);
    if (auth) return auth;
    if (typeof p.open !== 'boolean') return { ok: false, error: 'INVALID', field: 'open' };
    setSetting_('open', String(p.open));
    return { ok: true, open: p.open };
  } finally {
    lock.releaseLock();
  }
}

function validateRegistration_(p) {
  if (!validText_(p.name, 1, 80)) return { ok: false, error: 'INVALID', field: 'name' };
  if (typeof p.email !== 'string' || p.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) return { ok: false, error: 'INVALID', field: 'email' };
  if (typeof p.phone !== 'string' || !/^[0-9+()\-\s]{6,30}$/.test(p.phone.trim())) return { ok: false, error: 'INVALID', field: 'phone' };
  if (p.consent !== true) return { ok: false, error: 'INVALID', field: 'consent' };
  if (p.guitarSource !== '自備' && p.guitarSource !== '租借') return { ok: false, error: 'INVALID', field: 'guitarSource' };
  if (p.level !== '完全沒學過' && p.level !== '會幾個和弦') return { ok: false, error: 'INVALID', field: 'level' };
  return null;
}

function validateCredentials_(p) {
  if (typeof p.code !== 'string' || !/^[A-Z0-9]{8}$/.test(p.code.trim())) return { ok: false, error: 'INVALID', field: 'code' };
  if (typeof p.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) return { ok: false, error: 'INVALID', field: 'email' };
  return null;
}

function authorizeAdmin_(p) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!expected) return { ok: false, error: 'ADMIN_NOT_CONFIGURED' };
  if (typeof p.password !== 'string' || p.password !== expected) return { ok: false, error: 'UNAUTHORIZED' };
  return null;
}

function promoteFirstWaitlist_() {
  const next = getRegistrationRows_().find(function (r) { return r.status === STATUS_WAITLIST; });
  if (next) getSheet_(REG_SHEET).getRange(next.rowNumber, 3).setValue(STATUS_CONFIRMED);
}

function findByCode_(code) {
  return getRegistrationRows_().find(function (r) { return r.code === code; }) || null;
}

function getRegistrationRows_() {
  const sheet = getSheet_(REG_SHEET);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, REG_HEADERS.length).getValues().map(function (v, i) {
    return { rowNumber: i + 2, time: v[0], code: String(v[1] || ''), status: String(v[2] || ''),
      name: String(v[3] || ''), email: String(v[4] || ''), phone: String(v[5] || '').replace(/^'/, ''),
      guitarSource: String(v[6] || ''), level: String(v[7] || ''), rentalSlot: String(v[8] || '') };
  });
}

function getSettings_() { return readSettings_(getSheet_(SETTINGS_SHEET)); }

function readSettings_(sheet) {
  const values = sheet.getDataRange().getValues();
  const result = {};
  values.slice(1).forEach(function (row) {
    if (row[0] !== '' && row[0] != null) result[String(row[0])] = String(row[1]);
  });
  return result;
}

function setSetting_(key, value) {
  const sheet = getSheet_(SETTINGS_SHEET);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === key) { sheet.getRange(i + 1, 2).setValue(value); return; }
  }
  sheet.appendRow([key, value]);
}

function getSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('找不到綁定的試算表。');
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('缺少工作表：' + name + '。請先執行 setup()。');
  return sheet;
}

function isActive_(row) { return row.status === STATUS_CONFIRMED || row.status === STATUS_WAITLIST; }
function positiveInt_(value, fallback) {
  const n = parseInt(value, 10);
  return isFinite(n) && n >= 0 ? n : fallback;
}
function validText_(value, min, max) { return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max; }
function maskName_(name) {
  const chars = Array.from(name);
  if (chars.length < 2) return 'Ｏ';
  return chars.length === 2 ? chars[0] + 'Ｏ' : chars[0] + 'Ｏ'.repeat(chars.length - 2) + chars[chars.length - 1];
}
function generateCode_(rows) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 8; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  } while (rows.some(function (r) { return r.code === code; }));
  return code;
}
function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function serverError_(err) {
  console.error(err && err.stack ? err.stack : err);
  return { ok: false, error: 'SERVER' };
}
