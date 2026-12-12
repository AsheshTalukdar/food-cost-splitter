// The split, and everything worked out from it. No Firebase and no page code, so Node can test it.
// People are member ids here. An order's transfers are always recalculated, never trusted from storage.

export function num(v) { const n = Math.round(parseFloat(v)); return Number.isFinite(n) && n > 0 ? n : 0; }

export function compute(o) {
  const menu = new Map(), bal = new Map();
  let itemsTotal = 0, paid = 0;
  const add = (map, id, n) => map.set(id, (map.get(id) || 0) + n);
  for (const it of o.items || []) {
    const price = num(it.price), people = it.people || [];
    if (!price || !people.length) continue;
    itemsTotal += price;
    for (const id of people) add(menu, id, price / people.length);
  }
  const payments = (o.payments || []).filter((p) => p.member && num(p.amount));
  for (const p of payments) paid += num(p.amount);
  const refund = num(o.refundAmount), final = paid - refund;
  if (!itemsTotal || paid <= 0 || final < 0) return null;

  // Rounded down, then the leftover taka go to the largest fractions, so costs add up to the final bill.
  const shares = [...menu].map(([id, m], idx) => {
    const exact = m / itemsTotal * final;
    return { id, idx, menu: m, exact, cost: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  const left = final - shares.reduce((s, p) => s + p.cost, 0);
  [...shares].sort((a, b) => b.frac - a.frac || a.idx - b.idx).slice(0, left).forEach((p) => { p.cost += 1; });

  for (const s of shares) add(bal, s.id, -s.cost);
  for (const p of payments) add(bal, p.member, num(p.amount));
  if (refund && o.refundTo) add(bal, o.refundTo, -refund);

  // Largest debtor pays largest creditor, which keeps the number of transfers small.
  const debt = [], cred = [];
  for (const [id, b] of bal) { if (b < 0) debt.push({ id, amt: -b }); else if (b > 0) cred.push({ id, amt: b }); }
  debt.sort((a, b) => b.amt - a.amt); cred.sort((a, b) => b.amt - a.amt);
  const transfers = {};
  for (let i = 0, j = 0; i < debt.length && j < cred.length;) {
    const amount = Math.min(debt[i].amt, cred[j].amt);
    transfers[debt[i].id + "_" + cred[j].id] = { from: debt[i].id, to: cred[j].id, amount };
    debt[i].amt -= amount; cred[j].amt -= amount;
    if (!debt[i].amt) i++;
    if (!cred[j].amt) j++;
  }
  const sum = (id) => payments.filter((p) => p.member === id).reduce((s, p) => s + num(p.amount), 0);
  const costOf = new Map(shares.map((s) => [s.id, s.cost]));
  return {
    itemsTotal, paid, refund, final, transfers,
    shares: shares.map(({ id, menu: m, exact, cost }) => ({ id, menu: m, exact, cost })),
    balances: [...bal].map(([id, b]) => ({ id, paid: sum(id), cost: costOf.get(id) || 0, refund: refund && o.refundTo === id ? refund : 0, bal: b })),
  };
}

// A paid mark counts only while its amount still matches the debt.
export function debts(o) {
  const r = compute(o);
  return Object.entries(r ? r.transfers : {}).map(([key, t]) => {
    const mark = (o.paid || {})[key];
    return { key, ...t, mark: mark && mark.amount === t.amount ? mark : null };
  });
}

// What one person owes and is owed across all orders.
export function balance(orders, me) {
  let owe = 0, owed = 0;
  for (const o of orders) for (const d of debts(o)) {
    if (d.mark) continue;
    if (d.from === me) owe += d.amount;
    if (d.to === me) owed += d.amount;
  }
  return { owe, owed };
}

export function usesMember(o, id) {
  return o.refundTo === id || (o.payments || []).some((p) => p.member === id) || (o.items || []).some((it) => (it.people || []).includes(id));
}

// "gemini-4-hydrogen" becomes "Gemini 4 Hydrogen".
export const modelName = (id) => String(id).split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
// Which model read an order's photos, how that was checked, and which other models were tried. Empty for orders typed by hand.
export function scanNote(o) {
  const s = o.scan;
  if (!s) return "";
  return "Scanned by: " + modelName(s.model) + " (" + s.photos + (s.photos === 1 ? " photo" : " photos") + ")"
    + ({ total: ". Prices add up to the receipt total", model: ". Verified by: " + modelName(s.by || ""), differs: ". " + modelName(s.by || "") + " read some numbers differently", none: ". Not verified" }[s.check] || "")
    + (s.failed.length ? ". Also tried: " + s.failed.map(modelName).join(", ") : "");
}

// Votes are kept as {uid: 1 or -1}, one per person.
export function voteCount(o) {
  const v = Object.values(o.votes || {});
  return { up: v.filter((x) => x === 1).length, down: v.filter((x) => x === -1).length };
}
// How one person voted across these orders.
export function votesBy(orders, uid) {
  const mine = orders.map((o) => (o.votes || {})[uid]);
  return { up: mine.filter((v) => v === 1).length, down: mine.filter((v) => v === -1).length };
}
export const notesOf = (o) => Object.entries(o.notes || {}).map(([uid, n]) => ({ uid, ...n })).sort((a, b) => (a.at?.seconds || 0) - (b.at?.seconds || 0));

// Checks the form. Returns {error} or {order} ready to save.
export function cleanOrder(f) {
  const items = f.items.filter((it) => num(it.price) || it.name.trim());
  const error =
    !/^\d{4}-\d{2}-\d{2}$/.test(f.date) ? "Choose the order date."
    : !items.length ? "Add at least one item with a price."
    : items.length > 100 ? "An order can have 100 items at most."
    : items.some((it) => !num(it.price)) ? "Every item needs a price above zero."
    : items.some((it) => num(it.price) > 1000000) ? "One of the prices is too high. Check the numbers."
    : items.some((it) => !it.people.length) ? "Tap who ordered each item."
    : f.payments.some((p) => num(p.amount) && !p.member) ? "Choose who paid each amount."
    : !f.payments.some((p) => p.member && num(p.amount)) ? "Enter who paid and how much."
    : num(f.refundAmount) && !f.refundTo ? "Choose who received the refund." : "";
  if (error) return { error };
  const refundAmount = num(f.refundAmount);
  const order = {
    date: f.date, place: f.place.trim().slice(0, 60),
    items: items.map((it) => ({ name: it.name.trim().slice(0, 60) || "Item", price: num(it.price), people: [...it.people] })),
    payments: f.payments.filter((p) => p.member && num(p.amount)).map((p) => ({ member: p.member, amount: num(p.amount) })),
    refundAmount, refundTo: refundAmount ? f.refundTo : "",
  };
  const r = compute(order);
  if (!r) return { error: "The refund is larger than the amount paid. Check the numbers." };
  return { order: { ...order, final: r.final, transfers: r.transfers, ...(f.scan ? { scan: f.scan } : {}) } };
}

// Restaurants that have votes, most upvotes first. Orders must be newest first, so the latest spelling is shown.
export function bestPlaces(orders, max = 10) {
  const places = new Map();
  for (const o of orders) {
    const name = (o.place || "").trim().replace(/\s+/g, " "), r = name && compute(o);
    if (!r) continue;
    const key = name.toLowerCase(), v = voteCount(o);
    if (!places.has(key)) places.set(key, { name, up: 0, down: 0, orders: 0, spent: 0, people: 0 });
    const p = places.get(key);
    p.up += v.up; p.down += v.down; p.orders += 1; p.spent += r.final; p.people += r.shares.length;
  }
  return [...places.values()].filter((p) => p.up + p.down).map((p) => ({ ...p, each: Math.round(p.spent / p.people) }))
    .sort((a, b) => b.up - a.up || a.down - b.down || b.orders - a.orders || a.name.localeCompare(b.name)).slice(0, max);
}

// "Beef Tehari", "beef tehari" and "Tehari (Beef)" are the same food. "Tehari" is not, so it stays apart.
export const foodKey = (name) => String(name || "").toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).sort().join(" ");
// What a team eats. Each item row is one portion. Someone sharing a portion counts as having it once,
// so people's counts can add up to more than the portions. `since` is a date, or "" for everything.
// Orders must be newest first, so the latest spelling is shown.
// `names` is the team's merged names: {key: {from, into}} counts the food `from` as the food `into`.
export function foodTrends(orders, since = "", max = 10, names = {}) {
  const foods = new Map(), eaters = new Map();
  let portions = 0, spent = 0;
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  const ranked = (map, label) => [...map].map(([k, count]) => ({ [label]: k, count })).sort((a, b) => b.count - a.count);
  for (const o of orders) {
    if (o.date < since) continue;
    for (const it of o.items || []) {
      const own = foodKey(it.name), price = num(it.price), seen = new Set();
      let key = own, name = it.name;
      // A merged food may itself have been merged into another. `seen` stops a loop.
      while (names[key]?.into && !seen.has(key)) { seen.add(key); name = names[key].into; key = foodKey(name); }
      // "Item" is what the form saves when no name was typed.
      if (!key || own === "item" || !price || !(it.people || []).length) continue;
      if (!foods.has(key)) foods.set(key, { key, name: name.trim(), count: 0, spent: 0, also: new Map(), people: new Map(), places: new Map() });
      const f = foods.get(key);
      if (own !== key && !f.also.has(own)) f.also.set(own, it.name.trim());
      f.count += 1; f.spent += price; portions += 1; spent += price;
      if (o.place) add(f.places, o.place.trim());
      for (const id of new Set(it.people)) {
        add(f.people, id);
        if (!eaters.has(id)) eaters.set(id, new Map());
        add(eaters.get(id), key);
      }
    }
  }
  const all = [...foods.values()].sort((a, b) => b.count - a.count || b.spent - a.spent || a.name.localeCompare(b.name));
  const order = new Map(all.map((f, i) => [f.key, i]));
  return {
    portions, kinds: all.length, each: portions ? Math.round(spent / portions) : 0,
    foods: all.slice(0, max).map((f) => ({ key: f.key, name: f.name, count: f.count, each: Math.round(f.spent / f.count), also: [...f.also.values()], people: ranked(f.people, "id"), places: ranked(f.places, "name") })),
    // Having something once doesn't make it a favourite.
    favourites: [...eaters].map(([id, m]) => { const [key, count] = [...m].sort((a, b) => b[1] - a[1] || order.get(a[0]) - order.get(b[0]))[0]; return { id, name: foods.get(key).name, count }; })
      .filter((f) => f.count > 1).sort((a, b) => b.count - a.count),
  };
}

// Foods ordered clearly more since `mid` than between `from` and `mid`. Small numbers jump around,
// so a food needs 3 portions and at least 2 more than before. null means there's nothing earlier to compare with.
export function risingFoods(orders, from, mid, names = {}, max = 5) {
  const before = foodTrends(orders.filter((o) => o.date < mid), from, Infinity, names);
  if (!before.portions) return null;
  const was = new Map(before.foods.map((f) => [f.key, f.count]));
  return foodTrends(orders, mid, Infinity, names).foods.map((f) => ({ key: f.key, name: f.name, now: f.count, before: was.get(f.key) || 0 }))
    .filter((f) => f.now >= 3 && f.now - f.before >= 2).sort((a, b) => (b.now - b.before) - (a.now - a.before) || b.now - a.now).slice(0, max);
}

// What one person spent, order by order and item by item. Item costs are after discounts and fees,
// in whole taka, and always add up to the person's cost for that order.
export function spending(orders, me) {
  const list = [];
  for (const o of orders) {
    const share = compute(o)?.shares.find((s) => s.id === me);
    if (!share) continue;
    const items = o.items.filter((it) => num(it.price) && it.people.includes(me)).map((it) => {
      const exact = num(it.price) / it.people.length / share.menu * share.cost;
      return { name: it.name, cost: Math.floor(exact), frac: exact - Math.floor(exact) };
    });
    const left = share.cost - items.reduce((s, it) => s + it.cost, 0);
    [...items].sort((a, b) => b.frac - a.frac).slice(0, left).forEach((it) => { it.cost += 1; });
    list.push({ date: o.date, place: o.place, cost: share.cost, items: items.map(({ name, cost }) => ({ name, cost })) });
  }
  return { total: list.reduce((s, o) => s + o.cost, 0), orders: list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) };
}
// `teams` is [{name, total, orders}] from spending().
export function monthText(who, month, teams) {
  const tk = (n) => "Tk " + n.toLocaleString("en-US");
  return ["DenaPaona monthly summary: " + who, month, "", "Total spent: " + tk(teams.reduce((s, t) => s + t.total, 0)),
    ...teams.flatMap((t) => ["", "-".repeat(48), "", "Team: " + t.name + ", " + tk(t.total),
      ...t.orders.flatMap((o) => ["", o.date + (o.place ? "  " + o.place : "") + ": " + tk(o.cost), ...o.items.map((it) => "  " + it.name + ": " + tk(it.cost))])]), ""].join("\r\n");
}

// The whole history as plain text, newest order first.
// `whoOf` turns a Google account id into a name, for votes and notes.
export function toText(team, orders, nameOf, savedOn, whoOf = nameOf) {
  const tk = (n) => "Tk " + n.toLocaleString("en-US");
  const blocks = orders.map((o) => {
    const r = compute(o);
    if (!r) return "";
    const ds = debts(o), v = voteCount(o), notes = notesOf(o);
    return [o.date + (o.place ? "  " + o.place : ""),
      "Final bill: " + tk(r.final) + (r.refund ? " (paid " + tk(r.paid) + ", refund " + tk(r.refund) + " to " + nameOf(o.refundTo) + ")" : ""),
      "Paid by: " + o.payments.map((p) => nameOf(p.member) + " " + tk(p.amount)).join(", "),
      ...(o.scan ? [scanNote(o)] : []),
      ...(v.up + v.down ? ["Votes: " + v.up + " up, " + v.down + " down"] : []),
      "", "Each person's cost:",
      ...r.shares.map((s) => "  " + nameOf(s.id) + ": " + tk(s.cost) + " (" + o.items.filter((it) => it.people.includes(s.id)).map((it) => it.name).join(", ") + ")"),
      ...(ds.length ? ["", "Who pays whom:", ...ds.map((d) => "  " + nameOf(d.from) + " to " + nameOf(d.to) + ": " + tk(d.amount) + ", " + (d.mark ? "paid" + (d.mark.method ? " by " + d.mark.method : "") : "NOT PAID"))] : []),
      ...(notes.length ? ["", "Notes:", ...notes.map((n) => "  " + whoOf(n.uid) + ": " + n.text)] : [])].join("\r\n");
  }).filter(Boolean);
  const line = "\r\n\r\n" + "-".repeat(48) + "\r\n\r\n";
  return "DenaPaona history: " + team + "\r\nSaved on " + savedOn + ", " + blocks.length + (blocks.length === 1 ? " order" : " orders") + line + blocks.join(line) + "\r\n";
}
