import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFunnel, parseCsv, screenKeyFromUrl, screenNameFromKey, suggestScreen } from './rules.ts';

test('screen keys normalise ids, case, query and trailing slash', () => {
  assert.equal(screenKeyFromUrl('/product/8812?ref=mail'), '/product/:id');
  assert.equal(screenKeyFromUrl('/Checkout/Payment/'), '/checkout/payment');
  assert.equal(screenKeyFromUrl('/'), '/');
  assert.equal(screenKeyFromUrl('/order/3f2a9c1e-1b2c-4d5e-8f90-123456789abc'), '/order/:id');
  assert.equal(screenKeyFromUrl('/search?q=shoes#top'), '/search');
});

test('screen names read well', () => {
  assert.equal(screenNameFromKey('/'), 'Home');
  assert.equal(screenNameFromKey('/checkout/payment'), 'Checkout › Payment');
  assert.equal(screenNameFromKey('/product/:id'), 'Product detail');
  assert.equal(screenNameFromKey('order_confirmed'), 'Order confirmed');
});

test('funnel counts ordered visits and drops', () => {
  const paths = [
    ['/cart', '/checkout/address', '/checkout/payment', '/order/confirmed'],
    ['/cart', '/checkout/address', '/checkout/payment'],
    ['/cart', '/product/:id', '/checkout/address'],
    ['/checkout/payment', '/cart'], // wrong order: only reaches step 1
  ];
  const r = computeFunnel(paths, ['/cart', '/checkout/address', '/checkout/payment', '/order/confirmed']);
  assert.deepEqual(r.map((s) => s.sessions), [4, 3, 2, 1]);
  assert.equal(r[2].dropFromPrev, 33.3);
  assert.equal(r[3].pct, 25);
});

test('insights are matched to the screen whose words they use', () => {
  const screens = [
    { id: 'pay', name: 'Checkout › Payment', key: '/checkout/payment', words: ['Apply coupon', 'Pay ₹2,499', 'UPI'] },
    { id: 'search', name: 'Search', key: '/search', words: ['Filter', 'Sort by price'] },
  ];
  assert.equal(suggestScreen('The coupon from the email never worked', screens)?.id, 'pay');
  assert.equal(suggestScreen('Payment failed but money was deducted', screens)?.id, 'pay');
  assert.equal(suggestScreen('Search results were not relevant', screens)?.id, 'search');
  assert.equal(suggestScreen('Delivery was late', screens), null);
});

test('csv parser handles quotes and commas', () => {
  const rows = parseCsv('text,source_type\n"I said ""no"", then left",interview\r\nplain,survey\n');
  assert.deepEqual(rows, [{ text: 'I said "no", then left', source_type: 'interview' }, { text: 'plain', source_type: 'survey' }]);
});
