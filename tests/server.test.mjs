// Server rules: carrying the old single-team data over, roles, teams, invites, Mark paid, leaving.
import crypto from "node:crypto";
import { freshServer, memory, caller, check, failed } from "./harness.mjs";

process.env.SESSION_SECRET = "0123456789abcdef0123";
process.env.ADMIN_PIN = "setup-1";
const mem = memory();
for (const k of Object.keys(mem)) delete mem[k];

// Seed the old single-team layout, with valid old-style tokens.
const hm = (t) => crypto.createHmac("sha256", process.env.SESSION_SECRET).update(t).digest("hex");
const tok = (id, ver) => { const p = Buffer.from(JSON.stringify({ id, v: ver, exp: Date.now() + 1e9 })).toString("base64url"); return p + "." + hm("session:" + p); };
mem.team = JSON.stringify({ name: "Office lunch", invite: "OLDINVITECODE1234" });
mem.people = JSON.stringify([{ id: "u-ash", name: "Ashesh", admin: true, ver: "v1", keyHash: "" }, { id: "u-sha", name: "Shamms", admin: false, ver: "v2", keyHash: "" }]);
mem.orders = JSON.stringify([{ id: "o1", createdBy: "u-sha", createdAt: 1, date: "2026-11-16", place: "X", items: [{ name: "A", price: 400, people: ["Ashesh"] }], payments: [{ name: "Shamms", amount: 400 }], refundAmount: 0, refundTo: "", final: 400, transfers: [{ from: "Ashesh", to: "Shamms", amount: 400, paid: false, paidAt: 0 }] }]);

const api = (await import(freshServer("server"))).default;
const call = caller(api);
const A = tok("u-ash", "v1"), S = tok("u-sha", "v2");

console.log("Server");
const me = await call("GET", "me", null, A);
check("old team is carried over as the first team", me.s === 200 && me.d.teams.length === 1 && me.d.teams[0].name === "Office lunch", me.d);
const tid = me.d.teams[0].id;
const td = await call("GET", "t/" + tid, null, A);
check("invite link, orders and admin role are kept", td.d.team.invite === "OLDINVITECODE1234" && td.d.orders.length === 1 && td.d.me.admin === true);

check("payee can mark paid", (await call("POST", "t/" + tid + "/orders/o1/paid", { index: 0, paid: true }, S)).s === 200);
check("non-payee cannot mark paid", (await call("POST", "t/" + tid + "/orders/o1/paid", { index: 0, paid: false }, A)).s === 403);

check("site section is closed before the setup code", (await call("GET", "site", null, A)).s === 403);
check("wrong setup code is refused", (await call("POST", "site/signin", { adminPin: "x" }, A)).s === 403);
const sa = await call("POST", "site/signin", { adminPin: "setup-1" }, A);
check("setup code keeps the signed-in account and makes it site admin", sa.s === 200 && (await call("GET", "me", null, sa.d.token)).d.me.site === true);

const cl = await call("POST", "site/create-link", null, A);
const code = cl.d.links[0];
check("site admin makes a create-team link", cl.s === 200 && !!code);
check("member cannot make create-team links", (await call("POST", "site/create-link", null, S)).s === 403);

const nt = await call("POST", "teams", { code, team: "Friday dinner", name: "Rafi" });
check("create-team link makes a team and its admin", nt.s === 200 && !!nt.d.teamId);
check("create-team link works once", (await call("POST", "teams", { code, team: "Again", name: "Z" })).s === 403);
const R = nt.d.token, t2 = nt.d.teamId;
const rd = await call("GET", "t/" + t2, null, R);
check("new team admin sees the invite link", rd.d.me.admin === true && !!rd.d.team.invite);
check("teams are private from each other", (await call("GET", "t/" + tid, null, R)).s === 403);

const js = await call("POST", "join", { code: rd.d.team.invite, name: "Shamms" }, S);
const shTeams = (await call("GET", "me", null, js.d.token)).d.teams.map((t) => t.name);
check("existing user joins a second team on the same account", shTeams.includes("Office lunch") && shTeams.includes("Friday dinner"), shTeams);
check("members see the team invite link too", !!(await call("GET", "t/" + t2, null, js.d.token)).d.team.invite);

const jn = await call("POST", "join", { code: rd.d.team.invite, name: "Nawaz" });
const nz = (await call("GET", "t/" + t2, null, jn.d.token)).d.me;
const back = await call("POST", "join", { code: rd.d.team.invite, memberId: nz.id });
check("member signs back in by tapping their name", (await call("GET", "t/" + t2, null, back.d.token)).d.me.name === "Nawaz");
const rafi = (await call("GET", "t/" + t2, null, R)).d.people.find((p) => p.name === "Rafi");
check("team admins cannot be picked from the invite link", (await call("POST", "join", { code: rd.d.team.invite, memberId: rafi.id })).s === 403);

check("member cannot remove people", (await call("DELETE", "t/" + t2 + "/people/" + nz.id, null, js.d.token)).s === 403);
check("team admin removes a member", (await call("DELETE", "t/" + t2 + "/people/" + nz.id, null, R)).s === 200);
check("removed member loses access", (await call("GET", "t/" + t2, null, jn.d.token)).s === 403);
check("only team admin cannot leave", (await call("POST", "t/" + t2 + "/leave", null, R)).s === 400);
check("member can leave", (await call("POST", "t/" + t2 + "/leave", null, js.d.token)).s === 200);

const sh = td.d.people.find((p) => p.name === "Shamms");
await call("PUT", "t/" + tid + "/people/" + sh.id, { admin: true }, A);
check("site admin can leave every team", (await call("POST", "t/" + tid + "/leave", null, A)).s === 200 && (await call("GET", "me", null, A)).d.teams.length === 0);
const lk = await call("POST", "site/teams/" + t2 + "/members/" + rafi.id + "/link", null, A);
check("site admin makes a working sign-in link for anyone", (await call("POST", "signin", { key: lk.d.key })).s === 200);
check("site admin deletes a team", (await call("DELETE", "site/teams/" + t2, null, A)).s === 200);
check("setup code signs the site admin back in with no token", (await call("POST", "site/signin", { adminPin: "setup-1" })).s === 200);
check("photo reading needs a team", (await call("POST", "scan", { mime: "image/jpeg", data: "aGVsbG8=" }, A)).s === 403);

const order = { date: "2026-11-16", items: [{ name: "Jhura Tandoori", price: 800, people: ["Shamms", "X"] }], payments: [{ name: "Shamms", amount: 1000 }] };
check("orders may only name team members", (await call("POST", "t/" + tid + "/orders", { order }, S)).s === 400);

process.exitCode = failed() ? 1 : 0;
