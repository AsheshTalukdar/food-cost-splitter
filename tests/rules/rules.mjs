// Security rules tests: who can do what. Runs against the local Firestore emulator, never the real project.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, collection, collectionGroup, query, where, getDoc, getDocs, setDoc, updateDoc, deleteDoc, deleteField, writeBatch, serverTimestamp, setLogLevel } from "firebase/firestore";

setLogLevel("silent");
const rules = fs.readFileSync(fileURLToPath(new URL("../../firestore.rules", import.meta.url)), "utf8");
const env = await initializeTestEnvironment({ projectId: "demo-denapaona", firestore: { host: "127.0.0.1", port: 8085, rules } });
const as = (uid, provider = "google.com") => env.authenticatedContext(uid, { firebase: { sign_in_provider: provider } }).firestore();
const boss = as("boss"), ash = as("ash"), sha = as("sha"), naw = as("naw"), eve = as("eve"), anon = env.unauthenticatedContext().firestore();
const CODE = "invite-code-team-one-0001", CODE2 = "invite-code-team-two-0002", CODE3 = "invite-code-team-one-0003";
const now = serverTimestamp;

let bad = 0;
async function yes(label, p) { try { await assertSucceeds(p); console.log("  ok   " + label); } catch (e) { bad++; console.log("  FAIL " + label + " -> should be allowed: " + e.message.slice(0, 160)); } }
async function no(label, p) { try { await assertFails(p); console.log("  ok   " + label); } catch (e) { bad++; console.log("  FAIL " + label + " -> should be refused: " + e.message.slice(0, 160)); } }

const newTeam = (db, t, code, uid, name) => {
  const b = writeBatch(db);
  b.set(doc(db, "teams", t), { name: t, invite: code, admins: [uid], archived: false, createdAt: now() });
  b.set(doc(db, "invites", code), { teamId: t, teamName: t });
  b.set(doc(db, "teams", t, "members", uid), { name, uid, active: true, bkash: "" });
  b.set(doc(db, "teams", t, "access", uid), { uid, memberId: uid, code, joinedAt: now() });
  return b.commit();
};
const join = (db, t, code, uid, name) => {
  const b = writeBatch(db);
  b.set(doc(db, "teams", t, "members", uid), { name, uid, active: true, bkash: "" });
  b.set(doc(db, "teams", t, "access", uid), { uid, memberId: uid, code, joinedAt: now() });
  return b.commit();
};
const order = (by, extra) => ({ date: "2026-11-16", place: "X", items: [{ name: "A", price: 400, people: ["naw"] }], payments: [{ member: "sha", amount: 400 }],
  refundAmount: 0, refundTo: "", final: 400, transfers: { naw_sha: { from: "naw", to: "sha", amount: 400 } }, paid: {}, lastMark: "",
  createdBy: by, createdAt: now(), updatedAt: now(), ...extra });
const mark = (by, extra) => ({ "paid.naw_sha": { amount: 400, method: "bKash", by, at: now(), ...extra }, lastMark: "naw_sha", updatedAt: now() });
const unmark = { "paid.naw_sha": deleteField(), lastMark: "naw_sha", updatedAt: now() };

await env.clearFirestore();
await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "siteAdmins/boss"), { name: "Boss" }));

console.log("Accounts and team requests");
await no("nobody can make themselves site admin", setDoc(doc(eve, "siteAdmins/eve"), { name: "Eve" }));
await yes("a person saves their nickname", setDoc(doc(ash, "users/ash"), { nickname: "Ash", bkash: "" }));
await no("profiles are private", getDoc(doc(eve, "users/ash")));
await no("only Google accounts are accepted", setDoc(doc(as("ano", "anonymous"), "users/ano"), { nickname: "Ano" }));
await yes("a person requests a team", setDoc(doc(ash, "teamRequests/ash"), { name: "Ashesh", teamName: "one", status: "pending", createdAt: now() }));
await no("a person cannot approve their own request", updateDoc(doc(ash, "teamRequests/ash"), { status: "approved" }));
await no("others cannot see requests", getDocs(collection(eve, "teamRequests")));
await yes("the site admin sees requests", getDocs(collection(boss, "teamRequests")));
await no("a person cannot create a team directly", newTeam(ash, "one", CODE, "ash", "Ashesh"));
await yes("the site admin creates the team for the requester", newTeam(boss, "one", CODE, "ash", "Ashesh"));
await yes("the site admin approves the request", updateDoc(doc(boss, "teamRequests/ash"), { status: "approved", teamId: "one" }));
await yes("a second team for the privacy checks", newTeam(boss, "two", CODE2, "eve", "Eve"));

console.log("Joining");
await no("signed-out people cannot open an invite", getDoc(doc(anon, "invites", CODE)));
await yes("a signed-in person opens an invite", getDoc(doc(sha, "invites", CODE)));
await no("invites cannot be listed", getDocs(collection(eve, "invites")));
await no("joining needs the right code", join(sha, "one", CODE2, "sha", "Shamms"));
await yes("joining with the invite works", join(sha, "one", CODE, "sha", "Shamms"));
await yes("another person joins", join(naw, "one", CODE, "naw", "Nawaz"));
await no("nobody can join as someone else", (() => { const b = writeBatch(eve); b.set(doc(eve, "teams/one/access/eve"), { uid: "eve", memberId: "ash", code: CODE, joinedAt: now() }); return b.commit(); })());
await no("the site admin cannot slip into an existing team without the invite", join(boss, "one", "wrong-code-wrong-code-00", "boss", "Boss"));
await yes("a person finds their own teams", getDocs(query(collectionGroup(sha, "access"), where("uid", "==", "sha"))));
await no("a person cannot look up someone else's teams", getDocs(query(collectionGroup(eve, "access"), where("uid", "==", "sha"))));

console.log("Orders");
await yes("a member adds an order", setDoc(doc(ash, "teams/one/orders/o1"), order("ash")));
await no("an order cannot be added in someone else's name", setDoc(doc(ash, "teams/one/orders/o2"), order("sha")));
await no("an order cannot start as paid", setDoc(doc(ash, "teams/one/orders/o2"), order("ash", { paid: { naw_sha: { amount: 400 } } })));
await yes("members read their team's orders", getDocs(collection(naw, "teams/one/orders")));
await no("other teams cannot read them", getDocs(collection(eve, "teams/one/orders")));
await no("the site admin cannot read them either", getDocs(collection(boss, "teams/one/orders")));
await yes("a member adds their own order", setDoc(doc(sha, "teams/one/orders/o3"), order("sha")));
await yes("the creator edits it", updateDoc(doc(sha, "teams/one/orders/o3"), { place: "Y", updatedAt: now() }));
await no("another member cannot edit it", updateDoc(doc(naw, "teams/one/orders/o3"), { place: "Z", updatedAt: now() }));
await yes("a team admin can edit it", updateDoc(doc(ash, "teams/one/orders/o3"), { place: "Z", updatedAt: now() }));
await no("another member cannot delete it", deleteDoc(doc(naw, "teams/one/orders/o3")));
await yes("the creator deletes it", deleteDoc(doc(sha, "teams/one/orders/o3")));

console.log("Marking paid");
const o1 = (db) => doc(db, "teams/one/orders/o1");
await no("someone not involved cannot mark it, even the team admin", updateDoc(o1(ash), mark("ash")));
await yes("the person who owes marks it paid by bKash", updateDoc(o1(naw), mark("naw")));
await no("editing cannot change a paid mark", updateDoc(o1(ash), { "paid.naw_sha.method": "Cash", updatedAt: now() }));
await yes("the person owed can undo it", updateDoc(o1(sha), unmark));
await yes("the person owed marks it paid in cash", updateDoc(o1(sha), mark("sha", { method: "Cash" })));
await yes("the payment method is optional", updateDoc(o1(sha), mark("sha", { method: "" })));
await no("unknown payment methods are refused", updateDoc(o1(naw), mark("naw", { method: "Gold" })));
await no("the mark records who really did it", updateDoc(o1(naw), mark("sha")));
await no("the marked amount must match the debt", updateDoc(o1(naw), mark("naw", { amount: 1 })));
await no("marking cannot change the debt itself", updateDoc(o1(naw), { ...mark("naw"), "transfers.naw_sha.amount": 1 }));
await yes("an edit that changes the amount clears the mark", updateDoc(o1(ash), { "transfers.naw_sha.amount": 300, paid: {}, updatedAt: now() }));

console.log("Team admins");
await yes("an admin adds someone who hasn't joined", setDoc(doc(ash, "teams/one/members/old1"), { name: "Shafin", uid: "", active: true, bkash: "" }));
await no("a member cannot add people", setDoc(doc(naw, "teams/one/members/old2"), { name: "X", uid: "", active: true, bkash: "" }));
await yes("a person sets their own bKash number", updateDoc(doc(sha, "teams/one/members/sha"), { bkash: "01700000000" }));
await no("an admin cannot change someone's bKash number", updateDoc(doc(ash, "teams/one/members/sha"), { bkash: "01999999999" }));
await no("a member cannot make themselves admin", updateDoc(doc(naw, "teams/one"), { admins: ["ash", "naw"] }));
const attach = (db, uid, id) => { const b = writeBatch(db); b.update(doc(db, "teams/one/members", id), { uid }); b.update(doc(db, "teams/one/access", uid), { memberId: id }); return b.commit(); };
await no("an admin cannot attach an account to a name without a claim", attach(ash, "naw", "old1"));
await yes("a person claims an old name", setDoc(doc(naw, "teams/one/claims/naw"), { memberId: "old1", createdAt: now() }));
await no("a person cannot confirm their own claim", attach(naw, "naw", "old1"));
await no("a name already in use cannot be claimed", setDoc(doc(naw, "teams/one/claims/naw"), { memberId: "sha", createdAt: now() }));
await yes("an admin confirms the claim", attach(ash, "naw", "old1"));
await no("a member cannot remove people", deleteDoc(doc(sha, "teams/one/access/naw")));
await yes("an admin removes a person", deleteDoc(doc(ash, "teams/one/access/naw")));
await no("a removed person loses access", getDocs(collection(naw, "teams/one/orders")));
await no("the only admin cannot leave", deleteDoc(doc(ash, "teams/one/access/ash")));
await no("a team cannot be left without an admin", updateDoc(doc(ash, "teams/one"), { admins: [] }));
await yes("an admin promotes a member", updateDoc(doc(ash, "teams/one"), { admins: ["ash", "sha"] }));
await yes("an admin who hands over can leave", (() => { const b = writeBatch(ash); b.update(doc(ash, "teams/one"), { admins: ["sha"] }); b.update(doc(ash, "teams/one/members/ash"), { active: false }); b.delete(doc(ash, "teams/one/access/ash")); return b.commit(); })());
await yes("an admin replaces the invite link", (() => { const b = writeBatch(sha); b.update(doc(sha, "teams/one"), { invite: CODE3 }); b.delete(doc(sha, "invites", CODE)); b.set(doc(sha, "invites", CODE3), { teamId: "one", teamName: "one" }); return b.commit(); })());
await no("the old invite link stops working", join(naw, "one", CODE, "naw", "Nawaz"));
await no("an admin of one team has no power in another", updateDoc(doc(sha, "teams/two"), { name: "mine" }));

console.log("Site admin");
await yes("the site admin sees all teams", getDocs(collection(boss, "teams")));
await no("signed-out people cannot see the team list", getDocs(collection(anon, "directory")));
await no("a member cannot rename a listing", setDoc(doc(naw, "directory/one"), { name: "Hacked" }));
await no("the invite code stays private from non-members", getDoc(doc(eve, "teams/one")));
await no("others cannot list teams", getDocs(collection(eve, "teams")));
await yes("the site admin archives a team", updateDoc(doc(boss, "teams/two"), { archived: true }));
await no("an archived team cannot be joined", join(sha, "two", CODE2, "sha", "Shamms"));

await env.clearFirestore();
await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "siteAdmins/boss"), { name: "Boss" }));
await (await import("./data.mjs")).default({ as, yes, no, env });

await env.cleanup();
// On Windows the Firebase CLI can leave the emulator running, which blocks the port for the next run.
await fetch("http://127.0.0.1:8085/shutdown", { method: "POST" }).catch(() => {});
console.log(bad ? bad + " rule check(s) failed" : "All rule checks passed");
process.exit(bad ? 1 : 0);
