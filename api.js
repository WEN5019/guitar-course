const ERROR_MESSAGES = {
  CLOSED: "目前未開放報名或已超過截止時間。",
  DUPLICATE: "這個 Email 已有有效報名。",
  RENTAL_FULL: "租借吉他已額滿，請改選自備。",
  INVALID: "資料格式不正確，請檢查欄位。",
  NOT_FOUND: "查無資料，請確認查詢碼和 Email。",
  UNAUTHORIZED: "管理密碼不正確。",
  ADMIN_PASSWORD_NOT_SET: "後端尚未設定管理密碼。",
  SERVER: "伺服器忙碌中，請稍後再試。"
};

async function apiRequest(data) {
  if (!API_URL || API_URL.includes("請填入")) throw new Error("請先在 config.js 填入 Apps Script 網頁應用程式網址。");
  let response;
  try {
    response = await fetch(API_URL, { method: "POST", body: JSON.stringify(data) });
  } catch (_) {
    throw new Error("連線失敗，請檢查網路或 API 網址。");
  }
  let result;
  try { result = await response.json(); }
  catch (_) { throw new Error("後端沒有回傳有效資料，請確認部署網址和存取權限。"); }
  if (!result || result.ok !== true) {
    const error = new Error(ERROR_MESSAGES[result && result.error] || "操作失敗，請稍後再試。");
    error.code = result && result.error;
    error.field = result && result.field;
    throw error;
  }
  return result;
}

window.apiRequest = apiRequest;
window.ERROR_MESSAGES = ERROR_MESSAGES;
