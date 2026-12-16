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
  const h = await ev(() => S.history.map(t => ({ ok: sum(t.parts, p => p.total) === t.T + t.tip && t.parts.every(p => p.received >= p.total && p.change === p.received - p.total) })));
  expect('5 closed checks', h.length === 5);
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
  await click('[data-a="recv"][data-b="vodka"]');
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
  const cash = await ev(() => { const H = S.history; return sum(H, t => sum(t.parts, p => p.received - p.change)) + sum(Object.values(S.orders), o => sum(Object.values(o.bill?.paid || {}), p => p.amount)); });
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
    const views = [['1-floor', null], ['2-order', '[data-t="M4"]'], ['3-item', '[data-i="ribeye"]'], ['4-payment', null], ['5-kitchen', '[data-v="cocina"]'], ['6-bar', '[data-v="bar"]'], ['7-bottles', '[data-v="botellas"]'], ['8-summary', '[data-v="resumen"]']];
    for (const [v, sel] of views) {
      if (v === '3-item') { await click('[data-c="fuertes"]'); await click(sel); }
      else if (v === '4-payment') { await page.keyboard.press('Escape'); await click('[data-v="salon"]'); await click('[data-t="M7"]'); }
      else if (sel) await click(sel);
      await page.waitForTimeout(150);
      const over = await ev(() => document.documentElement.scrollWidth - innerWidth);
      expect(`${name} ${v}: page wider than screen by ${over}px`, over <= 0);
      await page.screenshot({ path: `${shots}${name}-${v}.png` });
    }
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
    for (const [v, sel] of [['1-floor', '[data-v="salon"]'], ['2-order', '[data-t="M4"]'], ['4-payment', null], ['5-kitchen', '[data-v="cocina"]'], ['7-bottles', '[data-v="botellas"]'], ['8-summary', '[data-v="resumen"]']]) {
      if (v === '4-payment') { await click('[data-v="salon"]'); await click('[data-t="M7"]'); } else await click(sel);
      expect(`${name} ${v}: toggle shown`, await page.isVisible('.theme-t >> visible=true'));
      const r = await ev(() => { const b = [...document.querySelectorAll('.theme-t')].find(x => x.offsetParent).getBoundingClientRect(); return { right: innerWidth - b.right, top: b.top }; });
      expect(`${name} ${v}: toggle sits top-right (${r.right}px from right, ${r.top}px from top)`, r.right < 60 && r.top < 60);
      await page.screenshot({ path: `${shots}light-${name}-${v}.png` });
    }
  }
  await click('.theme-t >> visible=true');
  expect('switches back to dark', await theme() === 'dark');
});

expect: {
  const failed = results.filter(r => r.failed.length);
  if (errors.length) console.log('Browser errors:\n  ' + [...new Set(errors)].join('\n  '));
  console.log(`\n${results.length - failed.length}/${results.length} use cases passed${errors.length ? ', with browser errors' : ''}. Screenshots: tests/screenshots/`);
  await browser.close();
  process.exit(failed.length || errors.length ? 1 : 0);
}
