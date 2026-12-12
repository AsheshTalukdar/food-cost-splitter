// The split used by the Firebase page. No install and no network needed.
import { check, failed } from "./harness.mjs";
import { compute, debts, balance, cleanOrder, toText, voteCount } from "../web/split.js";

console.log("Split (Firebase page)");
const total = (r) => r.shares.reduce((s, p) => s + p.cost, 0);
const a = compute({ items: [{ price: 100, people: ["a", "b", "c"] }], payments: [{ member: "a", amount: 100 }] });
check("leftover taka are shared so costs add up", total(a) === 100 && a.shares.map((s) => s.cost).join() === "34,33,33", a.shares);
let exact = true, zero = true;
for (let n = 0; n < 3000; n++) {
  const r = (m) => Math.floor(Math.random() * m), ids = "abcdef".split("");
  const o = { items: Array.from({ length: 1 + r(8) }, () => ({ price: 1 + r(900), people: ids.filter(() => r(2)).concat("a").filter((x, i, l) => l.indexOf(x) === i) })),
    payments: [{ member: ids[r(6)], amount: 500 + r(2000) }, { member: ids[r(6)], amount: r(500) }], refundAmount: r(400), refundTo: ids[r(6)] };
  const c = compute(o);
  if (total(c) !== c.final) exact = false;
  const left = Object.fromEntries(c.balances.map((b) => [b.id, b.bal]));
  for (const t of Object.values(c.transfers)) { left[t.from] += t.amount; left[t.to] -= t.amount; }
  if (Object.values(left).some((v) => v !== 0)) zero = false;
}
check("3,000 random orders: costs always equal the final bill", exact);
check("3,000 random orders: transfers settle everyone exactly", zero);
check("a refund larger than the payment is refused", compute({ items: [{ price: 5, people: ["a"] }], payments: [{ member: "a", amount: 5 }], refundAmount: 9 }) === null);

const nov = compute({ items: [{ price: 800, people: ["Ashesh", "Shamms"] }, { price: 400, people: ["Nawaz"] }, { price: 350, people: ["Shafin"] }, { price: 220, people: ["Ahsan"] }],
  payments: [{ member: "Ashesh", amount: 546 }, { member: "Shamms", amount: 1000 }], refundAmount: 340, refundTo: "Ashesh" });
const pays = Object.fromEntries(Object.values(nov.transfers).map((t) => [t.from, t.amount]));
check("16 Nov order matches the Netlify version", nov.final === 1206 && pays.Nawaz === 272 && pays.Shafin === 238 && pays.Ahsan === 150 && pays.Ashesh === 67 && Object.values(nov.transfers).every((t) => t.to === "Shamms"), pays);

const order = { date: "2026-11-16", place: "X", items: [{ name: "=A", price: 400, people: ["n"] }], payments: [{ member: "s", amount: 400 }], paid: { n_s: { amount: 400, method: "bKash" } } };
check("a matching paid mark counts", !!debts(order)[0].mark && balance([order], "n").owe === 0);
const changed = { ...order, paid: { n_s: { amount: 300 } } };
check("a paid mark for another amount does not count", !debts(changed)[0].mark && balance([changed], "n").owe === 400 && balance([changed], "s").owed === 400);
const form = { date: "2026-11-16", place: " X ", items: [{ name: "A", price: "400", people: ["n"] }, { name: "", price: "", people: [] }], payments: [{ member: "s", amount: "400" }], refundAmount: "", refundTo: "" };
check("the form becomes a clean order", cleanOrder(form).order.items.length === 1 && cleanOrder(form).order.final === 400);
check("an item with nobody tapped is refused", /Tap who/.test(cleanOrder({ ...form, items: [{ name: "A", price: "4", people: [] }] }).error));
const txt = toText("Lunch", [order, changed], (x) => x, "today");
check("the text download lists costs and payments", /2 orders/.test(txt) && /n to s: Tk 400, paid by bKash/.test(txt) && /n to s: Tk 400, NOT PAID/.test(txt), txt);
const scanned = { ...order, scan: { model: "gemini-3.6-flash", photos: 2, failed: ["gemini-4-hydrogen"], check: "model", by: "gemini-3.8-flash" } };
check("the text download says which model read the photos", toText("L", [scanned], (x) => x, "t").includes("Scanned by: Gemini 3.6 Flash (2 photos). Verified by: Gemini 3.8 Flash. Also tried: Gemini 4 Hydrogen"));
check("an order typed by hand has no scan line", !toText("L", [order], (x) => x, "t").includes("Scanned") && !("scan" in cleanOrder(form).order));
const liked = { ...order, votes: { a: 1, b: 1, c: -1 }, notes: { a: { text: "Too spicy", at: { seconds: 1 } } } };
check("votes are counted", voteCount(liked).up === 2 && voteCount(liked).down === 1 && voteCount(order).up === 0);
check("the text download has votes and notes", /Votes: 2 up, 1 down/.test(toText("L", [liked], (x) => x, "t")) && /Nawaz: Too spicy/.test(toText("L", [liked], (x) => x, "t", () => "Nawaz")));
process.exitCode = failed() ? 1 : 0;
