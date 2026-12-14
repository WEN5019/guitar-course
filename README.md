# 第 5 題｜吉他入門課活動報名系統

社團開設八週吉他入門課，沒有吉他的人可以向社團租借。報名者可選擇自備或租借吉他，並填寫目前程度。

| 項目 | 內容 |
|---|---|
| 作者 | 資通四勤 121271008 【林文皓】 |
| GitHub 儲存庫 | [WEN5019/guitar-course](https://github.com/WEN5019/guitar-course) |
| GitHub Pages | [開啟報名頁](https://wen5019.github.io/guitar-course/) |
| 試算表檢視 | [Google 試算表](https://docs.google.com/spreadsheets/d/1NmE3h8E033VnWRaWma5HDXGebgRsDUVYKpki1l6amyM/edit?gid=235995386#gid=235995386) |
| Apps Script API | [網頁應用程式](https://script.google.com/macros/s/AKfycbxMvrTPHOmFt-fbuLjVS-fLwgMokyVtYLmsC9EIsFJIZsghDPoy-EFUO81PVFdlHA/exec) |
| 前端版本 | v8 |
| Apps Script 原始碼版本 | `gas/Code.gs` 的 `API_VERSION = 3` |

> 目前已部署的 `/exec` `info` 回應為 API v2，前端會兼容其 `registeredCount`、`rentalCapacity`、`rentalAvailable` 等欄位，並顯示伺服器回傳的 API 版本。儲存庫中的 `gas/Code.gs` 是 API v3 原始碼；若要讓線上 API 也回傳 v3 欄位，需在 Apps Script 建立新版本並更新部署。

## 架構與報名流程

```mermaid
flowchart LR
  U[報名者／管理者瀏覽器] -->|讀取 HTML、CSS、JavaScript| P[GitHub Pages<br/>index.html、admin.html]
  P -->|POST JSON，不設定 Content-Type| A[Google Apps Script<br/>gas/Code.gs]
  A -->|讀取設定、統計、寫入或更新報名| S[(Google 試算表<br/>registrations、settings)]
  S -->|資料與設定| A
  A -->|JSON：結果、狀態、剩餘租借數| P
```

1. 瀏覽器載入 GitHub Pages，`app.js` 透過 `api.js` 呼叫 `info`，顯示名額、截止時間、開放狀態和可租借吉他數量。
2. 報名者送出資料後，`api.js` 以 `fetch(API_URL, { method: "POST", body: JSON.stringify(data) })` 呼叫 Apps Script；請求不設定 `headers`。
3. Apps Script 在 Script Lock 內重新驗證欄位、同意狀態、截止時間、重複 Email、正取名額與租借配額，再把一筆報名寫入 `registrations`。
4. Apps Script 回傳 8 碼查詢碼、正取或候補狀態及租借剩餘量。前端顯示結果，再讀取 `info` 更新頁面數字。
5. 查詢和取消都要求查詢碼及 Email 相符。取消會把狀態改成「已取消」；若取消的是正取，候補第一位會遞補。租借名額依有效正取及候補資料重新計算。
6. 管理者登入後，後台呼叫 `adminList` 顯示名單，以 `adminSet` 開啟或關閉報名。管理密碼僅暫存在該分頁的 `sessionStorage`，每次管理操作都會送至後端比對 Script Property。

## 部署與設定

- 前端以 GitHub Pages 的 `main` 分支根目錄 `/` 發布。
- `config.js` 只有一行 `const API_URL = "…";`，目前指向 Apps Script 網頁應用程式 `/exec`。
- Apps Script 透過試算表中的「擴充功能 → Apps Script」開啟；執行 `setup()` 建立工作表並授權。
- 在 Apps Script「專案設定 → 指令碼屬性」設定 `ADMIN_PASSWORD`。密碼不要寫進前端或儲存庫。

## API 說明

以下請求與欄位以儲存庫中的 `gas/Code.gs` API v3 為準。所有 POST 請求都是 JSON，並以 `action` 指定動作；所有回應都包含 `ok`。`doGet` 直接回傳 `info`。

| Action | 請求內容 | 成功回應 |
|---|---|---|
| `info` | `{ "action": "info" }` | `apiVersion`、`capacity`、`confirmedCount`、`waitlistCount`、`deadline`、`open`、`guitarRentalLimit`、`guitarRentalAvailable`。 |
| `register` | `{ "action": "register", "name": "…", "email": "…", "phone": "09xxxxxxxx", "consent": true, "guitarSource": "自備", "level": "完全沒學過" }`。`guitarSource` 可為 `自備` 或 `租借`；`level` 可為 `完全沒學過` 或 `會幾個和弦`。 | `{ ok, code, status, waitlistPosition, guitarRentalAvailable }`。正取時 `waitlistPosition` 為 `null`；候補時回傳順位。 |
| `lookup` | `{ "action": "lookup", "code": "8碼查詢碼", "email": "報名 Email" }` | `{ ok, registration: { code, status, name, guitarSource, level } }`。姓名遮蔽，不回傳電話或完整 Email。 |
| `cancel` | `{ "action": "cancel", "code": "8碼查詢碼", "email": "報名 Email" }` | `{ ok, status: "已取消", guitarRentalAvailable }`。正取取消時，候補第一位遞補。 |
| `adminList` | `{ "action": "adminList", "password": "管理密碼" }` | `{ ok, registrations }`，包含名單欄位。 |
| `adminSet` | `{ "action": "adminSet", "password": "管理密碼", "open": true }` | `{ ok, open }`；`open` 必須是布林值。 |

### 錯誤代碼

| 代碼 | 說明 |
|---|---|
| `INVALID` | 請求或欄位格式錯誤；`field` 會指出欄位。 |
| `CLOSED` | 報名已關閉或已超過截止時間。 |
| `DUPLICATE` | 同一 Email 已有一筆有效報名。 |
| `RENTAL_FULL` | 租借名額已滿，請改選「自備」。 |
| `NOT_FOUND` | 查詢碼與 Email 不符、資料不存在或報名已取消。 |
| `UNAUTHORIZED` | 管理密碼不正確。 |
| `ADMIN_NOT_CONFIGURED` | Apps Script 指令碼屬性尚未設定 `ADMIN_PASSWORD`。 |
| `SERVER` | 後端發生未預期錯誤。 |
| `NETWORK` | 前端連線失敗（前端訊息，不是後端錯誤代碼）。 |

## 試算表欄位

### `registrations`

每筆報名一列，欄位依序如下：

| 欄位 | 說明 |
|---|---|
| 時間 | 伺服器建立報名的時間。 |
| 查詢碼 | 8 碼英數查詢碼。 |
| 狀態 | `正取`、`候補` 或 `已取消`。 |
| 姓名 | 報名者姓名。 |
| Email | 報名 Email，用於重複報名檢查和查詢驗證。 |
| 電話 | 寫入前加單引號，保留文字格式與開頭的 0。 |
| 吉他來源 | `自備` 或 `租借`。 |
| 程度 | `完全沒學過` 或 `會幾個和弦`。 |
| 租借名額占用 | 結果欄位：租借為 `是`，自備為 `否`。有效租借數仍以狀態和吉他來源即時統計。 |

### `settings`

兩欄為 `key`、`value`。`setup()` 建立預設值，重複執行不覆寫已有設定。

| key | 預設值 | 說明 |
|---|---:|---|
| `capacity` | `5` | 正取名額。 |
| `deadline` | `2027-02-28T23:59:00+08:00` | 報名截止時間。 |
| `open` | `true` | 報名開關；管理後台可切換。 |
| `guitarRentalLimit` | `2` | 社團可租借吉他數量。 |

管理密碼存在 Apps Script 指令碼屬性 `ADMIN_PASSWORD`，不放在試算表或前端程式碼中。

## 本題特殊規則：兩把吉他租借配額

後端在 `register` 的 Script Lock 內重新統計狀態為「正取」或「候補」且 `吉他來源 = 租借` 的報名。已占用兩把時，新的租借報名回傳 `RENTAL_FULL` 並提示改選自備。候補租借同樣占用一把，因此並行送出的報名也不會超額。前端顯示剩餘數量只供即時參考，後端鎖定後重新計算才是最後判斷。

`cancel` 會在同一把 Script Lock 內把原列改成「已取消」，不刪資料；取消的租借者立即不再計入租借統計，因此可租借數量加回一。若取消者原為正取，後端會把候補第一位改為正取。

## 測試紀錄

以下項目由使用者手動測試後回報；完成回報前都標示為待測，不能視為已通過。

| 測試項目 | 紀錄 |
|---|---|
| 額滿後報名進入候補 | 待回報 |
| 正取取消後候補第一位遞補 | 待回報 |
| 同一 Email 重複報名被拒絕 | 待回報 |
| 關閉報名後無法新增報名 | 待回報 |
| 管理後台登入及名單載入 | 待回報 |
| 第 3 位選「租借」被拒絕，改選「自備」可以報名 | 待回報 |
| 報名頁顯示的可租借數量會跟著變 | 待回報 |
| 租借者取消後可租借數量加回 1 | 待回報 |
