// Drivlume poster on Cloudflare Workers (free plan).
// Cron: 5 short runs a day (PKT 9:17, 12:17, 15:17, 18:17, 21:17). Each run posts at most one reel, then exits.
// Cron 47 23 * * * (04:47 PKT): collect stats of the last 40 reels into KV, served at /stats.
// Queue: queue.json + posts/<name>/*.txt in the public repo g-murtaza44/drivlume-engine.
// Videos: uploaded by the builder to KV (PUT /upload/<name>, header x-key = UPLOAD_KEY), served at /v/<name>.mp4,
// deleted from KV right after posting. Posted state + run log live in KV (binding STATE).
// Secrets: IG_TOKEN (never-expiring page token), THREADS_TOKEN (long-lived, refreshed weekly into KV), UPLOAD_KEY.

const G = "https://graph.facebook.com/v27.0";
const TH = "https://graph.threads.net/v1.0";
const IGID = "17841472809833189";
const RAW = "https://raw.githubusercontent.com/g-murtaza44/drivlume-engine/main/";
const SELF = "https://drivlume-poster.ghulammurtaza-wa.workers.dev";
const BAD = /governor|government|\bgov\.|minister|president|politic|\blaws?\b|legislat|lawmaker|senat|congress|parliament|tariff|trump|biden|harris|modi|putin|xi jinping|election|\bvot(e|ing)\b|white house|kremlin|sanction|tax credit|\bfederal\b|\bstate (law|government|of)\b|every state|\bstates?\b(?= (copy|ban|pass))|regulator|\bbans?\b|\bbanned\b|\bbanning\b|policy|policies|subsid|\bwar\b|military|protest|\bparty\b/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qs = (p) => new URLSearchParams(p).toString();

async function api(base, method, path, params) {
  const url = `${base}/${path}`;
  const r = method === "GET"
    ? await fetch(`${url}?${qs(params)}`)
    : await fetch(url, { method, body: new URLSearchParams(params) });
  const j = await r.json();
  if (j.error) throw new Error(`${path}: ${JSON.stringify(j.error).slice(0, 300)}`);
  return j;
}

async function raw(path) {
  const r = await fetch(RAW + path + "?t=" + Date.now());
  return r.ok ? (await r.text()).trim() : "";
}

async function videoUrl(env, name) {
  return (await env.STATE.get("m:" + name)) ? `${SELF}/v/${encodeURIComponent(name)}.mp4` : null;
}

function cap5(c) {
  let n = 0;
  return c.replace(/#\w+/g, (m) => (++n <= 5 ? m : "")).replace(/ {2,}/g, " ").trim();
}

function seasonal(c) {
  const now = new Date(Date.now() + 5 * 3600e3);
  const m = now.getUTCMonth() + 1, d = now.getUTCDate();
  const y = m === 12 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  return (m === 12 && d >= 24) || (m === 1 && d <= 7) ? c.replace("#carsofinstagram", `#newyear${y}`) : c;
}

async function waitFinished(base, id, token, tries, gap) {
  for (let i = 0; i < tries; i++) {
    await sleep(gap);
    const s = await api(base, "GET", id, { fields: base === G ? "status_code" : "status", access_token: token });
    const st = s.status_code || s.status;
    if (st === "FINISHED") return true;
    if (st === "ERROR") return false;
  }
  return false;
}

async function threadsToken(env) {
  let d = JSON.parse((await env.STATE.get("threads")) || "null") || { token: env.THREADS_TOKEN, saved: 0 };
  if (Date.now() - d.saved > 7 * 86400e3) {
    try {
      const r = await api(TH, "GET", "refresh_access_token", { grant_type: "th_refresh_token", access_token: d.token });
      d = { token: r.access_token, saved: Date.now() };
      await env.STATE.put("threads", JSON.stringify(d));
    } catch (e) { console.log("Threads refresh failed", e.message); }
  }
  return d.token;
}

async function postOne(env, log) {
  const queue = JSON.parse((await raw("queue.json")) || "[]");
  const posted = JSON.parse((await env.STATE.get("posted")) || "[]");
  const done = new Set(posted.map((p) => p.name));
  for (const name of queue) {
    if (done.has(name)) continue;
    const caption = await raw(`posts/${name}/caption.txt`);
    const thr = await raw(`posts/${name}/threads.txt`);
    const rep = await raw(`posts/${name}/threads_reply.txt`);
    if (!caption) { log.push(`skip ${name}: no caption`); continue; }
    if (BAD.test([caption, thr, rep].join(" "))) { log.push(`skip ${name}: politics`); done.add(name); continue; }
    const v = await videoUrl(env, name);
    if (!v) { log.push(`skip ${name}: no video yet`); continue; }
    const mood = await raw(`posts/${name}/mood.txt`);
    const T = env.IG_TOKEN;

    // Reel with Instagram library music
    let au = await api(G, "GET", "ig_audio", { audio_type: "music", user_id: IGID, search_query: mood || "phonk", access_token: T });
    let items = au.data || au.audio || [];
    if (!items.length) { au = await api(G, "GET", "ig_audio", { audio_type: "music", user_id: IGID, access_token: T }); items = au.data || au.audio || []; }
    const params = { media_type: "REELS", video_url: v, caption: cap5(seasonal(caption)), access_token: T };
    if (items.length) params.audio_configuration = JSON.stringify({ audio_id: items[0].audio_id || items[0].id });
    const c = await api(G, "POST", `${IGID}/media`, params);
    if (!(await waitFinished(G, c.id, T, 14, 20000))) throw new Error(`reel container failed for ${name}`);
    const p = await api(G, "POST", `${IGID}/media_publish`, { creation_id: c.id, access_token: T });
    log.push(`REEL ${name} ${p.id}`);
    posted.push({ name, at: new Date().toISOString(), id: p.id });
    await env.STATE.put("posted", JSON.stringify(posted));

    // Story (never fails the run)
    try {
      const s = await api(G, "POST", `${IGID}/media`, { media_type: "STORIES", video_url: v, access_token: T });
      if (await waitFinished(G, s.id, T, 6, 15000)) { await api(G, "POST", `${IGID}/media_publish`, { creation_id: s.id, access_token: T }); log.push("STORY ok"); }
    } catch (e) { log.push("story failed: " + e.message); }

    // Threads post + reply (never fails the run)
    try {
      const tk = await threadsToken(env);
      const t = await api(TH, "POST", "me/threads", { media_type: "VIDEO", video_url: v, text: (thr || caption).slice(0, 500), access_token: tk });
      if (await waitFinished(TH, t.id, tk, 6, 15000)) {
        const tp = await api(TH, "POST", "me/threads_publish", { creation_id: t.id, access_token: tk });
        log.push("THREADS ok");
        if (rep) {
          await sleep(15000);
          const r2 = await api(TH, "POST", "me/threads", { media_type: "TEXT", text: rep.slice(0, 500), reply_to_id: tp.id, access_token: tk });
          await sleep(5000);
          await api(TH, "POST", "me/threads_publish", { creation_id: r2.id, access_token: tk });
          log.push("THREADS reply ok");
        }
      }
    } catch (e) { log.push("threads failed: " + e.message); }
    await env.STATE.delete("v:" + name); await env.STATE.delete("m:" + name);
    return;
  }
  log.push("Queue empty, nothing to post.");
}

// Daily stats: last 40 reels with views, reach, shares, saves, likes, comments, time, hashtags -> KV "stats".
async function collectStats(env) {
  const T = env.IG_TOKEN;
  const m = await api(G, "GET", `${IGID}/media`, { fields: "id,caption,like_count,comments_count,timestamp,media_product_type", limit: 40, access_token: T });
  const rows = [];
  for (const x of m.data || []) {
    const r = { id: x.id, time: x.timestamp, likes: x.like_count || 0, comments: x.comments_count || 0, tags: ((x.caption || "").match(/#\w+/g) || []).join(" "), hook: (x.caption || "").split("\n")[0].slice(0, 90) };
    try {
      const ins = await api(G, "GET", `${x.id}/insights`, { metric: "views,reach,shares,saved", access_token: T });
      for (const d of ins.data || []) r[d.name] = d.values?.[0]?.value ?? "";
    } catch (e) { r.err = "no insights"; }
    rows.push(r);
  }
  const posted = JSON.parse((await env.STATE.get("posted")) || "[]");
  const byId = Object.fromEntries(posted.map((p) => [p.id, p.name]));
  rows.forEach((r) => { if (byId[r.id]) r.name = byId[r.id]; });
  await env.STATE.put("stats", JSON.stringify({ at: new Date().toISOString(), rows }));
  return rows.length;
}

async function run(env) {
  const log = [];
  try { await postOne(env, log); } catch (e) { log.push("ERROR " + e.message); }
  const runs = JSON.parse((await env.STATE.get("runs")) || "[]");
  runs.unshift({ at: new Date().toISOString(), log });
  await env.STATE.put("runs", JSON.stringify(runs.slice(0, 30)));
  console.log(log.join("\n"));
  return log;
}

export default {
  async scheduled(event, env, ctx) {
    if (event.cron === "47 23 * * *") ctx.waitUntil(collectStats(env).catch((e) => console.log("stats failed", e.message)));
    else ctx.waitUntil(run(env));
  },
  async fetch(req, env) {
    const u = new URL(req.url);
    const j = (x) => new Response(JSON.stringify(x, null, 1), { headers: { "content-type": "application/json" } });
    if (u.pathname.startsWith("/v/")) {
      const name = decodeURIComponent(u.pathname.slice(3).replace(/\.mp4$/, ""));
      const b = await env.STATE.get("v:" + name, { type: "stream" });
      return b ? new Response(b, { headers: { "content-type": "video/mp4" } }) : new Response("not found", { status: 404 });
    }
    if (u.pathname.startsWith("/upload/") && req.method === "PUT") {
      if (!env.UPLOAD_KEY || req.headers.get("x-key") !== env.UPLOAD_KEY) return new Response("forbidden", { status: 403 });
      const name = decodeURIComponent(u.pathname.slice(8));
      if (!/^[A-Za-z0-9_\-]+$/.test(name)) return new Response("bad name", { status: 400 });
      await env.STATE.put("v:" + name, await req.arrayBuffer());
      await env.STATE.put("m:" + name, new Date().toISOString());
      return j({ ok: true, name });
    }
    if (u.pathname === "/videos") return j((await env.STATE.list({ prefix: "m:" })).keys.map((k) => k.name.slice(2)));
    if (u.pathname === "/stats") return j(JSON.parse((await env.STATE.get("stats")) || "{}"));
    if (u.pathname === "/posted") return j(JSON.parse((await env.STATE.get("posted")) || "[]"));
    if (u.pathname === "/runs") return j(JSON.parse((await env.STATE.get("runs")) || "[]"));
    if (u.pathname === "/check") {
      const out = {};
      try { out.ig = await api(G, "GET", IGID, { fields: "username,media_count", access_token: env.IG_TOKEN }); } catch (e) { out.ig = e.message; }
      try { out.threads = await api(TH, "GET", "me", { fields: "username", access_token: await threadsToken(env) }); } catch (e) { out.threads = e.message; }
      return j(out);
    }
    return new Response("drivlume poster ok");
  },
};
