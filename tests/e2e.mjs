// End-to-end use cases, run in a real Chromium: npm test
// Screenshots of every screen at phone, tablet and desktop sizes go to tests/screenshots/.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const APP = new URL('index.html', root).href, TESTS = new URL('test.html', root).href;
const shots = fileURLToPath(new URL('tests/screenshots/', root));
mkdirSync(shots, { recursive: true });

const results = [];
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('dialog', d => d.accept());
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && errors.push(m.text()));

const ev = (fn, arg) => page.evaluate(fn, arg);
const click = async sel => { try { await page.click(sel, { timeout: 4000 }); } catch (e) { throw new Error(`could not click ${sel}: ${e.message.split('\n').find(l => l.includes('intercepts') || l.includes('not visible') || l.includes('disabled')) || 'not found'}`); } await page.waitForTimeout(40); };
const fresh = async () => { await page.goto(APP); await ev(() => localStorage.clear()); await page.reload(); };
const total = id => ev(id => bottleTotal(S.bottles[id]), id);
const sideways = () => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#main').scrollWidth - document.querySelector('#main').clientWidth);
const allBalanced = () => ev(() => Object.values(S.bottles).every(b => reconcile(b).ok));
async function useCase(name, fn) {
  const failed = [];
  const expect = (label, cond) => { if (!cond) failed.push(label); };
  try { await fn(expect); } catch (e) { failed.push('threw: ' + e.message.split('\n')[0]); }
  results.push({ name, failed });
  console.log(`${failed.length ? '✗' : '✓'} ${name}${failed.length ? '\n    - ' + failed.join('\n    - ') : ''}`);
}
async function payAll(table) { // pays every open part in cash with the second suggested amount
  for (;;) {
    const i = await ev(t => { const o = S.orders[t]; if (!o) return -1; const r = billParts(o); return r.parts.findIndex((p, j) => p.total && !o.bill.paid[j]); }, table);
    if (i < 0) return;
    await click(`[data-a="pay"][data-i="${i}"]`);
    await click('#modal [data-a="cash"]:nth-child(2)');
    await click('#payok');
  }
}

await fresh();

await useCase('UC1 Demo data is consistent: every closed check balances, every bottle ledger reconciles', async expect => {
  const h = await ev(() => S.history.filter(t => t.at >= S.start).map(t => ({ ok: sum(t.parts, p => p.total) === t.T + t.tip && t.parts.every(p => p.received >= p.total && p.change === p.received - p.total) })));
  expect('5 closed checks today', h.length === 5);
  expect('each check: parts = total + tip, change = cash − due', h.every(x => x.ok));
  expect('all bottles reconcile (opening + received − poured + returned = now)', await allBalanced());
  expect('pour log has the seeded void returning rum', await ev(() => S.moves.some(m => m.type === 'return' && m.b === 'ron')));
  expect('tequila auto-opened a sealed bottle during the day', await ev(() => S.moves.some(m => m.type === 'open' && m.b === 'tequila')));
});

await useCase('UC2 Take an order with add-ons and a cocktail size, send it, liquor is poured', async expect => {
  const teq = await total('tequila');
  await click('[data-t="M1"]');
  await click('[data-c="fuertes"]'); await click('[data-i="hamburguesa"]');
  await click('[data-a="mopt"][data-g="2"][data-o="0"]'); // extra bacon
  await click('#modal [data-a="mqty"][data-d="1"]');
  expect('add button shows 2 × $20', (await page.textContent('[data-a="madd"]')).includes('$40.00'));
  await click('[data-a="madd"]');
  await click('[data-c="cocteles"]'); await click('[data-i="margarita"]'); await click('[data-s="doble"]'); await click('[data-a="madd"]');
  await click('[data-a="send"]');
  const st = await ev(() => S.orders.M1.lines.map(l => l.status));
  expect('both lines pending', st.length === 2 && st.every(s => s === 'pendiente'));
  expect('tequila went down 90 ml', teq - await total('tequila') === 90);
  await click('[data-v="cocina"]'); expect('kitchen shows M1', await page.isVisible('.kcard:has-text("M1")'));
  await click('[data-v="bar"]'); expect('bar shows M1', await page.isVisible('.kcard:has-text("M1")'));
});

await useCase('UC3 Kitchen and bar move items forward; the floor shows them ready; the server serves them', async expect => {
  for (const v of ['cocina', 'bar']) {
    await click(`[data-v="${v}"]`);
    await click('[data-t="M1"][data-st="pendiente"]'); await click('[data-t="M1"][data-st="preparando"]');
  }
  await click('[data-v="salon"]');
  expect('M1 tile is "ready to serve"', await page.isVisible('[data-t="M1"].t-listo'));
  await click('[data-t="M1"]');
  while (await page.isVisible('[data-a="deliver"]')) await click('[data-a="deliver"]');
  expect('all M1 lines served', await ev(() => S.orders.M1.lines.every(l => l.status === 'entregado')));
});

await useCase('UC4 Going to the check with unsent items asks what to do with them', async expect => {
  await click('[data-c="sinalcohol"]'); await click('[data-i="limonada"]'); await click('[data-a="madd"]');
  await click('[data-a="bill"]');
  expect('"Items not sent yet" dialog opens', await page.isVisible('text=Items not sent yet'));
  await click('[data-a="sendBill"]');
  expect('payment screen opened', await page.isVisible('h1:has-text("Payment · Table M1")'));
  expect('lemonade was sent, nothing left unsent', await ev(() => S.orders.M1.lines.every(l => l.status !== 'nuevo')));
});

await useCase('UC5 Split equally in 3 with 15% tip, pay each guest in cash, table closes', async expect => {
  await click('[data-a="tip"][data-p="0.15"]'); await click('[data-m="equal"]'); await click('[data-a="n"][data-d="1"]');
  const r = await ev(() => { const r = billParts(S.orders.M1); return { T: r.T, tip: r.tip, parts: r.parts.map(p => p.total) }; });
  expect('3 parts', r.parts.length === 3);
  expect('tip is 15%', r.tip === Math.round(r.T * 0.15));
  expect('parts add up to total + tip', r.parts.reduce((a, b) => a + b, 0) === r.T + r.tip);
  const before = await ev(() => S.history.length);
  await click('[data-a="pay"][data-i="0"]'); await page.fill('#cash', '100'); await click('#payok');
  expect('after guest 1 pays, the tip is locked', await page.isDisabled('[data-a="tip"][data-p="0.2"]'));
  await payAll('M1');
  expect('"Check closed" dialog', await page.isVisible('text=Check closed'));
  const t = await ev(() => S.history.at(-1));
  expect('closed check saved', (await ev(() => S.history.length)) === before + 1 && t.table === 'M1');
  expect('guest 1 paid $100 and got the right change', t.parts[0].received === 10000 && t.parts[0].change === 10000 - t.parts[0].total);
  expect('M1 is free again', await ev(() => !S.orders.M1));
  await click('[data-a="close"][data-v="salon"]');
});

await useCase('UC6 Split by items with a shared dessert; after the first payment the check is locked', async expect => {
  await click('[data-t="M2"]'); await click('[data-a="bill"]');
  await click('[data-m="items"]'); await click('[data-a="n"][data-d="-1"]'); await click('[data-a="n"][data-d="-1"]');
  const keys = await ev(() => billUnits(S.orders.M2).map(u => ({ k: u.k, item: u.l.item })));
  for (const [i, u] of keys.entries()) await click(u.item === 'pastel' ? `[data-a="assign"][data-k="${u.k}"][data-p="all"]` : `[data-a="assign"][data-k="${u.k}"][data-p="${i % 2}"]`);
  const r = await ev(() => { const r = billParts(S.orders.M2); return { un: r.unassigned, sum: sum(r.parts, p => p.total), due: r.T + r.tip, subs: r.parts.map(p => p.sub) }; });
  expect('everything assigned', r.un === 0);
  expect('guests add up to total + tip', r.sum === r.due);
  expect('shared cake split evenly between guests', r.subs[0] - r.subs[1] === 0);
  await click('[data-a="pay"][data-i="0"]'); await click('#modal [data-a="cash"]:nth-child(1)'); await click('#payok');
  await click('[data-v="orden"]');
  expect('order shows "Payment in progress" lock', await page.isVisible('text=Payment in progress'));
  expect('menu is locked', await page.isVisible('#grid.locked'));
  expect('no void buttons on a locked check', !(await page.isVisible('[data-a="voidAsk"]')));
  await click('[data-a="bill"]'); await payAll('M2');
  expect('M2 closed', await ev(() => !S.orders.M2));
  await click('[data-a="close"][data-v="salon"]');
});

await useCase('UC7 Bottles: vodka runs out, the drink is blocked, receiving a bottle unblocks it', async expect => {
  await click('[data-t="B3"]');
  expect('Moscow mule available (95 ml vodka)', !(await page.isDisabled('[data-i="moscow"]')));
  await click('[data-i="moscow"]'); await click('[data-a="madd"]'); await click('[data-a="send"]');
  expect('vodka down to 35 ml', (await total('vodka')) === 35);
  expect('Moscow mule now out of stock', await page.isDisabled('[data-i="moscow"]'));
  await click('[data-c="destilados"]');
  expect('vodka shot (45 ml) out of stock too', await page.isDisabled('[data-i="d_vodka"]'));
  await click('[data-v="botellas"]');
  expect('vodka card flagged for restock', await page.isVisible('.bcard.low:has-text("Vodka")'));
  await click('[data-a="recvAsk"][data-b="vodka"]'); await click('[data-a="recv"][data-b="vodka"]');
  expect('a delivery needs a name', await page.isVisible('#merr:has-text("who received")') && (await total('vodka')) === 35);
  await click('[data-a="whoPick"][data-w="ana"]'); await click('[data-a="recv"][data-b="vodka"]');
  expect('vodka 785 ml after receiving 750', (await total('vodka')) === 785);
  await click('[data-v="salon"]'); await click('[data-t="B3"]'); await click('[data-c="cocteles"]');
  expect('Moscow mule available again', !(await page.isDisabled('[data-i="moscow"]')));
});

await useCase('UC8 Void: a drink not started returns its liquor; a dish already cooking is logged, not returned', async expect => {
  const gin = await total('ginebra'), voids = await ev(() => S.voids.length);
  await click('[data-a="go"][data-v="salon"]'); await click('[data-t="M4"]');
  const gt = await ev(() => S.orders.M4.lines.find(l => l.item === 'gintonic').id);
  await click(`[data-a="voidAsk"][data-l="${gt}"]`);
  expect('dialog says the gin goes back', await page.isVisible('text=goes back to the bottle'));
  expect('void needs a reason', await page.isDisabled('[data-a="voidok"]'));
  await click('[data-a="vreason"][data-r="Wrong item"]'); await click('[data-a="voidok"]');
  expect('60 ml gin returned', (await total('ginebra')) - gin === 60);
  const rib = await ev(() => S.orders.M4.lines.find(l => l.item === 'ribeye').id);
  await click(`[data-a="voidAsk"][data-l="${rib}"]`); await click('[data-a="vreason"][data-r="Took too long"]'); await click('[data-a="voidok"]');
  expect('2 voids recorded', (await ev(() => S.voids.length)) === voids + 2);
  expect('both lines removed from the check', await ev(() => !S.orders.M4.lines.some(l => ['gintonic', 'ribeye'].includes(l.item))));
});

await useCase('UC9 Move a table: the check, tickets and kitchen orders follow', async expect => {
  await click('[data-v="salon"]'); await click('[data-t="M9"]');
  await click('[data-a="moveAsk"]'); await click('[data-a="moveTo"][data-t="M12"]');
  expect('order now on M12, M9 free', await ev(() => !!S.orders.M12 && !S.orders.M9 && S.orders.M12.lines.length === 3));
  await click('[data-v="cocina"]');
  expect('kitchen shows M12', await page.isVisible('.kcard:has-text("M12")'));
});

await useCase('UC10 Data survives a page reload, and every bottle still reconciles after all of the above', async expect => {
  const before = await ev(() => JSON.stringify(S));
  await page.reload();
  expect('same data after reload', (await ev(() => JSON.stringify(S))) === before);
  expect('all bottle ledgers reconcile', await allBalanced());
  await click('[data-v="botellas"]');
  expect('no ✗ in the bottles screen', !(await page.isVisible('.recon.bad')));
  await click('[data-v="resumen"]');
  const cash = await ev(() => { const H = S.history.filter(t => t.at >= S.start); return sum(H, t => sum(t.parts, p => p.received - p.change)) + sum(Object.values(S.orders), o => sum(Object.values(o.bill?.paid || {}), p => p.amount)); });
  expect('summary cash in drawer = all cash in − change', (await page.textContent('.stat:has-text("Cash in drawer") b')) === await ev(c => money(c), cash));
});

await useCase('UC11 Logic tests page passes', async expect => {
  await page.goto(TESTS);
  const t = await page.textContent('#total');
  expect(t, t.startsWith('ALL'));
});

await useCase('UC12 Every screen fits phone, tablet and desktop widths with no sideways scrolling', async expect => {
  for (const [name, w, h] of [['phone', 390, 844], ['tablet', 820, 1180], ['laptop', 1280, 800], ['desktop', 1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await fresh();
    const views = [['1-floor', null], ['2-order', '[data-t="M4"]'], ['3-item', '[data-i="ribeye"]'], ['4-payment', null], ['5-kitchen', '[data-v="cocina"]'], ['6-bar', '[data-v="bar"]'], ['6b-bartenders', '[data-v="bartenders"]'], ['6d-camera', '[data-v="camera"]'], ['6e-cups', '[data-v="cups"]'], ['7-bottles', '[data-v="botellas"]'], ['8-summary', '[data-v="resumen"]'], ['8b-week', '[data-a="range"][data-v="7d"]'], ['8c-products', '[data-a="rep"][data-v="products"]'], ['8d-bottles', '[data-a="rep"][data-v="bottles"]'], ['8e-stock', '[data-a="rep"][data-v="stock"]'], ['8f-by-bartender', '[data-a="rep"][data-v="bartenders"]'], ['8g-usage', '[data-a="rep"][data-v="usage"]'], ['9-products', '[data-v="productos"]'], ['9c-editor', '[data-a="pEdit"][data-i="margarita"]']];
    for (const [v, sel] of views) {
      if (v === '3-item') { await click('[data-c="fuertes"]'); await click(sel); }
      else if (v === '4-payment') { await page.keyboard.press('Escape'); await click('[data-v="salon"]'); await click('[data-t="M7"]'); }
      else if (sel) await click(sel);
      await page.waitForTimeout(150);
      const over = await ev(sideways);
      expect(`${name} ${v}: page wider than screen by ${over}px`, over <= 0);
      await page.screenshot({ path: `${shots}${name}-${v}.png` });
    }
    await click('.x');
    if (w < 900) { // the order sheet on phones
      await click('[data-v="salon"]'); await click('[data-t="M2"]'); await click('[data-a="cart"]');
      expect(`${name}: order sheet opens`, await page.isVisible('.cart .lines'));
      await page.screenshot({ path: `${shots}${name}-2b-order-sheet.png` });
    }
  }
});

await useCase('UC13 Light/dark toggle in the top-right of every screen, remembered after reload and Reset', async expect => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fresh();
  const theme = () => ev(() => document.documentElement.dataset.theme);
  expect('starts dark', await theme() === 'dark');
  await click('.theme-t >> visible=true');
  expect('switches to light', await theme() === 'light');
  await page.reload();
  expect('light kept after reload', await theme() === 'light');
  await click('[data-a="reset"]');
  expect('light kept after Reset', await theme() === 'light');
  for (const [name, w, h] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const [v, sel] of [['1-floor', '[data-v="salon"]'], ['2-order', '[data-t="M4"]'], ['4-payment', null], ['5-kitchen', '[data-v="cocina"]'], ['6-bar', '[data-v="bar"]'], ['6b-bartenders', '[data-v="bartenders"]'], ['6d-camera', '[data-v="camera"]'], ['6e-cups', '[data-v="cups"]'], ['7-bottles', '[data-v="botellas"]'], ['8-summary', '[data-v="resumen"]'], ['8b-week', '[data-a="range"][data-v="7d"]'], ['8c-products', '[data-a="rep"][data-v="products"]'], ['8d-bottles', '[data-a="rep"][data-v="bottles"]'], ['8e-stock', '[data-a="rep"][data-v="stock"]'], ['8f-by-bartender', '[data-a="rep"][data-v="bartenders"]'], ['8g-usage', '[data-a="rep"][data-v="usage"]'], ['9-products', '[data-v="productos"]'], ['9c-editor', '[data-a="pEdit"][data-i="margarita"]']]) {
      if (v === '8b-week') await click('[data-a="rep"][data-v="overview"]');
      if (v === '4-payment') { await click('[data-v="salon"]'); await click('[data-t="M7"]'); } else await click(sel);
      expect(`${name} ${v}: toggle shown`, await page.isVisible('.theme-t >> visible=true'));
      const r = await ev(() => { const b = [...document.querySelectorAll('.theme-t')].find(x => x.offsetParent).getBoundingClientRect(); return { right: innerWidth - b.right, top: b.top }; });
      expect(`${name} ${v}: toggle sits top-right (${r.right}px from right, ${r.top}px from top)`, r.right < 60 && r.top < 60);
      await page.screenshot({ path: `${shots}light-${name}-${v}.png` });
      if (v === '9c-editor') await click('.x');
    }
  }
  await click('.theme-t >> visible=true');
  expect('switches back to dark', await theme() === 'dark');
});

await useCase('UC14 Products: create one that pours from two parents, with a photo; sell it; both parents go down', async expect => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fresh();
  await click('[data-v="productos"]'); await click('[data-a="pNew"]');
  await click('[data-a="pSave"]');
  expect('a nameless product is refused with a message', await page.isVisible('#merr:has-text("name")'));
  await page.fill('[data-f="name"]', 'Tequila <b>Sunset</b>'); await page.selectOption('[data-f="cat"]', 'cocteles');
  await page.fill('[data-f="variants.0.price"]', '13.50');
  await click('[data-a="uAdd"][data-i="0"]'); await page.selectOption('[data-f="variants.0.uses.0.b"]', 'tequila');
  await page.fill('[data-pct="0.0"]', '10');
  expect('10% of a 750 ml bottle becomes 75 ml', await page.inputValue('[data-f="variants.0.uses.0.n"]') === '75');
  await page.fill('[data-f="variants.0.uses.0.n"]', '60');
  expect('60 ml shows as 8%', await page.inputValue('[data-pct="0.0"]') === '8');
  await click('[data-a="uAdd"][data-i="0"]'); await page.selectOption('[data-f="variants.0.uses.1.b"]', 'triplesec'); await page.fill('[data-f="variants.0.uses.1.n"]', '30');
  expect('live cost = $2.56 + $0.64', (await page.textContent('[data-calc="0"]')).includes('$3.20'));
  await page.setInputFiles('#photo', fileURLToPath(new URL('img/paloma.jpg', root)));
  await page.waitForSelector('.editor .ph img[src^="data:image/jpeg"]');
  await page.screenshot({ path: `${shots}desktop-9b-product-editor.png` });
  await click('[data-a="pSave"]');
  const id = await ev(() => S.items.at(-1).id);
  expect('saved at $13.50 with its photo', await ev(() => { const p = S.items.at(-1); return p.variants[0].price === 13.5 && photoSrc(p).startsWith('data:image/jpeg'); }));
  expect('typed HTML is shown as text', await page.isVisible('.prow:has-text("Tequila <b>Sunset</b>")'));
  const t0 = await total('tequila'), s0 = await total('triplesec');
  await click('[data-v="salon"]'); await click('[data-t="B1"]'); await click(`[data-i="${id}"]`);
  await click('#modal [data-a="mqty"][data-d="1"]'); await click('[data-a="madd"]'); await click('[data-a="send"]');
  expect('tequila −120 ml, triple sec −60 ml', t0 - await total('tequila') === 120 && s0 - await total('triplesec') === 60);
  const inc = await ev(() => { const l = S.orders.B1.lines[0]; return [sum(l.uses, u => u.c), l.unit]; });
  expect('income shared between parents adds up to the price', inc[0] === inc[1]);
});

await useCase('UC15 Editing a product never changes what was already ordered; voids return the original recipe', async expect => {
  const t0 = await total('tequila'), id = await ev(() => S.items.at(-1).id);
  await click('[data-v="productos"]'); await click(`[data-a="pEdit"][data-i="${id}"]`);
  await page.fill('[data-f="variants.0.price"]', '20'); await page.fill('[data-f="variants.0.uses.0.n"]', '90'); await click('[data-a="pSave"]');
  expect('open order keeps $13.50', await ev(() => S.orders.B1.lines[0].unit === 1350));
  await click('[data-v="salon"]'); await click('[data-t="B1"]'); await click('[data-a="voidAsk"]'); await click('[data-a="vreason"][data-r="Wrong item"]'); await click('[data-a="voidok"]');
  expect('void returned 60 ml, not 90', await total('tequila') - t0 === 60);
  await click('[data-v="productos"]'); await click(`[data-a="pDel"][data-i="${id}"]`);
  expect('a product on an open order is hidden, not erased', await ev(id => ITEMS[id].hidden, id));
  await click('[data-a="pHide"][data-i="mojito"]'); await click('[data-v="salon"]'); await click('[data-t="B3"]');
  expect('a hidden product leaves the menu', !(await page.isVisible('#grid [data-i="mojito"]')));
  await click('[data-v="productos"]'); await click('[data-a="pHide"][data-i="mojito"]');
  await click('[data-a="pDup"][data-i="margarita"]'); await click('[data-a="vAdd"][data-k="botella"]');
  expect('the Bottle preset takes 1 sealed bottle of each parent', await page.inputValue('[data-f="variants.3.uses.0.mode"]') === 'whole');
  await click('[data-a="vDel"][data-i="3"]'); await click('[data-a="pSave"]');
  const dup = await ev(() => S.items.at(-1).id);
  expect('the copy has 3 sizes and the same photo', await ev(id => ITEMS[id].variants.length === 3 && ITEMS[id].photo === 'margarita', dup));
  await click(`[data-a="pDel"][data-i="${dup}"]`);
  expect('a product never sold is deleted', await ev(id => !ITEMS[id], dup));
});

await useCase('UC16 Inventory: create, receive, breakage, count, and protected deletes', async expect => {
  await click('[data-v="botellas"]'); await click('[data-a="sNew"]');
  await page.fill('[data-f="name"]', 'Amaretto'); await page.fill('[data-f="ml"]', '1000'); await page.fill('[data-f="cost"]', '25'); await page.fill('[data-f="stock"]', '2'); await page.fill('[data-f="left"]', '400');
  await click('[data-a="sSave"]');
  const id = await ev(() => Object.values(S.bottles).at(-1).id), q = a => `[data-a="${a}"][data-b="${id}"]`;
  expect('starts with 2,400 ml', await total(id) === 2400);
  await click(q('recvAsk')); await page.fill('[data-f="qty"]', '3'); await page.fill('[data-f="cost"]', '30'); await click('[data-a="whoPick"][data-w="luis"]'); await click(q('recv'));
  expect('5,400 ml at the average cost $27.78', await total(id) === 5400 && await ev(id => S.bottles[id].cost, id) === 27.78);
  await click(q('breakAsk')); await page.fill('[data-f="seal"]', '99'); await click('[data-a="whoPick"][data-w="sofia"]'); await click(q('breakOk'));
  expect('cannot break more than there is', await page.isVisible('#merr:has-text("not that much")'));
  await page.fill('[data-f="seal"]', '1'); await page.fill('[data-f="ml"]', '50'); await click(q('breakOk'));
  expect('1 bottle + 50 ml broken', await total(id) === 4350);
  await click(q('countAsk')); await page.fill('[data-f="left"]', '300');
  expect('the count shows 50 ml missing before saving', (await page.textContent('#cinfo')).includes('Missing 50 ml'));
  expect('the last person who used these dialogs is already selected', await page.isVisible('[data-a="whoPick"][data-w="luis"].on'));
  await click(q('countOk'));
  expect('each movement keeps its name', await ev(id => S.moves.filter(m => m.b === id).map(m => m.type + ' ' + m.who).join(), id) === 'count luis,break sofia,receive luis');
  expect('stock follows the count and still reconciles', await total(id) === 4300 && await ev(id => reconcile(S.bottles[id]).ok, id));
  await click(q('sEdit'));
  expect('bottle size is locked after movements', await page.isDisabled('[data-f="ml"]')); await click('[data-a="close"]');
  await click('[data-a="sDel"][data-b="tequila"]');
  expect('a parent used in recipes cannot be deleted', await ev(() => !S.bottles.tequila.archived) && await page.isVisible('.toast.err:has-text("Reposado tequila is in the recipe")'));
  await click(q('countAsk')); await page.fill('[data-f="left"]', '0'); await page.fill('[data-f="stock"]', '0'); await click(q('countOk')); await click(q('sDel'));
  expect('an item with history is archived', await ev(id => S.bottles[id].archived, id));
  expect('every ledger reconciles', await allBalanced());
  const ipa = await total('u_ipa'); await click('[data-v="salon"]'); await click('[data-t="B4"]'); await click('[data-c="cervezas"]'); await click('[data-i="artesanal"]'); await click('[data-a="madd"]'); await click('[data-a="send"]');
  expect('selling a beer takes 1 unit', ipa - await total('u_ipa') === 1);
});

await useCase('UC17 Reports agree with the checks and the inventory ledger, for today and 7 days', async expect => {
  await fresh();
  const target = await ev(() => { const b = S.bottles.vodka; return b.left + b.stock * b.ml; });
  expect('the replayed week ends on the starting stock (vodka 95 ml)', target === 95);
  expect('nothing was left unsent in the replay', await ev(() => S.history.every(t => t.lines.length && t.lines.every(l => l.cost >= 0)) && S.history.length > 40));
  expect('check numbers are unique', await ev(() => new Set(S.history.map(t => t.folio)).size === S.history.length));
  await click('[data-v="resumen"]');
  for (const r of ['today', '7d']) {
    await click(`[data-a="range"][data-v="${r}"]`);
    const x = await ev(() => { const H = checks(), R = productRows(), B = bottleRows(); return {
      sales: sum(H, t => t.T) === sum(R, p => p.sales), days: ui.range === 'today' || sum(byDay(H), d => d.v) === sum(H, t => t.T), hours: sum(byHour(H), d => d.v) === sum(H, t => t.T),
      forms: B.every(b => b.out === b.whole + b.shot + b.mixed), neg: B.every(b => b.out >= 0 && b.cost >= 0 && b.net >= 0),
      ledger: ui.range === 'today' || B.every(b => { const c = reconcile(b.b); return b.out + b.lostMl === c.poured - c.returned + c.broken - c.counted; }) }; });
    for (const [k, v] of Object.entries(x)) expect(`${r}: ${k} adds up`, v);
  }
  await page.hover('.col:nth-child(3)');
  for (const t of ['products', 'bottles', 'bartenders', 'usage', 'stock']) {
    await click(`[data-a="rep"][data-v="${t}"]`); expect(`${t} report has rows`, await page.locator('.data tr').count() > 5);
    const [dl] = await Promise.all([page.waitForEvent('download'), click('[data-a="csv"]')]);
    expect(`${t} CSV downloads`, dl.suggestedFilename().startsWith(`casa-agave-${t}`));
  }
  expect('CSV cells cannot run as formulas', await ev(() => csvText([['=1+1', 'a,b', -5]]) === "﻿'=1+1,\"a,b\",-5"));
  expect('vodka is in the reorder list', await page.isVisible('tr:has-text("Vodka"):has-text("Below minimum")'));
});

const by = (a, id) => `[data-a="${a}"][data-w="${id}"]`;
await useCase('UC18 Bartenders: register one, start a shift, and every drink, spill and count carries a name', async expect => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fresh();
  await click('[data-v="bartenders"]'); await click('[data-a="bNew"]'); await click('[data-a="bSave"]');
  expect('a bartender without a name is refused', await page.isVisible('#merr:has-text("name")'));
  await page.fill('[data-f="name"]', ' ana  TORRES '); await click('[data-a="bSave"]');
  expect('the same name twice is refused', await page.isVisible('#merr:has-text("already registered")'));
  await page.fill('[data-f="name"]', 'Max <i>Rios</i>'); await page.setInputFiles('#photo', fileURLToPath(new URL('img/paloma.jpg', root))); await page.waitForSelector('.who-ed .av img');
  await page.screenshot({ path: `${shots}desktop-6c-new-bartender.png` });
  await click('[data-a="bSave"]');
  const max = await ev(() => S.staff.at(-1).id);
  expect('saved with the photo, and typed HTML is shown as text', await page.isVisible('.bcard:has-text("Max <i>Rios</i>") .av img'));
  await click('[data-v="bar"]');
  expect('off shift: not offered on the Bar screen', !(await page.isVisible(by('advAll', max))));
  await click('[data-v="bartenders"]'); await click(by('bShift', max)); await click('[data-v="bar"]');

  const gin = await total('ginebra'), gt = () => ev(() => { const l = S.orders.M4.lines.find(l => l.item === 'gintonic'); return [l.status, l.by, ...S.moves.filter(m => m.l === l.id).map(m => m.who)].join(); });
  expect('before anyone starts it, the drink has no name', await gt() === 'pendiente,,' );
  await click(`${by('advAll', max)}[data-t="M4"]`);
  expect('one tap on the name starts the drink and puts it on the order and the stock movement', await gt() === `preparando,${max},${max}`);
  expect('starting it does not pour again', await total('ginebra') === gin);
  await click('.k-line[data-t="B2"]');
  expect('tapping a single drink asks who', await page.isVisible('h2:has-text("Who is making it?")'));
  await click(by('whoSet', 'ana'));
  expect('and registers the answer', await ev(() => S.orders.B2.lines.find(l => l.item === 'd_mezcal').by === 'ana' && S.moves.find(m => m.b === 'mezcal').who === 'ana'));
  await click('.kcard:has-text("Espadín mezcal") [data-a="advAll"][data-by="ana"]');
  expect('two bartenders on one table: marking one card ready leaves the other alone', await ev(() => S.orders.B2.lines.map(l => `${l.by} ${l.status}`).join()) === 'luis preparando,ana listo');
  await click('[data-a="whoAsk"][data-t="M4"]'); await click(by('whoSet', 'ana'));
  expect('a wrong name can be corrected, without moving the drink forward', await gt() === 'preparando,ana,ana');
  await click('[data-v="salon"]'); await click('[data-t="M4"]');
  expect('the server sees who is making it', (await page.textContent('.cart .lines')).includes('Preparing · Ana'));
  await click(`[data-a="voidAsk"][data-l="${await ev(() => S.orders.M4.lines.find(l => l.item === 'gintonic').id)}"]`);
  expect('the void dialog says who made it', await page.isVisible('.infobox:has-text("made by Ana")'));
  await click('[data-a="vreason"][data-r="Quality issue"]'); await click('[data-a="voidok"]');
  expect('60 ml wasted under that name', await ev(() => { const m = S.moves[0]; return [m.type, m.who, m.wasted, S.voids[0].who].join(); }) === 'waste,ana,60,ana');

  await click('[data-v="botellas"]'); await click('[data-a="breakAsk"][data-b="tequila"]'); await page.fill('[data-f="ml"]', '30'); await click('[data-a="breakOk"]');
  expect('breakage needs an answer', await page.isVisible('#merr:has-text("Not known")'));
  await click(by('whoPick', '')); await click('[data-a="breakOk"]');
  expect('"Not known" is saved without a name', await ev(() => S.moves[0].type === 'break' && !S.moves[0].who));
  await click('[data-a="countAsk"][data-b="tequila"]'); await page.fill('[data-f="left"]', String(await ev(() => S.bottles.tequila.left - 20))); await click('[data-a="countOk"]');
  expect('a count needs a name', await page.isVisible('#merr:has-text("who is counting")'));
  await click(by('whoPick', 'luis')); await click('[data-a="countOk"]');

  await click('[data-v="resumen"]'); await click('[data-a="rep"][data-v="bartenders"]');
  expect('the report shows what was missing, who counted and who used it', await page.isVisible('tr:has-text("Reposado tequila"):has-text("20 ml"):has-text("Luis"):has-text("Ana 1,")'));
  for (const r of ['today', '7d']) {
    await click(`[data-a="range"][data-v="${r}"]`);
    const x = await ev(() => { const R = staffRows(since()), mv = S.moves.filter(m => m.t >= since()), lines = [...S.history.flatMap(t => t.lines), ...openLines()].filter(l => l.area === 'bar' && l.sentAt >= since()); return {
      'every ml and unit': Object.keys(S.bottles).every(b => sum(R, p => p.items[b]?.used || 0) === -sum(mv.filter(m => m.b === b && ['pour', 'return', 'break'].includes(m.type)), m => m.ml)),
      'every dollar lost': sum(R, p => p.wasted + p.broken) === sum(mv.filter(m => ['waste', 'break'].includes(m.type)), m => m.lost),
      'every drink': sum(R, p => p.drinks || 0) === sum(lines.filter(l => l.status !== 'pendiente'), l => l.qty) + sum(S.voids.filter(v => v.t >= since() && v.area === 'bar' && v.status !== 'pendiente'), v => v.qty),
      'cost and losses': R.every(p => p.cost >= p.wasted + p.broken) }; });
    for (const [k, v] of Object.entries(x)) expect(`${r}: ${k} adds up across bartenders`, v);
  }

  await click('[data-v="bartenders"]');
  expect('one with no drinks left can be deleted, photo included', await page.isVisible(`${by('bDel', max)}:has-text("Delete")`)); await click(by('bDel', max));
  expect('deleted', await ev(id => !person(id) && !Object.keys(localStorage).some(k => k.startsWith('pos-img-')), max));
  await click(by('bDel', 'ana')); await click('[data-v="bar"]');
  expect('one with history is archived: no longer offered, still in the reports', await ev(() => person('ana').archived && staffRows(0).some(r => r.p?.id === 'ana' && r.drinks > 50)) && !(await page.isVisible(by('advAll', 'ana'))));
  await page.reload(); await click('[data-v="bartenders"]'); await click(by('bBack', 'ana'));
  expect('and can be restored after a reload', await ev(() => !person('ana').archived));
  expect('every ledger reconciles', await allBalanced());
});

await useCase('UC19 The bar keeps working with one bartender, nobody on shift, or nobody registered', async expect => {
  await fresh();
  await click('[data-v="bartenders"]'); await click(by('bShift', 'ana')); await click('[data-v="bar"]');
  await click('.k-line[data-t="B2"]');
  expect('only one on shift: a tap starts the drink under that name, no question', await ev(() => S.orders.B2.lines.find(l => l.item === 'd_mezcal').by === 'luis' && !ui.modal));
  await click('[data-v="bartenders"]'); await click(by('bShift', 'luis')); await click('[data-v="bar"]');
  expect('nobody on shift: everyone is offered', await page.locator('[data-a="advAll"][data-t="M4"]').count() === 3 && await page.isVisible('text=Nobody on shift'));
  await ev(() => { S.staff = []; save(); render(); });
  await click('[data-a="advAll"][data-t="M4"]');
  expect('nobody registered: the drink still starts', await ev(() => S.orders.M4.lines.find(l => l.item === 'gintonic').status) === 'preparando');
  await click('[data-v="botellas"]'); await click('[data-a="breakAsk"][data-b="tequila"]'); await page.fill('[data-f="ml"]', '30'); await click('[data-a="breakOk"]');
  expect('and inventory does not ask for a name', await ev(() => S.moves[0].type === 'break' && !ui.modal));
  await click('[data-v="bartenders"]'); await page.reload();
  expect('an empty list stays empty after a reload', await ev(() => S.staff.length) === 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await ev(() => { S.staff = ['W'.repeat(40), 'Ana ' + 'M'.repeat(36), 'Ana ' + 'm'.repeat(36)].map((name, c) => ({ id: 'n' + c, name, c, photo: '', on: Date.now(), archived: false })); S.orders.M4.lines.find(l => l.item === 'gintonic').by = 'n0'; save(); render(); });
  for (const v of ['bartenders', 'bar', 'camera', 'resumen']) { await click(`[data-v="${v}"]`); const over = await ev(sideways); expect(`${v}: very long names push the phone screen ${over}px sideways`, over <= 0); }
  await page.setViewportSize({ width: 1280, height: 900 });
});

await useCase('UC20 A demo saved before bartenders existed keeps everything, and its waiting drinks can get a name', async expect => {
  await fresh();
  await ev(() => { // what the previous version stored
    delete S.staff; S.items[0].name = 'My own dish';
    [...S.moves, ...S.voids].forEach(x => { delete x.who; delete x.l; }); openLines().forEach(l => delete l.by); S.history.forEach(t => t.lines.forEach(l => { delete l.by; delete l.sentAt; })); save();
  });
  const n = await ev(() => [S.moves.length, S.history.length, S.items[0].name].join());
  await page.reload();
  expect('nothing was replaced', await ev(() => [S.moves.length, S.history.length, S.items[0].name].join()) === n);
  await click('[data-v="bartenders"]');
  expect('the screen explains why the old drinks have no name', await page.isVisible('.banner:has-text("saved before bartenders")'));
  await click('[data-v="bar"]'); await click(`${by('advAll', 'luis')}[data-t="M4"]`);
  expect('a drink that was waiting gets its name in the stock movement too', await ev(() => S.moves.filter(m => m.who).map(m => m.who + m.b + m.ml).join()) === 'luisginebra-60');
});

await useCase('UC21 QR labels: one code per bartender, liquor and cup, ready to print', async expect => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fresh();
  await ev(() => { window.print = () => { window.printed = document.querySelectorAll('#print .label').length; }; person('ana').name = 'Ana <i>T</i>'; });
  const codes = await ev(() => Object.entries(LABELS).flatMap(([k, L]) => L.list().map(x => qrText(k, x.id))));
  expect('3 bartenders, 7 liquors and 5 cups, all different', codes.length === 15 && new Set(codes).size === 15);
  await click('[data-v="bartenders"]'); await click('[data-a="qr"][data-i="ana"]');
  expect('the label shows the name as plain text', await page.isVisible('.qr-one .label:has-text("Ana <i>T</i>") .qr'));
  await click('[data-a="qrN"][data-d="1"]'); await click('[data-a="qrPrint"]');
  expect('2 copies are printed', await ev(() => printed) === 2); await click('.x');
  await click('[data-v="botellas"]'); await click('[data-a="qr"][data-i="tequila"]'); await click('[data-a="qrPrint"]');
  expect('a liquor gets one label for each bottle on hand', await ev(() => printed === S.bottles.tequila.stock + 1)); await click('.x');
  expect('beers get no QR', !(await page.isVisible('[data-a="qr"][data-i="u_lager"]')));
  await click('[data-v="camera"]'); await click('[data-a="qrAll"]');
  expect('all labels print together', await ev(() => printed === 8 + sum(liquors(), b => b.stock + (b.left ? 1 : 0))));
});

await useCase('UC22 Cups: one size and one color each, and every recipe knows its cups', async expect => {
  await fresh();
  await click('[data-v="cups"]');
  expect('every demo recipe can be measured exactly', await page.locator('.plan').count() > 20 && !(await page.isVisible('text=No exact cup')));
  await click('[data-a="cNew"]'); await click('[data-a="cSave"]'); expect('a size is required', await page.isVisible('#merr:has-text("size in whole ml")'));
  await page.fill('[data-f="ml"]', '60'); await click('[data-a="cSave"]'); expect('the same size twice is refused', await page.isVisible('#merr:has-text("already has that size")'));
  await page.fill('[data-f="ml"]', '15'); await click('[data-a="cColor"][data-v="Blue"]'); await click('[data-a="cSave"]'); expect('the same color twice is refused', await page.isVisible('#merr:has-text("already has that color")'));
  await click('[data-a="cColor"][data-v="Orange"]'); await click('[data-a="cSave"]');
  expect('saved', await page.isVisible('.bcard:has-text("Orange 15 ml")'));
  const id = await ev(() => S.cups.at(-1).id);
  await click(`[data-a="cDel"][data-c="${id}"]`); expect('an unused cup is deleted', await ev(id => !cup(id), id));
  await click('[data-a="cDel"][data-c="c20"]');
  expect('a used cup is archived, its pours stay', await ev(() => cup('c20').archived && S.cam.some(c => c.cup === 'c20')));
  expect('a recipe left without an exact cup is flagged', await page.isVisible('tr:has-text("Margarita"):has-text("No exact cup")'));
  await click('[data-a="cNew"]'); await page.fill('[data-f="ml"]', '20'); await click('[data-a="cSave"]'); await click('[data-a="cBack"][data-c="c20"]');
  expect('it cannot come back while another cup has its size', await ev(() => cup('c20').archived));
});

const idle = () => page.waitForFunction(() => !ui.cam?.run);
const camGo = async (a, v) => { await click(`[data-a="${a}"][data-v="${v}"]`); await idle(); await page.waitForTimeout(40); };
await useCase('UC23 Camera: a badge starts the shift, and each pour is compared with its order', async expect => {
  await fresh();
  await ev(() => { camMs = 15; }); await click('[data-v="camera"]');
  expect('nothing to do before a badge', !(await page.isVisible('[data-a="camPour"]')));
  expect('Sofia is off shift', await ev(() => !person('sofia').on)); await camGo('camBadge', 'sofia');
  expect('her badge starts the shift', await ev(() => !!person('sofia').on) && await page.isVisible('.seen.ok:has-text("Sofia")'));
  const hands = () => ev(() => [ui.cam.rig.bh, ui.cam.rig.ch].join());
  await click('[data-a="camBottle"][data-v="ron"]'); await click('[data-a="camCup"][data-v="c45"]'); await idle();
  expect('the bartender takes the bottle and the cup', await hands() === 'ron,c45' && await page.isVisible('.feed .det'));
  await ev(() => { camMs = 200; }); await click('[data-a="camBottle"][data-v="vodka"]'); await page.waitForTimeout(120); await click('[data-a="camBottle"][data-v="mezcal"]'); await ev(() => { camMs = 15; }); await idle();
  expect('changing your mind half way ends with the last bottle in hand', await hands() === 'mezcal,c45');
  await click('[data-a="camOrder"][data-v=""]'); await idle(); expect('and everything goes back when the drink changes', await hands() === ',');
  const gin = await total('ginebra'), L = await ev(() => ({ gin: S.orders.M4.lines.find(l => l.item === 'gintonic').id, mez: S.orders.B2.lines.find(l => l.item === 'd_mezcal').id }));
  const st = id => ev(id => { const l = openLines().find(l => l.id === id), d = madeDrinks().find(r => r.l === id); return `${l.status} ${l.by} ${d ? Object.values(d.diff).join() : 'busy'}`; }, id);
  await camGo('camOrder', L.gin); await camGo('camAuto', 'over');
  expect('after the drink the hands are empty and the glass is gone', await hands() === ',' && await ev(() => ui.cam.rig.gl) === 0);
  expect('pouring too much: ready, 30 ml over, under her name', await st(L.gin) === 'listo sofia 30');
  expect('the camera does not change stock', await total('ginebra') === gin);
  await camGo('camOrder', L.mez); await click('[data-a="camBottle"][data-v="tequila"]'); await click('[data-a="camCup"][data-v="c45"]');
  expect('a wrong bottle is announced before pouring', await page.isVisible('#camwarn:has-text("not in this recipe")'));
  await click('[data-a="camBottle"][data-v="mezcal"]'); await click('[data-a="camCup"][data-v="c90"]');
  expect('the right bottle and size: no warning', !(await page.isVisible('#camwarn')));
  await click('[data-a="camCup"][data-v="c45"]'); await click('[data-a="camPour"]'); await idle(); await page.waitForTimeout(40);
  expect('half way: being made, 45 ml to go', await st(L.mez) === 'preparando sofia busy' && await page.isVisible('.recipe:has-text("45 of 90 ml")'));
  await camGo('camAuto', 'right'); expect('the rest completes it: as ordered', await st(L.mez) === 'listo sofia 0');
  expect('no order left: the list says so', await page.isVisible('text=No drinks with liquor are waiting'));

  const alerts = await ev(() => camAlerts()), teq = await total('tequila');
  await click('[data-a="camBottle"][data-v="tequila"]'); await click('[data-a="camCup"][data-v="free"]'); await click('[data-a="camPour"]'); await idle(); await page.waitForTimeout(40);
  expect('a pour with no order and no cup is estimated and flagged', await ev(() => S.cam[0].ml === 66 && !S.cam[0].cup && !S.cam[0].l) && await ev(() => camAlerts()) === alerts + 1);
  await click('tr:nth-child(2) [data-a="camWaste"][data-r="Spilled"]');
  expect('recorded as a spill: it leaves stock once, with her name, and the alert goes', teq - await total('tequila') === 66 && await ev(() => S.moves[0].type === 'break' && S.moves[0].who === 'sofia') && await ev(() => camAlerts()) === alerts);
  await click('[data-a="camAll"]');
  expect('a pour a count already found cannot be taken out again', await page.isVisible('tr:has-text("Gin"):has-text("A count already took it out")'));

  await ev(() => { camMs = 150; const o = openTable('B3', 1); ['d_ron', 'd_vodka'].forEach(i => addLine(o, mkLine(i, 'shot'))); send(o); save(); render(); });
  const two = await ev(() => S.orders.B3.lines.map(l => l.id));
  await click(`[data-a="camOrder"][data-v="${two[0]}"]`); await click('[data-a="camAuto"][data-v="right"]'); await click('[data-v="salon"]'); await idle();
  expect('it finishes while you look at another screen', await page.isVisible('[data-t="B3"]') && await st(two[0]) === 'listo sofia 0');
  await click('[data-v="camera"]'); await click(`[data-a="camOrder"][data-v="${two[1]}"]`); await click('[data-a="camAuto"][data-v="right"]');
  await ev(id => { S.orders.B3.lines = S.orders.B3.lines.filter(l => l.id !== id); }, two[1]); await idle();
  expect('a drink removed half way leaves a pour with no order', await ev(() => S.cam[0].b === 'vodka' && !S.cam[0].l));
  await click('[data-a="camBottle"][data-v="ron"]'); await click('[data-a="camCup"][data-v="c45"]'); await click('[data-a="camPour"]'); await click('[data-a="reset"]');
  const n = await ev(() => S.cam.length); await page.waitForTimeout(2500);
  expect('Reset stops a pour in progress', await ev(() => S.cam.length) === n);
  await click('[data-v="camera"]'); await ev(() => { camMs = 15; }); await camGo('camBadge', 'ana'); await click('[data-a="camOut"]');
  expect('the shift can be ended here', await ev(() => !person('ana').on) && !(await page.isVisible('[data-a="camPour"]')));
  expect('every ledger reconciles', await allBalanced());
});

await useCase('UC24 Usage report: orders, camera and counts agree, also with an older saved demo', async expect => {
  await fresh();
  await click('[data-v="resumen"]'); await click('[data-a="rep"][data-v="usage"]');
  for (const r of ['today', '7d']) {
    await click(`[data-a="range"][data-v="${r}"]`);
    const x = await ev(() => { const u = usage(since()), mv = S.moves.filter(m => m.t >= since()), wait = new Set(openLines().filter(l => ['pendiente', 'preparando'].includes(l.status)).map(l => l.id)); return {
      'on camera': u.items.every(r => r.saw === r.need + r.extra + r.none - r.off),
      'ordered agrees with the stock ledger': u.items.every(r => r.need === -sum(mv.filter(m => m.b === r.b.id && ['pour', 'return'].includes(m.type) && m.form !== 'whole' && !wait.has(m.l)), m => m.ml)),
      'the pours agree with the camera log': sum(u.items, r => r.saw) === sum(S.cam.filter(c => c.t >= since() && !c.waste && !wait.has(c.l)), c => c.ml),
      'drinks by bartender': sum(u.people, p => p.on + p.off) === u.R.length, 'no order by bartender': sum(u.people, p => p.none) === sum(u.items, r => r.none) }; });
    for (const [k, v] of Object.entries(x)) expect(`${r}: ${k} adds up`, v);
  }
  expect('the missing gin was seen on camera', await page.isVisible('tr:has-text("Gin"):has-text("✓ Nothing")'));
  expect('the missing whisky was not', await ev(() => usage(0).items.filter(r => r.left).map(r => r.b.id + r.left).join()) === 'whisky35');
  await page.screenshot({ path: `${shots}desktop-8h-usage-week.png`, fullPage: true });
  const n = await ev(() => { delete S.cups; delete S.cam; S.items[0].name = 'My own dish'; save(); return S.moves.length; });
  await page.reload(); await click('[data-v="camera"]');
  expect('an older demo is kept and explained', await ev(n => S.moves.length === n && S.items[0].name === 'My own dish' && S.cups.length === 5, n) && await page.isVisible('.banner:has-text("before the camera")'));
  await click('[data-v="resumen"]'); await click('[data-a="rep"][data-v="usage"]'); expect('and its report opens', await page.isVisible('text=Pours to review'));
});

expect: {
  const failed = results.filter(r => r.failed.length);
  if (errors.length) console.log('Browser errors:\n  ' + [...new Set(errors)].join('\n  '));
  console.log(`\n${results.length - failed.length}/${results.length} use cases passed${errors.length ? ', with browser errors' : ''}. Screenshots: tests/screenshots/`);
  await browser.close();
  process.exit(failed.length || errors.length ? 1 : 0);
}
