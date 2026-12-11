// With playwright-core and Chrome installed, run: node --test tests/browser/sort.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');

const root = path.resolve(__dirname, '../..');
const origin = 'http://gooddeal.test';
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser?.close(); });

function listing(id, make, price, model = 'Sedan', marketplace = 'DubiCars') {
  return { marketplaceListingId: id, make, model, marketplace, modelYear: 2022,
    originalUrl: `https://www.dubicars.com/listing/${id}`, currentPrice: price, currency: 'AED' };
}

async function openShortlist(t, listings) {
  const page = await browser.newPage();
  t.after(() => page.close());
  const assets = new Set(['index.html', 'app.js', 'chinese-makes.mjs', 'styles.css']);
  await page.route(`${origin}/**`, async route => {
    const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (file === 'data/good-deals.json') {
      return route.fulfill({ json: { schemaVersion: 1, snapshotId: 1, lastGoodDealRunUtc: new Date().toISOString(),
        totalListings: listings.length, listings } });
    }
    if (assets.has(file)) return route.fulfill({ path: path.join(root, file) });
    return route.fulfill({ status: 404 });
  });
  await page.goto(origin);
  await page.locator('#listings .card').first().waitFor();
  return page;
}

function cardIds(page) {
  return page.locator('#listings .card').evaluateAll(cards =>
    cards.map(card => Number(new URL(card.href).pathname.split('/').pop())));
}

test('fresh page sorts named makes A–Z and keeps missing makes in feed order', async t => {
  const page = await openShortlist(t, [
    listing(9, 'Toyota', 10000), listing(7, ' BMW ', 8000), listing(8, undefined, 7000),
    listing(5, 'audi', 9000), listing(3, '  ', 6000), listing(2, null, 5000), listing(1, 'MG', 4000)
  ]);
  assert.equal(await page.locator('#sort option:checked').innerText(), 'Make (A–Z)');
  assert.equal(await page.locator('#exclude-chinese-brands').isChecked(), true);
  assert.deepEqual(await cardIds(page), [5, 7, 9, 8, 3, 2]);
  await page.locator('#exclude-chinese-brands').uncheck();
  assert.deepEqual(await cardIds(page), [5, 7, 1, 9, 8, 3, 2]);
});

test('full-set sorting spans pages and preserves the selected order across filter changes', async t => {
  const audis = Array.from({ length: 45 }, (_, i) =>
    listing(100 - i, i % 2 ? 'AUDI' : ' audi ', 20000 - i));
  const page = await openShortlist(t, [
    listing(1, '', 14000), listing(2, 'Toyota', 10000), ...audis,
    listing(3, 'BMW', 12000, 'Coupe'), listing(4, 'Ford', 13000, 'Sedan', 'CarSwitch')
  ]);
  const ids = audis.map(row => row.marketplaceListingId);
  assert.deepEqual(await cardIds(page), ids.slice(0, 40));
  await page.locator('#more').click();
  assert.deepEqual(await cardIds(page), [...ids, 3, 4, 2, 1]);

  await page.locator('#sort').selectOption('price-low');
  await page.locator('#search').fill('sedan');
  await page.locator('#marketplace').selectOption('DubiCars');
  const priceOrder = [2, 1, ...ids.reverse()];
  assert.equal(await page.locator('#sort').inputValue(), 'price-low');
  assert.deepEqual(await cardIds(page), priceOrder.slice(0, 40));
  await page.locator('#more').click();
  assert.deepEqual(await cardIds(page), priceOrder);
  assert.equal(await page.locator('#more').isHidden(), true);
});
