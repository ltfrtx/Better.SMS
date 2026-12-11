# Better.SMS Hybrid 2.0.5 — 可讀程式碼

獨立的 iPad／Safari 網頁和 Chrome MV3 插件，與原版 1.10.1 並存。2.0.5 改用裝置配對，簡化 iPad 介面，保留既有雲端狀態、選科篩選及 2.0.4 的響應式版面。日常使用不需要輸入 Better.SMS 雲端帳密；SMS 網站本身仍需登入。

公開源碼包只含程式、虛構測試資料、虛構頁面及授權，不含真實 SMS 原始頁面、用戶資料、私人老師參考對照、配對碼、密碼或 Cookie。

## 建置和測試

需 Node.js 20+、Python 3 和 npm；正式產品不依賴第三方 CDN。

```sh
npm ci
npm run build
npm test
npm run check
node tests/pair-flow-e2e.cjs
node tests/web-e2e.cjs
node tests/profile-filter-e2e.cjs
node tests/extension-e2e.cjs
```

瀏覽器測試需另行安裝 Playwright 的 Chromium／WebKit。所有測試中的學校頁面、參考對照、帳號和雲端均為虛構或模擬。`tests/popup-action-e2e.cjs` 用 Chromium 的真正插件彈窗；在 Linux 可用 `xvfb-run -a -s '-screen 0 1280x900x24' node tests/popup-action-e2e.cjs`，並以 `POPUP_SCALE=2` 或 `4` 測試極小空間。`tests/extension-update-e2e.cjs` 測試同資料夾更新；`OLD_HYBRID_ZIP` 可指向上一版插件 ZIP。`tests/visual-audit.cjs` 可設 `ENGINE=webkit`、`EXTRA_WIDTHS=1` 或 `STRESS=1` 檢查佈局。

`npm test` 包含 PGlite 遷移、安全與虛構配對測試。`tests/pair-concurrency.py` 只適用其指定路徑的全新隔離 PostgreSQL 測試資料庫，不得指向正式資料庫。`sql/005_subject_reference_template.sql` 僅是範本，不含私人代號；不要在已有資料的專案重複執行建表 migration。

輸出位於 `release/site/real/` 和 `release/site/real-extension.zip`。`tools/prepare_static_vercel.py` 在本機產生自包含的部署候選，不會部署。`tools/verify_online.py` 只讀比對公開網站檔案及標頭；`tools/privacy_scan.py` 啟發式檢查檔案及巢狀 ZIP，並非完整私隱保證。

## 配對與資料保護

- 舊版帳號以一次性驗證呼叫 `bettersms_pair_enroll_v1`，將新配對碼連接至原有 owner；不搬移或重設原資料。若舊瀏覽器工作階段仍可用可自動轉移，否則可在「取回舊資料」輸入一次舊 Better.SMS 雲端帳密，或在已配對空間匯入先前 JSON 備份。不要輸入 SMS 密碼。
- 新空間需管理員提供單次私人邀請；伺服器不開放公開註冊。裝置以安全亂數產生 256-bit 配對碼。伺服器只保存雜湊；配對碼是 bearer credential，持有人可讀寫該空間。網頁使用 localStorage，插件使用受限於可信插件環境的 `chrome.storage.local`；清除儲存或卸載可能使本機配對消失。它不提供安全硬體保管或端對端加密。
- 另一部裝置以配對碼或私密連結連接。連結的配對碼放在 URL fragment，頁面讀取後清除 fragment；請勿公開連結。更換配對碼會撤銷同空間的舊碼；若伺服器已更換但回覆遺失，裝置會保存新舊碼並在下次連線時恢復。解除單一裝置不刪除雲端資料。若所有配對碼及備份都遺失，可能無法自行取回；應妥善備份。
- `sql/007_pairing.sql` 為附加 migration：匿名角色不得直接選取狀態、對照、配對或邀請表；必須經受限的 security-definer RPC 驗證配對碼。新空間由私密邀請建立隨機 owner UUID；原 Auth 帳號及其 RLS、RPC、資料保持不變。持有舊帳密的人仍可透過一次性認證重新註冊配對碼。每次狀態寫入使用 revision CAS，衝突不會悄悄覆蓋。
- HTTPS 和存取控制不是端對端加密；專案管理員及服務提供者可能接觸資料或診斷日誌。不要公開配對碼、備份、SMS 密碼、Cookie 或未遮蓋個資的截圖。配對碼不等同裝置綁定或硬體金鑰。
- 私人老師參考對照不隨公開程式發佈；有效配對碼及專案管理員可存取。參考資料不寫入個人狀態，舊有個人對照保留並優先使用。無法確認的選科項目會保留。
- 插件和 iPad 書籤只傳解析後項目，不要求 SMS 密碼或 Cookie，也不傳完整私人 HTML。iPad 上傳前須預覽及確認。原版 1.10.1 的本機選科和完成狀態不會自動搬入。
- 留堂非空頁解析尚未以真實樣本驗證；不完整時保留舊資料。iPad 實機、SMS CSP／學校政策，以及長時間或睡眠後的定時同步仍須在實際環境驗證。清除雲端資料不保證即時清除服務商備份或日誌。

原 Better.SMS 模組依 MIT 授權，詳見 `LICENSE`。
