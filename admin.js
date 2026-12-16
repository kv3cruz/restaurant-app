'use strict';
// Back office: products (with recipes that take from parent stock), bartenders, inventory and reports.

const when = t => t >= S.start ? hhmm(t) : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + hhmm(t);
const pctOf = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '—';
const share = (b, ml) => +(ml / b.ml * 100).toFixed(1); // % of one bottle
const opt = (v, t, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`;
const fld = (label, path, val, attrs = '', after = '') => `<label class="fld"><span>${label}</span><span class="in"><input data-f="${path}" value="${esc(val)}" autocomplete="off" ${attrs}>${after}</span></label>`;
const NUM = 'type="number" min="0" inputmode="decimal"';
const errBox = m => `<div class="infobox err" id="merr" role="alert" ${m.err ? '' : 'hidden'}>${esc(m.err || '')}</div>`;
const dialog = (cls, label, body) => `<div class="sheet ${cls}" role="dialog" aria-label="${esc(label)}"><button class="x" data-a="close" aria-label="Close">✕</button>${body}</div>`;
const seg = (a, cur, opts) => `<div class="seg">${opts.map(([v, t]) => `<button class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}" data-a="${a}" data-v="${v}">${t}</button>`).join('')}</div>`;

// ---------- parent and child rules ----------
const takes = u => { const b = S.bottles[u.b]; return u.whole ? b.kind === 'unit' ? `${u.whole} ${u.whole === 1 ? 'unit' : 'units'}` : `${u.whole} sealed` : `${u.ml} ml (${share(b, u.ml)}%)`; };
const childrenOf = id => S.items.flatMap(it => it.variants.flatMap(v => v.uses.filter(u => u.b === id).map(u => ({ it, v, u }))));
const usedBy = id => [...new Set(childrenOf(id).map(c => c.it))];
const openLines = () => Object.values(S.orders).flatMap(o => o.lines);
const hasMoves = id => [...S.moves, ...S.cam].some(m => m.b === id);
const wasSold = id => openLines().some(l => l.item === id) || S.history.some(t => t.lines.some(l => l.item === id));
const unitCost = v => sum(usesCost(S.bottles, v.uses)) + Math.round((v.extra || 0) * 100);
const marginOf = v => { const net = netOf(Math.round(v.price * 100)); return net ? (net - unitCost(v)) / net * 100 : 0; };

// ---------- photos (uploaded ones live next to the data, one key each) ----------
function cleanPhotos() { // drop uploaded photos no product or bartender uses any more
  const used = new Set([...S.items, ...S.staff].map(i => 'pos-img-' + i.photo));
  Object.keys(localStorage).filter(k => k.startsWith('pos-img-') && !used.has(k)).forEach(k => localStorage.removeItem(k));
}
async function shrinkPhoto(file) { // ~640 px JPEG, so dozens fit in browser storage
  const bmp = await createImageBitmap(file), k = Math.min(1, 640 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

function storePhoto(m, id) { // returns the photo's key, or null (with a message) when the browser is full
  const key = `@${id}-${++S.seq}`;
  try { localStorage.setItem('pos-img-' + key, m.newPhoto); return key; } catch { m.err = 'This browser is out of space for photos. Use a smaller one, or remove other uploaded photos.'; return null; }
}

// ---------- products ----------
function productList() {
  const q = ui.pq.trim().toLowerCase();
  const list = S.items.filter(it => (ui.pcat === 'all' || (ui.pcat === 'hidden' ? it.hidden : it.cat === ui.pcat)) && (!q || it.name.toLowerCase().includes(q)));
  return list.map(it => {
    const P = it.variants.map(v => v.price), lo = Math.min(...P), hi = Math.max(...P), M = it.variants.map(marginOf), mlo = Math.round(Math.min(...M)), mhi = Math.round(Math.max(...M));
    const v = it.variants[0], left = yieldOf(S.bottles, v), btn = (a, t) => `<button class="btn tiny" data-a="${a}" data-i="${it.id}">${t}</button>`;
    return `<div class="prow ${it.hidden ? 'off' : ''}" data-p="${it.id}">${img(it)}
      <div class="p-main"><b>${esc(it.name)}</b><span class="muted">${CATS[it.cat].name}${it.hidden ? ' · <span class="pill">Hidden from the menu</span>' : ''}</span>
        ${v.uses.length ? `<span class="b-yield">${v.uses.map(u => `<span class="tag">↳ ${esc(S.bottles[u.b].name)} · ${takes(u)}</span>`).join('')}</span>` : ''}</div>
      <div class="p-num"><small>Price</small><b>${money(Math.round(lo * 100))}${hi > lo ? ` – ${money(Math.round(hi * 100))}` : ''}</b></div>
      <div class="p-num"><small>Margin</small><b class="${mlo < 50 ? 'neg' : ''}">${mlo === mhi ? mlo : `${mlo}–${mhi}`}%</b></div>
      <div class="p-num"><small>Left to sell</small><b class="${left === 0 ? 'bad' : ''}">${left == null ? '<span class="muted">Not tracked</span>' : num(left) + (v.name ? ' × ' + esc(v.name) : '')}</b></div>
      <div class="p-act">${btn('pEdit', 'Edit')}${btn('pDup', 'Duplicate')}${btn('pHide', it.hidden ? 'Show' : 'Hide')}${btn('pDel', 'Delete')}</div></div>`;
  }).join('') || '<p class="muted pad">No products here</p>';
}
function productos() {
  const hid = S.items.filter(i => i.hidden).length;
  return `<header class="top"><div><h1>🍽️ Products</h1><p class="muted">${S.items.length} products · menu, prices, photos and what each sale takes from inventory</p></div>
      <div class="row"><input class="search" id="pq" placeholder="Search products…" value="${esc(ui.pq)}" aria-label="Search products"><button class="btn primary" data-a="pNew">+ New product</button></div></header>
    <div class="cats"><button class="cat ${ui.pcat === 'all' ? 'on' : ''}" data-a="pcat" data-c="all">All</button>${SEED.categories.map(c => `<button class="cat ${ui.pcat === c.id ? 'on' : ''}" data-a="pcat" data-c="${c.id}">${c.emoji} ${c.name}</button>`).join('')}${hid ? `<button class="cat ${ui.pcat === 'hidden' ? 'on' : ''}" data-a="pcat" data-c="hidden">Hidden (${hid})</button>` : ''}</div>
    <div class="plist" id="plist">${productList()}</div>`;
}

// The editor works on a draft (ui.modal.d) with text values; nothing changes until Save.
const draftUse = u => ({ b: u.b, mode: u.whole ? 'whole' : 'ml', n: String(u.whole || u.ml), unit: S.bottles[u.b]?.kind === 'unit' });
const toDraft = it => ({ id: it.id, name: it.name, desc: it.desc, cat: it.cat, emoji: it.emoji, photo: it.photo, contain: it.contain,
  variants: it.variants.map(v => ({ k: v.k, name: v.name, label: v.label, price: String(v.price), extra: String(v.extra || 0), uses: v.uses.map(draftUse) })),
  groups: it.groups.map(g => ({ name: g.name, min: g.min, max: String(g.max), options: g.options.map(o => [o[0], String(o[1])]) })) });
const blankVariant = () => ({ k: 'v' + (++S.seq), name: '', label: '', price: '', extra: '0', uses: [] });
const readUse = u => ({ b: u.b, [u.mode]: Math.round(parseFloat(u.n)) || 0 });
function calcHTML(v) { // live cost, margin and stock under each size
  const uses = v.uses.filter(u => S.bottles[u.b]).map(readUse).filter(u => u.ml > 0 || u.whole > 0), x = { price: parseFloat(v.price) || 0, extra: parseFloat(v.extra) || 0, uses };
  const left = yieldOf(S.bottles, x);
  return `<span>Cost <b>${money(unitCost(x))}</b></span><span>Margin <b>${x.price ? marginOf(x).toFixed(0) + '%' : '—'}</b></span><span>${left == null ? 'Inventory not tracked' : `<b>${num(left)}</b> left to sell`}</span>`;
}
MODALS.product = m => {
  const d = m.d, multi = d.variants.length > 1 || m.named, stock = stockList();
  const use = (u, i, j) => {
    const b = S.bottles[u.b], p = `variants.${i}.uses.${j}`, unit = b?.kind === 'unit';
    const sel = (list, t) => list.length ? `<optgroup label="${t}">${list.map(x => opt(x.id, x.name, u.b)).join('')}</optgroup>` : '';
    return `<div class="use"><select data-f="${p}.b" aria-label="Parent item"><option value="">Choose parent item…</option>${sel(stock.filter(x => x.kind !== 'unit'), 'Bottles')}${sel(stock.filter(x => x.kind === 'unit'), 'Units')}</select>
      ${b ? `${unit ? '' : `<select data-f="${p}.mode" aria-label="How it is taken">${opt('ml', 'Pour', u.mode)}${opt('whole', 'Whole bottle', u.mode)}</select>`}
        <span class="in"><input data-f="${p}.n" ${NUM} step="1" value="${esc(u.n)}" aria-label="Amount"><em>${unit ? 'units' : u.mode === 'whole' ? 'bottles' : 'ml'}</em></span>
        ${u.mode === 'ml' ? `<span class="in"><input data-pct="${i}.${j}" ${NUM} step="0.1" value="${share(b, parseFloat(u.n) || 0)}" aria-label="Percent of the bottle"><em>%</em></span>` : ''}` : ''}
      <button class="link" data-a="uDel" data-i="${i}" data-j="${j}" aria-label="Remove parent item">✕</button></div>`;
  };
  const variant = (v, i) => `<div class="vbox">
      ${multi ? `<div class="f3">${fld('Size name', `variants.${i}.name`, v.name, 'placeholder="e.g. Glass"')}${fld('Detail', `variants.${i}.label`, v.label, 'placeholder="e.g. 2 oz"')}<button class="link" data-a="vDel" data-i="${i}">Remove size</button></div>` : ''}
      <div class="f2">${fld('Price', `variants.${i}.price`, v.price, NUM + ' step="0.5" placeholder="0.00"', '<em>$</em>')}${fld('Other ingredients cost', `variants.${i}.extra`, v.extra, NUM + ' step="0.05"', '<em>$</em>')}</div>
      <div class="lbl">Takes from inventory per sale</div>${v.uses.map((u, j) => use(u, i, j)).join('')}
      <button class="btn tiny" data-a="uAdd" data-i="${i}">+ Parent item</button><div class="calc" data-calc="${i}">${calcHTML(v)}</div></div>`;
  const group = (g, i) => `<div class="vbox"><div class="f3">${fld('Group name', `groups.${i}.name`, g.name, 'placeholder="e.g. Extras"')}${fld('Choose up to', `groups.${i}.max`, g.max, NUM + ' step="1"')}<button class="link" data-a="gDel" data-i="${i}">Remove group</button></div>
      <button class="chip ${g.min ? 'on' : ''}" data-a="gReq" data-i="${i}" aria-pressed="${!!g.min}">${g.min ? '✓ Required' : 'Optional'}</button>
      ${g.options.map((o, j) => `<div class="use">${fld('Option', `groups.${i}.options.${j}.0`, o[0])}${fld('Extra price', `groups.${i}.options.${j}.1`, o[1], NUM + ' step="0.5"', '<em>$</em>')}<button class="link" data-a="oDel" data-i="${i}" data-j="${j}" aria-label="Remove option">✕</button></div>`).join('')}
      <button class="btn tiny" data-a="oAdd" data-i="${i}">+ Option</button></div>`;
  const src = m.newPhoto || photoSrc(d);
  return dialog('editor', 'Product', `<h2>${d.id ? 'Edit product' : 'New product'}</h2>
    <div class="ed-top"><div class="ed-photo">${img(d, src)}<label class="btn small">📷 ${src ? 'Change' : 'Upload'} photo<input class="vh" type="file" id="photo" accept="image/*"></label>${src ? '<button class="link" data-a="photoDel">Remove photo</button>' : ''}</div>
      <div class="ed-main">${fld('Name', 'name', d.name, 'maxlength="60"')}${fld('Description', 'desc', d.desc, 'maxlength="140"')}
        <div class="f2"><label class="fld"><span>Category</span><select data-f="cat">${SEED.categories.map(c => opt(c.id, c.name, d.cat)).join('')}</select></label>${fld('Emoji (when there is no photo)', 'emoji', d.emoji, 'maxlength="8"')}</div></div></div>
    <h4>${multi ? 'Sizes, prices and recipe' : 'Price and recipe'}</h4>${d.variants.map(variant).join('')}
    <div class="chips"><button class="btn small" data-a="vAdd">+ Add a size</button>${Object.entries(PREP_SIZES).filter(([k]) => !d.variants.some(v => v.k === k)).map(([k, s]) => `<button class="chip" data-a="vAdd" data-k="${k}">+ ${s[0]}</button>`).join('')}</div>
    <h4>Add-ons <small>choices like doneness, sides or extras</small></h4>${d.groups.map(group).join('')}<button class="btn small" data-a="gAdd">+ Add-on group</button>
    <div class="ed-foot">${errBox(m)}<div class="row"><button class="btn" data-a="close">Cancel</button><button class="btn primary grow" data-a="pSave">Save product</button></div></div>`);
};
// Returns the clean product, or a message saying what to fix
function readProduct(d, named) {
  const bad = x => !(parseFloat(x) >= 0), name = d.name.trim();
  if (!name) return 'Give the product a name.';
  if (S.items.some(i => i.id !== d.id && i.name.toLowerCase() === name.toLowerCase())) return `There is already a product called “${name}”.`;
  const multi = d.variants.length > 1 || named, seen = new Set();
  for (const v of d.variants) {
    const at = multi ? ` for “${v.name.trim() || 'the unnamed size'}”` : '';
    if (multi && !v.name.trim()) return 'Every size needs a name.';
    if (seen.has(v.name.trim().toLowerCase())) return `Two sizes are called “${v.name.trim()}”.`;
    seen.add(v.name.trim().toLowerCase());
    if (bad(v.price)) return `Enter a price${at}.`;
    if (v.extra !== '' && bad(v.extra)) return `The other ingredients cost${at} is not valid.`;
    if (v.uses.some(u => !S.bottles[u.b])) return `Choose the parent item${at}, or remove the empty row.`;
    if (v.uses.some(u => { const r = readUse(u); return !((r.ml || r.whole) >= 1); })) return `Enter how much each sale takes${at}.`;
    if (new Set(v.uses.map(u => u.b)).size < v.uses.length) return `The same parent item appears twice${at}.`;
  }
  for (const g of d.groups) {
    if (!g.name.trim()) return 'Every add-on group needs a name.';
    if (!g.options.length || g.options.some(o => !o[0].trim())) return `Every option in “${g.name}” needs a name.`;
    if (g.options.some(o => o[1] !== '' && bad(o[1]))) return `Check the extra prices in “${g.name}”.`;
    if (!(parseInt(g.max) >= 1)) return `“${g.name}” must allow at least 1 choice.`;
  }
  const cents = x => Math.round((parseFloat(x) || 0) * 100) / 100;
  return { name, desc: d.desc.trim(), cat: d.cat, emoji: d.emoji.trim() || CATS[d.cat].emoji, photo: d.photo, contain: d.contain,
    variants: d.variants.map(v => ({ k: multi ? (v.k === 'one' ? 'v' + (++S.seq) : v.k) : 'one', name: multi ? v.name.trim() : '', label: multi ? v.label.trim() : '', price: cents(v.price), extra: cents(v.extra), uses: v.uses.map(readUse) })),
    groups: d.groups.map(g => ({ name: g.name.trim(), min: g.min ? 1 : 0, max: Math.min(parseInt(g.max), g.options.length), options: g.options.map(o => [o[0].trim(), cents(o[1])]) })) };
}
const editProduct = (d, dirty = false) => { ui.modal = { type: 'product', d, named: d.variants.some(v => v.name), dirty }; };
const D = () => { ui.modal.dirty = true; return ui.modal.d; };
Object.assign(A, {
  pcat: d => { ui.pcat = d.c; },
  pNew: () => editProduct({ id: null, name: '', desc: '', cat: CATS[ui.pcat] ? ui.pcat : 'entradas', emoji: '', photo: '', contain: false, variants: [{ ...blankVariant(), k: 'one' }], groups: [] }),
  pEdit: d => editProduct(toDraft(ITEMS[d.i])),
  pDup: d => { const c = toDraft(ITEMS[d.i]); c.id = null; c.name += ' (copy)'; editProduct(c, true); },
  pHide: d => { const it = ITEMS[d.i]; it.hidden = !it.hidden; if (ui.pcat === 'hidden' && !S.items.some(i => i.hidden)) ui.pcat = 'all'; toast(`${it.name} is ${it.hidden ? 'hidden from' : 'back on'} the menu`, 'ok'); },
  pDel: d => {
    const it = ITEMS[d.i];
    if (wasSold(it.id)) { it.hidden = true; return toast(`${it.name} has sales, so it was hidden instead of deleted`, 'ok'); }
    if (!confirm(`Delete ${it.name}? This can't be undone.`)) return;
    S.items = S.items.filter(i => i !== it); useState(S); cleanPhotos(); toast(`${it.name} deleted`, 'ok');
  },
  pSave: () => {
    const m = ui.modal, p = readProduct(m.d, m.named);
    if (typeof p === 'string') { m.err = p; return; }
    const old = ITEMS[m.d.id], id = old?.id || 'p' + (++S.seq);
    if (m.newPhoto) { p.photo = storePhoto(m, id); p.contain = false; if (!p.photo) return; }
    if (old) Object.assign(old, p); else S.items.push({ id, hidden: false, ...p });
    useState(S); cleanPhotos(); ui.modal = null; toast(`${p.name} saved`, 'ok');
  },
  photoDel: () => { D().photo = ''; ui.modal.newPhoto = null; },
  vAdd: ({ k }) => {
    const d = D(), m = ui.modal, first = d.variants[0], s = PREP_SIZES[k];
    if (!m.named && k && first.k === 'one' && !first.price && !first.uses.length) d.variants = []; // a blank product starts from the preset
    m.named = true;
    if (!s) { d.variants.push(blankVariant()); return; }
    const ratio = s[2] / (PREP_SIZES[first?.k]?.[2] || s[2]); // scale the first size's pours to this one
    const pours = (d.variants[0]?.uses || []).filter(u => S.bottles[u.b]?.kind === 'bottle' && u.mode === 'ml');
    d.variants.push({ k, name: s[0], label: s[1], price: '', extra: first?.extra || '0', uses: pours.map(u => k === 'botella' ? { b: u.b, mode: 'whole', n: '1' } : { ...u, n: String(Math.round(u.n * ratio) || '') }) });
  },
  vDel: ({ i }) => { const d = D(); d.variants.splice(i, 1); if (!d.variants.length) { d.variants.push({ ...blankVariant(), k: 'one' }); ui.modal.named = false; } },
  uAdd: ({ i }) => { const d = D(); d.variants[i].uses.push({ b: '', mode: 'ml', n: '45' }); },
  uDel: ({ i, j }) => { D().variants[i].uses.splice(j, 1); },
  gAdd: () => { D().groups.push({ name: '', min: 0, max: '1', options: [['', '0']] }); },
  gDel: ({ i }) => { D().groups.splice(i, 1); },
  gReq: ({ i }) => { const g = D().groups[i]; g.min = g.min ? 0 : 1; },
  oAdd: ({ i }) => { D().groups[i].options.push(['', '0']); },
  oDel: ({ i, j }) => { D().groups[i].options.splice(j, 1); },
});

// ---------- bartenders ----------
const avatar = (p, src = photoSrc(p)) => `<span class="av p${p.c % 6}" aria-hidden="true">${src ? `<img src="${esc(src)}" alt="">` : esc(p.name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0] || '').join('').toUpperCase() || '?')}</span>`;
const hasWork = id => [...S.moves, ...S.voids, ...S.cam].some(x => x.who === id) || [...openLines(), ...S.history.flatMap(t => t.lines)].some(l => l.by === id);
const HANDLED = ['pour', 'return', 'waste', 'break'];
// Straight from the movement ledger, so it always agrees with Inventory. `used` is all the stock that left in that person's hands;
// `lost` is the part of it that was voided after being made, spilled or broken. The last row (p = null) has no name.
function staffRows(from) {
  const moves = S.moves.filter(m => m.t >= from && HANDLED.includes(m.type)), voided = S.voids.filter(v => v.t >= from && v.status !== 'pendiente');
  const made = [...S.history.flatMap(t => t.lines), ...openLines()].filter(l => l.sentAt >= from);
  return [...S.staff, null].map(p => {
    const mv = moves.filter(m => p ? m.who === p.id : !m.who), items = {}, lost = t => sum(mv.filter(m => m.type === t), m => m.lost);
    mv.forEach(m => { const i = items[m.b] ||= { used: 0, lost: 0 }; i.used -= m.ml; i.lost += m.wasted || (m.type === 'break' ? -m.ml : 0); });
    Object.keys(items).forEach(b => { if (!items[b].used) delete items[b]; }); // sent and voided before anyone started it
    const total = kind => sum(Object.keys(items).filter(b => S.bottles[b].kind === kind), b => items[b].used);
    return { p, items, drinks: p && sum(made.filter(l => l.by === p.id), l => l.qty) + sum(voided.filter(v => v.who === p.id), v => v.qty),
      ml: total('bottle'), units: total('unit'), cost: sum(mv, m => (m.v || 0) + (m.lost || 0)), wasted: lost('waste'), broken: lost('break') };
  }).filter(r => r.drinks || Object.keys(r.items).length || (r.p && !r.p.archived));
}
// A count finds what is missing, not who took it. The ledger does know who used that item since the count before.
function missingRows(from) {
  return S.moves.flatMap((m, i) => {
    if (m.type !== 'count' || m.ml >= 0 || m.t < from) return [];
    const older = S.moves.slice(i + 1).filter(x => x.b === m.b), prev = older.findIndex(x => x.type === 'count'), by = {}; // moves are newest first
    older.slice(0, prev < 0 ? older.length : prev).filter(x => x.who && HANDLED.includes(x.type)).forEach(x => { by[x.who] = (by[x.who] || 0) - x.ml; });
    return [{ m, by: Object.entries(by).filter(([, ml]) => ml > 0).sort((a, b) => b[1] - a[1]) }];
  });
}
const namesHint = () => S.moves.some(m => m.who) ? '' : '<div class="banner">This demo was saved before bartenders were added, so its drinks have no names. New ones will. <button class="btn small primary" data-a="reset">Load demo data with names</button></div>';
function bartenders() {
  const rows = staffRows(S.start), live = staffNow();
  const card = p => {
    const r = rows.find(x => x.p === p) || { drinks: 0, ml: 0, units: 0, wasted: 0, broken: 0, items: {} }, lost = r.wasted + r.broken;
    const act = (a, t, cls = '') => `<button class="btn tiny ${cls}" data-a="${a}" data-w="${p.id}">${t}</button>`;
    return `<div class="bcard ${p.archived ? 'off' : ''}" data-s="${p.id}"><div class="b-vis">${avatar(p)}</div>
      <div class="b-info"><div class="b-title"><b>${esc(p.name)}</b>${p.archived ? '<span class="pill">Archived</span>' : p.on ? `<span class="pill green">On shift since ${when(p.on)}</span>` : '<span class="pill">Off shift</span>'}</div>
        <div class="b-stats"><span><b>${num(r.drinks)}</b> drinks today</span><span><b>${num(r.ml)}</b> ml of liquor</span><span><b>${num(r.units)}</b> beers and sodas</span>${lost ? `<span><b>${money(lost)}</b> lost</span>` : ''}</div>
        <div class="b-yield">${Object.entries(r.items).sort((a, b) => b[1].used - a[1].used).map(([b, i]) => `<span class="tag">${esc(S.bottles[b].name)} · ${amount(S.bottles[b], i.used)}${i.lost ? ` (${amount(S.bottles[b], i.lost)} lost)` : ''}</span>`).join('') || '<small class="muted">Nothing poured yet today</small>'}</div>
        <div class="chips">${p.archived ? act('bBack', 'Restore') : act('bShift', p.on ? 'End shift' : 'Start shift', p.on ? '' : 'green') + act('bEdit', 'Edit') + qrBtn('bartender', p.id) + act('bDel', hasWork(p.id) ? 'Archive' : 'Delete')}</div></div></div>`;
  };
  return `<header class="top"><div><h1>🤵 Bartenders</h1><p class="muted">${live.length} registered · ${live.filter(p => p.on).length} on shift. Those on shift appear on the Bar screen to start drinks</p></div>
      <button class="btn primary" data-a="bNew">+ New bartender</button></header>${namesHint()}
    <div class="bottles">${[...live, ...S.staff.filter(p => p.archived)].map(card).join('') || '<p class="muted pad">Nobody registered yet. Drinks can still be made, but without a name.</p>'}</div>`;
}
MODALS.person = m => {
  const d = m.d, src = m.newPhoto || photoSrc(d);
  return dialog('small-sheet', 'Bartender', `<h2>${d.id ? 'Edit bartender' : 'New bartender'}</h2>
    <div class="row who-ed">${avatar(d, src)}<label class="btn small">📷 ${src ? 'Change' : 'Upload'} photo<input class="vh" type="file" id="photo" accept="image/*"></label>${src ? '<button class="link" data-a="photoDel">Remove photo</button>' : ''}</div>
    ${fld('Name', 'name', d.name, 'maxlength="40"')}${errBox(m)}<button class="btn primary wide" data-a="bSave">Save bartender</button>`);
};
MODALS.who = m => {
  const title = m.start ? 'Who is making it?' : 'Who made it?';
  return dialog('small-sheet', title, `<h2>${title}</h2><p class="muted">Table ${m.t} · ${esc(m.what)}</p>
    <div class="who-list">${staffNow().map(p => `<button class="btn ${p.id === m.by ? 'on' : ''}" data-a="whoSet" data-w="${p.id}">${avatar(p)}<span>${esc(p.name)}<small>${p.on ? 'On shift' : 'Off shift'}${p.id === m.by ? ' · recorded now' : ''}</small></span></button>`).join('')}</div>`);
};
// "Who" chips inside the receive, breakage and count dialogs. `none` adds an answer for when nobody knows.
function whoPick(m, label, none) {
  const chip = (id, t) => `<button class="chip ${m.d.who === id ? 'on' : ''}" aria-pressed="${m.d.who === id}" data-a="whoPick" data-w="${id}">${t}</button>`;
  return staffNow().length ? `<h4>${label}</h4><div class="chips">${staffNow().map(p => chip(p.id, esc(nick(p)))).join('')}${none ? chip('', none) : ''}</div>` : '';
}
const noWho = m => staffNow().length > 0 && m.d.who === undefined;
const usualWho = () => staffNow().some(p => p.id === ui.who) ? ui.who : canPour().length === 1 ? canPour()[0].id : undefined; // whoever counted or received last
Object.assign(A, {
  bNew: () => { ui.modal = { type: 'person', d: { id: null, name: '', photo: '', c: S.staff.length } }; },
  bEdit: d => { const { id, name, photo, c } = person(d.w); ui.modal = { type: 'person', d: { id, name, photo, c } }; },
  bSave: () => {
    const m = ui.modal, d = m.d, name = d.name.trim().replace(/\s+/g, ' '), twin = S.staff.find(p => p.id !== d.id && p.name.toLowerCase() === name.toLowerCase());
    m.err = !name ? 'Give the bartender a name.' : twin ? `${twin.name} is already registered${twin.archived ? '. Restore the archived card instead' : ''}.` : null;
    if (m.err) return;
    const old = person(d.id), id = old?.id || 'w' + (++S.seq), photo = m.newPhoto ? storePhoto(m, id) : d.photo;
    if (photo === null) return;
    if (old) Object.assign(old, { name, photo }); else S.staff.push({ id, name, photo, c: d.c, on: null, archived: false });
    cleanPhotos(); ui.modal = null; toast(`${name} saved`, 'ok');
  },
  bShift: d => { const p = person(d.w); p.on = p.on ? null : Date.now(); toast(`${nick(p)} ${p.on ? 'is on shift' : 'ended the shift'}`, 'ok'); },
  bDel: d => {
    const p = person(d.w);
    if (hasWork(p.id)) { Object.assign(p, { archived: true, on: null }); return toast(`${p.name} archived. The history stays in the reports.`, 'ok'); }
    if (!confirm(`Delete ${p.name}? This can't be undone.`)) return;
    S.staff = S.staff.filter(x => x !== p); cleanPhotos(); toast(`${p.name} deleted`, 'ok');
  },
  bBack: d => { person(d.w).archived = false; toast(`${person(d.w).name} restored`, 'ok'); },
  whoPick: d => { D().who = d.w; ui.modal.err = null; },
});

// ---------- inventory ----------
const MOVE = { pour: ['Sale', 'amber'], return: ['Returned', 'green'], waste: ['Waste', 'red'], break: ['Breakage', 'red'], count: ['Count', 'violet'], receive: ['Received', 'blue'], open: ['Opened', ''] };
function stockCard(b) {
  const low = lowBottles().includes(b), r = reconcile(b), unit = b.kind === 'unit', tot = bottleTotal(b), kids = usedBy(b.id), moves = hasMoves(b.id);
  const act = (a, t) => `<button class="btn tiny" data-a="${a}" data-b="${b.id}">${t}</button>`;
  return `<div class="bcard ${low ? 'low' : ''}" data-s="${b.id}">
    <div class="b-vis">${unit ? `<span class="crate">📦</span><b>${num(tot)}</b><small>units</small>` : `${bottleSVG(b)}<b>${Math.round(b.left / b.ml * 100)}%</b><small>${num(b.left)} ml open</small>`}</div>
    <div class="b-info"><div class="b-title"><b>${esc(b.name)}</b>${low ? '<span class="pill red">⚠ Restock</span>' : ''}${b.archived ? '<span class="pill">Archived</span>' : ''}</div>
      <span class="muted">${unit ? 'Counted by the unit' : num(b.ml) + ' ml bottle'} · ${money(Math.round(b.cost * 100))} ${unit ? 'each' : ''} · reorder below ${b.min}</span>
      ${unit ? '' : sealedRow(b)}
      <div class="b-stats">${unit ? '' : `<span><b>${num(tot)}</b> ml total</span>`}<span><b>${money(valueOf(b, tot))}</b> in stock</span></div>
      <div class="b-yield"><small class="muted">${kids.length ? 'Sold as' : 'No product uses it yet'}</small>${kids.map(it => `<button class="tag" data-a="pEdit" data-i="${it.id}" title="Edit product">${esc(it.name)} · ${it.variants.flatMap(v => v.uses.filter(u => u.b === b.id)).slice(0, 1).map(takes)}${it.variants.length > 1 ? ' +' : ''}</button>`).join('')}</div>
      <div class="recon ${r.ok ? 'ok' : 'bad'}" title="Opening + received − sold + returned − broken ± counted = on the shelf">
        <span>Opening <b>${num(r.opening)}</b></span><span>+ received <b>${num(r.received)}</b></span><span>− sold <b>${num(r.poured)}</b></span><span>+ returned <b>${num(r.returned)}</b></span>${r.broken ? `<span>− broken <b>${num(r.broken)}</b></span>` : ''}${r.counted ? `<span>${r.counted < 0 ? '−' : '+'} count <b>${num(Math.abs(r.counted))}</b></span>` : ''}<span class="tot">= <b>${amount(b, r.now)}</b> ${r.ok ? '✓' : '✗'}</span></div>
      <div class="chips">${b.archived ? act('sBack', 'Restore') : `<button class="btn tiny green" data-a="recvAsk" data-b="${b.id}">+ Receive</button>${act('countAsk', 'Count')}${act('breakAsk', 'Breakage')}${act('sEdit', 'Edit')}${unit ? '' : qrBtn('bottle', b.id)}${act('sDel', moves ? 'Archive' : 'Delete')}`}</div></div></div>`;
}
function botellas() {
  const all = stockList(), arch = Object.values(S.bottles).filter(b => b.archived), low = lowBottles(), cogs = sum(S.moves.filter(m => m.t >= S.start), m => m.v || 0);
  const F = { all, bottle: all.filter(b => b.kind === 'bottle'), unit: all.filter(b => b.kind === 'unit'), low, archived: arch }, n = ui.mvAll ? 200 : 15;
  if (!F[ui.sf]?.length) ui.sf = 'all';
  return `<header class="top"><div><h1>🍾 Inventory</h1><p class="muted">Parent items. Every shot, drink or bottle sold takes its share from here</p></div>
      <div class="kpis"><span class="pill">Stock value ${money(sum(all, b => valueOf(b, bottleTotal(b))))}</span><span class="pill amber">Used today ${money(cogs)}</span>${low.length ? `<span class="pill red">${low.length} to reorder</span>` : ''}<button class="btn primary" data-a="sNew">+ New item</button></div></header>
    <div class="cats">${[['all', 'All'], ['bottle', '🍾 Bottles'], ['unit', '📦 Units'], ['low', '⚠ To reorder'], ['archived', 'Archived']].filter(([k]) => F[k].length).map(([k, t]) => `<button class="cat ${ui.sf === k ? 'on' : ''}" data-a="sf" data-v="${k}">${t} (${F[k].length})</button>`).join('')}</div>
    <div class="bottles">${F[ui.sf].map(stockCard).join('')}</div>
    <h3 class="sec">Movements</h3>
    <div class="table-wrap"><table class="data"><tr><th>Time</th><th>Type</th><th>Who</th><th>Table</th><th>Detail</th><th>Item</th><th class="r">Amount</th></tr>
      ${S.moves.slice(0, n).map(m => { const b = S.bottles[m.b]; return `<tr><td>${when(m.t)}</td><td><span class="pill ${MOVE[m.type][1]}">${MOVE[m.type][0]}</span></td><td>${whoName(m.who) || '—'}</td><td>${m.table || '—'}</td><td>${esc(m.what)}</td><td>${esc(b.name)}</td>
        <td class="r ${m.ml < 0 ? 'neg' : m.ml > 0 ? 'pos' : ''}">${m.ml ? (m.ml > 0 ? '+' : '−') + amount(b, Math.abs(m.ml)) : m.wasted ? `(${amount(b, m.wasted)} wasted)` : '—'}</td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">No movements yet</td></tr>'}</table></div>
    ${S.moves.length > 15 ? `<button class="btn small more" data-a="mvAll">${ui.mvAll ? 'Show fewer' : 'Show more'}</button>` : ''}`;
}
MODALS.stock = m => {
  const d = m.d, unit = d.kind === 'unit', lock = d.id && hasMoves(d.id);
  return dialog('small-sheet', 'Inventory item', `<h2>${d.id ? 'Edit inventory item' : 'New inventory item'}</h2>
    ${lock ? '<p class="muted">Type and size are locked because this item already has movements. To correct the quantity, use Count.</p>' : `<h4>How is it tracked?</h4>${seg('sKind', d.kind, [['bottle', '🍾 Bottle (ml)'], ['unit', '📦 By the unit']])}`}
    ${fld('Name', 'name', d.name, 'maxlength="60"')}
    <div class="f2">${unit ? '' : fld('Bottle size', 'ml', d.ml, `${NUM} step="1" ${lock ? 'disabled' : ''}`, '<em>ml</em>')}${fld(unit ? 'Cost per unit' : 'Cost per bottle', 'cost', d.cost, NUM + ' step="0.01"', '<em>$</em>')}${fld('Reorder below', 'min', d.min, NUM + ' step="1"', `<em>${unit ? 'units' : 'bottles'}</em>`)}
      ${unit ? '' : `<label class="fld"><span>Liquid color</span><input type="color" data-f="color" value="${esc(d.color)}"></label>`}</div>
    ${lock ? '' : `<h4>Starting stock</h4><div class="f2">${fld(unit ? 'Units' : 'Sealed bottles', 'stock', d.stock, NUM + ' step="1"')}${unit ? '' : fld('In the open bottle', 'left', d.left, NUM + ' step="1"', '<em>ml</em>')}</div>`}
    ${errBox(m)}<button class="btn primary wide" data-a="sSave">Save item</button>`);
};
const stockSub = b => `<p class="muted">${esc(b.name)} · ${amount(b, bottleTotal(b))} on hand${b.kind === 'unit' ? '' : ` (${b.stock} sealed + ${num(b.left)} ml open)`}</p>`;
MODALS.recv = m => { const b = S.bottles[m.b], unit = b.kind === 'unit'; return dialog('small-sheet', 'Receive stock', `<h2>Receive stock</h2>${stockSub(b)}
  <div class="f2">${fld(unit ? 'Units' : 'Sealed bottles', 'qty', m.d.qty, NUM + ' step="1"')}${fld(unit ? 'Cost per unit' : 'Cost per bottle', 'cost', m.d.cost, NUM + ' step="0.01"', '<em>$</em>')}</div>
  <p class="muted small-note">If the cost changed, the item's cost becomes the average of old and new stock.</p>${whoPick(m, 'Received by')}${errBox(m)}<button class="btn primary wide" data-a="recv" data-b="${b.id}">Receive</button>`); };
MODALS.brk = m => { const b = S.bottles[m.b], unit = b.kind === 'unit'; return dialog('small-sheet', 'Breakage', `<h2>Record breakage</h2>${stockSub(b)}
  <div class="f2">${fld(unit ? 'Units' : 'Sealed bottles', 'seal', m.d.seal, NUM + ' step="1"')}${unit ? '' : fld('From the open bottle', 'ml', m.d.ml, NUM + ' step="1"', '<em>ml</em>')}</div>
  <h4>Reason</h4><div class="chips">${['Broken', 'Spilled', 'Expired', 'Staff or tasting'].map(x => `<button class="chip ${m.d.reason === x ? 'on' : ''}" data-a="breakWhy" data-r="${x}">${x}</button>`).join('')}</div>
  ${whoPick(m, 'Who did it', 'Not known')}${errBox(m)}<button class="btn danger wide" data-a="breakOk" data-b="${b.id}">Take out of stock</button>`); };
const countInfo = m => { const b = S.bottles[m.b], diff = (parseInt(m.d.left) || 0) + (parseInt(m.d.stock) || 0) * b.ml - bottleTotal(b);
  return diff ? `${diff < 0 ? '⚠ Missing' : 'Extra'} ${amount(b, Math.abs(diff))} · ${money(valueOf(b, Math.abs(diff)))}` : '✓ Matches the system'; };
MODALS.count = m => { const b = S.bottles[m.b], unit = b.kind === 'unit'; return dialog('small-sheet', 'Physical count', `<h2>Physical count</h2>${stockSub(b)}
  <p>Enter what is really on the shelf.</p><div class="f2">${fld(unit ? 'Units' : 'Sealed bottles', 'stock', m.d.stock, NUM + ' step="1"')}${unit ? '' : fld('In the open bottle', 'left', m.d.left, `${NUM} step="1" max="${b.ml}"`, '<em>ml</em>')}</div>
  <div class="infobox ${countInfo(m)[0] === '⚠' ? 'warn' : ''}" id="cinfo">${countInfo(m)}</div>${whoPick(m, 'Counted by')}${errBox(m)}<button class="btn primary wide" data-a="countOk" data-b="${b.id}">Save count</button>`); };

const whole = x => /^\d+$/.test(String(x).trim()) ? +x : null; // stock is kept in whole ml and units so the ledger stays exact
Object.assign(A, {
  sf: d => { ui.sf = d.v; },
  mvAll: () => { ui.mvAll = !ui.mvAll; },
  sNew: () => { ui.modal = { type: 'stock', d: { id: null, kind: 'bottle', name: '', ml: '750', cost: '', min: '1', color: '#d9a15b', stock: '0', left: '0' } }; },
  sEdit: d => { const b = S.bottles[d.b]; ui.modal = { type: 'stock', d: { id: b.id, kind: b.kind, name: b.name, ml: String(b.ml), cost: String(b.cost), min: String(b.min), color: b.color, stock: String(b.stock), left: String(b.left) } }; },
  sKind: d => { D().kind = d.v; },
  sSave: () => {
    const m = ui.modal, d = m.d, unit = d.kind === 'unit', name = d.name.trim(), old = S.bottles[d.id], lock = old && hasMoves(old.id);
    const ml = unit ? 1 : whole(d.ml), min = whole(d.min), cost = parseFloat(d.cost), stock = whole(d.stock), left = unit ? 0 : whole(d.left);
    m.err = !name ? 'Give the item a name.' : Object.values(S.bottles).some(b => b.id !== d.id && b.name.toLowerCase() === name.toLowerCase()) ? `There is already an item called “${name}”.`
      : !ml ? 'Enter the bottle size in whole ml.' : !(cost >= 0) ? 'Enter the cost.' : min == null ? 'Enter the reorder level as a whole number.'
      : !lock && (stock == null || left == null) ? 'Enter the starting stock in whole numbers.' : !lock && left > ml ? `The open bottle can't hold more than ${ml} ml.`
      : old && old.kind !== d.kind && usedBy(old.id).length ? 'Products already use this item, so its type can\'t change.' : null;
    if (m.err) return;
    const b = old || (S.bottles['s' + (++S.seq)] = { id: 's' + S.seq, archived: false });
    Object.assign(b, { name, cost: Math.round(cost * 100) / 100, min, color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#d9a15b' });
    if (!lock) { Object.assign(b, { kind: d.kind, ml, stock, left }); S.opening[b.id] = { left, stock }; }
    ui.modal = null; ui.sf = old ? ui.sf : 'all'; toast(`${name} saved`, 'ok');
  },
  sDel: d => {
    const b = S.bottles[d.b], kids = usedBy(b.id);
    if (kids.length) return toast(`${b.name} is in the recipe of ${kids.slice(0, 3).map(i => i.name).join(', ')}${kids.length > 3 ? ` and ${kids.length - 3} more` : ''}. Remove it there first.`, 'err');
    if (hasMoves(b.id)) {
      if (bottleTotal(b)) return toast(`${b.name} still has stock. Count it to 0 before archiving.`, 'err');
      b.archived = true; return toast(`${b.name} archived. Its history stays in the reports.`, 'ok');
    }
    if (openLines().some(l => l.uses.some(u => u.b === b.id))) return toast(`${b.name} is in an open order`, 'err');
    if (!confirm(`Delete ${b.name}? This can't be undone.`)) return;
    delete S.bottles[b.id]; delete S.opening[b.id]; toast(`${b.name} deleted`, 'ok');
  },
  sBack: d => { S.bottles[d.b].archived = false; toast(`${S.bottles[d.b].name} restored`, 'ok'); },
  recvAsk: d => { ui.modal = { type: 'recv', b: d.b, d: { qty: '1', cost: String(S.bottles[d.b].cost), who: usualWho() } }; },
  recv: d => {
    const m = ui.modal, qty = whole(m.d.qty), cost = parseFloat(m.d.cost);
    m.err = !qty ? 'Enter how many you received.' : !(cost >= 0) ? 'Enter the cost.' : noWho(m) ? 'Tap who received it.' : null;
    if (m.err) return;
    receive(d.b, qty, cost, m.d.who); ui.who = m.d.who; ui.modal = null; toast(`+${qty} ${S.bottles[d.b].name}`, 'ok');
  },
  breakAsk: d => { ui.modal = { type: 'brk', b: d.b, d: { seal: '0', ml: '0', reason: 'Broken' } }; },
  breakWhy: d => { D().reason = d.r; },
  breakOk: d => {
    const m = ui.modal, seal = whole(m.d.seal || 0), ml = whole(m.d.ml || 0);
    m.err = seal == null || ml == null ? 'Use whole numbers.' : !seal && !ml ? 'Enter how much was lost.' : noWho(m) ? 'Tap who did it, or “Not known”.' : !breakStock(d.b, ml, seal, m.d.reason, m.d.who) ? 'There is not that much in stock.' : null;
    if (!m.err) { ui.modal = null; toast('Breakage recorded', 'ok'); }
  },
  countAsk: d => { const b = S.bottles[d.b]; ui.modal = { type: 'count', b: b.id, d: { stock: String(b.stock), left: String(b.left), who: usualWho() } }; },
  countOk: d => {
    const m = ui.modal, b = S.bottles[d.b], stock = whole(m.d.stock), left = whole(m.d.left);
    m.err = stock == null || left == null ? 'Enter whole numbers.' : b.kind === 'bottle' && left > b.ml ? `The open bottle can't hold more than ${b.ml} ml.` : noWho(m) ? 'Tap who is counting.' : null;
    if (m.err) return;
    const diff = countStock(b.id, left, stock, m.d.who); ui.who = m.d.who; ui.modal = null; toast(diff ? `Count saved: ${diff > 0 ? '+' : '−'}${amount(b, Math.abs(diff))}` : 'Count saved: it matches', 'ok');
  },
});

// ---------- reports ----------
const inRange = t => ui.range === '7d' || t >= S.start;
const since = () => ui.range === '7d' ? 0 : S.start;
const checks = () => S.history.filter(t => inRange(t.at));
// Columns: one series, so no legend; exact values in the tooltip (hover, tap or keyboard focus)
function columns(data, label) {
  const max = Math.max(...data.map(d => d.v), 1), step = [1, 2, 5].flatMap(k => Array.from({ length: 8 }, (_, e) => k * 10 ** e)).sort((a, b) => a - b).find(s => max / s <= 4), top = Math.ceil(max / step) * step, peak = data.findIndex(d => d.v === max);
  return `<div class="cols" role="img" aria-label="${esc(label)}"><div class="axis">${Array.from({ length: Math.round(top / step) + 1 }, (_, i) => `<span style="bottom:${i * step / top * 100}%">$${num(i * step / 100)}</span>`).join('')}</div>
    <div class="plot">${data.map((d, i) => `<div class="col" tabindex="0" aria-label="${esc(d.l)}: ${money(d.v)}" data-tip="${esc(d.l)} · ${money(d.v)} · ${d.n} ${d.n === 1 ? 'check' : 'checks'}"><i style="height:${d.v / top * 100}%">${i === peak && d.v ? `<b>${money(d.v).replace(/\.\d+$/, '')}</b>` : ''}</i><span>${esc(d.s || d.l)}</span></div>`).join('')}</div></div>`;
}
const hourName = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
function byHour(H) {
  const b = {}; H.forEach(t => { const h = new Date(t.at).getHours(); (b[h] ||= { v: 0, n: 0 }); b[h].v += t.T; b[h].n++; });
  if (!H.length) return [];
  const first = new Date(H[0].at).getHours(), hs = Object.keys(b).map(Number), order = ui.range === 'today' ? hs.map(h => (h - first + 24) % 24) : hs.map(h => h - Math.min(...hs)), from = ui.range === 'today' ? first : Math.min(...hs);
  return Array.from({ length: Math.max(...order) + 1 }, (_, i) => { const h = (from + i) % 24; return { l: hourName(h), s: hourName(h).replace(' ', '').slice(0, -1).toLowerCase(), v: 0, n: 0, ...b[h] }; });
}
function byDay(H) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(S.start); d.setHours(12); if (new Date(S.start).toDateString() !== S.day) d.setDate(d.getDate() + 1);
    d.setDate(d.getDate() - 6 + i);
    const L = H.filter(t => i === 6 ? t.at >= S.start : t.at < S.start && new Date(t.at).toDateString() === d.toDateString());
    return { l: i === 6 ? 'Today so far' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }), s: i === 6 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' }), v: sum(L, t => t.T), n: L.length };
  });
}
function productRows() {
  const by = {};
  checks().forEach(t => t.lines.forEach(l => { const r = by[l.item + '|' + l.name] ||= { name: l.name, cat: l.cat, q: 0, sales: 0, cost: 0 }; r.q += l.qty; r.sales += l.qty * l.unit; r.cost += l.qty * l.cost; }));
  const rows = Object.values(by).map(r => { const net = netOf(r.sales); return { ...r, net, profit: net - r.cost, margin: net ? (net - r.cost) / net * 100 : 0 }; });
  return rows.sort((a, b) => ui.sort === 'name' ? a.name.localeCompare(b.name) : b[ui.sort] - a[ui.sort]);
}
// Straight from the movement ledger, so it always agrees with Inventory. Includes drinks on checks still open.
function bottleRows() {
  return Object.values(S.bottles).map(b => {
    const mv = S.moves.filter(m => m.b === b.id && inRange(m.t)), out = f => sum(mv.filter(m => m.form && (!f || m.form === f)), m => -m.ml - (m.wasted || 0));
    const net = netOf(sum(mv, m => m.c || 0)), cost = sum(mv, m => m.v || 0);
    return { b, out: out(), whole: out('whole') + out('unit'), shot: out('shot'), mixed: out('mixed'), net, cost, lost: sum(mv, m => m.lost || 0), lostMl: sum(mv, m => (m.wasted || 0) + (['break', 'count'].includes(m.type) ? -m.ml : 0)) };
  }).filter(r => !r.b.archived || r.out || r.lostMl);
}
function reorderRows() {
  return stockList().map(b => {
    const mv = S.moves.filter(m => m.b === b.id), on = bottleTotal(b), daily = Math.max(0, sum(mv.filter(m => ['pour', 'return', 'break'].includes(m.type)), m => -m.ml)) / 7;
    const low = on < b.min * b.ml, days = daily ? on / daily : null, need = low || (days != null && days < 3) ? Math.max(1, Math.ceil((Math.max(2 * b.min * b.ml, 7 * daily) - on) / b.ml)) : 0; // enough for a week, at least twice the minimum
    return { b, on, value: valueOf(b, on), daily, days, low, need };
  }).sort((a, b) => b.need * b.b.cost - a.need * a.b.cost || (a.days ?? 1e9) - (b.days ?? 1e9));
}
const lossCents = () => sum(S.voids.filter(v => inRange(v.t)), v => v.lost) + sum(S.moves.filter(m => inRange(m.t) && ['break', 'count'].includes(m.type)), m => m.lost);

const REPORTS = {
  overview() {
    const H = checks(), sales = sum(H, t => t.T), tips = sum(H, t => t.tip), cash = sum(H, t => sum(t.parts, p => p.received || 0)), change = sum(H, t => sum(t.parts, p => p.change || 0)), today = ui.range === 'today';
    const rows = productRows(), net = netOf(sales), cost = sum(rows, r => r.cost), lost = lossCents(), V = S.voids.filter(v => inRange(v.t));
    const top = [...rows].sort((a, b) => b.sales - a.sales).slice(0, 6), open = Object.values(S.orders), openPaid = sum(open, o => sum(Object.values(o.bill?.paid || {}), p => p.amount));
    const cats = SEED.categories.map(c => ({ c, v: sum(rows.filter(r => r.cat === c.id), r => r.sales) })).sort((a, b) => b.v - a.v), area = a => sum(cats.filter(x => x.c.area === a), x => x.v);
    const B = bottleRows().filter(r => r.b.kind === 'bottle'), pc = sum(B, r => r.cost), pn = sum(B, r => r.net), pour = pn ? pc / pn * 100 : 0;
    const hb = (n, v, max, extra = '') => `<div class="hbar"><span>${n}${extra}</span><div><i style="width:${max ? v / max * 100 : 0}%"></i></div><b>${money(v)}</b></div>`;
    const st = (l, v, n, cls = '', t = '') => `<div class="stat ${cls}" title="${t}"><span>${l}</span><b>${v}</b><small>${n}</small></div>`;
    const list = H.slice().reverse().slice(0, 30);
    return `<div class="stats">
        ${st('Sales', money(sales), `${H.length} closed checks · ${money(net)} before tax`)}
        ${st('Gross profit', money(net - cost - lost), `${pctOf(net - cost - lost, net)} · after ${money(cost)} cost${lost > 0 ? ` and ${money(lost)} losses` : ''}`, '', 'Sales before tax − cost of what was sold − waste, breakage and count differences')}
        ${st('Average check', money(H.length ? Math.round(sales / H.length) : 0), 'before tip')}
        ${st('Tips', money(tips), pctOf(tips, sales) + ' of sales')}
        ${st(today ? 'Cash in drawer' : 'Cash collected', money(cash - change + openPaid), `${money(cash)} in − ${money(change)} change${openPaid ? ` + ${money(openPaid)} partial` : ''}`)}
        ${st('Open checks', money(sum(open, orderTotal)), `${open.length} tables to collect`)}
        ${st('Liquor pour cost', pour.toFixed(1) + '%', `${money(pc)} liquor for ${money(pn)} before tax`, pour > 30 ? 'warnc' : '', 'Bars usually aim for 18–30%')}
        ${st('Voids', V.length, `${money(sum(V, v => v.amount))} not charged`)}</div>
      <div class="two even">${today ? '' : `<div class="panel"><h3>Sales by day</h3>${columns(byDay(H), 'Sales by day')}</div>`}
        <div class="panel"><h3>Sales by hour <small class="muted">when the check closed</small></h3>${H.length ? columns(byHour(H), 'Sales by hour') : '<p class="muted">No sales yet</p>'}</div>
        ${today ? `<div class="panel"><h3>Sales by category</h3>${cats.map(x => hb(`${x.c.emoji} ${x.c.name}`, x.v, cats[0].v)).join('')}</div>` : ''}</div>
      <div class="two"><div>
        ${today ? '' : `<div class="panel"><h3>Sales by category</h3>${cats.map(x => hb(`${x.c.emoji} ${x.c.name}`, x.v, cats[0].v)).join('')}</div>`}
        <div class="panel"><h3>Best sellers</h3>${top.map(r => hb(esc(r.name), r.sales, top[0].sales, ` <small class="muted">×${r.q}</small>`)).join('') || '<p class="muted">No sales yet</p>'}
          <h3>Kitchen vs bar</h3><div class="split-bar"><i style="flex:${area('cocina') || 1}">🍳 ${money(area('cocina'))}</i><i class="bar-c" style="flex:${area('bar') || 1}">🍸 ${money(area('bar'))}</i></div></div>
        <div class="panel"><h3>Voids</h3>${V.length ? `<div class="table-wrap flat"><table class="data">${V.map(v => `<tr><td>${when(v.t)}</td><td>${v.table}</td><td>${v.qty}× ${esc(v.name)}<small>${esc(v.reason)} · ${v.status === 'pendiente' ? 'not started, stock returned' : 'already ' + ST[v.status].toLowerCase() + (v.who ? ', made by ' + whoName(v.who) : '')}</small></td><td class="r">${money(v.amount)}</td></tr>`).join('')}</table></div>` : '<p class="muted">No voids</p>'}</div></div>
      <div class="panel"><h3>Closed checks</h3><div class="table-wrap flat"><table class="data"><tr><th>Check #</th><th>Table</th><th>Time</th><th>Split</th><th class="r">Total</th><th></th></tr>
        ${list.map(t => `<tr><td>${t.folio}</td><td>${t.table}</td><td>${when(t.at)}</td><td>${t.parts.length > 1 ? t.parts.length + ' payments' : '1 payment'}</td><td class="r">${money(t.T + t.tip)}</td><td><button class="btn tiny" data-a="reprint" data-h="${S.history.indexOf(t)}" aria-label="View ticket ${t.folio}">🧾</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No closed checks yet</td></tr>'}</table></div>
        ${H.length > 30 ? `<p class="muted small-note">Latest 30 of ${H.length}. Export the CSV to get them all.</p>` : ''}</div></div>`;
  },
  products() {
    const R = productRows(), T = k => sum(R, r => r[k]), th = (k, t) => `<th class="${k === 'name' ? '' : 'r'}" aria-sort="${ui.sort === k ? (k === 'name' ? 'ascending' : 'descending') : 'none'}"><button data-a="sort" data-v="${k}">${t}${ui.sort === k ? ' ▾' : ''}</button></th>`;
    return `<p class="muted small-note">Closed checks. Profit = sales before tax − cost. Each sale keeps the price and cost it had that day. Tap a column to sort.</p>
      <div class="table-wrap"><table class="data"><tr>${th('name', 'Product')}<th>Category</th>${th('q', 'Sold')}${th('sales', 'Sales')}${th('net', 'Before tax')}${th('cost', 'Cost')}${th('profit', 'Profit')}${th('margin', 'Margin')}</tr>
      ${R.map(r => `<tr><td>${esc(r.name)}</td><td>${CATS[r.cat].name}</td><td class="r">${r.q}</td><td class="r">${money(r.sales)}</td><td class="r">${money(r.net)}</td><td class="r">${money(r.cost)}</td><td class="r"><b>${money(r.profit)}</b></td><td class="r ${r.margin < 50 ? 'neg' : ''}">${r.margin.toFixed(0)}%</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No sales yet</td></tr>'}
      ${R.length ? `<tr class="total"><td>Total</td><td></td><td class="r">${T('q')}</td><td class="r">${money(T('sales'))}</td><td class="r">${money(T('net'))}</td><td class="r">${money(T('cost'))}</td><td class="r">${money(T('profit'))}</td><td class="r">${pctOf(T('profit'), T('net'))}</td></tr>` : ''}</table></div>`;
  },
  bottles() {
    const R = bottleRows(), L = R.filter(r => r.b.kind === 'bottle').sort((a, b) => b.net - a.net), U = R.filter(r => r.b.kind === 'unit').sort((a, b) => b.net - a.net), cell = (b, x) => `<td class="r">${x ? amount(b, x) : '<span class="muted">—</span>'}</td>`;
    const F = [['whole', 'Whole bottles'], ['shot', 'Shots'], ['mixed', 'Cocktails']];
    const mix = r => `<div class="mix" role="img" aria-label="${F.map(([k, t]) => `${t} ${num(r[k])} ml`).join(', ')}">${F.filter(([k]) => r[k] > 0).map(([k, t]) => `<i class="f-${k}" style="flex:${r[k]}" title="${t}: ${num(r[k])} ml (${pctOf(r[k], r.out)})"></i>`).join('')}</div>`;
    const tail = r => `<td class="r">${money(r.net)}</td><td class="r">${money(r.cost)}</td><td class="r ${r.net && r.cost / r.net > .3 ? 'neg' : ''}">${pctOf(r.cost, r.net)}</td><td class="r">${r.lostMl ? `${amount(r.b, r.lostMl)}<small>${money(r.lost)}</small>` : '<span class="muted">—</span>'}</td>`;
    const head = '<th class="r">Income before tax</th><th class="r">Cost</th><th class="r">Cost %</th><th class="r">Losses</th>';
    return `<p class="muted small-note">How each parent item was sold, taken from the inventory movements (open checks included). A cocktail with several liquors shares its income between them by cost. Losses are waste, breakage and count differences.</p>
      <div class="legend">${F.map(([k, t]) => `<span><i class="f-${k}"></i>${t}</span>`).join('')}</div>
      <div class="table-wrap"><table class="data"><tr><th>Bottle</th><th>Sold as</th><th class="r">Total sold</th>${F.map(([, t]) => `<th class="r">${t}</th>`).join('')}${head}</tr>
        ${L.map(r => `<tr><td>${esc(r.b.name)}</td><td>${mix(r)}</td>${cell(r.b, r.out)}${F.map(([k]) => cell(r.b, r[k])).join('')}${tail(r)}</tr>`).join('')}</table></div>
      <h3 class="sec">By the unit</h3><div class="table-wrap"><table class="data"><tr><th>Item</th><th class="r">Sold</th>${head}</tr>${U.map(r => `<tr><td>${esc(r.b.name)}</td>${cell(r.b, r.out)}${tail(r)}</tr>`).join('')}</table></div>`;
  },
  bartenders() {
    const R = staffRows(since()), gaps = missingRows(since()), items = Object.values(S.bottles).filter(b => R.some(r => r.items[b.id])), none = '<span class="muted">—</span>', T = k => sum(R, r => r[k] || 0);
    const row = (name, r, cls = '') => `<tr class="${cls}"><td>${name}</td><td class="r">${r.drinks ?? none}</td><td class="r">${r.ml ? num(r.ml) + ' ml' : none}</td><td class="r">${r.units ? num(r.units) : none}</td><td class="r">${money(r.cost)}</td><td class="r">${r.wasted ? money(r.wasted) : none}</td><td class="r">${r.broken ? money(r.broken) : none}</td><td class="r ${r.wasted + r.broken ? 'neg' : ''}">${pctOf(r.wasted + r.broken, r.cost)}</td></tr>`;
    const cell = (b, i) => `<td class="r">${i ? amount(b, i.used) + (i.lost ? `<small class="neg">${amount(b, i.lost)} lost</small>` : '') : none}</td>`;
    const total = b => R.reduce((t, r) => ({ used: t.used + (r.items[b.id]?.used || 0), lost: t.lost + (r.items[b.id]?.lost || 0) }), { used: 0, lost: 0 });
    return `${namesHint()}<p class="muted small-note">Who handled the stock, taken from the inventory movements (open checks included). Wasted = voided after it was started. “No name” is drinks nobody started on the Bar screen, and breakage where nobody knows who did it.</p>
      <div class="table-wrap"><table class="data"><tr><th>Bartender</th><th class="r">Drinks made</th><th class="r">Liquor used</th><th class="r">Beers and sodas</th><th class="r">Cost</th><th class="r">Wasted</th><th class="r">Spilled or broken</th><th class="r">Lost</th></tr>
        ${R.map(r => row(r.p ? esc(r.p.name) : 'No name', r)).join('')}${row('Total', { drinks: T('drinks'), ml: T('ml'), units: T('units'), cost: T('cost'), wasted: T('wasted'), broken: T('broken') }, 'total')}</table></div>
      <h3 class="sec">Which liquor, by whom</h3>
      <div class="table-wrap"><table class="data"><tr><th>Item</th>${R.map(r => `<th class="r">${r.p ? esc(nick(r.p)) : 'No name'}</th>`).join('')}<th class="r">Total</th></tr>
        ${items.map(b => `<tr><td>${esc(b.name)}</td>${R.map(r => cell(b, r.items[b.id])).join('')}${cell(b, total(b))}</tr>`).join('') || `<tr><td colspan="${R.length + 2}" class="muted">Nothing used yet</td></tr>`}</table></div>
      <h3 class="sec">Missing at a count</h3>
      <p class="muted small-note">A count shows how much is missing, not who took it. The last column shows who used that item since the count before, so you know who to ask.</p>
      <div class="table-wrap"><table class="data"><tr><th>Counted</th><th>Item</th><th class="r">Missing</th><th class="r">Value</th><th>Counted by</th><th>Used since the last count</th></tr>
        ${gaps.map(({ m, by }) => `<tr><td>${when(m.t)}</td><td>${esc(S.bottles[m.b].name)}</td><td class="r neg">${amount(S.bottles[m.b], -m.ml)}</td><td class="r">${money(m.lost)}</td><td>${whoName(m.who) || '—'}</td><td>${by.map(([w, ml]) => `${whoName(w)} ${amount(S.bottles[m.b], ml)}`).join(' · ') || '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No count found anything missing</td></tr>'}</table></div>`;
  },
  stock() {
    const R = reorderRows(), order = R.filter(r => r.need);
    return `<div class="stats"><div class="stat"><span>Stock value</span><b>${money(sum(R, r => r.value))}</b><small>${R.length} items on hand now</small></div>
        <div class="stat ${order.length ? 'warnc' : ''}"><span>To reorder</span><b>${order.length}</b><small>about ${money(sum(order, r => Math.round(r.need * r.b.cost * 100)))}</small></div></div>
      <p class="muted small-note">Stock right now. Daily use is the average of the last 7 days. An item is suggested when it is below its reorder level or has under 3 days left.</p>
      <div class="table-wrap"><table class="data"><tr><th>Item</th><th class="r">On hand</th><th class="r">Value</th><th class="r">Used per day</th><th class="r">Days left</th><th>Status</th><th class="r">Suggested order</th></tr>
      ${R.map(r => `<tr><td>${esc(r.b.name)}</td><td class="r">${amount(r.b, r.on)}</td><td class="r">${money(r.value)}</td><td class="r">${r.b.kind === 'unit' ? r.daily.toFixed(1) : num(Math.round(r.daily)) + ' ml'}</td><td class="r">${r.days == null ? '—' : r.days.toFixed(1)}</td>
        <td>${r.need ? `<span class="pill red">⚠ ${r.low ? 'Below minimum' : 'Running out'}</span>` : '<span class="pill green">✓ OK</span>'}</td><td class="r">${r.need ? `<b>${r.need} ${r.b.kind === 'unit' ? 'units' : r.need === 1 ? 'bottle' : 'bottles'}</b><small>${money(Math.round(r.need * r.b.cost * 100))}</small>` : '—'}</td></tr>`).join('')}</table></div>`;
  },
};
const REP_TABS = [['overview', 'Overview'], ['products', 'Products'], ['bottles', 'Bottles'], ['bartenders', 'Bartenders'], ['stock', 'Stock']];
function resumen() {
  return `<header class="top"><div><h1>📊 Reports</h1><p class="muted">Calculated live from the checks, voids and stock movements</p></div></header>
    <div class="filters">${seg('rep', ui.rep, REP_TABS)}${ui.rep === 'stock' ? '' : seg('range', ui.range, [['today', 'Today'], ['7d', 'Last 7 days']])}<button class="btn small" data-a="csv">⬇ Export CSV</button></div>${REPORTS[ui.rep]()}`;
}
const usd = c => (c / 100).toFixed(2);
const CSV = {
  overview: () => [['Check', 'Date', 'Table', 'Guests', 'Sales', 'Tip', 'Total', 'Payments'], ...checks().map(t => [t.folio, new Date(t.at).toLocaleString('en-US'), t.table, t.people, usd(t.T), usd(t.tip), usd(t.T + t.tip), t.parts.length])],
  products: () => [['Product', 'Category', 'Sold', 'Sales', 'Before tax', 'Cost', 'Profit', 'Margin %'], ...productRows().map(r => [r.name, CATS[r.cat].name, r.q, usd(r.sales), usd(r.net), usd(r.cost), usd(r.profit), r.margin.toFixed(1)])],
  bottles: () => [['Item', 'Tracked in', 'Total sold', 'Whole bottles or units', 'Shots', 'Cocktails', 'Income before tax', 'Cost', 'Losses', 'Losses $'], ...bottleRows().map(r => [r.b.name, r.b.kind === 'unit' ? 'units' : 'ml', r.out, r.whole, r.shot, r.mixed, usd(r.net), usd(r.cost), r.lostMl, usd(r.lost)])],
  bartenders: () => [['Bartender', 'Item', 'Tracked in', 'Used', 'Of which lost'], ...staffRows(since()).flatMap(r => Object.entries(r.items).map(([b, i]) => [r.p ? r.p.name : 'No name', S.bottles[b].name, S.bottles[b].kind === 'unit' ? 'units' : 'ml', i.used, i.lost]))],
  stock: () => [['Item', 'Tracked in', 'On hand', 'Value', 'Used per day', 'Days left', 'Suggested order'], ...reorderRows().map(r => [r.b.name, r.b.kind === 'unit' ? 'units' : 'ml', r.on, usd(r.value), r.daily.toFixed(1), r.days == null ? '' : r.days.toFixed(1), r.need])],
};
// Text that a spreadsheet would run as a formula gets a leading apostrophe
const csvCell = x => { const s = typeof x === 'string' && /^[=+\-@\t]/.test(x) && isNaN(x) ? "'" + x : String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvText = rows => '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
Object.assign(A, {
  rep: d => { ui.rep = d.v; },
  range: d => { ui.range = d.v; },
  sort: d => { ui.sort = d.v; },
  csv: () => {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([csvText(CSV[ui.rep]())], { type: 'text/csv' }));
    a.href = url; a.download = `casa-agave-${ui.rep}-${ui.rep === 'stock' ? 'now' : ui.range}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
});
Object.assign(VIEWS, { productos, bartenders, botellas, resumen });

// ---------- form inputs: data-f is the path inside the dialog's draft ----------
function setPath(o, path, v) { const k = path.split('.'), last = k.pop(); k.reduce((x, p) => x[p], o)[last] = v; }
document.addEventListener('input', e => {
  const el = e.target, m = ui.modal;
  if (el.id === 'pq') { ui.pq = el.value; $('#plist').innerHTML = productList(); return; }
  if (!m?.d || el.tagName === 'SELECT') return;
  if (el.dataset.pct) { // % typed: store whole ml
    const [i, j] = el.dataset.pct.split('.'), u = m.d.variants[i].uses[j];
    u.n = String(Math.round((parseFloat(el.value) || 0) / 100 * S.bottles[u.b].ml)); $(`[data-f="variants.${i}.uses.${j}.n"]`).value = u.n;
  } else if (el.dataset.f) {
    setPath(m.d, el.dataset.f, el.value);
    const p = el.dataset.f.match(/^variants\.(\d+)\.uses\.(\d+)\.n$/), pc = p && $(`[data-pct="${p[1]}.${p[2]}"]`);
    if (pc) pc.value = share(S.bottles[m.d.variants[p[1]].uses[p[2]].b], parseFloat(el.value) || 0);
  } else return;
  m.dirty = true; m.err = null; if ($('#merr')) $('#merr').hidden = true;
  document.querySelectorAll('[data-calc]').forEach(c => { c.innerHTML = calcHTML(m.d.variants[c.dataset.calc]); });
  if (m.type === 'count') { const t = countInfo(m); $('#cinfo').textContent = t; $('#cinfo').classList.toggle('warn', t[0] === '⚠'); }
});
document.addEventListener('change', async e => {
  const el = e.target, m = ui.modal;
  if (!m?.d) return;
  if (el.tagName === 'SELECT' && el.dataset.f) {
    setPath(m.d, el.dataset.f, el.value); m.dirty = true; m.err = null;
    const p = el.dataset.f.match(/^variants\.(\d+)\.uses\.(\d+)\.(b|mode)$/);
    if (p) { // a pour starts at one shot (45 ml), a whole bottle or unit at 1
      const u = m.d.variants[p[1]].uses[p[2]], was = u.mode, unit = S.bottles[u.b]?.kind === 'unit';
      if (p[3] === 'b') u.mode = unit ? 'whole' : u.unit ? 'ml' : u.mode;
      if (p[3] === 'mode' || u.mode !== was) u.n = u.mode === 'whole' ? '1' : '45';
      u.unit = unit;
    }
    render(); $(`[data-f="${el.dataset.f}"]`)?.focus();
  }
  if (el.id === 'photo' && el.files[0]) {
    try { m.newPhoto = await shrinkPhoto(el.files[0]); m.dirty = true; m.err = null; } catch { m.err = 'That file could not be read as a photo. Use a JPG, PNG or WebP.'; }
    if (ui.modal === m) render();
  }
});
