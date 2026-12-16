'use strict';
const KEY = 'pos-demo-v3'; // bump when the saved shape or the seed changes; older saves are re-seeded
const $ = s => document.querySelector(s);
let ITEMS = {}; // products by id, rebuilt from S.items by useState()
const CATS = Object.fromEntries(SEED.categories.map(c => [c.id, c]));
const areaOf = it => CATS[it.cat].area;
const money = c => (c < 0 ? '−$' : '$') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = n => n.toLocaleString('en-US');
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
let NOW = null; // the seed replays the day at fixed past times; live use reads the real clock
const now = () => NOW ?? Date.now();
const mins = t => Math.max(0, Math.floor((Date.now() - t) / 60000));
const hhmm = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const sum = (a, f = x => x) => a.reduce((s, x) => s + f(x), 0);
const ST = { nuevo: 'To send', pendiente: 'Pending', preparando: 'Preparing', listo: 'Ready', entregado: 'Served' };
const NEXT = { pendiente: 'preparando', preparando: 'listo', listo: 'entregado' };

// ---------- business rules (pure, checked in test.html) ----------
// A product has one variant ('one', no name) or several sizes. `uses` is what ONE sale takes from its parent stock items:
// { b, ml } pours from the open bottle; { b, whole } takes sealed bottles or counted units.
const vOf = (it, size) => it.variants.find(v => v.k === (size || 'one')) || it.variants[0];
const sized = it => it.variants.length > 1 || !!it.variants[0].name;
const unitCents = (it, size, opts) => Math.round((vOf(it, size).price + sum(opts, o => o[1])) * 100);
const plus = p => '+$' + (Number.isInteger(p) ? p : p.toFixed(2));

const needs = (uses, qty) => uses.map(u => ({ b: u.b, ml: (u.ml || 0) * qty, seal: (u.whole || 0) * qty }));
const needsFor = (it, size, qty) => needs(vOf(it, size).uses, qty);
const needMl = (n, bottles) => n.ml + n.seal * bottles[n.b].ml;
function shortages(bottles, needs) {
  const tot = {};
  needs.forEach(n => { const t = tot[n.b] ||= { ml: 0, seal: 0 }; t.ml += n.ml; t.seal += n.seal; });
  return Object.keys(tot).filter(b => { const x = bottles[b], t = tot[b]; return t.seal > x.stock || t.ml > x.left + (x.stock - t.seal) * x.ml; });
}
// Call only when shortages() is empty. Opens sealed bottles as the open one runs out; returns the ids it opened.
function applyPour(bottles, needs) {
  const opened = [];
  needs.forEach(({ b, ml, seal }) => { const x = bottles[b]; x.stock -= seal; x.left -= ml; while (x.left < 0) { x.stock--; x.left += x.ml; opened.push(b); } });
  return opened;
}
// Exact inverse of applyPour, used when a drink is voided before the bar starts it.
function returnPour(bottles, needs) {
  needs.forEach(({ b, ml, seal }) => { const x = bottles[b]; x.stock += seal; x.left += ml; while (x.left > x.ml) { x.left -= x.ml; x.stock++; } });
}
const bottleTotal = b => b.left + b.stock * b.ml; // units use ml = 1, so their total is the count
const valueOf = (b, ml) => Math.round(ml / b.ml * b.cost * 100); // cents
// How many of this size the stock still allows; null when nothing is tracked
const yieldOf = (bottles, v) => v.uses.length ? Math.max(0, Math.min(...v.uses.map(u => u.whole ? Math.floor(bottles[u.b].stock / u.whole) : Math.floor(bottleTotal(bottles[u.b]) / u.ml)))) : null;
// Split integer cents by weights; the parts always add up to exactly `total`.
function allocate(total, weights) {
  const W = sum(weights);
  if (!W) return weights.map(() => 0);
  const raw = weights.map(w => total * w / W), out = raw.map(Math.floor);
  const rem = total - sum(out);
  raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0]).slice(0, rem).forEach(([, i]) => out[i]++);
  return out;
}
const billUnits = o => o.lines.filter(l => l.status !== 'nuevo').flatMap(l => Array.from({ length: l.qty }, (_, j) => ({ k: l.id + '.' + j, l, c: l.unit })));
const sharers = (b, k) => (b.assign[k] || []).filter(p => p < b.n); // a unit can be shared by several guests
function billParts(o) {
  const b = o.bill, units = billUnits(o), T = sum(units, u => u.c);
  const tip = b.tipCustom != null ? Math.round(b.tipCustom * 100) : Math.round(T * b.tipPct);
  const n = b.mode === 'one' ? 1 : b.n;
  let subs = Array(n).fill(0), unassigned = 0;
  if (b.mode === 'items') units.forEach(u => { const ps = sharers(b, u.k); if (!ps.length) unassigned += u.c; else allocate(u.c, ps.map(() => 1)).forEach((c, i) => subs[ps[i]] += c); });
  else subs = allocate(T, subs.map(() => 1));
  const tips = allocate(tip, b.mode === 'items' ? subs : subs.map(() => 1));
  return { T, tip, units, unassigned, parts: subs.map((s, i) => ({ sub: s, tip: tips[i], total: s + tips[i] })) };
}
const ivaOf = T => T - Math.round(T / (1 + SEED.tax));
const netOf = T => T - ivaOf(T); // margins and pour cost compare costs with sales before tax
const usesCost = (bottles, uses) => uses.map(u => valueOf(bottles[u.b], (u.ml || 0) + (u.whole || 0) * bottles[u.b].ml));
const cashOptions = due => [...new Set([due, ...[500, 1000, 2000, 5000, 10000].map(b => Math.ceil(due / b) * b), Math.floor(due / 10000) * 10000 + 10000])].sort((a, b) => a - b).slice(0, 5); // US bills
const pickCash = (due, k) => { const c = cashOptions(due); return c[Math.min(k, c.length - 1)]; }; // seed: realistic bills a guest hands over

// ---------- state & processes (every change, live or seeded, goes through these) ----------
let S;
const freshUi = () => ({ view: 'salon', table: null, cat: 'entradas', q: '', modal: null, cart: false, pq: '', pcat: 'all', sf: 'all', mvAll: false, rep: 'overview', range: 'today', sort: 'profit' });
let ui = freshUi();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Not saved: this browser is out of space. Remove some uploaded photos.', 'err'); } };
const useState = s => { S = s; S.staff ||= SEED.staff.map((p, c) => ({ ...p, c, photo: '', on: null, archived: false })); S.cups ||= SEED.cups.map(c => ({ ...c, archived: false })); S.cam ||= []; ITEMS = Object.fromEntries(S.items.map(i => [i.id, i])); };
const lineName = l => l.name;
const orderTotal = o => sum(o.lines, l => l.unit * l.qty);
const paidCount = o => o.bill ? Object.keys(o.bill.paid).length : 0;
const locked = o => paidCount(o) > 0; // once a guest has paid, the check can't change
const log = m => S.moves.unshift({ t: now(), ...m });
// ---- bartenders: a name on every drink, spill and count. One tap on the name, no login.
const person = id => S.staff.find(p => p.id === id);
const staffNow = () => S.staff.filter(p => !p.archived).sort((a, b) => !!b.on - !!a.on); // on shift first
const canPour = () => { const on = staffNow().filter(p => p.on); return on.length ? on : staffNow(); }; // nobody started a shift: offer everyone
const nick = p => { const first = x => x.name.split(' ')[0], n = staffNow().some(x => x !== p && first(x) === first(p)) ? p.name : first(p); return n.length > 18 ? n.slice(0, 17) + '…' : n; }; // the full name only when two share the first one
const whoName = id => person(id) ? esc(nick(person(id))) : '';

function mkLine(id, size, names = [], qty = 1, note = '') {
  // The line keeps its own name, price, recipe and cost: editing the product later never changes an order or an old check.
  const it = ITEMS[id], v = vOf(it, size), all = it.groups.flatMap(g => g.options);
  const opts = names.map(n => typeof n === 'string' ? all.find(o => o[0] === n) : n).filter(Boolean).map(o => [...o]);
  return { id: 'L' + (++S.seq), item: id, name: it.name + (v.name ? ' · ' + v.name : ''), size: size || null, opts, qty, note, unit: unitCents(it, size, opts), cat: it.cat, area: areaOf(it),
    uses: v.uses.map(u => ({ ...u })), extra: Math.round((v.extra || 0) * 100), cost: 0, status: 'nuevo', sentAt: null };
}
const openTable = (id, people) => S.orders[id] ||= { table: id, people, openedAt: now(), lines: [], bill: null };
function addLine(o, l) {
  const same = o.lines.find(x => x.status === 'nuevo' && x.item === l.item && x.name === l.name && x.unit === l.unit && x.note === l.note && JSON.stringify(x.uses) === JSON.stringify(l.uses) && JSON.stringify(x.opts) === JSON.stringify(l.opts));
  same ? same.qty += l.qty : o.lines.push(l);
}
function send(o) {
  const fresh = o.lines.filter(l => l.status === 'nuevo');
  if (!fresh.length) return false;
  const short = shortages(S.bottles, fresh.flatMap(l => needs(l.uses, l.qty)));
  if (short.length) return toast('Not enough stock of ' + short.map(b => S.bottles[b].name).join(', '), 'err'), false;
  fresh.forEach(l => {
    l.status = 'pendiente'; l.sentAt = now();
    const cost = usesCost(S.bottles, l.uses), share = allocate(l.unit, cost); // a cocktail's sale is shared between its parents by cost
    l.uses.forEach((u, i) => Object.assign(u, { v: cost[i], c: share[i], form: u.whole ? (S.bottles[u.b].kind === 'unit' ? 'unit' : 'whole') : l.cat === 'destilados' ? 'shot' : 'mixed' }));
    l.cost = sum(cost) + l.extra;
    const nd = needs(l.uses, l.qty), opened = applyPour(S.bottles, nd);
    nd.forEach((n, i) => { const u = l.uses[i]; log({ type: 'pour', l: l.id, b: n.b, ml: -needMl(n, S.bottles), v: u.v * l.qty, c: u.c * l.qty, form: u.form, table: o.table, what: `${l.qty}× ${lineName(l)}` }); });
    opened.forEach(b => log({ type: 'open', l: l.id, b, ml: 0, table: o.table, what: 'Opened a sealed bottle' }));
  });
  return true;
}
// Liquor leaves stock when the order is sent. The name goes on the drink and on its stock movements when a bartender starts it.
function setWho(l, who) { l.by = who; [...S.moves, ...S.voids].forEach(x => { if (x.l === l.id) x.who = who; }); }
function advance(l, who) {
  if (who && l.area === 'bar' && l.status === 'pendiente') setWho(l, who);
  l.status = NEXT[l.status]; if (l.status === 'listo') l.readyAt = now();
}
// Void before the station starts: liquor goes back to stock. After: it was poured, so it's logged as waste.
function voidLine(o, l, qty, reason) {
  if (l.status !== 'nuevo') {
    const nd = needs(l.uses, qty), back = l.status === 'pendiente';
    if (back) returnPour(S.bottles, nd);
    nd.forEach((n, i) => { const u = l.uses[i], ml = needMl(n, S.bottles); log({ type: back ? 'return' : 'waste', l: l.id, who: l.by, b: n.b, ml: back ? ml : 0, wasted: back ? 0 : ml, v: -u.v * qty, c: -u.c * qty, lost: back ? 0 : u.v * qty, form: u.form, table: o.table, what: `${qty}× ${lineName(l)} (void)` }); });
    S.voids.unshift({ t: now(), l: l.id, who: l.by, table: o.table, name: lineName(l), qty, amount: l.unit * qty, lost: back ? 0 : l.cost * qty, reason, area: l.area, status: l.status });
  }
  l.qty -= qty;
  if (l.qty <= 0) o.lines = o.lines.filter(x => x !== l);
}
const openBill = o => o.bill ||= { tipPct: 0.1, tipCustom: null, mode: 'one', n: Math.max(2, o.people), assign: {}, paid: {} };
function payPart(o, i, received) {
  const r = billParts(o), due = r.parts[i].total;
  if (!(received >= due) || o.bill.paid[i]) return null;
  o.bill.paid[i] = { received, change: received - due, amount: due, at: now() };
  const closed = r.parts.every((p, j) => o.bill.paid[j] || !p.total); // a guest with $0 assigned has nothing to pay
  if (closed) { S.history.push(snapshot(o)); delete S.orders[o.table]; }
  return { closed, change: received - due };
}
function moveTable(o, to) { delete S.orders[o.table]; o.table = to; S.orders[to] = o; }
// ---- stock movements that are not sales. `v`/`lost` are cents.
function receive(b, qty = 1, cost = S.bottles[b].cost, who) {
  const x = S.bottles[b], had = bottleTotal(x), got = qty * x.ml;
  x.cost = Math.round((had * x.cost + got * cost) / (had + got) * 100) / 100; // weighted average cost
  x.stock += qty; log({ type: 'receive', b, ml: got, who, what: `Received ${qty} at ${money(Math.round(cost * 100))} each` });
}
function breakStock(b, ml, seal, reason, who) {
  const x = S.bottles[b], nd = [{ b, ml, seal }], amt = needMl(nd[0], S.bottles);
  if (!(amt > 0) || shortages(S.bottles, nd).length) return false;
  applyPour(S.bottles, nd); log({ type: 'break', b, ml: -amt, lost: valueOf(x, amt), who, what: reason });
  return true;
}
// A physical count replaces the calculated stock; the difference stays in the ledger.
function countStock(b, left, stock, who) {
  const x = S.bottles[b], diff = left + stock * x.ml - bottleTotal(x);
  Object.assign(x, { left, stock }); log({ type: 'count', b, ml: diff, lost: -valueOf(x, diff), who, what: diff ? (diff < 0 ? 'Count: less than expected' : 'Count: more than expected') : 'Count: matches' });
  return diff;
}

// Turns the compact menu in data.js into editable products
const menuFromSeed = () => SEED.items.map(it => {
  const extra = p => Math.round(p * (it.unit ? 0 : SEED.otherCost[it.cat] || 0) * 20) / 20;
  return { id: it.id, cat: it.cat, name: it.name, desc: it.desc || '', emoji: it.emoji, photo: it.id, contain: !!it.q[0]?.startsWith('ing:'), hidden: false, groups: structuredClone(it.groups || []),
    variants: !it.sizes ? [{ k: 'one', name: '', label: '', price: it.price, extra: extra(it.price), uses: it.unit ? [{ b: it.unit, whole: 1 }] : [] }]
      : Object.entries(it.sizes).map(([k, price]) => ({ k, name: PREP_SIZES[k][0], label: PREP_SIZES[k][1], price, extra: extra(price),
        uses: Object.entries(it.base).map(([b, ml]) => k === 'botella' ? { b, whole: 1 } : { b, ml: Math.round(ml * PREP_SIZES[k][2] / (it.straight ? 45 : 60)) }) })) };
});

// Demo only: who is behind the bar at that hour, and a count that finds `ml` less than expected
const rota = table => new Date(now()).getHours() < 17 ? 'ana' : +table.slice(1) % 2 ? 'luis' : 'sofia';
const countShort = (b, ml, who) => { const x = S.bottles[b], t = bottleTotal(x) - ml; countStock(b, t % x.ml, Math.floor(t / x.ml), who); };
// Six earlier days of checks for the reports, sold through the same functions as live orders. Same numbers every time (fixed random seed).
function pastWeek(t0, start) {
  let r = 7; const rnd = () => { r = r + 0x6D2B79F5 | 0; let t = Math.imul(r ^ r >>> 15, 1 | r); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const pick = a => a[Math.floor(rnd() * a.length)], MIN = 60000;
  const line = (cat, qty) => {
    const it = pick(S.items.filter(i => i.cat === cat)), x = rnd();
    const k = !sized(it) ? null : cat === 'destilados' ? (x < .7 ? 'shot' : x < .95 ? 'doble' : 'botella') : x < .75 ? 'copa' : x < .93 || it.variants.length < 3 ? 'doble' : 'jarra';
    return mkLine(it.id, k, it.groups.flatMap(g => g.min || rnd() < .3 ? [pick(g.options)] : []), k === 'botella' || k === 'jarra' ? 1 : qty);
  };
  for (let d = 6; d >= 1; d--) {
    const base = new Date(t0); base.setHours(0, 0, 0, 0); base.setDate(base.getDate() - d);
    for (let i = [12, 8, 8, 9, 11, 15, 16][base.getDay()]; i > 0; i--) {
      const open = +base + (pick([12, 13, 13, 14, 17, 18, 18, 19, 19, 20]) * 60 + Math.floor(rnd() * 60)) * MIN, close = open + (45 + Math.floor(rnd() * 50)) * MIN;
      if (close >= start) continue;
      const people = 1 + Math.floor(rnd() * 5), table = people === 1 ? 'B' + (1 + Math.floor(rnd() * 6)) : 'M' + (1 + Math.floor(rnd() * 12));
      NOW = open; const o = openTable(table, people);
      if (people > 1 && rnd() < .6) addLine(o, line('entradas', 1));
      for (let left = people; left > 0;) { const q = Math.min(left, 1 + Math.floor(rnd() * 2)); addLine(o, line('fuertes', q)); left -= q; }
      for (let left = people; left > 0;) { const q = Math.min(left, 1 + Math.floor(rnd() * 2)); addLine(o, line(pick(['cocteles', 'cocteles', 'destilados', 'cervezas', 'cervezas', 'sinalcohol']), q)); left -= q; }
      if (rnd() < .4) addLine(o, line('postres', Math.ceil(people / 2)));
      NOW = open + 8 * MIN; send(o);
      const spoil = rnd() < .06 && o.lines.length > 2;
      const who = rota(table); o.lines.forEach(l => advance(l, who)); if (spoil) voidLine(o, o.lines[o.lines.length - 1], 1, pick(['Quality issue', 'Took too long', 'Wrong item']));
      o.lines.forEach(l => { while (l.status !== 'entregado') advance(l); });
      NOW = close; openBill(o); Object.assign(o.bill, { tipPct: pick([.1, .15, .15, .2]), mode: people > 2 && rnd() < .5 ? 'equal' : 'one', n: Math.max(2, people) });
      billParts(o).parts.forEach((p, j) => payPart(o, j, pickCash(p.total, 1)));
    }
    if (d === 4) { NOW = +base + 17 * 60 * MIN; breakStock('u_lager', 0, 2, 'Broken in the cooler'); breakStock('ginebra', 90, 0, 'Spilled behind the bar', 'sofia'); }
    if (d === 2) { NOW = +base + 11 * 60 * MIN; countShort('whisky', 35, 'ana'); }
  }
}

function seed() {
  const t0 = Date.now(), at = m => (NOW = t0 - m * 60000);
  const start = Math.min(new Date(t0).setHours(0, 0, 0, 0), t0 - 570 * 60000); // "today" also covers the replayed day when the demo opens early
  const begin = (total, folio) => {
    const stock = SEED.bottles.map(b => { const ml = b.ml || 1, t = total(b, ml); return { id: b.id, kind: b.kind || 'bottle', name: b.name, ml, left: t % ml, stock: Math.floor(t / ml), min: b.min, cost: b.cost, color: b.color || '#d9a15b', archived: false }; });
    useState({ v: 5, day: new Date(t0).toDateString(), start, seq: 0, folio, orders: {}, history: [], moves: [], voids: [], items: menuFromSeed(), bottles: Object.fromEntries(stock.map(b => [b.id, b])) });
    S.opening = Object.fromEntries(stock.map(b => [b.id, { left: b.left, stock: b.stock }]));
  };
  // Run the past week once to learn what it uses, then again with the opening stock and delivery that end on today's starting levels.
  const full = ml => 9999 * ml, target = (b, ml) => (b.left || 0) + b.stock * ml;
  begin((b, ml) => full(ml), 0); pastWeek(t0, start);
  const used = Object.fromEntries(Object.values(S.bottles).map(b => [b.id, full(b.ml) - bottleTotal(b)]));
  begin((b, ml) => target(b, ml) + used[b.id] % ml, 1040 - S.history.length);
  NOW = new Date(t0).setHours(9, 0, 0, 0) - 6 * 864e5;
  Object.values(S.bottles).forEach(b => { const n = Math.floor(used[b.id] / b.ml); if (n) receive(b.id, n, undefined, 'ana'); });
  pastWeek(t0, start);

  // a table's rounds: [minutes ago, status reached, [item, size, add-ons, qty]...]
  const round = (o, m, status, lines, who) => {
    at(m); lines.forEach(([id, size, opts, qty]) => addLine(o, mkLine(id, size, opts, qty))); send(o);
    o.lines.filter(l => l.sentAt === NOW).forEach(l => { while (l.status !== status) advance(l, who); });
  };
  // Sofia opened the bar and has left; Ana and Luis are on shift now
  at(560); receive('ron', 2, undefined, 'sofia');
  person('ana').on = at(345); person('luis').on = at(255);

  // closed checks earlier today, replayed through the same order → send → pour → bill → cash flow as live use
  [['M3', 4, 420, 340, [['ribeye', null, ['Medium', 'French fries'], 2], ['margarita', 'jarra', ['Classic', 'Salt'], 1], ['pay', null, [], 2]], 0.15, 'equal', 2, 'sofia'],
   ['M1', 2, 385, 335, [['pasta', null, ['Chicken'], 1], ['limonada', null, ['Still'], 1]], 0.10, 'one', 1, 'sofia'],
   ['B1', 1, 330, 265, [['d_tequila', 'botella', [], 1], ['refresco', null, ['Grapefruit'], 4]], 0.10, 'one', 1, 'ana'],
   ['M6', 4, 300, 215, [['hamburguesa', null, ['Well done', 'Rice'], 3], ['clara', null, ['Plain'], 4], ['mojito', 'copa', ['Classic'], 3], ['pastel', null, [], 1]], 0.15, 'equal', 4, 'ana'],
   ['M10', 2, 240, 165, [['salmon', null, ['Green salad', 'Lemon butter'], 1], ['gintonic', 'doble', ['Rosemary & grapefruit'], 2], ['guacamole', null, ['Mild'], 1]], 0.20, 'items', 2, 'luis']]
    .forEach(([table, people, open, close, lines, tipPct, mode, n, who]) => {
      at(open); const o = openTable(table, people);
      if (table === 'M6') { // one mojito voided before the bar started it: its rum goes back to the bottle
        round(o, open - 2, 'pendiente', lines);
        at(open - 3); voidLine(o, o.lines.find(x => x.item === 'mojito'), 1, 'Guest changed mind');
        o.lines.forEach(l => { while (l.status !== 'entregado') advance(l, who); });
      } else round(o, open - 2, 'entregado', lines, who);
      at(close + 3); openBill(o); Object.assign(o.bill, { tipPct, mode, n });
      if (mode === 'items') billUnits(o).forEach((u, i) => o.bill.assign[u.k] = u.l.item === 'guacamole' ? [0, 1] : [i % 2]);
      billParts(o).parts.forEach((p, i) => { at(close - i); payPart(o, i, pickCash(p.total, i % 2 ? 2 : 1)); });
    });

  at(150); breakStock('ron', 45, 0, 'Spilled', 'luis');
  at(110); countShort('ginebra', 45, 'ana');

  // tables still open right now, at every stage of service
  at(38); let o = openTable('M2', 4);
  round(o, 34, 'entregado', [['hamburguesa', null, ['Medium', 'French fries', 'Extra bacon'], 2], ['margarita', 'copa', ['Mango', 'Chamoy & tajín'], 2]], 'ana');
  round(o, 9, 'listo', [['pastel', null, ['Vanilla ice cream'], 1]]);
  at(14); o = openTable('M4', 2);
  round(o, 13, 'entregado', [['clara', null, ['Michelada'], 2]], 'luis');
  round(o, 12, 'preparando', [['ribeye', null, ['Medium well', 'Mashed potatoes', 'Mushrooms'], 1]]);
  round(o, 11, 'listo', [['ensalada', null, ['Shrimp', 'Caesar'], 1]]);
  round(o, 3, 'pendiente', [['gintonic', 'copa', ['Cucumber'], 1]]);
  at(72); o = openTable('M7', 6);
  round(o, 66, 'entregado', [['tacos', null, ['Corn', 'Green', 'Habanero'], 2], ['paloma', 'jarra', [], 1], ['refresco', null, ['Cola'], 2]], 'ana');
  round(o, 58, 'entregado', [['enchiladas', null, ['Mole', 'Rice', 'Beans'], 3]]);
  round(o, 20, 'entregado', [['cheesecake', null, [], 2]]);
  at(6); openBill(o); Object.assign(o.bill, { tipPct: 0.15, mode: 'equal', n: 3 });
  at(4); payPart(o, 0, pickCash(billParts(o).parts[0].total, 2)); // guest 1 already paid: a check mid-payment
  at(4); o = openTable('M9', 3);
  round(o, 2, 'pendiente', [['guacamole', null, ['Pork rinds', 'Medium'], 1], ['salmon', null, ['Rice', 'Mango habanero'], 1], ['limonada', null, ['Sparkling'], 3]]);
  at(22); o = openTable('B2', 1);
  round(o, 6, 'preparando', [['mojito', 'doble', ['Passion fruit'], 1]], 'luis');
  round(o, 1, 'pendiente', [['d_mezcal', 'shot', [], 2]]);
  at(30); o = openTable('B5', 1);
  round(o, 28, 'entregado', [['d_whisky', 'doble', [], 1]], 'ana');
  round(o, 4, 'listo', [['oldfashioned', 'copa', [], 1]], 'ana');
  NOW = null;
  S.moves.sort((a, b) => b.t - a.t); S.voids.sort((a, b) => b.t - a.t); S.history.sort((a, b) => a.at - b.at);
  filmWeek();
  return S;
}

// Opening + received − poured + returned − broken ± counted must equal what is on the shelf. Shown per bottle as proof the ledger is consistent.
function reconcile(b) {
  const o = S.opening[b.id], mv = S.moves.filter(m => m.b === b.id), by = t => sum(mv.filter(m => m.type === t), m => m.ml);
  const r = { opening: o.left + o.stock * b.ml, received: by('receive'), poured: -by('pour') || 0, returned: by('return'), broken: -by('break') || 0, counted: by('count'), wasted: sum(mv, m => m.wasted || 0), now: bottleTotal(b) };
  r.ok = r.opening + r.received - r.poured + r.returned - r.broken + r.counted === r.now;
  return r;
}

// ---------- ticket ----------
function snapshot(o) {
  const r = billParts(o);
  return { folio: ++S.folio, table: o.table, people: o.people, at: now(), mode: o.bill.mode, tipPct: o.bill.tipCustom != null ? null : o.bill.tipPct, unassigned: r.unassigned,
    lines: o.lines.filter(l => l.status !== 'nuevo').map(l => ({ id: l.id, name: lineName(l), item: l.item, cat: l.cat, area: l.area, cost: l.cost, qty: l.qty, unit: l.unit, opts: l.opts, note: l.note, by: l.by, sentAt: l.sentAt })),
    T: r.T, tip: r.tip, parts: r.parts.map((p, i) => ({ ...p, ...(o.bill.paid[i] || {}) })) };
}
const preview = o => { const f = S.folio, t = snapshot(o); S.folio = f; t.at = Date.now(); return t; };
function ticketHTML(t) {
  const d = new Date(t.at), modes = { one: 'Single check', equal: `Split equally (${t.parts.length})`, items: `Split by items (${t.parts.length})` };
  const row = (a, b, cls = '') => `<div class="p-row ${cls}"><span>${a}</span><span>${b}</span></div>`;
  return `<div class="paper">
    <div class="p-head"><div class="p-logo">CASA AGAVE</div><div>Kitchen &amp; Bar</div><div class="muted">Guest check</div></div>
    ${row(`Check #${String(t.folio).padStart(5, '0')}`, `Table ${t.table}`)}${row(d.toLocaleDateString('en-US'), `${hhmm(t.at)} · ${t.people} guests`)}
    <hr>${t.lines.map(l => row(`${l.qty} ${esc(l.name)}`, money(l.unit * l.qty)) +
      (l.opts.length || l.note ? `<div class="p-sub">${l.opts.map(o => esc(o[0]) + (o[1] ? ` (${plus(o[1])})` : '')).join(' · ')}${l.note ? ' · “' + esc(l.note) + '”' : ''}</div>` : '')).join('')}
    <hr>${row('Subtotal', money(t.T - ivaOf(t.T)))}${row(`Tax ${SEED.tax * 100}% (incl.)`, money(ivaOf(t.T)))}${row('Food &amp; drinks', money(t.T))}
    ${row(`Tip${t.tipPct != null ? ' ' + Math.round(t.tipPct * 100) + '%' : ''}`, money(t.tip))}${row('TOTAL', money(t.T + t.tip), 'p-total')}
    <hr><div class="p-sub">${modes[t.mode]} · Cash payment</div>
    ${t.parts.map((p, i) => row(t.parts.length > 1 ? 'Guest ' + (i + 1) : 'Check', money(p.total)) +
      (p.received != null ? `<div class="p-sub">Cash ${money(p.received)} · Change ${money(p.change)}</div>` : '')).join('')}
    ${t.unassigned ? row('Not assigned yet', money(t.unassigned)) : ''}
    <hr><div class="p-foot">Thank you for your visit!<br>Tip included only with your approval</div></div>`;
}
function printTicket(t) { $('#print').innerHTML = ticketHTML(t); window.print(); }

// ---------- views ----------
// Photos: a file in img/, or one uploaded in Products (kept in localStorage, photo id starts with "@")
const photoSrc = it => !it.photo ? '' : it.photo[0] === '@' ? localStorage.getItem('pos-img-' + it.photo) || '' : `img/${it.photo}.jpg`;
const img = (it, src = photoSrc(it)) => `<div class="ph ${it.contain && src ? 'contain' : ''}"><span>${esc(it.emoji)}</span>${src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>`;
const amount = (b, ml) => b.kind === 'unit' ? `${num(ml)} ${Math.abs(ml) === 1 ? 'unit' : 'units'}` : `${num(ml)} ml`;
const tableState = t => { const o = S.orders[t]; return !o ? 'libre' : o.bill ? 'cuenta' : o.lines.some(l => l.status === 'listo') ? 'listo' : 'ocupada'; };
const STATE_LABEL = { libre: 'Free', ocupada: 'Occupied', listo: 'Ready to serve', cuenta: 'Paying' };
const activeLines = a => Object.values(S.orders).flatMap(o => o.lines.filter(l => l.area === a && ['pendiente', 'preparando', 'listo'].includes(l.status)).map(l => ({ o, l })));
const stockList = () => Object.values(S.bottles).filter(b => !b.archived);
const lowBottles = () => stockList().filter(b => bottleTotal(b) < b.min * b.ml);
const stepper = (a, val, extra = '', dis = false) => `<button data-a="${a}" data-d="-1" ${extra} aria-label="Less" ${dis ? 'disabled' : ''}>−</button><span>${val}</span><button data-a="${a}" data-d="1" ${extra} aria-label="More" ${dis ? 'disabled' : ''}>+</button>`;

function bottleSVG(b, size = 'big') {
  const pct = b.left / b.ml, top = 136 - pct * 112, id = 'c' + b.id + size;
  const shape = 'M25 3h10v24c0 7 15 12 15 27v76a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V54c0-15 15-20 15-27z';
  return `<svg viewBox="0 0 60 140" class="bsvg ${size}" role="img" aria-label="${Math.round(pct * 100)}% left"><defs><clipPath id="${id}"><path d="${shape}"/></clipPath></defs>
    <g clip-path="url(#${id})"><rect width="60" height="140" fill="currentColor" fill-opacity=".05"/><rect y="${top}" width="60" height="${140 - top}" fill="${b.color}" opacity=".9"/><rect y="${top}" width="60" height="2" fill="#fff" opacity=".5"/></g>
    <path d="${shape}" fill="none" stroke="currentColor" stroke-opacity=".4" stroke-width="2"/><rect x="23" y="0" width="14" height="7" rx="2" fill="#8a6a45"/></svg>`;
}
const sealedRow = b => `<span class="sealed">${Array.from({ length: Math.min(b.stock, 8) }, () => bottleSVG({ ...b, left: b.ml }, 'mini')).join('')}${b.stock > 8 ? `<small>+${b.stock - 8}</small>` : ''}<small class="muted">${b.stock ? b.stock + ' sealed' : 'none sealed'}</small></span>`;

function nav() {
  const k = activeLines('cocina').filter(x => x.l.status !== 'listo').length, b = activeLines('bar').filter(x => x.l.status !== 'listo').length, low = lowBottles().length;
  const L = [['salon', '🪑', 'Floor'], ['cocina', '👨‍🍳', 'Kitchen', k], ['bar', '🍸', 'Bar', b], ['camera', '📷', 'Camera', camAlerts()], ['bartenders', '🤵', 'Bartenders'], ['cups', '🥄', 'Cups'], ['productos', '🍽️', 'Products'], ['botellas', '🍾', 'Inventory', low], ['resumen', '📊', 'Reports']];
  return `<div class="brand">🌵<small>Casa Agave</small></div>
    ${L.map(([v, ic, t, n]) => `<button class="nv ${ui.view === v || (v === 'salon' && ['orden', 'cobro'].includes(ui.view)) ? 'on' : ''}" data-a="go" data-v="${v}"><span>${ic}</span>${t}${n ? `<i>${n}</i>` : ''}</button>`).join('')}
    <div class="grow"></div><button class="nv small" data-a="reset" title="Start a fresh demo day"><span>↺</span>Reset</button>`;
}
const staleBanner = () => S.day !== new Date().toDateString()
  ? `<div class="banner">🕓 This demo data started on ${esc(S.day)}, so open tables show long times. <button class="btn small primary" data-a="reset">Start a fresh day</button></div>` : '';

function salon() {
  const st = SEED.tables.map(t => tableState(t.id)), c = s => st.filter(x => x === s).length;
  const open = Object.values(S.orders);
  const tile = t => {
    const s = tableState(t.id), o = S.orders[t.id], ready = o ? o.lines.filter(l => l.status === 'listo').length : 0;
    const hint = !o ? `${t.seats} seat${t.seats > 1 ? 's' : ''}` : o.bill ? `${paidCount(o)}/${billParts(o).parts.filter(p => p.total).length} paid` : ready ? `${ready} to serve` : `${o.lines.filter(l => ['pendiente', 'preparando'].includes(l.status)).length} in progress`;
    return `<button class="table t-${s} ${t.area === 'Bar' ? 'stool' : ''}" data-a="table" data-t="${t.id}">
      <div class="t-top"><b>${t.id}</b><span class="t-state">${STATE_LABEL[s]}</span></div>
      <div class="t-hint">${hint}</div>
      <div class="t-foot">${o ? `<span>👥 ${o.people}</span><span>⏱ ${mins(o.openedAt)}′</span><b>${money(orderTotal(o))}</b>` : '<span class="muted">Tap to open</span>'}</div></button>`;
  };
  return `<header class="top"><div><h1>Floor</h1><p class="muted">${hhmm(Date.now())} · ${open.length} open checks · ${money(sum(open, orderTotal))} on tables</p></div>
    <div class="kpis"><span class="pill">Free ${c('libre')}</span><span class="pill amber">Occupied ${c('ocupada')}</span><span class="pill green">Ready to serve ${c('listo')}</span><span class="pill violet">Paying ${c('cuenta')}</span></div></header>
    <h3 class="sec">Dining room</h3><div class="tables">${SEED.tables.filter(t => t.area === 'Dining').map(tile).join('')}</div>
    <h3 class="sec">Bar</h3><div class="tables">${SEED.tables.filter(t => t.area === 'Bar').map(tile).join('')}</div>`;
}

const canSell = it => it.variants.some(v => !shortages(S.bottles, needs(v.uses, 1)).length);
const fromPrice = it => Math.min(...it.variants.map(v => v.price));
function grid() {
  const q = ui.q.trim().toLowerCase();
  const list = S.items.filter(it => !it.hidden && (q ? it.name.toLowerCase().includes(q) : it.cat === ui.cat));
  return list.map(it => { const ok = canSell(it); return `<button class="card ${ok ? '' : 'off'}" data-a="item" data-i="${it.id}" ${ok ? '' : 'disabled'}>
    ${img(it)}${ok ? '' : '<span class="soldout">Out of stock</span>'}
    <div class="c-body"><b>${esc(it.name)}</b><span class="c-meta"><span>${it.variants.length > 1 ? 'from ' : ''}${money(Math.round(fromPrice(it) * 100))}</span>${it.variants.length > 1 ? `<span class="tag">${it.variants.length} sizes</span>` : it.groups.length ? '<span class="tag">Add-ons</span>' : ''}</span></div></button>`; }).join('') || '<p class="muted pad">No results</p>';
}
function lineRow(l, o) {
  const edit = l.status === 'nuevo', lock = locked(o);
  return `<div class="line">
    <div class="l-main"><b>${edit ? '' : l.qty + '× '}${esc(lineName(l))}</b>
      ${l.opts.length ? `<small>${l.opts.map(x => esc(x[0]) + (x[1] ? ' ' + plus(x[1]) : '')).join(' · ')}</small>` : ''}${l.note ? `<small class="note">“${esc(l.note)}”</small>` : ''}
      ${edit ? `<div class="qty">${stepper('lqty', l.qty, `data-l="${l.id}"`)}<button class="link" data-a="lqty" data-l="${l.id}" data-d="-999">Remove</button></div>`
        : `<div class="l-st"><span class="st st-${l.status}">${l.area === 'bar' ? '🍸' : '🍳'} ${ST[l.status]}${l.by ? ' · ' + whoName(l.by) : ''}${l.status === 'entregado' ? '' : ' · ' + mins(l.sentAt) + '′'}</span>
           ${l.status === 'listo' ? `<button class="btn tiny green" data-a="deliver" data-l="${l.id}">Serve</button>` : ''}
           ${l.status !== 'entregado' && !lock ? `<button class="link" data-a="voidAsk" data-l="${l.id}">Void</button>` : ''}</div>`}</div>
    <span class="l-price">${money(l.unit * l.qty)}</span></div>`;
}
function orden() {
  const o = S.orders[ui.table], fresh = o.lines.filter(l => l.status === 'nuevo'), sent = o.lines.filter(l => l.status !== 'nuevo'), lock = locked(o);
  const nFresh = sum(fresh, l => l.qty);
  return `<div class="order ${ui.cart ? 'cart-open' : ''}">
    <section class="menu">
      <header class="top"><div class="row wrap"><button class="btn ghost" data-a="go" data-v="salon">← Floor</button><h1>Table ${o.table}</h1>
        <div class="qty big">👥${stepper('people', o.people)}</div><button class="btn small" data-a="moveAsk" title="Move this check to another table">⇄ Move</button></div>
        <input class="search" id="q" placeholder="Search dishes or drinks…" value="${esc(ui.q)}" aria-label="Search the menu"></header>
      ${lock ? `<div class="banner">🔒 Payment in progress (${paidCount(o)} paid). The check is locked until every guest pays. <button class="btn small" data-a="bill">Go to payment</button></div>` : ''}
      <div class="cats">${SEED.categories.map(c => `<button class="cat ${ui.cat === c.id && !ui.q ? 'on' : ''} ${c.area}" data-a="cat" data-c="${c.id}">${c.emoji} ${c.name}</button>`).join('')}</div>
      <div class="grid ${lock ? 'locked' : ''}" id="grid">${grid()}</div></section>
    <aside class="cart">
      <button class="cart-peek" data-a="cart"><span>🧾 ${o.lines.length ? `${sum(o.lines, l => l.qty)} items${nFresh ? ` · <b>${nFresh} to send</b>` : ''}` : 'Empty order'}</span><span>${ui.cart ? 'Hide ▾' : 'View ▴'}</span></button>
      <h2>Order <small class="muted">open ${mins(o.openedAt)} min</small></h2>
      <div class="lines">
        ${fresh.length ? `<h4>To send</h4>${fresh.map(l => lineRow(l, o)).join('')}` : ''}
        ${sent.length ? `<h4>Sent</h4>${sent.map(l => lineRow(l, o)).join('')}` : ''}
        ${o.lines.length ? '' : '<div class="empty">🍽️<p>Add dishes and drinks from the menu</p></div>'}
      </div>
      <div class="c-foot"><div class="sum"><span>Total</span><b>${money(orderTotal(o))}</b></div>
        <button class="btn primary" data-a="send" ${nFresh ? '' : 'disabled'}>Send to kitchen / bar ${nFresh ? `(${nFresh})` : ''}</button>
        <button class="btn" data-a="bill" ${sent.length ? '' : 'disabled'}>🧾 ${o.bill ? 'Continue payment' : 'Check &amp; payment'}</button></div></aside></div>`;
}

function kds(area) {
  const items = activeLines(area), cols = ['pendiente', 'preparando', 'listo'], bar = area === 'bar', crew = bar ? canPour() : [], on = crew.filter(p => p.on);
  const allDay = {};
  items.filter(x => x.l.status !== 'listo').forEach(x => allDay[lineName(x.l)] = (allDay[lineName(x.l)] || 0) + x.l.qty);
  const card = st => {
    const group = {}; // one card per table, and per bartender once someone starts it
    items.filter(x => x.l.status === st).forEach(x => (group[x.o.table + '|' + (x.l.by || '')] ||= []).push(x.l));
    return Object.entries(group).map(([k, ls]) => { const [t, by] = k.split('|'), m = mins(Math.min(...ls.map(l => l.sentAt)));
      const all = (text, cls, who = '') => `<button class="btn small ${cls}" data-a="advAll" data-t="${t}" data-st="${st}" data-ar="${area}" data-by="${by}" data-w="${who}">${text}</button>`;
      return `<div class="kcard ${m >= 20 ? 'late' : m >= 10 ? 'warn' : ''}">
      <div class="k-head"><b>${t}</b>${crew.length && st !== 'pendiente' ? `<button class="tag" data-a="whoAsk" data-t="${t}" data-ls="${ls.map(l => l.id)}" title="Change who made it">🤵 ${whoName(by) || 'Add name'}</button>` : ''}<span class="timer">⏱ ${m} min</span></div>
      ${ls.map(l => `<button class="k-line" data-a="adv" data-t="${t}" data-l="${l.id}" title="Move forward"><b>${l.qty}×</b><div>${esc(lineName(l))}${l.opts.length ? `<small>${l.opts.map(x => esc(x[0])).join(' · ')}</small>` : ''}${l.note ? `<small class="note">“${esc(l.note)}”</small>` : ''}</div></button>`).join('')}
      ${st === 'pendiente' && crew.length ? `<div class="k-who"><small>Start as</small>${crew.map(p => all(`<span class="vh">Start as </span>${esc(nick(p))}`, 'primary', p.id)).join('')}</div>`
        : all(st === 'pendiente' ? 'Start all →' : st === 'preparando' ? 'Mark ready →' : '✓ Served to table', st === 'listo' ? 'green' : 'primary')}</div>`; }).join('') || '<p class="muted pad">Nothing here</p>';
  };
  return `<header class="top"><div><h1>${bar ? '🍸 Bar' : '👨‍🍳 Kitchen'}</h1><p class="muted">${crew.length ? 'Tap your name to start a drink' : 'Tap an item to move it forward'} · servers deliver what is ready</p></div>
      ${bar ? `<button class="btn small shift" data-a="go" data-v="bartenders">🤵 ${on.length ? 'On shift: ' + on.map(p => esc(nick(p))).join(', ') : 'Nobody on shift'}</button>` : ''}</header>
    ${Object.keys(allDay).length ? `<div class="allday"><b>To make</b>${Object.entries(allDay).map(([n, q]) => `<span class="tag">${q}× ${esc(n)}</span>`).join('')}</div>` : ''}
    <div class="kanban">${cols.map(c => `<div class="kcol"><h3><span class="st st-${c}">${ST[c]}</span><span class="muted">${sum(items.filter(x => x.l.status === c), x => x.l.qty)}</span></h3>${card(c)}</div>`).join('')}</div>`;
}

function cobro() {
  const o = S.orders[ui.table], b = o.bill, r = billParts(o), lock = locked(o);
  const fresh = o.lines.filter(l => l.status === 'nuevo');
  const due = r.parts.filter(p => p.total), paidAmt = sum(Object.values(b.paid), p => p.amount), totalDue = r.T + r.tip;
  const tipBtn = (p, t) => `<button class="chip ${b.tipCustom == null && b.tipPct === p ? 'on' : ''}" data-a="tip" data-p="${p}" ${lock ? 'disabled' : ''}>${t}</button>`;
  const blocked = fresh.length || (b.mode === 'items' && r.unassigned);
  return `<div class="order cobro">
    <section class="menu"><header class="top"><div class="row wrap"><button class="btn ghost" data-a="go" data-v="orden">← Order</button><h1>Payment · Table ${o.table}</h1></div>
      ${!lock ? '<button class="btn ghost" data-a="unbill">Cancel payment</button>' : ''}</header>
      ${fresh.length ? `<div class="banner">⚠ ${sum(fresh, l => l.qty)} item(s) haven't been sent. Send or remove them before collecting. <button class="btn small primary" data-a="sendBill">Send now</button><button class="btn small" data-a="dropFresh">Remove</button></div>` : ''}
      <div class="progress"><div><b>${money(paidAmt)}</b> of ${money(totalDue)} paid</div><span>${paidCount(o)} of ${due.length} ${due.length === 1 ? 'payment' : 'payments'}</span><div class="meter"><i style="width:${totalDue ? paidAmt / totalDue * 100 : 0}%"></i></div></div>
      ${lock ? '<p class="muted small-note">🔒 Tip and split are locked because a guest already paid.</p>' : ''}
      <div class="panel"><h3>Tip</h3><div class="chips">${tipBtn(0, 'No tip')}${tipBtn(0.1, '10%')}${tipBtn(0.15, '15%')}${tipBtn(0.2, '20%')}
        <label class="chip ${b.tipCustom != null ? 'on' : ''}">Other $<input type="number" min="0" step="1" id="tipc" value="${b.tipCustom ?? ''}" ${lock ? 'disabled' : ''} aria-label="Custom tip amount"></label></div></div>
      <div class="panel"><h3>Split check</h3><div class="chips">
        ${[['one', '🧾 Single check'], ['equal', '➗ Split equally'], ['items', '🍽️ Split by items']].map(([m, t]) => `<button class="chip ${b.mode === m ? 'on' : ''}" data-a="mode" data-m="${m}" ${lock ? 'disabled' : ''}>${t}</button>`).join('')}
        ${b.mode !== 'one' ? `<div class="qty big">Guests${stepper('n', b.n, '', lock)}</div>` : ''}</div>
        ${b.mode === 'items' ? `<p class="muted small-note">Tap one guest per item, or several to share it (the price is split between them).</p><div class="assign">${r.units.map(u => { const ps = sharers(b, u.k); return `<div class="a-row"><span>${esc(lineName(u.l))} <small class="muted">${money(u.c)}${ps.length > 1 ? ` · shared ÷${ps.length}` : ''}</small></span>
          <div class="chips">${Array.from({ length: b.n }, (_, p) => `<button class="chip p${p % 6} ${ps.includes(p) ? 'on' : ''}" data-a="assign" data-k="${u.k}" data-p="${p}" ${lock ? 'disabled' : ''}>G${p + 1}</button>`).join('')}<button class="chip" data-a="assign" data-k="${u.k}" data-p="all" ${lock ? 'disabled' : ''}>All</button></div></div>`; }).join('')}
          ${r.unassigned ? `<p class="pill amber">Left to assign ${money(r.unassigned)}</p>` : '<p class="pill green">All assigned ✓</p>'}</div>` : ''}</div>
      <div class="panel"><h3>Cash payments</h3><div class="parts">${r.parts.map((p, i) => { const pd = b.paid[i]; return `<div class="part ${pd ? 'paid' : ''} p${i % 6}">
        <div><b>${r.parts.length > 1 ? 'Guest ' + (i + 1) : 'Full check'}</b><small class="muted">Items ${money(p.sub)} + tip ${money(p.tip)}</small></div>
        <b class="amt">${money(p.total)}</b>
        ${pd ? `<span class="pill green">✓ Paid · change ${money(pd.change)}</span>` : !p.total ? '<span class="pill">Nothing assigned</span>' : `<button class="btn primary" data-a="pay" data-i="${i}" ${blocked ? 'disabled' : ''}>💵 Collect</button>`}</div>`; }).join('')}</div></div></section>
    <aside class="cart ticket-side"><div class="t-actions"><h2>Ticket</h2><button class="btn small" data-a="print">🖨️ Print</button></div>${ticketHTML(preview(o))}</aside></div>`;
}

function modal() {
  const m = ui.modal;
  if (!m) return '';
  if (MODALS[m.type]) return MODALS[m.type](m);
  const o = S.orders[ui.table];
  if (m.type === 'item') {
    const it = ITEMS[m.item], sel = (g, i) => m.sel.includes(g + ':' + i);
    const opts = it.groups.flatMap((g, gi) => g.options.filter((_, oi) => sel(gi, oi)));
    const unit = unitCents(it, m.size, opts);
    return `<div class="sheet item-modal" role="dialog" aria-label="${esc(it.name)}"><button class="x" data-a="close" aria-label="Close">✕</button>
      <div class="im-img">${img(it)}</div>
      <div class="im-body"><h2>${esc(it.name)}</h2>${it.desc ? `<p class="muted">${esc(it.desc)}</p>` : ''}
        ${sized(it) ? `<h4>Size</h4><div class="sizes">${it.variants.map(v => { const s = v.k, ok = !shortages(S.bottles, needs(v.uses, m.qty)).length; return `<button class="size ${m.size === s ? 'on' : ''}" data-a="msize" data-s="${s}" ${ok ? '' : 'disabled'}><b>${esc(v.name)}</b><small>${esc([v.label, v.uses.map(u => u.whole ? (S.bottles[u.b].kind === 'unit' ? '' : 'sealed') : u.ml + ' ml').filter(Boolean).join(' + ')].filter(Boolean).join(' · '))}</small><span>${money(Math.round(v.price * 100))}</span>${ok ? '' : '<em>Sold out</em>'}</button>`; }).join('')}</div>` : ''}
        ${it.groups.map((g, gi) => `<h4>${esc(g.name)} <small class="muted">${g.min ? 'required' : 'optional'}${g.max > 1 ? ` · up to ${g.max}` : ''}</small></h4>
          <div class="chips">${g.options.map((x, oi) => `<button class="chip ${sel(gi, oi) ? 'on' : ''}" data-a="mopt" data-g="${gi}" data-o="${oi}">${esc(x[0])}${x[1] ? ` <small>${plus(x[1])}</small>` : ''}</button>`).join('')}</div>`).join('')}
        <h4>Note for ${areaOf(it) === 'bar' ? 'bar' : 'kitchen'}</h4><input id="mnote" class="search" placeholder="e.g. no ice, nut allergy…" value="${esc(m.note)}">
        <div class="im-foot"><div class="qty big">${stepper('mqty', m.qty)}</div>
          <button class="btn primary grow" data-a="madd">Add · ${money(unit * m.qty)}</button></div></div></div>`;
  }
  if (m.type === 'pay') {
    const r = billParts(o), due = r.parts[m.i].total, rec = Math.round((m.rec || 0) * 100);
    return `<div class="sheet pay-modal" role="dialog" aria-label="Cash payment"><button class="x" data-a="close" aria-label="Close">✕</button><h2>💵 Cash payment</h2>
      <p class="muted">${r.parts.length > 1 ? 'Guest ' + (m.i + 1) + ' of ' + r.parts.length : 'Full check'} · Table ${ui.table}</p>
      <div class="due">${money(due)}</div>
      <label class="lbl" for="cash">Cash received</label><input id="cash" type="number" min="0" step="0.5" inputmode="decimal" class="search cash" value="${m.rec ?? ''}" placeholder="0.00">
      <div class="chips">${cashOptions(due).map(v => `<button class="chip" data-a="cash" data-v="${v / 100}">${v === due ? 'Exact' : money(v)}</button>`).join('')}</div>
      <div class="change ${rec >= due ? 'ok' : ''}" id="chg">${rec >= due ? 'Change ' + money(rec - due) : 'Due ' + money(due - rec)}</div>
      <button class="btn primary wide" data-a="payok" id="payok" ${rec >= due ? '' : 'disabled'}>Confirm payment</button></div>`;
  }
  if (m.type === 'unsent') {
    const fresh = o.lines.filter(l => l.status === 'nuevo');
    return `<div class="sheet small-sheet" role="dialog" aria-label="Items not sent"><button class="x" data-a="close" aria-label="Close">✕</button><h2>Items not sent yet</h2>
      <p class="muted">The kitchen and bar don't have these items yet. Unsent items can't be charged.</p>
      <div class="mini-list">${fresh.map(l => `<div><span>${l.qty}× ${esc(lineName(l))}</span><b>${money(l.qty * l.unit)}</b></div>`).join('')}</div>
      <button class="btn primary wide" data-a="sendBill">Send them, then go to payment</button>
      <button class="btn wide" data-a="dropFresh" data-then="bill">Remove them, then go to payment</button></div>`;
  }
  if (m.type === 'void') {
    const l = o.lines.find(x => x.id === m.l), back = l.status === 'pendiente', nd = needs(l.uses, m.qty);
    const stock = nd.map(n => `${amount(S.bottles[n.b], needMl(n, S.bottles))} ${esc(S.bottles[n.b].name)}`).join(' and ');
    const info = nd.length
      ? back ? `↩ The ${l.area === 'bar' ? 'bar' : 'kitchen'} hasn't started it: ${stock} goes back to ${nd.some(n => n.ml) ? 'the bottle' : 'stock'}.` : `⚠ The ${l.area === 'bar' ? 'bar' : 'kitchen'} already started it: ${stock} is logged as waste${l.by ? `, made by ${whoName(l.by)}` : ''}.`
      : back ? 'The kitchen hasn’t started it yet.' : '⚠ The kitchen already started it: it’s logged as a void after preparation.';
    return `<div class="sheet small-sheet" role="dialog" aria-label="Void item"><button class="x" data-a="close" aria-label="Close">✕</button><h2>Void item</h2>
      <p><b>${esc(lineName(l))}</b> <span class="st st-${l.status}">${ST[l.status]}</span></p>
      ${l.qty > 1 ? `<h4>Quantity</h4><div class="qty big">${stepper('vqty', m.qty)}</div>` : ''}
      <h4>Reason</h4><div class="chips">${['Guest changed mind', 'Wrong item', 'Quality issue', 'Took too long'].map(x => `<button class="chip ${m.reason === x ? 'on' : ''}" data-a="vreason" data-r="${x}">${x}</button>`).join('')}</div>
      <div class="infobox ${back ? 'ok' : 'warn'}">${info}</div>
      <button class="btn danger wide" data-a="voidok" ${m.reason ? '' : 'disabled'}>Void ${m.qty}× · ${money(l.unit * m.qty)}</button></div>`;
  }
  if (m.type === 'move') {
    const free = SEED.tables.filter(t => !S.orders[t.id]);
    return `<div class="sheet small-sheet" role="dialog" aria-label="Move table"><button class="x" data-a="close" aria-label="Close">✕</button><h2>Move table ${ui.table}</h2>
      <p class="muted">The whole check moves: items, kitchen and bar tickets, and payments.</p>
      <div class="move-grid">${free.map(t => `<button class="btn" data-a="moveTo" data-t="${t.id}"><b>${t.id}</b><small>${t.area === 'Bar' ? 'Bar seat' : t.seats + ' seats'}</small></button>`).join('')}</div></div>`;
  }
  if (m.type === 'closed') {
    const t = S.history[S.history.length - 1];
    return `<div class="sheet closed" role="dialog" aria-label="Check closed"><div class="done">✓</div><h2>Check closed</h2><p class="muted">Table ${t.table} is free · ${money(t.T + t.tip)} collected in cash</p>
      <div class="closed-ticket">${ticketHTML(t)}</div>
      <div class="row"><button class="btn" data-a="printH" data-h="${S.history.length - 1}">🖨️ Print ticket</button><button class="btn primary grow" data-a="close" data-v="salon">Back to floor</button></div></div>`;
  }
  if (m.type === 'ticket') return `<div class="sheet closed" role="dialog" aria-label="Ticket"><button class="x" data-a="close" aria-label="Close">✕</button><div class="closed-ticket">${ticketHTML(S.history[m.h])}</div><button class="btn primary wide" data-a="printH" data-h="${m.h}">🖨️ Print</button></div>`;
}

const VIEWS = { salon, orden, cobro, cocina: () => kds('cocina'), bar: () => kds('bar') }; // the rest are added by admin.js and camera.js
const MODALS = {};
let shown;
function render() {
  if (['orden', 'cobro'].includes(ui.view) && !S.orders[ui.table]) ui.view = 'salon';
  if (ui.view === 'cobro' && !S.orders[ui.table].bill) ui.view = 'orden';
  if (ui.modal && ['pay', 'unsent', 'void', 'move', 'item'].includes(ui.modal.type) && !S.orders[ui.table]) ui.modal = null;
  if (ui.modal?.type === 'item' && !ITEMS[ui.modal.item]) ui.modal = null; // deleted from another tab
  $('#nav').innerHTML = nav(); $('#nav .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); // the phone menu scrolls sideways
  const sc = $('#main').scrollTop, g = $('#grid')?.scrollTop, cs = $('.cart .lines')?.scrollTop;
  $('#main').innerHTML = staleBanner() + VIEWS[ui.view]();
  const light = document.documentElement.dataset.theme === 'light';
  const tbtn = `<button class="theme-t" data-a="theme" title="Switch to ${light ? 'dark' : 'light'} theme" aria-label="Switch to ${light ? 'dark' : 'light'} theme">${light ? '🌙' : '☀️'}</button>`;
  $('#main .top')?.insertAdjacentHTML('beforeend', tbtn); $('#main .t-actions, #main .cart > h2')?.insertAdjacentHTML('beforeend', tbtn);
  $('#main').scrollTop = sc; if ($('#grid') && g) $('#grid').scrollTop = g; if ($('.cart .lines') && cs) $('.cart .lines').scrollTop = cs;
  const ms = $('#modal .sheet')?.scrollTop, same = shown === ui.modal?.type; shown = ui.modal?.type;
  $('#modal').innerHTML = modal() || '';
  $('#modal').className = (ui.modal ? 'open' : '') + (same ? ' still' : ''); // no pop-in again when a tap only updates the dialog
  if (same && ms) $('#modal .sheet').scrollTop = ms;
}
function toast(msg, kind = '') {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; t.setAttribute('role', 'status');
  $('#toast').append(t); setTimeout(() => t.remove(), 3200);
}

// ---------- actions (UI events → processes) ----------
const cur = () => S.orders[ui.table];
const THEME = 'pos-theme'; // kept apart from the demo data so Reset does not change it
function setTheme(t) {
  document.documentElement.dataset.theme = t; localStorage.setItem(THEME, t);
  document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#f5f1eb' : '#12100e';
}
const A = {
  theme: () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'),
  go: d => { if (ui.view === 'orden' && d.v !== 'cobro') dropEmpty(); ui.view = d.v; ui.q = ''; ui.cart = false; },
  reset: () => { if (confirm('Start a fresh demo day? Changes made in this demo will be replaced.')) { seed(); cleanPhotos(); ui = freshUi(); toast('Fresh demo day loaded', 'ok'); } },
  table: d => {
    const t = SEED.tables.find(x => x.id === d.t), o = openTable(t.id, Math.min(t.seats, 2));
    ui.table = t.id; ui.view = o.bill ? 'cobro' : 'orden'; ui.cat = t.area === 'Bar' ? 'cocteles' : 'entradas'; ui.cart = false;
  },
  cat: d => { ui.cat = d.c; ui.q = ''; },
  cart: () => { ui.cart = !ui.cart; },
  people: d => { const o = cur(); o.people = Math.max(1, o.people + +d.d); },
  item: d => {
    if (locked(cur())) return toast('The check is locked while guests are paying', 'err');
    const it = ITEMS[d.i];
    const size = sized(it) ? it.variants.find(v => !shortages(S.bottles, needs(v.uses, 1)).length)?.k : null;
    ui.modal = { type: 'item', item: it.id, size, qty: 1, note: '', sel: it.groups.flatMap((g, gi) => g.min ? [gi + ':0'] : []) };
  },
  msize: d => { ui.modal.size = d.s; },
  mopt: d => {
    const m = ui.modal, g = ITEMS[m.item].groups[d.g], k = d.g + ':' + d.o, mine = m.sel.filter(x => x.startsWith(d.g + ':'));
    if (m.sel.includes(k)) { if (mine.length > g.min) m.sel = m.sel.filter(x => x !== k); }
    else if (g.max === 1) m.sel = [...m.sel.filter(x => !x.startsWith(d.g + ':')), k];
    else if (mine.length < g.max) m.sel.push(k);
    else toast(`Up to ${g.max} for ${g.name}`);
  },
  mqty: d => { ui.modal.qty = Math.max(1, ui.modal.qty + +d.d); },
  madd: () => {
    const m = ui.modal, it = ITEMS[m.item], o = cur();
    const opts = it.groups.flatMap((g, gi) => g.options.filter((_, oi) => m.sel.includes(gi + ':' + oi)));
    const l = mkLine(it.id, m.size, opts, m.qty, m.note.trim());
    const pending = [...o.lines.filter(x => x.status === 'nuevo'), l].flatMap(x => needs(x.uses, x.qty));
    if (shortages(S.bottles, pending).length) return toast('Not enough stock for that quantity', 'err');
    addLine(o, l); ui.modal = null; toast(`${m.qty}× ${lineName(l)} added`);
  },
  lqty: d => { const o = cur(), l = o.lines.find(x => x.id === d.l); l.qty += +d.d; if (l.qty < 1) o.lines = o.lines.filter(x => x !== l); },
  send: () => { const o = cur(), a = new Set(o.lines.filter(l => l.status === 'nuevo').map(l => l.area)); if (send(o)) { ui.cart = false; toast('Order sent to ' + [...a].map(x => x === 'bar' ? 'bar 🍸' : 'kitchen 🍳').join(' and '), 'ok'); } },
  deliver: d => { cur().lines.find(l => l.id === d.l).status = 'entregado'; },
  adv: d => {
    const l = S.orders[d.t].lines.find(x => x.id === d.l), crew = canPour();
    if (l.area === 'bar' && l.status === 'pendiente' && crew.length > 1) return A.whoAsk({ t: d.t, ls: d.l });
    advance(l, crew[0]?.id);
  },
  advAll: d => S.orders[d.t].lines.filter(l => l.area === d.ar && l.status === d.st && (l.by || '') === d.by).forEach(l => advance(l, d.w)),
  whoAsk: d => { // pick a name for one drink, or correct the name on a card
    const ls = S.orders[d.t].lines.filter(l => d.ls.split(',').includes(l.id));
    ui.modal = { type: 'who', t: d.t, ls: ls.map(l => l.id), by: ls[0].by, start: ls[0].status === 'pendiente', what: ls.map(l => `${l.qty}× ${lineName(l)}`).join(', ') };
  },
  whoSet: d => { const m = ui.modal; S.orders[m.t]?.lines.filter(l => m.ls.includes(l.id)).forEach(l => l.status === 'pendiente' ? advance(l, d.w) : setWho(l, d.w)); ui.modal = null; },
  voidAsk: d => { ui.modal = { type: 'void', l: d.l, qty: 1, reason: null }; },
  vqty: d => { const l = cur().lines.find(x => x.id === ui.modal.l); ui.modal.qty = Math.min(l.qty, Math.max(1, ui.modal.qty + +d.d)); },
  vreason: d => { ui.modal.reason = d.r; },
  voidok: () => { const o = cur(), m = ui.modal, l = o.lines.find(x => x.id === m.l), name = lineName(l); voidLine(o, l, m.qty, m.reason); ui.modal = null; toast(`Voided ${m.qty}× ${name}`, 'ok'); },
  moveAsk: () => { ui.modal = { type: 'move' }; },
  moveTo: d => { const from = ui.table; moveTable(cur(), d.t); ui.table = d.t; ui.modal = null; toast(`Check moved from ${from} to ${d.t}`, 'ok'); },
  bill: () => { const o = cur(); if (o.lines.some(l => l.status === 'nuevo') && !locked(o)) { ui.modal = { type: 'unsent' }; return; } openBill(o); ui.view = 'cobro'; },
  sendBill: () => { if (send(cur())) { openBill(cur()); ui.view = 'cobro'; ui.modal = null; toast('Sent to kitchen / bar', 'ok'); } },
  dropFresh: d => { const o = cur(); o.lines = o.lines.filter(l => l.status !== 'nuevo'); ui.modal = null; if (d.then) A[d.then](); },
  unbill: () => { cur().bill = null; ui.view = 'orden'; },
  tip: d => { const b = cur().bill; b.tipPct = +d.p; b.tipCustom = null; },
  mode: d => { cur().bill.mode = d.m; },
  n: d => { const b = cur().bill; b.n = Math.min(12, Math.max(2, b.n + +d.d)); },
  assign: d => {
    const b = cur().bill;
    if (d.p === 'all') { b.assign[d.k] = Array.from({ length: b.n }, (_, i) => i); return; }
    const ps = sharers(b, d.k), p = +d.p;
    b.assign[d.k] = ps.includes(p) ? ps.filter(x => x !== p) : [...ps, p].sort((x, y) => x - y);
  },
  pay: d => { ui.modal = { type: 'pay', i: +d.i, rec: null }; },
  cash: d => { ui.modal.rec = +d.v; },
  payok: () => {
    const o = cur(), m = ui.modal, res = payPart(o, m.i, Math.round((m.rec || 0) * 100));
    if (!res) return;
    if (res.closed) { ui.view = 'salon'; ui.modal = { type: 'closed' }; }
    else { ui.modal = null; toast(`Payment recorded · change ${money(res.change)}`, 'ok'); }
  },
  print: () => printTicket(preview(cur())),
  reprint: d => { ui.modal = { type: 'ticket', h: +d.h }; },
  printH: d => printTicket(S.history[d.h]),
  close: d => { if (ui.modal?.dirty && !confirm('Close without saving your changes?')) return; ui.modal = null; if (d.v) ui.view = d.v; },
};
const dropEmpty = () => { const o = cur(); if (o && !o.lines.length && !o.bill) delete S.orders[ui.table]; };

function init() {
  let saved; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { saved = null; }
  if (saved?.v === 5) {
    // Saved before bartenders existed: keep it all, and tie the drinks still open to their stock movements so they can get a name
    if (!saved.staff) Object.values(saved.orders).forEach(o => o.lines.forEach(l => saved.moves.forEach(m => { if (Math.abs(m.t - l.sentAt) < 1000 && m.what.endsWith('× ' + l.name)) m.l = l.id; })));
    useState(saved);
  } else { seed(); cleanPhotos(); save(); }
  setTheme(localStorage.getItem(THEME) || 'dark');
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]');
    if (el && !el.disabled) { A[el.dataset.a](el.dataset); save(); render(); if (ui.modal?.type === 'pay') $('#cash')?.focus(); }
    else if (e.target.id === 'modal' && ui.modal?.type !== 'closed' && !ui.modal?.d) { ui.modal = null; render(); }
  });
  document.addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'q') { ui.q = e.target.value; $('#grid').innerHTML = grid(); document.querySelectorAll('.cat').forEach(c => c.classList.toggle('on', !ui.q && c.dataset.c === ui.cat)); }
    if (id === 'mnote') ui.modal.note = e.target.value;
    if (id === 'cash') {
      ui.modal.rec = parseFloat(e.target.value) || 0;
      const due = billParts(cur()).parts[ui.modal.i].total, rec = Math.round(ui.modal.rec * 100);
      $('#chg').className = 'change ' + (rec >= due ? 'ok' : ''); $('#chg').textContent = rec >= due ? 'Change ' + money(rec - due) : 'Due ' + money(due - rec);
      $('#payok').disabled = rec < due;
    }
  });
  document.addEventListener('change', e => { if (e.target.id === 'tipc') { const b = cur().bill, v = parseFloat(e.target.value); b.tipCustom = isNaN(v) ? null : Math.max(0, v); save(); render(); } });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.modal && ui.modal.type !== 'closed') { A.close({}); render(); }
    if (e.key === 'Enter' && e.target.id === 'cash' && !$('#payok').disabled) $('#payok').click();
  });
  // another window changed the data (e.g. the kitchen screen open in a second tab): show the same state here
  window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) { useState(JSON.parse(e.newValue)); render(); } if (e.key === THEME && e.newValue) { setTheme(e.newValue); render(); } });
  setInterval(() => { if (['salon', 'cocina', 'bar', 'orden'].includes(ui.view) && !ui.modal && !document.activeElement?.matches('input')) render(); }, 30000);
  render();
}
