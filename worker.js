/**
 * 星屑文库 · Cloudflare Worker 后端（D1 数据库）
 * 提供：站点设置 / 合集 / 文章 / 评论 / 点赞 / 访客 / 密码校验 / 链接抓取
 * 存储：D1 绑定名 DB，建表 store(k TEXT PRIMARY KEY, value TEXT)
 * 部署：wrangler 或 Cloudflare API，绑定 D1 数据库，并在 Dashboard 开启 *.workers.dev 子域
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function jd(s) { try { return JSON.parse(s); } catch { return null; } }

const DEFAULT_SITE = {
  title: '星屑文库',
  subtitle: '把温柔的故事，收进一片只属于你的银河',
  owner: '夜航',
  requirePassword: true,
  passwordHint: '这是我们之间的小暗号',
  passwordHash: '1da0672bd372f181d79fd5391aaeda10d256ebfd95ddb09ab9b51e52affbdbfc',
  adminPasswordHash: 'a22925b9c393ad6cfb3dec3997000e06e38a0ede0bad351603daa6922713dfa5'
};

/* ---------- D1 kv ---------- */
async function kvGet(db, k) {
  const r = await db.prepare('SELECT value FROM store WHERE k=?').bind(k).first();
  return r ? r.value : null;
}
async function kvSet(db, k, v) {
  await db.prepare('INSERT INTO store(k,value) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET value=excluded.value')
    .bind(k, typeof v === 'string' ? v : JSON.stringify(v)).run();
}
async function getSite(db) { let v = await kvGet(db, 'site'); if (!v) { await kvSet(db, 'site', DEFAULT_SITE); return DEFAULT_SITE; } return jd(v) || DEFAULT_SITE; }
async function getSeries(db) { let v = await kvGet(db, 'series'); if (!v) { await kvSet(db, 'series', []); return []; } return jd(v) || []; }
async function getArticles(db) { let v = await kvGet(db, 'articles'); if (!v) { await kvSet(db, 'articles', []); return []; } return jd(v) || []; }
async function getVisitors(db) { let v = await kvGet(db, 'visitors'); if (!v) { await kvSet(db, 'visitors', []); return []; } return jd(v) || []; }

/* ---------- 抓取（同 scraper 逻辑） ---------- */
function decode(s) {
  return (s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/<br\s*\/?>/gi, '\n').replace(/\s*\n\s*\n+/g, '\n').trim();
}
function strip(h) {
  return h.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '').replace(/<header[\s\S]*?<\/header>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '').replace(/<footer[\s\S]*?<\/footer>/gi, '');
}
function extractParagraphs(h) {
  const blocks = strip(h).match(/<(p|div|section|article)[^>]*>([\s\S]*?)<\/\1>/gi) || [];
  let p = blocks.map((b) => decode(b.replace(/^<[^>]+>/, '').replace(/<\/[^>]+>$/, '')))
    .filter((t) => t && t.length > 1 && !/^[\s\W]*$/.test(t));
  if (p.length < 2) p = decode(h).split(/\n+/).map((s) => s.trim()).filter(Boolean);
  return [...new Set(p)].map((t) => `<p>${t.replace(/\n/g, '<br>')}</p>`).join('');
}
async function fetchArticle(u) {
  const res = await fetch(u, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  const html = await res.text();
  const title = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<title>([\s\S]*?)<\/title>/i) || [, '未命名文章'])[1];
  let content = extractParagraphs(html);
  if (/weibo/.test(u)) {
    const j = html.match(/"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (j) content = decode(j[1].replace(/\\n/g, '\n')).split(/\n+/).map((p) => `<p>${p}</p>`).join('');
  }
  return { title: title.trim(), content, fandom: '', cp: '', tags: [], authorNote: '' };
}

/* ---------- 响应 ---------- */
function json(x, cors, status = 200) {
  return new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json', ...cors } });
}
function err(status, msg, cors) { return json({ error: msg }, cors, status); }

export default {
  async fetch(req, env, ctx) {
    const db = env.DB;
    const url = new URL(req.url);
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST,GET,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-admin'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const admin = req.headers.get('x-admin') === '1';
    const p = url.pathname;

    try {
      // 站点设置
      if (p === '/api/site' && req.method === 'GET') return json(await getSite(db), cors);
      if (p === '/api/site' && req.method === 'PUT') { if (!admin) return err(401, 'unauthorized', cors); const s = await req.json(); await kvSet(db, 'site', s); return json(s, cors); }

      // 合集
      if (p === '/api/series' && req.method === 'GET') return json(await getSeries(db), cors);
      if (p === '/api/series' && req.method === 'PUT') { if (!admin) return err(401, 'unauthorized', cors); const s = await req.json(); await kvSet(db, 'series', s); return json(s, cors); }

      // 密码校验
      if (p === '/api/verify' && req.method === 'POST') { const { password } = await req.json(); const s = await getSite(db); return json({ ok: (await sha256(password)) === s.passwordHash }, cors); }
      if (p === '/api/admin/verify' && req.method === 'POST') { const { password } = await req.json(); const s = await getSite(db); return json({ ok: (await sha256(password)) === s.adminPasswordHash }, cors); }

      // 文章
      if (p === '/api/articles' && req.method === 'GET') return json(await getArticles(db), cors);
      if (p === '/api/articles' && req.method === 'POST') { if (!admin) return err(401, 'unauthorized', cors); const a = await req.json(); const list = await getArticles(db); list.push(a); await kvSet(db, 'articles', list); return json(a, cors); }
      if (p === '/api/articles' && req.method === 'PUT') { if (!admin) return err(401, 'unauthorized', cors); const a = await req.json(); const list = await getArticles(db); const i = list.findIndex((x) => x.id === a.id); if (i >= 0) list[i] = a; await kvSet(db, 'articles', list); return json(a, cors); }
      if (p === '/api/articles' && req.method === 'DELETE') { if (!admin) return err(401, 'unauthorized', cors); const id = url.pathname.split('/')[3]; let list = await getArticles(db); list = list.filter((x) => x.id !== id); await kvSet(db, 'articles', list); return json({ ok: true }, cors); }

      let m;
      if ((m = p.match(/^\/api\/articles\/([^/]+)\/like$/)) && req.method === 'POST') { const id = m[1]; const { like } = await req.json(); const list = await getArticles(db); const a = list.find((x) => x.id === id); if (a) { a.likes = (a.likes || 0) + (like ? 1 : -1); if (a.likes < 0) a.likes = 0; await kvSet(db, 'articles', list); } return json({ ok: true }, cors); }
      if ((m = p.match(/^\/api\/articles\/([^/]+)\/comment$/)) && req.method === 'POST') { const id = m[1]; const { nick, text } = await req.json(); const list = await getArticles(db); const a = list.find((x) => x.id === id); if (a) { a.comments = a.comments || []; a.comments.push({ id: 'c_' + Date.now(), nick, text, createdAt: new Date().toISOString() }); await kvSet(db, 'articles', list); } return json({ ok: true }, cors); }
      if ((m = p.match(/^\/api\/article\/([^/]+)\/unlock$/)) && req.method === 'POST') { const id = m[1]; const { password } = await req.json(); const list = await getArticles(db); const a = list.find((x) => x.id === id); const ok = a && (!a.passwordHash || (await sha256(password)) === a.passwordHash); return json({ ok: !!ok }, cors); }

      // 访客
      if (p === '/api/visitors' && req.method === 'GET') { if (!admin) return err(401, 'unauthorized', cors); return json(await getVisitors(db), cors); }
      if (p === '/api/visitors' && req.method === 'POST') { const { id, nick } = await req.json(); let list = await getVisitors(db); let v = list.find((x) => x.id === id); if (v) { v.nick = nick; v.lastSeen = Date.now(); } else list.push({ id, nick, firstSeen: Date.now(), lastSeen: Date.now() }); await kvSet(db, 'visitors', list); return json({ ok: true }, cors); }

      // 抓取
      if (p === '/fetch' && req.method === 'GET') { try { const d = await fetchArticle(url.searchParams.get('url')); return json(d, cors); } catch (e) { return err(500, e.message, cors); } }

      return new Response('Starlit API', { headers: cors });
    } catch (e) {
      return err(500, e.message, cors);
    }
  }
};
