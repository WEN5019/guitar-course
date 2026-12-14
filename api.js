const FRONTEND_VERSION = "v8";

const AppAPI = (() => {
  const errorMessages = {
    CLOSED: "目前未開放報名或已超過截止時間。",
    DUPLICATE: "這個 Email 已有有效報名，請使用查詢與取消功能。",
    RENTAL_FULL: "社團可租借的吉他已滿，請改選「自備」。",
    GUITAR_RENTAL_FULL: "社團可租借的吉他已滿，請改選「自備」。",
    NOT_FOUND: "找不到符合的報名資料，請確認查詢碼與 Email。",
    UNAUTHORIZED: "管理密碼不正確。",
    ADMIN_NOT_CONFIGURED: "後端尚未設定管理密碼，請聯絡管理者。",
    SERVER: "伺服器暫時發生錯誤，請稍後再試。",
    INVALID: "資料格式不正確，請檢查欄位後再試。"
  };

  const fieldMessages = {
    name: "請填寫姓名。",
    email: "請輸入有效的 Email。",
    phone: "請輸入 09 開頭的 10 碼手機號碼。",
    consent: "請先勾選個資告知同意。",
    guitarSource: "請選擇吉他來源。",
    level: "請選擇目前程度。",
    code: "請輸入 8 碼英數查詢碼。",
    open: "開放狀態格式不正確。",
    body: "送出的資料格式不正確。",
    action: "不支援這個操作。"
  };

  class ApiError extends Error {
    constructor(code, field, message) {
      super(message || errorMessages[code] || "發生未知錯誤，請稍後再試。");
      this.name = "ApiError";
      this.code = code || "SERVER";
      this.field = field || "";
    }
  }

  async function post(data) {
    let response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        body: JSON.stringify(data)
      });
    } catch (error) {
      throw new ApiError("NETWORK", "", "無法連線到報名服務，請檢查網路或稍後再試。");
    }

    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw new ApiError("SERVER", "", "服務回應格式錯誤，請稍後再試。");
    }
    if (!response.ok) throw new ApiError(result.error || "SERVER", result.field);
    if (result.ok === false) throw new ApiError(result.error, result.field, result.message);
    return result;
  }

  async function info() {
    const raw = await post({ action: "info" });
    return {
      ...raw,
      open: raw.open === true || raw.open === "true",
      activity: raw.activity || "第 5 題〈吉他入門課〉",
      description: raw.description || "社團開的八週吉他課，沒有吉他的人可以向社團租借。",
      confirmedCount: numberOr(raw.confirmedCount, raw.registeredCount ?? raw.accepted, 0),
      waitlistCount: numberOr(raw.waitlistCount, raw.waitingCount, 0),
      guitarRentalLimit: numberOr(raw.guitarRentalLimit, raw.rentalCapacity ?? raw.guitarRentalCapacity, 2),
      guitarRentalAvailable: numberOr(raw.guitarRentalAvailable, raw.rentalAvailable ?? raw.guitarRentalRemaining,
        Math.max(0, numberOr(raw.rentalCapacity, 2, 2) - numberOr(raw.rentalUsed, 0, 0)))
    };
  }

  function numberOr(first, second, fallback) {
    const value = first !== undefined && first !== null ? first : second;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  async function register(data) { return post({ action: "register", ...data }); }
  async function lookup(code, email) { return post({ action: "lookup", code, email }); }
  async function cancel(code, email) { return post({ action: "cancel", code, email }); }
  async function adminList(password) {
    const result = await post({ action: "adminList", password });
    return { ...result, registrations: result.registrations || result.rows || result.list || result.data || [] };
  }
  async function adminSet(password, open) { return post({ action: "adminSet", password, open }); }

  function message(error) {
    if (error instanceof ApiError) {
      if (error.code === "INVALID" && error.field) return fieldMessages[error.field] || "請檢查輸入資料。";
      return error.message;
    }
    return errorMessages[error && error.code] || "發生未知錯誤，請稍後再試。";
  }

  return { ApiError, post, info, register, lookup, cancel, adminList, adminSet, message };
})();
