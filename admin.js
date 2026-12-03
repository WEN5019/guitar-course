const admin$ = (selector) => document.querySelector(selector);
let adminPassword = sessionStorage.getItem("guitar-admin-password") || "";
let registrations = [];
let info = null;

function message(selector, text, kind = "error") {
  const node = admin$(selector); node.textContent = text; node.className = `inline-message ${kind}`;
}

async function loadDashboard() {
  message("#dashboard-message", "");
  try {
    const result = await apiRequest({ action: "adminList", password: adminPassword });
    registrations = result.registrations || [];
    info = result.info || {};
    admin$("#login-panel").classList.add("hidden"); admin$("#dashboard").classList.remove("hidden");
    admin$("#api-version").textContent = info.apiVersion == null ? "—" : `v${info.apiVersion}`;
    admin$("#stat-capacity").textContent = info.capacity ?? "—";
    admin$("#stat-accepted").textContent = info.accepted ?? "—";
    admin$("#stat-waiting").textContent = info.waitlist ?? "—";
    admin$("#stat-open").textContent = info.open ? "開放中" : "已關閉";
    admin$("#stat-open").classList.toggle("status-closed", !info.open);
    admin$("#stat-deadline").textContent = formatAdminDate(info.deadline);
    admin$("#stat-rental").textContent = info.guitarRentalRemaining ?? "—";
    admin$("#stat-rental-total").textContent = info.guitarRentalCapacity ?? "—";
    const accepted = registrations.filter((r) => r.status === "正取").length;
    const waiting = registrations.filter((r) => r.status === "候補").length;
    const cancelled = registrations.filter((r) => r.status === "已取消").length;
    admin$("#stat-total").textContent = registrations.length;
    admin$("#stat-active").textContent = accepted + waiting;
    admin$("#count-accepted").textContent = accepted;
    admin$("#count-waiting").textContent = waiting;
    admin$("#count-cancelled").textContent = cancelled;
    admin$("#open-switch").checked = Boolean(info.open);
    admin$("#switch-label").textContent = info.open ? "開放報名" : "關閉報名";
    renderRows(admin$("#search-input").value);
  } catch (error) {
    if (error.code === "UNAUTHORIZED" || error.code === "ADMIN_PASSWORD_NOT_SET") {
      sessionStorage.removeItem("guitar-admin-password"); adminPassword = ""; admin$("#login-panel").classList.remove("hidden"); admin$("#dashboard").classList.add("hidden");
      admin$("#admin-password").value = ""; message("#login-message", error.message);
    } else message("#dashboard-message", error.message);
  }
}

function formatAdminDate(value) {
  const date = new Date(value); return Number.isNaN(date.getTime()) ? "未設定" : new Intl.DateTimeFormat("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Taipei" }).format(date);
}

function renderRows(query = "") {
  const normalized = query.trim().toLowerCase();
  const filtered = registrations.filter((r) => [r.time, r.name, r.email, r.code, r.phone, r.status, r.guitarSource, r.level, r.rentalOccupied].some((value) => String(value || "").toLowerCase().includes(normalized)));
  const body = admin$("#registration-rows");
  if (!filtered.length) { body.innerHTML = `<tr><td colspan="9" class="empty-row">${registrations.length ? "沒有符合搜尋條件的報名" : "目前尚無報名資料"}</td></tr>`; return; }
  body.innerHTML = filtered.map((r) => `<tr><td>${escapeHTML(formatAdminDate(r.time))}</td><td class="code-cell">${escapeHTML(r.code)}</td><td><span class="status-pill ${r.status === "正取" ? "accepted" : r.status === "候補" ? "waiting" : "cancelled"}">${escapeHTML(r.status)}</span></td><td>${escapeHTML(r.name)}</td><td>${escapeHTML(r.email)}</td><td>${escapeHTML(r.phone)}</td><td>${escapeHTML(r.guitarSource)}</td><td>${escapeHTML(r.level)}</td><td>${escapeHTML(r.rentalOccupied)}</td></tr>`).join("");
}

admin$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault(); adminPassword = admin$("#admin-password").value;
  if (!adminPassword) return message("#login-message", "請輸入管理密碼。");
  sessionStorage.setItem("guitar-admin-password", adminPassword);
  await loadDashboard();
});
admin$("#refresh-button").addEventListener("click", loadDashboard);
admin$("#logout-button").addEventListener("click", () => {
  sessionStorage.removeItem("guitar-admin-password"); adminPassword = ""; admin$("#dashboard").classList.add("hidden"); admin$("#login-panel").classList.remove("hidden"); admin$("#admin-password").value = ""; message("#login-message", "已登出。", "success");
});
admin$("#search-input").addEventListener("input", (event) => renderRows(event.target.value));
admin$("#open-switch").addEventListener("change", async (event) => {
  const toggle = event.target; toggle.disabled = true;
  try {
    const result = await apiRequest({ action: "adminSet", password: adminPassword, open: toggle.checked });
    message("#dashboard-message", result.open ? "報名已開放。" : "報名已關閉。", "success");
    await loadDashboard();
  } catch (error) { toggle.checked = !toggle.checked; message("#dashboard-message", error.message); }
  finally { toggle.disabled = false; }
});
admin$("#csv-button").addEventListener("click", () => {
  const headers = ["報名時間", "查詢碼", "狀態", "姓名", "Email", "電話", "吉他來源", "程度", "租借占用"];
  const data = registrations.map((r) => [r.time, r.code, r.status, r.name, r.email, r.phone, r.guitarSource, r.level, r.rentalOccupied]);
  const csv = "\uFEFF" + [headers, ...data].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = `吉他入門課報名名單-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
});

function csvCell(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }
function escapeHTML(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }

if (adminPassword) loadDashboard();
