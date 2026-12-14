(() => {
  const $ = (selector) => document.querySelector(selector);
  const passwordKey = "guitar-course-admin-password";
  const loginPanel = $("#login-panel");
  const dashboard = $("#dashboard");
  const loginForm = $("#login-form");
  const loginMessage = $("#login-message");
  const adminMessage = $("#admin-message");
  const rosterBody = $("#roster-body");
  const toggle = $("#open-toggle");
  let password = sessionStorage.getItem(passwordKey) || "";
  let rows = [];
  let info = null;
  let loading = false;

  $("#frontend-version").textContent = FRONTEND_VERSION;
  AppAPI.info().then((publicInfo) => {
    $("#api-version").textContent = publicInfo.apiVersion ? `v${publicInfo.apiVersion}` : "—";
  }).catch(() => {});

  function safe(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
  function setMessage(element, message, type) {
    element.textContent = message || "";
    element.className = `form-message ${type || ""}`;
    element.hidden = !message;
  }
  function getStatus(row) { return row.status || row.state || "未知"; }
  function getSource(row) { return row.guitarSource || row.guitar || row.guitarType || "—"; }
  function getLevel(row) { return row.level || row.experience || "—"; }
  function formatTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  }

  async function loadDashboard() {
    if (!password || loading) return;
    loading = true;
    setMessage(adminMessage, "正在讀取名單…", "info");
    try {
      const [listResult, infoResult] = await Promise.all([AppAPI.adminList(password), AppAPI.info()]);
      rows = listResult.registrations;
      info = infoResult;
      $("#api-version").textContent = info.apiVersion ? `v${info.apiVersion}` : "—";
      renderStats();
      renderRows();
      toggle.checked = Boolean(info.open);
      updateToggleLabel();
      loginPanel.hidden = true;
      dashboard.hidden = false;
      setMessage(adminMessage, "名單已更新。", "success");
    } catch (error) {
      setMessage(loginMessage, AppAPI.message(error), "error");
      if (error.code === "UNAUTHORIZED" || error.code === "ADMIN_NOT_CONFIGURED") {
        sessionStorage.removeItem(passwordKey);
        password = "";
        dashboard.hidden = true;
        loginPanel.hidden = false;
      }
    } finally {
      loading = false;
    }
  }

  function renderStats() {
    const confirmed = rows.filter((row) => getStatus(row) === "正取").length;
    const waiting = rows.filter((row) => getStatus(row) === "候補").length;
    const cancelled = rows.filter((row) => getStatus(row) === "已取消").length;
    const rentals = rows.filter((row) => (getStatus(row) === "正取" || getStatus(row) === "候補") && getSource(row) === "租借").length;
    $("#count-confirmed").textContent = confirmed;
    $("#count-waitlist").textContent = waiting;
    $("#count-cancelled").textContent = cancelled;
    $("#count-rental").textContent = info ? (info.guitarRentalLimit - info.guitarRentalAvailable) : rentals;
    $("#rental-total").textContent = info ? info.guitarRentalLimit : 2;
  }

  function renderRows() {
    const query = $("#search").value.trim().toLowerCase();
    const visibleRows = rows.filter((row) => {
      const searchable = [row.time, row.code, getStatus(row), row.name, row.email, row.phone, getSource(row), getLevel(row), row.rentalSlot].join(" ").toLowerCase();
      return searchable.includes(query);
    });
    if (!visibleRows.length) {
      rosterBody.innerHTML = `<tr><td colspan="9" class="table-empty">${rows.length ? "沒有符合搜尋條件的資料。" : "目前尚無報名資料。"}</td></tr>`;
    } else {
      rosterBody.innerHTML = visibleRows.map((row) => {
        const status = getStatus(row);
        const statusClass = status === "正取" ? "pill-confirmed" : status === "候補" ? "pill-waitlist" : "pill-cancelled";
        return `<tr><td>${safe(formatTime(row.time || row.timestamp))}</td><td><code>${safe(row.code || row.queryCode || "—")}</code></td><td><span class="table-pill ${statusClass}">${safe(status)}</span></td><td>${safe(row.name || "—")}</td><td>${safe(row.email || "—")}</td><td>${safe(row.phone || "—")}</td><td>${safe(getSource(row))}</td><td>${safe(getLevel(row))}</td><td>${safe(row.rentalSlot || (getSource(row) === "租借" ? "是" : "否"))}</td></tr>`;
      }).join("");
    }
    $("#table-count").textContent = `顯示 ${visibleRows.length} / ${rows.length} 筆資料`;
  }

  function updateToggleLabel() {
    $("#toggle-label").textContent = toggle.checked ? "目前開放報名" : "目前關閉報名";
    $("#toggle-label").classList.toggle("toggle-open", toggle.checked);
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#admin-password");
    if (!input.value) {
      setMessage(loginMessage, "請輸入管理密碼。", "error");
      input.focus();
      return;
    }
    password = input.value;
    sessionStorage.setItem(passwordKey, password);
    input.value = "";
    await loadDashboard();
  });

  $("#logout").addEventListener("click", () => {
    sessionStorage.removeItem(passwordKey);
    password = "";
    rows = [];
    dashboard.hidden = true;
    loginPanel.hidden = false;
    setMessage(loginMessage, "已登出。", "info");
  });
  $("#refresh-list").addEventListener("click", loadDashboard);
  $("#search").addEventListener("input", renderRows);

  toggle.addEventListener("change", async () => {
    const desired = toggle.checked;
    toggle.disabled = true;
    try {
      const result = await AppAPI.adminSet(password, desired);
      info = { ...info, open: result.open };
      updateToggleLabel();
      setMessage(adminMessage, desired ? "報名已開放。" : "報名已關閉。", "success");
    } catch (error) {
      toggle.checked = !desired;
      updateToggleLabel();
      setMessage(adminMessage, AppAPI.message(error), "error");
    } finally {
      toggle.disabled = false;
    }
  });

  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }
  $("#export-csv").addEventListener("click", () => {
    const headers = ["時間", "查詢碼", "狀態", "姓名", "Email", "電話", "吉他來源", "程度", "租借名額占用"];
    const lines = [headers, ...rows.map((row) => [formatTime(row.time || row.timestamp), row.code || row.queryCode, getStatus(row), row.name, row.email, row.phone, getSource(row), getLevel(row), row.rentalSlot || (getSource(row) === "租借" ? "是" : "否")])];
    const csv = "\uFEFF" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "吉他入門課_報名名單.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  });

  if (password) loadDashboard();
})();
