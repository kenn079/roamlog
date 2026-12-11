# RoamLog 全方位升級設計規格書 (2026-12-04)

## 1. 背景與目標
RoamLog 為結合「點亮世界地圖 × 拍立得手帳 × 旅程日誌 × 雲端雙向同步」的雙模旅遊記錄應用（支援本地 Express + SQLite 後端，以及 GitHub Pages 無後端純前端靜態模式）。

本次升級旨在一次解決程式碼審查發現的所有隱性 Bug、型別缺口、同步資料覆蓋風險、靜態儲存容量上限，並補齊使用者日常最需要的編輯、搜尋排序、軌跡管理、防誤刪與地圖路線對焦體驗。

## 2. 升級範疇（六大面向）

### 2.1 型別安全與印章館徽章修正
- 清零所有 `tsc --noEmit` 型別錯誤（共 13 處），並在 `package.json` 新增 `typecheck` 指令。
- 修正 `src/client/lib/badges.ts` 中圓夢徽章 (`b-wish-fulfilled`) 判斷條件：支援 `Boolean(w.fulfilledFootprintId)`（並相容舊測試資料 `fulfilled` 屬性）。
- 修正 `src/client/App.tsx` 資料流：將「全量足跡 (`allFootprints`)」與「全量心願（含已實現，`allWishes`）」獨立保存並傳遞給 `StampCabinetModal`，確保套用年份／國家／旅伴／旅程篩選時，印章館徽章進度不會縮水，且已實現的心願能正確解鎖徽章。

### 2.2 雲端雙向同步引擎與刪除墓碑補完
- 在 `Footprint`、`Wish`、`Trip`、`Companion` 型別加入選填 `updatedAt?: string`，每次更新時寫入最新 ISO 時間戳。
- 升級 `src/client/lib/syncEngine.ts`：
  - `serializeForDiff` 完整納入標題、日期、筆記、評分、照片清單、旅伴、心願分類與圓夢狀態、旅程狀態與每日站點明細、軌跡點數與距離，避免修改內容後漏判 `localChanged` / `remoteChanged`。
  - `mergeFootprints`、`mergeWishes`、`mergeCompanions` 依據 `updatedAt || createdAt` 決定較新欄位，同時保留照片與旅伴聯集。
  - `mergeTrips` 改為深度合併 `days` 與 `day.items`（過濾 `deletedIds` 墓碑，保留打卡綁定 `footprintId`、時間、排序與備註），避免雙裝置同日新增站點互相覆蓋。
- 升級 `App.tsx`、`TripsView.tsx`、`TimelineImportModal.tsx`：
  - 刪除旅程 (`Trip`)、行程站點 (`TripItem`)、軌跡 (`Trail`) 時同步寫入本地與雲端刪除墓碑 (`recordLocalDeletedId` + `deleteFromFirebase`)。
  - 新增、編輯、排序旅程／站點／足跡／心願／軌跡後自動觸發雲端同步。

### 2.3 靜態模式 IndexedDB 儲存升級與後端上傳防護
- 新增 `src/client/lib/localStore.ts`（或內建於 `api.ts`）：在靜態模式下以 IndexedDB (`roamlog_static_db`) 作為主儲存引擎，啟動時自動無縫遷移舊版 `localStorage` (`roamlog_static_store_v1`) 資料，並保留記憶體快取與 `localStorage` 降級機制，突破瀏覽器 5MB 容量限制，防止多張拍立得照片無聲遺失。
- 後端 `src/server/app.ts` `/api/photos` 限制允許的圖片 MIME 子類型白名單（`jpeg`, `jpg`, `png`, `webp`, `gif`, `avif`, `heic`），拒絕 `svg+xml` 或非法字元副檔名，防止 XSS 與路徑穿越風險。
- 後端 `src/server/repository.ts` 支援儲存與回傳 `updatedAt` 欄位（透過自動欄位遷移 `ALTER TABLE ... ADD COLUMN updated_at TEXT` 相容既有資料庫），並為常用查詢欄位建立索引與檔案模式 WAL。

### 2.4 拍立得編輯、心願編輯、軌跡管理與搜尋防呆
- `PolaroidModal.tsx`：
  - 新增內嵌「編輯回憶」模式（可修改標題、造訪日期、城市／國家、1–5 星評分、隨筆短評、旅伴標籤、新增或移除照片）。
  - 支援鍵盤 `Escape` 關閉、左右鍵切換多張照片與上下張按鈕。
  - 將單擊即刪改為內嵌兩段式防誤刪確認（「確定刪除」／「取消」）。
- `WishCardModal.tsx`：
  - 新增內嵌「編輯心願」模式（可修改標題、分類、城市／國家、備註）。
  - 改用一致的內嵌兩段式防誤刪確認（取代原生 `window.confirm`）。
- `TimelineImportModal.tsx`：
  - 新增「已匯入軌跡管理」區塊，顯示目前軌跡總數與總里程，支援單條軌跡刪除與「清空全部軌跡」兩段式確認。
- `WorldMapView.tsx` 底部拍立得牆：
  - 新增關鍵字即時搜尋（比對標題、城市、國家、隨筆、旅伴）與排序切換（最新造訪／最早造訪／最高評分），卡片刪除鈕加入兩段式防誤觸確認。

### 2.5 地圖自動縮放對焦與旅程本編輯排序
- `WorldMapView.tsx`：
  - 當 `routeCoordinates` 更新且非空時，自動呼叫 `map.fitBounds`（單點則 `flyTo`）平滑聚焦至旅程路線或導航站點。
  - 地圖角落新增「重置全球視野／定位目前位置」快捷控制鈕。
  - 新增 `isWebGLSupported()` 預檢，在無 WebGL 環境（如測試環境 jsdom 或舊裝置）直接優雅切換至 2D SVG 互動地圖，消除無謂的 Canvas 錯誤堆疊輸出。
- `TripsView.tsx`：
  - 支援編輯旅程標題、出發日、狀態標籤（規劃中／旅途中／已完成）與旅程總結筆記。
  - 支援行程站點上下移動調整順序（串接 `api.reorderTripItems`），以及旅程／站點兩段式刪除確認。

### 2.6 打包分塊與靜態部署同步
- `vite.config.ts` 設定 Rollup `manualChunks` 將 `maplibre-gl`、`firebase`、`react` 拆分為獨立快取區塊，保留 `assets/app.js` 入口相容 GitHub Pages 根目錄 `index.html`，並在建置後更新 `index.html` 快取版本參數。
