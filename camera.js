'use strict';
// QR labels, measuring cups, the (simulated) bar camera and the usage report.
// The camera is a second, independent record of what was poured. It never changes stock: orders and counts do that.
// A real camera would call camLog() with what it read; the rest stays the same.

// ---------- QR labels ----------
const qrText = (kind, id) => `CASA-AGAVE:${kind}:${id}`;
const qrCache = {};
const qrMods = text => { // [modules per side, path with the dark ones]
  if (qrCache[text]) return qrCache[text];
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return qrCache[text] = [n, d];
};
const qrSVG = (text, name) => { const [n, d] = qrMods(text), s = n + 8; return `<svg class="qr" viewBox="-4 -4 ${s} ${s}" role="img" aria-label="QR code: ${esc(name)}" shape-rendering="crispEdges"><path fill="#fff" d="M-4-4h${s}v${s}h-${s}z"/><path d="${d}"/></svg>`; };
const LABELS = {
  bartender: { list: () => staffNow(), get: id => person(id), name: p => p.name, sub: () => 'Bartender badge', copies: () => 1 },
  bottle: { list: () => liquors(), get: id => S.bottles[id], name: b => b.name, sub: b => `${num(b.ml)} ml bottle`, copies: b => Math.min(50, Math.max(1, b.stock + (b.left ? 1 : 0))) },
  cup: { list: () => cupsNow(), get: id => cup(id), name: c => cupName(c), sub: c => `Measuring cup · ${oz(c.ml)}`, copies: () => 1, color: c => cupHex(c) },
};
const qrLabel = (k, x) => { const L = LABELS[k]; return `<div class="label">${L.color ? `<i class="l-color" style="background:${L.color(x)}"></i>` : ''}${qrSVG(qrText(k, x.id), L.name(x))}<b>${esc(L.name(x))}</b><small>${L.sub(x)}</small></div>`; };
const qrBtn = (k, id) => `<button class="btn tiny" data-a="qr" data-k="${k}" data-i="${id}">QR label</button>`;
const printLabels = list => { $('#print').innerHTML = `<div class="labels">${list.join('')}</div>`; window.print(); };
MODALS.qr = m => dialog('small-sheet', 'QR label', `<h2>QR label</h2><div class="qr-one">${qrLabel(m.k, LABELS[m.k].get(m.i))}</div>
  ${m.k === 'bottle' ? '<p class="muted small-note">Put one on every bottle of this liquor. They all carry the same code.</p>' : ''}
  <div class="row"><span>Copies</span><div class="qty">${stepper('qrN', m.n)}</div><button class="btn primary grow" data-a="qrPrint">🖨️ Print</button></div>`);
Object.assign(A, {
  qr: d => { const L = LABELS[d.k]; ui.modal = { type: 'qr', k: d.k, i: d.i, n: L.copies(L.get(d.i)) }; },
  qrN: d => { ui.modal.n = Math.min(50, Math.max(1, ui.modal.n + +d.d)); },
  qrPrint: () => { const m = ui.modal; printLabels(Array(m.n).fill(qrLabel(m.k, LABELS[m.k].get(m.i)))); },
  qrAll: () => printLabels(Object.entries(LABELS).flatMap(([k, L]) => L.list().flatMap(x => Array(L.copies(x)).fill(qrLabel(k, x))))),
});

// ---------- measuring cups ----------
const CUP_COLORS = { Red: '#e5484d', Yellow: '#f0c000', Green: '#30a46c', Blue: '#3b82f6', Purple: '#8e4ec6', Orange: '#f76b15', White: '#f4f4f4', Black: '#2b2b2b' };
const cup = id => S.cups.find(c => c.id === id);
const cupsNow = () => S.cups.filter(c => !c.archived).sort((a, b) => a.ml - b.ml);
const cupHex = c => CUP_COLORS[c.color];
const cupName = c => `${c.color} ${c.ml} ml`;
const oz = ml => `${+(ml / 29.57).toFixed(1)} oz`;
const dot = hex => `<i class="dot" style="background:${esc(hex)}"></i>`;
const liquors = () => stockList().filter(b => b.kind === 'bottle');
const liquid = u => u.ml > 0 && S.bottles[u.b].kind === 'bottle'; // beers and sealed bottles never pass through a cup
// The fewest cups that give exactly `ml`, or the closest amount when none do: [{ c, n }]
function cupPlan(ml, cups = cupsNow()) {
  if (!cups.length || !(ml > 0)) return [];
  const best = [[]], top = Math.ceil(ml) + cups[0].ml;
  for (let x = 1; x <= top; x++) for (const c of cups) { const p = best[x - c.ml]; if (p && (!best[x] || p.length + 1 < best[x].length)) best[x] = [...p, c]; }
  let at = 0; best.forEach((p, x) => { if (x && (!at || Math.abs(x - ml) < Math.abs(at - ml))) at = x; });
  return cups.map(c => ({ c, n: best[at].filter(x => x === c).length })).filter(x => x.n).reverse();
}
const planMl = plan => sum(plan, x => x.n * x.c.ml);
const planTags = plan => plan.map(x => `<span class="tag">${x.n} × ${dot(cupHex(x.c))}${cupName(x.c)}</span>`).join(' ');

function cupSVG(c) {
  const h = 34 + Math.min(c.ml, 120) * .5, w = 30 + Math.min(c.ml, 120) * .22;
  return `<svg class="cupsvg" viewBox="0 0 70 100" aria-hidden="true"><path d="M${35 - w / 2} ${96 - h}h${w}l-${w * .16} ${h}h-${w * .68}z" fill="${cupHex(c)}" stroke="currentColor" stroke-opacity=".35" stroke-width="2"/></svg>`;
}
function cups() {
  const today = S.cam.filter(x => x.t >= S.start), act = (a, t, c) => `<button class="btn tiny" data-a="${a}" data-c="${c.id}">${t}</button>`;
  const card = c => { const u = today.filter(x => x.cup === c.id);
    return `<div class="bcard ${c.archived ? 'off' : ''}" data-s="${c.id}"><div class="b-vis">${cupSVG(c)}</div><div class="b-info">
      <div class="b-title"><b>${cupName(c)}</b>${c.archived ? '<span class="pill">Archived</span>' : `<span class="pill">${oz(c.ml)}</span>`}</div>
      <div class="b-stats"><span><b>${num(sum(u, x => x.n))}</b> pours today</span><span><b>${num(sum(u, x => x.ml))}</b> ml measured</span></div>
      <div class="chips">${c.archived ? act('cBack', 'Restore', c) : qrBtn('cup', c.id) + act('cEdit', 'Edit', c) + act('cDel', S.cam.some(x => x.cup === c.id) ? 'Archive' : 'Delete', c)}</div></div></div>`; };
  const rows = S.items.filter(i => !i.hidden).flatMap(i => i.variants.filter(v => v.uses.some(liquid)).map(v => {
    const P = v.uses.filter(liquid).map(u => ({ u, p: cupPlan(u.ml) })), bad = P.some(x => planMl(x.p) !== x.u.ml);
    return `<tr><td>${esc(i.name)}</td><td>${esc(v.name || '—')}</td><td class="plan">${P.map(({ u, p }) => `<div>${esc(S.bottles[u.b].name)} ${u.ml} ml ${planTags(p)}</div>`).join('')}</td><td>${bad ? '<span class="pill red">⚠ No exact cup</span>' : '<span class="pill green">✓ Exact</span>'}</td></tr>`; }));
  return `<header class="top"><div><h1>🥄 Cups</h1><p class="muted">Liquor is measured in one of these before it goes in the drink. The camera knows the size by the color or the QR</p></div>
      <button class="btn primary" data-a="cNew">+ New cup</button></header>
    <div class="bottles">${[...cupsNow(), ...S.cups.filter(c => c.archived)].map(card).join('') || '<p class="muted pad">No cups yet. Without them the camera can only estimate.</p>'}</div>
    <h3 class="sec">Which cup for each drink</h3>
    <div class="table-wrap"><table class="data"><tr><th>Drink</th><th>Size</th><th>Measure</th><th></th></tr>${rows.join('') || '<tr><td colspan="4" class="muted">No drink uses liquor yet</td></tr>'}</table></div>`;
}
MODALS.cup = m => dialog('small-sheet', 'Cup', `<h2>${m.d.id ? 'Edit cup' : 'New cup'}</h2>${fld('Size', 'ml', m.d.ml, NUM + ' step="1"', '<em>ml</em>')}
  <h4>Color</h4><div class="chips">${Object.keys(CUP_COLORS).map(k => `<button class="chip ${m.d.color === k ? 'on' : ''}" aria-pressed="${m.d.color === k}" data-a="cColor" data-v="${k}">${dot(CUP_COLORS[k])}${k}</button>`).join('')}</div>
  ${errBox(m)}<button class="btn primary wide" data-a="cSave">Save cup</button>`);
const cupClash = c => cupsNow().find(x => x.id !== c.id && (x.color === c.color || x.ml === c.ml)); // one color and one size each, or the camera could mix them up
Object.assign(A, {
  cNew: () => { ui.modal = { type: 'cup', d: { id: null, ml: '', color: Object.keys(CUP_COLORS).find(k => !cupsNow().some(c => c.color === k)) } }; },
  cEdit: d => { const { id, ml, color } = cup(d.c); ui.modal = { type: 'cup', d: { id, ml: String(ml), color } }; },
  cColor: d => { D().color = d.v; ui.modal.err = null; },
  cSave: () => {
    const m = ui.modal, ml = whole(m.d.ml), c = { id: m.d.id, ml, color: m.d.color }, twin = ml && cupClash(c);
    m.err = !ml || ml < 5 || ml > 500 ? 'Enter the size in whole ml, from 5 to 500.' : !c.color ? 'Pick a color.' : twin ? `${cupName(twin)} already has that ${twin.ml === ml ? 'size' : 'color'}.` : null;
    if (m.err) return;
    if (c.id) Object.assign(cup(c.id), c); else S.cups.push({ ...c, id: 'c' + (++S.seq), archived: false });
    ui.modal = null; toast(`${cupName(c)} saved`, 'ok');
  },
  cDel: d => {
    const c = cup(d.c);
    if (S.cam.some(x => x.cup === c.id)) { c.archived = true; return toast(`${cupName(c)} archived. Its pours stay in the reports.`, 'ok'); }
    if (confirm(`Delete ${cupName(c)}? This can't be undone.`)) S.cups = S.cups.filter(x => x !== c);
  },
  cBack: d => { const c = cup(d.c), twin = cupClash(c); if (twin) return toast(`${cupName(twin)} has the same size or color. Change it first.`, 'err'); c.archived = false; },
});

// ---------- what the camera saw, against what was ordered ----------
const TOL = 5; // ml: a smaller difference is not worth a warning
const FREE = 66; // ml: a 3-second pour without a cup, at about 22 ml a second
// One row per pour. `l` is the drink it was for (none = no order), `cn` the cup's name at that moment.
function camLog({ t = now(), who, b, c, n = 1, ml, l, table, what }) {
  const e = { id: 'V' + (++S.seq), t, who, b, cup: c?.id, cn: c ? cupName(c) : null, n, ml: c ? c.ml * n : ml, l, table, what };
  S.cam.unshift(e); return e;
}
const inMl = m => m.form !== 'whole' && S.bottles[m.b].kind === 'bottle';
// Every finished drink with liquor: ml by recipe (from the stock ledger) next to ml on camera. Drinks still waiting or being made are left out.
function madeDrinks() {
  const busy = new Set(openLines().filter(l => l.status !== 'listo' && l.status !== 'entregado').map(l => l.id)), rows = {};
  const row = (k, x) => rows[k] ||= { l: k, t: x.t, who: x.who, table: x.table, what: x.what, need: {}, saw: {}, free: 0 };
  S.moves.forEach(m => {
    if ((m.type !== 'pour' && m.type !== 'return') || !inMl(m) || busy.has(m.l)) return;
    const r = row(m.l || m.t + m.what, m); r.need[m.b] = (r.need[m.b] || 0) - m.ml;
    if (m.type === 'pour') Object.assign(r, { t: m.t, who: m.who, what: m.what });
  });
  S.cam.forEach(c => { if (!c.l || busy.has(c.l)) return; const r = row(c.l, c); r.saw[c.b] = (r.saw[c.b] || 0) + c.ml; r.at = Math.max(r.at || 0, c.t); r.who = c.who; if (!c.cup) r.free++; });
  return Object.values(rows).filter(r => r.at || Object.values(r.need).some(Boolean)).map(r => ({ ...r, diff: r.at ? Object.fromEntries(Object.keys({ ...r.need, ...r.saw }).map(b => [b, (r.saw[b] || 0) - (r.need[b] || 0)])) : {} }));
}
const isRight = r => Object.values(r.diff).every(x => Math.abs(x) <= TOL);
const noOrder = () => S.cam.filter(c => !c.l && !c.waste); // poured, with no order and not recorded as waste
const extras = (R = madeDrinks()) => [...R.flatMap(r => Object.entries(r.diff).map(([b, ml]) => ({ t: r.at, b, ml }))), ...noOrder()]; // signed ml beyond the recipes
// Each count: how much was missing, how much of it the camera had seen since the count before, and what nobody saw
function countRows(X = extras()) {
  return S.moves.flatMap((m, i) => {
    if (m.type !== 'count' || S.bottles[m.b].kind !== 'bottle') return [];
    const prev = S.moves.slice(i + 1).find(x => x.b === m.b && x.type === 'count')?.t ?? 0, seen = sum(X.filter(x => x.b === m.b && x.t > prev && x.t <= m.t), x => x.ml);
    return [{ m, missing: -m.ml, seen, left: Math.max(0, -m.ml - seen) }];
  });
}
const lastCount = b => S.moves.find(m => m.type === 'count' && m.b === b)?.t ?? 0;
const counted = c => lastCount(c.b) >= c.t; // a count already took this pour out of stock
function usage(from) {
  const all = madeDrinks(), X = extras(all), R = all.filter(r => r.t >= from), free = noOrder().filter(c => c.t >= from), C = countRows(X).filter(c => c.m.t >= from), mv = S.moves.filter(m => m.t >= from);
  const items = Object.values(S.bottles).filter(b => b.kind === 'bottle').map(b => {
    const of = (list, k) => sum(list, x => x[k][b.id] || 0), cs = C.filter(c => c.m.b === b.id), none = sum(free.filter(c => c.b === b.id), c => c.ml);
    return { b, need: of(R, 'need'), saw: of(R, 'saw') + none, extra: of(R, 'diff'), none, off: of(R.filter(x => !x.at), 'need'),
      waste: sum(mv.filter(m => m.b === b.id), m => m.type === 'break' ? -m.ml : m.type === 'waste' && inMl(m) ? m.wasted : 0),
      counts: cs.length, missing: sum(cs, c => c.missing), left: sum(cs, c => c.left), next: sum(X.filter(x => x.b === b.id && x.t > lastCount(b.id)), x => x.ml) };
  }).filter(r => r.need || r.saw || r.waste || r.counts || r.next);
  const people = [...S.staff, null].map(p => {
    const his = x => p ? x.who === p.id : !person(x.who), mine = R.filter(his), on = mine.filter(r => r.at), no = free.filter(his), over = on.flatMap(r => Object.entries(r.diff)).filter(([, ml]) => ml > 0);
    return { p, on: on.length, right: on.filter(isRight).length, off: mine.length - on.length, over: sum(over, x => x[1]), none: sum(no, c => c.ml), free: S.cam.filter(c => c.t >= from && !c.cup && his(c)).length,
      cost: sum(over, ([b, ml]) => valueOf(S.bottles[b], ml)) + sum(no, c => valueOf(S.bottles[c.b], c.ml)) };
  }).filter(x => x.on || x.off || x.none || x.free);
  return { R, free, C, items, people };
}

// ---------- the simulated camera ----------
let camMs = 900; // length of one step; the tests shorten it
const cam = () => ui.cam ||= { who: null, l: null, b: null, cup: null, run: null, rig: newRig(-80) };
const camFind = id => activeLines('bar').find(x => x.l.id === id && x.l.status !== 'listo');
const camQueue = who => activeLines('bar').filter(({ l }) => l.uses.some(liquid) && (l.status === 'pendiente' || (l.status === 'preparando' && (!l.by || l.by === who))));
const camNeeds = l => l.uses.filter(liquid).map(u => {
  const saw = sum(S.cam.filter(c => c.l === l.id && c.b === u.b), c => c.ml), ml = u.ml * l.qty;
  return { b: u.b, ml, saw, left: ml - saw, plan: saw ? cupPlan(ml - saw) : cupPlan(u.ml).map(x => ({ c: x.c, n: x.n * l.qty })) };
});
function camWarn(c) {
  const B = S.bottles[c.b], k = cup(c.cup), x = c.l && camFind(c.l), need = x && camNeeds(x.l).find(u => u.b === c.b);
  if (!B) return '';
  if (!x) return 'No order for this pour. It will be flagged.';
  if (!need) return `${B.name} is not in this recipe.`;
  if (c.cup === 'free') return 'Liquor must be measured in a cup first. The camera can only estimate this pour by its time.';
  return k && k.ml > need.left + TOL ? `${cupName(k)} is more than the ${Math.max(0, need.left)} ml this drink still needs.` : '';
}
// ---- the bartender on screen. `rig` is the pose; every move slides it from where it is to a new one, so a move can be cut short at any point.
// x = body, h* = right hand, l* = left hand, b* = bottle (its mouth, angle, size), c* = cup (its foot, angle, fill), g* = glass, st = stream. `bh` and `ch` = what is in the hands.
const rest = x => ({ x, hx: x + 60, hy: 288, lx: x - 60, ly: 288 });
const newRig = x => ({ ...rest(x), bh: null, bx: 470, by: 136, br: 0, bs: 1.15, ch: null, cx: 330, cy: 300, cr: 0, cf: 0, gy: 300, gl: 0, go: 1, st: 0, from: 'b' });
const HOME = 200, STAND = { bx: 470, by: 136, br: 0, bs: 1.15 }, SPOT = { cx: 330, cy: 300, cr: 0 }, GLASS = 412; // where the bottle, the cup and the glass stand on the counter
const tall = q => 26 + Math.min(q.ml, 120) * .45;
const onShelf = b => ({ bx: 245.6 + 40 * Math.min(9, Math.max(0, liquors().findIndex(x => x.id === b))), by: 34.6, br: 0, bs: .52 });
const onRack = q => { const L = cupsNow().slice(0, 8), i = Math.max(0, L.findIndex(x => x.id === q)); return { cx: 638 - (L.length - i) * (L.length > 5 ? 28 : 40), cy: 352, cr: 0 }; };
const grip = r => { const a = r.br * Math.PI / 180; return { hx: r.bx - Math.sin(a) * 92 * r.bs, hy: r.by + Math.cos(a) * 92 * r.bs }; }; // the hand on the bottle
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function camTween(c, to, ms) {
  const r = c.rig, from = { ...r }, t0 = performance.now(), me = c.tween = {};
  const frame = () => {
    if (c.tween !== me) return;
    const k = calm.matches ? 1 : Math.min(1, (performance.now() - t0) / ms), e = k * k * (3 - 2 * k);
    for (const p in to) r[p] = from[p] + (to[p] - from[p]) * e;
    const f = $('.feed'); if (f && ui.cam === c) f.innerHTML = camScene(c);
    if (k < 1) requestAnimationFrame(frame);
  };
  frame();
}
function camScene(c) {
  const run = c.run, st = run?.stage, r = c.rig, p = person(run?.who || c.who), B = S.bottles[r.bh], k = cup(r.ch), F = S.bottles[c.b] || B;
  const shape = 'M25 3h10v24c0 7 15 12 15 27v76a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V54c0-15 15-20 15-27z';
  const box = (x, y, w, h, t, cls = '', ty = y - 7) => `<g class="det ${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/><text x="${x + w / 2}" y="${ty}" text-anchor="middle">${esc(t)}</text></g>`;
  const mini = (text, x, y, s) => { const [n, d] = qrMods(text); return `<g transform="translate(${x} ${y}) scale(${s / (n + 4)})"><path fill="#fff" d="M0 0h${n + 4}v${n + 4}H0z"/><path transform="translate(2 2)" d="${d}"/></g>`; };
  const bottle = (b, qr) => `<path d="${shape}" fill="${esc(b.color)}"/><path d="${shape}" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="2"/><rect x="23" width="14" height="7" rx="2" fill="#8a6a45"/>${qr ? mini(qrText('bottle', b.id), 14, 70, 32) : ''}`;
  const jigger = (q, x, y, fill, a = 0) => { const h = tall(q), w = 28 + Math.min(q.ml, 120) * .25, f = h * .86 * fill; return `<g transform="rotate(${a} ${x} ${y - h / 2})"><path d="M${x - w / 2} ${y - h}h${w}l-${w * .16} ${h}h-${w * .68}z" fill="${cupHex(q)}" fill-opacity="${fill ? .55 : 1}" stroke="#fff" stroke-opacity=".5"/>${fill > .02 && F ? `<path d="M${x - w * .34 - w * .16 * f / h + 2} ${y - f - 2}h${w * .68 + w * .32 * f / h - 4}L${x + w * .34 - 2} ${y - 2}h-${w * .68 - 4}z" fill="${esc(F.color)}"/>` : ''}</g>`; };
  const hand = B ? grip(r) : r, cupAt = k && { lx: r.cx - 10, ly: r.cy - tall(k) / 2 }, left = cupAt || r;
  // shoulder, elbow, hand: two equal bones, with the elbow on the lower, outer side
  const arm = (s, hx, hy) => { const sx = r.x + s * 46, sy = 220 - bob, dx = hx - sx, dy = hy - sy, d = Math.hypot(dx, dy) || 1, q = Math.sqrt(Math.max(0, 74 * 74 - d * d / 4)) / d, [a, b] = [1, -1].map(i => [sx + dx / 2 - i * dy * q, sy + dy / 2 + i * dx * q]), e = a[1] + a[0] * s * .6 > b[1] + b[0] * s * .6 ? a : b;
    return `<path d="M${sx} ${sy}L${e[0]} ${e[1]}" stroke="#e9e2d8" stroke-width="22"/><path d="M${e[0]} ${e[1]}L${hx} ${hy}" stroke="#d9a679" stroke-width="15"/>`; };
  const bob = Math.abs(Math.sin(r.x / 17)) * 5, look = Math.max(-7, Math.min(7, (hand.hx - r.x - 60) / 14)), rack = cupsNow().slice(0, 8), top = r.cy - (k ? tall(k) : 0), mouth = r.from === 'b' ? [r.bx, r.by] : [GLASS, r.cy - (k ? tall(k) / 2 : 0)];
  const cap = { pour: run?.step?.n > 1 ? `Pour ${run.i} of ${run.step.n} · ${k?.ml} ml` : k ? `Pour · ${k.ml} ml` : `Pour · about ${run?.step?.ml} ml, no cup`, serve: 'From the cup to the glass' }[st];
  return `<rect width="640" height="380" fill="#191511"/><rect y="104" width="640" height="8" fill="#4a3826"/>
    ${liquors().slice(0, 10).map((b, i) => b === B ? '' : `<g transform="translate(${230 + i * 40} 33) scale(.52)">${bottle(b)}</g>`).join('')}
    ${p ? `<g class="p${p.c % 6}" transform="translate(${r.x} ${-bob})"><path d="M-60 310v-72a42 42 0 0 1 42-42h36a42 42 0 0 1 42 42v72z" fill="#e9e2d8"/><path d="M-34 310v-84l14-28h40l14 28v84z" fill="var(--pc)"/><path d="M-9 196l9 6 9-6v12l-9-6-9 6z" fill="#221a14"/>
      <circle cy="152" r="34" fill="#d9a679"/><path d="M-34 148a34 34 0 0 1 68 0c-18-12-50-12-68 0z" fill="#33241a"/><circle cx="${look - 10}" cy="156" r="3"/><circle cx="${look + 10}" cy="156" r="3"/><path d="M${look - 8} 168q8 7 16 0" fill="none" stroke="#5b3622" stroke-width="2.5" stroke-linecap="round"/>${mini(qrText('bartender', p.id), -20, 222, 40)}</g>` : '<text x="200" y="230" text-anchor="middle" class="dim">Nobody at the bar</text>'}
    <rect y="300" width="640" height="80" fill="#3a2b1d"/><rect y="300" width="640" height="4" fill="#6b5138"/>
    ${c.l || r.gl ? `<g opacity="${r.go}" transform="translate(${GLASS} ${r.gy})">${r.gl && r.mix ? `<path d="M-16 -2h32l${6 * r.gl} ${-60 * r.gl}h${-32 - 12 * r.gl}z" fill="${esc(r.mix)}" opacity=".85"/>` : ''}<path d="M-25 -72h50l-7 72h-36z" fill="#fff" fill-opacity=".1" stroke="#fff" stroke-opacity=".6" stroke-width="2"/></g>` : ''}
    ${rack.map(q => q === k ? '' : jigger(q, onRack(q.id).cx, 352, 0)).join('')}
    ${r.st > .02 && F ? `<rect x="${mouth[0] - 3}" y="${mouth[1]}" width="6" height="${Math.max(0, (r.from === 'b' && k ? r.cy : 298) - mouth[1])}" rx="3" fill="${esc(F.color)}" opacity="${r.st}"/>` : ''}
    ${p ? `<g fill="none" stroke-linecap="round">${arm(-1, left.lx, left.ly)}${arm(1, hand.hx, hand.hy)}</g>` : ''}
    ${k ? jigger(k, r.cx, r.cy, r.cf, r.cr) : ''}${B ? `<g transform="translate(${r.bx} ${r.by}) rotate(${r.br}) scale(${r.bs}) translate(-30 -3)">${bottle(B, true)}</g>` : ''}
    ${p ? `<g fill="#d9a679" stroke="#a9774e" stroke-width="1.5"><circle cx="${left.lx}" cy="${left.ly}" r="10"/><circle cx="${hand.hx}" cy="${hand.hy}" r="10"/></g>${st === 'badge' || !run ? box(r.x - 28, 214 - bob, 56, 56, `${nick(p)} · badge`, st === 'badge' ? 'new' : '', 290 - bob) : ''}` : ''}
    ${st === 'bottle' && B ? box(r.bx - 32, r.by - 4, 64, 164, `${B.name} · QR read`, 'new') : ''}${st === 'cup' && k ? box(r.cx - 32, top - 5, 64, r.cy - top + 10, `${cupName(k)} · color + QR`, 'new', 334) : ''}
    ${st === 'pour' ? (k ? box(r.cx - 42, top - 8, 84, r.cy - top + 12, '', 'new') : box(GLASS - 40, 222, 80, 82, '', 'bad')) : ''}${cap ? `<text class="cap ${st === 'pour' && !k ? 'bad' : ''}" x="310" y="334" text-anchor="middle">${cap}</text>` : ''}
    <g class="hud"><circle cx="18" cy="17" r="5" fill="#f0605d"/><text x="30" y="22">BAR CAMERA</text><text x="14" y="368">SIMULATION</text></g>`;
}
function camResult(c, rows) {
  if (!c.l) {
    if (c.waste) return `<span class="pill">Waste: ${esc(c.waste)}</span>`;
    return `<span class="pill red">⚠ No order</span>${counted(c) ? '<small class="muted">A count already took it out</small>' : `<div class="chips fix"><button class="btn tiny" data-a="camWaste" data-v="${c.id}" data-r="Spilled">It was a spill</button><button class="btn tiny" data-a="camWaste" data-v="${c.id}" data-r="Staff or tasting">Tasting</button></div>`}`;
  }
  const r = rows[c.l];
  if (!r) return '<span class="pill amber">Being made</span>';
  const x = r.diff[c.b];
  return !r.need[c.b] ? '<span class="pill red">⚠ Not in the recipe</span>' : Math.abs(x) <= TOL ? '<span class="pill green">✓ As ordered</span>' : `<span class="pill red">⚠ ${num(Math.abs(x))} ml ${x > 0 ? 'over' : 'short'}</span>`;
}
const camHint = () => S.cam.length ? '' : '<div class="banner">This demo was saved before the camera was added, so no drink is on camera yet. New ones will be. <button class="btn small primary" data-a="reset">Load demo data with camera</button></div>';
const camAlerts = () => noOrder().filter(c => c.t >= S.start && !counted(c)).length;
function camera() {
  const c = cam(), run = c.run;
  if (!run && c.who && !person(c.who)?.on) Object.assign(c, { who: null, l: null, b: null, cup: null, rig: newRig(-80) }); // the shift ended on another screen
  if (!run && c.l && !camFind(c.l)) c.l = null;
  if (!run && c.cup !== 'free' && (!cup(c.cup) || cup(c.cup).archived)) c.cup = null;
  const p = person(c.who), queue = p ? camQueue(p.id) : [], x = c.l && camFind(c.l), need = x ? camNeeds(x.l) : [], any = x && S.cam.some(e => e.l === c.l), busy = run?.busy, dis = busy ? 'disabled' : '', warn = p && camWarn(c), k = cup(c.cup);
  const step = (n, t, on, body) => `<section class="cstep ${on ? '' : 'off'}"><h3><i>${n}</i>${t}</h3>${on ? body() : ''}</section>`;
  const pick = (a, v, on, body) => `<button class="chip ${on ? 'on' : ''}" aria-pressed="${!!on}" data-a="${a}" data-v="${v}" ${dis}>${body}</button>`;
  const ok = (t, v) => `<div class="seen ${v ? 'ok' : ''}"><small>${t}</small><b>${v || '—'}</b></div>`;
  const rows = Object.fromEntries(madeDrinks().map(r => [r.l, r]));
  return `<header class="top"><div><h1>📷 Camera</h1><p class="muted">A simulated camera over the bar. It reads the QR labels and the cup colors, and watches each pour</p></div>
      <button class="btn small" data-a="qrAll">🖨️ Print all QR labels</button></header>${camHint()}
    <div class="camwrap"><div class="cam-l"><div class="feedbox"><svg viewBox="0 0 640 380" class="feed" role="img" aria-label="Simulated camera picture of the bar">${camScene(c)}</svg></div>
      <div class="seenrow">${ok('Bartender', p && esc(nick(p)))}${ok('Order', x ? `${x.o.table} · ${x.l.qty}× ${esc(x.l.name)}` : p ? 'No order' : '')}${ok('Bottle', S.bottles[c.b] && esc(S.bottles[c.b].name))}${ok('Cup', k ? dot(cupHex(k)) + cupName(k) : c.cup === 'free' ? 'No cup' : '')}</div>
      ${warn ? `<div class="infobox warn" id="camwarn" role="status">⚠ ${esc(warn)}</div>` : ''}</div>
    <div class="cam-r">
      ${step(1, 'Show a badge', true, () => `<div class="chips">${staffNow().map(w => pick('camBadge', w.id, w.id === c.who, `${esc(nick(w))}${w.on ? '' : ' <small>starts the shift</small>'}`)).join('') || '<span class="muted">Register a bartender first</span>'}${p ? `<button class="link" data-a="camOut" ${dis}>End ${esc(nick(p))}'s shift</button>` : ''}</div>`)}
      ${step(2, 'Pick a drink', p, () => `<div class="chips">${queue.map(({ o, l }) => pick('camOrder', l.id, l.id === c.l, `${o.table} · ${l.qty}× ${esc(l.name)}`)).join('')}${pick('camOrder', '', !c.l, 'No order')}</div>
        ${x ? `<div class="recipe">${need.map(u => `<div><b>${esc(S.bottles[u.b].name)}</b> ${num(u.saw)} of ${num(u.ml)} ml ${u.left > TOL ? planTags(u.plan) : u.left < -TOL ? '<span class="pill red">Over</span>' : '<span class="pill green">✓</span>'}</div>`).join('')}</div>
          ${need.some(u => u.left > TOL) ? `<div class="chips play"><small>Play it:</small>${[['right', '▶ Right pour'], ['over', '▶ Pours too much'], ['free', '▶ Without a cup']].map(([v, t]) => `<button class="btn small" data-a="camAuto" data-v="${v}" ${dis}>${t}</button>`).join('')}</div>` : ''}` : queue.length ? '' : '<p class="muted small-note">No drinks with liquor are waiting. Send one from a table.</p>'}`)}
      ${step(3, 'Take a bottle', p, () => `<div class="chips">${liquors().map(b => pick('camBottle', b.id, b.id === c.b, dot(b.color) + esc(b.name))).join('')}</div>`)}
      ${step(4, 'Take a cup and pour', p, () => `<div class="chips">${cupsNow().map(q => pick('camCup', q.id, q.id === c.cup, dot(cupHex(q)) + q.ml + ' ml')).join('')}${pick('camCup', 'free', c.cup === 'free', 'No cup')}</div>
        <div class="row act"><button class="btn primary grow" data-a="camPour" ${busy || !S.bottles[c.b] || !c.cup ? 'disabled' : ''}>${busy ? 'Watching…' : 'Pour'}</button>${x ? `<button class="btn green grow" data-a="camDone" ${busy || !any ? 'disabled' : ''}>✓ Drink is ready</button>` : ''}</div>`)}
    </div></div>
    <h3 class="sec">What the camera saw</h3>
    <div class="table-wrap"><table class="data"><tr><th>Time</th><th>Who</th><th>For</th><th>Bottle</th><th>Cup</th><th class="r">Amount</th><th>Result</th></tr>
      ${S.cam.slice(0, ui.camAll ? 100 : 12).map(e => `<tr><td>${when(e.t)}</td><td>${whoName(e.who) || '—'}</td><td>${e.l ? `${e.table} · ${esc(e.what)}` : '—'}</td><td>${esc(S.bottles[e.b].name)}</td><td>${e.cn ? `${e.n} × ${esc(e.cn)}` : '<span class="pill amber">No cup</span>'}</td><td class="r">${e.cn ? '' : '≈ '}${num(e.ml)} ml</td><td>${camResult(e, rows)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nothing yet</td></tr>'}</table></div>
    ${S.cam.length > 12 ? `<button class="btn small more" data-a="camAll">${ui.camAll ? 'Show fewer' : 'Show more'}</button>` : ''}`;
}
const camPaint = () => { save(); if (ui.view === 'camera') render(); else $('#nav').innerHTML = nav(); };
// Runs one job: a list of moves. A new job takes over from the pose the last one left; a reset stops it. `busy` = the buttons wait for it.
async function camDo(job, busy, who) {
  const c = cam(), r = c.rig, run = c.run = { busy, who }, alive = () => ui.cam === c && c.run === run;
  const go = async (to, long = 1) => { camTween(c, to, camMs * long); await new Promise(f => setTimeout(f, camMs * long)); if (!alive()) return false; c.tween = null; return Object.assign(r, to); };
  const mark = (stage, step) => { Object.assign(run, { stage, step }); camPaint(); };
  // Changes what is in the hands: puts back what is not needed and fetches what is
  const hold = async (b, k) => {
    if (r.ch && r.ch !== k) { if (!await go({ ...onRack(r.ch), cf: 0, st: 0, x: Math.min(540, onRack(r.ch).cx - 60) }, .7)) return; Object.assign(r, { ch: null, lx: r.cx - 10, ly: 330 }); }
    if (r.bh && r.bh !== b) { const s = onShelf(r.bh); if (!await go({ ...s, st: 0, x: s.bx - 70, ...(!r.ch && { lx: s.bx - 130, ly: 288 }) }, .9)) return; Object.assign(r, grip(r), { bh: null }); }
    if (b && r.bh !== b) { const s = onShelf(b); mark('reach'); if (!await go({ ...rest(s.bx - 70), ...grip(s) }, .9)) return; Object.assign(r, s, { bh: b }); }
    if (b && (r.bx !== STAND.bx || r.br)) { if (!await go({ ...STAND, x: 400, lx: 340, ly: 288 }, .8)) return; mark('bottle'); if (!await go({}, .7)) return; }
    if (k && r.ch !== k) { const s = onRack(k), x = Math.min(540, s.cx - 10); mark('reach'); if (!await go({ ...rest(x), lx: s.cx - 10, ly: 352 - tall(cup(k)) / 2 }, .7)) return; Object.assign(r, s, { ch: k, cf: 0 }); }
    if (k && r.cx !== SPOT.cx) { if (!await go({ ...SPOT, ...rest(290) }, .8)) return; mark('cup'); if (!await go({}, .7)) return; }
    return true;
  };
  if (await job({ c, r, run, go, mark, hold }) === false || !alive()) return;
  c.run = null; camPaint();
}
const camHold = () => camDo(({ c, hold }) => hold(c.b, cup(c.cup)?.id || null));
// Everything back in its place; `served` first slides the finished drink to the guest
const camTidy = served => camDo(async ({ r, go, hold }) => {
  if (served) { if (!await go({ ...(r.ch && SPOT), ...(r.bh && STAND), x: 300 }, .5) || !await go({}, .4) || !await go({ gy: 372, go: 0 }, .7)) return false; Object.assign(r, { gl: 0, gy: 300, go: 1 }); }
  return await hold(null, null) && await go(rest(HOME), .6);
});
const camPlay = (steps, finish) => camDo(async ({ c, r, run, go, mark, hold }) => {
  if (r.go < 1) Object.assign(r, { gl: 0, gy: 300, go: 1 }); // the last glass was still on its way out
  for (const s of steps) {
    c.b = s.b; c.cup = s.c?.id || 'free';
    if (!await hold(s.b, s.c?.id || null)) return false;
    const need = c.l && camFind(c.l) ? sum(camNeeds(camFind(c.l).l), u => u.ml) : 200, pace = Math.min(1, 3 / s.n), color = S.bottles[s.b].color;
    for (run.i = 1; run.i <= s.n; run.i++) {
      const more = { gl: Math.min(1, r.gl + s.ml / s.n / need * .75) };
      mark('pour', s); r.from = 'b';
      if (s.c) {
        if (!await go({ ...SPOT, ...rest(280), bx: SPOT.cx, by: 300 - tall(s.c) - 32, br: -118 }, .6 * pace) || !await go({ st: 1 }, .1 * pace) || !await go({ cf: 1 }, .9 * pace) || !await go({ st: 0 }, .1 * pace)) return false;
        mark('serve', s);
        if (!await go({ ...STAND, x: 305, cx: GLASS - 22, cy: 222 }, .5 * pace) || !await go({ cr: 100 }, .3 * pace)) return false;
        Object.assign(r, { from: 'c', mix: color });
        if (!await go({ st: 1, cf: 0, ...more }, .6 * pace) || !await go({ st: 0, cr: 0 }, .2 * pace)) return false;
      } else { // straight from the bottle into the glass
        if (!await go({ ...rest(360), bx: GLASS, by: 200, br: -118 }, .6)) return false;
        r.mix = color; if (!await go({ st: 1 }, .1) || !await go(more, 1.3) || !await go({ st: 0 }, .1) || !await go({ ...STAND, x: 400, lx: 340 }, .4)) return false;
      }
    }
    const x = c.l && camFind(c.l), gone = c.l && !x;
    if (gone) { c.l = null; toast('That drink left the Bar screen, so this pour has no order', 'err'); }
    if (x?.l.status === 'pendiente') advance(x.l, c.who);
    camLog({ who: c.who, b: s.b, c: s.c, n: s.n, ml: s.ml, ...(x && { l: x.l.id, table: x.o.table, what: `${x.l.qty}× ${x.l.name}` }) });
    if (gone) break;
  }
  if (finish && c.l) { A.camDone(); camPaint(); }
}, true);
Object.assign(A, {
  camBadge: d => {
    Object.assign(cam(), { who: null, l: null, b: null, cup: null, rig: newRig(-80) });
    camDo(async ({ c, go, mark }) => {
      if (!await go(rest(HOME), 1)) return false;
      mark('badge'); if (!await go({}, .8)) return false;
      const p = person(d.v); if (!p || p.archived) return;
      c.who = p.id; if (!p.on) { p.on = Date.now(); toast(`${nick(p)}'s shift started`, 'ok'); }
    }, true, d.v);
  },
  camOut: () => {
    const c = cam(), p = person(c.who); p.on = null; Object.assign(c, { who: null, l: null, b: null, cup: null }); toast(`${nick(p)}'s shift ended`, 'ok');
    camDo(async ({ go, hold }) => await hold(null, null) && await go(rest(-80), 1), false, p.id);
  },
  camOrder: d => { const c = cam(); Object.assign(c, { l: d.v || null, b: null, cup: null }); Object.assign(c.rig, { gl: 0, gy: 300, go: 1 }); camTidy(); },
  camBottle: d => { cam().b = d.v; camHold(); },
  camCup: d => { cam().cup = d.v; camHold(); },
  camPour: () => {
    const c = cam(), k = cup(c.cup), x = c.l && camFind(c.l), left = x && camNeeds(x.l).find(u => u.b === c.b)?.left;
    camPlay([{ b: c.b, c: k, n: 1, ml: k ? k.ml : left > 0 ? Math.round(left * 1.1) : FREE }]);
  },
  camAuto: d => {
    const N = camNeeds(camFind(cam().l).l).filter(u => u.left > TOL), extra = cupsNow()[1] || cupsNow()[0];
    if (d.v !== 'free' && !extra) return toast('Register a cup first', 'err');
    const steps = N.flatMap(u => d.v === 'free' ? [{ b: u.b, n: 1, ml: Math.round(u.left * 1.1) }] : u.plan.map(({ c, n }) => ({ b: u.b, c, n })));
    if (d.v === 'over') steps.splice(N[0].plan.length, 0, { b: N[0].b, c: extra, n: 1 });
    camPlay(steps, true);
  },
  camDone: () => {
    const c = cam(), x = camFind(c.l); if (!x) return;
    if (x.l.status === 'preparando') advance(x.l);
    const bad = Object.entries(madeDrinks().find(y => y.l === x.l.id).diff).filter(([, ml]) => Math.abs(ml) > TOL);
    toast(bad.length ? `⚠ ${bad.map(([b, ml]) => `${S.bottles[b].name}: ${Math.abs(ml)} ml ${ml > 0 ? 'over' : 'short'}`).join(', ')}` : '✓ Poured as ordered', bad.length ? 'err' : 'ok');
    Object.assign(c, { l: null, b: null, cup: null }); camTidy(true);
  },
  camWaste: d => {
    const e = S.cam.find(x => x.id === d.v);
    if (counted(e)) return toast('A count already took it out of stock', 'err');
    if (!breakStock(e.b, e.ml, 0, d.r, e.who)) return toast('There is not that much in stock', 'err');
    e.waste = d.r; toast(`${e.ml} ml of ${S.bottles[e.b].name} recorded as waste`, 'ok');
  },
  camAll: () => { ui.camAll = !ui.camAll; },
});

// Demo data: films the replayed week. Gin and whisky stay exact, so their two counts tell a clear story: the camera saw the missing gin, not the whisky.
function filmWeek() {
  const T = madeDrinks().filter(r => r.who).sort((a, b) => a.t - b.t), by = ml => S.cups.find(c => c.ml === ml), ago = m => Date.now() - m * 60000;
  T.forEach((r, i) => {
    const exact = r.need.ginebra || r.need.whisky, qty = parseInt(r.what), base = { t: r.t + 2 * 60000, who: r.who, l: r.l, table: r.table, what: r.what };
    if (i % 23 === 7) return; // made out of the camera's view
    Object.entries(r.need).sort((x, y) => y[1] - x[1]).forEach(([b, ml], j) => { // the main liquor first
      if (!exact && i % 19 === 3) return camLog({ ...base, b, ml: Math.round(ml * 1.1) });
      cupPlan(ml / qty).forEach(({ c, n }) => camLog({ ...base, b, c, n: n * qty }));
      if (!exact && !j && (i % 11 === 4 || (r.table === 'M2' && r.t > ago(60)))) camLog({ ...base, b, c: by(30) });
    });
  });
  camLog({ t: ago(150), who: 'luis', b: 'ron', c: by(45) }).waste = 'Spilled';
  camLog({ t: ago(130), who: 'luis', b: 'ginebra', c: by(45) });
  camLog({ t: ago(25), who: 'ana', b: 'tequila', c: by(45) });
  S.cam.sort((a, b) => b.t - a.t);
}

// ---------- usage report ----------
REPORTS.usage = () => {
  const { R, free, C, items, people } = usage(since()), none = '<span class="muted">—</span>', T = (L, k) => sum(L, r => r[k]);
  const ml = (v, cls = '') => `<td class="r ${v ? cls : ''}">${v ? (v < 0 ? '−' : '') + num(Math.abs(v)) + ' ml' : none}</td>`;
  const on = R.filter(r => r.at), right = on.filter(isRight).length, beyond = T(people, 'over') + T(people, 'none'), left = T(items, 'left');
  const issues = [...on.filter(r => !isRight(r) || r.free).map(r => ({ t: r.at, r })), ...free.map(c => ({ t: c.t, c }))].sort((a, b) => b.t - a.t);
  const list = o => Object.entries(o).filter(([, v]) => v).map(([b, v]) => `${esc(S.bottles[b].name)} ${num(v)} ml`).join('<br>') || '—';
  const row = (name, r, cls = '') => `<tr class="${cls}"><td>${name}</td>${ml(r.need)}${ml(r.saw)}${ml(r.extra, 'neg')}${ml(r.none, 'neg')}${ml(r.off)}${ml(r.waste)}<td class="r">${r.counts ? num(r.missing) + ' ml' : '<span class="muted">Not counted</span>'}</td>${ml(r.left, 'neg')}${ml(r.next)}</tr>`;
  const prow = r => `<tr><td>${r.p ? esc(r.p.name) : 'No name'}</td><td class="r">${r.on}</td><td class="r">${pctOf(r.right, r.on)}</td>${ml(r.over, 'neg')}${ml(r.none, 'neg')}<td class="r ${r.free ? 'neg' : ''}">${r.free || none}</td><td class="r">${r.off || none}</td><td class="r">${r.cost ? money(r.cost) : none}</td></tr>`;
  return `${camHint()}<div class="stats"><div class="stat"><span>Drinks on camera</span><b>${pctOf(on.length, R.length)}</b><small>${on.length} of ${R.length} drinks with liquor</small></div>
      <div class="stat"><span>Poured as ordered</span><b>${pctOf(right, on.length)}</b><small>within ${TOL} ml of the recipe</small></div>
      <div class="stat ${beyond ? 'warnc' : ''}"><span>Poured beyond the orders</span><b>${num(beyond)} ml</b><small>${money(T(people, 'cost'))} of liquor, seen by the camera</small></div>
      <div class="stat ${left ? 'warnc' : ''}"><span>Missing, not explained</span><b>${num(left)} ml</b><small>${money(sum(items, r => valueOf(r.b, r.left)))} missing at a count, never seen on camera</small></div></div>
    <h3 class="sec">Orders, camera and inventory</h3>
    <p class="muted small-note">On camera = ordered + extra in drinks + no order − not on camera. Drinks still waiting or being made are not included, and neither are whole bottles and beers. “Expect next” is what the next count should find missing.</p>
    <div class="table-wrap"><table class="data"><tr><th>Liquor</th><th class="r">Ordered</th><th class="r">On camera</th><th class="r">Extra in drinks</th><th class="r">No order</th><th class="r">Not on camera</th><th class="r">Waste recorded</th><th class="r">Missing at count</th><th class="r">Not explained</th><th class="r">Expect next</th></tr>
      ${items.map(r => row(esc(r.b.name), r)).join('')}${row('Total', Object.fromEntries(['need', 'saw', 'extra', 'none', 'off', 'waste', 'counts', 'missing', 'left', 'next'].map(k => [k, T(items, k)])), 'total')}</table></div>
    <h3 class="sec">By bartender</h3>
    <div class="table-wrap"><table class="data"><tr><th>Bartender</th><th class="r">Drinks on camera</th><th class="r">As ordered</th><th class="r">Over the recipe</th><th class="r">No order</th><th class="r">Pours without a cup</th><th class="r">Drinks not on camera</th><th class="r">Cost of the extra</th></tr>
      ${people.map(prow).join('') || '<tr><td colspan="8" class="muted">No drinks yet</td></tr>'}</table></div>
    <h3 class="sec">Counts, and what the camera explains</h3>
    <div class="table-wrap"><table class="data"><tr><th>Counted</th><th>Liquor</th><th class="r">Missing</th><th class="r">Extra seen on camera</th><th class="r">Not explained</th></tr>
      ${C.map(c => `<tr><td>${when(c.m.t)}</td><td>${esc(S.bottles[c.m.b].name)}</td>${ml(c.missing)}${ml(c.seen)}${c.left ? ml(c.left, 'neg') : '<td class="r"><span class="pill green">✓ Nothing</span></td>'}</tr>`).join('') || '<tr><td colspan="5" class="muted">No bottle was counted in this period</td></tr>'}</table></div>
    <h3 class="sec">Pours to review</h3>
    <div class="table-wrap"><table class="data"><tr><th>Time</th><th>Who</th><th>Drink</th><th>Recipe</th><th>On camera</th><th>Why</th></tr>
      ${issues.slice(0, 30).map(({ t, r, c }) => `<tr><td>${when(t)}</td><td>${whoName((r || c).who) || '—'}</td><td>${r ? `${r.table} · ${esc(r.what)}` : '—'}</td><td>${r ? list(r.need) : '—'}</td><td>${list(r ? r.saw : { [c.b]: c.ml })}</td><td>${[r && !isRight(r) && 'Different amount', r?.free && 'No cup', c && 'No order'].filter(Boolean).map(x => `<span class="pill red">${x}</span>`).join(' ')}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Every pour matched its order</td></tr>'}</table></div>
    ${issues.length > 30 ? `<p class="muted small-note">Latest 30 of ${issues.length}.</p>` : ''}`;
};
REP_TABS.splice(4, 0, ['usage', 'Usage']);
CSV.usage = () => [['Liquor', 'Ordered ml', 'On camera ml', 'Extra in drinks ml', 'No order ml', 'Not on camera ml', 'Waste recorded ml', 'Counts', 'Missing at count ml', 'Not explained ml', 'Expect next ml'], ...usage(since()).items.map(r => [r.b.name, r.need, r.saw, r.extra, r.none, r.off, r.waste, r.counts, r.missing, r.left, r.next])];
Object.assign(VIEWS, { camera, cups });
