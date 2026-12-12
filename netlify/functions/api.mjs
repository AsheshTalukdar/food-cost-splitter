// Office Food Split - the whole backend in one Netlify Function.
// Storage: Netlify Blobs. Several teams per site. Login: invite links and personal sign-in links, signed session token. Receipt reading: Gemini API.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const config = { path: "/api/*" };

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 180;
const SCANS_PER_PERSON_PER_DAY = 30;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const env = (k) => (globalThis.Netlify && globalThis.Netlify.env && globalThis.Netlify.env.get(k)) || process.env[k] || "";
const store = () => getStore({ name: "food-split", consistency: "strong" });
const load = async (key, fallback) => { const v = await store().get(key, { type: "json" }); return v === null || v === undefined ? fallback : v; };
const save = (key, value) => store().setJSON(key, value);
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

function secret() {
  const s = env("SESSION_SECRET");
  if (s.length < 16) throw new HttpError(500, "SESSION_SECRET is not set on the server. Add it in Netlify, then redeploy.");
  return s;
}
const hmac = (text) => crypto.createHmac("sha256", secret()).update(text).digest("hex");
const keyHash = (key) => hmac("key:" + key);
const newCode = () => crypto.randomBytes(18).toString("base64url");
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function makeToken(user) {
  const payload = Buffer.from(JSON.stringify({ id: user.id, v: user.ver, exp: Date.now() + SESSION_DAYS * DAY })).toString("base64url");
  return payload + "." + hmac("session:" + payload);
}
// The signed-in user for this request, or null.
function who(req, users) {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !safeEqual(sig, hmac("session:" + payload))) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch { return null; }
  const user = users.find((u) => u.id === data.id);
  return user && data.exp >= Date.now() && data.v === user.ver ? user : null;
}

function cleanName(v) {
  const s = String(v || "").trim().replace(/\s+/g, " ");
  if (!s || s.length > 30) throw new HttpError(400, "Names must be 1 to 30 characters.");
  return s;
}
/* ---------- the split (same rule as the page uses for its preview) ---------- */
function num(v) { const n = Math.round(parseFloat(v)); return Number.isFinite(n) && n > 0 ? n : 0; }
function compute(o) {
  const raw = {}, order = [];
  let itemsTotal = 0, paid = 0;
  for (const it of o.items || []) {
    const p = num(it.price), ppl = it.people || [];
    if (!p || !ppl.length) continue;
    itemsTotal += p;
    for (const n of ppl) { if (!(n in raw)) { raw[n] = 0; order.push(n); } raw[n] += p / ppl.length; }
  }
  for (const p of o.payments || []) if (p.name) paid += num(p.amount);
  const refund = num(o.refundAmount);
  const final = paid - refund;
  if (!itemsTotal || paid <= 0 || final < 0) return null;

  const parts = order.map((n, idx) => {
    const exact = raw[n] / itemsTotal * final;
    return { name: n, idx, cost: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  const left = final - parts.reduce((s, p) => s + p.cost, 0);
  parts.slice().sort((a, b) => b.frac - a.frac || a.idx - b.idx).slice(0, left).forEach((p) => { p.cost += 1; });

  const bal = {};
  const touch = (n) => { if (!(n in bal)) bal[n] = 0; };
  for (const p of parts) { touch(p.name); bal[p.name] -= p.cost; }
  for (const p of o.payments || []) if (p.name && num(p.amount)) { touch(p.name); bal[p.name] += num(p.amount); }
  if (refund && o.refundTo) { touch(o.refundTo); bal[o.refundTo] -= refund; }

  const debt = [], cred = [];
  for (const n of Object.keys(bal)) { if (bal[n] < 0) debt.push({ name: n, amt: -bal[n] }); else if (bal[n] > 0) cred.push({ name: n, amt: bal[n] }); }
  debt.sort((a, b) => b.amt - a.amt); cred.sort((a, b) => b.amt - a.amt);
  const transfers = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const a = Math.min(debt[i].amt, cred[j].amt);
    if (a > 0) transfers.push({ from: debt[i].name, to: cred[j].name, amount: a, paid: false, paidAt: 0 });
    debt[i].amt -= a; cred[j].amt -= a;
    if (!debt[i].amt) i++;
    if (!cred[j].amt) j++;
  }
  return { final, transfers };
}

function cleanOrder(input, people) {
  const names = new Set(people.map((p) => p.name));
  const known = (n) => { if (!names.has(n)) throw new HttpError(400, "\"" + String(n).slice(0, 30) + "\" is not in the people list."); return n; };
  const o = input || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date || "")) throw new HttpError(400, "Choose the order date.");
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 60).map((it) => ({
    name: String((it && it.name) || "Item").trim().slice(0, 60) || "Item",
    price: num(it && it.price),
    people: [...new Set(Array.isArray(it && it.people) ? it.people : [])].map(known),
  }));
  if (!items.length) throw new HttpError(400, "Add at least one item.");
  if (items.some((it) => !it.price || it.price > 1000000)) throw new HttpError(400, "Every item needs a price above zero.");
  if (items.some((it) => !it.people.length)) throw new HttpError(400, "Choose who ordered each item.");
  const payments = (Array.isArray(o.payments) ? o.payments : []).slice(0, 20)
    .filter((p) => p && p.name && num(p.amount)).map((p) => ({ name: known(p.name), amount: num(p.amount) }));
  if (!payments.length) throw new HttpError(400, "Enter who paid and how much.");
  const refundAmount = num(o.refundAmount);
  const refundTo = refundAmount ? known(o.refundTo) : "";
  const clean = { date: o.date, place: String(o.place || "").trim().slice(0, 60), items, payments, refundAmount, refundTo };
  const r = compute(clean);
  if (!r) throw new HttpError(400, "The refund is larger than the amount paid. Check the numbers.");
  clean.final = r.final;
  clean.transfers = r.transfers;
  return clean;
}

/* ---------- receipt reading with Gemini ---------- */
const SCAN_PROMPT =
  'The image is a food order receipt or an order-details screenshot. Reply with only one JSON object in this shape: ' +
  '{"place": string, "date": "YYYY-MM-DD", "items": [{"name": string, "qty": number, "price": number}], "total": number, "paid": number}. ' +
  '"price" is the full price printed on that line, already multiplied by the quantity, as a plain number with no currency. ' +
  '"total" is the final total charged. "paid" is the amount printed on a paid-with or payment line, or 0 when none is printed. ' +
  'Use "" or 0 for anything that is not visible. Delivery fees, platform fees, discounts, vouchers and VAT are not items.';

// Models are tried one per request, so each attempt gets Netlify's full time allowance.
// GEMINI_MODEL is the first choice. GEMINI_FALLBACK_MODELS (comma separated) are tried after it.
function scanModels() {
  const first = env("GEMINI_MODEL") || "gemini-3.6-flash";
  const rest = (env("GEMINI_FALLBACK_MODELS") || "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite")
    .split(",").map((m) => m.trim()).filter(Boolean);
  return [...new Set([first, ...rest])].slice(0, 5);
}
// A failure the page should answer by trying the next model.
class RetryError extends HttpError {
  constructor(status, message) { super(status, message); this.retry = true; }
}
// Tried in order. A 400 means the model does not accept that setting, so the next one is used.
const GEMINI_CONFIGS = [
  { responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "minimal" } },
  { responseMimeType: "application/json" },
  null,
];
async function askGemini(model, mime, data, signal, attempt = 0) {
  const key = env("GEMINI_API_KEY");
  if (!key) throw new HttpError(500, "GEMINI_API_KEY is not set on the server. Add it in Netlify, then redeploy.");
  const body = { contents: [{ parts: [{ inline_data: { mime_type: mime, data } }, { text: SCAN_PROMPT }] }] };
  if (GEMINI_CONFIGS[attempt]) body.generationConfig = GEMINI_CONFIGS[attempt];
  let res;
  try {
    res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body), signal,
    });
  } catch { throw new RetryError(504, model + " took too long to read the photo."); }
  if (res.status === 400 && attempt < GEMINI_CONFIGS.length - 1) return askGemini(model, mime, data, signal, attempt + 1);
  if (res.status === 429) throw new RetryError(429, "Gemini's free limit was reached for " + model + ". Try again later, or type the items in.");
  if (res.status === 404) throw new RetryError(502, "Gemini does not know the model \"" + model + "\". Check GEMINI_MODEL and GEMINI_FALLBACK_MODELS in Netlify.");
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "Gemini rejected the API key. Check GEMINI_API_KEY in Netlify.");
  if (!res.ok) throw new RetryError(502, "Gemini could not read the photo with " + model + " (error " + res.status + "). Try again, or type the items in.");
  let text = "";
  try {
    const out = await res.json();
    const parts = (((out.candidates || [])[0] || {}).content || {}).parts || [];
    text = parts.map((p) => p.text || "").join("");
  } catch { throw new RetryError(504, model + " took too long to read the photo."); }
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  try { return JSON.parse(text.slice(a, b + 1)); }
  catch { throw new RetryError(502, "The answer from " + model + " could not be understood. Try again, or type the items in."); }
}

// A quick health check for admins: can the key list models, and how fast does the chosen model answer?
async function diag() {
  const key = env("GEMINI_API_KEY");
  if (!key) throw new HttpError(500, "GEMINI_API_KEY is not set on the server. Add it in Netlify, then redeploy.");
  const model = scanModels()[0];
  const base = "https://generativelanguage.googleapis.com/v1beta/models";
  const timed = async (url, opts, ms) => {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
    try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
  };
  const out = { model, fallbacks: scanModels().slice(1), models: [], listError: "", test: "", detail: "", ms: 0 };
  try {
    const r = await timed(base + "?pageSize=200", { headers: { "x-goog-api-key": key } }, 3500);
    if (r.ok) {
      const j = await r.json();
      out.models = (j.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""))
        .filter((n) => n.includes("flash") && !/image|tts|audio|live/.test(n)).slice(0, 40);
    } else out.listError = "Gemini answered " + r.status + " when asked for the model list.";
  } catch { out.listError = "The model list did not arrive within 3.5 seconds."; }
  const t0 = Date.now();
  try {
    const r = await timed(base + "/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with the single word OK." }] }] }),
    }, 5000);
    out.ms = Date.now() - t0;
    out.test = r.ok ? "ok" : String(r.status);
    if (!r.ok) { const j = await r.json().catch(() => ({})); out.detail = String((j.error && j.error.message) || "").slice(0, 300); }
  } catch { out.ms = Date.now() - t0; out.test = "timeout"; }
  return out;
}

async function scan(me, body) {
  const mime = String(body.mime || "");
  const data = String(body.data || "");
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) throw new HttpError(400, "Use a JPEG, PNG or WebP image.");
  if (!data || data.length > 5500000 || /[^A-Za-z0-9+/=]/.test(data)) throw new HttpError(400, "That image is too large or not valid. Try a screenshot.");
  const today = new Date().toISOString().slice(0, 10);
  const counts = await load("scan-counts", { date: today, by: {} });
  const by = counts.date === today ? counts.by : {};
  const models = scanModels();
  const n = Math.max(0, Math.min(models.length - 1, Math.floor(Number(body.try) || 0)));
  if (n === 0) {
    // Only the first attempt for a photo counts toward the daily limit.
    if ((by[me.id] || 0) >= SCANS_PER_PERSON_PER_DAY) throw new HttpError(429, "You reached today's limit for photo reading. Type the items in.");
    by[me.id] = (by[me.id] || 0) + 1;
    await save("scan-counts", { date: today, by });
  }
  const limit = Math.max(3000, Math.min(25000, Number(env("SCAN_TIMEOUT_MS")) || 8000));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), limit);
  let d;
  try { d = await askGemini(models[n], mime, data, ctl.signal); }
  catch (e) { if (e instanceof RetryError) e.more = n < models.length - 1; throw e; }
  finally { clearTimeout(timer); }
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, 60)
    .filter((it) => it && num(it.price))
    .map((it) => ({ name: String(it.name || "Item").slice(0, 60), qty: Math.min(num(it.qty) || 1, 20), price: num(it.price) }));
  return {
    place: String(d.place || "").slice(0, 60),
    date: /^\d{4}-\d{2}-\d{2}$/.test(d.date || "") ? d.date : "",
    items, total: num(d.total), paid: num(d.paid), model: models[n],
  };
}

/* ---------- storage ---------- */
// users: [{id, ver, keyHash}]   one per person/device identity
// teams: [{id, name, invite, members:[{id, userId, name, admin}]}]
// site:  {adminUserId, createLinks:[{code, createdAt}], fails, lockUntil}
// orders-<teamId>: that team's orders
async function loadAll() {
  let users = await load("users", null), teams = await load("teams", null), site = await load("site", null);
  if (!users || !teams || !site) {
    // First run of the multi-team version: carry the single team over as the first team.
    const oldPeople = await load("people", []);
    const oldTeam = await load("team", null);
    users = users || oldPeople.map((p) => ({ id: p.id, ver: p.ver || newCode(), keyHash: p.keyHash || "" }));
    site = site || { adminUserId: "", createLinks: [], fails: 0, lockUntil: 0 };
    if (!teams) {
      teams = [];
      if (oldTeam && oldPeople.length) {
        const tid = crypto.randomUUID();
        teams.push({ id: tid, name: oldTeam.name || "Our team", invite: oldTeam.invite || newCode(),
          members: oldPeople.map((p) => ({ id: crypto.randomUUID(), userId: p.id, name: p.name, admin: !!p.admin })) });
        await save("orders-" + tid, await load("orders", []));
      }
    }
    await save("users", users); await save("teams", teams); await save("site", site);
  }
  return { users, teams, site };
}
const memberOf = (team, user) => team.members.find((m) => m.userId === user.id);
const pubMembers = (team) => team.members.map((m) => ({ id: m.id, name: m.name, admin: !!m.admin, joined: !!m.userId }));

/* ---------- routes ---------- */
async function route(req) {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const m = req.method;
  const is = (method, ...path) => m === method && parts.length === path.length && path.every((p, i) => p === "*" || p === parts[i]);
  const body = m === "GET" || m === "DELETE" ? {} : await req.json().catch(() => ({}));
  const { users, teams, site } = await loadAll();
  const saveUsers = () => save("users", users), saveTeams = () => save("teams", teams), saveSite = () => save("site", site);
  const cur = who(req, users); // the signed-in user, or null
  const newUser = () => { const u = { id: crypto.randomUUID(), ver: newCode(), keyHash: "" }; users.push(u); return u; };
  const nameTaken = (team, name, skipId) => team.members.some((x) => x.id !== skipId && x.name.toLowerCase() === name.toLowerCase());
  const freshKey = async (user) => { const key = newCode(); user.keyHash = keyHash(key); await saveUsers(); return key; };

  // Site admin: whoever holds the ADMIN_PIN value saved in Netlify. If you are already signed in, your account becomes the site admin.
  if (is("POST", "site", "signin")) {
    const adminPin = env("ADMIN_PIN");
    if (!adminPin) throw new HttpError(500, "ADMIN_PIN is not set on the server. Add it in Netlify, then redeploy.");
    if ((site.lockUntil || 0) > Date.now()) throw new HttpError(429, "Too many wrong setup codes. Try again in 15 minutes.");
    if (!safeEqual(String(body.adminPin || ""), adminPin)) {
      site.fails = (site.fails || 0) + 1;
      if (site.fails >= 5) { site.fails = 0; site.lockUntil = Date.now() + 15 * 60 * 1000; }
      await saveSite();
      throw new HttpError(403, "That setup code is wrong.");
    }
    site.fails = 0; site.lockUntil = 0;
    const user = cur || users.find((u) => u.id === site.adminUserId) || newUser();
    site.adminUserId = user.id;
    await saveUsers(); await saveSite();
    return json({ token: makeToken(user) });
  }

  if (is("POST", "signin")) {
    const hash = keyHash(String(body.key || ""));
    const user = users.find((u) => u.keyHash && safeEqual(u.keyHash, hash));
    if (!user) throw new HttpError(403, "This sign-in link no longer works. Ask your team admin for a new one.");
    return json({ token: makeToken(user) });
  }

  // Create-team links: made by the site admin, used once. Whoever uses one becomes that team's admin.
  const createLink = () => {
    const link = site.createLinks.find((l) => safeEqual(String(body.code || ""), l.code));
    if (!link) throw new HttpError(403, "This create-team link was already used or no longer works. Ask the site admin for a new one.");
    return link;
  };
  if (is("POST", "create-info")) { createLink(); return json({ ok: true }); }
  if (is("POST", "teams")) {
    const link = createLink();
    if (teams.length >= 50) throw new HttpError(400, "This site has too many teams.");
    const teamName = cleanName(body.team), myName = cleanName(body.name);
    const user = cur || newUser();
    const team = { id: crypto.randomUUID(), name: teamName, invite: newCode(), members: [{ id: crypto.randomUUID(), userId: user.id, name: myName, admin: true }] };
    teams.push(team);
    site.createLinks = site.createLinks.filter((l) => l !== link);
    await saveUsers(); await saveTeams(); await saveSite();
    return json({ token: makeToken(user), teamId: team.id });
  }

  // Team invite links: join as a new person, or sign back in as an existing member. Team admins cannot be picked here.
  const invited = () => {
    const team = teams.find((t) => safeEqual(String(body.code || ""), t.invite));
    if (!team) throw new HttpError(403, "This invite link no longer works. Ask your team admin for a new one.");
    return team;
  };
  if (is("POST", "invite")) {
    const team = invited();
    return json({ teamId: team.id, team: team.name, already: !!(cur && memberOf(team, cur)),
      people: team.members.filter((x) => !x.admin).map((x) => ({ id: x.id, name: x.name, claimed: !!x.userId })) });
  }
  if (is("POST", "join")) {
    const team = invited();
    if (cur && memberOf(team, cur)) return json({ token: makeToken(cur), teamId: team.id });
    let user;
    if (body.memberId) {
      const member = team.members.find((x) => x.id === body.memberId);
      if (!member) throw new HttpError(404, "That person is no longer in the team.");
      if (member.admin) throw new HttpError(403, "Team admins sign in with their personal sign-in link, not the invite link.");
      user = member.userId ? users.find((u) => u.id === member.userId) : cur;
      if (!user) user = newUser();
      member.userId = user.id;
    } else {
      if (team.members.length >= 60) throw new HttpError(400, "The team is full.");
      const name = cleanName(body.name);
      if (nameTaken(team, name)) throw new HttpError(400, "Someone called " + name + " is already in this team. If that is you, tap your name in the list instead.");
      user = cur || newUser();
      team.members.push({ id: crypto.randomUUID(), userId: user.id, name, admin: false });
    }
    await saveUsers(); await saveTeams();
    return json({ token: makeToken(user), teamId: team.id });
  }

  // Everything below needs a signed-in person.
  if (!cur) throw new HttpError(401, "Sign in again.");
  const me = cur;
  const isSite = site.adminUserId === me.id;
  const myTeams = teams.filter((t) => memberOf(t, me)).map((t) => { const x = memberOf(t, me); return { id: t.id, name: t.name, admin: !!x.admin, myName: x.name }; });

  if (is("GET", "me")) return json({ me: { id: me.id, site: isSite }, teams: myTeams });
  if (is("POST", "me", "link")) return json({ key: await freshKey(me) });
  if (is("POST", "scan")) {
    if (!myTeams.length) throw new HttpError(403, "Join a team before reading receipt photos.");
    return json(await scan(me, body));
  }

  if (parts[0] === "site" || is("GET", "diag")) {
    if (!isSite) throw new HttpError(403, "Only the site admin can do that.");
    const overview = () => json({ links: site.createLinks.map((l) => l.code), teams: teams.map((t) => ({ id: t.id, name: t.name, members: pubMembers(t) })) });
    if (is("GET", "diag")) return json(await diag());
    if (is("GET", "site")) return overview();
    if (is("POST", "site", "create-link")) {
      if (site.createLinks.length >= 20) throw new HttpError(400, "There are 20 unused create-team links already. Delete one first.");
      site.createLinks.push({ code: newCode(), createdAt: Date.now() });
      await saveSite();
      return overview();
    }
    if (is("DELETE", "site", "create-link", "*")) {
      site.createLinks = site.createLinks.filter((l) => l.code !== parts[2]);
      await saveSite();
      return overview();
    }
    const team = teams.find((t) => t.id === parts[2]);
    if (parts[1] === "teams" && !team) throw new HttpError(404, "That team no longer exists.");
    if (is("DELETE", "site", "teams", "*")) {
      teams.splice(teams.indexOf(team), 1);
      await saveTeams();
      await save("orders-" + team.id, []);
      return overview();
    }
    // "This is me": the site admin takes over a member's place in a team, keeping site admin rights.
    if (is("POST", "site", "teams", "*", "members", "*", "claim")) {
      const member = team.members.find((x) => x.id === parts[4]);
      if (!member) throw new HttpError(404, "That person is no longer in the team.");
      if (memberOf(team, me)) throw new HttpError(400, "You are already in this team.");
      let user = users.find((u) => u.id === member.userId);
      if (user) site.adminUserId = user.id; else { user = me; member.userId = me.id; }
      await saveTeams(); await saveSite();
      return json({ token: makeToken(user), teamId: team.id });
    }
    if (is("POST", "site", "teams", "*", "members", "*", "link")) {
      const member = team.members.find((x) => x.id === parts[4]);
      if (!member) throw new HttpError(404, "That person is no longer in the team.");
      let user = users.find((u) => u.id === member.userId);
      if (!user) { user = newUser(); member.userId = user.id; await saveTeams(); }
      return json({ key: await freshKey(user) });
    }
  }

  if (parts[0] === "t" && parts[1]) {
    const team = teams.find((t) => t.id === parts[1]);
    const mine = team && memberOf(team, me);
    if (!mine) throw new HttpError(403, "You are not in that team.");
    const sub = parts.slice(2);
    const at = (method, ...path) => m === method && sub.length === path.length && path.every((p, i) => p === "*" || p === sub[i]);
    const ordersKey = "orders-" + team.id;
    const adminOnly = () => { if (!mine.admin) throw new HttpError(403, "Only a team admin can do that."); };
    const people = () => json({ people: pubMembers(team) });

    if (at("GET")) return json({ team: { id: team.id, name: team.name, invite: team.invite },
      me: { id: mine.id, name: mine.name, admin: !!mine.admin }, people: pubMembers(team), orders: await load(ordersKey, []) });

    if (at("POST", "orders")) {
      const orders = await load(ordersKey, []);
      if (orders.length >= 2000) throw new HttpError(400, "The history is full. Delete old orders first.");
      const o = cleanOrder(body.order, team.members);
      orders.push({ id: crypto.randomUUID(), createdBy: me.id, createdAt: Date.now(), ...o });
      await save(ordersKey, orders);
      return json({ orders });
    }
    if (sub[0] === "orders" && sub[1]) {
      const orders = await load(ordersKey, []);
      const idx = orders.findIndex((o) => o.id === sub[1]);
      if (idx < 0) throw new HttpError(404, "That order no longer exists.");
      const old = orders[idx];
      const mayEdit = () => { if (!mine.admin && old.createdBy !== me.id) throw new HttpError(403, "Only the person who added this order, or a team admin, can change it."); };
      if (at("PUT", "orders", "*")) {
        mayEdit();
        const o = cleanOrder(body.order, team.members);
        o.transfers = o.transfers.map((t) => {
          const was = (old.transfers || []).find((x) => x.paid && x.from === t.from && x.to === t.to && x.amount === t.amount);
          return was ? { ...t, paid: true, paidAt: was.paidAt || 0 } : t;
        });
        orders[idx] = { id: old.id, createdBy: old.createdBy, createdAt: old.createdAt, ...o };
        await save(ordersKey, orders);
        return json({ orders });
      }
      if (at("DELETE", "orders", "*")) {
        mayEdit();
        orders.splice(idx, 1);
        await save(ordersKey, orders);
        return json({ orders });
      }
      if (at("POST", "orders", "*", "paid")) {
        const t = (old.transfers || [])[Number(body.index)];
        if (!t) throw new HttpError(404, "That payment no longer exists.");
        if (t.to !== mine.name) throw new HttpError(403, "Only " + t.to + " can mark this as paid.");
        t.paid = !!body.paid; t.paidAt = t.paid ? Date.now() : 0;
        await save(ordersKey, orders);
        return json({ orders });
      }
    }

    if (at("POST", "leave")) {
      if (mine.admin && team.members.filter((x) => x.admin).length === 1) {
        throw new HttpError(400, team.members.length > 1
          ? "You are the only team admin. Make someone else a team admin before you leave."
          : "You are the only person in this team. Ask the site admin to delete the team instead.");
      }
      team.members = team.members.filter((x) => x !== mine);
      await saveTeams();
      return json({ ok: true });
    }

    if (at("POST", "invite")) { adminOnly(); team.invite = newCode(); await saveTeams(); return json({ invite: team.invite }); }
    if (at("POST", "people")) {
      adminOnly();
      if (team.members.length >= 60) throw new HttpError(400, "The team is full.");
      const name = cleanName(body.name);
      if (nameTaken(team, name)) throw new HttpError(400, "That name is already in the team.");
      team.members.push({ id: crypto.randomUUID(), userId: "", name, admin: false });
      await saveTeams();
      return people();
    }
    if (sub[0] === "people" && sub[1]) {
      adminOnly();
      const member = team.members.find((x) => x.id === sub[1]);
      if (!member) throw new HttpError(404, "That person is no longer in the team.");
      if (at("POST", "people", "*", "link")) {
        let user = users.find((u) => u.id === member.userId);
        if (!user) { user = newUser(); member.userId = user.id; await saveTeams(); }
        return json({ key: await freshKey(user) });
      }
      if (at("PUT", "people", "*")) {
        if (!body.admin && member.admin && team.members.filter((x) => x.admin).length === 1) throw new HttpError(400, "There must be at least one team admin.");
        member.admin = !!body.admin;
        await saveTeams();
        return people();
      }
      if (at("DELETE", "people", "*")) {
        if (member === mine) throw new HttpError(400, "Use Leave team to remove yourself.");
        team.members = team.members.filter((x) => x !== member);
        await saveTeams();
        return people();
      }
    }
  }

  throw new HttpError(404, "Not found.");
}

export default async (req) => {
  try { return await route(req); }
  catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, retry: !!e.retry, more: !!e.more }, e.status);
    console.error(e);
    return json({ error: "Something went wrong on the server." }, 500);
  }
};
