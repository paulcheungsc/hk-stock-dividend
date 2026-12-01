/**
 * 前端設定 —— 部署到 GitHub Pages 後，唯一需要改的就是這個檔案。
 */
window.APP_CONFIG = {
  // 你的 PHP API 位址（pamy.com.hk 上的 stock-api 資料夾）
  API_BASE: "https://pamy.com.hk/stock-api/index.php",

  // 如果 config.php 裡設了 api_key，這裡要填同一個字串；留空表示不驗證
  API_KEY: "",

  // 首頁標題旁的說明文字
  SITE_NOTE: "資料來源：騰訊財經（即時報價與歷史日線）"
};
