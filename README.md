<div align="center">

# Better.SMS

**讓功課更清晰，讓每一天更有條理。**

為東華三院李嘉誠中學學生而設的 Chrome／Chromium 擴充功能，<br>
把 SMS 功課和提醒整理成簡潔易用的介面。

[![最新版本](https://img.shields.io/github/v/release/ltfrtx/Better.SMS?label=Release&color=0284c7)](https://github.com/ltfrtx/Better.SMS/releases/latest)
![Chrome / Chromium](https://img.shields.io/badge/Chrome%20%2F%20Chromium-Extension-475569)
![Chrome Extension](https://img.shields.io/badge/Better.SMS-Desktop-0284c7)

[下載最新版本](https://github.com/ltfrtx/Better.SMS/releases/latest) · [使用指南](docs/guide.md) · [所有版本](https://github.com/ltfrtx/Better.SMS/releases) · [BetterSMS 網站](https://bettersms.pages.dev/)

</div>

---

目前版本：**v1.18.2-alpha**

## ✨ 功能一覽

| | |
| --- | --- |
| 📚 **功課與提醒** | 分開查看、篩選日期並追蹤完成進度。 |
| 🎯 **個人選科** | 按 Math Group、X1、X2 和 X3 顯示相關項目。 |
| ⏱️ **時間分析** | 查看各科已知功課時間與預計完成時間。 |
| 📅 **月曆** | 按月份查看小測及留堂資訊。 |
| 🎨 **主題與介面** | 選擇淺色或深色，使用玻璃風格的選科、日期及功課卡片。 |

## 📥 安裝

1. 到 [最新 Release](https://github.com/ltfrtx/Better.SMS/releases/latest) 下載 **Source code (zip)** 並解壓。
2. 在 Chrome／Chromium 開啟 `chrome://extensions`，啟用 **開發人員模式**。
3. 點擊 **載入未封裝項目**，選擇解壓後**直接包含 `manifest.json`** 的資料夾。
4. 登入 [SMS 功課頁](https://sms.twghlkss.edu.hk/student/records.php?feature=homework)並重新載入，然後開啟 Better.SMS，設定自己的選科。

> 從此儲存庫或 v1.11.0 及之後的 GitHub Release 下載原始碼時，請選擇 `extension` 資料夾。較舊版本請選擇直接包含 `manifest.json` 的資料夾。更新既有插件時，先備份程式資料夾，再將新檔案複製到**原有插件資料夾**並重新載入；備份資料夾不包含瀏覽器內的設定和完成紀錄。詳見[使用指南](docs/guide.md#安裝與更新)。

## 💡 使用前請注意

- **月曆仍在適配中。** 留堂非空紀錄及真實 SMS 同步尚未完成實際驗證，請以 SMS 原頁為準。
- **資料與私隱：** 插件使用瀏覽器已登入的 SMS 工作階段，不要求或保存 SMS 密碼。功課、提醒、完成狀態及設定保存在本機瀏覽器。
- **時間估算只供參考：** 只計算已知功課時間，不包括休息等活動。
- **Hybrid 已擱置：** 手機／iPad 網頁及雲端同步版本僅供存檔參考，並非電腦版的後續正式版。

## 🛠️ 開發與測試

源碼及測試位於 [`extension/`](extension/)。需要 Node.js 和 npm：

```sh
cd extension
npm ci
npm run check
npm test
```

完整功能、使用限制及更新方法請參閱[使用指南](docs/guide.md)。

### 介紹網站

網站原始碼位於 [`website/`](website/)，可在專案根目錄以 `python3 -m http.server 8000 --directory website` 本機預覽。執行網站測試前，請先依上方步驟安裝開發依賴，再執行 `node --test ../website/tests/*.test.cjs`（位於 `extension` 資料夾時）。

---

[MIT License](LICENSE) · [查看版本更新](https://github.com/ltfrtx/Better.SMS/releases)
