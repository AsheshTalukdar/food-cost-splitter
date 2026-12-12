// The split used by the Firebase page. No install and no network needed.
import { check, failed } from "./harness.mjs";
import { compute, debts, balance, cleanOrder, toText, voteCount, bestPlaces, spending, monthText, votesBy, foodTrends, risingFoods, foodKey } from "../web/split.js";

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
const at = (place, votes, price = 300) => ({ ...order, place, items: [{ name: "A", price, people: ["n", "s"] }], payments: [{ member: "s", amount: price }], votes });
const top = bestPlaces([at("Kacchi  House", { a: 1 }), at("kacchi house", { a: 1, b: 1, c: -1 }, 500), at("Star", { a: 1, b: 1, c: 1 }), at("Quiet", {}), at("", { a: 1 }), at("Bad", { a: -1 })]);
check("restaurants are ranked by upvotes, then by fewer downvotes", top.map((p) => p.name).join() === "Star,Kacchi House,Bad" && top[1].up === 3 && top[1].down === 1, top);
check("spellings are joined and the cost per person is averaged", top[1].orders === 2 && top[1].each === 200, top[1]);
check("at most 10 restaurants are listed", bestPlaces(Array.from({ length: 14 }, (_, i) => at("R" + i, { a: 1 }))).length === 10);
let sums2 = true;
for (let n = 0; n < 1000; n++) {
  const r = (m) => Math.floor(Math.random() * m);
  const o = { date: "2026-12-01", place: "", items: Array.from({ length: 1 + r(6) }, () => ({ name: "x", price: 1 + r(500), people: ["a", "b", "c"].filter(() => r(2)).concat("a").filter((x, i, l) => l.indexOf(x) === i) })), payments: [{ member: "b", amount: 200 + r(2000) }] };
  const s = spending([o], "a"), mine = compute(o).shares.find((x) => x.id === "a").cost;
  if (s.total !== mine || s.orders[0].items.reduce((t, i) => t + i.cost, 0) !== mine || s.orders[0].items.some((i) => i.cost < 0)) sums2 = false;
}
check("1,000 random orders: item costs add up to the person's cost", sums2);
check("orders I wasn't part of are left out", spending([order], "zed").orders.length === 0);
const mt = monthText("Nawaz", "December 2026", [{ name: "Lunch", ...spending([order], "n") }]);
check("the monthly text lists team, order and item", /Total spent: Tk 400/.test(mt) && /Team: Lunch, Tk 400/.test(mt) && /2026-11-16  X: Tk 400/.test(mt) && /=A: Tk 400/.test(mt), mt);
const vb = votesBy([at("A", { a: 1, b: -1 }), at("B", { a: 1 }), at("C", { a: -1 }), at("D")], "a");
check("one person's votes are counted across orders", vb.up === 2 && vb.down === 1, vb);
const meal = (date, place, ...items) => ({ date, place, items: items.map(([name, price, ...people]) => ({ name, price, people })) });
const eaten = [meal("2026-12-10", "Star", ["Beef Tehari", 300, "n"], ["Borhani", 90, "n", "s"], ["Item", 50, "n"]), meal("2026-12-05", "Dine", ["tehari (beef)", 340, "n"], ["Tehari", 200, "s"]), meal("2026-10-01", "Star", ["Naan", 40, "s"], ["Naan", 40, "s"], ["BEEF  TEHARI", 320, "s"])];
const ft = foodTrends(eaten);
check("spellings of one food are joined, different foods are not", ft.foods[0].name === "Beef Tehari" && ft.foods[0].count === 3 && ft.foods[0].each === 320 && ft.kinds === 4, ft);
check("who had a food is counted", ft.foods[0].people.map((p) => p.id + p.count).join() === "n2,s1" && ft.foods[0].places[0].name === "Star" && ft.foods[0].places[0].count === 2, ft.foods[0]);
check("a shared portion counts once for the team and once for each person", ft.portions === 7 && ft.foods.find((f) => f.name === "Borhani").count === 1 && ft.foods.find((f) => f.name === "Borhani").people.length === 2, ft);
check("a favourite is something had more than once", ft.favourites.map((f) => f.id + f.name + f.count).sort().join() === "nBeef Tehari2,sNaan2", ft.favourites);
check("the time filter leaves older orders out", foodTrends(eaten, "2026-12-01").portions === 4 && foodTrends(eaten, "2027-01-01").portions === 0);
check("Bangla food names work", foodTrends([meal("2026-12-01", "", ["গরুর তেহারি", 100, "n"], ["তেহারি গরুর", 100, "n"])]).foods[0].count === 2);
const merge = (...l) => Object.fromEntries(l.map(([from, into]) => [foodKey(from), { from, into }]));
const mg = foodTrends(eaten, "", 10, merge(["Tehari", "Beef Tehari"]));
check("a merged name counts as the other food", mg.foods[0].name === "Beef Tehari" && mg.foods[0].count === 4 && mg.foods[0].also.join() === "Tehari" && mg.kinds === 3 && mg.portions === 7, mg.foods[0]);
check("favourites follow merged names", mg.favourites.some((f) => f.id === "s" && f.name === "Beef Tehari" && f.count === 2), mg.favourites);
const chain = foodTrends(eaten, "", 10, merge(["Tehari", "Beef Tehari"], ["Beef Tehari", "Naan"]));
check("a merge of a merge lands on the last name", chain.foods[0].name === "Naan" && chain.foods[0].count === 6, chain.foods[0]);
check("two names merged into each other don't hang the page", foodTrends(eaten, "", 10, merge(["Tehari", "Naan"], ["Naan", "Tehari"])).portions === 7);
const many = (date, name, n) => meal(date, "", ...Array.from({ length: n }, () => [name, 100, "n"]));
const month2 = [many("2026-12-10", "Tandoori", 5), many("2026-12-09", "Naan", 2), many("2026-12-08", "Tehari", 4), many("2026-12-07", "Firni", 3), many("2026-11-05", "Tandoori", 1), many("2026-11-04", "Naan", 1), many("2026-11-03", "Tehari", 3), many("2026-01-01", "Firni", 9)];
const up = risingFoods(month2, "2026-10-13", "2026-11-13");
check("rising foods grew by 2 or more and reached 3", up.map((f) => f.name + f.before + f.now).join() === "Tandoori15,Firni03", up);
check("nothing rises without an earlier month", risingFoods(month2.slice(0, 4), "2026-10-13", "2026-11-13") === null);
check("rising follows merged names", risingFoods(month2, "2026-10-13", "2026-11-13", merge(["Naan", "Tehari"])).map((f) => f.name + f.before + f.now).join() === "Tandoori15,Firni03,Tehari46");
process.exitCode = failed() ? 1 : 0;
