// A tiny fake shop with the SDK installed, so the whole pipeline can be tried locally.
// Its Payment page has deliberate problems: a coupon field that fails silently,
// a Pay button far down the page on mobile, and UPI hidden under "Other".
import http from 'node:http';

const PORT = Number(process.env.SHOP_PORT ?? 4000);
const API = process.env.PUBLIC_API_URL ?? 'http://localhost:8787';
const KEY = process.env.SHOP_PROJECT_KEY ?? 'pk_demo_shop';

const products = [
  { id: 8812, name: 'Trail runner shoes', price: 2499 },
  { id: 8813, name: 'Everyday sneakers', price: 1799 },
  { id: 8814, name: 'Running socks, 3 pairs', price: 499 },
  { id: 8815, name: 'Water bottle', price: 699 },
];

const css = `
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1a1a1a;background:#fafafa}
header{display:flex;gap:16px;align-items:center;padding:14px 20px;background:#111;color:#fff}header a{color:#fff;text-decoration:none}
main{max-width:880px;margin:0 auto;padding:20px}h1{font-size:26px;margin:8px 0 16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px}
.card{background:#fff;border:1px solid #e5e5e5;border-radius:10px;padding:16px}
.img{height:120px;border-radius:8px;background:linear-gradient(135deg,#dfe7f5,#c9d6ee);margin-bottom:10px}
.btn{display:inline-block;background:#2f5bea;color:#fff;border:0;border-radius:8px;padding:12px 18px;font-size:16px;text-decoration:none;cursor:pointer}
.btn.secondary{background:#fff;color:#111;border:1px solid #111}
input,select{font-size:16px;padding:10px;border:1px solid #bbb;border-radius:6px;width:100%}
label{display:block;font-size:14px;color:#555;margin:12px 0 4px}.row{display:flex;gap:10px}.row>*{flex:1}
.muted{color:#666;font-size:14px}.steps{color:#666;font-size:14px;margin-bottom:8px}
`;

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Demo Shop</title><style>${css}</style>
<script src="${API}/sdk/jm.js" data-project-key="${KEY}" data-endpoint="${API}" defer></script></head>
<body><header><a href="/"><b>Demo Shop</b></a><a href="/search">Search</a><span style="flex:1"></span><a href="/cart">Cart</a></header>
<main>${body}</main></body></html>`;

const productCard = (p) => `<div class="card"><div class="img"></div><b>${p.name}</b><div>₹${p.price.toLocaleString('en-IN')}</div>
<a class="btn secondary" href="/product/${p.id}" style="margin-top:10px">View</a></div>`;

const routes = {
  '/': () => page('Home', `<h1>New season running gear</h1><p class="muted">Free delivery over ₹999.</p>
    <form action="/search" style="display:flex;gap:8px;margin:16px 0"><input name="q" placeholder="Search products" aria-label="Search"><button class="btn">Search</button></form>
    <div class="grid">${products.map(productCard).join('')}</div>`),
  '/search': (url) => {
    const term = (url.searchParams.get('q') ?? '').toLowerCase();
    const found = products.filter((p) => !term || p.name.toLowerCase().includes(term));
    return page('Search', `<h1>Results${term ? ` for “${escapeHtml(term)}”` : ''}</h1>
      ${found.length ? `<div class="grid">${found.map(productCard).join('')}</div>` : `<div class="card empty-state">No results. <a href="/">Back to home</a></div>`}`);
  },
  '/product': (url, id) => {
    const p = products.find((x) => String(x.id) === id) ?? products[0];
    return page(p.name, `<div class="card"><div class="img" style="height:260px"></div><h1>${p.name}</h1>
      <p style="font-size:22px">₹${p.price.toLocaleString('en-IN')}</p>
      <label for="size">Size</label><select id="size"><option>7</option><option>8</option><option>9</option></select>
      <p class="muted">Ships in 2 days. Free returns within 30 days.</p>
      <a class="btn" id="add" href="/cart?add=${p.id}">Add to cart</a></div>`);
  },
  '/cart': () => page('Cart', `<h1>Your cart</h1><div class="card"><b>Trail runner shoes</b> · size 8 · ₹2,499</div>
    <p><a class="btn" href="/checkout/address">Checkout</a> <a class="btn secondary" href="/">Keep shopping</a></p>`),
  '/checkout/address': () => page('Address', `<div class="steps">Step 1 of 2</div><h1>Delivery address</h1><div class="card">
    <label for="n">Full name</label><input id="n"><label for="a">Address</label><input id="a"><div class="row"><div><label for="c">City</label><input id="c"></div><div><label for="p">PIN code</label><input id="p"></div></div>
    <label for="ph">Phone</label><input id="ph"><p><a class="btn" href="/checkout/payment">Continue to payment</a></p></div>`),
  '/checkout/payment': () => page('Payment', `<div class="steps">Step 2 of 2</div><h1>Payment</h1>
    <div class="card"><div class="row"><span>2 items</span><b style="text-align:right">₹2,499</b></div></div>
    <div class="card" style="margin-top:12px"><b>Delivery</b><p class="muted" style="margin:4px 0 0">Test User · 12 Park Street, Kolkata 700016<br>Arrives Thursday · Free delivery</p></div>
    <div class="card" style="margin-top:12px"><b>Bank offers</b><ul class="muted" style="margin:6px 0 0;padding-left:18px">
      <li>10% instant discount on HDFC credit cards, up to ₹250</li><li>5% cashback on Axis debit cards</li>
      <li>No-cost EMI on orders over ₹3,000</li><li>Flat ₹50 off on first wallet payment</li></ul></div>
    <div class="card" style="margin-top:12px"><label for="coupon">Coupon code</label>
      <div class="row"><input id="coupon" placeholder="Enter code"><button class="btn secondary" id="apply" type="button" style="flex:0 0 auto">Apply coupon</button></div>
      <p class="muted">Coupons cannot be combined with other offers. Terms apply.</p></div>
    <div class="card" style="margin-top:12px"><b>Card details</b>
      <label for="cn">Card number</label><input id="cn" data-jm-mask inputmode="numeric">
      <div class="row"><div><label for="ex">Expiry</label><input id="ex" data-jm-mask></div><div><label for="cv">CVV</label><input id="cv" data-jm-mask></div></div>
      <label for="nm">Name on card</label><input id="nm" data-jm-mask>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto"> Save card for next time</label></div>
    <div class="card" style="margin-top:12px"><details><summary id="other">Other payment options: UPI, wallets, net banking</summary><p><button class="btn secondary" id="upi" type="button">Pay with UPI</button></p></details></div>
    <div class="card" style="margin-top:12px"><b>Secure payment</b><p class="muted" style="margin:4px 0 0">Your card details are encrypted. We never store your CVV. 100% purchase protection on every order.</p></div>
    <p class="muted" style="margin-top:16px">By placing this order you agree to the terms of sale and the returns policy. Prices include GST.</p>
    <p><a class="btn" id="pay" href="/order/confirmed">Pay ₹2,499</a></p>`),
  '/order/confirmed': () => page('Order placed', `<h1>Order placed</h1><div class="card">Thanks! Your order #10482 arrives in 2 days.</div>
    <p><a class="btn secondary" href="/">Continue shopping</a></p>`),
};

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const [, first, second] = url.pathname.split('/');
  const handler = routes[url.pathname] ?? (first === 'product' ? (u) => routes['/product'](u, second) : null);
  if (!handler) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(handler(url));
}).listen(PORT, () => console.log(`Demo shop on http://localhost:${PORT}`));
