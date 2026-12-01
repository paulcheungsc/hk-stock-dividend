/* 港股派息參考 — 前端（原生 JS，無需建置） */
(function () {
  "use strict";

  const CFG = window.APP_CONFIG || {};
  const API_BASE = CFG.API_BASE || "";
  const API_KEY = CFG.API_KEY || "";
  const app = document.getElementById("app");
  const toastEl = document.getElementById("toast");

  const state = {
    groups: [],
    stocks: [],
    group: null,
    q: "",
    sort: "code",
    dir: "asc",
    charts: [],
    compareMode: "group",
    compareSel: new Set(),
    busy: false,
  };

  // ---------- 小工具 ----------
  const $ = (sel) => document.querySelector(sel);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function isNum(v) { return v !== null && v !== undefined && v !== "" && !isNaN(Number(v)); }
  function n(v) { return isNum(v) ? Number(v) : null; }

  function num(v, d) {
    const x = n(v);
    if (x === null) return '<span class="muted">—</span>';
    return x.toLocaleString("zh-HK", { minimumFractionDigits: d === undefined ? 2 : d, maximumFractionDigits: d === undefined ? 2 : d });
  }

  function pct(v, d) {
    const x = n(v);
    if (x === null) return '<span class="muted">—</span>';
    const cls = x > 0 ? "up" : x < 0 ? "down" : "";
    const sign = x > 0 ? "+" : "";
    return `<span class="${cls}">${sign}${x.toFixed(d === undefined ? 2 : d)}%</span>`;
  }

  // 股息率分檔：<4% 黑、4%–8% 黃、>8% 紅
  function yieldBand(v) {
    const x = n(v);
    if (x === null) return "y-none";
    if (x > 8) return "y-hi";
    if (x >= 4) return "y-mid";
    return "y-lo";
  }

  function yieldCell(v, d) {
    const x = n(v);
    if (x === null) return '<span class="muted">—</span>';
    return `${x.toFixed(d === undefined ? 2 : d)}%`;
  }

  function cap(v) {
    const x = n(v);
    if (x === null) return '<span class="muted">—</span>';
    if (x >= 1e12) return (x / 1e12).toFixed(2) + " 萬億";
    if (x >= 1e8) return (x / 1e8).toFixed(2) + " 億";
    if (x >= 1e4) return (x / 1e4).toFixed(1) + " 萬";
    return x.toFixed(0);
  }

  function toast(msg, isError) {
    toastEl.textContent = msg;
    toastEl.className = "toast show" + (isError ? " error" : "");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toastEl.className = "toast"; }, 2600);
  }

  async function api(action, opts) {
    opts = opts || {};
    const url = new URL(API_BASE);
    url.searchParams.set("action", action);
    if (opts.params) {
      Object.keys(opts.params).forEach((k) => {
        if (opts.params[k] !== undefined && opts.params[k] !== null && opts.params[k] !== "") {
          url.searchParams.set(k, opts.params[k]);
        }
      });
    }
    const headers = {};
    if (opts.body) headers["Content-Type"] = "application/json";
    if (API_KEY) headers["X-Api-Key"] = API_KEY;
    let res;
    try {
      res = await fetch(url.toString(), {
        method: opts.body ? "POST" : "GET",
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      throw new Error("無法連接 API，請檢查 assets/config.js 內的 API_BASE 是否正確");
    }
    let json;
    try {
      json = await res.json();
    } catch (e) {
      throw new Error("API 回應格式不正確（HTTP " + res.status + "）");
    }
    if (!json.ok) throw new Error(json.error || "請求失敗");
    return json.data;
  }

  function destroyCharts() {
    state.charts.forEach((c) => { try { c.destroy(); } catch (e) {} });
    state.charts = [];
  }

  function navHighlight(name) {
    document.querySelectorAll("[data-nav]").forEach((a) => {
      a.classList.toggle("active", a.getAttribute("data-nav") === name);
    });
  }

  // ---------- 路由 ----------
  function route() {
    const hash = location.hash.replace(/^#/, "") || "/";
    destroyCharts();
    if (hash.startsWith("/stock/")) {
      const code = decodeURIComponent(hash.split("/")[2] || "");
      navHighlight(null);
      renderDetail(code);
    } else if (hash.startsWith("/compare")) {
      navHighlight("compare");
      renderCompare();
    } else {
      navHighlight("overview");
      renderOverview();
    }
  }
  window.addEventListener("hashchange", route);

  // ---------- 總覽 ----------
  async function loadOverview() {
    const [groups, stocks] = await Promise.all([api("groups"), api("stocks")]);
    state.groups = groups;
    state.stocks = stocks;
  }

  function avg(list, key) {
    const vals = list.map((s) => n(s[key])).filter((v) => v !== null);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }

  function sortStocks(list) {
    const key = state.sort;
    const dir = state.dir === "asc" ? 1 : -1;
    return list.slice().sort((a, b) => {
      let va = a[key];
      let vb = b[key];
      const na = n(va), nb = n(vb);
      if (na !== null && nb !== null) return (na - nb) * dir;
      return String(va == null ? "" : va).localeCompare(String(vb == null ? "" : vb), "zh-HK") * dir;
    });
  }

  async function renderOverview() {
    app.innerHTML = '<div class="empty">載入中…</div>';
    try {
      await loadOverview();
    } catch (e) {
      app.innerHTML = `<div class="panel"><p class="muted">${esc(e.message)}</p>
        <p class="muted">請先確認後端 API 已上傳並可在瀏覽器直接打開：<br>${esc(API_BASE)}?action=health</p></div>`;
      return;
    }

    const list = state.stocks.filter((s) => {
      // mysqli 回傳的數字是字串，這裡一律用 Number 比較，避免組別篩選失效
      if (state.group && Number(s.group_id) !== Number(state.group)) return false;
      if (state.q) {
        const q = state.q.toLowerCase();
        return (s.code || "").toLowerCase().includes(q) || (s.name || "").toLowerCase().includes(q);
      }
      return true;
    });
    const rows = sortStocks(list);

    const groupCards = state.groups.map((g) => {
      const members = state.stocks.filter((s) => Number(s.group_id) === Number(g.id));
      const active = Number(state.group) === Number(g.id) ? " active" : "";
      const gy = avg(members, "dividend_yield");
      const gp = avg(members, "pe");
      return `<div class="group-card${active}" data-group="${g.id}">
        <div class="g-name">${esc(g.name)}</div>
        <div class="g-row"><span>成員</span><b>${members.length}</b></div>
        <div class="g-row"><span>平均股息率</span><b>${gy === null ? "—" : gy.toFixed(2) + "%"}</b></div>
        <div class="g-row"><span>平均 PE</span><b>${gp === null ? "—" : gp.toFixed(1)}</b></div>
      </div>`;
    }).join("");

    const body = rows.map((s) => {
      const dpsYield = (n(s.latest_dps) !== null && n(s.price)) ? (n(s.latest_dps) / n(s.price) * 100) : null;
      return `
      <tr class="clickable" data-code="${esc(s.code)}">
        <td><span class="code">${esc(s.code)}</span></td>
        <td><span class="name">${esc(s.name || "—")}</span></td>
        <td><span class="tag">${esc(s.group_name || "未分組")}</span></td>
        <td class="num">${num(s.price)}</td>
        <td class="num">${pct(s.change_pct)}</td>
        <td class="num">${num(s.high52)}</td>
        <td class="num">${num(s.low52)}</td>
        <td class="num">${num(s.eps)}${Number(s.eps_estimated) ? ' <span class="tag est">推算</span>' : ""}</td>
        <td class="num">${num(s.pe, 1)}</td>
        <td class="num">${cap(s.market_cap)}</td>
        <td class="num">${pct(s.chg1y)}</td>
        <td class="num">${pct(s.ytd)}</td>
        <td class="num">${pct(s.chg3y)}</td>
        <td class="num">${pct(s.chg5y)}</td>
        <td class="num">${pct(s.chg10y)}</td>
        <td class="num">${pct(s.ave_change_year)}</td>
        <td class="num">${num(s.latest_dps, 3)}${s.latest_dps_year ? ` <span class="tag">${esc(s.latest_dps_year)}</span>` : ""}</td>
        <td class="num ${yieldBand(dpsYield)}">${yieldCell(dpsYield)}</td>
        <td class="num ${yieldBand(s.dividend_yield)}">${yieldCell(s.dividend_yield)}</td>
        <td class="sub">${s.price_synced_at ? esc(String(s.price_synced_at).slice(0, 16)) : "—"}</td>
        <td>
          <button class="ghost" data-refresh="${esc(s.code)}" title="刷新">刷新</button>
          <button class="ghost danger" data-del="${esc(s.code)}" title="刪除">刪</button>
        </td>
      </tr>`;
    }).join("");

    app.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2>股票總覽</h2>
          <span class="hint">${esc(CFG.SITE_NOTE || "")}</span>
        </div>
        <div class="toolbar" style="margin-bottom:12px">
          <input id="search" placeholder="搜尋代號或名稱" value="${esc(state.q)}" style="width:200px">
          <select id="sort">
            ${[["code", "代號"], ["name", "名稱"], ["price", "現價"], ["pe", "PE"], ["market_cap", "市值"],
               ["dividend_yield", "股息率"], ["chg1y", "1年變動"], ["ytd", "今年至今"], ["chg3y", "3年變動"], ["chg5y", "5年變動"], ["chg10y", "10年變動"],
               ["ave_change_year", "Ave Change"]]
              .map((o) => `<option value="${o[0]}"${state.sort === o[0] ? " selected" : ""}>${o[1]}</option>`).join("")}
          </select>
          <button id="sortDir">${state.dir === "asc" ? "升序 ↑" : "降序 ↓"}</button>
          <span class="spacer"></span>
          <button class="primary" id="addBtn">新增股票</button>
          <button id="refreshAll">全部刷新</button>
          <button id="divSyncAll">全部抓派息＋盈利</button>
          <button id="groupBtn">組別管理</button>
        </div>
        <div class="group-cards">${groupCards}</div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>${state.group ? esc((state.groups.find((g) => Number(g.id) === Number(state.group)) || {}).name || "全部") : "全部股票"}</h2>
          <span class="hint">共 ${rows.length} 隻</span>
          ${state.group ? '<button id="clearGroup" class="ghost">顯示全部</button>' : ""}
        </div>
        <div class="table-scroll sticky-head">
          <table class="overview-table">
            <thead><tr>
              <th>代號</th><th>名稱</th><th>組別</th><th>現價</th><th>升跌%</th><th>52週高</th><th>52週低</th>
              <th>EPS</th><th>PE</th><th>市值</th><th>1年</th><th>今年至今</th><th>3年</th><th>5年</th><th>10年</th>
              <th>Ave Change</th><th>派息</th><th>派息率</th><th>股息率</th><th>更新</th><th></th>
            </tr></thead>
            <tbody>${body || '<tr><td colspan="21" class="empty">沒有符合條件的股票</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;

    // 事件
    $("#search").addEventListener("input", (e) => { state.q = e.target.value; renderOverview(); });
    $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; renderOverview(); });
    $("#sortDir").addEventListener("click", () => { state.dir = state.dir === "asc" ? "desc" : "asc"; renderOverview(); });
    $("#addBtn").addEventListener("click", openAddModal);
    $("#groupBtn").addEventListener("click", openGroupModal);
    $("#refreshAll").addEventListener("click", refreshAll);
    $("#divSyncAll").addEventListener("click", syncAllDividends);
    const clear = $("#clearGroup");
    if (clear) clear.addEventListener("click", () => { state.group = null; renderOverview(); });

    document.querySelectorAll("[data-group]").forEach((el) => {
      el.addEventListener("click", () => {
        const id = Number(el.getAttribute("data-group"));
        state.group = state.group === id ? null : id;
        renderOverview();
      });
    });
    document.querySelectorAll("tr[data-code]").forEach((tr) => {
      tr.addEventListener("click", (e) => {
        if (e.target.tagName === "BUTTON") return;
        location.hash = "#/stock/" + encodeURIComponent(tr.getAttribute("data-code"));
      });
    });
    document.querySelectorAll("[data-refresh]").forEach((b) => {
      b.addEventListener("click", async () => {
        b.disabled = true; b.textContent = "抓取中";
        try {
          const r = await api("stocks.refresh", { body: { code: b.getAttribute("data-refresh") } });
          toast(`已更新 ${r.code}：行情${r.quote === "ok" ? "成功" : "失敗"}，歷史 ${r.history_years} 年`);
          await renderOverview();
        } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = "刷新"; }
      });
    });
    document.querySelectorAll("[data-del]").forEach((b) => {
      b.addEventListener("click", async () => {
        const code = b.getAttribute("data-del");
        if (!confirm(`確定刪除 ${code} 及其所有年度資料？`)) return;
        try { await api("stocks.delete", { body: { code } }); toast("已刪除 " + code); await renderOverview(); }
        catch (e) { toast(e.message, true); }
      });
    });
  }

  async function refreshAll() {
    const btn = $("#refreshAll");
    if (state.busy) return;
    state.busy = true;
    btn.disabled = true;
    let offset = 0, total = 0, failed = 0;
    try {
      while (true) {
        btn.textContent = `刷新中… ${total}`;
        const r = await api("stocks.refreshAll", { body: { offset, limit: 2 } });
        total += r.done.length;
        failed += r.failed.length;
        offset = r.next_offset;
        if (!r.has_more) break;
      }
      toast(`全部刷新完成：成功 ${total} 隻${failed ? "，失敗 " + failed + " 隻" : ""}`);
      await renderOverview();
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.textContent = "全部刷新";
    }
  }

  // ---------- 派息抓取 ----------
  async function syncAllDividends() {
    const btn = $("#divSyncAll");
    if (state.busy) return;
    if (!confirm("會逐隻從網上抓「每年派息＋盈利（金額、增長%）」，派息會覆蓋、盈利會寫入，空白派息率會用 派息÷EPS 補上。繼續？")) return;
    state.busy = true;
    btn.disabled = true;
    let offset = 0, total = 0, written = 0, fin = 0, failed = 0;
    try {
      while (true) {
        btn.textContent = `抓派息＋盈利… ${total}`;
        const r = await api("dividends.syncAll", { body: { offset, limit: 4 } });
        total += r.done.length;
        written += r.done.reduce((a, x) => a + x.written, 0);
        fin += r.done.reduce((a, x) => a + (x.financial || 0), 0);
        failed += r.failed.length;
        offset = r.next_offset;
        if (!r.has_more || r.processed === 0) break;
      }
      toast(`派息＋盈利抓取完成：${total} 隻，更新派息 ${written} 個年度、盈利 ${fin} 個年度${failed ? "，失敗 " + failed + " 隻" : ""}`);
      await renderOverview();
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.textContent = "全部抓派息＋盈利";
    }
  }

  async function openDividendModal(code) {
    const mask = document.createElement("div");
    mask.className = "modal-mask";
    mask.innerHTML = `<div class="modal">
      <h3>網上抓派息＋盈利 · ${esc(code)}</h3>
      <div id="dvBody" class="muted" style="font-size:13px">抓取中…</div>
      <div class="modal-actions">
        <button id="dvCancel">關閉</button>
        <button class="primary" id="dvApply" disabled>套用到資料庫</button>
      </div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener("click", (e) => { if (e.target === mask) close(); });
    mask.querySelector("#dvCancel").addEventListener("click", close);

    let preview = null;
    try {
      preview = await api("dividends.preview", { params: { code } });
    } catch (e) {
      mask.querySelector("#dvBody").innerHTML = `<span class="down">${esc(e.message)}</span>`;
      return;
    }
    const diff = preview.diff || [];
    const badge = (st) => st === "new" ? '<span class="tag">新增</span>'
      : st === "changed" ? '<span class="tag est">覆蓋</span>' : '<span class="muted">相同</span>';
    const rows = diff.slice().reverse().map((d) => `<tr>
        <td>${d.year}</td>
        <td class="num">${d.old == null ? '<span class="muted">—</span>' : Number(d.old).toFixed(4)}</td>
        <td class="num">${Number(d.new).toFixed(4)}</td>
        <td class="num">${d.events || 1}</td>
        <td>${badge(d.status)}</td>
      </tr>`).join("");
    mask.querySelector("#dvBody").innerHTML = `
      <div style="margin-bottom:8px">來源：${esc(preview.source)}　幣別：${esc(preview.currency)}
        ${preview.fx && preview.fx.fx ? `　匯率日 ${esc(preview.fx.date)}（USD/CNY 派息已折算港幣）` : ""}</div>
      ${preview.financial ? `<div style="margin-bottom:8px">盈利來源：${esc(preview.financial.source)}　年報年度 ${preview.financial.count} 個
        ${preview.financial.latest ? `（最新 ${esc(String(preview.financial.latest.year))} 年：盈利 ${preview.financial.latest.profit_m == null ? "—" : Number(preview.financial.latest.profit_m).toLocaleString()} 百萬，增長 ${preview.financial.latest.profit_growth == null ? "—" : Number(preview.financial.latest.profit_growth).toFixed(2) + "%"}）` : ""}
        ${preview.financial.skipped && preview.financial.skipped.length ? `　略過：${preview.financial.skipped.slice(0, 2).map(esc).join("；")}` : ""}</div>` : ""}
      <div style="margin-bottom:8px">共 ${preview.years.length} 個年度：新增 ${preview.count.new}、覆蓋 ${preview.count.changed}、不變 ${preview.years.length - preview.count.new - preview.count.changed}</div>
      ${diff.length ? `<div class="table-scroll" style="max-height:320px;overflow:auto"><table>
          <thead><tr><th>年度</th><th>現值</th><th>網上新值</th><th>筆數</th><th></th></tr></thead>
          <tbody>${rows}</tbody></table></div>` : '<div class="muted">網上查不到現金派息紀錄。</div>'}
      ${(preview.skipped || []).length ? `<div class="muted" style="margin-top:8px;font-size:12px">已略過非現金紀錄：${preview.skipped.slice(0, 3).map(esc).join("；")}${preview.skipped.length > 3 ? "…" : ""}</div>` : ""}`;

    const applyBtn = mask.querySelector("#dvApply");
    applyBtn.disabled = !diff.length;
    applyBtn.addEventListener("click", async () => {
      applyBtn.disabled = true;
      applyBtn.textContent = "寫入中…";
      try {
        const r = await api("dividends.sync", { body: { code } });
        const extra = [];
        if (r.financial_written) extra.push(`盈利 ${r.financial_written} 年`);
        if (r.payout_filled) extra.push(`補派息率 ${r.payout_filled} 年`);
        toast(`已更新派息 ${r.written} 個年度（不變 ${r.unchanged}）${extra.length ? "，" + extra.join("，") : ""}`);
        close();
        route();
      } catch (e) {
        toast(e.message, true);
        applyBtn.disabled = false;
        applyBtn.textContent = "套用到資料庫";
      }
    });
  }

  // ---------- 新增股票 ----------
  function openAddModal() {
    const groupOptions = state.groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("");
    const mask = document.createElement("div");
    mask.className = "modal-mask";
    mask.innerHTML = `<div class="modal">
      <h3>新增股票</h3>
      <div class="field">
        <label>股票號碼（港股例：700、0700、0700.HK；美股直接輸入代號）</label>
        <input id="mCode" placeholder="例如 0700" autocomplete="off">
      </div>
      <div class="field">
        <label>組別</label>
        <select id="mGroup"><option value="">未分組</option>${groupOptions}</select>
      </div>
      <div id="mPreview" class="muted" style="font-size:12px"></div>
      <div class="modal-actions">
        <button id="mCancel">取消</button>
        <button id="mCheck">抓取預覽</button>
        <button class="primary" id="mSave" disabled>儲存</button>
      </div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener("click", (e) => { if (e.target === mask) close(); });
    $("#mCancel").addEventListener("click", close);

    let preview = null;
    $("#mCheck").addEventListener("click", async () => {
      const code = $("#mCode").value.trim();
      if (!code) { toast("請先輸入股票號碼", true); return; }
      const box = $("#mPreview");
      box.innerHTML = "抓取中…";
      try {
        preview = await api("preview", { params: { code } });
        box.innerHTML = `<div class="stat-grid" style="grid-template-columns:repeat(2,1fr);margin-top:8px">
          <div class="stat"><div class="k">名稱</div><div class="v small">${esc(preview.name || "—")}</div></div>
          <div class="stat"><div class="k">現價</div><div class="v small">${num(preview.price)}</div></div>
          <div class="stat"><div class="k">52週高／低</div><div class="v small">${num(preview.high52)} / ${num(preview.low52)}</div></div>
          <div class="stat"><div class="k">PE / 市值</div><div class="v small">${num(preview.pe, 1)} / ${cap(preview.market_cap)}</div></div>
        </div>
        <p style="margin:8px 0 0">${preview.exists ? "資料庫已有此股票，儲存會更新它。" : "新股票，儲存後會寫入資料庫。"}<br>
        3/5/10 年變動、年度資料需儲存後按「刷新」抓取。</p>`;
        $("#mSave").disabled = false;
      } catch (e) {
        preview = null;
        box.innerHTML = `<span style="color:#b3261e">${esc(e.message)}</span>`;
        $("#mSave").disabled = true;
      }
    });

    $("#mSave").addEventListener("click", async () => {
      const code = $("#mCode").value.trim();
      const groupId = $("#mGroup").value;
      try {
        const r = await api("stocks.create", { body: { code, group_id: groupId } });
        toast(r.exists_before ? "已更新 " + r.code : "已新增 " + r.code);
        close();
        await renderOverview();
      } catch (e) { toast(e.message, true); }
    });
  }

  // ---------- 組別管理 ----------
  function openGroupModal() {
    const mask = document.createElement("div");
    mask.className = "modal-mask";
    const list = state.groups.map((g) => `
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
        <input value="${esc(g.name)}" data-gid="${g.id}" style="flex:1">
        <span class="sub">${g.stock_count} 隻</span>
        <button class="ghost" data-rename="${g.id}">改名</button>
        <button class="ghost danger" data-remove="${g.id}">刪除</button>
      </div>`).join("");
    mask.innerHTML = `<div class="modal">
      <h3>組別管理</h3>
      <div id="gList">${list || '<p class="muted">尚未有組別</p>'}</div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <input id="gNew" placeholder="新組別名稱" style="flex:1">
        <button class="primary" id="gAdd">新增</button>
      </div>
      <div class="modal-actions"><button id="gClose">關閉</button></div>
    </div>`;
    document.body.appendChild(mask);
    let closed = false;
    const close = () => { if (closed) return; closed = true; mask.remove(); renderOverview(); };
    mask.addEventListener("click", (e) => { if (e.target === mask) close(); });
    $("#gClose").addEventListener("click", close);

    $("#gAdd").addEventListener("click", async () => {
      const name = $("#gNew").value.trim();
      if (!name) return;
      try {
        await api("groups.create", { body: { name } });
        await loadOverview();
        mask.remove();
        openGroupModal();
      } catch (e) { toast(e.message, true); }
    });

    mask.querySelectorAll("[data-rename]").forEach((b) => {
      b.addEventListener("click", async () => {
        const id = Number(b.getAttribute("data-rename"));
        const input = mask.querySelector(`input[data-gid="${id}"]`);
        try { await api("groups.update", { body: { id, name: input.value.trim() } }); await loadOverview(); toast("已改名"); }
        catch (e) { toast(e.message, true); }
      });
    });

    mask.querySelectorAll("[data-remove]").forEach((b) => {
      b.addEventListener("click", async () => {
        const id = Number(b.getAttribute("data-remove"));
        if (!confirm("刪除此組別？組內的股票會移到「未分組」。")) return;
        try {
          await api("groups.delete", { body: { id, move_to: null } });
          await loadOverview();
          mask.remove();
          openGroupModal();
          toast("已刪除組別");
        } catch (e) { toast(e.message, true); }
      });
    });
  }

  // ---------- 詳情 ----------
  async function renderDetail(code) {
    app.innerHTML = '<div class="empty">載入中…</div>';
    let s;
    try {
      s = await api("stock", { params: { code } });
    } catch (e) {
      app.innerHTML = `<div class="panel"><p class="muted">${esc(e.message)}</p><a href="#/">← 返回總覽</a></div>`;
      return;
    }

    const rows = s.yearly || [];
    const rowsDesc = rows.slice().reverse(); // 明細表由最新至最舊，圖表仍用升序
    const pricePos = (n(s.price) !== null && n(s.high52) && n(s.low52) && n(s.high52) > n(s.low52))
      ? Math.max(0, Math.min(100, (n(s.price) - n(s.low52)) / (n(s.high52) - n(s.low52)) * 100))
      : null;

    app.innerHTML = `
      <div class="panel">
        <div class="detail-head">
          <div>
            <h1>${esc(s.name || "—")} <span class="code" style="font-size:16px">${esc(s.code)}</span></h1>
            <div class="meta">
              <span class="tag">${esc(s.group_name || "未分組")}</span>
              ${s.source ? `<span style="margin-left:8px">來源：${esc(s.source)}</span>` : ""}
              ${s.price_synced_at ? `<span style="margin-left:8px">報價更新：${esc(String(s.price_synced_at).slice(0, 16))}</span>` : ""}
              ${s.hist_synced_at ? `<span style="margin-left:8px">歷史更新：${esc(String(s.hist_synced_at).slice(0, 16))}</span>` : ""}
            </div>
          </div>
          <div class="actions">
            <a class="btn" href="#/">← 返回</a>
            <button class="primary" id="dRefresh">刷新行情與歷史</button>
            <button id="dDivSync">抓派息＋盈利</button>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="stat-grid">
          <div class="stat"><div class="k">現價</div><div class="v">${num(s.price)}</div><div class="sub">${pct(s.change_pct)}</div></div>
          <div class="stat"><div class="k">52週高／低</div><div class="v small">${num(s.high52)} / ${num(s.low52)}</div>
            ${pricePos !== null ? `<div class="sub">現價位於區間 ${pricePos.toFixed(0)}%</div>` : ""}</div>
          <div class="stat"><div class="k">EPS${Number(s.eps_estimated) ? ' <span class="tag est">推算</span>' : ""}</div><div class="v">${num(s.eps)}</div></div>
          <div class="stat"><div class="k">PE</div><div class="v">${num(s.pe)}</div></div>
          <div class="stat"><div class="k">市值</div><div class="v small">${cap(s.market_cap)}</div></div>
          <div class="stat"><div class="k">股息率</div><div class="v ${yieldBand(s.dividend_yield)} badge">${n(s.dividend_yield) === null ? "—" : n(s.dividend_yield).toFixed(2) + "%"}</div><div class="sub">按 ${s.latest_dps_year ? esc(s.latest_dps_year) : "—"} 全年 ${num(s.latest_dps, 3)}${s.partial_dps ? `｜${esc(s.partial_dps_year)} 中期 ${num(s.partial_dps, 3)} 未計全年` : ""}</div></div>
          <div class="stat"><div class="k">1年變動</div><div class="v small">${pct(s.chg1y)}</div></div>
          <div class="stat"><div class="k">今年至今</div><div class="v small">${pct(s.ytd)}</div><div class="sub">現價 vs ${s.yearly && s.yearly.length ? (Number(s.yearly[s.yearly.length - 1].year) - 1) : ""} 年末收市</div></div>
          <div class="stat"><div class="k">3年變動</div><div class="v small">${pct(s.chg3y)}</div></div>
          <div class="stat"><div class="k">5年變動</div><div class="v small">${pct(s.chg5y)}</div></div>
          <div class="stat"><div class="k">10年變動</div><div class="v small">${pct(s.chg10y)}</div></div>
          <div class="stat"><div class="k">Ave Change of Year</div><div class="v small">${pct(s.ave_change_year)}</div></div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>派息變化</h2><span class="hint">柱：每股派息　線：股息率／派息率</span></div>
        <div class="chart-box"><canvas id="chartDiv"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>盈利增長變化</h2><span class="hint">柱：盈利金額（百萬）　線：增長率</span></div>
        <div class="chart-box"><canvas id="chartProfit"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>股票價格變化</h2><span class="hint">每年首日開市價、最後一日收市價（真實價，未復權）</span></div>
        <div class="chart-box"><canvas id="chartPrice"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>年度明細</h2>
          <span class="hint">可直接修改數值後按「儲存」，或補上缺少年份</span>
          <span style="flex:1"></span>
          <input id="newYear" placeholder="年份" style="width:90px">
          <button id="addYear">新增年份</button>
        </div>
        <div class="table-scroll">
          <table class="edit-table">
            <thead><tr>
              <th>年份</th><th>每股派息</th><th>股息率</th><th>派息率</th>
              <th>盈利(百萬)</th><th>盈利增長%</th><th>首日開市</th><th>末日收市</th><th>年度變動%</th><th></th>
            </tr></thead>
            <tbody>
              ${rows.length ? rowsDesc.map((r) => `
                <tr data-year="${r.year}">
                  <td>${r.year}</td>
                  <td><input data-f="dps" value="${r.dps == null ? "" : r.dps}" placeholder="—"></td>
                  <td class="num ${yieldBand(r.yield_pct)}">${r.yield_pct == null ? '<span class="muted">—</span>' : Number(r.yield_pct).toFixed(2) + "%"}</td>
                  <td><input data-f="payout_ratio" value="${r.payout_ratio == null ? "" : r.payout_ratio}" placeholder="—"></td>
                  <td><input data-f="profit_m" value="${r.profit_m == null ? "" : r.profit_m}" placeholder="—"></td>
                  <td><input data-f="profit_growth" value="${r.profit_growth == null ? "" : r.profit_growth}" placeholder="—"></td>
                  <td><input data-f="first_open" value="${r.first_open == null ? "" : r.first_open}" placeholder="—"></td>
                  <td><input data-f="last_close" value="${r.last_close == null ? "" : r.last_close}" placeholder="—"></td>
                  <td class="num">${r.year_change == null ? "—" : r.year_change.toFixed(2) + "%"}</td>
                  <td><button class="ghost" data-save="${r.year}">儲存</button></td>
                </tr>`).join("") : '<tr><td colspan="10" class="empty">尚無年度資料，可按「刷新」自動抓取，或手動新增年份</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    $("#dRefresh").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = "抓取中…";
      try {
        const r = await api("stocks.refresh", { body: { code: s.code } });
        toast(`已更新：歷史 ${r.history_years} 年`);
        route();
      } catch (err) { toast(err.message, true); btn.disabled = false; btn.textContent = "刷新行情與歷史"; }
    });

    $("#dDivSync").addEventListener("click", () => openDividendModal(s.code));

    $("#addYear").addEventListener("click", async () => {
      const y = Number($("#newYear").value);
      if (!y || y < 1990 || y > 2100) { toast("請輸入正確年份", true); return; }
      try { await api("yearly.save", { body: { code: s.code, year: y } }); route(); }
      catch (err) { toast(err.message, true); }
    });

    document.querySelectorAll("[data-save]").forEach((b) => {
      b.addEventListener("click", async () => {
        const tr = b.closest("tr");
        const y = Number(b.getAttribute("data-save"));
        const body = { code: s.code, year: y };
        tr.querySelectorAll("input[data-f]").forEach((inp) => { body[inp.getAttribute("data-f")] = inp.value; });
        try { await api("yearly.save", { body }); toast(y + " 已儲存"); route(); }
        catch (err) { toast(err.message, true); }
      });
    });

    drawCharts(rows);
  }

  function drawCharts(rows) {
    const labels = rows.map((r) => String(r.year));
    const baseOpts = {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } } },
    };

    state.charts.push(new Chart($("#chartDiv"), {
      data: {
        labels,
        datasets: [
          { type: "bar", label: "每股派息", data: rows.map((r) => r.dps), backgroundColor: "rgba(31,111,208,.55)", yAxisID: "y", borderRadius: 3 },
          { type: "line", label: "股息率 %（派息÷當年收市價）", data: rows.map((r) => r.yield_pct), borderColor: "#b7791f", backgroundColor: "#b7791f", yAxisID: "y1", tension: .25, spanGaps: true, pointRadius: 2 },
          { type: "line", label: "派息率 %（派息÷盈利）", data: rows.map((r) => (r.payout_ratio == null ? null : +(r.payout_ratio * 100).toFixed(2))), borderColor: "#8a94a6", backgroundColor: "#8a94a6", borderDash: [4, 3], yAxisID: "y1", tension: .25, spanGaps: true, pointRadius: 2 },
        ],
      },
      options: Object.assign({}, baseOpts, {
        scales: {
          y: { position: "left", title: { display: true, text: "每股派息" }, grid: { color: "#f0f3f7" } },
          y1: { position: "right", title: { display: true, text: "股息率 / 派息率 %" }, grid: { drawOnChartArea: false } },
        },
      }),
    }));

    state.charts.push(new Chart($("#chartProfit"), {
      data: {
        labels,
        datasets: [
          { type: "bar", label: "盈利（百萬）", data: rows.map((r) => r.profit_m), backgroundColor: "rgba(15,138,106,.5)", yAxisID: "y", borderRadius: 3 },
          { type: "line", label: "盈利增長 %", data: rows.map((r) => r.profit_growth), borderColor: "#0f2540", backgroundColor: "#0f2540", yAxisID: "y1", tension: .25, spanGaps: true, pointRadius: 2 },
        ],
      },
      options: Object.assign({}, baseOpts, {
        scales: {
          y: { position: "left", title: { display: true, text: "百萬" }, grid: { color: "#f0f3f7" } },
          y1: { position: "right", title: { display: true, text: "增長率 %" }, grid: { drawOnChartArea: false } },
        },
      }),
    }));

    state.charts.push(new Chart($("#chartPrice"), {
      data: {
        labels,
        datasets: [
          { type: "line", label: "首日開市價", data: rows.map((r) => r.first_open), borderColor: "#8fb8e8", backgroundColor: "rgba(143,184,232,.15)", tension: .2, spanGaps: true, pointRadius: 2 },
          { type: "line", label: "最後一日收市價", data: rows.map((r) => r.last_close), borderColor: "#1f6fd0", backgroundColor: "rgba(31,111,208,.12)", tension: .2, spanGaps: true, fill: true, pointRadius: 2 },
          { type: "bar", label: "年度變動 %", data: rows.map((r) => r.year_change), backgroundColor: rows.map((r) => ((n(r.year_change) || 0) >= 0 ? "rgba(192,57,43,.30)" : "rgba(15,138,106,.30)")), yAxisID: "y1" },
        ],
      },
      options: Object.assign({}, baseOpts, {
        scales: {
          y: { position: "left", title: { display: true, text: "價格" }, grid: { color: "#f0f3f7" } },
          y1: { position: "right", title: { display: true, text: "年度變動 %" }, grid: { drawOnChartArea: false } },
        },
      }),
    }));
  }

  // ---------- 比較 ----------
  async function renderCompare() {
    app.innerHTML = '<div class="empty">載入中…</div>';
    try {
      if (!state.groups.length || !state.stocks.length) await loadOverview();
    } catch (e) {
      app.innerHTML = `<div class="panel"><p class="muted">${esc(e.message)}</p></div>`;
      return;
    }

    state.compareSel = new Set();
    app.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2>組別比較</h2>
          <span class="hint">勾選 2 個以上項目並列比較</span>
        </div>
        <div class="toolbar" style="margin-bottom:12px">
          <button id="modeGroup" class="${state.compareMode === "group" ? "primary" : ""}">按組別</button>
          <button id="modeStock" class="${state.compareMode === "stock" ? "primary" : ""}">按股票</button>
        </div>
        <div class="checklist" id="checklist"></div>
      </div>
      <div class="panel" id="resultPanel"><p class="muted">請先勾選要比較的項目。</p></div>`;
    renderChecklist();

    $("#modeGroup").addEventListener("click", () => { state.compareMode = "group"; state.compareSel.clear(); renderCompare(); });
    $("#modeStock").addEventListener("click", () => { state.compareMode = "stock"; state.compareSel.clear(); renderCompare(); });
  }

  function renderChecklist() {
    const box = $("#checklist");
    if (!box) return;
    const items = state.compareMode === "group"
      ? state.groups.map((g) => ({ id: String(g.id), label: `${g.name}（${g.stock_count} 隻）` }))
      : state.stocks.map((s) => ({ id: s.code, label: `${s.code} ${s.name || ""}` }));
    box.innerHTML = items.map((it) => `<label><input type="checkbox" value="${esc(it.id)}" ${state.compareSel.has(it.id) ? "checked" : ""}>${esc(it.label)}</label>`).join("");
    box.querySelectorAll("input[type=checkbox]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) state.compareSel.add(cb.value); else state.compareSel.delete(cb.value);
        runCompare();
      });
    });
  }

  function aggregate(list) {
    return {
      count: list.length,
      yield: avg(list, "dividend_yield"),
      pe: avg(list, "pe"),
      chg3y: avg(list, "chg3y"),
      chg5y: avg(list, "chg5y"),
      ave: avg(list, "ave_change_year"),
    };
  }

  async function runCompare() {
    const panel = $("#resultPanel");
    if (!panel) return;
    if (state.compareSel.size < 2) {
      panel.innerHTML = '<p class="muted">請至少勾選 2 個項目。</p>';
      return;
    }
    const ids = Array.from(state.compareSel);
    panel.innerHTML = '<p class="muted">計算中…</p>';
    try {
      let groups = [];
      if (state.compareMode === "group") {
        for (const id of ids) {
          const list = await api("compare", { params: { groups: id } });
          const g = state.groups.find((x) => String(x.id) === id);
          groups.push(Object.assign({ name: g ? g.name : id }, aggregate(list)));
        }
      } else {
        const list = await api("compare", { params: { stocks: ids.join(",") } });
        groups = list.map((s) => Object.assign({ name: s.code + " " + (s.name || "") }, aggregate([s])));
      }

      const table = `<div class="table-scroll"><table>
        <thead><tr><th>項目</th><th>股票數</th><th>平均股息率</th><th>平均 PE</th><th>平均 3 年變動</th><th>平均 5 年變動</th><th>平均 Ave Change</th></tr></thead>
        <tbody>${groups.map((g) => `<tr>
          <td>${esc(g.name)}</td>
          <td class="num">${g.count}</td>
          <td class="num ${yieldBand(g.yield)}">${g.yield == null ? "—" : g.yield.toFixed(2) + "%"}</td>
          <td class="num">${g.pe == null ? "—" : g.pe.toFixed(1)}</td>
          <td class="num">${g.chg3y == null ? "—" : g.chg3y.toFixed(2) + "%"}</td>
          <td class="num">${g.chg5y == null ? "—" : g.chg5y.toFixed(2) + "%"}</td>
          <td class="num">${g.ave == null ? "—" : g.ave.toFixed(2) + "%"}</td>
        </tr>`).join("")}</tbody></table></div>`;

      panel.innerHTML = `<div class="panel-head"><h2>比較結果</h2></div>
        <div class="chart-box" style="height:320px"><canvas id="cmpChart"></canvas></div>
        <div style="margin-top:16px">${table}</div>`;

      state.charts.forEach((c) => { try { c.destroy(); } catch (e) {} });
      state.charts = [];
      state.charts.push(new Chart($("#cmpChart"), {
        type: "bar",
        data: {
          labels: groups.map((g) => g.name),
          datasets: [
            { label: "平均股息率 %", data: groups.map((g) => g.yield), backgroundColor: "rgba(31,111,208,.65)", yAxisID: "y", borderRadius: 4 },
            { label: "平均 5 年變動 %", data: groups.map((g) => g.chg5y), backgroundColor: "rgba(15,138,106,.55)", yAxisID: "y1", borderRadius: 4 },
            { label: "平均 PE", data: groups.map((g) => g.pe), backgroundColor: "rgba(183,121,31,.55)", yAxisID: "y1", borderRadius: 4 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } } },
          scales: {
            y: { position: "left", title: { display: true, text: "股息率 %" }, grid: { color: "#f0f3f7" } },
            y1: { position: "right", title: { display: true, text: "變動 % / PE" }, grid: { drawOnChartArea: false } },
          },
        },
      }));
    } catch (e) {
      panel.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    }
  }

  route();
})();
