/* =========================================================
   星屑文库 · 前端逻辑 v2
   - 纯静态可托管 GitHub Pages
   - 数据层：有 CONFIG.API_BASE 走后端（多人共享、持久化）；
             无则走 localStorage（单浏览器留存，演示用）
   - 功能：密码门、管理员、文章单独密码、评论、点赞、访客记录
   ========================================================= */
const CONFIG = {
  API_BASE: "https://starlit.yeatszheng0916.workers.dev",  // Cloudflare Worker 后端（多人共享、持久化）
  DATA_URL: "data/articles.json"
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => (s == null ? "" : String(s)).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const API = CONFIG.API_BASE;
let USE_API = false; // 启动探测后端是否可达后设置；不可达则全程走本地
const LS_KEY = "sf_data_v1";

let DATA = { site: {}, series: [], articles: [], visitors: [] };

/* ---------- 工具 ---------- */
async function sha256(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function toast(msg) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("show");
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2600);
}
const seriesById = (id) => DATA.series.find((s) => s.id === id) || null;
const articlesOfSeries = (id) => DATA.articles.filter((a) => a.seriesId === id).sort((a, b) => a.order - b.order);
function currentNick() { return localStorage.getItem("nick") || ""; }
function myVisitorId() {
  let id = localStorage.getItem("sf_myid");
  if (!id) { id = "v_" + Math.random().toString(36).slice(2, 10); localStorage.setItem("sf_myid", id); }
  return id;
}
function commentsOf(a) { return a.comments || []; }
function fmtContent(raw) {
  if (/<[a-z][\s\S]*>/i.test(raw)) return raw;
  return raw.split(/\n{1,}/).map((p) => `<p>${esc(p)}</p>`).join("");
}
function fmtDate(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return ts || "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/* ---------- 数据层 ---------- */
// 带超时的请求：后端不可达/被网络拦截时快速放弃，避免界面卡死
async function apiJSON(url, opts = {}, ms = 5000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json().catch(() => null);
  } catch { return null; }
  finally { clearTimeout(t); }
}
async function loadData() {
  try {
    const r = await fetch(CONFIG.DATA_URL, { cache: "no-store" });
    DATA = await r.json();
    DATA.visitors = DATA.visitors || [];
  } catch (e) { toast("数据加载失败"); }
  if (!API) {
    const saved = localStorage.getItem(LS_KEY);
    if (saved) {
      try {
        const p = JSON.parse(saved);
        DATA.site = { ...DATA.site, ...(p.site || {}) };
        DATA.series = p.series || DATA.series;
        DATA.articles = p.articles || DATA.articles;
        DATA.visitors = p.visitors || [];
      } catch {}
    }
  } else {
    // 后端不可达（被墙/超时）时这些请求会返回 null，DATA 保留 data/articles.json 的本地样本
    const [site, arts, vis, sers] = await Promise.all([
      apiJSON(API + "/api/site"),
      apiJSON(API + "/api/articles"),
      apiJSON(API + "/api/visitors"),
      apiJSON(API + "/api/series")
    ]);
    if (site) DATA.site = site;
    if (arts) DATA.articles = arts;
    if (vis) DATA.visitors = vis;
    if (sers) DATA.series = sers;
    if (!site && !arts) toast("后端暂时连不上，已显示本地内容");
  }
  $("#owner-name").textContent = DATA.site.owner || "一位收藏者";
}
function persist() {
  // 始终写本地，保证刷新不丢；云端为尽力同步（见各写入函数）
  localStorage.setItem(LS_KEY, JSON.stringify({ site: DATA.site, series: DATA.series, articles: DATA.articles, visitors: DATA.visitors }));
}
function adminHeaders() {
  return { "Content-Type": "application/json", "x-admin": localStorage.getItem("sf_admin") === "open" ? "1" : "0" };
}

async function saveSite(patch) {
  DATA.site = { ...DATA.site, ...patch };
  if (USE_API) await fetch(API + "/api/site", { method: "PUT", headers: adminHeaders(), body: JSON.stringify(DATA.site) });
  persist();
}
async function saveSeries() {
  if (USE_API) await fetch(API + "/api/series", { method: "PUT", headers: adminHeaders(), body: JSON.stringify(DATA.series) });
  persist();
}
async function addArticle(a) {
  DATA.articles.push(a);
  if (USE_API) await fetch(API + "/api/articles", { method: "POST", headers: adminHeaders(), body: JSON.stringify(a) });
  persist();
}
async function setArticlePassword(id, hash) {
  const a = DATA.articles.find((x) => x.id === id); if (!a) return;
  a.passwordHash = hash || "";
  if (USE_API) await fetch(API + "/api/articles/" + id, { method: "PUT", headers: adminHeaders(), body: JSON.stringify(a) });
  persist();
}
async function deleteArticle(id) {
  DATA.articles = DATA.articles.filter((x) => x.id !== id);
  if (USE_API) await fetch(API + "/api/articles/" + id, { method: "DELETE", headers: adminHeaders() });
  persist();
}
async function likeArticle(id, like) {
  const a = DATA.articles.find((x) => x.id === id); if (!a) return;
  a.likes = (a.likes || 0) + (like ? 1 : -1);
  if (a.likes < 0) a.likes = 0;
  if (USE_API) await fetch(API + "/api/articles/" + id + "/like", { method: "POST", headers: adminHeaders(), body: JSON.stringify({ like }) });
  persist();
}
async function addComment(id, nick, text) {
  const a = DATA.articles.find((x) => x.id === id); if (!a) return;
  a.comments = a.comments || [];
  const c = { id: "c_" + Date.now(), nick, text, createdAt: new Date().toISOString() };
  a.comments.push(c);
  if (USE_API) await fetch(API + "/api/articles/" + id + "/comment", { method: "POST", headers: adminHeaders(), body: JSON.stringify({ nick, text }) });
  persist();
}
async function recordVisitor(nick) {
  const id = myVisitorId();
  let v = DATA.visitors.find((x) => x.id === id);
  if (v) { v.nick = nick; v.lastSeen = Date.now(); }
  else DATA.visitors.push({ id, nick, firstSeen: Date.now(), lastSeen: Date.now() });
  if (USE_API) await fetch(API + "/api/visitors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, nick }) });
  persist();
}
function isAdmin() { return localStorage.getItem("sf_admin") === "open"; }
async function verifyAdmin(pwd) {
  if (USE_API) {
    try {
      const r = await fetch(API + "/api/admin/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pwd }) });
      const d = await r.json(); if (d.ok) { localStorage.setItem("sf_admin", "open"); return true; }
      return false;
    } catch {
      const ok = (await sha256(pwd)) === DATA.site.adminPasswordHash;
      if (ok) localStorage.setItem("sf_admin", "open");
      return ok;
    }
  }
  return (await sha256(pwd)) === DATA.site.adminPasswordHash;
}

/* ---------- Modal ---------- */
function openModal(title, bodyHTML, onMount) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-mask"><div class="modal"><div class="modal-head"><span>${esc(title)}</span><button class="modal-x">✕</button></div><div class="modal-body">${bodyHTML}</div></div></div>`;
  root.querySelector(".modal-mask").onclick = (e) => { if (e.target.classList.contains("modal-mask")) closeModal(); };
  root.querySelector(".modal-x").onclick = closeModal;
  if (onMount) onMount(root);
}
function closeModal() { $("#modal-root").innerHTML = ""; }

/* ---------- 密码门（访客） ---------- */
function setupGate() {
  if (sessionStorage.getItem("gate") === "open") return;
  $("#gate").classList.remove("hidden");
  $("#gate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nick = $("#nick").value.trim();
    const pwd = $("#pwd").value;
    if (!nick) { $("#gate-hint").textContent = "先留个昵称吧～"; return; }
    if (!pwd) { $("#gate-hint").textContent = "需要输入密码哦"; return; }
    const localHash = DATA.site.passwordHash || "";
    let ok = false;
    if (USE_API) {
      try {
        const r = await fetch(API + "/api/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pwd }) });
        const d = await r.json().catch(() => ({}));
        // Worker 明确放行，或本地哈希兜底（Worker 抖动/不可达时也能进）
        ok = d.ok === true || (localHash && (await sha256(pwd)) === localHash);
      } catch { ok = localHash && (await sha256(pwd)) === localHash; }
    } else {
      ok = localHash && (await sha256(pwd)) === localHash;
    }
    if (!ok) { $("#gate-hint").textContent = "密码不对，再试试？"; return; }
    localStorage.setItem("nick", nick);
    sessionStorage.setItem("gate", "open");
    openApp();
  });
}
function openApp() {
  $("#gate").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#nick-display").textContent = currentNick() ? `欢迎，${currentNick()}` : "";
  if (currentNick()) recordVisitor(currentNick());
  route();
}
$("#logout")?.addEventListener("click", () => { sessionStorage.removeItem("gate"); localStorage.removeItem("nick"); location.reload(); });

/* ---------- 路由 ---------- */
function route() {
  const hash = location.hash.replace(/^#\/?/, "");
  const [page, param] = hash.split("/");
  if (page === "series") return param ? renderSeries(param) : renderSeriesList();
  if (page === "article") return renderArticle(param);
  if (page === "add") return renderAdd();
  if (page === "admin") return renderAdmin();
  return renderHome();
}
addEventListener("hashchange", route);
// 路由点击：导航(data-go) 与 卡片/合集/上下章(data-route) 用事件委托，覆盖动态渲染元素
document.addEventListener("click", (e) => {
  const rt = e.target.closest("[data-route]");
  if (rt) { e.preventDefault(); location.hash = "#/" + rt.dataset.route; return; }
  const go = e.target.closest("[data-go]");
  if (go) {
    e.preventDefault();
    const g = go.dataset.go;
    if (g === "admin") return enterAdmin();
    location.hash = g === "home" ? "" : g;
  }
});

/* ---------- 首页 ---------- */
const state = { filter: { fandom: null, cp: null, tag: null } };
function renderHome() {
  setActive("home");
  const f = state.filter;
  const list = DATA.articles.filter((a) =>
    (!f.fandom || a.fandom === f.fandom) && (!f.cp || a.cp === f.cp) && (!f.tag || (a.tags || []).includes(f.tag))
  );
  const fandoms = [...new Set(DATA.articles.map((a) => a.fandom))];
  const cps = [...new Set(DATA.articles.map((a) => a.cp))];
  const tags = [...new Set(DATA.articles.flatMap((a) => a.tags || []))];
  $("#view").innerHTML = `
    <div class="section-head"><h2>全部收藏</h2><p>${esc(DATA.site.subtitle || "")}</p></div>
    ${DATA.series.length ? `
    <div class="filter-label" style="margin-bottom:10px">合集</div>
    <div class="grid">
      ${DATA.series.map((s) => `
        <div class="series-card" data-route="series/${s.id}">
          <div class="series-orb">✦</div>
          <div class="series-info"><h3>${esc(s.name)}</h3><div class="sub">${esc(s.fandom || "")} · ${esc(s.cp || "")}</div><div class="desc">${esc(s.desc || "")}</div></div>
          <div class="series-count">${articlesOfSeries(s.id).length} 章 →</div>
        </div>`).join("")}
    </div>` : ""}
    <div class="filter-group" style="margin-top:30px">
      <div class="filter-label">按作品筛选</div>
      <div class="filters" id="f-fandom"><span class="chip ${!f.fandom ? "active" : ""}" data-f="fandom" data-v="">全部</span>${fandoms.map((x) => `<span class="chip ${f.fandom === x ? "active" : ""}" data-f="fandom" data-v="${esc(x)}">${esc(x)}</span>`).join("")}</div>
      <div class="filter-label">按 CP 筛选</div>
      <div class="filters" id="f-cp"><span class="chip ${!f.cp ? "active" : ""}" data-f="cp" data-v="">全部</span>${cps.map((x) => `<span class="chip ${f.cp === x ? "active" : ""}" data-f="cp" data-v="${esc(x)}">${esc(x)}</span>`).join("")}</div>
      <div class="filter-label">按标签筛选</div>
      <div class="filters" id="f-tag"><span class="chip ${!f.tag ? "active" : ""}" data-f="tag" data-v="">全部</span>${tags.map((x) => `<span class="chip ${f.tag === x ? "active" : ""}" data-f="tag" data-v="${esc(x)}">${esc(x)}</span>`).join("")}</div>
    </div>
    <div class="grid" id="cards" style="margin-top:10px">
      ${list.map(cardHTML).join("") || `<p style="color:var(--ink-faint)">没有符合条件的文章。</p>`}
    </div>`;
  bindFilters();
}
function cardHTML(a) {
  const s = seriesById(a.seriesId);
  const locked = a.passwordHash ? `<span class="card-lock" title="本文设了单独密码">🔒</span>` : "";
  return `
    <div class="card" data-route="article/${a.id}">
      ${s ? `<div class="card-series">${esc(s.name)}</div>` : ""}
      ${locked}
      <div class="card-cover">${esc(a.cover || "✦")}</div>
      <div class="card-title">${esc(a.title)}</div>
      <div class="card-meta"><span>${esc(a.fandom || "")}</span><span>·</span><span>${esc(a.cp || "")}</span></div>
      <div class="card-tags">${(a.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
    </div>`;
}
function bindFilters() {
  $$(".chip[data-f]").forEach((c) => c.addEventListener("click", () => { state.filter[c.dataset.f] = c.dataset.v || null; renderHome(); }));
}

/* ---------- 合集 ---------- */
function renderSeriesList() {
  setActive("series");
  $("#view").innerHTML = `
    <div class="section-head"><h2>合集</h2><p>把同一个故事的不同章节，收进同一片星轨。</p></div>
    <div class="grid">
      ${DATA.series.map((s) => `
        <div class="series-card" data-route="series/${s.id}">
          <div class="series-orb">✦</div>
          <div class="series-info"><h3>${esc(s.name)}</h3><div class="sub">${esc(s.fandom || "")} · ${esc(s.cp || "")}</div><div class="desc">${esc(s.desc || "")}</div></div>
          <div class="series-count">${articlesOfSeries(s.id).length} 章 →</div>
        </div>`).join("")}
    </div>`;
}
function renderSeries(id) {
  const s = seriesById(id); if (!s) return renderSeriesList();
  const list = articlesOfSeries(id);
  $("#view").innerHTML = `
    <div class="section-head"><h2>${esc(s.name)}</h2><p>${esc(s.fandom || "")} · ${esc(s.cp || "")} ｜ ${esc(s.desc || "")}</p></div>
    <div class="grid">${list.map((a) => `
      <div class="card" data-route="article/${a.id}">
        <div class="card-cover">${esc(a.cover || "✦")}</div>
        <div class="card-title">${esc(a.title)}</div>
        <div class="card-meta"><span>第 ${a.order} 章</span></div>
        <div class="card-tags">${(a.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
      </div>`).join("")}</div>`;
}

/* ---------- 文章页（含单独密码 / 点赞 / 评论） ---------- */
function renderArticle(id) {
  const a = DATA.articles.find((x) => x.id === id);
  if (!a) return renderHome();
  const unlocked = sessionStorage.getItem("sf_art_" + id) === "open" || !a.passwordHash;
  if (a.passwordHash && !unlocked) return renderLocked(a);

  const s = seriesById(a.seriesId);
  let prev = null, next = null;
  if (s) {
    const list = articlesOfSeries(s.id);
    const i = list.findIndex((x) => x.id === id);
    prev = i > 0 ? list[i - 1] : null;
    next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
  }
  const liked = (JSON.parse(localStorage.getItem("sf_liked") || "[]")).includes(id);
  const crumbs = s ? `<a data-route="series/${s.id}">${esc(s.name)}</a> / 第 ${a.order} 章` : `<a data-go="home">全部</a> / 独立短篇`;
  const comments = commentsOf(a);

  $("#view").innerHTML = `
    <article class="article">
      <div class="article-head">
        <div class="crumbs">${crumbs}</div>
        <h1 class="article-title">${esc(a.title)}</h1>
        <div class="article-sub">
          <span>作品：${esc(a.fandom || "—")}</span><span>·</span><span>CP：${esc(a.cp || "—")}</span>
          ${a.source ? `<span>·</span><a href="${esc(a.source.url)}" target="_blank" rel="noopener" style="color:var(--blue)">原文↗</a>` : ""}
        </div>
      </div>
      ${a.authorNote ? `<div class="author-note"><div class="an-title">✦ 作者有话说</div>${esc(a.authorNote)}</div>` : ""}
      <div class="divider"></div>
      <div class="content">${fmtContent(a.content || "")}</div>

      <div class="likebar">
        <button class="like-btn ${liked ? "on" : ""}" id="like-btn">♡ <span id="like-count">${a.likes || 0}</span> 喜欢</button>
      </div>

      <div class="comments">
        <div class="an-title" style="margin-bottom:14px">✦ 评论 ${comments.length ? "(" + comments.length + ")" : ""}</div>
        <div id="comment-list">
          ${comments.length ? comments.map(commentHTML).join("") : `<p style="color:var(--ink-faint);font-size:13px">还没有评论，来留第一句吧～</p>`}
        </div>
        <div class="comment-form">
          <input id="c-nick" class="gate-input" style="margin-bottom:10px" placeholder="你的昵称" value="${esc(currentNick())}" />
          <textarea id="c-text" class="gate-input" style="min-height:80px;resize:vertical" placeholder="说点什么吧…"></textarea>
          <button class="btn-primary" id="c-submit" style="margin-top:10px">发送评论</button>
        </div>
      </div>

      <div class="pager">
        ${prev ? `<a class="prev" data-route="article/${prev.id}"><span class="dir">← 上一章</span><span class="pt">${esc(prev.title)}</span></a>` : `<span></span>`}
        ${next ? `<a class="next" data-route="article/${next.id}"><span class="dir">下一章 →</span><span class="pt">${esc(next.title)}</span></a>` : `<span></span>`}
      </div>
    </article>`;

  $("#like-btn").addEventListener("click", async () => {
    const nowLiked = (JSON.parse(localStorage.getItem("sf_liked") || "[]"));
    const has = nowLiked.includes(id);
    if (has) { const i = nowLiked.indexOf(id); nowLiked.splice(i, 1); }
    else nowLiked.push(id);
    localStorage.setItem("sf_liked", JSON.stringify(nowLiked));
    await likeArticle(id, !has);
    renderArticle(id);
  });
  $("#c-submit").addEventListener("click", async () => {
    const nick = $("#c-nick").value.trim() || currentNick() || "匿名";
    const text = $("#c-text").value.trim();
    if (!text) { toast("评论内容不能空"); return; }
    await addComment(id, nick, text);
    renderArticle(id);
    toast("评论已送达");
  });
}
function commentHTML(c) {
  return `<div class="comment"><div class="c-head"><span class="c-nick">${esc(c.nick)}</span><span class="c-time">${esc(fmtDate(c.createdAt))}</span></div><div class="c-text">${esc(c.text)}</div></div>`;
}
function renderLocked(a) {
  $("#view").innerHTML = `
    <div class="article"><div class="article-head">
      <div class="crumbs"><a data-go="home">全部</a> / 加密文章</div>
      <h1 class="article-title">${esc(a.title)}</h1>
      <p style="color:var(--ink-soft);margin-top:14px">这篇文章设了单独密码，输入后才能阅读。</p>
      <button class="btn-primary" id="unlock-btn" style="max-width:240px;margin:18px auto 0">输入密码</button>
    </div></div>`;
  $("#unlock-btn").addEventListener("click", () => {
    openModal("这篇文章的密码", `<input id="art-pwd" class="gate-input" type="password" placeholder="输入文章密码" /><button class="btn-primary" id="art-go" style="margin-top:12px">解锁</button><p id="art-hint" class="gate-hint"></p>`, (root) => {
      root.querySelector("#art-go").addEventListener("click", async () => {
        const pwd = root.querySelector("#art-pwd").value;
        const ok = API
          ? (await fetch(API + "/api/article/" + a.id + "/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pwd }) })).ok
          : (await sha256(pwd)) === a.passwordHash;
        if (!ok) { root.querySelector("#art-hint").textContent = "密码不对"; return; }
        sessionStorage.setItem("sf_art_" + a.id, "open");
        closeModal(); renderArticle(a.id);
      });
    });
  });
}

/* ---------- 添加文章 ---------- */
function renderAdd() {
  setActive("add");
  $("#view").innerHTML = `
    <div class="form-wrap">
      <div class="section-head"><h2>添加文章</h2><p>粘贴微博 / Lofter 链接，或从下方手动填写。</p></div>
      <div class="note-box">${API ? "已连接后端：可自动抓取链接内容并持久化保存。" : "当前为演示模式：数据存于本浏览器（换设备/清缓存不共享）。接上后端后即多人共享、持久化。"}</div>
      <div class="field"><label>原文链接（微博 / Lofter）</label>
        <div class="fetch-bar"><input id="f-url" type="url" placeholder="https://weibo.com/... 或 https://*.lofter.com/..." /><button class="btn-ghost" id="f-fetch" type="button">从链接抓取</button></div>
        <div class="hint-line">抓取由后端完成（绕过跨域）。未连接后端时请手动填写。</div>
      </div>
      <div class="field"><label>标题</label><input id="f-title" placeholder="章节标题" /></div>
      <div class="row">
        <div class="field"><label>所属合集</label><select id="f-series"><option value="">（独立短篇）</option>${DATA.series.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}<option value="__new__">＋ 新建合集…</option></select></div>
        <div class="field" id="f-newseries-wrap" style="display:none"><label>新合集名称</label><input id="f-newseries" placeholder="新合集名" /></div>
        <div class="field"><label>章节序号</label><input id="f-order" type="number" value="1" min="0" /></div>
      </div>
      <div class="row">
        <div class="field"><label>作品标注</label><input id="f-fandom" placeholder="如：原创宇宙" /></div>
        <div class="field"><label>CP</label><input id="f-cp" placeholder="如：A × B" /></div>
      </div>
      <div class="field"><label>标签（逗号分隔）</label><input id="f-tags" placeholder="温柔, 治愈, 慢热" /></div>
      <div class="field"><label>文章单独密码（可选）</label><input id="f-apwd" type="password" placeholder="留空则跟随站点密码" /><div class="hint-line">设置了单独密码的文章，读者需额外输入此密码才能阅读。</div></div>
      <div class="field"><label>作者有话说</label><textarea id="f-note" style="min-height:90px" placeholder="想对读者说的话…"></textarea></div>
      <div class="field"><label>正文（支持粘贴带排版的文本 / HTML）</label><textarea id="f-content" style="min-height:200px" placeholder="在这里粘贴正文…"></textarea></div>
      <button class="btn-primary" id="f-submit" type="button">收进文库</button>
    </div>`;
  $("#f-series").addEventListener("change", (e) => { $("#f-newseries-wrap").style.display = e.target.value === "__new__" ? "block" : "none"; });
  $("#f-fetch").addEventListener("click", onFetch);
  $("#f-submit").addEventListener("click", onSubmit);
}
async function onFetch() {
  const url = $("#f-url").value.trim(); if (!url) { toast("请先填写链接"); return; }
  const btn = $("#f-fetch"); btn.disabled = true; btn.textContent = "抓取中…";
  try {
    if (!API) throw new Error("no-api");
    const r = await fetch(API + "/fetch?url=" + encodeURIComponent(url));
    const d = await r.json();
    $("#f-title").value = d.title || ""; $("#f-content").value = d.content || ""; $("#f-note").value = d.authorNote || "";
    if (d.fandom) $("#f-fandom").value = d.fandom; if (d.cp) $("#f-cp").value = d.cp; if (d.tags) $("#f-tags").value = (d.tags || []).join(", ");
    toast("抓取成功，请检查后提交");
  } catch { toast("后端未连接，请手动填写内容"); }
  finally { btn.disabled = false; btn.textContent = "从链接抓取"; }
}
async function onSubmit() {
  const title = $("#f-title").value.trim();
  const content = $("#f-content").value.trim();
  if (!title || !content) { toast("标题和正文都不能空"); return; }
  let seriesId = $("#f-series").value;
  if (seriesId === "__new__") {
    const name = $("#f-newseries").value.trim();
    if (!name) { toast("请填写新合集名称"); return; }
    seriesId = "s_" + Date.now();
    DATA.series.push({ id: seriesId, name, fandom: $("#f-fandom").value.trim(), cp: $("#f-cp").value.trim(), desc: "" });
    await saveSeries();
  }
  const apwd = $("#f-apwd").value.trim();
  const art = {
    id: "a_" + Date.now(), title, seriesId: seriesId || null,
    order: parseInt($("#f-order").value || "0", 10),
    fandom: $("#f-fandom").value.trim(), cp: $("#f-cp").value.trim(),
    tags: $("#f-tags").value.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
    authorNote: $("#f-note").value.trim(), cover: "✦",
    source: { type: "manual", url: $("#f-url").value.trim() || "" },
    updatedAt: new Date().toISOString().slice(0, 10),
    passwordHash: apwd ? await sha256(apwd) : "",
    likes: 0, comments: [],
    content: fmtContent(content)
  };
  await addArticle(art);
  toast("已收进文库");
  location.hash = "";
}

/* ---------- 管理员 ---------- */
function enterAdmin() {
  if (isAdmin()) return renderAdmin();
  openModal("管理员验证", `<input id="adm-pwd" class="gate-input" type="password" placeholder="输入管理员密码" /><button class="btn-primary" id="adm-go" style="margin-top:12px">进入</button><p id="adm-hint" class="gate-hint"></p>`, (root) => {
    root.querySelector("#adm-go").addEventListener("click", async () => {
      const ok = await verifyAdmin(root.querySelector("#adm-pwd").value);
      if (!ok) { root.querySelector("#adm-hint").textContent = "管理员密码不对"; return; }
      closeModal(); renderAdmin();
    });
  });
}
function renderAdmin() {
  setActive("admin");
  if (!isAdmin()) return enterAdmin();
  // 管理员登录后拉取最新访客列表（访客接口需 x-admin）
  if (USE_API) {
    apiJSON(API + "/api/visitors", { headers: { "x-admin": "1" } }).then((v) => {
      if (Array.isArray(v)) DATA.visitors = v;
      renderAdminBody();
    }).catch(() => renderAdminBody());
  } else {
    renderAdminBody();
  }
}
function renderAdminBody() {
  $("#view").innerHTML = `
    <div class="form-wrap">
      <div class="section-head"><h2>管理后台</h2><p>站点设置 · 访客记录 · 文章管理</p></div>

      <div class="admin-card">
        <h3>① 站点设置</h3>
        <div class="field"><label>站点名称</label><input id="s-title" value="${esc(DATA.site.title || "")}" /></div>
        <div class="field"><label>站点简介</label><input id="s-sub" value="${esc(DATA.site.subtitle || "")}" /></div>
        <div class="field"><label>浏览（访客）密码</label><input id="s-pwd" type="password" placeholder="留空不改；填写则更新访客密码" /></div>
        <div class="field"><label>管理员密码</label><input id="s-apwd" type="password" placeholder="留空不改；填写则更新管理员密码" /></div>
        <button class="btn-primary" id="s-save">保存站点设置</button>
      </div>

      <div class="admin-card">
        <h3>② 访客记录（${DATA.visitors.length} 人）</h3>
        <div class="visitor-list">
          ${DATA.visitors.length ? DATA.visitors.slice().sort((a, b) => b.lastSeen - a.lastSeen).map((v) => `
            <div class="visitor"><span class="v-nick">${esc(v.nick)}</span><span class="v-id">id: ${esc(v.id)}</span><span class="v-time">最近 ${esc(fmtDate(v.lastSeen))}</span></div>`).join("")
            : `<p style="color:var(--ink-faint);font-size:13px">还没有访客记录。</p>`}
        </div>
      </div>

      <div class="admin-card">
        <h3>③ 文章管理（${DATA.articles.length} 篇）</h3>
        <div class="admin-arts">
          ${DATA.articles.map((a) => `
            <div class="admin-art">
              <div><span class="aa-title">${esc(a.title)}</span>${a.passwordHash ? `<span class="tag">🔒单独密码</span>` : ""}<span class="aa-meta">♡ ${a.likes || 0} · 💬 ${commentsOf(a).length}</span></div>
              <div class="aa-actions">
                <button class="btn-ghost" data-setpwd="${a.id}">设密码</button>
                <button class="btn-ghost" data-del="${a.id}">删除</button>
              </div>
            </div>`).join("")}
        </div>
      </div>

      <button class="btn-ghost" id="adm-exit" style="margin-top:10px">退出管理</button>
    </div>`;

  $("#s-save").addEventListener("click", async () => {
    const patch = { title: $("#s-title").value.trim(), subtitle: $("#s-sub").value.trim() };
    const pwd = $("#s-pwd").value;
    const apwd = $("#s-apwd").value;
    if (pwd) patch.passwordHash = await sha256(pwd);
    if (apwd) patch.adminPasswordHash = await sha256(apwd);
    await saveSite(patch);
    toast("站点设置已保存");
    openApp(); renderAdmin();
  });
  $$("[data-setpwd]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.setpwd;
    openModal("设置文章单独密码", `<p style="font-size:13px;color:var(--ink-soft);margin-bottom:10px">为《${esc(DATA.articles.find((x) => x.id === id).title)}》设置单独密码</p><input id="np" class="gate-input" type="password" placeholder="留空则取消单独密码" /><button class="btn-primary" id="np-go" style="margin-top:12px">保存</button>`, (root) => {
      root.querySelector("#np-go").addEventListener("click", async () => {
        const v = root.querySelector("#np").value;
        await setArticlePassword(id, v ? await sha256(v) : "");
        closeModal(); toast("已更新"); renderAdmin();
      });
    });
  }));
  $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("确定删除这篇文章？")) return;
    await deleteArticle(b.dataset.del);
    toast("已删除"); renderAdmin();
  }));
  $("#adm-exit").addEventListener("click", () => { localStorage.removeItem("sf_admin"); location.hash = ""; });
}

/* ---------- 导航高亮 ---------- */
function setActive(page) { $$(".nav a").forEach((a) => a.classList.toggle("active", a.dataset.go === page)); }

/* ---------- 启动 ---------- */
(async function init() {
  try { await loadData(); } catch (e) { /* 即使加载失败也继续，保证门可用 */ }
  // 探测后端是否可达（国内网络常屏蔽 workers.dev）；不可达则 USE_API=false，全程走本地
  if (USE_API) {
    const probe = await apiJSON(API + "/api/site", {}, 3000);
    USE_API = !!(probe && probe.title);
    if (USE_API && probe) DATA.site = probe;
  }
  const note = $("#mode-note");
  if (note) note.textContent = USE_API ? "· 云端已连接（数据多人共享）" : "· 本地模式（数据仅存于此浏览器）";
  setupGate();
  if (sessionStorage.getItem("gate") === "open") openApp();
})();
