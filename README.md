# Better.SMS Hybrid 2.0.4 — 可讀程式碼

此版本是與 1.10.1 並存的獨立 iPad 網頁／Safari 書籤和 Chrome MV3 插件。2.0.4 調整 iPad、手機及電腦版面的對齊、字體、間距及控制項，保留 2.0.3 自動讀取私人老師對照的選科篩選、2.0.1 的窄彈窗調整及極矮彈窗支援；雲端資料格式不變。舊版不會被覆蓋。這個可公開源碼包只包含程式、虛構測試資料、既有虛構頁及授權；不包含真實 SMS 頁面原始碼、使用者資料、私人老師對照、密碼或 Cookie。

## 建置及測試

需 Node.js 20+、Python 3 和 npm。依賴只供本機建置／測試，產品執行時不載入第三方 CDN：

```sh
npm ci
npm run build
npm test
npm run check
```

`release/site/real/index.html` 為正式網頁，`release/site/real-extension.zip` 為獨立插件。`release/site` 亦以固定 SHA-256 保留既有虛構頁。建置不會上傳或部署。若另行安裝 Playwright 瀏覽器，可執行 `node tests/web-e2e.cjs` 及 `node tests/extension-e2e.cjs`；其學校頁面與雲端均完全模擬，不會連接真實 SMS。

`tests/profile-filter-e2e.cjs` 以虛構資料測試自動對照、選科表、核對模式及舊設定保留。`tests/popup-action-e2e.cjs` 在有圖形顯示的 Chromium 中透過 `chrome.action.openPopup()` 測試真正插件彈窗及不同螢幕大小；Linux 無顯示環境可用 `xvfb-run -a -s '-screen 0 1280x900x24' node tests/popup-action-e2e.cjs`，以 `POPUP_SCALE=2` 測試縮放。`tests/extension-update-e2e.cjs` 測試同一資料夾重新載入後保留插件 ID 和本機資料；環境變數 `OLD_HYBRID_ZIP` 可指向先前的 Hybrid 2.0.1 插件 ZIP 以測試真實升級（需要 `unzip`）。以上皆使用虛構資料。`node tests/visual-audit.cjs` 使用虛構內容核對登入、篩選、設定、卡片及月曆的多種螢幕對齊；可設 `ENGINE=webkit`、`EXTRA_WIDTHS=1` 或 `STRESS=1 VIEWPORT=small-phone` 作額外檢查。截圖預設存於 `release/layout-audit/`。SQL 本機測試使用 PGlite，依序執行 `001`／`003` migration，並以虛構對照填入 `005` 範本；`002`／`004`／`006` 以虛構帳號測試並回滾。`005` 只是範本，不含實際私人代號。不要在已有資料的專案重複執行建表 migration。

`tools/verify_online.py` 是正式上線後比對公開網址及本機輸出 bytes、標頭與 MIME 的唯讀檢查。`tools/privacy_scan.py` 可對檔案及巢狀 ZIP 作啟發式檢查；若需要比對原版私人老師代號，只應以 `--legacy-map` 在自己的裝置提供原始 `subject-filter.js` 路徑，不會列印代號。掃描不能保證找出所有可能的私人資料。

`python3 tools/prepare_static_vercel.py` 可在本機建立自包含的 `release/vercel-self-contained/`（含 public、標頭和校驗程式），不會自動上傳；稍後可由擁有者在 Vercel CLI 中連結已授權專案部署。程式目前固定指向既有兩個 Vercel 網域及既有 Supabase 專案；自行更改網域或專案時須一併檢查允許來源、CSP、雲端設定及 RLS。

## 資料與限制

- 雲端自助註冊目前關閉；使用既有 Better.SMS 雲端帳號，或由專案管理員在 Supabase Authentication 建立／確認帳號。切勿把 SMS 密碼輸入本程式或交給助理。
- iPad 書籤在用戶親自開啟的指定 SMS 頁解析資料，需回到 Better.SMS 預覽及確認才會上傳。插件需一個已登入的 SMS 學生頁；每小時同步需用戶自行啟用。兩者不要求 SMS 密碼、Cookie 或 session，也不傳私人頁面原始碼。
- 功課、提醒、完成狀態、選科／老師對照及所選月份的小測／留堂會同步至現有 Supabase 專案。以 HTTPS、登入及 RLS 隔離帳號，**並非端對端加密**；專案管理員可能讀取資料。雲端表與先前虛構資料表獨立。
- X1／X2／X3 的選項及篩選按提供的選科表；同一科目跨組或資料互相矛盾時可能無法單憑科名判斷，未能確認的項目保留並提示。可勾選「顯示全部功課／提醒（核對用）」檢查暫時隱藏的項目；篩選不刪雲端資料。選科表可能變更，請以 SMS 原頁為準。
- 程式和公開網頁不內置私人老師代號；登入後從專案的獨立共用參考表自動讀取，供數學及跨 X 組辨認。該對照可被此專案任何已登入用戶及管理員讀取，並非端對端加密。參考表不寫入個人狀態；先前個人對照保留並優先使用。下載失敗時保留不確定項目，顯示狀態並可重新讀取。
- 新插件為獨立安裝，原版的本機完成勾選及選科不會自動搬入；須重新設定／勾選。原版本機資料不受修改。若從 Hybrid 2.0.0／2.0.1／2.0.2／2.0.3 更新，先備份後把新 ZIP 內容覆蓋同一個 Hybrid 資料夾，然後在 `chrome://extensions` 重新載入；不要移除插件或覆蓋 1.10.1。重新載入後須重新登入，並檢查定時同步設定。
- 留堂有紀錄的解析尚未以真實非空頁驗證；數量不符或無法辨識時不覆蓋該月份的舊資料。所有資料請對照 SMS；iPad 實際書籤、SMS CSP、學校政策及長時間／休眠排程仍需實機驗證。
- 使用的公開 Supabase publishable key 不是服務端 secret；所有寫入走 RLS 隔離的 revision CAS RPC。衝突會拒絕而非悄悄覆蓋。清除是用空狀態覆寫並保留版本號，不代表立即清除服務商備份或日誌。

原 Better.SMS 模組依 MIT 授權，詳見 `LICENSE`。
