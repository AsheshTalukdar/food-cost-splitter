// The page. One `state` object, small renderX() functions, and live data from Firestore.
import { LOCAL, fs, db, onUser, leave as signOutUser, googleSignIn, testSignIn, askGemini, photosReady } from "./firebase.js";
import { makeData } from "./data.js";
import { num, compute, debts, balance, cleanOrder, usesMember, toText, modelName, scanNote, voteCount, notesOf, bestPlaces, spending, monthText, votesBy, foodTrends, risingFoods, foodKey } from "./split.js";
import { readPhotos, MAX_PHOTOS, READS_PER_DAY } from "./scan.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const METHODS = ["bKash", "Cash", "Bank"];
const TEAM_KEY = "denapaona-team", INVITE_KEY = "denapaona-invite";
const PAGE = 200, THEME_KEY = "denapaona-theme";

const VIEWS = ["best", "food", "profile", "find", "new", "site"];
const viewFromHash = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home");
const blank = () => ({
  user: null, profile: undefined, isSite: false, teams: null, docs: {}, request: null, invite: null, summaries: {}, month: "", monthData: {}, view: viewFromHash(),
  directory: null, joinBy: {},
  teamId: "", team: null, members: [], orders: null, max: PAGE, claims: [], myClaim: null,
  form: null, scan: { busy: false, msg: "" }, site: { teams: [], requests: [], deleted: [] },
});
let state = { status: "loading", ...blank() };
let data = null;
const ui = { busy: {}, drafts: {}, confirm: "", message: "", note: "", open: {}, methods: {}, picked: {}, merge: {}, forms: {} };
let userStops = [], teamStops = [], joinStops = {}, docStops = {};

/* ---------- small helpers ---------- */
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "text") el.textContent = v;
    else if (k === "on") for (const ev in v) el.addEventListener(ev, v[ev]);
    else if (k === "disabled") el.disabled = !!v;
    else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c || c === 0) el.append(c);
  return el;
}
const $ = (id) => document.getElementById(id);
const tk = (n) => "Tk " + Math.round(n).toLocaleString("en-US");
const d2 = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const clone = (o) => JSON.parse(JSON.stringify(o));
const isoDay = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
function niceDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  return m ? Number(m[3]) + " " + MONTHS[Number(m[2]) - 1] + " " + m[1] : "No date";
}
const store = (kind, key, value) => {
  try { const s = kind === "tab" ? sessionStorage : localStorage; if (value === undefined) return s.getItem(key) || ""; if (value) s.setItem(key, value); else s.removeItem(key); } catch { /* private mode */ }
  return "";
};
// Redraws a section without losing the cursor when live data arrives while someone is typing.
function draw(id, ...children) {
  const el = $(id), f = document.activeElement, keep = f && f.id && el.contains(f) ? { id: f.id, at: f.type === "text" ? [f.selectionStart, f.selectionEnd] : null } : null;
  el.replaceChildren(...children.flat().filter(Boolean));
  const again = keep && $(keep.id);
  if (again) { again.focus({ preventScroll: true }); if (keep.at && again.setSelectionRange) again.setSelectionRange(...keep.at); }
}
function draft(id, initial, attrs) {
  const el = h("input", { id, type: "text", maxlength: "30", autocomplete: "off", value: ui.drafts[id] ?? initial, ...attrs });
  el.addEventListener("input", () => { ui.drafts[id] = el.value; });
  return el;
}
const name30 = (v) => String(v || "").trim().replace(/\s+/g, " ").slice(0, 30);
function explain(e) {
  console.error(e);
  const code = e.code || "";
  if (code.includes("permission-denied")) return "That isn't allowed, or someone changed it first. Reload the page and try again.";
  if (code.includes("unavailable") || code.includes("network")) return "Firebase can't be reached. Check your connection and try again.";
  if (code.includes("resource-exhausted")) return "Today's free Firebase limit is used up. It resets overnight.";
  if (code.includes("popup-blocked")) return "Your browser blocked the Google window. Allow pop-ups for this page, then try again.";
  if (code.includes("popup-closed") || code.includes("cancelled-popup")) return "The Google window was closed before you signed in. Try again.";
  return code ? "Something went wrong (" + code + "). Try again." : e.message;
}
// Runs one action at a time per key, and shows what went wrong.
async function run(key, work, done) {
  if (ui.busy[key]) return;
  if (navigator.onLine === false) { ui.message = "You're offline. Connect to the internet and try again."; renderNotice(); return; }
  ui.busy[key] = true; ui.message = ""; ui.note = ""; ui.confirm = ""; renderAll();
  try { const v = await work(); delete ui.busy[key]; if (done) done(v); }
  catch (e) { delete ui.busy[key]; ui.message = explain(e); }
  renderAll();
}
const btn = (text, cls, fn, attrs) => h("button", { type: "button", class: cls, text, on: { click: fn }, ...attrs });
function confirmBtn(key, text, sure, fn, disabled) {
  const asking = ui.confirm === key;
  return btn(asking ? sure : text, "small danger", () => { if (asking) fn(); else { ui.confirm = key; renderAll(); } }, { disabled });
}
async function copy(text, button, label) {
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch { ok = false; }
  button.textContent = ok ? "Copied" : "Copy didn't work";
  setTimeout(() => { button.textContent = label; }, 1800);
}
function copyBtn(label, text, cls = "small") { const b = btn(label, cls, () => copy(typeof text === "function" ? text() : text, b, label)); return b; }

/* ---------- light and dark ---------- */
// index.html sets the first one before anything is drawn. Until someone chooses, it follows their device.
const isDark = () => document.documentElement.dataset.theme === "dark";
function setTheme(theme) { document.documentElement.dataset.theme = theme; renderBar(); }
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => { if (!store("", THEME_KEY)) setTheme(e.matches ? "dark" : "light"); });
window.addEventListener("storage", (e) => { if (e.key === THEME_KEY && e.newValue) setTheme(e.newValue); });
const ICONS = {
  moon: ["M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"],
  sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"],
};
function icon(name) {
  const make = (tag, attrs) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
  const svg = make("svg", { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" });
  svg.append(...ICONS[name].map((d) => make("path", { d })));
  return svg;
}
// Shows the mode a tap switches to.
function themeBtn() {
  const next = isDark() ? "light" : "dark", label = "Switch to " + next + " mode";
  const b = btn("", "small iconbtn", () => { store("", THEME_KEY, next); setTheme(next); }, { id: "theme", "aria-label": label, title: label });
  b.append(icon(next === "dark" ? "moon" : "sun"));
  return b;
}

/* ---------- people ---------- */
const ownerOf = (t) => t.owner || t.admins[0];
const roleOf = (t, m) => (!m.uid ? "Not joined yet" : m.uid === ownerOf(t) ? "Team owner" : t.admins.includes(m.uid) ? "Team admin" : "Member");
const mySeat = () => (state.teams || []).find((t) => t.teamId === state.teamId);
const myId = () => mySeat()?.memberId || "";
const amAdmin = () => !!state.team && state.team.admins.includes(state.user.uid);
const active = () => state.members.filter((m) => m.active).sort((a, b) => a.name.localeCompare(b.name));
const nameOf = (id) => nameIn(state.members, id);
// For votes and notes, which belong to a Google account.
function whoIn(members, uid) {
  const m = members.find((x) => x.uid === uid && x.active) || members.find((x) => x.uid === uid);
  return m ? nameIn(members, m.id) : "Former member";
}
function nameIn(members, id) {
  const m = members.find((x) => x.id === id);
  if (!m) return "Former member";
  const same = members.filter((x) => x.active).sort((a, b) => a.name.localeCompare(b.name)).filter((x) => x.name.toLowerCase() === m.name.toLowerCase());
  return same.length > 1 && m.active ? m.name + " (" + (same.findIndex((x) => x.id === id) + 1) + ")" : m.name;
}

/* ---------- live data ---------- */
const failed = (e) => { ui.message = explain(e); renderNotice(); };
const stopAll = (list) => { list.forEach((s) => s()); list.length = 0; };
function start(user) {
  stopAll(teamStops); stopAll(userStops);
  Object.values({ ...joinStops, ...docStops }).forEach((s) => s()); joinStops = {}; docStops = {};
  if (!user && VIEWS.includes(location.hash.slice(1))) history.replaceState(null, "", location.pathname);
  state = { status: user ? "loading" : "out", ...blank(), user };
  ui.drafts = {}; ui.forms = {}; ui.confirm = ""; ui.message = ""; ui.note = "";
  data = user ? makeData(fs, db, user) : null;
  renderAll();
  if (!user) return;
  userStops.push(
    data.watchProfile((p) => { state.profile = p; settle(); }, failed),
    watchMyTeams(user),
    data.watchRequest((r) => { state.request = r; renderAccount(); }, failed));
  let checked = false;
  data.isSiteAdmin().then((yes) => {
    if (!yes || state.user !== user) return;
    state.isSite = true;
    userStops.push(
      data.watchAllTeams((l) => { state.site.teams = l.sort((a, b) => a.name.localeCompare(b.name)); renderSite(); renderBar(); if (!checked) { checked = true; data.listMissing(l).catch(console.error); } }, failed),
      data.watchDeleted((l) => { state.site.deleted = l; renderSite(); }, failed),
      data.watchRequests((l) => { state.site.requests = l; renderSite(); renderBar(); }, failed));
    renderAll();
  }, failed);
}
// Right after the database is set up, Firebase needs a few minutes to prepare this search. Keep trying until it's ready.
function watchMyTeams(user) {
  let stop = () => {}, timer = 0, waiting = false;
  const begin = () => {
    stop = data.watchMyTeams((l) => {
      if (waiting) { waiting = false; ui.note = ""; }
      state.teams = l; watchDocs(); pickTeam(); settle();
    }, (e) => {
      if (state.user !== user) return;
      if (!String(e.code).includes("failed-precondition")) return failed(e);
      console.warn(e.message);
      waiting = true; ui.note = "Firebase is still getting the database ready. This page will carry on by itself in a few minutes.";
      renderNotice();
      timer = setTimeout(begin, 15000);
    });
  };
  begin();
  return () => { clearTimeout(timer); stop(); };
}
function settle() {
  if (state.profile !== undefined && state.teams && docsReady()) { const was = state.status; state.status = "ready"; if (was !== "ready" && state.profile) { checkInvite(); if (!openTeams().length || state.view === "find") loadDirectory(); } }
  renderAll();
}
const isArchived = (id) => !!state.docs[id]?.archived;
const openTeams = () => (state.teams || []).filter((t) => state.docs[t.teamId] && !isArchived(t.teamId));
const docsReady = () => state.teams.every((t) => t.teamId in state.docs);
// Follows every team I'm in, so archiving or bringing one back shows up at once.
function watchDocs() {
  for (const id of Object.keys(docStops)) if (!state.teams.some((t) => t.teamId === id)) { docStops[id](); delete docStops[id]; delete state.docs[id]; }
  for (const { teamId: id } of state.teams) if (!docStops[id]) followDoc(id, 5);
}
function followDoc(id, tries) {
  let timer = 0;
  const stop = data.watchTeam(id, (t) => {
    const back = isArchived(id) && t && !t.archived;
    state.docs[id] = t;
    if (back) delete state.summaries[id];
    if (t && !t.archived && t.admins.includes(state.user.uid)) watchJoining(id);
    else if (joinStops[id]) { joinStops[id](); delete joinStops[id]; delete state.joinBy[id]; }
    pickTeam(); settle();
  }, () => {
    // Just after joining, this can run a moment before the team lets me in.
    if (!(id in state.docs)) state.docs[id] = null;
    if (tries) timer = setTimeout(() => followDoc(id, tries - 1), 1500);
    settle();
  });
  docStops[id] = () => { clearTimeout(timer); stop(); };
}
function pickTeam() {
  const mine = (id) => state.teams.some((t) => t.teamId === id) && !isArchived(id);
  if (!mine(state.teamId)) {
    if (!docsReady()) { if (state.teamId) openTeam(""); return; }
    const want = mine(store("", TEAM_KEY)) ? store("", TEAM_KEY) : openTeams()[0]?.teamId || "";
    if (want !== state.teamId) openTeam(want);
    if (!want && !state.directory && state.status === "ready") loadDirectory();
  }
}
// An admin of several teams hears about join requests in all of them, not only the open one.
function watchJoining(id) {
  if (joinStops[id]) return;
  const end = () => { delete joinStops[id]; delete state.joinBy[id]; renderAccount(); };
  joinStops[id] = data.watchJoinRequests(id, (l) => { state.joinBy[id] = l; renderAccount(); }, end);
}
function openTeam(id) {
  stopAll(teamStops);
  // An order being typed waits here while its person looks at another team.
  if (state.teamId && state.form) ui.forms[state.teamId] = state.form;
  Object.assign(state, { teamId: id, team: null, members: [], orders: null, max: PAGE, claims: [], myClaim: null, form: ui.forms[id] || null });
  delete ui.forms[id];
  ui.confirm = ""; ui.merge = {}; ui.open.foodKey = "";
  if (!id) return;
  store("", TEAM_KEY, id);
  let watchingClaims = false;
  // Losing access also ends these, and the list of my teams then moves us on.
  const quiet = (e) => { if (!String(e.code).includes("permission-denied")) failed(e); };
  teamStops.push(
    data.watchTeam(id, (t) => {
      state.team = t;
      if (t && amAdmin() && !watchingClaims) { watchingClaims = true; teamStops.push(data.watchClaims(id, (c) => { state.claims = c; renderPeople(); }, quiet)); watchJoining(id); }
      renderAll();
    }, quiet),
    data.watchMembers(id, (m) => { state.members = m; syncSeat(); renderAll(); }, quiet),
    data.watchMyClaim(id, (c) => { state.myClaim = c; renderPeople(); }, quiet),
    watchOrders(id, quiet));
}
let stopOrders = () => {};
function watchOrders(id, err) {
  stopOrders();
  stopOrders = data.watchOrders(id, state.max, (o) => {
    delete state.summaries[id];
    state.orders = o.sort((a, b) => (a.date === b.date ? (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) : a.date < b.date ? 1 : -1));
    renderOpen(); renderForm(false); renderHistory(); renderPeople(); if (["profile", "best", "food"].includes(state.view)) renderAccount();
  }, err);
  return () => stopOrders();
}
// Keeps my private profile and this team's entry for me in step.
function syncSeat() {
  const seat = mySeat(), me = state.members.find((m) => m.id === seat?.memberId);
  if (!seat || !me || !state.profile) return;
  if (state.profile.seats?.[seat.teamId] !== seat.memberId) data.saveSeat(seat.teamId, seat.memberId).catch(console.error);
  if ((me.bkash || "") !== (state.profile.bkash || "")) data.saveProfile(state.profile.nickname, state.profile.bkash || "", [seat]).catch(console.error);
}
async function loadDirectory() {
  try { state.directory = await data.listTeams(state.teams.map((t) => t.teamId)); renderAccount(); } catch (e) { failed(e); }
}
// `auto` joins straight away: used when someone made their account because of this link.
async function checkInvite(auto) {
  const code = store("tab", INVITE_KEY);
  if (!code) return;
  try {
    const i = await data.openInvite(code);
    if (!i) { store("tab", INVITE_KEY, ""); ui.message = "This invite link no longer works. Ask your team admin for a new one."; }
    else if (state.teams.some((t) => t.teamId === i.teamId)) { store("tab", INVITE_KEY, ""); if (isArchived(i.teamId)) ui.message = i.teamName + " is archived. See your profile."; else openTeam(i.teamId); }
    else if (auto) { await joinByInvite({ ...i, code }); }
    else state.invite = { ...i, code };
  } catch (e) { ui.message = explain(e); }
  renderAll();
}

/* ---------- account, joining, team requests ---------- */
async function joinByInvite(i) {
  store("", TEAM_KEY, i.teamId);
  await data.join(i.teamId, i.code, state.profile.nickname, state.profile.bkash || "", state.profile.seats?.[i.teamId]);
  store("tab", INVITE_KEY, ""); state.invite = null; go("home");
  ui.note = "Welcome to " + i.teamName + ".";
  if (state.teams.some((t) => t.teamId === i.teamId)) openTeam(i.teamId);
}
function signInCard() {
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|; wv\)/i.test(navigator.userAgent);
  return h("div", { class: "card" },
    h("h2", { text: store("tab", INVITE_KEY) ? "Sign in to join the team" : "Sign in" }),
    h("p", { class: "sub", text: "Use your Google account. You can choose a nickname next." }),
    inApp ? h("div", { class: "notice" }, "Google doesn't allow sign-in inside this app's browser. Open this page in Chrome or Safari instead. ",
      copyBtn("Copy page link", () => location.origin + (store("tab", INVITE_KEY) ? "/#join=" + store("tab", INVITE_KEY) : ""), "link")) : null,
    btn("Sign in with Google", "primary", () => run("signin", googleSignIn), { disabled: ui.busy.signin }),
    LOCAL ? h("div", { class: "block" }, h("strong", { text: "Test people (this computer only)" }),
      h("div", { class: "chips" }, ["Ashesh", "Shamms", "Nawaz", "Shafin"].map((n) => btn(n, "chip", () => run("signin", () => testSignIn(n)))))) : null);
}
function profileCard() {
  const first = !state.profile;
  const form = h("form", { class: "card", novalidate: "" },
    h("h2", { text: first ? "Choose your nickname" : "Your profile" }),
    first ? h("p", { class: "sub", text: store("tab", INVITE_KEY) ? "Your teammates will see this name. You'll join the team next." : "Your teammates will see this name. You can change it later in your profile." }) : null,
    h("label", { for: "nick" }, "Nickname shown in orders", draft("nick", state.profile?.nickname || name30(state.user.displayName), {})),
    first ? null : h("label", { for: "bkash" }, "bKash number (optional, your teams can see it)", draft("bkash", state.profile?.bkash || "", { inputmode: "tel", maxlength: "20", placeholder: "01XXXXXXXXX" })),
    h("div", { class: "actions" }, h("button", { class: "primary", type: "submit", disabled: ui.busy.profile, text: first ? "Continue" : "Save" })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const nick = name30($("nick").value), bkash = $("bkash")?.value.trim() || "";
    if (!nick) { ui.message = "Enter a nickname."; renderNotice(); return; }
    if (bkash && !/^\+?[0-9][0-9 -]{5,18}$/.test(bkash)) { ui.message = "That bKash number doesn't look right. Use digits only."; renderNotice(); return; }
    run("profile", () => data.saveProfile(nick, bkash, state.teams || []), () => {
      delete ui.drafts.nick; delete ui.drafts.bkash;
      if (!first) ui.note = "Profile saved.";
      if (first) { state.profile = { nickname: nick, bkash, ...state.profile }; checkInvite(true); if (!state.teams.length) loadDirectory(); }
    });
  });
  return form;
}
function inviteCard() {
  const i = state.invite, close = () => { state.invite = null; store("tab", INVITE_KEY, ""); };
  return h("div", { class: "card" }, h("h2", { text: "Join " + i.teamName }),
    h("p", { class: "sub", text: "You'll join as " + state.profile.nickname + ". Everyone in the team can see its orders." }),
    h("div", { class: "actions" },
      btn("Join", "primary", () => run("join", () => joinByInvite(i), () => { ui.note = "Welcome to " + i.teamName + "."; }), { disabled: ui.busy.join }),
      btn("Not now", "", () => { close(); renderAccount(); })));
}
function requestBox() {
  const r = state.request;
  if (r?.status === "pending") return h("div", { class: "block" }, h("strong", { text: "You asked for the team " + r.teamName }),
    h("span", { class: "sub", text: "The site admin needs to approve it. The team appears here when they do." }),
    h("div", {}, btn("Cancel request", "small", () => run("request", data.dropRequest), { disabled: ui.busy.request })));
  const form = h("form", { class: "block", novalidate: "" },
    h("strong", { text: "Start a new team" }),
    r?.status === "rejected" ? h("span", { class: "sub", text: "Your request for " + r.teamName + " wasn't approved. You can ask again." }) : null,
    h("div", { class: "grid" }, h("label", { for: "team-name" }, "Team name", draft("team-name", "", { placeholder: "Office lunch" })),
      h("button", { type: "submit", style: "align-self:flex-end", disabled: ui.busy.request, text: state.isSite ? "Create team" : "Request team" })),
    h("span", { class: "sub", text: state.isSite ? "You're the site admin, so it's created right away." : "The site admin approves new teams. You become the team's admin." }));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name30($("team-name").value);
    if (!n) { ui.message = "Enter a team name."; renderNotice(); return; }
    run("request", () => (state.isSite ? data.createTeam(n, state.user.uid, state.profile.nickname, false) : data.requestTeam(state.profile.nickname, n)),
      (id) => { delete ui.drafts["team-name"]; if (id) { store("", TEAM_KEY, id); if (state.teams.some((t) => t.teamId === id)) openTeam(id); go("home"); } });
  });
  return form;
}
function findBox() {
  const l = state.directory, busy = !!ui.busy.find, act = (work) => run("find", async () => { await work(); await loadDirectory(); });
  return h("div", { class: "block" }, h("strong", { text: "Find a team" }),
    h("span", { class: "sub", text: "Ask to join, and that team's admin will accept you. If you have an invite link, open it to join right away." }),
    !l ? h("span", { class: "empty", text: "Loading teams…" }) : !l.length ? h("span", { class: "empty", text: "There are no teams yet." })
      : h("div", { class: "rows" }, l.map((t) => h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: t.name })),
        h("div", { class: "end" }, t.mine || state.teams.some((x) => x.teamId === t.id) ? h("span", { class: "pill paid", text: "You're in" })
          : t.asked ? [h("span", { class: "pill unpaid", text: "Waiting for admin" }), btn("Cancel", "small", () => act(() => data.dropJoinRequest(t.id)), { disabled: busy })]
            : btn("Ask to join", "small primary", () => act(() => data.askToJoin(t.id, state.profile.nickname)), { disabled: busy }))))));
}
function joiningBox() {
  const joining = state.joinBy[state.teamId] || [];
  if (!amAdmin() || !joining.length) return null;
  const busy = !!ui.busy.people;
  return h("div", { class: "card" }, h("h2", { text: "Waiting to join " + state.team.name }), h("div", { class: "rows" }, joining.map((r) => h("div", { class: "row" },
    h("div", { class: "who" }, h("strong", { text: r.name }), h("small", { text: "Accept only people you know. They'll see all of this team's orders." })),
    h("div", { class: "end" }, btn("Accept", "small primary", () => run("people", () => data.acceptJoin(state.team, r, state.members)), { disabled: busy }),
      btn("Decline", "small", () => run("people", () => data.dropJoinRequest(state.teamId, r.id)), { disabled: busy }))))));
}
/* ---------- navigation: the top bar, the sidebar and the pages ---------- */
function setView(view) {
  $("menu").close();
  state.view = view;
  ui.confirm = ""; ui.message = ""; ui.note = "";
  delete ui.drafts.nick; delete ui.drafts.bkash;
  state.summaries = {}; state.monthData = {};
  if (view === "find" && state.teams) { state.directory = null; loadDirectory(); }
  renderAll();
  window.scrollTo(0, 0);
}
function go(view) {
  if (view !== state.view) history.pushState(null, "", view === "home" ? location.pathname : "#" + view);
  setView(view);
}
const teamLabel = (id) => state.docs[id]?.name || "…";
const backAsks = () => state.site.teams.filter((t) => t.archived && !t.deleting && t.askBack?.status === "pending");
const signedIn = () => state.status === "ready" && !!state.profile;
function renderBar() {
  if (!signedIn()) {
    $("menu").close();
    return draw("bar", h("div", {}, h("h1", { text: "DenaPaona" }), h("p", { class: "sub", text: "Each person pays for what they ordered, with discounts, fees and refunds shared in proportion." })));
  }
  const waiting = (id) => (state.joinBy[id] || []).length, joining = state.teams.reduce((n, t) => n + waiting(t.teamId), 0), asks = state.site.requests.length + backAsks().length;
  draw("bar",
    h("button", { type: "button", id: "burger", class: "burger", "aria-label": joining + asks ? "Open menu, requests waiting" : "Open menu", "aria-haspopup": "dialog", on: { click: () => $("menu").showModal() } },
      h("i"), h("i"), h("i"), joining + asks ? h("span", { class: "dot" }) : null),
    h("h1", { text: "DenaPaona" }),
    state.teamId ? h("div", { class: "where" }, h("strong", { text: teamLabel(state.teamId) }), h("div", { class: "sub", text: state.profile.nickname + (amAdmin() ? (ownerOf(state.team) === state.user.uid ? " · team owner" : " · team admin") : "") })) : null);
  const fill = (b, text, count) => { b.append(h("span", { text }), count ? h("span", { class: "count", text: String(count) }) : ""); return b; };
  const item = (text, view, count) => fill(btn("", "item", () => go(view), { "aria-current": state.view === view ? "page" : null }), text, count);
  draw("menu-body",
    h("div", { class: "head" }, h("div", {}, h("strong", { text: state.profile.nickname }), h("div", { class: "sub", style: "overflow-wrap:anywhere", text: state.user.email || "" })),
      h("div", { class: "tools" }, themeBtn(), btn("×", "small iconbtn", () => $("menu").close(), { "aria-label": "Close menu" }))),
    openTeams().length ? h("span", { class: "sub", text: "Your teams" }) : item("Home", "home"),
    openTeams().map((t) => fill(btn("", "item", () => { if (t.teamId !== state.teamId) openTeam(t.teamId); go("home"); },
      { "aria-current": state.view === "home" && t.teamId === state.teamId ? "page" : null }), teamLabel(t.teamId), waiting(t.teamId))),
    openTeams().length ? [h("hr"), item("Best restaurants", "best"), item("Food trends", "food")] : null,
    h("hr"), item("Profile", "profile"), item("Find a team", "find"), item("New team", "new"),
    state.isSite ? item("Site admin", "site", asks) : null,
    h("hr"), btn("Sign out", "item", () => run("signout", signOutUser)));
}
const backBtn = () => btn("← Back" + (state.teamId ? " to " + teamLabel(state.teamId) : ""), "", () => go("home"), { style: "align-self:flex-start" });

/* ---------- profile page ---------- */
async function loadSummary(id) {
  if (ui.busy["sum" + id]) return;
  ui.busy["sum" + id] = true;
  try { state.summaries[id] = await data.teamSummary(id, PAGE); } catch (e) { state.summaries[id] = { error: explain(e) }; }
  delete ui.busy["sum" + id];
  if (state.view === "profile") renderAccount();
}
// Nothing but this message is readable in an archived team.
function archivedTeam(teamId) {
  const t = state.docs[teamId], admin = t.admins.includes(state.user.uid), ask = t.askBack?.status;
  const wrap = h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: t.name }), h("span", { class: "pill unpaid", text: "Archived" })),
    h("div", { class: "body" },
      h("p", { text: "This team is archived. Its history is kept, but new orders are off. " + (admin ? "You can ask the site admin to unarchive it." : "Please ask your team admin to get it unarchived.") }),
      ask === "pending" ? h("span", { class: "sub", text: t.askBack.name + " asked the site admin to unarchive it. Waiting for an answer." }) : null,
      ask === "declined" ? h("span", { class: "sub", text: "The site admin decided to keep it archived." }) : null,
      admin && ask !== "pending" ? h("div", {}, btn(ask ? "Ask again" : "Ask to unarchive", "small primary", () => run("people", () => data.askBack(teamId, state.profile.nickname), () => { ui.note = "Your request was sent to the site admin."; }), { disabled: ui.busy.people })) : null));
  wrap.open = !!ui.open["p" + teamId];
  wrap.addEventListener("toggle", () => { ui.open["p" + teamId] = wrap.open; });
  return wrap;
}
function joinedTeam({ teamId, memberId }) {
  if (isArchived(teamId)) return archivedTeam(teamId);
  const live = teamId === state.teamId && state.team && state.orders && state.members.length;
  const s = live ? { team: state.team, orders: state.orders, members: state.members } : state.summaries[teamId];
  const body = h("div", { class: "body" });
  const wrap = h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: teamLabel(teamId) })), body);
  wrap.open = !!ui.open["p" + teamId];
  wrap.addEventListener("toggle", () => {
    ui.open["p" + teamId] = wrap.open;
    if (wrap.open && !s) loadSummary(teamId);
  });
  if (!s) body.append(h("p", { class: "empty", text: "Loading…" }));
  else if (s.error) body.append(h("p", { class: "empty", text: s.error }), btn("Try again", "small", () => { delete state.summaries[teamId]; renderAccount(); loadSummary(teamId); }));
  else {
    const b = balance(s.orders, memberId), url = location.origin + "/#join=" + s.team.invite, owner = ownerOf(s.team) === state.user.uid;
    body.append(h("div", { class: "stats" },
      h("div", { class: "stat" }, h("span", { class: "sub", text: "You owe" }), h("span", { class: "total num", text: tk(b.owe) })),
      h("div", { class: "stat" }, h("span", { class: "sub", text: "You're owed" }), h("span", { class: "total num", text: tk(b.owed) }))),
    h("div", { class: "actions" }, btn("Open team", "small primary", () => { if (teamId !== state.teamId) openTeam(teamId); go("home"); }),
      s.team.archived ? null : copyBtn("Copy invite link", url),
      s.orders.length ? btn("Download as text", "small", () => downloadHistory(s.team, s.members), { disabled: ui.busy.txt }) : null,
      owner ? null : confirmBtn("leave" + teamId, "Leave team", "Tap again to leave", () => run("people", () => data.leave(s.team, memberId), () => { delete state.summaries[teamId]; ui.note = "You left " + teamLabel(teamId) + "."; }), ui.busy.people)));
    if (owner) body.append(h("span", { class: "sub", text: "You own this team. To leave, first make someone else the owner." }));
    else if (ui.confirm === "leave" + teamId && (b.owe || b.owed)) body.append(h("span", { class: "sub", text: "You still have unsettled payments here. They stay in the team's history." }));
    if (s.team.admins.includes(state.user.uid) && !s.team.archived) body.append(manageBox(s, memberId));
    else body.append(h("div", { class: "block" }, h("strong", { text: "Members (" + s.members.filter((m) => m.active).length + ")" }),
      h("div", { class: "rows" }, s.members.filter((m) => m.active).sort((a, b) => a.name.localeCompare(b.name)).map((m) =>
        h("div", { class: "row" }, h("div", { class: "who" }, memberName(s, m, memberId), h("small", { text: roleOf(s.team, m) })))))));
  }
  return wrap;
}
// A member's name with how often they voted up and down in this team. People who haven't joined can't vote.
function memberName(s, m, myMember) {
  const v = m.uid ? votesBy(s.orders, m.uid) : null;
  return h("div", { class: "named" }, h("strong", { text: nameIn(s.members, m.id) + (m.id === myMember ? " (you)" : "") }),
    v ? h("span", { class: "tally num" }, h("span", { class: "up", "aria-label": v.up + " up", text: "▲ " + v.up }), h("span", { "aria-label": v.down + " down", text: "▼ " + v.down })) : null);
}
// Admins manage people here. The owner can do everything; other admins can't touch admins.
function manageBox(s, myMember) {
  const { team: t, members } = s;
  const me = state.user.uid, owner = ownerOf(t) === me, busy = !!ui.busy.people;
  const people = members.filter((m) => m.active).sort((a, b) => a.name.localeCompare(b.name));
  const act = (work, note) => run("people", work, () => { ui.note = note; delete state.summaries[t.id]; if (t.id !== state.teamId) loadSummary(t.id); });
  const can = people.filter((m) => m.uid && !t.admins.includes(m.uid));
  const picked = (ui.picked[t.id] = new Set([...(ui.picked[t.id] || [])].filter((u) => can.some((m) => m.uid === u))));
  const make = btn("Make admin", "small primary", () => { const l = [...picked]; picked.clear(); act(() => data.addAdmins(t.id, l), l.length > 1 ? l.length + " people are now admins." : "They're now an admin."); });
  const count = () => { make.disabled = busy || !picked.size; make.textContent = picked.size > 1 ? "Make " + picked.size + " people admins" : "Make admin"; };
  count();
  return h("div", { class: "block" }, h("strong", { text: "Members (" + people.length + ")" }),
    can.length ? [h("span", { class: "sub", text: "Tap one or more members to make them admins." }),
      h("div", { class: "chips", role: "group", "aria-label": "Members to make admins" }, can.map((m) => {
        const b = btn(m.name, "chip", () => { if (picked.has(m.uid)) picked.delete(m.uid); else picked.add(m.uid); b.setAttribute("aria-pressed", String(picked.has(m.uid))); count(); }, { "aria-pressed": String(picked.has(m.uid)) });
        return b;
      })), h("div", {}, make)] : null,
    h("div", { class: "rows" }, people.map((m) => {
      const key = t.id + m.id, isAdmin = !!m.uid && t.admins.includes(m.uid), mine = m.id === myMember;
      return h("div", { class: "row" }, h("div", { class: "who" }, memberName(s, m, myMember), h("small", { text: roleOf(t, m) })),
        h("div", { class: "end" },
          owner && isAdmin && !mine ? [confirmBtn("own" + key, "Make owner", "Tap again to hand over the team", () => act(() => data.setOwner(t.id, m.uid), m.name + " now owns the team."), busy),
            btn("Remove admin", "small", () => act(() => data.dropAdmin(t.id, m.uid), m.name + " is no longer an admin."), { disabled: busy })] : null,
          mine && isAdmin && !owner ? confirmBtn("step" + key, "Stop being admin", "Tap again to confirm", () => act(() => data.dropAdmin(t.id, me), "You're no longer an admin of " + t.name + "."), busy) : null,
          !mine && (owner || !isAdmin) ? confirmBtn("rm" + key, "Remove", "Tap again to remove", () => act(() => data.removePerson(t, m), m.name + " was removed from the team."), busy) : null));
    })),
    owner ? null : h("span", { class: "sub", text: "Only the team owner can remove an admin." }));
}
/* The signed-in person's own spending, worked out here from their teams' orders. It is never saved anywhere. */
const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m) => FULL_MONTHS[Number(m.slice(5)) - 1] + " " + m.slice(0, 4);
const thisMonth = () => isoDay(new Date()).slice(0, 7);
function stepMonth(m, by) { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1); return isoDay(d).slice(0, 7); }
async function loadMonth(month) {
  if (ui.busy["month" + month]) return;
  ui.busy["month" + month] = true;
  const user = state.user;
  let result;
  try {
    result = { teams: (await Promise.all(openTeams().map(async (t) => ({ name: teamLabel(t.teamId), ...spending(await data.monthOrders(t.teamId, month), t.memberId) }))))
      .filter((t) => t.orders.length).sort((a, b) => b.total - a.total) };
  } catch (e) { result = { error: explain(e) }; }
  delete ui.busy["month" + month];
  if (state.user !== user) return;
  state.monthData[month] = result;
  if (state.view === "profile") renderAccount();
}
function monthCard() {
  const month = state.month || thisMonth(), d = state.monthData[month];
  const body = h("div", { class: "body" });
  const wrap = h("details", { class: "card" }, h("summary", {}, h("h2", { text: "Monthly summary" })), body);
  wrap.open = !!ui.open.month;
  wrap.addEventListener("toggle", () => { ui.open.month = wrap.open; if (wrap.open && !d) loadMonth(month); });
  const go = (by) => { state.month = stepMonth(month, by); renderAccount(); };
  body.append(h("span", { class: "sub", text: "Only you see this summary. It shows your own cost for each item, after discounts and fees." }),
    h("div", { class: "monthnav" }, btn("‹", "small", () => go(-1), { id: "month-back", "aria-label": "Previous month" }), h("strong", { "aria-live": "polite", text: monthName(month) }),
      btn("›", "small", () => go(1), { id: "month-next", "aria-label": "Next month", disabled: month >= thisMonth() })));
  if (!d) body.append(h("p", { class: "empty", text: "Loading…" }));
  else if (d.error) body.append(h("p", { class: "empty", text: d.error }), btn("Try again", "small", () => { delete state.monthData[month]; renderAccount(); }));
  else if (!d.teams.length) body.append(h("p", { class: "empty", text: "You have no orders in " + monthName(month) + "." }));
  else {
    const line = (cls, a, b) => h("div", { class: "spend " + cls }, h("span", { text: a }), h("span", { class: "num", text: tk(b) }));
    body.append(h("div", { class: "stat", style: "flex:0 0 auto" }, h("span", { class: "sub", text: "You spent" }), h("span", { class: "total num", text: tk(d.teams.reduce((s, t) => s + t.total, 0)) })),
      h("div", { class: "scroller", tabindex: "0", role: "region", "aria-label": "Your spending in " + monthName(month) }, d.teams.map((t) => h("div", { class: "block" }, line("team", t.name, t.total),
        t.orders.map((o) => h("div", { class: "spendorder" }, line("order", niceDate(o.date) + (o.place ? " · " + o.place : ""), o.cost), o.items.map((it) => line("part", it.name, it.cost))))))),
      h("div", {}, btn("Download as text", "small", () => saveText(monthText(state.profile.nickname, monthName(month), d.teams), "denapaona-summary-" + month))));
  }
  if (state.teams.some((t) => isArchived(t.teamId))) body.append(h("span", { class: "sub", text: "Archived teams aren't included." }));
  return wrap;
}
function saveText(text, name) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })), download: name + ".txt" });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function profilePage() {
  return [backBtn(), profileCard(),
    h("div", { class: "card" }, h("h2", { text: "Teams you've joined" }), state.teams.length ? state.teams.map(joinedTeam) : h("p", { class: "empty", text: "You're not in a team yet." })),
    monthCard(),
    h("div", { class: "card" }, h("h2", { text: "Account" }), h("span", { class: "sub", style: "overflow-wrap:anywhere", text: "Signed in with Google as " + (state.user.email || state.user.displayName) + (state.isSite ? ". You're the site admin." : ".") }),
      h("div", { class: "actions" }, copyBtn("Copy user ID", state.user.uid), btn("Sign out", "small", () => run("signout", signOutUser))))];
}
function renderAccount() {
  const home = state.view === "home";
  $("cols").hidden = !home;
  document.body.classList.toggle("ready", signedIn() && !!state.team && home);
  renderBar();
  if (state.status === "loading") return draw("account");
  if (state.status === "out") return draw("account", signInCard());
  if (!state.profile) return draw("account", profileCard(), h("div", { class: "actions", style: "margin-top:12px" }, btn("Use another account", "small", () => run("signout", signOutUser))));
  const page = home ? [state.invite && inviteCard(), state.teams.length && docsReady() && !openTeams().length && h("div", { class: "card" }, h("h2", { text: state.teams.length > 1 ? "Your teams are archived" : "Your team is archived" }),
      h("p", { class: "sub", text: "Open your profile to see what you can do." }), h("div", {}, btn("Open profile", "primary", () => go("profile")))), !openTeams().length && findBox(), (!openTeams().length || state.request?.status === "pending") && requestBox(), joiningBox()]
    : state.view === "profile" ? profilePage()
    : state.view === "best" ? teamPage("Best restaurants", bestBody)
    : state.view === "food" ? teamPage("Food trends", foodBody)
    : state.view === "find" ? [backBtn(), findBox()]
    : state.view === "new" ? [backBtn(), requestBox()]
    : [backBtn(), !state.isSite && h("p", { class: "empty", text: "Only the site admin can open this page." })];
  const shown = page.filter(Boolean);
  draw("account", shown.length ? h("div", home && state.team ? { style: "display:flex;flex-direction:column;gap:12px" } : { class: "page" }, shown) : null);
}
function renderNotice() {
  draw("notice",
    state.status === "loading" && !ui.note ? h("div", { class: "notice", role: "status", text: "Loading…" }) : null,
    ui.note ? h("div", { class: "notice", role: "status", text: ui.note }) : null,
    ui.message ? h("div", { class: "notice err", role: "alert", text: ui.message }) : null);
}

/* ---------- debts ---------- */
function debtRow(o, d, inList) {
  const key = o.id + ":" + d.key, me = myId(), involved = d.from === me || d.to === me, busy = !!ui.busy[o.id];
  const end = h("div", { class: "end" }, h("span", { class: "num", text: tk(d.amount) }),
    h("span", { class: "pill " + (d.mark ? "paid" : "unpaid"), text: d.mark ? "Paid" + (d.mark.method ? " · " + d.mark.method : "") : "Unpaid" }));
  if (involved && d.mark) end.append(btn("Undo", "small", () => run(o.id, () => data.undoPaid(state.teamId, o.id, d)), { disabled: busy }));
  if (involved && !d.mark) {
    const sel = h("select", { class: "method", id: (inList ? "m-" : "h-") + key, "aria-label": "Payment method" });
    for (const m of [...METHODS, ""]) { const op = h("option", { value: m, text: m || "Not saying" }); op.selected = (ui.methods[key] ?? "bKash") === m; sel.append(op); }
    sel.addEventListener("change", () => { ui.methods[key] = sel.value; });
    end.append(sel, btn(d.from === me ? "I've paid" : "Received", "small primary", () => run(o.id, () => data.markPaid(state.teamId, o.id, d, me, sel.value)), { disabled: busy }));
  }
  const payee = state.members.find((m) => m.id === d.to), bits = [];
  if (inList) bits.push(niceDate(o.date) + (o.place ? " · " + o.place : ""));
  if (d.mark) bits.push("Marked by " + nameOf(d.mark.by) + (d.mark.at?.toDate ? " on " + niceDate(isoDay(d.mark.at.toDate())) : ""));
  return h("div", { class: "row" },
    h("div", { class: "who" },
      h("span", {}, h("strong", { text: d.from === me ? "You" : nameOf(d.from) }), h("span", { class: "arrow", text: d.from === me ? " pay " : " pays " }), h("strong", { text: d.to === me ? "you" : nameOf(d.to) })),
      bits.length ? h("small", { text: bits.join(" · ") }) : null,
      d.from === me && !d.mark && payee?.bkash ? h("small", {}, "bKash " + payee.bkash + " ", copyBtn("Copy", payee.bkash, "link")) : null),
    end);
}
function renderOpen() {
  if (!state.team || !state.orders) return draw("open");
  const me = myId(), all = state.orders.flatMap((o) => debts(o).filter((d) => !d.mark).map((d) => ({ o, d })));
  const mine = all.filter(({ d }) => d.from === me || d.to === me), others = all.filter((x) => !mine.includes(x));
  const b = balance(state.orders, me);
  const rest = others.length ? h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: "Between other people (" + others.length + ")" })),
    h("div", { class: "body" }, h("div", { class: "rows" }, others.map(({ o, d }) => debtRow(o, d, true))))) : null;
  if (rest) { rest.open = !!ui.open.others; rest.addEventListener("toggle", () => { ui.open.others = rest.open; }); }
  draw("open", h("div", { class: "card" }, h("h2", { text: "Your balance" }),
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("span", { class: "sub", text: "You owe" }), h("span", { class: "total num", text: tk(b.owe) })),
      h("div", { class: "stat" }, h("span", { class: "sub", text: "You're owed" }), h("span", { class: "total num", text: tk(b.owed) }))),
    mine.length ? h("div", { class: "rows" }, mine.map(({ o, d }) => debtRow(o, d, true))) : h("p", { class: "empty", text: "You're all settled." }), rest));
}

/* ---------- history ---------- */
const itemsOf = (o, id) => o.items.filter((it) => it.people.includes(id)).map((it) => it.name).join(", ");
function breakdown(o, r) {
  const line = (a, b) => h("div", { class: "line" }, h("span", { text: a }), h("span", { class: "num", text: b }));
  const pct = (r.final / r.itemsTotal * 100).toFixed(1) + "%";
  return h("div", { class: "body" },
    h("div", { class: "preview" }, h("strong", { text: "1. The bill" }), line("Menu prices of all items", tk(r.itemsTotal)), line("Amount paid", tk(r.paid)),
      r.refund ? line("Refund to " + nameOf(o.refundTo), "- " + tk(r.refund)) : null, line("Final bill", tk(r.final)),
      h("span", { class: "sub", text: d2(r.final) + " ÷ " + d2(r.itemsTotal) + " = " + pct + ". Everyone pays " + pct + " of the menu price of what they ordered, so discounts, fees and refunds are shared in proportion." })),
    h("div", { class: "preview" }, h("strong", { text: "2. Each person's cost" }),
      r.shares.map((s) => [h("strong", { text: nameOf(s.id) }),
        ...o.items.filter((it) => it.people.includes(s.id)).map((it) => line(it.name + (it.people.length > 1 ? " (" + d2(it.price) + " ÷ " + it.people.length + " people)" : ""), d2(it.price / it.people.length))),
        line(d2(s.menu) + " × " + pct + " = " + s.exact.toFixed(2), tk(s.cost))]).flat(),
      h("span", { class: "sub", text: "Costs are rounded to whole taka so they add up to the final bill exactly." })),
    h("div", { class: "preview" }, h("strong", { text: "3. Who owes what" }),
      r.balances.map((b) => line(nameOf(b.id) + ": cost " + tk(b.cost) + ", paid " + tk(b.paid) + (b.refund ? ", got refund " + tk(b.refund) : ""), b.bal < 0 ? "owes " + tk(-b.bal) : b.bal > 0 ? "gets back " + tk(b.bal) : "settled"))));
}
function summaryText(o, r) {
  const ds = debts(o);
  return ["DenaPaona, " + niceDate(o.date), (o.place ? o.place + " · " : "") + "Final bill " + tk(r.final), "",
    ...r.shares.map((s) => nameOf(s.id) + " - " + itemsOf(o, s.id) + " - " + tk(s.cost)),
    ...(ds.length ? ["", "Who pays whom:", ...ds.map((d) => nameOf(d.from) + " -> " + nameOf(d.to) + " " + tk(d.amount) + (d.mark ? " (paid)" : ""))] : [])].join("\n");
}
// Up and down buttons with their counts. A vote is final, so both buttons are off once I have voted.
function votes(o) {
  const c = voteCount(o), mine = o.votes?.[state.user.uid] || 0;
  const b = (value, sign, n, label) => btn(sign + " " + n, "vote", (e) => { e.preventDefault(); run("vote" + o.id, () => data.vote(state.teamId, o.id, value)); },
    { "aria-pressed": String(mine === value), "aria-label": label + ", " + n + (n === 1 ? " vote" : " votes"), title: mine ? "You've voted on this order" : label, disabled: !!mine || ui.busy["vote" + o.id] });
  return h("span", { class: "votes" }, b(1, "▲", c.up, "Order again"), b(-1, "▼", c.down, "Don't order again"));
}
function notesBox(o) {
  const me = state.user.uid, mine = o.notes?.[me]?.text || "", id = "note-" + o.id, key = "note" + o.id;
  const save = (text) => run(key, () => data.saveNote(state.teamId, o.id, text), () => { delete ui.drafts[id]; });
  const form = h("form", { class: "grid", novalidate: "" }, h("label", { for: id }, mine ? "Your note" : "Add a note", draft(id, mine, { maxlength: "200", placeholder: "Arrived late, but the kabab was great" })),
    h("button", { type: "submit", class: "small", style: "align-self:flex-end;min-height:40px", disabled: ui.busy[key], text: mine ? "Update" : "Add" }),
    mine ? btn("Delete", "small danger", () => save(""), { style: "align-self:flex-end;min-height:40px", disabled: ui.busy[key] }) : null);
  form.addEventListener("submit", (e) => { e.preventDefault(); const t = $(id).value.trim().slice(0, 200); if (t && t !== mine) save(t); });
  return h("div", { class: "block" }, h("h3", { text: "Notes" }),
    notesOf(o).map((n) => h("div", { class: "note" }, h("strong", { text: whoIn(state.members, n.uid) + (n.uid === me ? " (you)" : "") }), h("span", { text: n.text }))), form);
}
function orderCard(o) {
  const r = compute(o);
  const ds = debts(o), unpaid = ds.reduce((s, d) => s + (d.mark ? 0 : d.amount), 0);
  const wrap = h("details", { class: "card" }, h("summary", {},
    h("div", { class: "sum-main" }, h("h3", { text: niceDate(o.date) }), h("span", { class: "place" }, o.place ? h("span", { class: "sub", text: o.place }) : null, votes(o)),
      h("span", { class: "sub notecount", text: notesOf(o).length ? notesOf(o).length + (notesOf(o).length === 1 ? " note" : " notes") : "" })),
    h("div", { class: "sum-end" }, h("span", { class: "num", text: r ? tk(r.final) : "" }), h("span", { class: "pill " + (unpaid ? "unpaid" : "paid"), text: unpaid ? tk(unpaid) + " unpaid" : "Settled" }))));
  const fill = () => {
    if (wrap.children.length > 1 || !r) return;
    const bd = h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: "Breakdown" })), breakdown(o, r));
    bd.open = !!ui.open["b" + o.id];
    bd.addEventListener("toggle", () => { ui.open["b" + o.id] = bd.open; });
    const mayEdit = !state.team.archived && (amAdmin() || o.createdBy === state.user.uid);
    wrap.append(h("div", { class: "body" },
      h("div", { class: "rows" }, r.shares.map((s) => h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: nameOf(s.id) }), h("small", { text: itemsOf(o, s.id) })), h("span", { class: "num", text: tk(s.cost) })))),
      bd,
      ds.length ? h("div", { class: "block" }, h("h3", { text: "Who pays whom" }), h("div", { class: "rows" }, ds.map((d) => debtRow(o, d, false)))) : h("p", { class: "empty", text: "Nobody owes anything on this order." }),
      notesBox(o),
      h("span", { class: "sub", text: scanNote(o) || "No photo scan is recorded for this order." }),
      h("div", { class: "actions" }, copyBtn("Copy summary", () => summaryText(o, r)),
        mayEdit ? btn("Edit", "small", () => openForm(o)) : null,
        mayEdit ? confirmBtn("del" + o.id, "Delete", "Tap again to delete", () => run(o.id, () => data.deleteOrder(state.teamId, o.id)), ui.busy[o.id]) : null)));
  };
  wrap.open = !!ui.open[o.id];
  if (wrap.open) fill();
  wrap.addEventListener("toggle", () => { ui.open[o.id] = wrap.open; if (wrap.open) fill(); });
  return wrap;
}
function downloadHistory(t, members) {
  run("txt", async () => {
    const text = toText(t.name, await data.allOrders(t.id), (id) => nameIn(members, id), niceDate(isoDay(new Date())), (uid) => whoIn(members, uid));
    saveText(text, "denapaona-" + (t.name.replace(/[^\w-]+/g, "-") || "team") + "-" + isoDay(new Date()));
  });
}
/* ---------- best restaurants and food trends ---------- */
// Both pages show the chosen team, with a button for each team when there are several.
function teamPage(title, body) {
  const teams = openTeams(), ready = state.team && state.orders && !state.team.archived;
  return [backBtn(),
    teams.length > 1 && h("div", { class: "chips", role: "group", "aria-label": "Team" }, teams.map((t) => btn(teamLabel(t.teamId), "chip", () => { if (t.teamId !== state.teamId) { openTeam(t.teamId); renderAll(); } },
      { id: "team-" + t.teamId, "aria-pressed": String(t.teamId === state.teamId) }))),
    h("div", { class: "card" }, h("h2", { text: title }), ready ? body() : h("p", { class: "empty", text: teams.length ? "Loading…" : "Join a team to see this." }))];
}
const limitNote = () => (state.orders.length >= state.max ? h("span", { class: "sub", text: "Based on the latest " + state.max + " orders." }) : null);
function bestBody() {
  const list = bestPlaces(state.orders);
  return [
    list.length ? h("ol", { class: "best" }, list.map((p, i) => h("li", {}, h("span", { class: "rank num", text: String(i + 1) }),
      h("div", { class: "who" }, h("strong", { text: p.name }), h("small", { text: (p.orders === 1 ? "1 order" : p.orders + " orders") + " · about " + tk(p.each) + " each" })),
      h("span", { class: "num up", "aria-label": p.up + " up", text: "▲ " + p.up }), h("span", { class: "num down", "aria-label": p.down + " down", text: "▼ " + p.down }))))
      : h("p", { class: "empty", text: "No votes yet. Use ▲ and ▼ on the orders in the team's History, and the best places will show here." }),
    limitNote()];
}
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d); };
// Always the last 30 days against the 30 before, whatever time is picked above.
function risingBox(names) {
  const from = daysAgo(61), l = state.orders;
  // When only part of the two months is loaded, the earlier one would look too small.
  const cut = l.length >= state.max && l[l.length - 1].date > from;
  const list = cut ? null : risingFoods(l, from, daysAgo(30), names);
  return [h("h3", { text: "Rising" }),
    list?.length ? h("div", { class: "rows" }, list.map((f) => h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: f.name }),
      h("small", { text: f.now + " in the last 30 days, " + (f.before || "none") + " in the 30 before" })), h("span", { class: "rise num", "aria-label": f.now - f.before + " more", text: "↑ " + (f.now - f.before) }))))
      : h("p", { class: "empty", text: list ? "No food is clearly more popular than a month ago." : "This compares two months, so it needs orders from 31 to 61 days ago." })];
}
// Team admins say which names are the same food. Everyone's Food trends follow it.
function mergeBox(names) {
  const merged = Object.entries(names).sort((a, b) => a[1].from.localeCompare(b[1].from));
  const all = foodTrends(state.orders, "", Infinity, names).foods.sort((a, b) => a.name.localeCompare(b.name));
  const { from, into } = ui.merge, a = all.find((f) => f.key === from), b = all.find((f) => f.key === into), t = state.teamId, busy = ui.busy.food;
  const pick = (id, label, value, skip, set) => h("label", { text: label }, (() => {
    const s = h("select", { id, on: { change: () => { set(s.value); renderAccount(); } } }, h("option", { value: "", text: "Choose a food" }),
      all.filter((f) => f.key !== skip).map((f) => h("option", { value: f.key, text: f.name })));
    s.value = value || ""; return s;
  })());
  const box = h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: "Merge food names" })), h("div", { class: "body" },
    h("span", { class: "sub", text: "For one food that receipts name differently. This changes only Food trends, not your orders, and you can undo it." }),
    h("div", { class: "grid" }, pick("merge-from", "Count this", a && from, into, (v) => { ui.merge.from = v; }), pick("merge-into", "As this", b && into, from, (v) => { ui.merge.into = v; })),
    h("div", {}, btn(busy ? "Saving…" : "Merge", "small primary", () => run("food", () => data.mergeFood(t, a.key, a.name, b.name), () => { ui.merge = {}; }), { id: "merge-go", disabled: !a || !b || a === b || busy })),
    merged.length ? h("div", { class: "rows" }, merged.map(([key, m]) => h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: m.from }), h("small", { text: "counts as " + m.into })),
      btn("Undo", "small", () => run("food", () => data.splitFood(t, key)), { "aria-label": "Undo merging " + m.from, disabled: busy })))) : null));
  box.open = !!ui.open.merge;
  box.addEventListener("toggle", () => { ui.open.merge = box.open; });
  return box;
}
const RANGES = [["30 days", 30], ["3 months", 91], ["All time", 0]];
function foodBody() {
  const range = ui.foodDays ?? 30, names = state.team.foodNames || {};
  const t = foodTrends(state.orders, range ? daysAgo(range) : "", 10, names), most = t.foods[0]?.count || 1;
  const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : n + " times");
  const tile = (label, value) => h("div", { class: "stat" }, h("span", { class: "sub", text: label }), h("span", { class: "total num", text: value }));
  const food = (f, i) => {
    const who = f.people.slice(0, 3).map((p) => nameOf(p.id) + " " + p.count).join(", ") + (f.people.length > 3 ? " +" + (f.people.length - 3) + " more" : "");
    const d = h("details", { class: "food" }, h("summary", {}, h("span", { class: "rank num", text: String(i + 1) }),
      h("div", { class: "who" }, h("strong", { text: f.name }), h("span", { class: "track", "aria-hidden": "true" }, h("span", { class: "bar", style: "width:" + Math.max(3, f.count / most * 100) + "%" })), h("small", { text: who })),
      h("span", { class: "count-n num", "aria-label": f.count + (f.count === 1 ? " portion" : " portions"), text: String(f.count) })),
    h("div", { class: "fooddetail" }, f.also.length ? h("span", { class: "sub", text: "Also called " + f.also.join(", ") }) : null, h("div", { class: "spend" }, h("span", { text: "Average menu price" }), h("span", { class: "num", text: tk(f.each) })),
      h("strong", { text: "Who had it" }), f.people.map((p) => h("div", { class: "spend" }, h("span", { text: nameOf(p.id) }), h("span", { class: "num", text: times(p.count) }))),
      f.places.length ? [h("strong", { text: "Ordered from" }), ...f.places.map((p) => h("div", { class: "spend" }, h("span", { text: p.name }), h("span", { class: "num", text: times(p.count) })))] : null));
    d.open = ui.open.foodKey === f.key;
    d.addEventListener("toggle", () => { if (d.open) ui.open.foodKey = f.key; else if (ui.open.foodKey === f.key) ui.open.foodKey = ""; });
    return d;
  };
  const favourites = t.favourites.filter((f) => state.members.some((m) => m.id === f.id && m.active));
  return [
    h("div", { class: "chips", role: "group", "aria-label": "Time" }, RANGES.map(([label, days]) => btn(label, "chip", () => { ui.foodDays = days; renderAccount(); }, { id: "food-" + days, "aria-pressed": String(days === range) }))),
    ...(t.portions ? [h("div", { class: "stats three" }, tile("Portions", String(t.portions)), tile("Foods", String(t.kinds)), tile("Average", tk(t.each))),
      h("h3", { text: "Most ordered" }), h("div", {}, t.foods.map(food)),
      h("h3", { text: "Everyone's favourite" }),
      favourites.length ? h("div", { class: "rows" }, favourites.map((f) => h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: nameOf(f.id) }), h("small", { text: f.name })), h("span", { class: "num sub", text: times(f.count) }))))
        : h("p", { class: "empty", text: "Nobody has had the same food twice in this time." }),
      h("span", { class: "sub", text: "Tap a food for details. Prices are menu prices. A shared portion counts once for each person who had it." })]
      : [h("p", { class: "empty", text: state.orders.length ? "No food was ordered in this time. Choose a longer one." : "No orders yet. The foods your team orders most will show here." })]),
    ...(state.orders.length ? risingBox(names) : []),
    amAdmin() && state.orders.length ? mergeBox(names) : null,
    limitNote()];
}
function renderHistory() {
  if (!state.team || !state.orders) return draw("history");
  draw("history", h("h2", { text: "History" }),
    state.orders.length ? state.orders.map(orderCard) : h("p", { class: "empty", text: "No orders saved yet." }),
    state.orders.length >= state.max ? [h("p", { class: "sub", text: "Showing the latest " + state.max + " orders. Balances above cover only these." }),
      btn("Show older orders", "", () => { state.max += PAGE; watchOrders(state.teamId, failed); })] : null);
}

/* ---------- order form ---------- */
function openForm(o) {
  ui.message = ""; ui.note = ""; state.scan = { busy: false, msg: "" };
  state.form = o
    ? { id: o.id, date: o.date, place: o.place, items: clone(o.items).map((it) => ({ ...it, price: String(it.price) })), payments: o.payments.map((p) => ({ member: p.member, amount: String(p.amount) })),
      refundAmount: o.refundAmount ? String(o.refundAmount) : "", refundTo: o.refundTo, photos: [], error: "" }
    : { id: "", date: isoDay(new Date()), place: "", items: [{ name: "", price: "", people: [] }], payments: [{ member: "", amount: "" }], refundAmount: "", refundTo: "", photos: [], error: "" };
  renderForm(); renderNotice();
  $("form").scrollIntoView({ block: "start" });
}
function personSelect(id, value, set, emptyLabel) {
  const ids = active().map((m) => m.id);
  if (value && !ids.includes(value)) ids.push(value);
  const sel = h("select", { id }, h("option", { value: "", text: emptyLabel }), ids.map((i) => { const o = h("option", { value: i, text: nameOf(i) }); o.selected = i === value; return o; }));
  sel.addEventListener("change", () => { set(sel.value); renderPreview(); });
  return sel;
}
function renderPreview() {
  const box = $("preview"), r = compute(state.form);
  if (!box) return;
  const line = (a, b, cls = "") => h("div", { class: "line " + cls }, h("span", { text: a }), h("span", { class: "num", text: b }));
  box.replaceChildren(...(r ? [line("Final bill", tk(r.final)), ...r.shares.map((s) => line(nameOf(s.id), tk(s.cost))), ...Object.values(r.transfers).map((t) => line(nameOf(t.from) + " pays " + nameOf(t.to), tk(t.amount), "sub"))]
    : [h("span", { class: "empty", text: "Add item prices, who ordered, and who paid to see the split." })]));
}
function photoBox(f) {
  if (!photosReady) return h("p", { class: "sub", text: "Photo reading isn't switched on yet. Type the items in." });
  const busy = state.scan.busy, n = f.photos.length;
  const pick = h("input", { id: "photos", type: "file", accept: "image/*", multiple: "", disabled: busy || n >= MAX_PHOTOS });
  pick.addEventListener("change", () => addPhotos([...pick.files]));
  return h("div", { class: "scan" }, h("strong", { text: "Fill in from photos" }),
    n ? h("div", { class: "photos" }, f.photos.map((p, i) => h("div", { class: "photo" }, h("img", { src: "data:" + p.mime + ";base64," + p.data, alt: "Photo " + (i + 1) }), n > 1 ? h("span", { class: "nth", text: String(i + 1) }) : null,
      busy ? null : btn("×", "", () => { f.photos.splice(i, 1); renderForm(); }, { "aria-label": "Remove photo " + (i + 1) })))) : null,
    h("div", { class: "actions" },
      n < MAX_PHOTOS && !busy ? h("label", { class: "filepick", for: "photos" }, n ? "Add more photos" : "Choose photos", pick) : null,
      n ? btn(busy ? "Reading…" : "Read " + n + (n > 1 ? " photos" : " photo"), "primary", scan, { disabled: busy }) : null),
    state.scan.warn ? h("div", { class: "notice err", role: "alert", text: state.scan.warn }) : null,
    h("span", { class: "sub", role: "status", text: state.scan.msg || "Up to " + MAX_PHOTOS + " photos or screenshots of the same order. Google's Gemini reads them, so leave out anything private." }));
}
function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      // Long screenshots keep enough width for the text to stay readable.
      const s = Math.min(1, 1600 / Math.min(img.width, img.height), 4000 / Math.max(img.width, img.height));
      const c = h("canvas"); c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ mime: "image/jpeg", data: c.toDataURL("image/jpeg", 0.82).split(",")[1] });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("\"" + file.name + "\" couldn't be opened as an image. Try a JPEG or PNG.")); };
    img.src = url;
  });
}
async function addPhotos(files) {
  const f = state.form, room = MAX_PHOTOS - f.photos.length;
  state.scan.msg = files.length > room ? "Only the first " + room + " were added. An order can have " + MAX_PHOTOS + " photos." : "";
  for (const file of files.slice(0, room)) { try { f.photos.push(await shrink(file)); } catch (e) { state.scan.msg = e.message; } }
  if (state.form === f) renderForm();
}
const photoList = (l) => (l.length > 1 ? "photos " + l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : "photo " + l[0]);
async function scan() {
  const f = state.form, day = isoDay(new Date()), used = state.profile.scanDay === day ? state.profile.scanCount || 0 : 0;
  if (state.scan.busy || !f.photos.length) return;
  if (used >= READS_PER_DAY) { state.scan.msg = "You've read " + READS_PER_DAY + " orders today, which is the limit. Type the items in."; renderForm(); return; }
  state.scan = { busy: true, msg: "Reading. This usually takes under a minute." }; renderForm();
  data.saveScanCount(day, used + 1).catch(console.error);
  let msg, warn = "";
  try {
    const d = await readPhotos(f.photos, askGemini, (was, next, why) => { if (state.form === f) { state.scan.msg = {
      photos: () => modelName(was) + " couldn't read " + photoList(why.missed) + ". Trying ",
      slow: () => modelName(was) + " is taking a while, so this is also asking ",
      off: () => "The prices " + modelName(was) + " read don't add up to the total. Checking with ",
      none: () => "The photos show no total to check against. Checking with ",
    }[why.kind]?.() ?? modelName(was) + " couldn't read the photos. Trying "; state.scan.msg += modelName(next) + "."; renderForm(); } });
    f.scan = d.scan;
    f.items = d.items.map((it) => ({ name: it.name, price: String(it.price), people: [], doubt: d.doubts.includes(it) }));
    if (d.place && !f.place) f.place = d.place;
    if (d.date) f.date = d.date;
    if (d.paid && !num(f.payments[0].amount)) f.payments[0].amount = String(d.paid);
    if (d.refund) f.refundAmount = String(d.refund);
    msg = scanNote(f) + ". Found " + d.items.length + (d.items.length > 1 ? " portions" : " portion") + ". Check the prices and date, tap who ordered each, and choose who paid."
      + (d.refund ? " More was paid than the total, so " + tk(d.refund) + " is entered as a refund." : "");
    if (d.missed.length) warn = "We couldn't read " + photoList(d.missed) + ", so items may be missing. Swap in a clearer photo and read again, or type those items in.";
    else if (d.scan.check === "differs") warn = [modelName(d.scan.by) + " checked this and read some numbers differently. Compare them with your receipt.",
      d.doubts.length ? "The prices to check are marked below." : "",
      d.extra.length ? "It also read: " + d.extra.slice(0, 6).map((it) => it.name + " " + tk(it.price)).join(", ") + (d.extra.length > 6 ? " and " + (d.extra.length - 6) + " more" : "") + "." : "",
      d.otherTotal !== d.total ? "The totals it and " + modelName(d.scan.model) + " read are " + tk(d.otherTotal) + " and " + tk(d.total) + "." : ""].filter(Boolean).join(" ");
    else if (d.sum === "off") warn = (d.scan.check === "model" ? "Two models read the same prices, but they" : "The prices") + " don't add up to the receipt's total of " + tk(d.total) + ". An item, a fee or a discount may be missing, so check them.";
    else if (d.scan.check === "none") warn = "The photos show no total, and a second model couldn't check the prices. Please compare them all with your receipt.";
  } catch (e) { msg = e.message; }
  // Finished while another team was open: the order is waiting in ui.forms with its items filled in.
  if (state.form !== f && (state.form || !Object.values(ui.forms).includes(f))) return;
  state.scan = { busy: false, msg, warn }; renderForm();
}
function renderForm(force = true) {
  if (!state.team || !state.orders || state.team.archived) return draw("form");
  const f = state.form;
  if (!f) return draw("form", btn("Add an order", "primary", () => openForm(null), { style: "width:100%" }));
  if (!force && $("order-form")) return; // live order updates never disturb an open form
  const bind = (id, obj, key, attrs) => { const el = h("input", { id, value: obj[key], ...attrs }); el.addEventListener("input", () => { obj[key] = el.value; if (key === "price" && obj.doubt) { obj.doubt = false; const b = el.closest(".doubt"); b.classList.remove("doubt"); b.querySelector(".check").remove(); } renderPreview(); }); return el; };
  const money = { type: "number", inputmode: "numeric", min: "0", step: "1" };
  const col = (...c) => h("div", { style: "display:flex;flex-direction:column;gap:8px" }, ...c);
  const items = f.items.map((it, i) => {
    const ids = [...active().map((m) => m.id), ...it.people].filter((x, n, l) => l.indexOf(x) === n);
    const chips = ids.map((id) => {
      const b = btn(nameOf(id), "chip", () => { const at = it.people.indexOf(id); if (at >= 0) it.people.splice(at, 1); else it.people.push(id); b.setAttribute("aria-pressed", String(at < 0)); renderPreview(); }, { "aria-pressed": String(it.people.includes(id)) });
      return b;
    });
    return h("div", { class: "block" + (it.doubt ? " doubt" : "") }, it.doubt ? h("strong", { class: "check", text: "Check this price" }) : null,
      h("div", { class: "grid" }, h("label", { for: "in" + i }, "Item", bind("in" + i, it, "name", { type: "text", maxlength: "60", placeholder: "Jhura Tandoori" })),
        h("label", { class: "price", for: "ip" + i }, "Line price (Tk)", bind("ip" + i, it, "price", { ...money, placeholder: "800" }))),
      h("div", { class: "chips", role: "group", "aria-label": "Who ordered item " + (i + 1) }, chips),
      f.items.length > 1 ? btn("Remove item", "link", () => { f.items.splice(i, 1); renderForm(); }, { style: "align-self:flex-start" }) : null);
  });
  const pays = f.payments.map((p, i) => h("div", { class: "grid" },
    h("label", { for: "pn" + i }, "Paid by", personSelect("pn" + i, p.member, (v) => { p.member = v; }, "Choose")),
    h("label", { class: "price", for: "pa" + i }, "Amount (Tk)", bind("pa" + i, p, "amount", { ...money, placeholder: "1000" })),
    f.payments.length > 1 ? btn("Remove", "link", () => { f.payments.splice(i, 1); renderForm(); }, { style: "align-self:flex-end", "aria-label": "Remove payer " + (i + 1) }) : null));
  const form = h("form", { class: "card", id: "order-form", novalidate: "" }, h("h2", { text: f.id ? "Edit order" : "New order" }),
    f.id ? null : photoBox(f),
    h("div", { class: "grid" }, h("label", { for: "od" }, "Date", bind("od", f, "date", { type: "date" })), h("label", { for: "op" }, "Restaurant", bind("op", f, "place", { type: "text", maxlength: "60", placeholder: "Jhal Khelei Laal" }))),
    h("h3", { text: "Items" }), h("p", { class: "sub", text: "Add one row per portion. Tap several names on a row to share it." }),
    col(items), btn("Add item", "", () => { f.items.push({ name: "", price: "", people: [] }); renderForm(); $("in" + (f.items.length - 1)).focus(); }, { style: "align-self:flex-start" }),
    h("h3", { text: "Payment" }), col(pays), btn("Add another payer", "", () => { f.payments.push({ member: "", amount: "" }); renderForm(); }, { style: "align-self:flex-start" }),
    h("div", { class: "grid" }, h("label", { class: "price", for: "ra" }, "Refund (Tk)", bind("ra", f, "refundAmount", { ...money, placeholder: "0" })),
      h("label", { for: "rt" }, "Refund received by", personSelect("rt", f.refundTo, (v) => { f.refundTo = v; }, "No refund"))),
    h("div", { class: "preview", id: "preview", "aria-live": "polite" }),
    f.error ? h("div", { class: "notice err", role: "alert", text: f.error }) : null,
    h("div", { class: "actions" }, h("button", { class: "primary", type: "submit", disabled: ui.busy.form, text: ui.busy.form ? "Saving…" : "Save order" }), btn("Cancel", "", () => { state.form = null; renderForm(); })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const { error, order } = cleanOrder(f);
    f.error = error || "";
    if (error) return renderForm();
    run("form", () => (f.id ? data.editOrder(state.teamId, f.id, order) : data.addOrder(state.teamId, order)), () => { if (state.form === f) state.form = null; ui.note = "Order saved."; });
  });
  draw("form", form);
  renderPreview();
}

/* ---------- team ---------- */
function renderPeople() {
  const t = state.team, me = myId();
  if (!t || !state.members.length) return draw("people");
  const admin = amAdmin(), busy = !!ui.busy.people, url = location.origin + "/#join=" + t.invite;
  const act = (work, done) => run("people", work, done);
  const iAmNew = state.orders && !state.orders.some((o) => usesMember(o, me));
  const link = h("input", { id: "invite-link", type: "text", readonly: "", value: url });
  const card = h("div", { class: "card" }, h("h2", { text: "Team: " + t.name }));
  if (!t.archived) card.append(h("div", { class: "block" }, h("div", { class: "grid" }, h("label", { for: "invite-link" }, "Invite link", link), h("div", { style: "align-self:flex-end" }, copyBtn("Copy", url))),
    h("span", { class: "sub", text: "Anyone in the team can share this. Whoever opens it joins right away with their own Google account, so send it only to people you want in the team." }),
    admin ? confirmBtn("invite", "Make a new link", "Tap again to turn the old link off", () => act(() => data.newInvite(t)), busy) : null));
  for (const c of state.claims) {
    const used = (state.orders || []).some((o) => usesMember(o, c.id));
    card.append(h("div", { class: "block" }, h("strong", { text: nameOf(c.id) + " says they are " + nameOf(c.memberId) }),
      h("span", { class: "sub", text: used ? nameOf(c.id) + " is already in orders under their new entry, so the two can't be joined. Edit those orders first." : "Approve only if you know it's true. They take over that name's orders and debts." }),
      h("div", { class: "actions" }, used ? null : btn("Approve", "small primary", () => act(() => data.approveClaim(t.id, c)), { disabled: busy }), btn("Reject", "small", () => act(() => data.dropClaim(t.id, c.id)), { disabled: busy }))));
  }
  card.append(h("div", { class: "rows" }, active().map((m) => {
    const end = h("div", { class: "end" });
    if (!m.uid && iAmNew && !state.myClaim) end.append(btn("This is me", "small", () => act(() => data.claimName(t.id, m.id)), { disabled: busy }));
    if (state.myClaim?.memberId === m.id) end.append(h("span", { class: "pill unpaid", text: "Waiting for admin" }), btn("Cancel", "small", () => act(() => data.dropClaim(t.id, state.user.uid)), { disabled: busy }));
    return h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: nameOf(m.id) + (m.id === me ? " (you)" : "") }),
      h("small", { text: [roleOf(t, m), m.bkash ? "bKash " + m.bkash : ""].filter(Boolean).join(" · ") })), end);
  })));
  if (admin && !t.archived) {
    card.append(h("div", {}, btn("Manage people", "small", () => { ui.open["p" + t.id] = true; go("profile"); })));
    const form = h("form", { class: "grid", novalidate: "" }, h("label", { for: "person-new" }, "Name", draft("person-new", "", { placeholder: "Name" })), h("button", { type: "submit", style: "align-self:flex-end", disabled: busy, text: "Add" }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const n = name30($("person-new").value);
      if (!n || active().some((m) => m.name.toLowerCase() === n.toLowerCase())) { ui.message = n ? "That name is already in the team." : "Enter a name."; renderNotice(); return; }
      act(() => data.addPerson(t.id, n), () => { delete ui.drafts["person-new"]; });
    });
    const more = h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: "Add someone without an account" })),
      h("div", { class: "body" }, h("span", { class: "sub", text: "For a colleague who eats with you but hasn't signed in. You can put them on orders now. When they join, they tap \"This is me\" next to their name to take over their orders." }), form));
    more.open = !!ui.open.addPerson;
    more.addEventListener("toggle", () => { ui.open.addPerson = more.open; });
    card.append(more);
  }
  draw("people", card);
}

/* ---------- site admin ---------- */
function fold(key, title, ...children) {
  const d = h("details", { class: "card inner" }, h("summary", {}, h("h3", { text: title })), h("div", { class: "body" }, children));
  d.open = !!ui.open[key];
  d.addEventListener("toggle", () => { ui.open[key] = d.open; });
  return d;
}
function renderSite() {
  if (!state.isSite || state.view !== "site" || state.status !== "ready" || !state.profile) return draw("site");
  const busy = !!ui.busy.site, act = (work, note) => run("site", work, () => { ui.note = note || ""; });
  const { requests, teams, deleted } = state.site, back = backAsks();
  const live = teams.filter((t) => !t.archived), kept = teams.filter((t) => t.archived && !t.deleting), half = teams.filter((t) => t.deleting);
  const none = (text) => h("p", { class: "empty", text });
  const archive = (t, on) => act(() => data.setArchived(t, on), t.name + (on ? " is archived. Its members can't open it now." : " is active again."));
  // Deleting can't be undone, so it asks for the team's name.
  const askDelete = (t) => {
    const go = btn("Delete forever", "small danger", () => act(() => data.deleteTeam(t), t.name + " and its history were deleted."), { disabled: true });
    const box = draft("del-" + t.id, "", { placeholder: t.name });
    const check = () => { go.disabled = busy || box.value.trim() !== t.name; };
    box.addEventListener("input", check); check();
    return h("div", { class: "block" }, h("strong", { text: "Delete " + t.name + " forever?" }),
      h("span", { class: "sub", text: "Every order, payment and member of this team will be erased. Nobody can bring it back. To keep a copy, someone in the team must first use Download as text in their profile." }),
      h("label", { for: "del-" + t.id }, "Type the team's name to confirm", box),
      h("div", { class: "actions" }, go, btn("Cancel", "small", () => { ui.open.del = ""; delete ui.drafts["del-" + t.id]; renderSite(); })));
  };
  const row = (t, sub, ...buttons) => [h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: t.name }), h("small", { text: sub })), h("div", { class: "end" }, buttons)), ui.open.del === t.id ? askDelete(t) : null];
  const del = (t) => btn("Delete", "small danger", () => { ui.open.del = t.id; renderSite(); $("del-" + t.id)?.focus(); }, { disabled: busy });
  draw("site", h("div", { class: "page" }, h("div", { class: "card" }, h("h2", { text: "Site admin" }),
    h("p", { class: "sub", text: "Only you see this. You can see every team's name, but not its orders unless you're in it." }),
    h("h3", { text: "Requests (" + (requests.length + back.length) + ")" }),
    requests.map((r) => h("div", { class: "block" }, h("strong", { text: "New team: " + r.teamName }), h("span", { class: "sub", text: "Asked by " + r.name }),
      h("div", { class: "actions" }, btn("Approve", "small primary", () => act(() => data.createTeam(r.teamName, r.id, r.name, true)), { disabled: busy }), btn("Reject", "small", () => act(() => data.rejectRequest(r.id)), { disabled: busy })))),
    back.map((t) => h("div", { class: "block" }, h("strong", { text: "Unarchive: " + t.name }), h("span", { class: "sub", text: "Asked by " + t.askBack.name }),
      h("div", { class: "actions" }, btn("Unarchive", "small primary", () => archive(t, false), { disabled: busy }), btn("Keep archived", "small", () => act(() => data.declineBack(t.id)), { disabled: busy })))),
    requests.length + back.length ? null : none("No requests waiting."),
    fold("siteLive", "Active teams (" + live.length + ")", live.length ? h("div", { class: "rows" }, live.flatMap((t) => row(t, "Active", confirmBtn("arch" + t.id, "Archive", "Tap again to archive", () => archive(t, true), busy), del(t)))) : none("No active teams.")),
    fold("siteKept", "Archived teams (" + kept.length + ")", kept.length ? h("div", { class: "rows" }, kept.flatMap((t) => row(t, "Archived, history kept", btn("Unarchive", "small", () => archive(t, false), { disabled: busy }), del(t)))) : none("No archived teams.")),
    fold("siteGone", "Deleted teams (" + deleted.length + ")", deleted.length ? h("div", { class: "rows" }, deleted.map((t) => {
      const left = half.find((x) => x.id === t.id);
      return h("div", { class: "row" }, h("div", { class: "who" }, h("strong", { text: t.name }), h("small", { text: left ? "Not finished: some of its data is still there" : "Deleted " + niceDate(isoDay(t.deletedAt.toDate())) })),
        left ? btn(busy ? "Deleting…" : "Finish deleting", "small danger", () => act(() => data.deleteTeam(left), t.name + " and its history were deleted."), { disabled: busy }) : null);
    })) : none("No deleted teams.")))));
}

function renderAll() { renderAccount(); renderNotice(); renderOpen(); renderForm(); renderHistory(); renderPeople(); renderSite(); }

/* ---------- start ---------- */
function readHash() {
  const m = /^#join=([a-z0-9]{20,80})$/.exec(location.hash);
  if (!m) return;
  store("tab", INVITE_KEY, m[1]);
  history.replaceState(null, "", location.pathname);
  if (state.status === "ready" && state.profile) checkInvite(); else renderAll();
}
window.addEventListener("hashchange", readHash);
window.addEventListener("popstate", () => setView(viewFromHash()));
$("menu").addEventListener("click", (e) => { if (e.target === $("menu")) $("menu").close(); });
readHash();
renderAll();
onUser(start);
