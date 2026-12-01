# 故障排查

## `{"ok":false,"error":"伺服器錯誤：could not find driver"}`

表示 PHP 沒有啟用 `pdo_mysql` 擴充（共享主機很常見，WordPress 只用 mysqli）。

- **新版已自動處理**：`config.php` 內 `'db_driver' => 'auto'` 時，偵測不到 `pdo_mysql` 會自動改用 `mysqli`（`api/lib/mysqli_compat.php` 提供相同介面）。只要把 `api/` 整個換成新版即可，不用改設定。
- **想用回 PDO**：cPanel → Select PHP Version → Extensions，勾選 `pdo_mysql`（順手把 `mysqli` 也留著），儲存後重新整理。
- 兩个都沒有時，API 會直接回一句提示要做上面這一步，不會再只丟英文錯誤。

## 其他常見狀況

| 現象 | 原因與處理 |
|---|---|
| `缺少 config.php` | 未把 `config.sample.php` 複製成 `config.php` |
| `無法連線資料庫：Access denied` | `config.php` 的 user / pass / name 不對；cPanel 建立的 DB 名稱通常有前綴，例如 `pamy_hkstock` |
| `db: missing_tables` | `schema.sql` 未在正確的資料庫執行 |
| 前端顯示「無法連接 API」 | `assets/config.js` 的 `API_BASE` 與實際路徑不符，或 API 網址被主機防火牆擋 |
| 刷新很慢 | 每隻要逐年抓 2010 至今共 17 次請求，屬正常；全部刷新用批次 3 隻 |

## 檢查主機開放了哪些擴充

開 `index.php?action=health`，回傳會列出：

```json
{"php":"8.2.36","driver":"mysqli","pdo_mysql":false,"mysqli":true,"db":"ok","missing_tables":[]}
```

`driver` 就是這次實際使用的連線方式。
