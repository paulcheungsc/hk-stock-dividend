# 港股派息參考（Hong Kong Dividend Reference）

前端靜態頁放 GitHub Pages，後端 PHP + MySQL 放自己主機（pamy.com.hk）。前後端分離的好處是：前端改版不用碰伺服器，數據庫和行情抓取留在自己的 PHP 主機，不受 GitHub Pages 只有靜態檔的限制。

```
/                     前端（GitHub Pages 根目錄）
├── index.html        唯一入口
├── assets/
│   ├── config.js     ← 唯一要改的設定檔（API 位址）
│   ├── app.js
│   └── styles.css
└── api/              後端（上傳到 pamy.com.hk/stock-api/，原始備份見交付 zip）
    ├── index.php     API 入口
    ├── config.php    （由 config.sample.php 複製，不進 Git）
    ├── schema.sql    資料表結構
    ├── seed.json     由 Stock.xlsx 清洗出的 34 隻初始資料
    └── lib/          db.php / fetcher.php / repo.php
```

---

## 一、後端部署（pamy.com.hk）

### 1. 建立資料夾

用 FTP / cPanel 檔案管理員，在網站根目錄建立 `stock-api`，把 `api/` 內所有檔案上傳進去：

```
public_html/stock-api/index.php
public_html/stock-api/lib/*.php
public_html/stock-api/schema.sql
public_html/stock-api/seed.json
public_html/stock-api/config.php
```

### 2. 建立資料庫

cPanel → MySQL 資料庫，建立一個資料庫和使用者（記下 host / db / user / pass）。進入 phpMyAdmin，選中該資料庫，執行 `schema.sql` 全文。

會建出五張表：

| 資料表 | 用途 |
|---|---|
| `hkstock_groups` | 組別 |
| `hkstock_stocks` | 股票基本資料與即時行情 |
| `hkstock_dividends` | 每年每股派息、派息率 |
| `hkstock_financials` | 每年盈利金額、盈利增長率 |
| `hkstock_prices` | 每年首日開市價、末日收市價、年度變動 |

### 3. 填設定

複製 `config.sample.php` 為 `config.php`，填入資料庫帳密。`cors_origins` 建議改成你的 Pages 網址：

```php
'cors_origins' => ['https://你的帳號.github.io'],
```

> 想加一層寫入保護，就在 `api_key` 填一個自訂字串，並在前端 `assets/config.js` 的 `API_KEY` 填同一個值。留空則不驗證。

### 4. 檢查

瀏覽器打開：

```
https://pamy.com.hk/stock-api/index.php?action=health
```

回 `{"ok":true,"data":{"php":"8.2.x","db":"ok",...}}` 就代表連線正常。

### 5. 匯入初始資料

在同樣的網址後面接 `action=seed`，用 POST 呼叫一次（用 Postman、curl，或瀏覽器 console）：

```bash
curl -X POST https://pamy.com.hk/stock-api/index.php?action=seed
```

會建立 9 個組別、34 隻股票，以及 Excel 內的年度派息／派息率／盈利增長率。重複執行不會重複寫入。

### 6. 抓第一次行情

打開前端後按「全部刷新」，或逐隻按「刷新」。全部刷新是每批 3 隻排隊執行，34 隻大約需要 2–4 分鐘（每隻要逐年抓 2010 至今的日線）。

---

## 二、前端部署（GitHub Pages）

1. 程式碼已在這個 repo 的 `main` 分支（根目錄就是前端）。
2. Repo → Settings → Pages → Source 選 `Deploy from a branch`，分支 `main`、資料夾 `/ (root)`。
3. 打開 `https://你的帳號.github.io/hk-stock-dividend/`。
4. 如果 API 未設定好，頁面會提示「無法連接 API」，改 `assets/config.js` 的 `API_BASE` 再推一次即可。

`.nojekyll` 已包含，避免 GitHub 用 Jekyll 處理靜態檔。

---

## 三、API 一覽

所有請求都是 `index.php?action=xxx`，回傳 `{ok:true,data:...}` 或 `{ok:false,error:"..."}`。

| action | 方法 | 說明 |
|---|---|---|
| `health` | GET | 檢查 PHP / 資料表 |
| `groups` | GET | 組別連成員數 |
| `groups.create` / `groups.update` / `groups.delete` | POST | 組別管理（刪除時 `move_to` 指定股票移到哪組） |
| `stocks` | GET | 全部股票（含組名、最新派息、股息率） |
| `stock&code=0700` | GET | 單股 + 年度明細 |
| `preview&code=0700` | GET | 只抓行情不寫庫，供新增前預覽 |
| `stocks.create` | POST | 輸入代號 → 抓行情 → 入庫 |
| `stocks.update` | POST | 改名稱／組別／手動覆寫欄位 |
| `stocks.delete` | POST | 刪股票與其年度資料 |
| `stocks.refresh` | POST | 重抓行情＋2010 至今年度價格，重算 3/5/10 年變動 |
| `stocks.refreshAll` | POST | 分批刷新（`offset`、`limit`） |
| `yearly.save` | POST | 新增／修改某年派息、盈利、首日開市、末日收市 |
| `yearly.delete` | POST | 刪某年 |
| `compare&groups=1,2` / `compare&stocks=0700,0005` | GET | 比較用清單 |
| `seed` | POST | 匯入 `seed.json` |

---

## 四、資料來源與計算口徑

- **即時報價**：騰訊財經 `qt.gtimg.cn`，取現價、升跌、52 週高／低、PE、市值。
- **EPS**：來源沒有直接給，用「現價 ÷ PE」推算，介面標示「推算」。
- **年度價格**：騰訊歷史日線，逐年抓取（接口一次只接受一個年度區間）。價格為**後復權**，已調整拆股與派息，所以 3／5／10 年變動是總回報概念，會高於純股價變動。
- **年度派息／派息率／盈利**：來自 Excel 匯入與手動補錄，**沒有**自動抓取來源。缺的年份顯示「—」，不補 0。
- **3／5／10 年變動**：最新後復權收市價 對比 N 年前最後一個交易日收市價。
- **Ave Change of Year**：各年度變動% 的算術平均。

## 五、已知限制

- 港股年度派息、盈利金額目前無免費穩定來源，需手動補錄或之後接其他資料商。
- 全部刷新會對外部接口發很多請求，建議避開收市後高峰，也不要連續狂按。
- 若主機封鎖對外 HTTP（少數共享主機會），刷新會失敗，需請主機商開放 `qt.gtimg.cn`、`web.ifzq.gtimg.cn` 的出站連線。

---

## 六、交付前已在本機驗證（PHP 8.1 + MariaDB 10.6）

| 項目 | 結果 |
|---|---|
| `?action=health` | 通過，五張表齊全 |
| `?action=seed` | 寫入 9 組、34 隻 |
| `?action=stocks` | 34 隻全部有現價，`chg3y` 34/34 有值 |
| `?action=stocks.refresh`（01398） | 17 年歷史，3年 +64.67%／5年 +66.60%／10年 +96.38%／年均 +4.96% |
| `?action=stocks.refresh`（00005） | 17 年，3年 +62.60%／5年 +94.98%／10年 +92.12% |
| `?action=stocks.refresh`（00700） | 17 年，3年 +20.70%／5年 −12.52%／10年 +111.94% |
| 美股 TSLA / NIO | TSLA 16 年、NIO 9 年（上市較晚，10 年變動留空） |
| `stocks.refreshAll` 分 12 批跑完 34 隻 | 0 失敗，每批 3 隻約 12–15 秒 |
| 前端（總覽／詳情／比較） | 34 行表格、9 張組別卡、3 個圖表、18 行年度明細、組別與股票兩種比較皆正常 |

### 種子資料的清理

你的 Excel 有一批由公式拖拽造成的錯值（同一數值出現在不同股票的同一年，例如匯豐 2014 派息被拖成工商銀行的 0.324042）。匯入前已剔除 11 格：

- 匯豐 2016 派息率 7.1429（714%，不合理）
- 2628、0005、0200、NIO、1800 與其他股票重複的派息值
- 長和 2018 唯一一筆 0.08（與「派息率 × EPS」差 10 倍）

另外所有 `0` 與負數都已視為「無資料」改存 NULL，因此介面顯示「—」而不是 0。缺的年份請在詳情頁的年度明細直接補，補完按「儲存」即可。

> 派息金額現在會連同所屬年份一起顯示（例：`3.799 2013`），避免把舊年派息誤讀成最新派息。
