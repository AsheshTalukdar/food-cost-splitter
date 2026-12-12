// The page script (public/app.js) running against the real server in a small simulated browser.
// Catches runtime errors and checks the main flows end to end.
import crypto from "node:crypto";
import { freshServer, memory, appSource, check, failed } from "./harness.mjs";

process.env.SESSION_SECRET = "0123456789abcdef0123";
process.env.ADMIN_PIN = "setup-1";
const mem = memory();
for (const k of Object.keys(mem)) delete mem[k];

// Start from the old single-team layout, as a live site updated from that version would.
const hm = (t) => crypto.createHmac("sha256", process.env.SESSION_SECRET).update(t).digest("hex");
const tok = (id, ver) => { const p = Buffer.from(JSON.stringify({ id, v: ver, exp: Date.now() + 1e9 })).toString("base64url"); return p + "." + hm("session:" + p); };
mem.team = JSON.stringify({ name: "Office lunch", invite: "OLDINVITECODE1234" });
mem.people = JSON.stringify([{ id: "u-ash", name: "Ashesh", admin: true, ver: "v1", keyHash: "" }, { id: "u-sha", name: "Shamms", admin: false, ver: "v2", keyHash: "" }]);
mem.orders = JSON.stringify([{ id: "o1", createdBy: "u-sha", createdAt: 1, date: "2026-11-16", place: "X", items: [{ name: "A", price: 400, people: ["Ashesh"] }], payments: [{ name: "Shamms", amount: 400 }], refundAmount: 0, refundTo: "", final: 400, transfers: [{ from: "Ashesh", to: "Shamms", amount: 400, paid: false, paidAt: 0 }] }]);

const api = (await import(freshServer("ui"))).default;
const src = appSource();

// A minimal DOM: enough of document, location, history, localStorage and fetch for app.js.
function page(hash, token) {
  const ids = {}, roots = {}, ls = {};
  if (token) ls["food-split-token"] = token;
  const mk = (tag) => ({
    tag, children: [], attrs: {}, listeners: {}, style: {}, _t: "", value: "", files: null,
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { this.children.splice(this.children.indexOf(c), 1); },
    get firstChild() { return this.children[0] || null; },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "value") this.value = String(v); if (k === "id") ids[v] = this; },
    addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    select() {}, scrollIntoView() {},
    set textContent(v) { this._t = String(v); this.children = []; },
    get textContent() { return this._t + this.children.map((c) => c.textContent).join(" "); },
  });
  const env = {
    document: { createElement: mk, createTextNode: (t) => ({ tag: "#text", children: [], textContent: t }), getElementById: (id) => roots[id] || (roots[id] = mk("section")), hidden: false, addEventListener() {} },
    location: { hash, origin: "https://site.test", pathname: "/" },
    history: { replaceState() { env.location.hash = ""; } },
    localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } },
    navigator: { clipboard: { writeText: async () => {} } },
    setInterval() {}, URL: { createObjectURL() {}, revokeObjectURL() {} },
    fetch: (u, o) => api(new Request("https://site.test" + u, o)),
  };
  new Function(...Object.keys(env), src)(...Object.values(env));
  const all = (e, out = []) => { out.push(e); (e.children || []).forEach((c) => all(c, out)); return out; };
  const nodes = () => Object.values(roots).flatMap((r) => all(r));
  return {
    ls,
    text: () => Object.values(roots).map((r) => r.textContent).join(" | "),
    click(label) {
      const b = nodes().find((n) => n.tag === "button" && n.textContent.trim() === label);
      if (!b) throw new Error("No button labelled " + label);
      (b.listeners.click || []).forEach((f) => f({ preventDefault() {} }));
      if (b.attrs.type === "submit") {
        const f = nodes().find((n) => n.tag === "form" && all(n).includes(b));
        (f.listeners.submit || []).forEach((x) => x({ preventDefault() {} }));
      }
    },
    set(id, v) {
      const n = nodes().find((x) => x.attrs && x.attrs.id === id);
      if (!n) throw new Error("No input with id " + id);
      n.value = v;
      (n.listeners.input || []).forEach((f) => f({}));
      (n.listeners.change || []).forEach((f) => f({}));
    },
    find(re) { const m = re.exec(nodes().filter((n) => n.tag === "input").map((n) => n.value).join("\n")); return m && m[0]; },
  };
}
const wait = () => new Promise((r) => setTimeout(r, 60));
const shows = (p, label, ...words) => check(label, words.every((w) => p.text().includes(w)), words.filter((w) => !p.text().includes(w)));

console.log("Page");
let p = page("", null); await wait();
shows(p, "signed-out screen", "You're not signed in", "Site admin sign in");

p = page("", tok("u-ash", "v1")); await wait();
shows(p, "existing admin sees the carried-over team", "Still to pay", "Tk 400", "Team: Office lunch", "Invite link for this team", "Ashesh (team admin)", "Add today's order");
p.click("Add today's order");
shows(p, "order form opens", "New order", "Save order");
p.click("Cancel");

p.set("site-code-in", "setup-1"); p.click("Sign in as site admin"); await wait();
shows(p, "site admin section appears", "Site admin", "Create-team links", "Teams (1)");
p.click("New create-team link"); await wait();
const create = p.find(/#create=[\w-]+/);
check("create-team link is shown", !!create);

let q = page(create, null); await wait();
shows(q, "create-team screen", "Create a team");
q.set("create-team", "Friday dinner"); q.set("create-name", "Rafi"); q.click("Create team"); await wait(); await wait();
shows(q, "new team admin lands in the new team", "Team: Friday dinner", "Rafi (team admin)", "Everything is settled.", "Invite link for this team");
const invite = q.find(/#join=[\w-]+/);

let s = page(invite, tok("u-sha", "v2")); await wait();
shows(s, "member of another team sees the join screen", "Join Friday dinner");
s.click("Join"); await wait(); await wait();
shows(s, "joined the second team", "Team: Friday dinner", "Invite link for this team");
s.set("team-pick", JSON.parse(mem.teams)[0].id); await wait();
shows(s, "team switcher returns to the first team", "Team: Office lunch", "Mark paid");
s.click("Mark paid"); await wait();
shows(s, "payee marks the debt paid", "Everything is settled.", "Undo");

let n = page(invite, null); await wait();
shows(n, "new person sees existing names to tap", "Already in the team? Tap your name", "Shamms");
n.set("join-name", "Nawaz"); n.click("Join"); await wait(); await wait();
shows(n, "new person joins", "Team: Friday dinner");
let n2 = page(invite, null); await wait();
n2.click("Nawaz"); await wait(); await wait();
shows(n2, "signing back in by tapping a name", "Team: Friday dinner", "Nawaz");

p = page("", tok("u-ash", "v1")); await wait(); await wait();
shows(p, "site admin sees both teams' members", "Teams (2)", "Friday dinner", "Rafi", "This is me", "Delete team");

process.exitCode = failed() ? 1 : 0;
