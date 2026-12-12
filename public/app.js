(function(){
"use strict";

var MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
var state = { status:"loading", token:null, me:null, teams:[], teamId:"", team:null, myMember:null, members:[], people:[], orders:[], form:null,
  busy:{}, confirmDelete:null, confirmPerson:null, confirmTeam:null, confirmLeave:false, message:"", authError:"", openOrders:{}, openBreak:{},
  scan:{busy:false, msg:""}, entry:null, signingOut:false, link:null, diag:null, site:null };
var TOKEN_KEY = "food-split-token", TEAM_KEY = "food-split-team";
function canMark(t){ return !!state.myMember && state.myMember.name === t.to; }
function canEditOrder(o){ return !!state.myMember && !!state.me && (state.myMember.admin || o.createdBy === state.me.id); }
function tp(){ return "t/" + state.teamId + "/"; }
function readHash(){
  var m = /^#(join|key|create)=([A-Za-z0-9_-]{8,80})$/.exec(location.hash || "");
  return m ? {kind:m[1], value:m[2]} : null;
}
function savedTeam(){ try { return localStorage.getItem(TEAM_KEY) || ""; } catch (e){ return ""; } }
function rememberTeam(id){ state.teamId = id || ""; try { localStorage.setItem(TEAM_KEY, id || ""); } catch (e){} }
function clearTeam(){ state.team = null; state.myMember = null; state.members = []; state.people = []; state.orders = []; state.form = null; state.confirmLeave = false; }
function applyTeam(d){
  state.team = d.team; state.myMember = d.me; state.members = d.people;
  state.people = d.people.map(function(p){ return p.name; });
  state.orders = sortOrders(d.orders);
}
function bad(e){
  if (e.status === 401){ signOut(); return; }
  state.message = e.message; renderAll();
}
function signOut(){
  setToken(null); state.me = null; state.teams = []; state.site = null; state.link = null; state.signingOut = false;
  clearTeam(); state.status = "auth"; state.message = ""; renderAll();
}
function loadMe(){
  return api("GET", "me").then(function(d){
    state.me = d.me; state.teams = d.teams;
    var want = state.teamId || savedTeam();
    var has = d.teams.some(function(t){ return t.id === want; });
    rememberTeam(has ? want : (d.teams[0] ? d.teams[0].id : ""));
    if (d.me.site) loadSite(); else state.site = null;
    if (state.teamId) return loadTeam();
    clearTeam(); state.status = "ready"; state.message = ""; renderAll();
  }, function(e){
    if (e.status === 401){ signOut(); return; }
    state.status = "offline"; state.message = e.message; renderAll();
  });
}
function loadTeam(){
  return api("GET", "t/" + state.teamId).then(function(d){
    applyTeam(d); state.status = "ready"; state.message = ""; renderAll();
  }, function(e){
    if (e.status === 401){ signOut(); return; }
    if (e.status === 403 || e.status === 404){ rememberTeam(""); clearTeam(); return loadMe(); }
    state.status = "offline"; state.message = e.message; renderAll();
  });
}
function switchTeam(id){
  rememberTeam(id); clearTeam(); state.link = null; state.status = "loading"; renderAll(); loadTeam();
}
function loadSite(){
  api("GET", "site").then(function(d){ state.site = d; renderSite(); }, function(){});
}
function refresh(){
  if (!state.teamId) return;
  api("GET", "t/" + state.teamId).then(function(d){
    var before = state.people.join("|");
    applyTeam(d);
    renderAuth(); renderNotice(); renderOpen(); renderHistory(); renderPeople();
    if (!state.form || before !== state.people.join("|")) renderForm();
  }, function(e){
    if (e.status === 401) signOut();
    else if (e.status === 403 || e.status === 404){ rememberTeam(""); clearTeam(); loadMe(); }
  });
}

function readToken(){ try { return localStorage.getItem(TOKEN_KEY); } catch (e){ return null; } }
function setToken(t){ state.token = t; try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e){} }
function sortOrders(list){
  return (list || []).slice().sort(function(a, b){ return a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : (a.date < b.date ? 1 : -1); });
}
function api(method, path, body){
  var opts = { method:method, headers:{} };
  if (state.token) opts.headers.authorization = "Bearer " + state.token;
  if (body !== undefined){ opts.headers["content-type"] = "application/json"; opts.body = JSON.stringify(body); }
  return fetch("/api/" + path, opts).then(function(res){
    return res.json().catch(function(){ return {}; }).then(function(d){
      if (!res.ok){ var e = new Error(d.error || "The server returned an error (" + res.status + ")."); e.status = res.status; e.retry = !!d.retry; e.more = !!d.more; throw e; }
      return d;
    });
  }, function(){ var e = new Error("The server can't be reached. Check your connection."); e.status = 0; throw e; });
}
function pageUrl(){ return location.origin + location.pathname; }
function clearHash(){ try { history.replaceState(null, "", location.pathname); } catch (e){} }
function linkBox(id, label, url, note){
  var input = h("input", {id:id, type:"text", readonly:"readonly", value:url});
  input.addEventListener("focus", function(){ input.select(); });
  var btn = h("button", {class:"small", type:"button", style:"align-self:flex-end", text:"Copy"});
  btn.addEventListener("click", function(){
    var done = function(ok){ btn.textContent = ok ? "Copied" : "Select and copy it"; setTimeout(function(){ btn.textContent = "Copy"; }, 1800); };
    try { navigator.clipboard.writeText(url).then(function(){ done(true); }, function(){ input.select(); done(false); }); }
    catch (e){ input.select(); done(false); }
  });
  return h("div", {class:"block"}, h("div", {class:"grid"}, h("label", {for:id}, label, input), btn), note ? h("span", {class:"sub", text:note}) : null);
}
function h(tag, attrs){
  var el = document.createElement(tag), k;
  attrs = attrs || {};
  for (k in attrs){
    if (k === "text") el.textContent = attrs[k];
    else if (k === "on") { for (var ev in attrs.on) el.addEventListener(ev, attrs.on[ev]); }
    else if (k === "disabled") { if (attrs[k]) el.disabled = true; }
    else if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
  }
  for (var i = 2; i < arguments.length; i++){
    var c = arguments[i];
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}
function clear(el){ while (el.firstChild) el.removeChild(el.firstChild); }
function tk(n){ return "Tk " + Math.round(n).toLocaleString("en-US"); }
function num(v){ var n = Math.round(parseFloat(v)); return isFinite(n) && n > 0 ? n : 0; }
function clone(o){ return JSON.parse(JSON.stringify(o)); }
function today(){ var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); }
function niceDate(s){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  return m ? (parseInt(m[3],10) + " " + MONTHS[parseInt(m[2],10)-1] + " " + m[1]) : (s || "No date");
}
function compute(o){
  var raw = {}, order = [], itemsTotal = 0, paid = 0, i, j;
  (o.items || []).forEach(function(it){
    var p = num(it.price), ppl = it.people || [];
    if (!p || !ppl.length) return;
    itemsTotal += p;
    ppl.forEach(function(n){ if (!(n in raw)){ raw[n] = 0; order.push(n); } raw[n] += p / ppl.length; });
  });
  (o.payments || []).forEach(function(p){ if (p.name) paid += num(p.amount); });
  var refund = num(o.refundAmount);
  var final = paid - refund;
  if (!itemsTotal || paid <= 0 || final < 0) return null;

  var parts = order.map(function(n, idx){
    var exact = raw[n] / itemsTotal * final;
    return { name:n, idx:idx, menu:raw[n], exact:exact, cost:Math.floor(exact), frac:exact - Math.floor(exact) };
  });
  var left = final - parts.reduce(function(s,p){ return s + p.cost; }, 0);
  parts.slice().sort(function(a,b){ return b.frac - a.frac || a.idx - b.idx; })
       .slice(0, left).forEach(function(p){ p.cost += 1; });

  var bal = {}, names = order.slice();
  function touch(n){ if (!(n in bal)){ bal[n] = 0; if (names.indexOf(n) < 0) names.push(n); } }
  parts.forEach(function(p){ touch(p.name); bal[p.name] -= p.cost; });
  (o.payments || []).forEach(function(p){ if (p.name && num(p.amount)){ touch(p.name); bal[p.name] += num(p.amount); } });
  if (refund && o.refundTo){ touch(o.refundTo); bal[o.refundTo] -= refund; }

  var debt = [], cred = [];
  names.forEach(function(n){ if (bal[n] < 0) debt.push({name:n, amt:-bal[n]}); else if (bal[n] > 0) cred.push({name:n, amt:bal[n]}); });
  debt.sort(function(a,b){ return b.amt - a.amt; });
  cred.sort(function(a,b){ return b.amt - a.amt; });
  var transfers = [];
  i = 0; j = 0;
  while (i < debt.length && j < cred.length){
    var a = Math.min(debt[i].amt, cred[j].amt);
    if (a > 0) transfers.push({ from:debt[i].name, to:cred[j].name, amount:a, paid:false, paidAt:0 });
    debt[i].amt -= a; cred[j].amt -= a;
    if (!debt[i].amt) i++;
    if (!cred[j].amt) j++;
  }
  var paidBy = {}, costOf = {};
  (o.payments || []).forEach(function(p){ if (p.name && num(p.amount)) paidBy[p.name] = (paidBy[p.name] || 0) + num(p.amount); });
  parts.forEach(function(p){ costOf[p.name] = p.cost; });
  return { itemsTotal:itemsTotal, paid:paid, refund:refund, final:final,
           shares:parts.map(function(p){ return {name:p.name, cost:p.cost, menu:p.menu, exact:p.exact}; }),
           balances:names.map(function(n){ return {name:n, paid:paidBy[n] || 0, refund:(refund && o.refundTo === n) ? refund : 0, cost:costOf[n] || 0, bal:bal[n]}; }),
           transfers:transfers };
}
function d2(n){ return Math.abs(n - Math.round(n)) < 0.005 ? Math.round(n).toLocaleString("en-US") : n.toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:2}); }
function breakdown(o, r){
  function line(a, b, cls){ return h("div", {class:"line" + (cls ? " " + cls : "")}, h("span", {text:a}), h("span", {class:"num", text:b})); }
  var pct = r.final / r.itemsTotal * 100, pctText = pct.toFixed(1) + "%";
  var box = h("div", {class:"body"});
  var bill = h("div", {class:"preview"},
    h("strong", {text:"1. The bill"}),
    line("Menu prices of all items", tk(r.itemsTotal)),
    line("Amount paid", tk(r.paid)));
  if (r.refund) bill.appendChild(line("Refund" + (o.refundTo ? " to " + o.refundTo : ""), "- " + tk(r.refund)));
  bill.appendChild(line("Final bill", tk(r.final)));
  bill.appendChild(h("span", {class:"sub", text:"Final bill ÷ menu prices = " + d2(r.final) + " ÷ " + d2(r.itemsTotal) + " = " + pctText + ". Everyone pays " + pctText + " of the menu price of what they ordered. This shares discounts, fees and refunds in proportion."}));
  box.appendChild(bill);

  var each = h("div", {class:"preview"}, h("strong", {text:"2. Each person's cost"}));
  r.shares.forEach(function(s){
    each.appendChild(h("strong", {text:s.name}));
    (o.items || []).forEach(function(it){
      var ppl = it.people || [];
      if (ppl.indexOf(s.name) < 0 || !num(it.price)) return;
      each.appendChild(line((it.name || "Item") + (ppl.length > 1 ? " (" + d2(num(it.price)) + " ÷ " + ppl.length + " people)" : ""), d2(num(it.price) / ppl.length)));
    });
    each.appendChild(line(d2(s.menu) + " × " + pctText + " = " + s.exact.toFixed(2), tk(s.cost)));
  });
  each.appendChild(h("span", {class:"sub", text:"Costs are rounded to whole taka so they add up to the final bill exactly."}));
  box.appendChild(each);

  var settle = h("div", {class:"preview"}, h("strong", {text:"3. Who owes what"}));
  r.balances.forEach(function(b){
    var parts = ["cost " + tk(b.cost), "paid " + tk(b.paid)];
    if (b.refund) parts.push("got refund " + tk(b.refund));
    var res = b.bal < 0 ? "owes " + tk(-b.bal) : (b.bal > 0 ? "gets back " + tk(b.bal) : "settled");
    settle.appendChild(line(b.name + ": " + parts.join(", "), res));
  });
  box.appendChild(settle);
  return box;
}
function itemsOf(o, name){
  return (o.items || []).filter(function(it){ return (it.people || []).indexOf(name) >= 0; })
    .map(function(it){ return it.name || "Item"; }).join(", ");
}
function renderNotice(){
  var el = document.getElementById("notice"); clear(el);
  if (state.status === "loading") el.appendChild(h("div", {class:"notice", role:"status", text:"Loading…"}));
  if (state.status === "offline") el.appendChild(h("div", {class:"notice", role:"status", text:"The page couldn't load its data. Reload to try again."}));
  if (state.message) el.appendChild(h("div", {class:"notice err", role:"alert", text:state.message}));
}
function transferRow(o, t, idx, showDate){
  var key = o.id + ":" + idx;
  var end = h("div", {class:"end"},
    h("span", {class:"num", text:tk(t.amount)}),
    h("span", {class:"pill " + (t.paid ? "paid" : "unpaid"), text:t.paid ? "Paid" : "Unpaid"}));
  if (canMark(t)){
    end.appendChild(h("button", {class:"small" + (t.paid ? "" : " primary"), type:"button", disabled:!!state.busy[o.id],
      text:t.paid ? "Undo" : "Mark paid", on:{click:function(){ setPaid(o, idx, !t.paid); }}}));
  }
  var sub = showDate ? niceDate(o.date) + (o.place ? " · " + o.place : "")
                     : (t.paid && t.paidAt ? "Paid " + niceDate(new Date(t.paidAt).toISOString().slice(0,10)) : "");
  return h("div", {class:"row", "data-key":key},
    h("div", {class:"who"},
      h("span", {}, h("strong", {text:t.from}), h("span", {class:"arrow", text:"pays"}), h("strong", {text:t.to})),
      sub ? h("small", {text:sub}) : null),
    end);
}
function orderCard(o){
  var r = compute(o);
  var unpaid = (o.transfers || []).reduce(function(s, t){ return s + (t.paid ? 0 : t.amount); }, 0);
  var card = h("div", {class:"body"});
  var wrap = h("details", {class:"card"},
    h("summary", {},
      h("div", {class:"sum-main"}, h("h3", {text:niceDate(o.date)}), o.place ? h("span", {class:"sub", text:o.place}) : null),
      h("div", {class:"sum-end"},
        h("span", {class:"num", text:r ? tk(r.final) : ""}),
        h("span", {class:"pill " + (unpaid ? "unpaid" : "paid"), text:unpaid ? tk(unpaid) + " unpaid" : "Settled"}))),
    card);
  if (state.openOrders[o.id]) wrap.open = true;
  wrap.addEventListener("toggle", function(){ if (wrap.open) state.openOrders[o.id] = true; else delete state.openOrders[o.id]; });
  if (r){
    var shares = h("div", {class:"rows"});
    r.shares.forEach(function(s){
      shares.appendChild(h("div", {class:"row"},
        h("div", {class:"who"}, h("strong", {text:s.name}), h("small", {text:itemsOf(o, s.name)})),
        h("span", {class:"num", text:tk(s.cost)})));
    });
    card.appendChild(shares);
    var note = "Paid " + tk(r.paid) + (r.refund ? ", refund " + tk(r.refund) + (o.refundTo ? " to " + o.refundTo : "") : "") + ". Menu prices " + tk(r.itemsTotal) + ".";
    card.appendChild(h("p", {class:"sub", text:note}));
    var bd = h("details", {class:"card inner"}, h("summary", {}, h("h3", {text:"Breakdown"})), breakdown(o, r));
    if (state.openBreak[o.id]) bd.open = true;
    bd.addEventListener("toggle", function(e){ e.stopPropagation(); if (bd.open) state.openBreak[o.id] = true; else delete state.openBreak[o.id]; });
    card.appendChild(bd);
  }
  var ts = o.transfers || [];
  if (ts.length){
    var list = h("div", {class:"rows"});
    ts.forEach(function(t, idx){ list.appendChild(transferRow(o, t, idx, false)); });
    card.appendChild(h("div", {class:"block"}, h("h3", {text:"Who pays whom"}), list));
  } else {
    card.appendChild(h("p", {class:"empty", text:"Nobody owes anything on this order."}));
  }
  var actions = h("div", {class:"actions"});
  var copyBtn = h("button", {class:"small", type:"button", text:"Copy summary"});
  copyBtn.addEventListener("click", function(){ copySummary(o, copyBtn); });
  actions.appendChild(copyBtn);
  if (canEditOrder(o)){
    actions.appendChild(h("button", {class:"small", type:"button", text:"Edit", on:{click:function(){ openForm(o); }}}));
    var confirming = state.confirmDelete === o.id;
    actions.appendChild(h("button", {class:"small danger", type:"button", disabled:!!state.busy[o.id],
      text:confirming ? "Tap again to delete" : "Delete",
      on:{click:function(){ if (confirming) removeOrder(o); else { state.confirmDelete = o.id; renderHistory(); } }}}));
    if (confirming) actions.appendChild(h("button", {class:"small", type:"button", text:"Keep",
      on:{click:function(){ state.confirmDelete = null; renderHistory(); }}}));
  }
  card.appendChild(actions);
  return wrap;
}
function openForm(o){
  state.message = "";
  if (o){
    state.form = { id:o.id, createdAt:o.createdAt || Date.now(), date:o.date || today(), place:o.place || "",
      items:clone(o.items || []).map(function(it){ return {name:it.name || "", price:String(it.price || ""), people:it.people || []}; }),
      payments:clone(o.payments || []).map(function(p){ return {name:p.name || "", amount:String(p.amount || "")}; }),
      refundAmount:o.refundAmount ? String(o.refundAmount) : "", refundTo:o.refundTo || "", error:"" };
  } else {
    state.form = { id:null, createdAt:0, date:today(), place:"", items:[{name:"", price:"", people:[]}],
      payments:[{name:"", amount:""}], refundAmount:"", refundTo:"", error:"" };
  }
  if (!state.form.items.length) state.form.items.push({name:"", price:"", people:[]});
  if (!state.form.payments.length) state.form.payments.push({name:"", amount:""});
  renderForm(); renderNotice();
  document.getElementById("form").scrollIntoView({block:"start"});
}
function personSelect(id, value, onChange, emptyLabel){
  var sel = h("select", {id:id});
  sel.appendChild(h("option", {value:"", text:emptyLabel}));
  var names = state.people.slice();
  if (value && names.indexOf(value) < 0) names.push(value);
  names.forEach(function(n){ var op = h("option", {value:n, text:n}); if (n === value) op.selected = true; sel.appendChild(op); });
  sel.addEventListener("change", function(){ onChange(sel.value); renderPreview(); });
  return sel;
}
function renderPreview(){
  var box = document.getElementById("preview"); if (!box) return;
  clear(box);
  var f = state.form, r = compute(f);
  if (!r){ box.appendChild(h("span", {class:"empty", text:"Add item prices, who ordered, and who paid to see the split."})); return; }
  box.appendChild(h("div", {class:"line"}, h("strong", {text:"Final bill"}), h("strong", {class:"num", text:tk(r.final)})));
  r.shares.forEach(function(s){ box.appendChild(h("div", {class:"line"}, h("span", {text:s.name}), h("span", {class:"num", text:tk(s.cost)}))); });
  r.transfers.forEach(function(t){ box.appendChild(h("div", {class:"line"}, h("span", {class:"sub", text:t.from + " pays " + t.to}), h("span", {class:"num sub", text:tk(t.amount)}))); });
}
function renderForm(){
  var el = document.getElementById("form"); clear(el);
  if (state.status !== "ready" || !state.team) return;
  var f = state.form;
  if (!f){
    if (state.status === "ready")
      el.appendChild(h("button", {class:"primary", type:"button", style:"width:100%", text:"Add today's order", on:{click:function(){ openForm(null); }}}));
    return;
  }
  function bind(input, obj, key){ input.addEventListener("input", function(){ obj[key] = input.value; renderPreview(); }); return input; }

  var itemsBox = h("div", {style:"display:flex;flex-direction:column;gap:8px"});
  f.items.forEach(function(it, i){
    var chips = h("div", {class:"chips", role:"group", "aria-label":"Who ordered item " + (i+1)});
    var names = state.people.slice();
    it.people.forEach(function(n){ if (names.indexOf(n) < 0) names.push(n); });
    names.forEach(function(n){
      var b = h("button", {class:"chip", type:"button", "aria-pressed":it.people.indexOf(n) >= 0 ? "true" : "false", text:n});
      b.addEventListener("click", function(){
        var at = it.people.indexOf(n);
        if (at >= 0) it.people.splice(at, 1); else it.people.push(n);
        b.setAttribute("aria-pressed", at >= 0 ? "false" : "true");
        renderPreview();
      });
      chips.appendChild(b);
    });
    var nameIn = bind(h("input", {id:"item-name-" + i, type:"text", maxlength:"60", placeholder:"Jhura Tandoori", value:it.name}), it, "name");
    var priceIn = bind(h("input", {id:"item-price-" + i, type:"number", inputmode:"numeric", min:"0", step:"1", placeholder:"800", value:it.price}), it, "price");
    itemsBox.appendChild(h("div", {class:"block"},
      h("div", {class:"grid"},
        h("label", {for:"item-name-" + i}, "Item", nameIn),
        h("label", {class:"price", for:"item-price-" + i}, "Line price (Tk)", priceIn)),
      names.length ? chips : h("span", {class:"empty", text:"Nobody is in the team yet."}),
      f.items.length > 1 ? h("button", {class:"link", type:"button", style:"align-self:flex-start", text:"Remove item",
        on:{click:function(){ f.items.splice(i, 1); renderForm(); }}}) : null));
  });

  var payBox = h("div", {style:"display:flex;flex-direction:column;gap:8px"});
  f.payments.forEach(function(p, i){
    var amt = bind(h("input", {id:"pay-amount-" + i, type:"number", inputmode:"numeric", min:"0", step:"1", placeholder:"1000", value:p.amount}), p, "amount");
    payBox.appendChild(h("div", {class:"grid"},
      h("label", {for:"pay-name-" + i}, "Paid by", personSelect("pay-name-" + i, p.name, function(v){ p.name = v; }, "Choose")),
      h("label", {class:"price", for:"pay-amount-" + i}, "Amount (Tk)", amt),
      f.payments.length > 1 ? h("button", {class:"link", type:"button", style:"align-self:flex-end", "aria-label":"Remove payer " + (i+1), text:"Remove",
        on:{click:function(){ f.payments.splice(i, 1); renderForm(); }}}) : null));
  });

  var dateIn = bind(h("input", {id:"order-date", type:"date", value:f.date}), f, "date");
  var placeIn = bind(h("input", {id:"order-place", type:"text", maxlength:"60", placeholder:"Jhal Khelei Laal", value:f.place}), f, "place");
  var refundIn = bind(h("input", {id:"refund-amount", type:"number", inputmode:"numeric", min:"0", step:"1", placeholder:"0", value:f.refundAmount}), f, "refundAmount");

  var scanBox = null;
  if (!f.id){
    var fileIn = h("input", {id:"receipt-photo", type:"file", accept:"image/jpeg,image/png,image/webp", disabled:state.scan.busy});
    fileIn.addEventListener("change", function(){ if (fileIn.files && fileIn.files[0]) scanReceipt(fileIn.files[0]); });
    scanBox = h("div", {class:"scan"},
      h("label", {for:"receipt-photo"}, "Fill in from a receipt photo or screenshot", fileIn),
      h("span", {class:"sub", role:"status", text:state.scan.msg || "Gemini reads the items and prices. Check them before you save."}));
  } else if (state.scan.msg){
    scanBox = h("span", {class:"sub", role:"status", text:state.scan.msg});
  }
  var form = h("form", {class:"card", novalidate:"novalidate"},
    h("h2", {text:f.id ? "Edit order" : "New order"}),
    scanBox,
    h("div", {class:"grid"}, h("label", {for:"order-date"}, "Date", dateIn), h("label", {for:"order-place"}, "Restaurant", placeIn)),
    h("h3", {text:"Items"}),
    h("p", {class:"sub", text:"Add one row per portion. For 2x at Tk 340, add two rows of 170. Tap several names on a row to share that portion, or tap the same name on several rows."}),
    itemsBox,
    h("button", {type:"button", style:"align-self:flex-start", text:"Add item", on:{click:function(){ f.items.push({name:"", price:"", people:[]}); renderForm(); }}}),
    h("h3", {text:"Payment"}),
    payBox,
    h("button", {type:"button", style:"align-self:flex-start", text:"Add another payer", on:{click:function(){ f.payments.push({name:"", amount:""}); renderForm(); }}}),
    h("div", {class:"grid"},
      h("label", {class:"price", for:"refund-amount"}, "Refund (Tk)", refundIn),
      h("label", {for:"refund-to"}, "Refund received by", personSelect("refund-to", f.refundTo, function(v){ f.refundTo = v; }, "No refund"))),
    h("div", {class:"preview", id:"preview", "aria-live":"polite"}),
    f.error ? h("div", {class:"notice err", role:"alert", text:f.error}) : null,
    h("div", {class:"actions"},
      h("button", {class:"primary", type:"submit", disabled:!!state.busy.form, text:state.busy.form ? "Saving…" : "Save order"}),
      h("button", {type:"button", text:"Cancel", on:{click:function(){ state.form = null; renderForm(); }}})));
  form.addEventListener("submit", function(e){ e.preventDefault(); saveOrder(); });
  el.appendChild(form);
  renderPreview();
}
function saveOrder(){
  var f = state.form; if (!f || state.busy.form) return;
  var items = f.items.filter(function(it){ return num(it.price) || it.name.trim(); });
  var err = "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) err = "Choose the order date.";
  else if (!items.length) err = "Add at least one item with a price.";
  else if (items.some(function(it){ return !num(it.price); })) err = "Every item needs a price above zero.";
  else if (items.some(function(it){ return !it.people.length; })) err = "Tap who ordered each item.";
  else if (f.payments.some(function(p){ return num(p.amount) && !p.name; })) err = "Choose who paid each amount.";
  else if (!f.payments.some(function(p){ return p.name && num(p.amount); })) err = "Enter who paid and how much.";
  else if (num(f.refundAmount) && !f.refundTo) err = "Choose who received the refund.";
  var doc = {
    date:f.date, place:f.place.trim(),
    items:items.map(function(it){ return {name:it.name.trim() || "Item", price:num(it.price), people:it.people.slice()}; }),
    payments:f.payments.filter(function(p){ return p.name && num(p.amount); }).map(function(p){ return {name:p.name, amount:num(p.amount)}; }),
    refundAmount:num(f.refundAmount), refundTo:num(f.refundAmount) ? f.refundTo : ""
  };
  if (!err && !compute(doc)) err = "The refund is larger than the amount paid. Check the numbers.";
  if (err){ f.error = err; renderForm(); return; }
  state.busy.form = true; f.error = ""; renderForm();
  api(f.id ? "PUT" : "POST", tp() + (f.id ? "orders/" + f.id : "orders"), {order:doc}).then(function(d){
    state.busy.form = false; state.form = null; state.message = ""; state.orders = sortOrders(d.orders); renderAll();
  }, function(e){
    state.busy.form = false;
    if (e.status === 401){ signOut(); return; }
    f.error = e.message; renderForm();
  });
}
function setPaid(o, idx, paid){
  if (state.busy[o.id]) return;
  state.busy[o.id] = true; renderOpen(); renderHistory();
  api("POST", tp() + "orders/" + o.id + "/paid", {index:idx, paid:paid}).then(function(d){
    delete state.busy[o.id]; state.message = ""; state.orders = sortOrders(d.orders); renderAll();
  }, function(e){ delete state.busy[o.id]; bad(e); });
}
function removeOrder(o){
  state.busy[o.id] = true; state.confirmDelete = null; renderHistory();
  api("DELETE", tp() + "orders/" + o.id).then(function(d){
    delete state.busy[o.id]; state.message = ""; state.orders = sortOrders(d.orders); renderAll();
  }, function(e){ delete state.busy[o.id]; bad(e); });
}
function shrink(file){
  return new Promise(function(resolve, reject){
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function(){
      var s = Math.min(1, 1280 / Math.max(img.width, img.height));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({mime:"image/jpeg", data:c.toDataURL("image/jpeg", 0.8).split(",")[1]});
    };
    img.onerror = function(){ URL.revokeObjectURL(url); var e = new Error("That file couldn't be opened as an image. Try a JPEG or PNG screenshot."); e.status = 400; reject(e); };
    img.src = url;
  });
}
function scanReceipt(file){
  var f = state.form;
  if (!file || !f || state.scan.busy) return;
  state.scan = {busy:true, msg:"Reading the photo. This can take up to a minute."};
  renderForm();
  // Each model gets its own request. If one is slow or busy, the next one is tried.
  function attempt(img, n){
    return api("POST", "scan", {mime:img.mime, data:img.data, try:n}).catch(function(e){
      var gateway = e.status === 502 || e.status === 504;
      var again = n < 4 && ((e.retry && e.more) || (gateway && !e.retry && n < 2));
      if (!again || state.form !== f) throw e;
      state.scan.msg = "That took too long. Trying another model (attempt " + (n + 2) + ").";
      renderForm();
      return attempt(img, n + 1);
    });
  }
  shrink(file).then(function(img){ return attempt(img, 0); }).then(function(d){
    state.scan.busy = false;
    if (state.form !== f){ state.scan.msg = ""; return; }
    var items = [];
    (d.items || []).forEach(function(it){
      var q = Math.min(num(it.qty) || 1, 20), price = num(it.price);
      if (!price) return;
      var each = Math.floor(price / q), extra = price - each * q;
      for (var k = 0; k < q; k++) items.push({name:String(it.name || "Item").slice(0, 60), price:String(each + (k < extra ? 1 : 0)), people:[]});
    });
    if (!items.length){ state.scan.msg = "No items were found in that photo. Enter them by hand."; renderForm(); return; }
    f.items = items;
    if (d.place && !f.place) f.place = d.place;
    if (d.date) f.date = d.date;
    var total = num(d.total), paid = num(d.paid) || total, note = "";
    if (paid && !num(f.payments[0].amount)) f.payments[0].amount = String(paid);
    if (total && paid > total){ f.refundAmount = String(paid - total); note = " The receipt shows " + tk(paid) + " paid against a " + tk(total) + " total, so " + tk(paid - total) + " is entered as a refund."; }
    state.scan.msg = "Found " + items.length + " portion" + (items.length > 1 ? "s" : "") + ". A line like 2x is split into separate portions. Check the prices, tap who ordered each, and choose who paid." + note;
    renderForm();
  }, function(e){
    state.scan.busy = false;
    if (e.status === 401){ signOut(); return; }
    state.scan.msg = (e.status === 502 || e.status === 504)
      ? "None of the models read the photo in time. Try once more, or enter the items by hand."
      : (e.message || "The photo couldn't be read. Try again, or enter the items by hand.");
    if (state.form === f) renderForm();
  });
}
function copySummary(o, btn){
  var r = compute(o), lines = ["Food split, " + niceDate(o.date)];
  if (o.place || r) lines.push((o.place ? o.place + " · " : "") + (r ? "Final bill " + tk(r.final) : ""));
  lines.push("");
  if (r) r.shares.forEach(function(s){ lines.push(s.name + " - " + itemsOf(o, s.name) + " - " + tk(s.cost)); });
  if ((o.transfers || []).length){
    lines.push("", "Who pays whom:");
    o.transfers.forEach(function(t){ lines.push(t.from + " -> " + t.to + " " + tk(t.amount) + (t.paid ? " (paid)" : "")); });
  }
  var done = function(ok){ btn.textContent = ok ? "Copied" : "Copy didn't work"; setTimeout(function(){ btn.textContent = "Copy summary"; }, 1800); };
  try { navigator.clipboard.writeText(lines.join("\n")).then(function(){ done(true); }, function(){ done(false); }); }
  catch (e){ done(false); }
}
/* ---------- joining, creating a team, signing in ---------- */
function openEntry(kind, code){
  state.entry = {kind:kind, code:code, info:null, error:""};
  api("POST", kind === "join" ? "invite" : "create-info", {code:code}).then(function(d){
    if (!state.entry) return;
    if (kind === "join" && d.already){
      state.entry = null; rememberTeam(d.teamId);
      if (state.status === "ready") switchTeam(d.teamId); else renderAuth();
      return;
    }
    state.entry.info = d; renderAuth();
  }, function(e){ state.entry = null; state.authError = e.message; renderAuth(); });
}
function entryCall(path, body){
  if (state.busy.entry) return;
  state.busy.entry = true; state.entry.error = "";
  api("POST", path, body).then(function(d){
    state.busy.entry = false; state.entry = null; state.authError = "";
    setToken(d.token); rememberTeam(d.teamId); clearTeam(); state.status = "loading"; renderAll(); loadMe();
  }, function(e){ state.busy.entry = false; if (state.entry){ state.entry.error = e.message; } renderAuth(); });
}
function siteSignin(code){
  if (state.busy.site) return;
  state.busy.site = true; state.authError = "";
  api("POST", "site/signin", {adminPin:code}).then(function(d){
    state.busy.site = false; setToken(d.token); state.status = "loading"; renderAll(); loadMe();
  }, function(e){ state.busy.site = false; state.authError = e.message; renderAuth(); });
}
function siteForm(id){
  var code = h("input", {id:id, type:"password", autocomplete:"off"});
  var form = h("form", {class:"block", novalidate:"novalidate"},
    h("strong", {text:"Site admin sign in"}),
    h("label", {for:id}, "Setup code (the ADMIN_PIN value in Netlify)", code),
    h("button", {type:"submit", style:"align-self:flex-start", disabled:!!state.busy.site, text:"Sign in as site admin"}));
  form.addEventListener("submit", function(e){ e.preventDefault(); siteSignin(code.value); });
  return form;
}
function entryCard(){
  var en = state.entry, info = en.info;
  var err = en.error ? h("div", {class:"notice err", role:"alert", text:en.error}) : null;
  var cancel = h("button", {type:"button", text:"Cancel", on:{click:function(){ state.entry = null; renderAuth(); }}});
  var myName = state.teams[0] ? state.teams[0].myName : "";
  if (!info) return h("div", {class:"card"}, h("p", {class:"sub", text:"Opening the link…"}));
  var form;
  if (en.kind === "create"){
    var team = h("input", {id:"create-team", type:"text", maxlength:"30", autocomplete:"off", placeholder:"Office lunch"});
    var cname = h("input", {id:"create-name", type:"text", maxlength:"30", autocomplete:"off", value:myName});
    form = h("form", {class:"card", novalidate:"novalidate"},
      h("h2", {text:"Create a team"}),
      h("p", {class:"sub", text:"You become this team's admin. This link works once."}),
      h("label", {for:"create-team"}, "Team name", team),
      h("label", {for:"create-name"}, "Your name, as it should appear in orders", cname),
      err,
      h("div", {class:"actions"}, h("button", {class:"primary", type:"submit", disabled:!!state.busy.entry, text:"Create team"}), cancel));
    form.addEventListener("submit", function(e){ e.preventDefault(); entryCall("teams", {code:en.code, team:team.value, name:cname.value}); });
    return form;
  }
  var jname = h("input", {id:"join-name", type:"text", maxlength:"30", autocomplete:"off", value:myName});
  form = h("form", {class:"card", novalidate:"novalidate"}, h("h2", {text:"Join " + info.team}), err);
  var pick = info.people.filter(function(p){ return state.me ? !p.claimed : true; });
  if (pick.length){
    var chips = h("div", {class:"chips"});
    pick.forEach(function(p){
      chips.appendChild(h("button", {class:"chip", type:"button", disabled:!!state.busy.entry, text:p.name, on:{click:function(){ entryCall("join", {code:en.code, memberId:p.id}); }}}));
    });
    form.appendChild(h("div", {class:"block"}, h("strong", {text:state.me ? "Were you already added by name? Tap it" : "Already in the team? Tap your name"}), chips));
  }
  form.appendChild(h("div", {class:"block"},
    h("label", {for:"join-name"}, "New to this team? Your name, as it should appear in orders", jname),
    h("div", {class:"actions"}, h("button", {class:"primary", type:"submit", disabled:!!state.busy.entry, text:"Join"}), cancel)));
  form.addEventListener("submit", function(e){ e.preventDefault(); entryCall("join", {code:en.code, name:jname.value}); });
  return form;
}
function accountBar(){
  var box = h("div", {style:"display:flex;flex-direction:column;gap:8px"});
  var left;
  if (state.teams.length > 1){
    left = h("select", {id:"team-pick", "aria-label":"Team", style:"flex:1 1 160px;max-width:260px"});
    state.teams.forEach(function(t){ var op = h("option", {value:t.id, text:t.name}); if (t.id === state.teamId) op.selected = true; left.appendChild(op); });
    left.addEventListener("change", function(){ switchTeam(left.value); });
  } else {
    left = h("strong", {text:state.teams[0] ? state.teams[0].name : "No team yet"});
  }
  var who = (state.myMember ? state.myMember.name + (state.myMember.admin ? " (team admin)" : "") : "") + (state.me.site ? (state.myMember ? " · " : "") + "Site admin" : "");
  box.appendChild(h("div", {class:"head"}, left, who ? h("span", {class:"sub", text:who}) : null));
  var actions = h("div", {class:"actions"},
    h("button", {class:"small", type:"button", disabled:!!state.busy.link, text:"Use on another device", on:{click:function(){ makeLink("me/link", "me", "Your sign-in link"); }}}));
  if (state.team) actions.appendChild(h("button", {class:"small", type:"button", text:state.confirmLeave ? "Tap again to leave " + state.team.name : "Leave team", on:{click:function(){
    if (!state.confirmLeave){ state.confirmLeave = true; renderAuth(); return; }
    state.confirmLeave = false;
    api("POST", tp() + "leave").then(function(){ rememberTeam(""); clearTeam(); state.status = "loading"; renderAll(); loadMe(); }, bad);
  }}}));
  actions.appendChild(h("button", {class:"small", type:"button", disabled:state.signingOut, text:"Sign out", on:{click:function(){
    state.signingOut = true; renderAuth();
    if (!(state.link && state.link.who === "me")) makeLink("me/link", "me", "Your sign-in link");
  }}}));
  box.appendChild(actions);
  if (!state.teams.length) box.appendChild(h("p", {class:"sub", text:"You're not in a team yet. Open a team's invite link to join one" + (state.me.site ? ", or make a create-team link below." : ".")}));
  if (state.link && state.link.who === "me")
    box.appendChild(linkBox("my-link", state.link.label, state.link.url, "Open this link to sign in as you, on this or another device. It covers all your teams. Keep it private. Making a new link turns the old one off."));
  if (state.signingOut)
    box.appendChild(h("div", {class:"block"},
      h("strong", {text:"Before you sign out"}),
      h("span", {class:"sub", text:"To come back you will need the sign-in link above" + (state.me.site ? ", or the setup code (ADMIN_PIN) from Netlify" : "") + ". Members can also tap their name on a team invite link, but team admins cannot. Copy the link somewhere safe first."}),
      h("div", {class:"actions"},
        h("button", {class:"small primary", type:"button", text:"Stay signed in", on:{click:function(){ state.signingOut = false; renderAuth(); }}}),
        h("button", {class:"small danger", type:"button", text:"Sign out now", on:{click:signOut}}))));
  if (!state.me.site){
    var det = h("details", {}, h("summary", {class:"sub", style:"cursor:pointer", text:"Site admin sign in"}), siteForm("site-code-in"));
    box.appendChild(det);
  }
  return box;
}
function renderAuth(){
  var el = document.getElementById("auth"); clear(el);
  el.style.display = "flex"; el.style.flexDirection = "column"; el.style.gap = "12px";
  if (state.authError) el.appendChild(h("div", {class:"notice err", role:"alert", text:state.authError}));
  if (state.entry) el.appendChild(entryCard());
  if (state.status === "ready" && state.me) el.appendChild(accountBar());
  else if (state.status === "auth" && !state.entry)
    el.appendChild(h("div", {class:"card"},
      h("h2", {text:"You're not signed in"}),
      h("p", {class:"sub", text:"Open your team's invite link to join or to sign back in. If you saved a personal sign-in link, that works too."}),
      siteForm("site-code-out")));
}
function makeLink(path, who, label){
  if (state.busy.link) return;
  state.busy.link = true;
  api("POST", path).then(function(d){
    state.busy.link = false; state.message = "";
    state.link = {who:who, label:label, url:pageUrl() + "#key=" + d.key};
    renderAuth(); renderPeople(); renderSite(); renderNotice();
  }, function(e){ state.busy.link = false; bad(e); });
}

/* ---------- open debts and history ---------- */
function renderOpen(){
  var el = document.getElementById("open"); clear(el);
  if (state.status !== "ready" || !state.team) return;
  var rows = h("div", {class:"rows"}), total = 0, count = 0;
  state.orders.forEach(function(o){
    (o.transfers || []).forEach(function(t, idx){
      if (t.paid) return;
      total += t.amount; count++;
      rows.appendChild(transferRow(o, t, idx, true));
    });
  });
  var card = h("div", {class:"card"},
    h("div", {class:"head"}, h("h2", {text:"Still to pay"}), h("span", {class:"total num", text:tk(total)})));
  card.appendChild(count ? rows : h("p", {class:"empty", text:"Everything is settled."}));
  el.appendChild(card);
}
function renderHistory(){
  var el = document.getElementById("history"); clear(el);
  if (state.status !== "ready" || !state.team) return;
  el.style.display = "flex"; el.style.flexDirection = "column"; el.style.gap = "12px";
  el.appendChild(h("h2", {text:"History"}));
  if (!state.orders.length){ el.appendChild(h("p", {class:"empty", text:"No orders saved yet."})); return; }
  state.orders.forEach(function(o){ el.appendChild(orderCard(o)); });
}

/* ---------- team section ---------- */
function renderPeople(){
  var el = document.getElementById("people"); clear(el);
  if (state.status !== "ready" || !state.team || !state.myMember) return;
  var admin = state.myMember.admin;
  var card = h("div", {class:"card"}, h("h2", {text:"Team: " + state.team.name}));
  if (state.team.invite){
    card.appendChild(linkBox("invite-link", "Invite link for this team", pageUrl() + "#join=" + state.team.invite, "Anyone in the team can share this. Whoever opens it can join, or sign back in as an existing member by tapping their name, so only send it to people you want in the team."));
    if (admin) card.appendChild(h("button", {class:"link", type:"button", style:"align-self:flex-start", text:"Make a new invite link and turn this one off", on:{click:function(){
      if (state.busy.people) return;
      state.busy.people = true;
      api("POST", tp() + "invite").then(function(d){ state.busy.people = false; state.team.invite = d.invite; renderPeople(); }, function(e){ state.busy.people = false; bad(e); });
    }}}));
  }
  var rows = h("div", {class:"rows"});
  state.members.forEach(function(p){
    var mine = p.id === state.myMember.id, confirming = state.confirmPerson === p.id;
    var end = h("div", {class:"end"});
    if (admin){
      if (!mine) end.appendChild(h("button", {class:"small", type:"button", disabled:!!state.busy.link, text:"Sign-in link", on:{click:function(){ makeLink(tp() + "people/" + p.id + "/link", p.id, "Sign-in link for " + p.name); }}}));
      end.appendChild(h("button", {class:"small", type:"button", text:p.admin ? "Remove admin" : "Make admin", on:{click:function(){ peopleCall("PUT", tp() + "people/" + p.id, {admin:!p.admin}); }}}));
      if (!mine) end.appendChild(h("button", {class:"small danger", type:"button", text:confirming ? "Tap again to remove" : "Remove", on:{click:function(){
        if (confirming){ state.confirmPerson = null; peopleCall("DELETE", tp() + "people/" + p.id); }
        else { state.confirmPerson = p.id; renderPeople(); } }}}));
    }
    rows.appendChild(h("div", {class:"row"},
      h("div", {class:"who"}, h("strong", {text:p.name + (mine ? " (you)" : "")}), h("small", {text:p.admin ? "Team admin" : (p.joined ? "Member" : "Not joined yet")})),
      end));
    if (admin && state.link && state.link.who === p.id)
      rows.appendChild(linkBox("member-link", state.link.label, state.link.url, "Send this only to " + p.name + ". It signs them in as themselves, and it replaces any earlier link of theirs."));
  });
  card.appendChild(rows);
  if (admin){
    var name = h("input", {id:"person-new", type:"text", maxlength:"30", placeholder:"Name", autocomplete:"off"});
    var form = h("form", {class:"grid", novalidate:"novalidate"},
      h("label", {for:"person-new"}, "Add someone who hasn't joined", name),
      h("button", {type:"submit", style:"align-self:flex-end", text:"Add"}));
    form.addEventListener("submit", function(e){ e.preventDefault(); peopleCall("POST", tp() + "people", {name:name.value}); });
    card.appendChild(form);
  }
  el.appendChild(card);
}
function peopleCall(method, path, body){
  if (state.busy.people) return;
  state.busy.people = true;
  api(method, path, body).then(function(d){
    state.busy.people = false; state.message = "";
    state.members = d.people; state.people = d.people.map(function(p){ return p.name; });
    var me = d.people.filter(function(p){ return p.id === state.myMember.id; })[0];
    if (me) state.myMember = me;
    renderAll();
    if (state.me.site) loadSite();
  }, function(e){ state.busy.people = false; bad(e); });
}

/* ---------- site admin section ---------- */
function siteCall(method, path, after){
  if (state.busy.siteCall) return;
  state.busy.siteCall = true;
  api(method, path).then(function(d){
    state.busy.siteCall = false; state.message = "";
    if (d.links) state.site = d;
    if (after) after(d); else renderSite();
  }, function(e){ state.busy.siteCall = false; bad(e); });
}
function renderSite(){
  var el = document.getElementById("site"); clear(el);
  if (state.status !== "ready" || !state.me || !state.me.site) return;
  var card = h("div", {class:"card"}, h("h2", {text:"Site admin"}),
    h("p", {class:"sub", text:"Only you see this section. You can see every team's name and members, but not their orders."}));
  if (!state.site){ card.appendChild(h("p", {class:"empty", text:"Loading teams…"})); el.appendChild(card); return; }

  card.appendChild(h("h3", {text:"Create-team links"}));
  card.appendChild(h("p", {class:"sub", text:"Send a link to the person who should run a new team, or open one yourself. The first person to use it names the team and becomes its admin. Each link works once."}));
  state.site.links.forEach(function(code, i){
    var b = linkBox("create-link-" + i, "Create-team link " + (i + 1), pageUrl() + "#create=" + code, null);
    b.appendChild(h("button", {class:"link", type:"button", style:"align-self:flex-start", text:"Delete this link", on:{click:function(){ siteCall("DELETE", "site/create-link/" + code); }}}));
    card.appendChild(b);
  });
  card.appendChild(h("button", {type:"button", style:"align-self:flex-start", text:"New create-team link", on:{click:function(){ siteCall("POST", "site/create-link"); }}}));

  card.appendChild(h("h3", {text:"Teams (" + state.site.teams.length + ")"}));
  if (!state.site.teams.length) card.appendChild(h("p", {class:"empty", text:"No teams yet."}));
  state.site.teams.forEach(function(t){
    var inTeam = state.teams.some(function(x){ return x.id === t.id; });
    var confirming = state.confirmTeam === t.id;
    var rows = h("div", {class:"rows"});
    t.members.forEach(function(p){
      var end = h("div", {class:"end"});
      if (!inTeam) end.appendChild(h("button", {class:"small", type:"button", text:"This is me", on:{click:function(){
        siteCall("POST", "site/teams/" + t.id + "/members/" + p.id + "/claim", function(d){
          setToken(d.token); rememberTeam(d.teamId); clearTeam(); state.status = "loading"; renderAll(); loadMe(); });
      }}}));
      end.appendChild(h("button", {class:"small", type:"button", disabled:!!state.busy.link, text:"Sign-in link", on:{click:function(){ makeLink("site/teams/" + t.id + "/members/" + p.id + "/link", "site:" + p.id, "Sign-in link for " + p.name); }}}));
      rows.appendChild(h("div", {class:"row"},
        h("div", {class:"who"}, h("strong", {text:p.name}), h("small", {text:p.admin ? "Team admin" : (p.joined ? "Member" : "Not joined yet")})), end));
      if (state.link && state.link.who === "site:" + p.id)
        rows.appendChild(linkBox("site-member-link", state.link.label, state.link.url, "Send this only to " + p.name + ". It replaces any earlier link of theirs."));
    });
    card.appendChild(h("div", {class:"block"},
      h("div", {class:"head"}, h("strong", {text:t.name}),
        h("button", {class:"small danger", type:"button", text:confirming ? "Tap again to delete team and its orders" : "Delete team", on:{click:function(){
          if (!confirming){ state.confirmTeam = t.id; renderSite(); return; }
          state.confirmTeam = null;
          siteCall("DELETE", "site/teams/" + t.id, function(){ if (t.id === state.teamId){ rememberTeam(""); clearTeam(); } state.status = "loading"; renderAll(); loadMe(); });
        }}})),
      rows));
  });

  var testBtn = h("button", {type:"button", style:"align-self:flex-start", disabled:!!state.busy.diag, text:state.busy.diag ? "Testing…" : "Test photo reading (Gemini)"});
  testBtn.addEventListener("click", function(){
    if (state.busy.diag) return;
    state.busy.diag = true; state.diag = null; renderSite();
    api("GET", "diag").then(function(d){
      state.busy.diag = false;
      var lines = [];
      if (d.test === "ok") lines.push("The key works. Model " + d.model + " answered a short text question in " + (d.ms / 1000).toFixed(1) + " seconds. Reading a photo takes longer than that.");
      else if (d.test === "timeout") lines.push("Model " + d.model + " did not answer a short text question within 5 seconds. Pick a faster model.");
      else lines.push("Model " + d.model + " returned error " + d.test + "." + (d.detail ? " Gemini says: " + d.detail : ""));
      if (d.fallbacks && d.fallbacks.length) lines.push("If " + d.model + " is slow or busy, photo reading then tries: " + d.fallbacks.join(", ") + ".");
      if (d.models.length) lines.push("Flash models this key can use: " + d.models.join(", ") + ".");
      else if (d.listError) lines.push(d.listError);
      lines.push("To change the order, set GEMINI_MODEL and GEMINI_FALLBACK_MODELS (comma separated) in Netlify and redeploy.");
      state.diag = lines; renderSite();
    }, function(e){ state.busy.diag = false; state.diag = [e.status === 502 || e.status === 504 ? "The test itself timed out on Netlify, so Gemini is answering very slowly for this key." : e.message]; renderSite(); });
  });
  card.appendChild(testBtn);
  if (state.diag){
    var box = h("div", {class:"preview", role:"status"});
    state.diag.forEach(function(t){ box.appendChild(h("span", {text:t})); });
    card.appendChild(box);
  }
  el.appendChild(card);
}

function renderAll(){ renderAuth(); renderNotice(); renderOpen(); renderForm(); renderHistory(); renderPeople(); renderSite(); }

function start(){
  state.token = readToken();
  var hash = readHash();
  renderAll();
  var go = function(){ if (state.token) loadMe(); else { state.status = "auth"; renderAll(); } };
  if (hash && hash.kind === "key"){
    clearHash();
    api("POST", "signin", {key:hash.value}).then(function(d){ setToken(d.token); go(); }, function(e){ state.authError = e.message; go(); });
  } else {
    if (hash){ clearHash(); openEntry(hash.kind, hash.value); }
    go();
  }
  setInterval(function(){ if (state.status === "ready" && !document.hidden) refresh(); }, 45000);
  document.addEventListener("visibilitychange", function(){ if (!document.hidden && state.status === "ready") refresh(); });
}
start();
})();
