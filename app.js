'use strict';
const KEY = 'pos-demo-v3'; // bump when the saved shape or the seed changes; older saves are re-seeded
const $ = s => document.querySelector(s);
const ITEMS = Object.fromEntries(SEED.items.map(i => [i.id, i]));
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
const unitCents = (it, size, opts) => ((it.sizes ? it.sizes[size] : it.price) + sum(opts, o => o[1])) * 100;

// Liquor each sale pours: cocktails scale from a 60 ml glass, straight spirits from a 45 ml shot; "botella" takes a sealed bottle.
function needsFor(it, size, qty) {
  if (!it.base) return [];
  return Object.entries(it.base).map(([b, ml]) => size === 'botella'
    ? { b, ml: 0, seal: qty }
    : { b, ml: Math.round(ml * PREP_SIZES[size][2] / (it.straight ? 45 : 60)) * qty, seal: 0 });
}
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
const bottleTotal = b => b.left + b.stock * b.ml;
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
const cashOptions = due => [...new Set([due, ...[500, 1000, 2000, 5000, 10000].map(b => Math.ceil(due / b) * b), Math.floor(due / 10000) * 10000 + 10000])].sort((a, b) => a - b).slice(0, 5); // US bills
const pickCash = (due, k) => { const c = cashOptions(due); return c[Math.min(k, c.length - 1)]; }; // seed: realistic bills a guest hands over

// ---------- state & processes (every change, live or seeded, goes through these) ----------
let S;
const freshUi = () => ({ view: 'salon', table: null, cat: 'entradas', q: '', modal: null, cart: false });
let ui = freshUi();
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const lineName = l => ITEMS[l.item].name + (l.size ? ' · ' + PREP_SIZES[l.size][0] : '');
const orderTotal = o => sum(o.lines, l => l.unit * l.qty);
const paidCount = o => o.bill ? Object.keys(o.bill.paid).length : 0;
const locked = o => paidCount(o) > 0; // once a guest has paid, the check can't change
const log = m => S.moves.unshift({ t: now(), ...m });

function mkLine(id, size, names = [], qty = 1, note = '') {
  const it = ITEMS[id], all = (it.groups || []).flatMap(g => g.options);
  const opts = names.map(n => all.find(o => o[0] === n)).filter(Boolean);
  return { id: 'L' + (++S.seq), item: id, size: size || null, opts, qty, note, unit: unitCents(it, size, opts), area: areaOf(it), status: 'nuevo', sentAt: null };
}
const openTable = (id, people) => S.orders[id] ||= { table: id, people, openedAt: now(), lines: [], bill: null };
function addLine(o, l) {
  const same = o.lines.find(x => x.status === 'nuevo' && x.item === l.item && x.size === l.size && x.note === l.note && JSON.stringify(x.opts) === JSON.stringify(l.opts));
  same ? same.qty += l.qty : o.lines.push(l);
}
function send(o) {
  const fresh = o.lines.filter(l => l.status === 'nuevo');
  if (!fresh.length) return false;
  const short = shortages(S.bottles, fresh.flatMap(l => needsFor(ITEMS[l.item], l.size, l.qty)));
  if (short.length) return toast('Not enough stock of ' + short.map(b => S.bottles[b].name).join(', '), 'err'), false;
  fresh.forEach(l => {
    l.status = 'pendiente'; l.sentAt = now();
    const nd = needsFor(ITEMS[l.item], l.size, l.qty), opened = applyPour(S.bottles, nd);
    nd.forEach(n => log({ type: 'pour', b: n.b, ml: -needMl(n, S.bottles), table: o.table, what: `${l.qty}× ${lineName(l)}` }));
    opened.forEach(b => log({ type: 'open', b, ml: 0, table: o.table, what: 'Opened a sealed bottle' }));
  });
  return true;
}
function advance(l) { l.status = NEXT[l.status]; if (l.status === 'listo') l.readyAt = now(); }
// Void before the station starts: liquor goes back to stock. After: it was poured, so it's logged as waste.
function voidLine(o, l, qty, reason) {
  if (l.status !== 'nuevo') {
    const nd = needsFor(ITEMS[l.item], l.size, qty), back = l.status === 'pendiente';
    if (back) returnPour(S.bottles, nd);
    nd.forEach(n => log({ type: back ? 'return' : 'waste', b: n.b, ml: back ? needMl(n, S.bottles) : 0, wasted: back ? 0 : needMl(n, S.bottles), table: o.table, what: `${qty}× ${lineName(l)} (void)` }));
    S.voids.unshift({ t: now(), table: o.table, name: lineName(l), qty, amount: l.unit * qty, reason, area: l.area, status: l.status });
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
function receive(b) { S.bottles[b].stock++; log({ type: 'receive', b, ml: S.bottles[b].ml, what: 'Received a sealed bottle' }); }

function seed() {
  const t0 = Date.now(), at = m => (NOW = t0 - m * 60000);
  S = { v: 4, day: new Date(t0).toDateString(), seq: 0, folio: 1040, orders: {}, history: [], moves: [], voids: [],
    bottles: Object.fromEntries(SEED.bottles.map(b => [b.id, { id: b.id, name: b.name, ml: b.ml, left: b.left, stock: b.stock, cost: b.cost, color: b.color }])) };
  S.opening = Object.fromEntries(Object.values(S.bottles).map(b => [b.id, { left: b.left, stock: b.stock }]));
  // a table's rounds: [minutes ago, status reached, [item, size, add-ons, qty]...]
  const round = (o, m, status, lines) => {
    at(m); lines.forEach(([id, size, opts, qty]) => addLine(o, mkLine(id, size, opts, qty))); send(o);
    o.lines.filter(l => l.sentAt === NOW).forEach(l => { while (l.status !== status) advance(l); });
  };
  at(560); receive('ron'); receive('ron');

  // closed checks earlier today, replayed through the same order → send → pour → bill → cash flow as live use
  [['M3', 4, 420, 340, [['ribeye', null, ['Medium', 'French fries'], 2], ['margarita', 'jarra', ['Classic', 'Salt'], 1], ['pay', null, [], 2]], 0.15, 'equal', 2],
   ['M1', 2, 385, 335, [['pasta', null, ['Chicken'], 1], ['limonada', null, ['Still'], 1]], 0.10, 'one', 1],
   ['B1', 1, 330, 265, [['d_tequila', 'botella', [], 1], ['refresco', null, ['Grapefruit'], 4]], 0.10, 'one', 1],
   ['M6', 4, 300, 215, [['hamburguesa', null, ['Well done', 'Rice'], 3], ['clara', null, ['Plain'], 4], ['mojito', 'copa', ['Classic'], 3], ['pastel', null, [], 1]], 0.15, 'equal', 4],
   ['M10', 2, 240, 165, [['salmon', null, ['Green salad', 'Lemon butter'], 1], ['gintonic', 'doble', ['Rosemary & grapefruit'], 2], ['guacamole', null, ['Mild'], 1]], 0.20, 'items', 2]]
    .forEach(([table, people, open, close, lines, tipPct, mode, n]) => {
      at(open); const o = openTable(table, people);
      if (table === 'M6') { // one mojito voided before the bar started it: its rum goes back to the bottle
        round(o, open - 2, 'pendiente', lines);
        at(open - 3); voidLine(o, o.lines.find(x => x.item === 'mojito'), 1, 'Guest changed mind');
        o.lines.forEach(l => { while (l.status !== 'entregado') advance(l); });
      } else round(o, open - 2, 'entregado', lines);
      at(close + 3); openBill(o); Object.assign(o.bill, { tipPct, mode, n });
      if (mode === 'items') billUnits(o).forEach((u, i) => o.bill.assign[u.k] = u.l.item === 'guacamole' ? [0, 1] : [i % 2]);
      billParts(o).parts.forEach((p, i) => { at(close - i); payPart(o, i, pickCash(p.total, i % 2 ? 2 : 1)); });
    });

  // tables still open right now, at every stage of service
  at(38); let o = openTable('M2', 4);
  round(o, 34, 'entregado', [['hamburguesa', null, ['Medium', 'French fries', 'Extra bacon'], 2], ['margarita', 'copa', ['Mango', 'Chamoy & tajín'], 2]]);
  round(o, 9, 'listo', [['pastel', null, ['Vanilla ice cream'], 1]]);
  at(14); o = openTable('M4', 2);
  round(o, 13, 'entregado', [['clara', null, ['Michelada'], 2]]);
  round(o, 12, 'preparando', [['ribeye', null, ['Medium well', 'Mashed potatoes', 'Mushrooms'], 1]]);
  round(o, 11, 'listo', [['ensalada', null, ['Shrimp', 'Caesar'], 1]]);
  round(o, 3, 'pendiente', [['gintonic', 'copa', ['Cucumber'], 1]]);
  at(72); o = openTable('M7', 6);
  round(o, 66, 'entregado', [['tacos', null, ['Corn', 'Green', 'Habanero'], 2], ['paloma', 'jarra', [], 1], ['refresco', null, ['Cola'], 2]]);
  round(o, 58, 'entregado', [['enchiladas', null, ['Mole', 'Rice', 'Beans'], 3]]);
  round(o, 20, 'entregado', [['cheesecake', null, [], 2]]);
  at(6); openBill(o); Object.assign(o.bill, { tipPct: 0.15, mode: 'equal', n: 3 });
  at(4); payPart(o, 0, pickCash(billParts(o).parts[0].total, 2)); // guest 1 already paid: a check mid-payment
  at(4); o = openTable('M9', 3);
  round(o, 2, 'pendiente', [['guacamole', null, ['Pork rinds', 'Medium'], 1], ['salmon', null, ['Rice', 'Mango habanero'], 1], ['limonada', null, ['Sparkling'], 3]]);
  at(22); o = openTable('B2', 1);
  round(o, 6, 'preparando', [['mojito', 'doble', ['Passion fruit'], 1]]);
  round(o, 1, 'pendiente', [['d_mezcal', 'shot', [], 2]]);
  at(30); o = openTable('B5', 1);
  round(o, 28, 'entregado', [['d_whisky', 'doble', [], 1]]);
  round(o, 4, 'listo', [['oldfashioned', 'copa', [], 1]]);
  NOW = null;
  S.moves.sort((a, b) => b.t - a.t); S.voids.sort((a, b) => b.t - a.t); S.history.sort((a, b) => a.at - b.at);
  return S;
}

// Opening + received − poured + returned must equal what is on the shelf. Shown per bottle as proof the ledger is consistent.
function reconcile(b) {
  const o = S.opening[b.id], mv = S.moves.filter(m => m.b === b.id), by = t => sum(mv.filter(m => m.type === t), m => m.ml);
  const r = { opening: o.left + o.stock * b.ml, received: by('receive'), poured: -by('pour') || 0, returned: by('return'), wasted: sum(mv, m => m.wasted || 0), now: bottleTotal(b) };
  r.ok = r.opening + r.received - r.poured + r.returned === r.now;
  return r;
}

// ---------- ticket ----------
function snapshot(o) {
  const r = billParts(o);
  return { folio: ++S.folio, table: o.table, people: o.people, at: now(), mode: o.bill.mode, tipPct: o.bill.tipCustom != null ? null : o.bill.tipPct, unassigned: r.unassigned,
    lines: o.lines.filter(l => l.status !== 'nuevo').map(l => ({ id: l.id, name: lineName(l), item: l.item, area: l.area, qty: l.qty, unit: l.unit, opts: l.opts, note: l.note })),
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
      (l.opts.length || l.note ? `<div class="p-sub">${l.opts.map(o => esc(o[0]) + (o[1] ? ` (+$${o[1]})` : '')).join(' · ')}${l.note ? ' · “' + esc(l.note) + '”' : ''}</div>` : '')).join('')}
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
const img = (id, emoji, cls = '') => `<div class="ph ${cls}"><span>${emoji}</span><img src="img/${id}.jpg" alt="" loading="lazy" onerror="this.remove()"></div>`;
const contain = it => (it.q || [])[0]?.startsWith('ing:') ? 'contain' : '';
const tableState = t => { const o = S.orders[t]; return !o ? 'libre' : o.bill ? 'cuenta' : o.lines.some(l => l.status === 'listo') ? 'listo' : 'ocupada'; };
const STATE_LABEL = { libre: 'Free', ocupada: 'Occupied', listo: 'Ready to serve', cuenta: 'Paying' };
const activeLines = a => Object.values(S.orders).flatMap(o => o.lines.filter(l => l.area === a && ['pendiente', 'preparando', 'listo'].includes(l.status)).map(l => ({ o, l })));
const lowBottles = () => Object.values(S.bottles).filter(b => b.stock === 0 && b.left < b.ml * 0.3);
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
  const L = [['salon', '🪑', 'Floor'], ['cocina', '👨‍🍳', 'Kitchen', k], ['bar', '🍸', 'Bar', b], ['botellas', '🍾', 'Bottles', low], ['resumen', '📊', 'Summary']];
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

const canSell = it => !it.base || Object.keys(it.sizes).some(s => !shortages(S.bottles, needsFor(it, s, 1)).length);
const fromPrice = it => it.sizes ? Math.min(...Object.values(it.sizes)) : it.price;
function grid() {
  const q = ui.q.trim().toLowerCase();
  const list = SEED.items.filter(it => q ? it.name.toLowerCase().includes(q) : it.cat === ui.cat);
  return list.map(it => { const ok = canSell(it); return `<button class="card ${ok ? '' : 'off'}" data-a="item" data-i="${it.id}" ${ok ? '' : 'disabled'}>
    ${img(it.id, it.emoji, contain(it))}${ok ? '' : '<span class="soldout">Out of stock</span>'}
    <div class="c-body"><b>${esc(it.name)}</b><span class="c-meta"><span>${it.sizes ? 'from ' : ''}${money(fromPrice(it) * 100)}</span>${it.sizes ? `<span class="tag">${Object.keys(it.sizes).length} sizes</span>` : (it.groups || []).length ? '<span class="tag">Add-ons</span>' : ''}</span></div></button>`; }).join('') || '<p class="muted pad">No results</p>';
}
function lineRow(l, o) {
  const edit = l.status === 'nuevo', lock = locked(o);
  return `<div class="line">
    <div class="l-main"><b>${edit ? '' : l.qty + '× '}${esc(lineName(l))}</b>
      ${l.opts.length ? `<small>${l.opts.map(x => esc(x[0]) + (x[1] ? ' +$' + x[1] : '')).join(' · ')}</small>` : ''}${l.note ? `<small class="note">“${esc(l.note)}”</small>` : ''}
      ${edit ? `<div class="qty">${stepper('lqty', l.qty, `data-l="${l.id}"`)}<button class="link" data-a="lqty" data-l="${l.id}" data-d="-999">Remove</button></div>`
        : `<div class="l-st"><span class="st st-${l.status}">${l.area === 'bar' ? '🍸' : '🍳'} ${ST[l.status]}${l.status === 'entregado' ? '' : ' · ' + mins(l.sentAt) + '′'}</span>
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
  const items = activeLines(area), cols = ['pendiente', 'preparando', 'listo'];
  const allDay = {};
  items.filter(x => x.l.status !== 'listo').forEach(x => allDay[lineName(x.l)] = (allDay[lineName(x.l)] || 0) + x.l.qty);
  const card = st => {
    const byTable = {};
    items.filter(x => x.l.status === st).forEach(x => (byTable[x.o.table] ||= []).push(x.l));
    return Object.entries(byTable).map(([t, ls]) => { const m = mins(Math.min(...ls.map(l => l.sentAt))); return `<div class="kcard ${m >= 20 ? 'late' : m >= 10 ? 'warn' : ''}">
      <div class="k-head"><b>${t}</b><span class="timer">⏱ ${m} min</span></div>
      ${ls.map(l => `<button class="k-line" data-a="adv" data-t="${t}" data-l="${l.id}" title="Move forward"><b>${l.qty}×</b><div>${esc(lineName(l))}${l.opts.length ? `<small>${l.opts.map(x => esc(x[0])).join(' · ')}</small>` : ''}${l.note ? `<small class="note">“${esc(l.note)}”</small>` : ''}</div></button>`).join('')}
      <button class="btn small ${st === 'listo' ? 'green' : 'primary'}" data-a="advAll" data-t="${t}" data-st="${st}" data-ar="${area}">${st === 'pendiente' ? 'Start all →' : st === 'preparando' ? 'Mark ready →' : '✓ Served to table'}</button></div>`; }).join('') || '<p class="muted pad">Nothing here</p>';
  };
  return `<header class="top"><div><h1>${area === 'cocina' ? '👨‍🍳 Kitchen' : '🍸 Bar'}</h1><p class="muted">Tap an item to move it forward · servers deliver what is ready</p></div></header>
    ${Object.keys(allDay).length ? `<div class="allday"><b>To make</b>${Object.entries(allDay).map(([n, q]) => `<span class="tag">${q}× ${esc(n)}</span>`).join('')}</div>` : ''}
    <div class="kanban">${cols.map(c => `<div class="kcol"><h3><span class="st st-${c}">${ST[c]}</span><span class="muted">${sum(items.filter(x => x.l.status === c), x => x.l.qty)}</span></h3>${card(c)}</div>`).join('')}</div>`;
}

const MOVE = { pour: ['Pour', 'amber'], return: ['Returned', 'green'], waste: ['Waste', 'red'], receive: ['Received', 'blue'], open: ['Opened', ''] };
const liquorCostOf = b => { const r = reconcile(b); return Math.round((r.poured - r.returned) / b.ml * b.cost * 100); };
function botellas() {
  const recipes = SEED.items.filter(it => it.base), B = Object.values(S.bottles);
  return `<header class="top"><div><h1>🍾 Bottles</h1><p class="muted">Tracked by the milliliter · each drink pours from the open bottle, and a sealed one opens when it runs out</p></div>
    <div class="kpis"><span class="pill">Stock value ${money(sum(B, b => Math.round(bottleTotal(b) / b.ml * b.cost * 100)))}</span><span class="pill amber">Poured today ${money(sum(B, liquorCostOf))}</span>${lowBottles().length ? `<span class="pill red">${lowBottles().length} running low</span>` : ''}</div></header>
    <div class="bottles">${B.map(b => { const pct = Math.round(b.left / b.ml * 100), low = lowBottles().includes(b), r = reconcile(b); return `<div class="bcard ${low ? 'low' : ''}">
      <div class="b-vis">${bottleSVG(b)}<b>${pct}%</b><small>${num(b.left)} ml open</small></div>
      <div class="b-info"><div class="b-title"><b>${esc(b.name)}</b>${low ? '<span class="pill red">⚠ Restock</span>' : ''}</div>
        <span class="muted">${b.ml} ml bottle · ${money(b.cost * 100)} · ${money(Math.round(b.cost / b.ml * 4500))} per shot</span>
        ${sealedRow(b)}
        <div class="b-stats"><span><b>${num(bottleTotal(b))}</b> ml total</span><span><b>${Math.floor(bottleTotal(b) / 45)}</b> shots</span></div>
        <div class="b-yield">${recipes.filter(x => x.base[b.id] && !x.straight).map(x => `<span class="tag">${esc(x.name)}: ${Math.floor(bottleTotal(b) / x.base[b.id])} glasses</span>`).join('')}</div>
        <div class="recon ${r.ok ? 'ok' : 'bad'}" title="Opening + received − poured + returned = on the shelf">
          <span>Opening <b>${num(r.opening)}</b></span><span>+ received <b>${num(r.received)}</b></span><span>− poured <b>${num(r.poured)}</b></span><span>+ returned <b>${num(r.returned)}</b></span><span>= <b>${num(r.now)}</b> ml ${r.ok ? '✓' : '✗'}</span>
          ${r.wasted ? `<span class="waste">${num(r.wasted)} ml wasted</span>` : ''}</div>
        <button class="btn small" data-a="recv" data-b="${b.id}">+ Receive bottle</button></div></div>`; }).join('')}</div>
    <h3 class="sec">Bottle movements</h3>
    <div class="table-wrap"><table class="data"><tr><th>Time</th><th>Type</th><th>Table</th><th>Detail</th><th>Bottle</th><th class="r">ml</th></tr>
      ${S.moves.slice(0, 20).map(m => `<tr><td>${hhmm(m.t)}</td><td><span class="pill ${MOVE[m.type][1]}">${MOVE[m.type][0]}</span></td><td>${m.table || '—'}</td><td>${esc(m.what)}</td><td>${esc(S.bottles[m.b].name)}</td>
        <td class="r ${m.ml < 0 ? 'neg' : m.ml > 0 ? 'pos' : ''}">${m.ml ? (m.ml > 0 ? '+' : '−') + num(Math.abs(m.ml)) : m.wasted ? `(${m.wasted} wasted)` : '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No movements yet</td></tr>'}</table></div>
    <h3 class="sec">Sizes and pours</h3>
    <div class="table-wrap"><table class="data"><tr><th>Drink</th>${Object.values(PREP_SIZES).map(s => `<th>${s[0]}<small>${s[1]}</small></th>`).join('')}</tr>
      ${recipes.map(x => `<tr><td>${esc(x.name)}</td>${Object.keys(PREP_SIZES).map(s => `<td>${x.sizes[s] ? `${money(x.sizes[s] * 100)}<small>${needsFor(x, s, 1).map(n => n.seal ? '1 sealed bottle' : n.ml + ' ml').join('')}</small>` : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('')}</table></div>`;
}

function resumen() {
  const H = S.history, sales = sum(H, t => t.T), tips = sum(H, t => t.tip), cash = sum(H, t => sum(t.parts, p => p.received || 0)), change = sum(H, t => sum(t.parts, p => p.change || 0));
  const by = {}, area = { cocina: 0, bar: 0 };
  H.forEach(t => t.lines.forEach(l => { (by[l.name] ||= { q: 0, c: 0 }); by[l.name].q += l.qty; by[l.name].c += l.qty * l.unit; area[l.area] += l.qty * l.unit; }));
  const top = Object.entries(by).sort((a, b) => b[1].c - a[1].c).slice(0, 6), max = top[0]?.[1].c || 1;
  const open = Object.values(S.orders), openPaid = sum(open, o => sum(Object.values(o.bill?.paid || {}), p => p.amount));
  // pour cost: net liquor poured today vs what the spirit drinks sold for (closed checks + sent on open tables)
  const spiritSales = sum(H, t => sum(t.lines.filter(l => ITEMS[l.item].base), l => l.qty * l.unit)) + sum(open, o => sum(o.lines.filter(l => l.status !== 'nuevo' && ITEMS[l.item].base), l => l.qty * l.unit));
  const liquorCost = sum(Object.values(S.bottles), liquorCostOf), pourPct = spiritSales ? liquorCost / spiritSales * 100 : 0;
  return `<header class="top"><div><h1>📊 Today's summary</h1><p class="muted">Calculated live from the checks, voids and bottle movements</p></div></header>
    <div class="stats">
      <div class="stat"><span>Sales</span><b>${money(sales)}</b><small>${H.length} closed checks</small></div>
      <div class="stat"><span>Tips</span><b>${money(tips)}</b><small>${sales ? (tips / sales * 100).toFixed(1) : 0}% of sales</small></div>
      <div class="stat"><span>Cash in drawer</span><b>${money(cash - change + openPaid)}</b><small>${money(cash)} in − ${money(change)} change${openPaid ? ` + ${money(openPaid)} partial` : ''}</small></div>
      <div class="stat"><span>Average check</span><b>${money(H.length ? Math.round(sales / H.length) : 0)}</b><small>before tip</small></div>
      <div class="stat"><span>Open checks</span><b>${money(sum(open, orderTotal))}</b><small>${open.length} tables to collect</small></div>
      <div class="stat ${pourPct > 30 ? 'warnc' : ''}" title="Bars usually aim for 18–30%"><span>Liquor pour cost</span><b>${pourPct.toFixed(1)}%</b><small>${money(liquorCost)} liquor for ${money(spiritSales)} sold</small></div>
      <div class="stat"><span>Voids</span><b>${S.voids.length}</b><small>${money(sum(S.voids, v => v.amount))} not charged</small></div></div>
    <div class="two">
      <div class="panel"><h3>Best sellers</h3>${top.map(([n, v]) => `<div class="hbar"><span>${esc(n)} <small class="muted">×${v.q}</small></span><div><i style="width:${v.c / max * 100}%"></i></div><b>${money(v.c)}</b></div>`).join('') || '<p class="muted">No sales yet</p>'}
        <h3>Kitchen vs bar</h3><div class="split-bar"><i style="flex:${area.cocina || 1}">🍳 ${money(area.cocina)}</i><i class="bar-c" style="flex:${area.bar || 1}">🍸 ${money(area.bar)}</i></div>
        <h3>Voids</h3>${S.voids.length ? `<div class="table-wrap flat"><table class="data">${S.voids.map(v => `<tr><td>${hhmm(v.t)}</td><td>${v.table}</td><td>${v.qty}× ${esc(v.name)}<small>${esc(v.reason)} · ${v.status === 'pendiente' ? 'not started, stock returned' : 'already ' + ST[v.status].toLowerCase()}</small></td><td class="r">${money(v.amount)}</td></tr>`).join('')}</table></div>` : '<p class="muted">No voids</p>'}</div>
      <div class="panel"><h3>Closed checks</h3><div class="table-wrap flat"><table class="data"><tr><th>Check #</th><th>Table</th><th>Time</th><th>Split</th><th class="r">Total</th><th></th></tr>
        ${H.slice().reverse().map((t, i) => `<tr><td>${t.folio}</td><td>${t.table}</td><td>${hhmm(t.at)}</td><td>${t.parts.length > 1 ? t.parts.length + ' payments' : '1 payment'}</td><td class="r">${money(t.T + t.tip)}</td><td><button class="btn tiny" data-a="reprint" data-h="${H.length - 1 - i}" aria-label="View ticket">🧾</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No closed checks yet</td></tr>'}</table></div></div></div>`;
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
  const o = S.orders[ui.table];
  if (m.type === 'item') {
    const it = ITEMS[m.item], sel = (g, i) => m.sel.includes(g + ':' + i);
    const opts = (it.groups || []).flatMap((g, gi) => g.options.filter((_, oi) => sel(gi, oi)));
    const unit = unitCents(it, m.size, opts);
    return `<div class="sheet item-modal" role="dialog" aria-label="${esc(it.name)}"><button class="x" data-a="close" aria-label="Close">✕</button>
      <div class="im-img">${img(it.id, it.emoji, contain(it))}</div>
      <div class="im-body"><h2>${esc(it.name)}</h2>${it.desc ? `<p class="muted">${esc(it.desc)}</p>` : ''}
        ${it.sizes ? `<h4>Size</h4><div class="sizes">${Object.entries(it.sizes).map(([s, p]) => { const ok = !shortages(S.bottles, needsFor(it, s, m.qty)).length; return `<button class="size ${m.size === s ? 'on' : ''}" data-a="msize" data-s="${s}" ${ok ? '' : 'disabled'}><b>${PREP_SIZES[s][0]}</b><small>${PREP_SIZES[s][1]} · ${needsFor(it, s, 1).map(n => n.seal ? 'sealed' : n.ml + ' ml').join('')}</small><span>${money(p * 100)}</span>${ok ? '' : '<em>Sold out</em>'}</button>`; }).join('')}</div>` : ''}
        ${(it.groups || []).map((g, gi) => `<h4>${esc(g.name)} <small class="muted">${g.min ? 'required' : 'optional'}${g.max > 1 ? ` · up to ${g.max}` : ''}</small></h4>
          <div class="chips">${g.options.map((x, oi) => `<button class="chip ${sel(gi, oi) ? 'on' : ''}" data-a="mopt" data-g="${gi}" data-o="${oi}">${esc(x[0])}${x[1] ? ` <small>+$${x[1]}</small>` : ''}</button>`).join('')}</div>`).join('')}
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
    const l = o.lines.find(x => x.id === m.l), it = ITEMS[l.item], back = l.status === 'pendiente', nd = needsFor(it, l.size, m.qty);
    const stock = nd.map(n => `${num(needMl(n, S.bottles))} ml ${esc(S.bottles[n.b].name)}`).join(', ');
    const info = nd.length
      ? back ? `↩ The bar hasn't started it: ${stock} goes back to the bottle.` : `⚠ The bar already started it: ${stock} is logged as waste.`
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

const VIEWS = { salon, orden, cobro, cocina: () => kds('cocina'), bar: () => kds('bar'), botellas, resumen };
function render() {
  if (['orden', 'cobro'].includes(ui.view) && !S.orders[ui.table]) ui.view = 'salon';
  if (ui.view === 'cobro' && !S.orders[ui.table].bill) ui.view = 'orden';
  if (ui.modal && ['pay', 'unsent', 'void', 'move', 'item'].includes(ui.modal.type) && !S.orders[ui.table]) ui.modal = null;
  $('#nav').innerHTML = nav();
  const sc = $('#main').scrollTop, g = $('#grid')?.scrollTop, cs = $('.cart .lines')?.scrollTop;
  $('#main').innerHTML = staleBanner() + VIEWS[ui.view]();
  const light = document.documentElement.dataset.theme === 'light';
  const tbtn = `<button class="theme-t" data-a="theme" title="Switch to ${light ? 'dark' : 'light'} theme" aria-label="Switch to ${light ? 'dark' : 'light'} theme">${light ? '🌙' : '☀️'}</button>`;
  $('#main .top')?.insertAdjacentHTML('beforeend', tbtn); $('#main .t-actions, #main .cart > h2')?.insertAdjacentHTML('beforeend', tbtn);
  $('#main').scrollTop = sc; if ($('#grid') && g) $('#grid').scrollTop = g; if ($('.cart .lines') && cs) $('.cart .lines').scrollTop = cs;
  $('#modal').innerHTML = modal() || '';
  $('#modal').classList.toggle('open', !!ui.modal);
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
  reset: () => { if (confirm('Start a fresh demo day? Changes made in this demo will be replaced.')) { seed(); ui = freshUi(); toast('Fresh demo day loaded', 'ok'); } },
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
    const size = it.sizes && Object.keys(it.sizes).find(s => !shortages(S.bottles, needsFor(it, s, 1)).length);
    ui.modal = { type: 'item', item: it.id, size, qty: 1, note: '', sel: (it.groups || []).flatMap((g, gi) => g.min ? [gi + ':0'] : []) };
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
    const names = (it.groups || []).flatMap((g, gi) => g.options.filter((_, oi) => m.sel.includes(gi + ':' + oi)).map(x => x[0]));
    const l = mkLine(it.id, m.size, names, m.qty, m.note.trim());
    const pending = [...o.lines.filter(x => x.status === 'nuevo'), l].flatMap(x => needsFor(ITEMS[x.item], x.size, x.qty));
    if (shortages(S.bottles, pending).length) return toast('Not enough stock for that quantity', 'err');
    addLine(o, l); ui.modal = null; toast(`${m.qty}× ${lineName(l)} added`);
  },
  lqty: d => { const o = cur(), l = o.lines.find(x => x.id === d.l); l.qty += +d.d; if (l.qty < 1) o.lines = o.lines.filter(x => x !== l); },
  send: () => { const o = cur(), a = new Set(o.lines.filter(l => l.status === 'nuevo').map(l => l.area)); if (send(o)) { ui.cart = false; toast('Order sent to ' + [...a].map(x => x === 'bar' ? 'bar 🍸' : 'kitchen 🍳').join(' and '), 'ok'); } },
  deliver: d => { cur().lines.find(l => l.id === d.l).status = 'entregado'; },
  adv: d => advance(S.orders[d.t].lines.find(x => x.id === d.l)),
  advAll: d => S.orders[d.t].lines.filter(l => l.area === d.ar && l.status === d.st).forEach(advance),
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
  recv: d => { receive(d.b); toast('+1 ' + S.bottles[d.b].name, 'ok'); },
  close: d => { ui.modal = null; if (d.v) ui.view = d.v; },
};
const dropEmpty = () => { const o = cur(); if (o && !o.lines.length && !o.bill) delete S.orders[ui.table]; };

function init() {
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S || S.v !== 4) { seed(); save(); }
  setTheme(localStorage.getItem(THEME) || 'dark');
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]');
    if (el && !el.disabled) { A[el.dataset.a](el.dataset); save(); render(); if (ui.modal?.type === 'pay') $('#cash')?.focus(); }
    else if (e.target.id === 'modal' && ui.modal?.type !== 'closed') { ui.modal = null; render(); }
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
    if (e.key === 'Escape' && ui.modal && ui.modal.type !== 'closed') { ui.modal = null; render(); }
    if (e.key === 'Enter' && e.target.id === 'cash' && !$('#payok').disabled) $('#payok').click();
  });
  // another window changed the data (e.g. the kitchen screen open in a second tab): show the same state here
  window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) { S = JSON.parse(e.newValue); render(); } if (e.key === THEME && e.newValue) { setTheme(e.newValue); render(); } });
  setInterval(() => { if (['salon', 'cocina', 'bar', 'orden'].includes(ui.view) && !ui.modal && !document.activeElement?.matches('input')) render(); }, 30000);
  render();
}
if (document.getElementById('app')) init();
