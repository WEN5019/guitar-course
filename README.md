# 第 5 題｜吉他入門課活動報名系統

社團開設的八週吉他入門課程，提供自備吉他或向社團租借吉他。

| 項目 | 內容 |
|---|---|
| 作者 | 資通四勤 121271008 林文皓 |
| GitHub 儲存庫 | [WEN5019/guitar-course](https://github.com/WEN5019/guitar-course) |
| GitHub Pages | https://WEN5019.github.io/guitar-course/ |
| 試算表檢視 | [Google 試算表](https://docs.google.com/spreadsheets/d/1v_CSx2IDkbEnD32gZEd7e0nxrtzgrcu4/edit?gid=225717787#gid=225717787) |
| Apps Script API | [網頁應用程式](https://script.google.com/macros/s/AKfycbxMvrTPHOmFt-fbuLjVS-fLwgMokyVtYLmsC9EIsFJIZsghDPoy-EFUO81PVFdlHA/exec) |
| 前端版本 | v4 |
| API 版本 | 1（由 `info` 回應提供） |

> `config.js` 已設定 Apps Script 網頁應用程式 `/exec` 網址。請勿把 `ADMIN_PASSWORD` 放入前端。

## 架構與報名流程

```mermaid
flowchart LR
  P[GitHub Pages<br/>index.html / admin.html] -->|POST JSON, 無 Content-Type| A[Google Apps Script<br/>gas/Code.gs]
  A -->|讀取與更新| S[(Google 試算表<br/>registrations / settings)]
  A -->|JSON 回應| P
```

1. 瀏覽器載入 GitHub Pages 後，`app.js` 呼叫 `info` 取得名額、截止時間、報名狀態及剩餘可租借數。
2. 使用者送出資料後，`api.js` 以 `fetch(API_URL, { method: "POST", body: JSON.stringify(data) })` 呼叫 Apps Script；不設定 `Content-Type`。
3. Apps Script 驗證欄位、同意狀態、截止時間、名額及租借數量，並在寫入前使用 Script Lock；資料寫入 `registrations`。
4. Apps Script 回傳查詢碼與報名狀態；前端顯示結果並重新呼叫 `info` 更新數字。查詢和取消需要查詢碼及 Email 都相符。
5. 管理者登入後，後台以 `adminList` 載入名單，並以 `adminSet` 開啟或關閉報名；密碼存於瀏覽器 `sessionStorage`，每次管理呼叫都會送至後端比對 Script Property。

## 設定與部署

1. 在 Apps Script 專案貼入 `gas/Code.gs`，從綁定的試算表執行 `setup()` 並授權。
2. 在 Apps Script「專案設定 → 指令碼屬性」設定 `ADMIN_PASSWORD`，再部署為網頁應用程式。
3. 將 Apps Script 部署網址填入 `config.js`：

   ```js
   const API_URL = "https://script.google.com/macros/s/AKfycbxMvrTPHOmFt-fbuLjVS-fLwgMokyVtYLmsC9EIsFJIZsghDPoy-EFUO81PVFdlHA/exec";
   ```

4. GitHub Pages 從 `main` 分支根目錄 `/` 發布。本站正式網址為 <https://WEN5019.github.io/guitar-course/>。

## API 說明

所有 POST body 均為 JSON 並包含 `action`；每個回應都包含 `ok`。`doGet` 直接回傳 `info`。成功範例中的欄位為主要回傳欄位。

| Action | 請求欄位 | 成功回應 |
|---|---|---|
| `info` | `{ "action": "info" }` | `{ ok, apiVersion, capacity, accepted, waitlist, deadline, open, guitarRentalCapacity, guitarRentalRemaining }` |
| `register` | `{ action, name, email, phone, consent: true, guitarSource: "自備" 或 "租借", level: "完全沒學過" 或 "會幾個和弦" }` | `{ ok, code, status, waitlistPosition, guitarRentalRemaining }`。正取的 `waitlistPosition` 為 `null`。 |
| `lookup` | `{ action: "lookup", code, email }` | `{ ok, registration: { code, status, name, guitarSource, level, waitlistPosition } }`。姓名會遮蔽；不回傳電話或完整 Email。 |
| `cancel` | `{ action: "cancel", code, email }` | `{ ok, status: "已取消", promotedCode, guitarRentalRemaining }`；沒有候補遞補時 `promotedCode` 為 `null`。 |
| `adminList` | `{ action: "adminList", password }` | `{ ok, registrations, info }`；管理者名單包含各筆報名欄位。 |
| `adminSet` | `{ action: "adminSet", password, open: true 或 false }` | `{ ok, open, info }`。 |

### 錯誤代碼

| 代碼 | 說明 |
|---|---|
| `INVALID` | 請求或欄位格式錯誤；另含 `field` 指出欄位。 |
| `CLOSED` | 報名已關閉或已超過截止時間。 |
| `DUPLICATE` | 同一 Email 已有一筆有效報名。 |
| `RENTAL_FULL` | 可租借吉他已額滿；提示使用者改選「自備」。 |
| `NOT_FOUND` | 查詢碼與 Email 不符，或該筆報名已取消。 |
| `UNAUTHORIZED` | 管理密碼不正確。 |
| `ADMIN_PASSWORD_NOT_SET` | Apps Script Script Properties 尚未設定 `ADMIN_PASSWORD`。 |
| `SERVER` | 後端發生未預期錯誤。 |

## 試算表欄位

### `registrations`

| 欄位 | 說明 |
|---|---|
| 時間 | 伺服器建立報名的時間 |
| 查詢碼 | 8 碼英數查詢碼 |
| 狀態 | `正取`、`候補` 或 `已取消` |
| 姓名 | 報名者姓名 |
| Email | Email（以小寫保存，用於唯一性檢查） |
| 電話 | 寫入前加單引號，保留文字與開頭 0 |
| 吉他來源 | `自備` 或 `租借` |
| 程度 | `完全沒學過` 或 `會幾個和弦` |
| 租借占用 | 規則結果：`是` 或 `否`；有效租借人數仍依正取與候補資料計算 |

### `settings`

兩欄為 `key`、`value`。`setup()` 首次建立下列預設值，重複執行不覆寫既有設定。

| key | 預設值 | 說明 |
|---|---:|---|
| `capacity` | `5` | 正取名額 |
| `deadline` | `2027-02-28T23:59:00+08:00` | 報名截止時間 |
| `open` | `true` | 報名開關；管理後台可切換 |
| `guitarRentalCapacity` | `2` | 社團可租借吉他數量 |

## 本題特殊規則：吉他租借配額

後端每次報名都在 Script Lock 內重新讀取正取與候補資料，統計 `吉他來源 = 租借` 的有效報名筆數。數量已達 `guitarRentalCapacity` 時，租借報名回傳 `RENTAL_FULL`；前端即時顯示剩餘數，但後端檢查才是最後依據。租借選擇會占用配額，即使該筆在候補名單也會計入。

取消時後端在同一把鎖內把資料狀態改為 `已取消`，不刪除資料列。該筆不再列入租借有效人數，取消者若為正取則候補第一位升為正取。回傳的剩餘數由取消後的有效租借資料重新計算，因此取消租借報名會釋出一把吉他。

## 測試紀錄

以下項目尚待部署後測試並由使用者回報結果；目前不代表已通過。

| 測試項目 | 紀錄 |
|---|---|
| 名額額滿後新報名者進入候補 | 待測 |
| 正取取消後候補第一位遞補 | 待測 |
| 同一 Email 重複報名遭拒；取消後可重報 | 待測 |
| 關閉報名後無法新增報名 | 待測 |
| 管理後台登入與名單載入 | 待測 |
| 第 3 位選「租借」遭拒，改選「自備」可報名 | 待測 |
| 報名頁可租借數量隨報名更新 | 待測 |
| 租借者取消後可租借數量加回 1 | 待測 |
