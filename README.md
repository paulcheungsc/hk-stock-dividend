# 港股派息參考（前端）

這個 repo 只有**前端靜態頁**，部署在 GitHub Pages。後端是 PHP + **SQLite**，放在自己的主機 `pamy.com.hk/stock-api/`（GitHub Pages 不能跑 PHP）。

```
index.html            唯一入口
assets/config.js      ← 前端唯一要改的設定檔（API_BASE）
assets/app.js
assets/styles.css
```

## 一、接上後端

1. 把後端 `api/` 上傳到主機，成為 `https://pamy.com.hk/stock-api/`（SQLite 版：不用建 MySQL 庫、不用匯入 SQL，第一次打開 `index.php?action=health` 會自動建立 `data/hkstock.sqlite`、自動建表、自動匯入 34 隻股票）。
2. 打開 `https://pamy.com.hk/stock-api/index.php?action=health`，確認回 `{"ok":true,..."driver":"sqlite","stocks":34}`。
3. 改 `assets/config.js`：

```js
window.APP_CONFIG = {
  API_BASE: "https://pamy.com.hk/stock-api/index.php",
  API_KEY: "",
};
```

## 二、開啟 GitHub Pages

Repo → Settings → Pages → Source 選 `Deploy from a branch` → 分支 `main`、資料夾 `/ (root)` → Save。
網址：`https://paulcheungsc.github.io/hk-stock-dividend/`

`.nojekyll` 已包含，避免 Jekyll 處理靜態檔。

## 三、功能

- 總覽：34 隻股票，18 欄（現價、52 週高／低、市值、EPS、PE、3／5／10 年變動、年均變動、最新派息與股息率…），可搜尋、排序、按組別篩選。
- 新增：輸入股票號碼即抓騰訊財經即時行情入庫；可即時預覽。
- 組別：9 個預設組（銀行／保險／公用事業／汽車與科技硬件／地產／基建與工業／科網／美股／綜合），可自建、改名、刪除並把成員移去別組。
- 詳情頁：派息變化、盈利增長、股價變化三個圖表（雙軸），加一張可編輯的年度明細（派息、派息率、盈利金額、盈利增長、首日開市、末日收市）。
- 比較頁：按組別或自選股票並排比較，柱狀圖看股息率與 3 年變動。
- 刷新：單隻或全部（每批 3 隻，34 隻約 2–4 分鐘，含逐年歷史日線）。

## 四、資料口徑

- 即時報價／52 週高低／PE／市值：騰訊財經 `qt.gtimg.cn`。
- EPS：現價 ÷ PE 推算，介面標示「推算」。
- 年度價格：騰訊歷史日線，**後復權**，逐年抓 2010 至今；3／5／10 年變動＝最新收市對比 N 年前收市，整條序列同基準。
- 年度派息、派息率、盈利：來自 Stock.xlsx（已剔除 11 格公式拖拽錯值），缺的年份顯示「—」，可在詳情頁補錄。

## 五、後端檔案

完整的 PHP 後端（`api/index.php`、`lib/*.php`、`schema.sql`、`seed.json`、README 部署全文）在交付的 `hk-stock-dividend.zip` 內，不放在這個 repo，避免 GitHub Pages 目錄出現無用的 PHP 檔。
