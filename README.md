# guitar-course

GitHub Pages 報名頁面，對應 Google Apps Script 後端 `gas/Code.gs`。

## 連接 Apps Script

部署 Apps Script 為「網頁應用程式」後，編輯 `config.js`，將 `apiUrl` 換成部署取得的 `/exec` 網址：

```js
window.APP_CONFIG = {
  apiUrl: 'https://script.google.com/macros/s/DEPLOYMENT_ID/exec'
};
```

不要在前端放入 `ADMIN_PASSWORD`。管理密碼只應存在 Apps Script 指令碼屬性中。

## 發佈至 GitHub Pages

1. 將此專案推送到 GitHub repository。
2. 在 repository 設定中開啟 Pages，選擇要發佈的分支與根目錄。
3. 等待 Pages 網址出現後，開啟頁面確認活動資訊及報名表。

在尚未設定 `apiUrl` 時，頁面會顯示後端未連接提示，且不會送出報名資料。
