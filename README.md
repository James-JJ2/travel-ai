# 旅遊AI 跨裝置助理（PC・NB・GitHub・Google Drive）

整合 **Google 雲端硬碟原始檔案**、**GitHub 跨裝置同步**、**Chrome 直接開啟的互動網頁 (`index.html`)** 與 **AI 旅遊問答及知識累計**。

## 1. 直接用 Chrome 開啟（PC / NB 皆適用）
- 直接在檔案總管雙擊 `index.html`，即可在 Chrome 瀏覽器開啟完整系統（支援 `file://` 直接執行，不需額外啟動伺服器）。
- 內建已整合您 Google 硬碟中的 **2026 富國島六天五夜** 與 **2027 泰國曼谷六天五夜** 完整行程、餐廳圖鑑、互動地圖與行前須知。

## 2. 功能說明
- **📅 行程規劃與備選**：每日時間軸、交通轉乘時間、整日 Google 地圖路線導航、可能去的備選清單。
- **🍜 餐廳美食圖鑑**：依天數篩選、Google 評分、營業時間、必點推薦、Google 地圖一鍵開啟。
- **🗺️ 互動地圖導航**：使用 Leaflet 顯示所有景點（綠）、餐廳（橘）、飯店（藍），點擊標記即可開啟 Google 地圖或問 AI。
- **🧠 AI 累計知識庫**：將每次問 AI 得到的最新情報一鍵「存入知識庫」，持續累積您的個人旅遊資料庫。
- **✨ 雙模式 AI 問答**：
  - **外部 AI 一鍵連結（免 API Key）**：點「開啟 Gemini / ChatGPT / Perplexity」，自動帶入目前行程與景點問題。
  - **內建 Gemini AI 對話**：點右上角「⚙️ AI 設定」填入您的 Gemini API Key（僅存於本機瀏覽器 `localStorage`），即可在側邊欄直接對話並一鍵存入知識庫。

## 3. 跨裝置同步（PC ↔ NB ↔ 手機）
1. 在 GitHub 建立一個私有或公開倉庫（例如 `travel-ai`）。
2. 在本機資料夾執行：
   ```powershell
   git init
   git remote add origin https://github.com/您的帳號/travel-ai.git
   .\scripts\sync_all.ps1
   ```
3. **開啟 GitHub Pages**：到 GitHub 倉庫 `Settings -> Pages`，選擇 `main` 分支根目錄，手機與其他電腦打開網址就能隨時使用！
4. **若在網頁上新增了筆記/行程**：點右上角「💾 匯出資料」覆蓋 `data/trips.json`，再執行 `.\scripts\sync_all.ps1` 即可同步回 GitHub 與其他裝置。
