const $ = (selector) => document.querySelector(selector);
const form = $("#registration-form");
let currentInfo = null;
let foundRegistration = null;

function setError(name, message = "") {
  const box = document.getElementById(`${name}-error`);
  if (box) box.textContent = message;
  const input = form.elements[name] && form.elements[name].length ? form.elements[name][0] : form.elements[name];
  if (input && input.type !== "radio") input.setAttribute("aria-invalid", String(Boolean(message)));
}

function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()); }

function checkField(name) {
  const value = form.elements[name] && form.elements[name].length ? form.elements[name][0].value : form.elements[name].value;
  let message = "";
  if (name === "name" && !value.trim()) message = "請填寫姓名。";
  if (name === "email" && !validEmail(value)) message = "請輸入有效的 Email。";
  if (name === "phone" && !/^09\d{8}$/.test(value.trim())) message = "請輸入 09 開頭的 10 碼手機號碼。";
  if (name === "consent" && !$("#consent").checked) message = "請先勾選個資告知同意。";
  setError(name, message);
  return !message;
}

function updateOpenState(info) {
  currentInfo = info;
  $("#capacity").textContent = info.capacity;
  $("#accepted").textContent = info.accepted;
  $("#waitlist").textContent = info.waitlist;
  $("#rental-remaining").textContent = info.guitarRentalRemaining;
  $("#rental-total").textContent = info.guitarRentalCapacity;
  $("#choice-rental").textContent = info.guitarRentalRemaining;
  $("#deadline").textContent = formatDate(info.deadline);
  $("#api-version").textContent = info.apiVersion == null ? "—" : `v${info.apiVersion}`;
  const open = info.open === true;
  $("#open-status").textContent = open ? "目前開放報名" : "目前未開放報名";
  $("#open-status").classList.toggle("status-closed", !open);
  const banner = $("#closed-banner");
  banner.classList.toggle("hidden", open);
  banner.innerHTML = open ? "" : `<span class="notice-icon">!</span><p><strong>目前無法送出報名</strong><br>${new Date(info.deadline).getTime() < Date.now() ? "報名截止時間已過。" : "報名目前已關閉，請稍後再查看。"}</p>`;
  const rentalRadio = document.querySelector('input[name="guitarSource"][value="租借"]');
  rentalRadio.disabled = Number(info.guitarRentalRemaining) <= 0;
  if (rentalRadio.disabled && rentalRadio.checked) document.querySelector('input[name="guitarSource"][value="自備"]').checked = true;
  $("#submit-button").disabled = !open;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未設定";
  return new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Taipei" }).format(date);
}

async function refreshInfo() {
  const info = await apiRequest({ action: "info" });
  updateOpenState(info);
  return info;
}

function validateForm() {
  const valid = ["name", "email", "phone", "consent"].map(checkField).every(Boolean);
  if (!currentInfo || !currentInfo.open) return false;
  return valid;
}

form.addEventListener("input", (event) => {
  if (["name", "email", "phone"].includes(event.target.name)) checkField(event.target.name);
});
form.addEventListener("change", (event) => {
  if (event.target.name === "guitarSource") setError("guitarSource", "");
});
$("#consent").addEventListener("change", () => checkField("consent"));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!validateForm()) return;
  const button = $("#submit-button");
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<span class="spinner"></span><span>處理中</span>';
  try {
    const data = new FormData(form);
    const result = await apiRequest({ action: "register", name: data.get("name").trim(), email: data.get("email").trim(), phone: data.get("phone").trim(), consent: $("#consent").checked,
      guitarSource: data.get("guitarSource"), level: data.get("level") });
    const status = result.status === "正取" ? "正取" : `候補第 ${result.waitlistPosition} 位`;
    $("#registration-result").innerHTML = `<div class="success-icon" aria-hidden="true">✓</div><p class="eyebrow">REGISTRATION COMPLETE</p><h3>報名已送出</h3><div class="result-line"><span>報名狀態</span><b>${escapeHTML(status)}</b></div><div class="result-line"><span>吉他來源</span><b>${escapeHTML(data.get("guitarSource"))}</b></div><div class="result-line"><span>程度</span><b>${escapeHTML(data.get("level"))}</b></div><div class="code-box"><span>請保存你的查詢碼</span><strong id="new-code">${escapeHTML(result.code)}</strong><button type="button" id="copy-code" class="button button-outline">複製</button></div><p class="muted small-text">可在「查詢與取消」使用查詢碼及 Email 查詢。剩餘可租借 ${result.guitarRentalRemaining} 把。</p>`;
    $("#registration-result").classList.remove("hidden");
    $("#registration-result").scrollIntoView({ behavior: "smooth", block: "center" });
    $("#copy-code").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(result.code); $("#copy-code").textContent = "已複製"; }
      catch (_) { $("#copy-code").textContent = result.code; }
    });
    form.reset();
    ["name", "email", "phone", "consent"].forEach((name) => setError(name, ""));
    await refreshInfo();
  } catch (error) {
    if (error.field) setError(error.field, ERROR_MESSAGES[error.code] || "請檢查這個欄位。");
    else showInlineMessage("#form-message", error.message);
    if (error.code === "RENTAL_FULL") {
      setError("guitarSource", "租借吉他已額滿，請改選自備。請將來源改為自備後再送出。" );
      document.querySelector('input[name="guitarSource"][value="自備"]').focus();
      try { await refreshInfo(); } catch (_) { /* retain the API error */ }
    } else if (error.code === "CLOSED") {
      try { await refreshInfo(); } catch (_) { /* retain the API error */ }
    }
  } finally {
    button.innerHTML = original;
    button.disabled = !currentInfo || !currentInfo.open;
  }
});

function showInlineMessage(selector, message, kind = "error") {
  const box = $(selector);
  if (!box) return;
  box.textContent = message;
  box.className = `inline-message ${kind}`;
}

$("#lookup-code").addEventListener("input", (event) => { event.target.value = event.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, ""); $("#lookup-code-error").textContent = ""; });
$("#lookup-email").addEventListener("input", () => { $("#lookup-email-error").textContent = ""; });
$("#lookup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = $("#lookup-code").value.trim();
  const email = $("#lookup-email").value.trim();
  let valid = true;
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) { $("#lookup-code-error").textContent = "請輸入 8 碼英數查詢碼。"; valid = false; }
  if (!validEmail(email)) { $("#lookup-email-error").textContent = "請輸入有效的 Email。"; valid = false; }
  if (!valid) return;
  const button = $("#lookup-button");
  button.disabled = true; button.textContent = "查詢中…"; showInlineMessage("#lookup-message", "");
  $("#cancel-confirm").classList.add("hidden");
  try {
    const result = await apiRequest({ action: "lookup", code, email });
    foundRegistration = { code, email, registration: result.registration };
    const r = result.registration;
    $("#lookup-result").innerHTML = `<div class="lookup-summary"><span class="status-pill ${r.status === "正取" ? "accepted" : "waiting"}">${escapeHTML(r.status)}${r.status === "候補" ? `・第 ${r.waitlistPosition} 位` : ""}</span><dl><div><dt>姓名</dt><dd>${escapeHTML(r.name)}</dd></div><div><dt>吉他來源</dt><dd>${escapeHTML(r.guitarSource)}</dd></div><div><dt>程度</dt><dd>${escapeHTML(r.level)}</dd></div></dl><button id="start-cancel" class="text-button" type="button">取消這筆報名</button></div>`;
    $("#lookup-result").classList.remove("hidden");
    $("#start-cancel").addEventListener("click", () => $("#cancel-confirm").classList.remove("hidden"));
    showInlineMessage("#lookup-message", "查詢成功。", "success");
  } catch (error) {
    foundRegistration = null; $("#lookup-result").classList.add("hidden"); showInlineMessage("#lookup-message", error.message);
  } finally { button.disabled = false; button.textContent = "查詢報名"; }
});

$("#cancel-no").addEventListener("click", () => $("#cancel-confirm").classList.add("hidden"));
$("#cancel-yes").addEventListener("click", async () => {
  if (!foundRegistration) return;
  const button = $("#cancel-yes"); button.disabled = true; button.textContent = "處理中…";
  try {
    const result = await apiRequest({ action: "cancel", code: foundRegistration.code, email: foundRegistration.email });
    $("#cancel-confirm").classList.add("hidden"); $("#lookup-result").classList.add("hidden"); foundRegistration = null;
    showInlineMessage("#lookup-message", `已取消報名。可租借數量已更新為 ${result.guitarRentalRemaining} 把。`, "success");
    await refreshInfo();
  } catch (error) { showInlineMessage("#lookup-message", error.message); }
  finally { button.disabled = false; button.textContent = "確認取消"; }
});

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

refreshInfo().catch((error) => {
  $("#open-status").textContent = "活動資訊讀取失敗";
  $("#closed-banner").textContent = error.message;
  $("#closed-banner").classList.remove("hidden");
  $("#submit-button").disabled = true;
});
