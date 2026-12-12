// Runs the page's own data code (web/data.js) against the rules, as a whole story.
import * as fs from "firebase/firestore";
import { makeData } from "../../web/data.js";
import { cleanOrder, debts } from "../../web/split.js";

export default async function ({ as, yes, no, env }) {
  const d = Object.fromEntries(["boss", "ash", "sha", "naw"].map((u) => [u, makeData(fs, as(u), { uid: u })]));
  // A listener may first report cached data, so take whatever it shows after the server has had time to answer.
  const first = (watch) => new Promise((ok, err) => { let v; const stop = watch((x) => { v = x; }, err); setTimeout(() => { stop(); ok(v); }, 500); });
  const team = (who) => first((cb, e) => d[who].watchTeam(t, cb, e));
  const orders = (who) => first((cb, e) => d[who].watchOrders(t, 50, cb, e));
  const must = (ok, msg) => (ok ? Promise.resolve() : Promise.reject(new Error(msg)));

  console.log("The page's own code");
  for (const u of Object.keys(d)) await yes(u + " sets a nickname", d[u].saveProfile(u, "", []));
  await yes("ash requests a team", d.ash.requestTeam("ash", "Lunch"));
  const reqs = await first((cb, e) => d.boss.watchRequests(cb, e));
  let t;
  await yes("the site admin approves it", d.boss.createTeam(reqs[0].teamName, reqs[0].id, reqs[0].name, true).then((id) => { t = id; }));
  await yes("ash's team shows up with ash as admin", (async () => { const l = await first((cb, e) => d.ash.watchMyTeams(cb, e)); await must(l[0].teamId === t && (await team("ash")).admins[0] === "ash", JSON.stringify(l)); })());
  const code = (await team("ash")).invite;
  await yes("the invite opens", d.sha.openInvite(code).then((i) => must(i.teamId === t, "wrong team")));
  await yes("sha joins", d.sha.join(t, code, "Shamms", "01700", null));
  await yes("naw joins", d.naw.join(t, code, "Nawaz", "", null));
  await yes("sha changes nickname and bKash everywhere", d.sha.saveProfile("Sham", "01711", [{ teamId: t, memberId: "sha" }]));

  const form = { date: "2026-12-01", place: "X", items: [{ name: "A", price: "300", people: ["naw"] }, { name: "B", price: "100", people: ["sha"] }], payments: [{ member: "sha", amount: "400" }], refundAmount: "", refundTo: "" };
  await yes("sha adds an order", d.sha.addOrder(t, cleanOrder(form).order));
  let o = (await orders("naw"))[0];
  await yes("naw marks the debt paid", d.naw.markPaid(t, o.id, debts(o)[0], "naw", "bKash"));
  o = (await orders("sha"))[0];
  await yes("sha sees it as paid by naw", must(debts(o)[0].mark?.by === "naw", JSON.stringify(o.paid)));
  await yes("an edit that keeps the amount keeps the mark", d.sha.editOrder(t, o.id, cleanOrder({ ...form, place: "Y" }).order).then(async () => must(!!debts((await orders("sha"))[0])[0].mark, "mark lost")));
  await yes("an edit that changes the amount drops the mark", d.sha.editOrder(t, o.id, cleanOrder({ ...form, payments: [{ member: "sha", amount: "200" }] }).order).then(async () => must(!debts((await orders("sha"))[0])[0].mark, "mark kept")));
  o = (await orders("sha"))[0];
  await yes("sha marks it received in cash", d.sha.markPaid(t, o.id, debts(o)[0], "sha", "Cash"));
  await yes("naw undoes it", d.naw.undoPaid(t, o.id, debts(o)[0]));
  await no("naw cannot edit sha's order", d.naw.editOrder(t, o.id, cleanOrder(form).order));

  const scan = { model: "gemini-4-hydrogen", photos: 2, failed: [] };
  await yes("a scanned order is saved with its model", d.sha.addOrder(t, cleanOrder({ ...form, place: "Scan", scan }).order));
  const so = (await orders("sha")).find((x) => x.place === "Scan");
  await yes("an edit keeps the scan record", d.sha.editOrder(t, so.id, cleanOrder({ ...form, place: "Scan2" }).order).then(async () => must((await orders("sha")).find((x) => x.id === so.id).scan?.model === scan.model, "lost")));
  await no("an edit cannot change the scan record", d.sha.editOrder(t, so.id, cleanOrder({ ...form, scan: { ...scan, model: "other" } }).order));
  await no("a scan record must be complete", d.sha.addOrder(t, { ...cleanOrder(form).order, scan: { model: "x" } }));
  await yes("the scanned order is deleted", d.sha.deleteOrder(t, so.id));

  await yes("ash adds a name that hasn't joined", d.ash.addPerson(t, "Shafin"));
  const old = (await d.ash.teamMembers(t)).find((m) => m.name === "Shafin");
  await yes("naw claims it", d.naw.claimName(t, old.id));
  const claims = await first((cb, e) => d.ash.watchClaims(t, cb, e));
  await yes("ash approves the claim", d.ash.approveClaim(t, claims[0]));
  await yes("naw now has the old name's history", first((cb, e) => d.naw.watchMyTeams(cb, e)).then((l) => must(l[0].memberId === old.id, JSON.stringify(l))));
  await yes("naw's seat is remembered", d.naw.saveSeat(t, old.id));
  await yes("naw leaves", d.naw.leave(await team("naw"), old.id));
  await yes("naw rejoins as the same person", d.naw.join(t, code, "Nawaz", "", old.id));
  await no("the only admin cannot leave", d.ash.leave(await team("ash"), "ash"));
  await yes("ash, the owner, makes two people admins at once", d.ash.addAdmins(t, ["sha", "naw"]));
  await no("an admin cannot take the role from another admin", d.sha.dropAdmin(t, "naw"));
  await no("an admin cannot remove another admin from the team", d.sha.removePerson(await team("sha"), { id: old.id, uid: "naw" }));
  await no("an admin cannot remove the owner", d.sha.removePerson(await team("sha"), { id: "ash", uid: "ash" }));
  await no("an admin cannot hide another admin", fs.updateDoc(fs.doc(as("sha"), "teams", t, "members", old.id), { active: false }));
  await no("an admin cannot take over as owner", d.sha.setOwner(t, "sha"));
  await yes("an admin can step down", d.naw.dropAdmin(t, "naw"));
  await yes("the owner makes naw an admin again", d.ash.addAdmins(t, ["naw"]));
  await yes("the owner can take the role away", d.ash.dropAdmin(t, "naw"));
  await no("the owner cannot leave before handing over", d.ash.leave(await team("ash"), "ash"));
  await yes("ash hands the team to sha", d.ash.setOwner(t, "sha"));
  await yes("ash leaves", d.ash.leave(await team("ash"), "ash"));
  await yes("sha removes naw", d.sha.removePerson(await team("sha"), { id: old.id, uid: "naw" }));
  await yes("naw finds the team in the list", d.naw.listTeams([]).then((l) => must(l[0].name === "Lunch" && !l[0].asked && !l[0].invite, JSON.stringify(l))));
  await yes("naw asks to join", d.naw.askToJoin(t, "Nawaz"));
  await no("naw cannot accept themselves", d.naw.acceptJoin(await team("sha"), { id: "naw", name: "Nawaz" }, []));
  await no("sha cannot add someone who never asked", d.sha.acceptJoin(await team("sha"), { id: "boss", name: "Boss" }, []));
  const asking = await first((cb, e) => d.sha.watchJoinRequests(t, cb, e));
  await yes("sha accepts, and naw gets the old entry back", d.sha.acceptJoin(await team("sha"), asking[0], await d.sha.teamMembers(t)).then(async () => {
    const l = await first((cb, e) => d.naw.watchMyTeams(cb, e)); await must(l[0]?.memberId === old.id, JSON.stringify(l)); }));
  await yes("the request is gone", first((cb, e) => d.sha.watchJoinRequests(t, cb, e)).then((l) => must(l.length === 0, l.length)));
  await yes("a brand new person asks", d.boss.askToJoin(t, "Boss"));
  await yes("sha declines them", d.sha.dropJoinRequest(t, "boss"));
  await yes("they ask again and are accepted", d.boss.askToJoin(t, "Boss").then(async () => d.sha.acceptJoin(await team("sha"), { id: "boss", name: "Boss" }, await d.sha.teamMembers(t))));
  await yes("sha replaces the invite link", d.sha.newInvite(await team("sha")));
  await yes("the old link is dead", d.naw.openInvite(code).then((i) => must(i === null, "still open")));
  await yes("sha downloads every order", d.sha.allOrders(t).then((l) => must(l.length === 1, l.length)));
  await yes("the site admin archives the team", d.boss.setArchived(await team("sha"), true));
  await yes("an archived team leaves the list", d.naw.listTeams([]).then((l) => must(l.length === 0, JSON.stringify(l))));
  await no("nobody can ask to join an archived team", d.naw.askToJoin(t, "Nawaz"));
  await no("a member cannot read an archived team's orders", d.naw.allOrders(t));
  await no("a team admin cannot either", d.sha.allOrders(t));
  await no("an archived team's people are hidden", d.naw.teamMembers(t));
  await no("no orders in an archived team", d.sha.addOrder(t, cleanOrder(form).order));
  await no("an admin cannot change an archived team's people", d.sha.addPerson(t, "Late"));
  await yes("a member still sees that it's archived", team("naw").then((x) => must(x.archived, "not archived")));
  await yes("a profile can still be saved", d.naw.saveProfile("Nawaz", "", [{ teamId: t, memberId: old.id }]));
  await no("a member cannot ask for it back", d.naw.askBack(t, "Nawaz"));
  await no("a team admin cannot unarchive it", fs.updateDoc(fs.doc(as("sha"), "teams", t), { archived: false }));
  await yes("a team admin asks for it back", d.sha.askBack(t, "Sham"));
  await no("a team admin cannot answer the request", d.sha.declineBack(t));
  await yes("the site admin declines", d.boss.declineBack(t));
  await yes("the team admin asks again", d.sha.askBack(t, "Sham"));
  await yes("the site admin unarchives it", d.boss.setArchived(await team("sha"), false).then(async () => { const x = await team("sha"); await must(!x.archived && !x.askBack, JSON.stringify(x)); }));
  await yes("the history is still there", d.naw.allOrders(t).then((l) => must(l.length === 1, l.length)));
  await no("asking for an active team back is refused", d.sha.askBack(t, "Sham"));
  await yes("an admin adds a person", d.sha.addPerson(t, "Temp"));
  const temp = (await d.sha.teamMembers(t)).find((m) => m.name === "Temp");
  await no("a member cannot remove a person", d.naw.removePerson(await team("naw"), temp));
  await yes("an admin removes that person", d.sha.removePerson(await team("sha"), temp).then(async () => must(!(await d.sha.teamMembers(t)).find((m) => m.id === temp.id).active, "still active")));

  await yes("boss leaves, so is only the site admin", d.boss.leave(await team("boss"), "boss"));
  await no("the site admin cannot read orders", d.boss.allOrders(t));
  await no("a team admin cannot delete the team", d.sha.deleteTeam(await team("sha")));
  await no("the site admin cannot skip the deleting step", fs.deleteDoc(fs.doc(as("boss"), "teams", t)));
  for (let i = 0; i < 205; i++) await d.sha.addOrder(t, cleanOrder(form).order);
  const gone = await team("boss");
  await yes("the site admin deletes the team and 206 orders", d.boss.deleteTeam(gone));
  await yes("nothing is left but its name", env.withSecurityRulesDisabled(async (c) => {
    const raw = c.firestore();
    for (const part of ["orders", "members", "access", "claims", "joinRequests"]) await must((await fs.getDocs(fs.collection(raw, "teams", t, part))).size === 0, part + " left");
    await must(!(await fs.getDoc(fs.doc(raw, "teams", t))).exists(), "team left");
    await must((await fs.getDoc(fs.doc(raw, "deletedTeams", t))).data().name === "Lunch", "no record");
  }));
  await yes("it's gone from everyone's teams", first((cb, e) => d.sha.watchMyTeams(cb, e)).then((l) => must(l.length === 0, JSON.stringify(l))));
  await yes("the site admin sees it under deleted", first((cb, e) => d.boss.watchDeleted(cb, e)).then((l) => must(l.length === 1, l.length)));
  await no("others cannot see deleted teams", first((cb, e) => d.sha.watchDeleted(cb, e)));
  const t2 = await d.boss.createTeam("Half", "sha", "Sham", false), half = await first((cb, e) => d.boss.watchTeam(t2, cb, e));
  await env.withSecurityRulesDisabled((c) => fs.updateDoc(fs.doc(c.firestore(), "teams", t2), { deleting: true, archived: true }));
  await no("a deletion that started cannot be undone", d.boss.setArchived({ ...half, deleting: true }, false));
  await yes("a deletion that stopped halfway can be finished", d.boss.deleteTeam({ ...half, deleting: true }));
}
