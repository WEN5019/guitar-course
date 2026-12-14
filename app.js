(() => {
  const $ = (selector) => document.querySelector(selector);
  const els = {
    form: $("#registration-form"), submit: $("#submit-registration"),
    infoError: $("#info-error"), registerMessage: $("#register-message"), result: $("#registration-result"),
    confirmed: $("#confirmed-count"), capacity: $("#capacity"), waitlist: $("#waitlist-count"),
    rental: $("#rental-available"), rentalOption: $("#rental-option-count"), rentalLimit: $("#rental-limit"),
    deadline: $("#deadline"), openStatus: $("#open-status"), closedNote: $("#closed-note"),
    lookupForm: $("#lookup-form"), lookupButton: $("#lookup-button"), lookupMessage: $("#lookup-message"),
    lookupResult: $("#lookup-result"), cancelConfirm: $("#cancel-confirm"), cancelButton: $("#confirm-cancel"),
    keepButton: $("#keep-registration"), apiVersion: $("#api-version")
  };
  let currentInfo = null;
  let foundRegistration = null;
  let busy = false;

  $("#frontend-version").textContent = FRONTEND_VERSION;
  $("#activity-description").textContent = "社團開的八週吉他課，沒有吉他的人可以向社團租借。";

  function setMessage(element, message, type) {
    element.textContent = message || "";
    element.className = `form-message ${type || ""}`;
    element.hidden = !message;
  }

  function setFieldError(field, message) {
    const error = $(`#${field}-error`);
    if (error) error.textContent = message || "";
    const controls = document.querySelectorAll(`[name="${field}"]`);
    controls.forEach((control) => {
      if (message) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
    });
  }

  function validateField(field) {
    const value = field.value;
    let message = "";
    if (field.name === "name" && !value.trim()) message = "請填寫姓名。";
    if (field.name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) message = "請輸入有效的 Email。";
    if (field.name === "phone" && !/^09\d{8}$/.test(value.trim())) message = "請輸入 09 開頭的 10 碼號碼。";
    setFieldError(field.name, message);
    return !message;
  }

  function validateChoices() {
    const level = $("input[name='level']:checked");
    const guitar = $("input[name='guitarSource']:checked");
    const consent = $("#consent").checked;
    setFieldError("level", level ? "" : "請選擇目前程度。");
    setFieldError("guitarSource", guitar ? "" : "請選擇吉他來源。");
    setFieldError("consent", consent ? "" : "請先勾選個資告知同意。");
    return Boolean(level && guitar && consent);
  }

  function setRegistrationOpen(isOpen, reason) {
    els.submit.disabled = !isOpen || busy;
    els.form.querySelectorAll("input").forEach((control) => {
      const rentalUnavailable = control.name === "guitarSource" && control.value === "租借" && currentInfo && currentInfo.guitarRentalAvailable < 1;
      control.disabled = !isOpen || busy || rentalUnavailable;
    });
    els.closedNote.hidden = isOpen;
    els.closedNote.textContent = isOpen ? "" : (reason || "目前未開放報名，仍可使用查詢與取消功能。") + "你仍可使用下方查詢與取消功能。";
    els.openStatus.textContent = isOpen ? "開放報名中" : "目前未開放";
    els.openStatus.classList.toggle("is-open", isOpen);
    els.openStatus.classList.toggle("is-closed", !isOpen);
  }

  function updateInfo(info) {
    currentInfo = info;
    els.confirmed.textContent = info.confirmedCount;
    els.capacity.textContent = info.capacity;
    els.waitlist.textContent = info.waitlistCount;
    els.rental.textContent = info.guitarRentalAvailable;
    els.rentalLimit.textContent = info.guitarRentalLimit;
    els.deadline.textContent = formatDate(info.deadline);
    els.apiVersion.textContent = info.apiVersion ? `v${info.apiVersion}` : "—";
    const open = Boolean(info.open);
    setRegistrationOpen(open, info.open ? "" : "報名已截止或暫停。");
    const rentalRadio = $("input[name='guitarSource'][value='租借']");
    const rentalChoice = $("#rental-option");
    const hasRental = Number(info.guitarRentalAvailable) > 0;
    rentalRadio.disabled = !open || !hasRental || busy;
    rentalChoice.classList.toggle("is-unavailable", !hasRental);
    if (!hasRental) $("#rental-option .option-copy small").textContent = "目前已額滿，請選自備";
    else $("#rental-option .option-copy small").innerHTML = `尚有 <strong id="rental-option-count">${escapeHtml(String(info.guitarRentalAvailable))}</strong> 把可租`;
    els.infoError.hidden = true;
  }

  function formatDate(value) {
    if (!value) return "未設定";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(date);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }

  async function refreshInfo() {
    try {
      const info = await AppAPI.info();
      updateInfo(info);
      return info;
    } catch (error) {
      els.infoError.textContent = AppAPI.message(error);
      els.infoError.hidden = false;
      setRegistrationOpen(false, "暫時無法取得報名狀態。");
      return null;
    }
  }

  function setBusy(isBusy, label) {
    busy = isBusy;
    els.submit.innerHTML = isBusy ? `<span>${label || "處理中"}</span><span class="spinner" aria-hidden="true"></span>` : `<span>送出報名</span><span aria-hidden="true">→</span>`;
    setRegistrationOpen(Boolean(currentInfo && currentInfo.open), currentInfo && currentInfo.open ? "" : "目前無法取得開放狀態。");
  }

  function resetResult() {
    els.result.hidden = true;
    els.result.textContent = "";
  }

  els.form.addEventListener("input", (event) => {
    if (["name", "email", "phone"].includes(event.target.name)) validateField(event.target);
  });
  els.form.addEventListener("change", (event) => {
    if (["level", "guitarSource", "consent"].includes(event.target.name)) validateChoices();
    if (event.target.name === "guitarSource") resetResult();
  });

  els.form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage(els.registerMessage, "", "");
    resetResult();
    const textFields = [...els.form.querySelectorAll("input[name='name'], input[name='email'], input[name='phone']")];
    const fieldsValid = textFields.map(validateField).every(Boolean);
    const choicesValid = validateChoices();
    if (!fieldsValid || !choicesValid) {
      const firstError = els.form.querySelector("[aria-invalid='true']");
      firstError?.focus();
      return;
    }
    const selectedSource = $("input[name='guitarSource']:checked").value;
    if (selectedSource === "租借" && currentInfo && currentInfo.guitarRentalAvailable < 1) {
      setMessage(els.registerMessage, "租借名額剛好額滿，請改選自備。", "error");
      await refreshInfo();
      return;
    }
    const data = Object.fromEntries(new FormData(els.form).entries());
    data.consent = $("#consent").checked;
    setBusy(true, "處理中");
    try {
      const result = await AppAPI.register(data);
      const status = result.status || "已報名";
      const position = result.waitlistPosition ?? result.position ?? result.waitlistNumber ?? result.queuePosition;
      const rentalRemaining = result.guitarRentalAvailable ?? result.rentalAvailable ?? result.guitarRentalRemaining;
      els.result.innerHTML = `<div class="result-top"><span class="success-mark">✓</span><span>報名已送出</span></div><h3>你的查詢碼</h3><div class="code-copy"><code id="result-code">${escapeHtml(result.code || "")}</code><button id="copy-code" type="button" class="button button-small">複製查詢碼</button></div><p class="result-status">目前狀態：<strong>${escapeHtml(status)}</strong>${status === "候補" && position ? `，候補第 ${escapeHtml(String(position))} 位` : ""}</p>${rentalRemaining !== undefined ? `<p class="result-note">目前尚有 ${escapeHtml(String(rentalRemaining))} 把吉他可租借。</p>` : ""}`;
      els.result.hidden = false;
      $("#copy-code").addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(result.code); $("#copy-code").textContent = "已複製"; }
        catch { setMessage(els.registerMessage, "瀏覽器不允許剪貼簿存取，請手動抄下查詢碼。", "error"); }
      });
      els.result.scrollIntoView({ behavior: "smooth", block: "center" });
      await refreshInfo();
    } catch (error) {
      const errorMessage = AppAPI.message(error);
      setMessage(els.registerMessage, errorMessage, "error");
      if (["RENTAL_FULL", "GUITAR_RENTAL_FULL", "CLOSED"].includes(error.code)) await refreshInfo();
    } finally {
      setBusy(false);
    }
  });

  els.lookupForm.addEventListener("input", (event) => {
    if (event.target.name === "code") event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (event.target.name === "code" && event.target.value.length === 8) setFieldError("lookup-code", "");
    if (event.target.name === "email") {
      setFieldError("lookup-email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(event.target.value.trim()) ? "" : "Please enter a valid Email.");
    }
    els.lookupResult.hidden = true;
    els.cancelConfirm.hidden = true;
  });

  els.lookupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage(els.lookupMessage, "", "");
    els.lookupResult.hidden = true;
    els.cancelConfirm.hidden = true;
    const code = $("#lookup-code").value.trim().toUpperCase();
    const email = $("#lookup-email").value.trim();
    if (!/^[A-Z0-9]{8}$/.test(code)) {
      setFieldError("lookup-code", "請輸入 8 碼英數查詢碼。");
      return;
    }
    setFieldError("lookup-code", "");
    els.lookupButton.disabled = true;
    els.lookupButton.textContent = "查詢中…";
    try {
      const result = await AppAPI.lookup(code, email);
      foundRegistration = { code, email };
      const registration = result.registration || result.data || result;
      const name = registration.name || "報名者";
      const status = registration.status || "未知";
      els.lookupResult.innerHTML = `<div class="lookup-result-head"><span class="eyebrow">REGISTRATION FOUND</span><span class="status-pill ${status === "已取消" ? "status-pill-muted" : ""}">${escapeHtml(status)}</span></div><h3>${escapeHtml(name)}</h3><p>查詢碼 <code>${escapeHtml(code)}</code></p><div class="lookup-details"><span>吉他來源<strong>${escapeHtml(registration.guitarSource || "—")}</strong></span><span>目前程度<strong>${escapeHtml(registration.level || "—")}</strong></span></div>${status !== "已取消" ? `<button class="button button-danger-outline" id="start-cancel" type="button">取消這筆報名</button>` : `<p class="muted-note">此報名已取消。</p>`}`;
      els.lookupResult.hidden = false;
      const cancelStart = $("#start-cancel");
      cancelStart?.addEventListener("click", () => { els.cancelConfirm.hidden = false; els.cancelConfirm.scrollIntoView({ behavior: "smooth", block: "nearest" }); });
    } catch (error) {
      setMessage(els.lookupMessage, AppAPI.message(error), "error");
    } finally {
      els.lookupButton.disabled = false;
      els.lookupButton.innerHTML = "查詢報名 <span aria-hidden='true'>→</span>";
    }
  });

  els.keepButton.addEventListener("click", () => { els.cancelConfirm.hidden = true; });
  els.cancelButton.addEventListener("click", async () => {
    if (!foundRegistration) return;
    els.cancelButton.disabled = true;
    els.cancelButton.textContent = "處理中…";
    try {
      const result = await AppAPI.cancel(foundRegistration.code, foundRegistration.email);
      els.cancelConfirm.hidden = true;
      const rentalAvailable = result.guitarRentalAvailable ?? result.rentalAvailable ?? result.guitarRentalRemaining;
      els.lookupResult.innerHTML = `<div class="lookup-result-head"><span class="eyebrow">CANCELLATION COMPLETE</span><span class="status-pill status-pill-muted">已取消</span></div><h3>報名已取消</h3><p>租借名額已更新${rentalAvailable !== undefined ? `，現在還有 ${escapeHtml(String(rentalAvailable))} 把可租` : ""}。</p>`;
      await refreshInfo();
    } catch (error) {
      setMessage(els.lookupMessage, AppAPI.message(error), "error");
    } finally {
      els.cancelButton.disabled = false;
      els.cancelButton.textContent = "確認取消";
    }
  });

  refreshInfo();
})();
