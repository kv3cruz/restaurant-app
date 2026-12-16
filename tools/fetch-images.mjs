// One-time: downloads item photos (TheMealDB, TheCocktailDB, Wikipedia) into img/<id>.jpg.
// Run: node tools/fetch-images.mjs            (only missing images)
//      node tools/fetch-images.mjs id1,id2    (re-download those ids)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const SEED = new Function(readFileSync(new URL('data.js', root), 'utf8') + ';return SEED')();
mkdirSync(new URL('img/', root), { recursive: true });
const force = (process.argv[2] || '').split(',');

async function find(q) {
  const [kind, name] = q.split(':');
  if (kind === 'wiki') { // page lead photo, asked at 500px wide (a standard Wikimedia size)
    const j = await (await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name)}`, { headers: { 'User-Agent': 'restaurant-demo-image-fetch' } })).json();
    return j.thumbnail && j.thumbnail.source.replace(/\/\d+px-/, '/500px-');
  }
  if (kind === 'ing') return `https://www.thecocktaildb.com/images/ingredients/${encodeURIComponent(name)}.png`;
  const api = kind === 'meal' ? 'themealdb' : 'thecocktaildb';
  const j = await (await fetch(`https://www.${api}.com/api/json/v1/1/search.php?s=${encodeURIComponent(name)}`)).json();
  const hit = (j.meals || j.drinks || [])[0];
  return hit && (hit.strMealThumb || hit.strDrinkThumb);
}

for (const it of SEED.items) {
  const out = new URL(`img/${it.id}.jpg`, root);
  if (existsSync(out) && !force.includes(it.id)) continue;
  let ok = false;
  for (const q of it.q || []) {
    try {
      const url = await find(q);
      if (!url) continue;
      const r = await fetch(url, { headers: { 'User-Agent': 'restaurant-demo-image-fetch' } });
      if (!r.ok) continue;
      writeFileSync(out, Buffer.from(await r.arrayBuffer()));
      console.log('ok  ', it.id, '<-', q); ok = true; break;
    } catch (e) { /* try next query */ }
  }
  if (!ok) console.log('MISS', it.id);
}
