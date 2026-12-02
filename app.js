(() => {
  'use strict';

  const API_URL = (window.APP_CONFIG && window.APP_CONFIG.apiUrl || '').trim();
  const $ = (selector) => document.querySelector(selector);
  const registerForm = $('#register-form');
  const lookupForm = $('#lookup-form');
  const registerSubmit = $('#register-submit');
  const lookupSubmit = $('#lookup-submit');
  const registerMessage = $('#register-message');
  const lookupResult = $('#lookup-result');
  const apiNotice = $('#api-notice');
  const rentalAvailable = $('#rental-available');
  const rentalCapacity = $('#rental-capacity');

  const errors = {
    CLOSED: '目前已停止報名或已超過截止時間。',
    DUPLICATE: '這個 Email 已有一筆有效報名，請使用查詢碼查詢或取消。',
    RENTAL_FULL: '租借名額已滿，請回到報名表改選「自備」。',
    INVALID: '資料格式有誤，請檢查標示的欄位後再試一次。',
    NOT_FOUND: '查無符合的有效報名，請確認查詢碼和 Email。',
    UNAUTHORIZED: '管理密碼不正確。',
    ADMIN_NOT_CONFIGURED: '管理功能尚未設定。',
    SERVER: '系統暫時發生問題，請稍後再試。'
  };

  function apiConfigured() {
    if (API_URL && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec(?:\?.*)?$/.test(API_URL)) return true;
    apiNotice.hidden = false;
    apiNotice.textContent = '報名後端尚未連接。請先部署 Apps Script 網頁應用程式，再將網址填入 config.js 的 apiUrl。';
    registerSubmit.disabled = true;
    lookupSubmit.disabled = true;
    return false;
  }

  async function request(payload, method = 'POST') {
    if (!API_URL) throw new Error('CONFIG');
    const options = { method, redirect: 'follow' };
    if (method === 'POST') options.body = JSON.stringify(payload); // 故意不設定 Content-Type，避免 CORS 預檢
    const response = await fetch(API_URL, options);
    if (!response.ok) throw new Error('NETWORK');
    const data = await response.json();
    if (!data || typeof data.ok !== 'boolean') throw new Error('RESPONSE');
    return data;
  }

  function setMessage(element, text, type = 'info') {
    element.className = `form-message message-${type}`;
    element.textContent = text;
    element.hidden = false;
  }

  function hideMessage(element) {
    element.hidden = true;
    element.textContent = '';
  }

  function getErrorText(data) {
    const base = errors[data.error] || errors.SERVER;
    if (data.error === 'RENTAL_FULL' && Number.isFinite(data.rentalAvailable)) return `租借名額已滿（目前剩 ${data.rentalAvailable} 把），請改選「自備」。`;
    return base;
  }

  function focusInvalidField(data, form) {
    if (data.error !== 'INVALID' || !data.field) return;
    const fields = {
      name: '#name', email: form === lookupForm ? '#lookup-email' : '#email', phone: '#phone',
      consent: '#consent', guitarSource: 'input[name="guitarSource"]', level: 'input[name="level"]', code: '#lookup-code'
    };
    const control = fields[data.field] && document.querySelector(fields[data.field]);
    if (control) control.focus();
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '請查看活動公告';
    return new Intl.DateTimeFormat('zh-TW', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
      timeZone: 'Asia/Taipei'
    }).format(date).replaceAll('/', '.');
  }

  function renderInfo(info) {
    const available = Math.max(0, Number(info.rentalAvailable) || 0);
    const rentalTotal = Math.max(0, Number(info.rentalCapacity) || 0);
    rentalAvailable.textContent = String(available);
    rentalCapacity.textContent = String(rentalTotal);
    $('#rental-bar').style.width = rentalTotal ? `${Math.min(100, available / rentalTotal * 100)}%` : '0%';
    $('#rental-note').textContent = available
      ? `目前還有 ${available} 把；選租借後會為你保留一個名額。`
      : '目前已無可租借的吉他，可選自備報名。';
    $('#fact-rental').textContent = String(rentalTotal);
    $('#fact-capacity').textContent = String(Number(info.capacity) || 0);
    $('#fact-deadline').textContent = formatDate(info.deadline).split(' ')[0];
    $('#deadline-full').textContent = formatDate(info.deadline);

    const rentalOption = document.querySelector('input[name="guitarSource"][value="租借"]');
    const rentalLabel = rentalOption.closest('.choice-card');
    rentalLabel.classList.toggle('choice-unavailable', available < 1);
    rentalOption.disabled = available < 1;
    rentalLabel.querySelector('small').textContent = available ? `目前可租 ${available} 把` : '目前已額滿';

    if (!info.open) {
      registerSubmit.disabled = true;
      registerSubmit.textContent = '報名已截止';
      apiNotice.hidden = false;
      apiNotice.textContent = '目前報名已關閉或已截止；仍可使用下方查詢與取消功能。';
    }
  }

  async function loadInfo() {
    if (!apiConfigured()) {
      $('#rental-note').textContent = '連接後端後會顯示最新可租借數量。';
      return;
    }
    try {
      const info = await request({}, 'GET');
      if (info.ok) renderInfo(info);
      else throw new Error(info.error || 'RESPONSE');
    } catch (error) {
      apiNotice.hidden = false;
      apiNotice.textContent = '目前無法取得即時名額。請稍後重新整理；報名送出時仍會由後端再次確認名額。';
      $('#rental-note').textContent = '暫時無法更新，送出報名時會再次確認。';
    }
  }

  function registrationPayload(form) {
    const formData = new FormData(form);
    return {
      action: 'register',
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      phone: String(formData.get('phone') || '').trim(),
      consent: $('#consent').checked,
      guitarSource: formData.get('guitarSource'),
      level: formData.get('level')
    };
  }

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideMessage(registerMessage);
    if (!registerForm.reportValidity()) return;
    if (!$('#consent').checked) {
      $('#consent').focus();
      setMessage(registerMessage, '請先勾選同意，才能送出報名。', 'error');
      return;
    }
    if (!API_URL) {
      setMessage(registerMessage, '後端尚未連接。請部署 Apps Script，並將網頁應用程式網址填入 config.js。', 'error');
      return;
    }
    registerSubmit.disabled = true;
    registerSubmit.textContent = '送出中…';
    try {
      const payload = registrationPayload(registerForm);
      const result = await request(payload);
      if (!result.ok) {
        setMessage(registerMessage, getErrorText(result), 'error');
        if (result.rentalAvailable !== undefined) rentalAvailable.textContent = String(result.rentalAvailable);
        focusInvalidField(result, registerForm);
        if (result.error === 'RENTAL_FULL') await loadInfo();
        return;
      }
      const isWaitlist = result.status === '候補';
      const extra = isWaitlist ? `目前候補第 ${result.waitlistPosition} 位。` : '你已取得正取名額。';
      registerForm.reset();
      setMessage(registerMessage, `報名成功！${extra} 請保存查詢碼：${result.code}`, 'success');
      $('#lookup-code').value = result.code;
      $('#lookup-email').value = payload.email;
      if (result.rentalAvailable !== undefined) rentalAvailable.textContent = String(result.rentalAvailable);
      await loadInfo();
    } catch (error) {
      setMessage(registerMessage, error.message === 'CONFIG' ? '後端尚未連接。' : '送出失敗，請確認網路後再試一次。', 'error');
    } finally {
      if (registerSubmit.textContent !== '報名已截止') {
        registerSubmit.disabled = false;
        registerSubmit.innerHTML = '送出報名 <span aria-hidden="true">↗</span>';
      }
    }
  });

  function renderLookupResult(result, email) {
    lookupResult.replaceChildren();
    lookupResult.className = 'lookup-result';
    const head = document.createElement('div');
    head.className = 'result-head';
    const heading = document.createElement('strong');
    heading.textContent = result.name || '報名資料';
    const pill = document.createElement('span');
    pill.className = `status-pill${result.status === '候補' ? ' status-wait' : ''}`;
    pill.textContent = result.status;
    head.append(heading, pill);
    const detail = document.createElement('div');
    detail.className = 'result-detail';
    const fields = [
      ['吉他來源', result.guitarSource], ['程度', result.level],
      ...(result.status === '候補' ? [['候補序位', `第 ${result.waitlistPosition} 位`]] : [])
    ];
    fields.forEach(([label, value]) => {
      const item = document.createElement('span');
      const strong = document.createElement('b');
      strong.textContent = `${label}：`;
      item.append(strong, document.createTextNode(value || '—'));
      detail.append(item);
    });
    lookupResult.append(head, detail);
    if (result.status !== '已取消') {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'cancel-button';
      cancel.textContent = '取消這筆報名';
      cancel.addEventListener('click', () => cancelRegistration(result.code, email));
      lookupResult.append(cancel);
    }
    lookupResult.hidden = false;
  }

  lookupForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    lookupResult.hidden = true;
    if (!lookupForm.reportValidity()) return;
    const code = String($('#lookup-code').value || '').trim().toUpperCase();
    const email = String($('#lookup-email').value || '').trim();
    $('#lookup-code').value = code;
    lookupSubmit.disabled = true;
    lookupSubmit.textContent = '查詢中…';
    try {
      const result = await request({ action: 'lookup', code, email });
      if (!result.ok) {
        lookupResult.className = 'lookup-result form-message message-error';
        lookupResult.textContent = getErrorText(result);
        lookupResult.hidden = false;
        focusInvalidField(result, lookupForm);
      } else renderLookupResult(result, email);
    } catch (error) {
      lookupResult.className = 'lookup-result form-message message-error';
      lookupResult.textContent = '查詢失敗，請確認後端網址與網路連線。';
      lookupResult.hidden = false;
    } finally {
      lookupSubmit.disabled = false;
      lookupSubmit.innerHTML = '查詢報名 <span aria-hidden="true">→</span>';
    }
  });

  async function cancelRegistration(code, email) {
    if (!window.confirm('確定取消這筆報名嗎？若是正取，候補第一位會遞補。')) return;
    try {
      const result = await request({ action: 'cancel', code, email });
      if (!result.ok) {
        lookupResult.className = 'lookup-result form-message message-error';
        lookupResult.textContent = getErrorText(result);
        return;
      }
      lookupResult.className = 'lookup-result form-message message-success';
      lookupResult.textContent = result.promoted ? '已取消報名，候補第一位已遞補為正取。' : '已取消報名。';
      if (result.rentalAvailable !== undefined) rentalAvailable.textContent = String(result.rentalAvailable);
      await loadInfo();
    } catch (error) {
      lookupResult.className = 'lookup-result form-message message-error';
      lookupResult.textContent = '取消失敗，請稍後再試一次。';
    }
  }

  apiConfigured();
  loadInfo();
})();
