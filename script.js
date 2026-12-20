
const $ = s => document.querySelector(s);
const TK = v => '৳' + (v / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const P = x => Math.round(parseFloat(x || 0) * 100), r3 = n => Math.round(n * 1000) / 1000;
const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
const pad = n => String(n).padStart(2, '0');
const ymd = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) };
const FIELD = location.hash === '#field', KEY = 'shop-ledger-v6', UNITS = ['kg', 'litre', 'piece', 'dozen', 'pack'], DEC = ['kg', 'litre'];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const step = u => DEC.includes(u) ? '0.01' : '1';
let S, cart = [], tab = 'sell', qi = '', acct = 'rec', ah = 'out', dk = 'sale', xmode = 'day', qa = '', lang = 'en', otm = 'rev', cu = { p: '', n: '', a: '' }, DB = null, DL = null, mode = 'day', now = ymd(Date.now()), rp = { day: now, month: now.slice(0, 7), year: now.slice(0, 4) }, backupFile = null, reqDate = '', salesDate = '', desktopExitPending = false, sellSearch = '', fieldSearch = '', sellShowAll = false, fieldShowAll = false, stockQuery = '';
let fieldManagers = [], managerHistoryFor = '', managerHistory = null, managerLoading = false, managerError = '', returnSubmitting = false, fieldDiscount = 0;

function mv(pid, qty, type, ref, ts) { S.moves.push({ id: uid(), pid, qty, type, ref, ts: ts || Date.now() }) }
function emptyState() { return { products: [], moves: [], sales: [], returns: [], exps: [], buys: [], pays: [], orders: [], seq: 0, seqB: 0, seqP: 0 } }
function seed() { S = emptyState() }
async function api(path, options = {}) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/login' && path !== '/api/field/login') {
      if (FIELD) { FIELD_USER = null; CAT = null; FIELD_ORDERS = []; renderFieldLogin(data.error) }
      else showLock();
    }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}
async function refreshState() {
  try {
    S = await api(FIELD ? '/api/catalog' : '/api/state');
    if (!FIELD && S.pays) S.pays = S.pays.map(p => ({ ...p, kind: p.kind === 'receivable' ? 'rec' : p.kind === 'payable' ? 'pay' : p.kind }));
  } catch (e) { S = S || emptyState(); toast(e.message) }
  return S;
}
async function load() {
  await refreshState();
  try { localStorage.removeItem(KEY) } catch (e) { }
}
function save() { if (FIELD) return; }
const prod = id => S.products.find(p => p.id === id);
const stock = id => r3(S.moves.reduce((a, m) => m.pid === id ? a + m.qty : a, 0));
function toast(m) { const t = $('#toast'); t.className = ''; t.textContent = lang === 'bn' ? bnum(m) : m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 2400) }
function resultToast(m, success) {
  const t = $('#toast');
  t.className = 'toast-result toast-' + (success ? 'success' : 'error');
  t.textContent = (success ? '✓ ' : '✕ ') + (lang === 'bn' ? bnum(m) : m);
  t.style.display = 'flex';
  clearTimeout(toast.h);
  toast.h = setTimeout(() => { t.style.display = 'none'; t.className = '' }, 2000);
}
const validPhone = value => /^\d{11}$/.test(value);
const TABS = { sell: 'Sell', req: 'Sell requests', inv: 'Invoices', stock: 'Stock', acct: 'Accounts', exp: 'Expenses', rep: 'Reports', fm: 'Field Managers' };
const unitOpts = u => UNITS.map(x => `<option ${x === u ? 'selected' : ''}>${x}</option>`).join('');
function productResults(items, query, field, name, showAll) {
  const term = query.trim().toLowerCase();
  if (!term && !showAll) return '<p class="st product-empty">Type the first letters to search products.</p>';
  const matches = term ? items.filter(p => [p.name, p.bn || ''].some(value => value.trim().toLowerCase().startsWith(term))) : items;
  if (!matches.length) return '<p class="st product-empty">No products start with that search.</p>';
  return matches.map(p => {
    const available = field ? p.stock : stock(p.id), price = field ? p.price : p.sell;
    return `<div class="product-option"><div><b>${esc(name(p))}</b><small>${TK(price)} · ${available} ${esc(p.unit)} left</small></div><button class="btn g" type="button" data-act="add-product" data-product-id="${esc(p.id)}" aria-label="Add ${esc(name(p))}" ${available <= 0 ? 'disabled' : ''}>Add</button></div>`;
  }).join('');
}
function productPicker(items, query, field, name, showAll) {
  const inputId = field ? 'field-product-search' : 'sell-product-search';
  const resultsId = field ? 'field-product-results' : 'sell-product-results';
  const listId = field ? 'field' : 'sell';
  return `<div class="product-picker"><label for="${inputId}">Search products</label><input id="${inputId}" type="search" autocomplete="off" aria-controls="${resultsId}" placeholder="Type product name…" value="${esc(query)}"><button class="btn g product-picker-toggle" type="button" data-act="toggle-products" data-product-list="${listId}">${showAll ? 'Hide products' : 'Show all products'}</button><div class="product-menu" id="${resultsId}" role="list">${productResults(items, query, field, name, showAll)}</div></div>`;
}
function productNameMatches(p, query) {
  const term = query.trim().toLowerCase();
  return [p.name, p.bn || ''].some(value => value.toLowerCase().includes(term) || fz(value, term) < Infinity);
}
function productNameSuggestions(query) {
  const term = query.trim().toLowerCase();
  if (!term) return '';
  const matches = live().filter(p => productNameMatches(p, term))
    .sort((a, b) => Number(!pn(a).toLowerCase().startsWith(term)) - Number(!pn(b).toLowerCase().startsWith(term)))
    .slice(0, 5);
  if (!matches.length) return '';
  return `<small>Similar products</small>${matches.map(p => `<button type="button" role="option" data-act="use-product-name" data-name="${esc(p.name)}">${esc(pn(p))}</button>`).join('')}`;
}

function viewSell() {
  const sub = cart.reduce((a, c) => a + Math.round(c.qty * c.price), 0);
  return `<h1>Sell</h1><p class="sub">Add products to the bill, then complete the sale.</p><div class="grid sell-layout"><div class="card sell-products"><h2>Add product</h2>${productPicker(live(), sellSearch, false, pn, sellShowAll)}</div>
  <div class="card sell-bill"><h2>Customer</h2><div class="f"><div><label>Phone number</label><input id="cp" type="tel" inputmode="numeric" pattern="[0-9]{11}" minlength="11" maxlength="11" list="cl" value="${esc(cu.p)}" placeholder="01XXXXXXXXX" title="Enter exactly 11 digits"></div><div><label>Customer name</label><input id="cn" value="${esc(cu.n)}"></div><div style="grid-column:1/-1"><label>Address (optional)</label><input id="ca" value="${esc(cu.a)}"></div></div><datalist id="cl">${phones().map(p => `<option value="${esc(p)}">`).join('')}</datalist><h2 style="margin:20px 0 14px">Current bill</h2>${cart.length ? `<table>${cart.map((c, i) => `<tr><td>${esc(pn(prod(c.pid)))}<div class="st">${TK(c.price)} per ${c.unit}</div></td><td><input class="q" type="number" min="0" step="${step(c.unit)}" value="${c.qty}" data-qty="${i}"></td><td class="n">${TK(Math.round(c.qty * c.price))}</td><td><button class="btn g" data-rm="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}</table>` : '<p class="st">Your bill is empty. Add a product below.</p>'}
  <div class="f" style="margin-top:14px"><div><label>Discount (৳)</label><input id="disc" type="number" min="0"></div><div><label>Received now (৳)</label><div style="display:flex;gap:6px"><input id="rcv" type="number" min="0" placeholder="Blank = 0"><button class="btn g" type="button" data-act="fullrcv">Full</button></div></div><div><label>Payment method</label><select id="pay"><option>Cash</option><option>Card</option><option>bKash</option></select></div></div>
  <div class="tot"><span>Total</span><span id="total">${TK(sub)}</span></div><p class="st" id="due" style="margin:-8px 0 12px"></p><button class="btn" style="width:100%" data-act="checkout" ${cart.length ? '' : 'disabled'}>Complete sale</button></div></div>`
}

function viewStock() {
  const products = live(), val = products.reduce((a, p) => a + Math.round(stock(p.id) * p.cost), 0), low = products.filter(p => stock(p.id) <= p.reorder).length;
  const shownProducts = stockQuery ? products.filter(p => productNameMatches(p, stockQuery)) : products;
  const hist = S.moves.slice(-10).reverse();
  return `<h1>Stock</h1><p class="sub">Receive deliveries, add products, and see what is on the shelf. All prices and costs are per single unit.</p>
  <div class="kp"><div><small>Products</small><b>${live().length}</b></div><div><small>Stock value (at cost)</small><b>${TK(val)}</b></div><div><small>Items to reorder</small><b class="${low ? 'neg' : 'pos'}">${low}</b></div></div>
  <div class="grid"><div class="card"><h2>Receive stock</h2><div class="f"><div><label>Product</label><select id="bp">${live().map(p => `<option value="${p.id}">${esc(pn(p))} (${p.unit})</option>`).join('')}</select></div>
  <div><label>Quantity received</label><input id="bq" type="number" min="0" step="0.01"></div><div><label>Cost per unit (৳)</label><input id="bc" type="number" min="0" step="0.01"></div><div><label>Supplier</label><input id="bs" list="sl"></div><div><label>Paid now (৳)</label><div style="display:flex;gap:6px"><input id="bd" type="number" min="0" step="0.01" placeholder="Blank = 0"><button class="btn g" type="button" data-act="fullbd">Full</button></div></div></div><datalist id="sl">${[...new Set(S.buys.map(b => b.supplier))].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
  <p class="st" id="bh">Total = quantity × cost per unit. Anything not paid now is added to what you owe the supplier. A blank amount counts as 0.</p><button class="btn" data-act="buy">Add to stock</button></div>
  <div class="card"><h2>Add a new product</h2><div class="f"><div><label for="pn">Name</label><input id="pn" autocomplete="off" aria-controls="product-name-suggestions"></div><div><label>Bangla name (optional)</label><input id="pb"></div><div><label>Unit</label><select id="pu">${unitOpts('kg')}</select></div><div><label>Sell price per unit (৳)</label><input id="ps" type="number" min="0" step="0.01"></div><div><label>Cost per unit (৳)</label><input id="pc" type="number" min="0" step="0.01"></div><div><label>Reorder level</label><input id="pr" type="number" min="0" value="5"></div><div><label>Opening quantity</label><input id="po" type="number" min="0" value="0" step="0.01"></div></div>
  <div id="product-name-suggestions" class="product-name-suggestions" role="listbox" aria-live="polite"></div>
  <p></p><button class="btn" data-act="addprod">Add product</button></div></div>
  <div class="card wrap"><h2>Products</h2><div class="stock-search"><label for="stock-search">Search stock</label><input id="stock-search" type="search" value="${esc(stockQuery)}" placeholder="Type an item name"><button class="btn" type="button" data-act="search-stock">Search</button>${stockQuery ? '<button class="btn g" type="button" data-act="clear-stock-search">Clear</button>' : ''}</div>
  <table><tr><th>Item</th><th>Unit</th><th class="n">Cost / unit</th><th class="n">Sell / unit</th><th class="n">Profit / unit</th><th class="n">In stock</th><th class="n">Stock value</th><th>Status</th><th>Actions</th></tr>
  ${shownProducts.length ? shownProducts.map(p => { const s = stock(p.id), m = p.sell - p.cost; return `<tr><td>${esc(pn(p))}</td><td>${p.unit}</td><td class="n">${TK(p.cost)}</td><td class="n">${TK(p.sell)}</td><td class="n ${m >= 0 ? 'pos' : 'neg'}">${TK(m)}</td><td class="n">${s}</td><td class="n">${TK(Math.round(s * p.cost))}</td><td>${s <= p.reorder ? '<span class="tag wr">Reorder</span>' : '<span class="tag ok">OK</span>'}</td><td><button class="btn g" data-act="editprod" data-id="${esc(p.id)}">Edit</button> <button class="btn g" data-act="rmprod" data-id="${esc(p.id)}">Remove</button></td></tr>` }).join('') : `<tr><td colspan="9" class="st">${tt('No stock items match', 'স্টকে এই পণ্যের মিল নেই')} “${esc(stockQuery)}”.</td></tr>`}</table></div>
  <div class="card wrap"><h2>Recent stock movements</h2><table><tr><th>Date</th><th>Item</th><th>Type</th><th class="n">Quantity</th><th>Note</th></tr>${hist.map(m => `<tr><td>${new Date(m.ts).toLocaleDateString()}</td><td>${esc(prod(m.pid)?.name || '')}</td><td>${m.type}</td><td class="n ${m.qty < 0 ? 'neg' : 'pos'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td>${esc(m.ref || '')}</td></tr>`).join('')}</table></div>${S.products.some(p => p.gone) ? `<div class="card"><h2>Removed products</h2>${S.products.filter(p => p.gone).map(p => `<div class="rt" style="margin:0 0 8px"><span>${esc(p.name)}</span><button class="btn g" data-act="restore" data-id="${p.id}">Restore</button></div>`).join('')}</div>` : ''}`
}

function viewExp() {
  const pre = rp[xmode], key = t => ymd(t).slice(0, xmode === 'day' ? 10 : xmode === 'month' ? 7 : 4);
  const list = S.exps.filter(e => key(e.ts) === pre).sort((a, b) => b.ts - a.ts), tot = list.reduce((a, e) => a + e.amt, 0), cat = {}, g = {};
  list.forEach(e => { cat[e.cat] = (cat[e.cat] || 0) + e.amt; const k = xmode === 'year' ? ymd(e.ts).slice(0, 7) : ymd(e.ts); g[k] = (g[k] || 0) + e.amt });
  const rows = Object.entries(g).sort(), mx = Math.max(1, ...rows.map(r => r[1])), cm = Math.max(1, ...Object.values(cat));
  const inp = xmode === 'day' ? `<input type="date" id="xd" value="${rp.day}">` : xmode === 'month' ? `<input type="month" id="xmn" value="${rp.month}">` : `<input type="number" id="xy" min="2000" max="2100" value="${rp.year}" style="width:100px">`;
  return `<h1>Expenses</h1><p class="sub">Rent, salaries, bills and other running costs.</p><div class="card"><div class="f"><div><label>Category</label><select id="ec"><option>Rent</option><option>Salary</option><option>Electricity</option><option>Transport</option><option>Other</option></select></div><div><label>Amount (৳)</label><input id="ea" type="number" min="0"></div><div><label>Note</label><input id="en"></div><button class="btn" data-act="exp">Save expense</button></div></div>
  <div class="rt"><div class="seg">${['day', 'month', 'year'].map(m => `<button class="${m === xmode ? 'on' : ''}" data-xmode="${m}">${{ day: 'Daily', month: 'Monthly', year: 'Yearly' }[m]}</button>`).join('')}</div>${inp}</div>
  <div class="kp"><div><small>Expenses in this period</small><b class="neg">${TK(tot)}</b><span>${list.length} entries</span></div></div>
  ${xmode !== 'day' && rows.length ? `<div class="card wrap"><h2>${xmode === 'month' ? 'Day' : 'Month'}</h2><table>${rows.map(([k, v]) => `<tr><td>${k}</td><td class="n">${TK(v)}</td><td style="width:45%"><div class="bar"><i style="width:${v / mx * 100}%"></i></div></td></tr>`).join('')}</table></div>` : ''}
  <div class="grid"><div class="card wrap"><h2>Entries</h2>${list.length ? `<table><tr><th>Date</th><th>Category</th><th>Note</th><th class="n">Amount</th></tr>${list.slice(0, 60).map(e => `<tr><td>${new Date(e.ts).toLocaleDateString()}</td><td>${esc(e.cat)}</td><td>${esc(e.note)}</td><td class="n">${TK(e.amt)}</td></tr>`).join('')}</table>` : '<p class="st">No expenses in this period.</p>'}</div>
  <div class="card"><h2>By category</h2>${Object.entries(cat).map(([k, v]) => `<div class="bar-row"><span>${k}</span><div class="bar" style="flex:1"><i style="width:${v / cm * 100}%"></i></div><span class="n" style="flex:0 0 100px">${TK(v)}</span></div>`).join('') || '<p class="st">Nothing yet.</p>'}</div></div>`
}
function viewRep() {
  const pre = rp[mode], key = t => ymd(t).slice(0, mode === 'day' ? 10 : mode === 'month' ? 7 : 4);
  const sales = S.sales.filter(s => key(s.ts) === pre), returns = S.returns.filter(r => key(r.ts) === pre), exps = S.exps.filter(e => key(e.ts) === pre);
  const saleById = new Map(S.sales.map(s => [s.id, s]));
  const cg = s => s.items.reduce((a, i) => a + Math.round(i.qty * i.cost), 0);
  const returnCost = r => r.items.reduce((a, i) => a + Math.round(i.qty * i.cost), 0);
  const rev = sales.reduce((a, s) => a + s.total, 0) - returns.reduce((a, r) => a + r.total, 0);
  const cogs = sales.reduce((a, s) => a + cg(s), 0) - returns.reduce((a, r) => a + returnCost(r), 0);
  const gp = rev - cogs, ex = exps.reduce((a, e) => a + e.amt, 0), net = gp - ex;
  const periodKey = t => mode === 'year' ? ymd(t).slice(0, 7) : ymd(t);
  const g = {};
  sales.forEach(s => { const k = periodKey(s.ts); (g[k] = g[k] || { n: 0, rev: 0, gp: 0 }); g[k].n++; g[k].rev += s.total; g[k].gp += s.total - cg(s) });
  returns.forEach(r => { const k = periodKey(r.ts); (g[k] = g[k] || { n: 0, rev: 0, gp: 0 }); g[k].n++; g[k].rev -= r.total; g[k].gp += returnCost(r) - r.total });
  const rows = Object.entries(g).sort(), mx = Math.max(1, ...rows.map(r => Math.max(0, r[1].rev)));
  const top = {};
  const addTop = (item, qty, amount) => { const t = top[item.name] = top[item.name] || { q: 0, r: 0, u: item.unit }; t.q += qty; t.r += amount };
  sales.forEach(s => s.items.forEach(i => addTop(i, i.qty, Math.round(i.qty * i.price))));
  returns.forEach(r => r.items.forEach(i => addTop(i, -i.qty, -i.grossAmount)));
  const tl = Object.entries(top).filter(([, t]) => t.q > 0 && t.r > 0).sort((a, b) => b[1].r - a[1].r).slice(0, 6), tm = Math.max(1, ...tl.map(x => x[1].r));
  const pay = {}; sales.forEach(s => pay[s.pay] = (pay[s.pay] || 0) + s.total);
  returns.forEach(r => { const sale = saleById.get(r.saleId); if (sale) pay[sale.pay] = (pay[sale.pay] || 0) - r.total });
  const ot = {};
  sales.forEach(s => { if (!s.agentId) return; const r = ot[s.agentId] = ot[s.agentId] || { id: s.agentId, n: s.agent || '', c: 0, rev: 0, gp: 0 }; if (s.agent) r.n = s.agent; r.c++; r.rev += s.total; r.gp += s.total - cg(s) });
  returns.forEach(ret => { const sale = saleById.get(ret.saleId); if (!sale || !sale.agentId) return; const r = ot[sale.agentId] = ot[sale.agentId] || { id: sale.agentId, n: sale.agent || '', c: 0, rev: 0, gp: 0 }; r.rev -= ret.total; r.gp += returnCost(ret) - ret.total });
  const ots = Object.values(ot).sort((a, b) => b[otm] - a[otm]), om = Math.max(1, ...ots.map(r => r[otm]));
  const otCard = `<div class="card wrap"><div class="rt" style="margin-bottom:10px"><h2 style="margin:0">Best order taker</h2><div class="seg">${[['rev', 'Sales'], ['gp', 'Gross profit'], ['c', 'Orders']].map(([k, v]) => `<button class="${k === otm ? 'on' : ''}" data-otm="${k}">${v}</button>`).join('')}</div></div>${ots.length ? `<table><tr><th>Rank</th><th>ID</th><th>Name</th><th class="n">Orders</th><th class="n">Sales</th><th class="n">Gross profit</th><th style="width:25%"></th></tr>${ots.map((r, i) => `<tr><td>${i + 1}${i === 0 ? ' <span class="tag ok">Best</span>' : ''}</td><td>${esc(r.id)}</td><td>${esc(r.n)}</td><td class="n">${r.c}</td><td class="n">${TK(r.rev)}</td><td class="n pos">${TK(r.gp)}</td><td><div class="bar"><i style="width:${r[otm] / om * 100}%"></i></div></td></tr>`).join('')}</table>` : '<p class="st">No order-taker sales in this period.</p>'}</div>`;
  const inp = mode === 'day' ? `<input type="date" id="rd" value="${rp.day}">` : mode === 'month' ? `<input type="month" id="rm" value="${rp.month}">` : `<input type="number" id="ry" min="2000" max="2100" value="${rp.year}" style="width:100px">`;
  const label = { day: 'Daily', month: 'Monthly', year: 'Yearly' }[mode];
  const events = [
    ...sales.map(s => ({ ts:s.ts, items:s.items.map(i => `${i.qty} ${i.unit} ${i.name}`).join(', '), pay:s.pay, total:s.total, profit:s.total-cg(s) })),
    ...returns.map(r => { const sale = saleById.get(r.saleId); return { ts:r.ts, items:`Return ${r.no}: `+r.items.map(i => `${i.qty} ${i.unit} ${i.name}`).join(', '), pay:sale ? sale.pay : 'Return', total:-r.total, profit:returnCost(r)-r.total } })
  ].sort((a,b)=>a.ts-b.ts);
  const table = mode === 'day' ? `<tr><th>Time</th><th>Items / return</th><th>Payment</th><th class="n">Net amount</th><th class="n">Profit</th></tr>${events.map(e => `<tr><td>${new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td>${esc(e.items)}</td><td>${esc(e.pay)}</td><td class="n">${TK(e.total)}</td><td class="n ${e.profit >= 0 ? 'pos' : 'neg'}">${TK(e.profit)}</td></tr>`).join('')}`
    : `<tr><th>${mode === 'month' ? 'Day' : 'Month'}</th><th class="n">Transactions</th><th class="n">Sales after returns</th><th class="n">Profit</th><th style="width:30%"></th></tr>${rows.map(([k, v]) => `<tr><td>${k}</td><td class="n">${v.n}</td><td class="n">${TK(v.rev)}</td><td class="n ${v.gp >= 0 ? 'pos' : 'neg'}">${TK(v.gp)}</td><td><div class="bar"><i style="width:${Math.max(0, v.rev) / mx * 100}%"></i></div></td></tr>`).join('')}`;
  return `<h1>Reports</h1><p class="sub">${label} sales, profit and expenses.</p>
  <div class="rt"><div class="seg">${['day', 'month', 'year'].map(m => `<button class="${m === mode ? 'on' : ''}" data-mode="${m}">${{ day: 'Daily', month: 'Monthly', year: 'Yearly' }[m]}</button>`).join('')}</div>${inp}<button class="btn g" data-act="csv">Download CSV</button></div>
  <div class="kp"><div><small>Sales after returns</small><b>${TK(rev)}</b><span>${sales.length} invoices · ${returns.length} returns</span></div><div><small>Cost of goods</small><b>${TK(cogs)}</b><span>what the items cost you</span></div>
  <div><small>Gross profit</small><b class="${gp >= 0 ? 'pos' : 'neg'}">${TK(gp)}</b><span>${rev ? Math.round(gp / rev * 100) : 0}% margin</span></div><div><small>Expenses</small><b>${TK(ex)}</b><span>${exps.length} entries</span></div>
  <div><small>Net profit</small><b class="${net >= 0 ? 'pos' : 'neg'}">${TK(net)}</b><span>gross profit − expenses</span></div></div>
  <div class="card wrap"><h2>${mode === 'day' ? 'Sales and returns on this day' : mode === 'month' ? 'Sales and returns by day' : 'Sales and returns by month'}</h2>${events.length ? `<table>${table}</table>` : '<p class="st">No sales or returns in this period. Pick another date or make a sale.</p>'}</div>
  ${otCard}<div class="grid"><div class="card"><h2>Best sellers by sales</h2>${tl.length ? tl.map(([n, t]) => `<div class="bar-row"><span>${esc(n)}</span><div class="bar" style="flex:1"><i style="width:${t.r / tm * 100}%"></i></div><span class="n" style="flex:0 0 100px">${t.q} ${t.u}</span></div>`).join('') : '<p class="st">Nothing sold in this period.</p>'}</div>
  <div class="card"><h2>Payment methods</h2>${Object.keys(pay).length ? Object.entries(pay).map(([k, v]) => `<div class="bar-row"><span>${k}</span><div class="bar p" style="flex:1"><i style="width:${v / rev * 100}%"></i></div><span class="n" style="flex:0 0 100px">${TK(v)}</span></div>`).join('') : '<p class="st">No payments yet.</p>'}<p><button class="btn g" data-act="chpw">Change password</button> <button class="btn g" data-act="backup-options">Backup and restore</button></p></div></div>`
}

const INVCSS = '.inv{font:14px/1.5 system-ui,sans-serif;color:#18213a;max-width:640px;margin:0 auto;padding:8px}.inv .ih{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #18213a;padding-bottom:12px;margin-bottom:12px}.inv table{width:100%;border-collapse:collapse;margin:12px 0}.inv th,.inv td{padding:8px 6px;border-bottom:1px solid #e6eaf3;text-align:left}.inv .n{text-align:right}.inv .it{margin-left:auto;width:260px}.inv .it div{display:flex;justify-content:space-between;padding:3px 0}.inv .it .g{font-size:18px;font-weight:800;border-top:2px solid #18213a;margin-top:4px;padding-top:6px}.inv .ft{text-align:center;color:#7280a0;margin-top:20px;font-size:12px}';
const phones = () => [...new Set(S.sales.map(x => x.cust && x.cust.p).filter(Boolean))].slice(0, 200);
const cloudTxt = () => 'Saved to database';
function invHTML(x) {
  const c = x.cust || {}, sub = x.items.reduce((a, i) => a + Math.round(i.qty * i.price), 0);
  const returnTotal = x.returnTotal || 0, refundTotal = (x.returns || []).reduce((a, r) => a + r.refund, 0);
  const creditUsed = x.creditUsed || 0, netTotal = x.total - returnTotal, netPaid = x.paid + creditUsed - refundTotal;
  return `<div class="inv"><div class="ih"><div><b style="font-size:20px">মেসার্স মায়া ট্রেডার্স</b><br>খরনা বাজার, শাজাহানপুর, বগুড়া<br>Tel: 01614740166</div><div style="text-align:right"><b>${x.no}</b><br>${new Date(x.ts).toLocaleString()}<br>Payment: ${esc(x.pay)}</div></div>
  <div><b>Bill to</b><br>${esc(c.n || 'Walk-in customer')}${c.p ? '<br>' + esc(c.p) : ''}${c.a ? '<br>' + esc(c.a) : ''}</div>
  <table><tr><th>Item</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th></tr>${x.items.map(i => `<tr><td>${esc(i.name)}</td><td class="n">${i.qty} ${i.unit}</td><td class="n">${TK(i.price)}</td><td class="n">${TK(Math.round(i.qty * i.price))}</td></tr>`).join('')}</table>
  ${x.returns && x.returns.length ? `<table><tr><th>Credit note</th><th>Date</th><th class="n">Returned value</th><th class="n">Cash refunded</th></tr>${x.returns.map(r => `<tr><td>${esc(r.no)}</td><td>${new Date(r.ts).toLocaleDateString()}</td><td class="n">−${TK(r.total)}</td><td class="n">${TK(r.refund)}</td></tr>`).join('')}</table>` : ''}
  <div class="it"><div><span>Subtotal</span><span>${TK(sub)}</span></div><div><span>Discount</span><span>${TK(x.disc)}</span></div><div><span>Original invoice total</span><span>${TK(x.total)}</span></div>${returnTotal ? `<div><span>Returns / credit notes</span><span>−${TK(returnTotal)}</span></div>` : ''}<div class="g"><span>Net amount</span><span>${TK(netTotal)}</span></div><div><span>Paid at sale</span><span>${TK(x.paid)}</span></div>${creditUsed ? `<div><span>Customer credit applied</span><span>${TK(creditUsed)}</span></div>` : ''}${refundTotal ? `<div><span>Cash refunded</span><span>−${TK(refundTotal)}</span></div>` : ''}${netTotal > netPaid ? `<div style="color:#d6455d;font-weight:700"><span>Balance before later collections</span><span>${TK(netTotal - netPaid)}</span></div>` : netPaid > netTotal ? `<div style="color:#16845b;font-weight:700"><span>Customer credit</span><span>${TK(netPaid - netTotal)}</span></div>` : ''}</div><div class="ft">Thank you for shopping with us.</div></div>`
}
async function saveFile(name, data) {
  try {
    if (DL) return await DL.save({ filename: name, data });
    const type = name.toLowerCase().endsWith('.csv') ? 'text/csv;charset=utf-8' : 'text/html;charset=utf-8';
    const url = URL.createObjectURL(new Blob([data], { type })), link = document.createElement('a');
    link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) { toast(e && e.code === 'declined' ? 'Download cancelled' : 'Download failed') }
}
async function push(x) { if (!DB) return false; try { await DB.doc('invoices/' + x.id).set(JSON.parse(JSON.stringify(x))); x.cloud = true; save(); return true } catch (e) { return false } }
const findDoc = (k, id) => (k === 'sale' ? S.sales : k === 'buy' ? S.buys : k === 'return' ? S.returns : S.pays).find(x => x.id === id);
function docHTML(k, x) {
  const head = t => `<div class="inv"><div class="ih"><div><b style="font-size:20px">মেসার্স মায়া ট্রেডার্স</b><br>খরনা বাজার, শাজাহানপুর, বগুড়া<br>Tel: 01614740166</div><div style="text-align:right"><b>${x.no}</b><br>${new Date(x.ts).toLocaleString()}<br><b>${t}</b></div></div>`;
  if (k === 'return') return head('Sales return / credit note') + `<div><b>Customer</b><br>${esc(x.cust.n || 'Walk-in customer')}${x.cust.p ? '<br>' + esc(x.cust.p) : ''}<br>Original invoice: ${esc(x.saleNo)}</div><table><tr><th>Item</th><th class="n">Qty returned</th><th class="n">Unit price</th><th class="n">Value before discount</th></tr>${x.items.map(i => `<tr><td>${esc(i.name)}</td><td class="n">${i.qty} ${i.unit}</td><td class="n">${TK(i.price)}</td><td class="n">${TK(i.grossAmount)}</td></tr>`).join('')}</table><div class="it"><div class="g"><span>Invoice credit</span><span>${TK(x.total)}</span></div><div><span>Cash refunded</span><span>${TK(x.refund)}</span></div></div>${x.note ? `<p>Note: ${esc(x.note)}</p>` : ''}<div class="ft">Returned items have been added back to stock.</div></div>`;
  if (k === 'buy') return head('Purchase bill') + `<div><b>Supplier</b><br>${esc(x.supplier)}</div><table><tr><th>Item</th><th class="n">Qty</th><th class="n">Unit cost</th><th class="n">Amount</th></tr><tr><td>${esc(x.name)}</td><td class="n">${x.qty} ${x.unit}</td><td class="n">${TK(x.unitCost)}</td><td class="n">${TK(x.total)}</td></tr></table><div class="it"><div class="g"><span>Total</span><span>${TK(x.total)}</span></div><div><span>Paid</span><span>${TK(x.paid)}</span></div>${x.total > x.paid ? `<div style="color:#d6455d;font-weight:700"><span>Balance due</span><span>${TK(x.total - x.paid)}</span></div>` : ''}</div></div>`;
  return head(x.kind === 'rec' ? 'Payment receipt' : 'Payment voucher') + `<div><b>${x.kind === 'rec' ? 'Received from' : 'Paid to'}</b><br>${esc(x.name || x.party)}${x.phone ? '<br>' + esc(x.phone) : ''}</div><table><tr><th>Method</th><th>Note</th><th class="n">Amount</th></tr><tr><td>${esc(x.method)}</td><td>${esc(x.note || '')}</td><td class="n">${TK(x.amt)}</td></tr></table><div class="ft">Thank you.</div></div>`
}
function showDocX(k, x) { $('#modal').innerHTML = `<div class="ov"><div class="md"><div class="mt"><span class="st" id="ist">${k === 'sale' ? cloudTxt() : ''}</span><span><button class="btn g" data-dd="${k}:${x.id}">Download</button> <button class="btn g" data-act="print">Print</button> <button class="btn" data-act="close">Close</button></span></div>${k === 'sale' ? invHTML(x) : docHTML(k, x)}</div></div>`; applyLang($('#modal')) }
const showInv = x => showDocX('sale', x);
async function downloadDoc(k, x) {
  const d = document.createElement('div');
  d.innerHTML = k === 'sale' ? invHTML(x) : docHTML(k, x);
  applyLang(d);
  const html = '<!DOCTYPE html><html lang="' + lang + '"><head><meta charset="utf-8"><title>' + x.no + '</title><style>' + INVCSS + 'body{margin:24px}</style></head><body>' + d.innerHTML + '</body></html>';
  if (window.shopLedgerDesktop && typeof window.shopLedgerDesktop.savePdf === 'function') {
    try {
      const result = await window.shopLedgerDesktop.savePdf(html, x.no + '.pdf');
      toast(result.saved ? 'PDF downloaded' : result.error || 'PDF download cancelled');
    } catch (e) {
      toast('PDF download failed');
    }
    return;
  }

  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const printWindow = window.open(url, '_blank');
  if (!printWindow) {
    URL.revokeObjectURL(url);
    toast('Allow pop-ups to save this PDF');
    return;
  }
  printWindow.addEventListener('load', () => {
    URL.revokeObjectURL(url);
    printWindow.focus();
    printWindow.print();
  }, { once: true });
}
const downloadInv = x => downloadDoc('sale', x);
function docList(k) { return (k === 'sale' ? S.sales.map(x => ({ x, no: x.no, ts: x.ts, name: x.cust ? x.cust.n || '' : 'Walk-in customer', phone: x.cust ? x.cust.p || '' : '', total: x.total - (x.returnTotal || 0), due: x.total - (x.returnTotal || 0) - x.paid - (x.creditUsed || 0) + (x.returns || []).reduce((a, r) => a + r.refund, 0), cloud: x.cloud })) : k === 'buy' ? S.buys.map(x => ({ x, no: x.no, ts: x.ts, name: x.supplier, phone: '', total: x.total, due: x.total - x.paid })) : k === 'return' ? S.returns.map(x => ({ x, no: x.no, ts: x.ts, name: x.cust.n || '', phone: x.cust.p || '', total: x.total, due: 0 })) : S.pays.map(x => ({ x, no: x.no, ts: x.ts, name: x.name || x.party, phone: x.phone || '', total: x.amt, due: 0 }))).sort((a, b) => b.ts - a.ts) }
const nameHit = (d, q) => { const t = q.trim().toLowerCase(); if (!t) return true; const dg = t.replace(/\D/g, ''); return (d.no || '').toLowerCase().includes(t) || !!(dg && (d.phone || '').replace(/\D/g, '').includes(dg)) || fz(d.name || '', q) < Infinity };
function viewInv() {
  const dateFiltered = dk === 'sale' && salesDate;
  const L = docList(dk).filter(d => (!dateFiltered || ymd(d.ts) === salesDate) && nameHit(d, qi)), shown = dateFiltered ? L : L.slice(0, 40), pend = S.sales.filter(x => !x.cloud).length;
  return `<h1>Invoices</h1><p class="sub">Returns are recorded against the original invoice, restore stock, and issue a credit note.</p>
  <div class="rt"><div class="seg">${[['sale', 'Sales'], ['return', 'Returns'], ['buy', 'Purchases'], ['pay', 'Payments']].map(([k, v]) => `<button class="${k === dk ? 'on' : ''}" data-dk="${k}">${v}</button>`).join('')}</div></div>
  <div class="card"><div class="f"><div style="grid-column:span 2"><label>Search</label><input id="qi" value="${esc(qi)}" placeholder="e.g. 01711 or Rahim"></div>${dk === 'sale' ? `<div><label for="sales-date">Sales date</label><input id="sales-date" type="date" value="${salesDate}"></div>${dateFiltered ? '<button class="btn g" data-act="sales-date-clear">Show all dates</button>' : ''}<button class="btn g" data-act="sync" ${pend ? '' : 'disabled'}>Sync ${pend} to cloud</button>` : ''}</div></div>
  <div class="card wrap"><h2>${L.length} document${L.length === 1 ? '' : 's'}${!dateFiltered && L.length > 40 ? ' (latest 40)' : ''}</h2>${L.length ? `<table><tr><th>Number</th><th>Date</th><th>Name</th><th>Phone</th><th class="n">Total</th>${dk === 'sale' ? '<th>Cloud</th>' : ''}<th></th></tr>${shown.map(d => `<tr><td>${d.no}</td><td>${new Date(d.ts).toLocaleDateString()}</td><td>${esc(d.name)}</td><td>${esc(d.phone)}</td><td class="n">${TK(d.total)}${d.due > 0 ? '<div class="st">' + TK(d.due) + ' due</div>' : ''}</td>${dk === 'sale' ? `<td>${d.cloud ? '<span class="tag ok">Saved</span>' : '<span class="tag wr">Waiting</span>'}</td>` : ''}<td><button class="btn g" data-doc="${dk}:${d.x.id}">View</button> <button class="btn g" data-dd="${dk}:${d.x.id}">Download</button>${dk === 'sale' && d.x.items.some(i => i.qty > (i.returned || 0)) ? ` <button class="btn g" data-act="return-sale" data-id="${d.x.id}">Return items</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="st">Nothing matches. Try a different name or number.</p>'}</div>`
}
function showReturnForm(s) {
  const items = s.items.filter(i => i.qty > (i.returned || 0));
  $('#modal').innerHTML = `<div class="ov"><div class="md"><div class="mt"><h2>Return items · ${esc(s.no)}</h2><button class="btn g" data-act="close">Cancel</button></div><p class="st">Enter only the quantity physically received back. It will be added to stock and credited against this invoice. Any extra payment remains as customer credit unless refunded below.</p>${s.cust ? '' : '<p class="st neg">This walk-in invoice has no customer account, so refund the full return credit in cash.</p>'}<div class="wrap"><table><tr><th>Item</th><th class="n">Sold</th><th class="n">Returned</th><th>Return now</th></tr>${items.map(i => `<tr><td>${esc(i.name)}<div class="st">${TK(i.price)} per ${i.unit}</div></td><td class="n">${i.qty} ${i.unit}</td><td class="n">${i.returned || 0} ${i.unit}</td><td><input type="number" min="0" max="${i.qty - (i.returned || 0)}" step="${step(i.unit)}" value="0" data-return-item="${i.id}"></td></tr>`).join('')}</table></div><div class="f" style="margin-top:14px"><div><label for="return-refund">Cash refunded now (৳)</label><input id="return-refund" type="number" min="0" step="0.01" value="0"></div><div><label for="return-note">Reason / note (optional)</label><input id="return-note"></div></div><p class="st">Refunds are limited to the customer's available credit after this return.</p><button class="btn" data-act="submit-return" data-id="${s.id}">Save return and update stock</button></div></div>`;
  applyLang($('#modal'));
}
function showProductEdit(p) {
  $('#modal').innerHTML = `<div class="ov"><div class="md" style="max-width:420px"><h2>Edit product</h2><label for="edit-prod-name">Name</label><input id="edit-prod-name" value="${esc(p.name)}"><label for="edit-prod-sell" style="margin-top:12px">Selling price per unit (৳)</label><input id="edit-prod-sell" type="number" min="0" step="0.01" value="${(p.sell / 100).toFixed(2)}"><label for="edit-prod-cost" style="margin-top:12px">Cost per unit (৳)</label><input id="edit-prod-cost" type="number" min="0" step="0.01" value="${(p.cost / 100).toFixed(2)}"><p style="margin-bottom:0"><button class="btn" data-act="saveprod" data-id="${esc(p.id)}">Save changes</button> <button class="btn g" data-act="close">Cancel</button></p></div></div>`;
  applyLang($('#modal'));
}
const cloud = (c, o) => { if (DB) try { DB.doc(c + '/' + o.id).set(JSON.parse(JSON.stringify(o))).catch(() => { }) } catch (e) { } };
function customerCredit(name, phone) { const party = parties('rec').find(r => phone ? r.p === phone : r.n === name); return party ? party.credit : 0 }
function sumUp() {
  const sub = cart.reduce((x, c) => x + Math.round(c.qty * c.price), 0), t = sub - Math.min(P($('#disc').value), sub);
  const credit = Math.min(customerCredit(cu.n, cu.p), t), paid = Math.min(P($('#rcv').value), t - credit);
  $('#total').textContent = TK(t);
  $('#due').textContent = (credit ? 'Customer credit applied ' + TK(credit) + '. ' : '') +
    (t > credit + paid ? 'Customer owes ' + TK(t - credit - paid) + ' (goes to Accounts)' : '');
}
function sumFieldUp() {
  const subtotal = fcart.reduce((sum, item) => sum + Math.round(item.qty * item.price), 0);
  const total = subtotal - Math.min(fieldDiscount, subtotal), subtotalNode = $('#fsubtotal'), totalNode = $('#ftotal'), discountNode = $('#fdiscount-value');
  if (subtotalNode) subtotalNode.textContent = TK(subtotal);
  if (totalNode) totalNode.textContent = TK(total);
  if (discountNode) discountNode.textContent = TK(Math.min(fieldDiscount, subtotal));
}
function paymentMatchesParty(payment, party, kind) { return kind === 'rec' ? (payment.phone ? payment.phone === party.p : payment.party === party.n) : payment.party === party.n }
function parties(kind) {
  const m = {};
  if (kind === 'pay') S.buys.forEach(b => { const r = m[b.supplier] = m[b.supplier] || { k: b.supplier, n: b.supplier, p: '', tot: 0, paid: 0, last: 0 }; r.tot += b.total; r.paid += b.paid; r.last = Math.max(r.last, b.ts) });
  else S.sales.forEach(x => { if (!x.cust) return; const k = x.cust.p || x.cust.n, r = m[k] = m[k] || { k, n: x.cust.n || k, p: x.cust.p || '', tot: 0, paid: 0, last: 0 }; r.tot += x.total; r.paid += x.paid; r.last = Math.max(r.last, x.ts) });
  if (kind === 'rec') S.returns.forEach(y => {
    const key = y.cust.p || y.cust.n, r = m[key];
    if (r) { r.tot -= y.total; r.paid -= y.refund; r.last = Math.max(r.last, y.ts) }
  });
  S.pays.filter(y => y.kind === kind).forEach(y => {
    const r = kind === 'rec' ? (y.phone ? m[y.phone] : Object.values(m).find(p => p.n === y.party)) : m[y.party];
    if (r) { r.paid += y.amt; r.last = Math.max(r.last, y.ts) }
  });
  return Object.values(m).map(r => ({ ...r, due: r.tot - r.paid, credit: Math.max(r.paid - r.tot, 0) }))
}
function viewAcct() {
  const rec = parties('rec'), pay = parties('pay'), sum = a => a.reduce((x, r) => x + Math.max(r.due, 0), 0), credits = rec.filter(r => r.credit > 0), creditTotal = credits.reduce((x, r) => x + r.credit, 0), hit = r => nameHit({ name: r.n, phone: r.p || '' }, qa); let body;
  if (ah === 'out') {
    const rows = (acct === 'rec' ? rec : pay).filter(r => r.due > 0 && hit(r)).sort((a, b) => b.due - a.due);
    const visibleCredits = credits.filter(hit);
    const creditSummary = acct === 'rec' && visibleCredits.length ? `<div class="st"><b>Customer credit to refund or carry forward: ${TK(visibleCredits.reduce((x, r) => x + r.credit, 0))}</b><br>${visibleCredits.map(r => `${esc(r.n)}: ${TK(r.credit)}`).join(' · ')}</div>` : '';
    body = (rows.length ? `<table><tr><th>Name</th>${acct === 'rec' ? '<th>Phone</th>' : ''}<th class="n">Total billed</th><th class="n">Paid</th><th class="n">Due</th><th>Last activity</th><th></th></tr>${rows.map(r => `<tr><td>${esc(r.n)}</td>${acct === 'rec' ? '<td>' + esc(r.p) + '</td>' : ''}<td class="n">${TK(r.tot)}</td><td class="n">${TK(r.paid)}</td><td class="n ${acct === 'rec' ? 'pos' : 'neg'}"><b>${TK(r.due)}</b></td><td>${new Date(r.last).toLocaleDateString()}</td><td><button class="btn g" data-pk="${acct}" data-party="${esc(r.k)}">${acct === 'rec' ? 'Collect' : 'Pay'}</button></td></tr>`).join('')}</table>` : '<p class="st">Nothing outstanding here.</p>') + creditSummary;
  }
  else {
    const ev = [];
    if (acct === 'rec') { S.sales.forEach(x => { const due = x.total - x.paid - (x.creditUsed || 0); if (x.cust && due > 0) ev.push({ ts: x.ts, no: x.no, k: 'sale', id: x.id, n: x.cust.n || x.cust.p, p: x.cust.p || '', t: 'Credit given', a: due, c: 'wr' }); if (x.cust && x.creditUsed) ev.push({ ts: x.ts, no: x.no, k: 'sale', id: x.id, n: x.cust.n || x.cust.p, p: x.cust.p || '', t: 'Customer credit applied', a: x.creditUsed, c: 'ok' }) }); S.returns.forEach(y => ev.push({ ts: y.ts, no: y.no, k: 'return', id: y.id, n: y.cust.n || y.cust.p, p: y.cust.p || '', t: 'Goods returned / credit note', a: y.total, c: 'ok' })); S.pays.filter(y => y.kind === 'rec').forEach(y => ev.push({ ts: y.ts, no: y.no, k: 'pay', id: y.id, n: y.name, p: y.phone || '', t: 'Collection', a: y.amt, c: 'ok' })) }
    else { S.buys.forEach(x => { if (x.total > x.paid) ev.push({ ts: x.ts, no: x.no, k: 'buy', id: x.id, n: x.supplier, p: '', t: 'Bought on credit', a: x.total - x.paid, c: 'wr' }) }); S.pays.filter(y => y.kind === 'pay').forEach(y => ev.push({ ts: y.ts, no: y.no, k: 'pay', id: y.id, n: y.name, p: '', t: 'Payment made', a: y.amt, c: 'ok' })) }
    const L = ev.filter(e => hit(e)).sort((a, b) => b.ts - a.ts);
    body = L.length ? `<table><tr><th>Date</th><th>Document</th><th>Name</th><th>Event</th><th class="n">Amount</th><th></th></tr>${L.slice(0, 50).map(e => `<tr><td>${new Date(e.ts).toLocaleDateString()}</td><td>${e.no}</td><td>${esc(e.n)}</td><td><span class="tag ${e.c}">${e.t}</span></td><td class="n">${TK(e.a)}</td><td><button class="btn g" data-doc="${e.k}:${e.id}">View</button></td></tr>`).join('')}</table>` : '<p class="st">No history yet.</p>'
  }
  return `<h1>Accounts</h1><p class="sub">Money customers owe you, and money you owe suppliers.</p>
  <div class="kp"><div><small>To collect from customers</small><b class="pos">${TK(sum(rec))}</b><span>${rec.filter(r => r.due > 0).length} customers</span></div><div><small>Customer credit balances</small><b>${TK(creditTotal)}</b><span>${credits.length} customers</span></div><div><small>To pay to suppliers</small><b class="neg">${TK(sum(pay))}</b><span>${pay.filter(r => r.due > 0).length} suppliers</span></div><div><small>Net position</small><b class="${sum(rec) - creditTotal >= sum(pay) ? 'pos' : 'neg'}">${TK(sum(rec) - creditTotal - sum(pay))}</b><span>receivables − customer credit − payables</span></div></div>
  <div class="rt"><div class="seg"><button class="${acct === 'rec' ? 'on' : ''}" data-acct="rec">Receivable</button><button class="${acct === 'pay' ? 'on' : ''}" data-acct="pay">Payable</button></div><div class="seg"><button class="${ah === 'out' ? 'on' : ''}" data-ah="out">Outstanding</button><button class="${ah === 'hist' ? 'on' : ''}" data-ah="hist">History</button></div><input id="qa" value="${esc(qa)}" placeholder="Search name or phone" style="width:220px"></div>
  <div class="card wrap"><h2>${acct === 'rec' ? 'Receivable' : 'Payable'}</h2>${body}</div>`
}
function showParty(kind, key) {
  const r = parties(kind).find(x => x.k === key); if (!r) return; const L = [];
  if (kind === 'pay') S.buys.filter(b => b.supplier === key).forEach(b => L.push({ ts: b.ts, d: 'Delivery: ' + b.qty + ' ' + b.unit + ' ' + b.name, bill: b.total, paid: b.paid }));
  else S.sales.filter(x => x.cust && (x.cust.p || x.cust.n) === key).forEach(x => L.push({ ts: x.ts, d: 'Invoice ' + x.no + ((x.creditUsed || 0) ? ' · customer credit applied ' + TK(x.creditUsed) : ''), bill: x.total, paid: x.paid }));
  if (kind === 'rec') S.returns.filter(y => (y.cust.p || y.cust.n) === key).forEach(y => L.push({ ts: y.ts, d: 'Return · ' + y.no, bill: -y.total, paid: -y.refund }));
  S.pays.filter(y => y.kind === kind && paymentMatchesParty(y, r, kind)).forEach(y => L.push({ ts: y.ts, d: (kind === 'rec' ? 'Collected' : 'Paid') + ' · ' + y.method + (y.note ? ' · ' + y.note : ''), bill: 0, paid: y.amt }));
  L.sort((a, b) => a.ts - b.ts); let bal = 0; L.forEach(l => { bal += l.bill - l.paid; l.bal = bal });
  $('#modal').innerHTML = `<div class="ov"><div class="md"><div class="mt"><b style="font-size:18px">${esc(r.n)}</b><button class="btn g" data-act="close">Close</button></div>
  <p class="st">${esc(r.p)} ${r.due >= 0 ? 'Balance due:' : 'Customer credit:'} <b class="${r.due > 0 ? 'neg' : 'pos'}">${TK(Math.abs(r.due))}</b></p>
  <div class="f"><div><label>Amount (৳)</label><input id="pa" type="number" min="0" step="0.01" value="${r.due > 0 ? r.due / 100 : ''}"></div><div><label>Method</label><select id="pm"><option>Cash</option><option>bKash</option><option>Bank</option></select></div><div><label>${kind === 'rec' ? 'Collected by / note' : 'Note'}</label><input id="pn2"></div><button class="btn" data-act="settle" data-kind="${kind}" data-key="${esc(key)}">${kind === 'rec' ? 'Record collection' : 'Record payment'}</button></div>
  <h2 style="margin:20px 0 8px">Statement${L.length > 25 ? ' (latest 25)' : ''}</h2><div class="wrap"><table><tr><th>Date</th><th>Details</th><th class="n">Billed</th><th class="n">Paid</th><th class="n">Balance</th></tr>${L.slice(-25).reverse().map(l => `<tr><td>${new Date(l.ts).toLocaleDateString()}</td><td>${esc(l.d)}</td><td class="n">${l.bill ? TK(l.bill) : ''}</td><td class="n">${l.paid ? TK(l.paid) : ''}</td><td class="n">${TK(l.bal)}</td></tr>`).join('')}</table></div></div></div>`
}
const live = () => S.products.filter(p => !p.gone), pn = p => lang === 'bn' && p.bn ? p.bn : p.name, pendN = () => S && S.orders ? S.orders.filter(o => o.status === 'pending').length : 0;
const nextNo = (p, k) => p + '-' + String(++S[k]).padStart(6, '0');
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d } catch (e) { return d } }, lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } };
try { lang = localStorage.getItem('sl-lang') || 'en' } catch (e) { }
/* Bangla */
const BN = {}; `Sell|বিক্রি
Sell requests|বিক্রয় অনুরোধ
Field Managers|ফিল্ড ম্যানেজার
Field Manager Sign In|ফিল্ড ম্যানেজার সাইন ইন
Add a field manager|ফিল্ড ম্যানেজার যোগ করুন
Manager ID|ম্যানেজার আইডি
Password (8–128 characters)|পাসওয়ার্ড (৮–১২৮ অক্ষর)
Manager accounts|ম্যানেজার অ্যাকাউন্ট
Active|সক্রিয়
Inactive|নিষ্ক্রিয়
Deactivate|নিষ্ক্রিয় করুন
Activate|সক্রিয় করুন
Order history|অর্ডার ইতিহাস
My order history|আমার অর্ডার ইতিহাস
Refresh history|ইতিহাস রিফ্রেশ
Sign out|সাইন আউট
Invoices|ইনভয়েস
Stock|স্টক
Accounts|হিসাব
Expenses|খরচ
Reports|রিপোর্ট
Customer|ক্রেতা
Phone number|ফোন নম্বর
Customer name|ক্রেতার নাম
Address (optional)|ঠিকানা (ঐচ্ছিক)
Address|ঠিকানা
Current bill|বর্তমান বিল
Discount (৳)|ছাড় (৳)
Discount|ছাড়
Subtotal|উপমোট
Received now (৳)|এখন পাওয়া (৳)
Payment method|পেমেন্ট পদ্ধতি
Cash|নগদ
Card|কার্ড
bKash|বিকাশ
Bank|ব্যাংক
Total|মোট
Complete sale|বিক্রি সম্পন্ন করুন
Search items…|পণ্য খুঁজুন…
Closest matches|কাছাকাছি ফলাফল
Your bill is empty. Pick an item on the left.|বিল খালি। বাম দিক থেকে পণ্য বাছুন।
No match. Add the product on the Stock page.|মেলেনি। স্টক পাতায় পণ্য যোগ করুন।
Products|পণ্য
Stock value (at cost)|স্টকের মূল্য (ক্রয়মূল্যে)
Items to reorder|আবার কিনতে হবে
Receive stock|স্টক গ্রহণ
Product|পণ্য
Search products|পণ্য খুঁজুন
Type product name…|পণ্যের নাম লিখুন…
Type the first letters to search products.|পণ্য খুঁজতে প্রথম অক্ষরগুলো লিখুন।
No products start with that search.|এই অক্ষর দিয়ে কোনো পণ্য শুরু হয় না।
Show all products|সব পণ্য দেখুন
Hide products|পণ্য লুকান
Add|যোগ করুন
Quantity received|প্রাপ্ত পরিমাণ
Cost per unit (৳)|প্রতি ইউনিট খরচ (৳)
Supplier|সরবরাহকারী
Paid now (৳)|এখন পরিশোধ (৳)
Add to stock|স্টকে যোগ করুন
Add a new product|নতুন পণ্য যোগ করুন
Name|নাম
Bangla name (optional)|বাংলা নাম (ঐচ্ছিক)
Unit|একক
Sell price per unit (৳)|প্রতি ইউনিট বিক্রয়মূল্য (৳)
Reorder level|পুনঃক্রয়ের সীমা
Opening quantity|শুরুর পরিমাণ
Add product|পণ্য যোগ করুন
Add to bill|বিলে যোগ করুন
Add to request|অনুরোধে যোগ করুন
Select a product and tap Add to bill.|পণ্য নির্বাচন করে বিলে যোগ করুন চাপুন।
Select a product and tap Add to request.|পণ্য নির্বাচন করে অনুরোধে যোগ করুন চাপুন।
Your bill is empty. Add a product below.|আপনার বিল খালি। নিচে পণ্য যোগ করুন।
Add products to start the request.|অনুরোধ শুরু করতে পণ্য যোগ করুন।
Edit product|পণ্য সম্পাদনা
Selling price per unit (৳)|প্রতি ইউনিট বিক্রয়মূল্য (৳)
Edit|সম্পাদনা
Actions|কার্যক্রম
Save changes|পরিবর্তন সংরক্ষণ
Product updated|পণ্য আপডেট হয়েছে
Enter a product name|পণ্যের নাম লিখুন
Enter a valid selling price|বিক্রয়মূল্য সঠিকভাবে লিখুন
Enter a valid product cost|পণ্যের সঠিক খরচ লিখুন
Search stock|স্টক খুঁজুন
Type an item name|পণ্যের নাম লিখুন
Search|খুঁজুন
Clear|মুছুন
Similar products|একই রকম পণ্য
Item|পণ্য
Cost / unit|খরচ / ইউনিট
Sell / unit|বিক্রয় / ইউনিট
Profit / unit|লাভ / ইউনিট
In stock|স্টকে আছে
Stock value|স্টকের মূল্য
Reorder|আবার কিনুন
OK|ঠিক আছে
Remove|সরান
Removed products|সরানো পণ্য
Restore|ফিরিয়ে আনুন
Recent stock movements|সাম্প্রতিক স্টক লেনদেন
Date|তারিখ
Type|ধরন
Quantity|পরিমাণ
Note|নোট
Category|খাত
Amount (৳)|পরিমাণ (৳)
Save expense|খরচ সংরক্ষণ
Rent|ভাড়া
Salary|বেতন
Electricity|বিদ্যুৎ
Transport|পরিবহন
Other|অন্যান্য
Daily|দৈনিক
Monthly|মাসিক
Yearly|বার্ষিক
Entries|এন্ট্রি
By category|খাত অনুযায়ী
Day|দিন
Month|মাস
Bills|বিল
Sales|বিক্রি
Cost of goods|পণ্যের খরচ
Gross profit|মোট লাভ
Net profit|নিট লাভ
Download CSV|CSV ডাউনলোড
Sales date|বিক্রির তারিখ
Requests date|অনুরোধের তারিখ
Show all dates|সব তারিখ দেখুন
Backup and restore|ব্যাকআপ ও পুনরুদ্ধার
Change password|পাসওয়ার্ড পরিবর্তন
Backup to local storage|লোকাল স্টোরেজে ব্যাকআপ
Restore from local file|লোকাল ফাইল থেকে পুনরুদ্ধার
Create encrypted backup|এনক্রিপ্ট করা ব্যাকআপ তৈরি করুন
Restore data|ডেটা পুনরুদ্ধার করুন
Best sellers by sales|সবচেয়ে বেশি বিক্রি
Payment methods|পেমেন্ট পদ্ধতি
To collect from customers|ক্রেতাদের কাছে পাওনা
To pay to suppliers|সরবরাহকারীকে দেনা
Net position|নিট অবস্থান
Receivable|পাওনা
Payable|দেনা
Outstanding|বকেয়া
History|ইতিহাস
Collect|আদায়
Pay|পরিশোধ
Close|বন্ধ
Statement|বিবরণী
Record collection|আদায় সংরক্ষণ
Record payment|পরিশোধ সংরক্ষণ
Method|পদ্ধতি
Details|বিবরণ
Billed|বিল
Paid|পরিশোধিত
Balance|ব্যালেন্স
Last activity|শেষ লেনদেন
Phone|ফোন
Total billed|মোট বিল
Due|বাকি
Search|খুঁজুন
Number|নম্বর
Document|নথি
Event|ঘটনা
Cloud|ক্লাউড
View|দেখুন
Download|ডাউনলোড
Print|প্রিন্ট
Saved|সংরক্ষিত
Waiting|অপেক্ষায়
Bill to|ক্রেতা
Walk-in customer|সাধারণ ক্রেতা
Qty|পরিমাণ
Unit price|একক মূল্য
Unit cost|একক খরচ
Amount|টাকা
Subtotal|উপমোট
Discount|ছাড়
Balance due|বাকি টাকা
Received from|যার কাছ থেকে পাওয়া
Paid to|যাকে পরিশোধ
Thank you for shopping with us.|আমাদের কাছ থেকে কেনাকাটার জন্য ধন্যবাদ।
Thank you.|ধন্যবাদ।
Purchase bill|ক্রয় বিল
Payment receipt|পেমেন্ট রশিদ
Payment voucher|পেমেন্ট ভাউচার
Purchases|ক্রয়
Payments|পেমেন্ট
Credit given|বাকিতে বিক্রি
Collection|আদায়
Bought on credit|বাকিতে কেনা
Payment made|পরিশোধ করা হয়েছে
Pending|অপেক্ষমাণ
Confirmed|নিশ্চিত
Rejected|প্রত্যাখ্যাত
Available|আছে
Short|কম আছে
Confirm sale|বিক্রি নিশ্চিত করুন
Confirm sell request|অনুরোধ নিশ্চিত করুন
Remove product|পণ্য সরান
Send request|অনুরোধ পাঠান
Confirm sending request|অনুরোধ পাঠানো নিশ্চিত করুন
Hold to sell|বিক্রির জন্য চেপে ধরুন
Hold to confirm|নিশ্চিত করতে চেপে ধরুন
Hold to remove|সরাতে চেপে ধরুন
Hold to send|পাঠাতে চেপে ধরুন
Press and hold the button to confirm|নিশ্চিত করতে বোতামটি চেপে ধরে রাখুন
Cancel|বাতিল করুন
Reject|প্রত্যাখ্যান
Items|পণ্যসংখ্যা
Retailer|খুচরা বিক্রেতা
Shop / retailer name|দোকান / বিক্রেতার নাম
Your name (order taker)|আপনার নাম (অর্ডার গ্রহণকারী)
Order request|অর্ডার অনুরোধ
Request|অনুরোধ
My requests|আমার অনুরোধ
Field app link|ফিল্ড অ্যাপের লিংক
Username|ব্যবহারকারীর নাম
Sign in|সাইন ইন
Invalid username or password|ভুল ব্যবহারকারীর নাম বা পাসওয়ার্ড
Password|পাসওয়ার্ড
🔒 Lock|🔒 লক
Change password|পাসওয়ার্ড পরিবর্তন
Current password|বর্তমান পাসওয়ার্ড
New password|নতুন পাসওয়ার্ড
Confirm password|পাসওয়ার্ড নিশ্চিত করুন
Save|সংরক্ষণ
Best order taker|সেরা অর্ডার গ্রহণকারী
Order taker ID|অর্ডার গ্রহণকারীর আইডি
Orders|অর্ডার
Rank|র‍্যাঙ্ক
ID|আইডি
Best|সেরা
Full|পূর্ণ
Blank = 0|ফাঁকা = ০
Expenses in this period|এই সময়ের খরচ`.split('\n').forEach(l => { const i = l.indexOf('|'); if (i > 0) BN[l.slice(0, i)] = l.slice(i + 1) });
const UN = { kg: 'কেজি', litre: 'লিটার', piece: 'পিস', dozen: 'ডজন', pack: 'প্যাকেট', left: 'বাকি', per: 'প্রতি', bills: 'বিল', bill: 'বিল', customers: 'জন ক্রেতা', suppliers: 'জন সরবরাহকারী', entries: 'এন্ট্রি', due: 'বাকি', document: 'নথি', documents: 'নথি', latest: 'সর্বশেষ' };
const UR = new RegExp('\\b(' + Object.keys(UN).join('|') + ')\\b', 'g'), bnum = s => s.replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
function applyLang(root) {
  if (lang !== 'bn' || !root) return; const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), L = []; let n; while (n = w.nextNode()) L.push(n);
  L.forEach(n => { const v = n.nodeValue, t = v.trim(); if (!t) return; n.nodeValue = bnum(BN[t] !== undefined ? v.replace(t, BN[t]) : v.replace(UR, m => UN[m])) });
  root.querySelectorAll('[placeholder]').forEach(e => { const p = e.getAttribute('placeholder'); if (BN[p]) e.setAttribute('placeholder', BN[p]) })
}
/* fuzzy search: tolerates spelling mistakes, shows closest first */
function lev(a, b) { const m = a.length, n = b.length; let p = [...Array(n + 1).keys()]; for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++)c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c } return p[n] }
function fz(text, q) {
  text = text.toLowerCase(); q = q.trim().toLowerCase(); if (!q) return 0; let tot = 0;
  for (const t of q.split(/\s+/)) {
    if (text.includes(t)) continue; const thr = t.length <= 3 ? 0 : t.length <= 6 ? 1 : 2; let best = 9;
    for (const w of text.split(/[^a-z0-9\u0980-\u09ff]+/)) { if (w) best = Math.min(best, lev(t, w), lev(t, w.slice(0, t.length)) + .5) }
    if (best > thr) return Infinity; tot += best
  } return tot
}
/* press-and-hold confirmation */
function holdConfirm(title, html, label, ok) {
  $('#hold').innerHTML = `<div class="ov" style="z-index:40"><div class="md" style="max-width:440px"><h2>${title}</h2>${html}<button class="hb" id="hb"><i></i><span>${label}</span></button><p class="st" style="text-align:center">Press and hold the button to confirm</p><button class="btn g" style="width:100%" data-act="hcancel">Cancel</button></div></div>`;
  const b = $('#hb'); let t = null; const go = () => { if (t) return; b.classList.add('go'); t = setTimeout(() => { ok(); $('#hold').innerHTML = '' }, 1200) }, stop = () => { b.classList.remove('go'); clearTimeout(t); t = null };
  b.onpointerdown = go; b.onpointerup = b.onpointerleave = b.onpointercancel = stop; b.oncontextmenu = e => e.preventDefault();
  b.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); go() } }; b.onkeyup = stop; b.onblur = stop; applyLang($('#hold')); b.focus()
}
const sumT = r => `<table>${r.map(x => `<tr><td>${x[0]}</td><td class="n"><b>${x[1]}</b></td></tr>`).join('')}</table>`;
async function commitSale(sale) {
  try {
    await api('/api/sales', {
      method: 'POST', body: JSON.stringify({
        items: sale.items.map(i => ({ product_id: i.pid, qty: i.qty, price: i.price, cost: i.cost })),
        discount: sale.disc, paid: sale.paid, payment_method: sale.pay,
        customer: sale.cust ? { name: sale.cust.n, phone: sale.cust.p, address: sale.cust.a } : null,
        agent_id: sale.agentId || null, agent_name: sale.agent || null, request_no: sale.reqNo || null
      })
    });
    await refreshState();
    const saved = [...S.sales].sort((a, b) => b.ts - a.ts)[0] || sale;
    showInv(saved);
    downloadInv(saved);
    resultToast('Sale completed', true);
  } catch (e) { resultToast(e.message, false) }
}
/* connection between the field app and the main app */
function pubCat() { if (FIELD || !S) return; const c = { ts: Date.now(), items: live().map(p => ({ id: p.id, name: p.name, bn: p.bn || '', unit: p.unit, price: p.sell, stock: stock(p.id) })) }; lsSet('sl-catalog', c); if (DB) DB.doc('catalog/current').set(c).catch(() => { }) }
const bus = {
  send(o) { const l = lsGet('sl-orders', []); l.push(o); lsSet('sl-orders', l); if (DB) DB.doc('orders/' + o.id).set(o).catch(() => { }) },
  status(o) { const l = lsGet('sl-orders', []), i = l.findIndex(x => x.id === o.id); if (i >= 0) l[i] = { ...l[i], status: o.status, saleNo: o.saleNo }; else l.push(o); lsSet('sl-orders', l); if (DB) DB.doc('orders/' + o.id).set(JSON.parse(JSON.stringify(o))).catch(() => { }) }
};
function onOrders(list) {
  if (FIELD) { FIELD_ORDERS = list; renderField(); return }
  let n = 0; list.forEach(o => { if (!S.orders.some(x => x.id === o.id)) { S.orders.push(o); n++ } }); if (n) { save(); if (tab === 'req') render(); else { $('#nav').innerHTML && render() } if (!LOCKED) toast(n + ' new sell request' + (n > 1 ? 's' : '')) }
}
function reqLines(o) { return o.items.map(i => { const p = prod(i.pid), price = i.price; return { pid: i.pid, name: i.name, unit: i.unit, qty: i.qty, price, cost: p ? p.cost : 0, line: Math.round(i.qty * price), ok: !!p && !p.gone && stock(i.pid) >= i.qty } }) }
function viewReq() {
  const matching = [...S.orders].filter(o => !reqDate || ymd(o.ts) === reqDate).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.ts - a.ts);
  const list = reqDate ? matching : matching.slice(0, 30), link = location.href.split('#')[0] + '#field';
  return `<h1>Sell requests</h1><p class="sub">Orders sent by your field team. Confirm one to create the sale and its invoice. If the retailer accepts fewer items, record the returned quantity from the invoice.</p>
  <div class="card"><h2>Field app link</h2><input readonly value="${esc(link)}" onfocus="this.select()"><p class="st">Share this link with your order takers. They need access to this page. Stock and prices update here automatically.</p></div>
  <div class="rt"><label for="request-date">Requests date</label><input id="request-date" type="date" value="${reqDate}">${reqDate ? '<button class="btn g" data-act="request-date-clear">Show all dates</button>' : ''}<span class="st">${reqDate ? list.length + ' matching request(s)' : matching.length > 30 ? 'Showing latest 30 of ' + matching.length + ' requests' : ''}</span></div>
  ${list.length ? list.map(o => {
    const L = reqLines(o), subtotal = L.reduce((a, l) => a + l.line, 0), discount = Math.min(o.disc || 0, subtotal), tot = subtotal - discount; return `<div class="card wrap"><div class="rt" style="margin-bottom:8px"><b>${o.no}</b><span class="tag ${o.status === 'pending' ? 'wr' : o.status === 'confirmed' ? 'ok' : 'bd'}">${{ pending: 'Pending', confirmed: 'Confirmed', rejected: 'Rejected' }[o.status]}</span><span class="st">${new Date(o.ts).toLocaleString()}${o.agentId || o.agent ? ' · ' + esc((o.agentId || '') + (o.agent ? ' ' + o.agent : '')) : ''}</span></div>
  <p><b>${esc(o.cust.n)}</b> · ${esc(o.cust.p)}${o.cust.a ? ' · ' + esc(o.cust.a) : ''}</p>
  <table><tr><th>Item</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th><th>Stock</th></tr>${L.map(l => `<tr><td>${esc(l.name)}</td><td class="n">${l.qty} ${l.unit}</td><td class="n">${TK(l.price)}</td><td class="n">${TK(l.line)}</td><td>${l.ok ? '<span class="tag ok">Available</span>' : '<span class="tag bd">Short</span>'}</td></tr>`).join('')}</table>
  <div class="st n">Subtotal ${TK(subtotal)} · Discount −${TK(discount)}</div><div class="tot" style="font-size:20px"><span>Total</span><span>${TK(tot)}</span></div>${o.status === 'pending' ? `<button class="btn" data-act="reqok" data-id="${o.id}">Confirm sale</button> <button class="btn g" data-act="reqno" data-id="${o.id}">Reject</button>` : (o.saleNo ? `<span class="st">${o.saleNo}</span>` : '')}</div>`
  }).join('') : '<div class="card"><p class="st">No requests yet.</p></div>'}`
}
function viewFieldManagers() {
  const rows = fieldManagers.map(manager => `<tr><td>${esc(manager.manager_id)}</td><td>${esc(manager.name || '')}</td><td><span class="tag ${manager.active ? 'ok' : 'bd'}">${manager.active ? 'Active' : 'Inactive'}</span></td><td class="n">${manager.order_count}</td><td class="n">${manager.pending_count}</td><td>${manager.last_order ? new Date(manager.last_order).toLocaleString() : '—'}</td><td><button class="btn g" data-act="field-history" data-id="${manager.id}">History</button> <button class="btn g" data-act="field-manager-toggle" data-id="${manager.id}" data-active="${!manager.active}">${manager.active ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('');
  const selected = fieldManagers.find(manager => manager.id === managerHistoryFor);
  const history = managerHistory === null ? '<p class="st">Loading order history…</p>' : managerHistory.length ? `<table><tr><th>Date</th><th>Request</th><th>Retailer</th><th>Items</th><th class="n">Total</th><th>Status</th></tr>${managerHistory.map(order => `<tr><td>${new Date(order.ts).toLocaleString()}</td><td>${esc(order.no)}</td><td>${esc(order.cust.n)} · ${esc(order.cust.p)}</td><td>${esc(order.items.map(item => `${item.qty} ${item.unit} ${item.name}`).join(', '))}</td><td class="n">${TK(order.total)}</td><td><span class="tag ${order.status === 'pending' ? 'wr' : order.status === 'confirmed' ? 'ok' : 'bd'}">${{ pending: 'Pending', confirmed: 'Confirmed', rejected: 'Rejected' }[order.status]}</span>${order.saleNo ? `<div class="st">${esc(order.saleNo)}</div>` : ''}</td></tr>`).join('')}</table>` : '<p class="st">No order history for this manager yet.</p>';
  return `<h1>Field Managers</h1><p class="sub">Create manager sign-ins and review their request history and account status.</p>
  <div class="card"><h2>Add a field manager</h2><div class="f"><div><label for="fmid">Manager ID</label><input id="fmid" maxlength="40" autocomplete="off"></div><div><label for="fmname">Name</label><input id="fmname" maxlength="100" autocomplete="name"></div><div><label for="fmpw">Password (8–128 characters)</label><input id="fmpw" type="password" minlength="8" maxlength="128" autocomplete="new-password"></div><button class="btn" data-act="field-manager-add">Add manager</button></div><p class="st" id="fm-error">${esc(managerError)}</p></div>
  <div class="card wrap"><h2>Manager accounts</h2>${managerLoading ? '<p class="st">Loading field managers…</p>' : fieldManagers.length ? `<table><tr><th>ID</th><th>Name</th><th>Status</th><th class="n">Requests</th><th class="n">Pending</th><th>Last request</th><th></th></tr>${rows}</table>` : '<p class="st">No field managers have been added.</p>'}</div>
  ${selected ? `<div class="card wrap"><div class="rt"><h2 style="margin:0">${esc(selected.name || selected.manager_id)} · Order history</h2><button class="btn g" data-act="field-history-close">Close</button></div>${history}</div>` : ''}`;
}
async function loadFieldManagers() {
  managerLoading = true;
  managerError = '';
  render();
  try {
    fieldManagers = await api('/api/field-managers');
  } catch (error) {
    managerError = error.message;
  } finally {
    managerLoading = false;
    if (tab === 'fm') render();
  }
}
/* field (order taker) app: open this page with #field */
let fcart = [], fc = { n: '', p: '', a: '' }, CAT = null, FIELD_USER = null, FIELD_ORDERS = [];
function renderFieldLogin(error = '') {
  $('#nav').innerHTML = '';
  $('#app').innerHTML = `<div class="card" style="width:100%;max-width:400px;margin:40px auto"><h1 style="font-size:22px">Field Manager Sign In</h1><p class="sub">Sign in with the ID and password provided by the admin.</p><label for="fli">Manager ID</label><input id="fli" autocomplete="username"><label for="flp" style="margin-top:10px">Password</label><input id="flp" type="password" autocomplete="current-password"><p class="st neg" id="fl-error" style="min-height:22px">${esc(error)}</p><button class="btn" style="width:100%" data-act="field-login">Sign in</button></div>`;
  applyLang($('#app'));
  setTimeout(() => { const input = $('#fli'); if (input) input.focus() }, 0);
}
async function openFieldApp(user) {
  FIELD_USER = user;
  const catalog = await api('/api/catalog');
  S = catalog;
  CAT = { ts: Date.now(), items: S.products.map(p => ({ ...p, price: p.sell, stock: stock(p.id), name: p.name, bn: p.bn || '' })) };
  FIELD_ORDERS = await api('/api/field/orders');
  renderField();
}
async function doFieldLogin() {
  const username = $('#fli').value.trim().toUpperCase(), password = $('#flp').value;
  try {
    const user = await api('/api/field/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    await openFieldApp(user);
  } catch (e) {
    FIELD_USER = null;
    renderFieldLogin(e.message);
  }
}
function renderField() {
  if (!FIELD_USER) return renderFieldLogin();
  const items = CAT ? CAT.items : [], subtotal = fcart.reduce((a, c) => a + Math.round(c.qty * c.price), 0), discount = Math.min(fieldDiscount, subtotal), tot = subtotal - discount, fn = p => lang === 'bn' && p.bn ? p.bn : p.name, my = FIELD_ORDERS;
  $('#app').innerHTML = `<div class="rt" style="justify-content:space-between"><div><h1>Order request</h1><p class="sub">Signed in as ${esc(FIELD_USER.display_name || FIELD_USER.order_taker_id)} (${esc(FIELD_USER.order_taker_id)})</p></div><button class="btn g" data-act="field-logout">Sign out</button></div><p class="sub">Choose items for the retailer and send the request to the dealership.</p>` + (!CAT ? `<div class="card"><p class="st">The stock list is not available yet. Refresh to try again.</p></div>` : `<div class="grid field-layout"><div class="card field-products"><h2>Add product</h2>${productPicker(items, fieldSearch, true, fn, fieldShowAll)}</div>
  <div class="card field-request"><h2>Retailer</h2><div class="f"><div><label>Shop / retailer name</label><input id="fn" value="${esc(fc.n)}"></div><div><label>Phone number</label><input id="fp" type="tel" inputmode="numeric" pattern="[0-9]{11}" minlength="11" maxlength="11" value="${esc(fc.p)}" placeholder="01XXXXXXXXX" title="Enter exactly 11 digits"></div><div style="grid-column:1/-1"><label>Address (optional)</label><input id="fa" value="${esc(fc.a)}"></div></div>
  <h2 style="margin:20px 0 10px">Request</h2>${fcart.length ? `<table>${fcart.map((c, i) => `<tr><td>${esc(c.name)}</td><td><input class="q" type="number" min="0" step="${step(c.unit)}" value="${c.qty}" data-fqty="${i}"></td><td class="n">${TK(Math.round(c.qty * c.price))}</td><td><button class="btn g" data-frm="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}</table>` : '<p class="st">Add products to start the request.</p>'}<div class="rt" style="justify-content:space-between;margin:10px 0"><span>Subtotal</span><span id="fsubtotal">${TK(subtotal)}</span></div><div class="f"><div><label for="fdisc">Discount (৳)</label><input id="fdisc" type="number" min="0" step="0.01" value="${(fieldDiscount / 100).toFixed(2)}"></div></div><div class="rt" style="justify-content:space-between;margin:10px 0"><span>Discount</span><span id="fdiscount-value">${TK(discount)}</span></div><div class="tot"><span>Total</span><span id="ftotal">${TK(tot)}</span></div><button class="btn" style="width:100%" data-act="fsend" ${fcart.length ? '' : 'disabled'}>Send request</button></div></div>`) +
    `<div class="card wrap"><div class="rt"><h2 style="margin:0">My order history</h2><button class="btn g" data-act="field-history-refresh">Refresh history</button></div>${my.length ? `<table><tr><th>Request</th><th>Date</th><th>Retailer</th><th>Items</th><th class="n">Total</th><th>Status</th></tr>${my.map(o => `<tr><td>${esc(o.no)}</td><td>${new Date(o.ts).toLocaleString()}</td><td>${esc(o.cust.n)}</td><td>${esc(o.items.map(item => `${item.qty} ${item.unit} ${item.name}`).join(', '))}</td><td class="n">${TK(o.total ?? o.items.reduce((a, i) => a + Math.round(i.qty * i.price), 0) - (o.disc || 0))}</td><td><span class="tag ${o.status === 'pending' ? 'wr' : o.status === 'confirmed' ? 'ok' : 'bd'}">${{ pending: 'Pending', confirmed: 'Confirmed', rejected: 'Rejected' }[o.status]}</span>${o.saleNo ? `<div class="st">${esc(o.saleNo)}</div>` : ''}</td></tr>`).join('')}</table>` : '<p class="st">No requests sent yet.</p>'}</div>`;
  applyLang($('#app'))
}

let LOCKED = !FIELD, idle, AUTH_USER = null;
const bump = () => { clearTimeout(idle); if (!FIELD && !LOCKED) idle = setTimeout(lockNow, 600000) };
const tt = (en, bn) => lang === 'bn' ? bn : en;
function showLock() {
  LOCKED = true; $('#modal').innerHTML = ''; $('#hold').innerHTML = ''; $('#app').innerHTML = '';
  $('#lock').innerHTML = `<div class="card" style="width:100%;max-width:380px;margin:0"><h1 style="font-size:22px">মেসার্স মায়া ট্রেডার্স</h1><p class="sub">Sign in</p><label>Username</label><input id="lu" autocomplete="username"><label style="margin-top:10px">Password</label><input id="pw1" type="password" autocomplete="current-password"><p class="st" id="pwe" style="color:var(--bd);min-height:22px;margin:8px 0"></p><button class="btn" style="width:100%" data-act="unlock">Sign in</button></div>`;
  applyLang($('#lock')); setTimeout(() => { const i = $('#lu'); if (i) i.focus() }, 50)
}
async function doUnlock() {
  const e = $('#pwe');
  try {
    AUTH_USER = await api('/api/login', { method: 'POST', body: JSON.stringify({ username: $('#lu').value.trim(), password: $('#pw1').value }) });
    await load(); LOCKED = false; $('#lock').innerHTML = ''; render(); bump();
  } catch (error) { if (e) e.textContent = error.message === 'Invalid username or password' ? tt('Invalid username or password', 'ভুল ব্যবহারকারীর নাম বা পাসওয়ার্ড') : error.message }
}
async function lockNow() { showLock(); AUTH_USER = null; try { await api('/api/logout', { method: 'POST' }) } catch (error) { toast(error.message) } }
function showChpw() { $('#modal').innerHTML = `<div class="ov"><div class="md" style="max-width:400px"><h2>Change password</h2><label>Current password</label><input id="cp0" type="password"><label style="margin-top:10px">New password</label><input id="cp1" type="password"><label style="margin-top:10px">Confirm password</label><input id="cp2" type="password"><p class="st" id="cpe" style="color:var(--bd);min-height:22px"></p><button class="btn" data-act="chpw2">Save</button> <button class="btn g" data-act="close">Cancel</button></div></div>`; applyLang($('#modal')) }
const BACKUP_ITERATIONS = 310000, BACKUP_AAD = 'shop-ledger-backup:1';
function toBase64(bytes) { let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000)binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary) }
function fromBase64(value) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)) }
async function backupKey(password, salt, usages) {
  if (!crypto.subtle) throw new Error('Encrypted backups require a secure browser connection');
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: BACKUP_ITERATIONS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, usages);
}
function showBackupOptions() {
  $('#modal').innerHTML = `<div class="ov"><div class="md" style="max-width:460px"><h2>Backup and restore</h2><p class="st">Backups contain all shop records and are encrypted with a password you choose. Keep the password safe; it cannot be recovered.</p><button class="btn" style="width:100%;margin:8px 0" data-act="backup-create">Backup to local storage</button><button class="btn g" style="width:100%" data-act="backup-pick">Restore from local file</button><input id="backup-file" type="file" accept=".json,application/json" style="display:none"><p class="st" style="margin:12px 0 0">Restoring replaces the current shop records. User accounts and passwords are not changed.</p><p style="margin-bottom:0"><button class="btn g" data-act="close">Close</button></p></div></div>`;
  applyLang($('#modal'));
}
function showBackupPassword() {
  const heading = desktopExitPending ? 'Back up before exit' : 'Create encrypted backup';
  const action = desktopExitPending ? 'Download backup & exit' : 'Create encrypted backup';
  const notice = desktopExitPending ? '<p class="st">The backup is encrypted with this password and cannot be restored without it. Keep the password safe.</p>' : '';
  $('#modal').innerHTML = `<div class="ov"><div class="md" style="max-width:440px"><h2>${heading}</h2>${notice}<label for="bpw">Backup password (at least 8 characters)</label><input id="bpw" type="password" autocomplete="new-password"><label for="bpw2" style="margin-top:10px">Confirm password</label><input id="bpw2" type="password" autocomplete="new-password"><p class="st" id="bke" style="color:var(--bd);min-height:22px"></p><button class="btn" data-act="backup-save">${action}</button> <button class="btn g" data-act="close">Cancel</button></div></div>`;
  applyLang($('#modal'));
}
function showRestorePassword() {
  $('#modal').innerHTML = `<div class="ov"><div class="md" style="max-width:440px"><h2>Restore from local file</h2><p class="st">Selected file: ${esc(backupFile.name)}. Restoring replaces all current shop records. This cannot be undone.</p><label for="brpw">Backup password</label><input id="brpw" type="password" autocomplete="current-password"><p class="st" id="bre" style="color:var(--bd);min-height:22px"></p><button class="btn" data-act="backup-restore">Restore data</button> <button class="btn g" data-act="close">Cancel</button></div></div>`;
  applyLang($('#modal'));
}
async function createBackup() {
  const error = $('#bke'), password = $('#bpw').value;
  if (password.length < 8) { error.textContent = 'Use at least 8 characters for the backup password'; return }
  if (password !== $('#bpw2').value) { error.textContent = 'Passwords do not match'; return }
  try {
    const data = await api('/api/backup');
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await backupKey(password, salt, ['encrypt']);
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(BACKUP_AAD) }, key, new TextEncoder().encode(JSON.stringify(data)));
    const file = { format: 'shop-ledger-encrypted-backup', version: 1, iterations: BACKUP_ITERATIONS, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
    const fileName = `shop-ledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (desktopExitPending) {
      const result = await window.shopLedgerDesktop.saveBackup(JSON.stringify(file), fileName);
      if (!result.saved) throw new Error(result.error || 'Backup was not saved');
      desktopExitPending = false;
      $('#modal').innerHTML = '';
      window.shopLedgerDesktop.backupComplete(true);
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' })), link = document.createElement('a');
    link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('#modal').innerHTML = ''; toast('Encrypted backup downloaded');
  } catch (error) { if ($('#bke')) $('#bke').textContent = error.message || 'Backup failed' }
}
async function restoreBackup() {
  const error = $('#bre'), password = $('#brpw').value;
  if (!password) { error.textContent = 'Enter the backup password'; return }
  try {
    const file = JSON.parse(await backupFile.text());
    if (file.format !== 'shop-ledger-encrypted-backup' || file.version !== 1 || file.iterations !== BACKUP_ITERATIONS || !file.salt || !file.iv || !file.ciphertext) throw new Error('This is not a supported encrypted backup');
    const key = await backupKey(password, fromBase64(file.salt), ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(file.iv), additionalData: new TextEncoder().encode(BACKUP_AAD) }, key, fromBase64(file.ciphertext));
    const backup = JSON.parse(new TextDecoder().decode(plaintext));
    if (backup.format !== 'shop-ledger-backup' || backup.version !== 1) throw new Error('The backup contents are not supported');
    await api('/api/backup/restore', { method: 'POST', body: JSON.stringify(backup) });
    backupFile = null; $('#modal').innerHTML = ''; await refreshState(); render(); toast('Shop data restored');
  } catch (error) {
    if ($('#bre')) $('#bre').textContent = error.name === 'OperationError' ? 'Incorrect password or damaged backup' : error.message || 'Restore failed';
  }
}
async function doChpw() {
  const e = $('#cpe'), n = $('#cp1').value;
  if (n.length < 4) return e.textContent = tt('Use at least 4 characters', 'কমপক্ষে ৪ অক্ষর দিন'); if (n !== $('#cp2').value) return e.textContent = tt('Passwords do not match', 'পাসওয়ার্ড মেলেনি');
  try { await api('/api/password', { method: 'POST', body: JSON.stringify({ current_password: $('#cp0').value, new_password: n }) }); $('#modal').innerHTML = ''; toast('Password changed') }
  catch (error) { if (e) e.textContent = error.message }
}
['click', 'keydown', 'pointerdown'].forEach(v => document.addEventListener(v, bump));
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'lu' || e.target.id === 'pw1') doUnlock();
  if (e.target.id === 'fli' || e.target.id === 'flp') doFieldLogin();
});
function render() {
  if (FIELD) return renderField(); if (LOCKED) return;
  if (tab === 'fm' && AUTH_USER.role !== 'admin') tab = 'sell';
  $('#nav').innerHTML = Object.entries(TABS).filter(([k]) => k !== 'fm' || AUTH_USER.role === 'admin').map(([k, v]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${v}${k === 'req' && pendN() ? `<b class="bdg">${pendN()}</b>` : ''}</button>`).join('');
  $('#app').innerHTML = { sell: viewSell, req: viewReq, inv: viewInv, acct: viewAcct, stock: viewStock, exp: viewExp, rep: viewRep, fm: viewFieldManagers }[tab]();
  const fq = tab === 'inv' ? ['#qi', qi] : tab === 'acct' ? ['#qa', qa] : null; if (fq && fq[1]) { const i = $(fq[0]); i.focus(); i.setSelectionRange(fq[1].length, fq[1].length) } applyLang($('#app')); applyLang($('#nav'))
}

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tab) { tab = b.dataset.tab; render(); if (tab === 'fm') loadFieldManagers(); return }
  if (b.dataset.mode) { mode = b.dataset.mode; return render() }
  if (b.dataset.rm) { cart.splice(+b.dataset.rm, 1); return render() }
  if (b.dataset.acct) { acct = b.dataset.acct; return render() }
  if (b.dataset.party) return showParty(b.dataset.pk, b.dataset.party);
  if (b.dataset.view) return showInv(S.sales.find(x => x.id === b.dataset.view));
  if (b.dataset.dl) return downloadInv(S.sales.find(x => x.id === b.dataset.dl));
  if (b.dataset.dd) { const [k, id] = b.dataset.dd.split(':'); return downloadDoc(k, findDoc(k, id)) }
  if (b.dataset.doc) { const [k, id] = b.dataset.doc.split(':'); return showDocX(k, findDoc(k, id)) }
  if (b.dataset.dk) { dk = b.dataset.dk; return render() }
  if (b.dataset.ah) { ah = b.dataset.ah; return render() }
  if (b.dataset.otm) { otm = b.dataset.otm; return render() }
  if (b.dataset.xmode) { xmode = b.dataset.xmode; return render() }
  if (b.dataset.frm) { fcart.splice(+b.dataset.frm, 1); return renderField() }
  const a = b.dataset.act; if (!a) return;
  if (a === 'toggle-products') {
    if (b.dataset.productList === 'field') {
      fieldShowAll = !fieldShowAll;
      fieldSearch = '';
      $('#field-product-search').value = '';
      b.textContent = tt(fieldShowAll ? 'Hide products' : 'Show all products', fieldShowAll ? 'পণ্য লুকান' : 'সব পণ্য দেখুন');
      const name = p => lang === 'bn' && p.bn ? p.bn : p.name;
      $('#field-product-results').innerHTML = productResults(CAT ? CAT.items : [], fieldSearch, true, name, fieldShowAll);
      applyLang($('#field-product-results'));
    } else {
      sellShowAll = !sellShowAll;
      sellSearch = '';
      $('#sell-product-search').value = '';
      b.textContent = tt(sellShowAll ? 'Hide products' : 'Show all products', sellShowAll ? 'পণ্য লুকান' : 'সব পণ্য দেখুন');
      $('#sell-product-results').innerHTML = productResults(live(), sellSearch, false, pn, sellShowAll);
      applyLang($('#sell-product-results'));
    }
    return;
  }
  if (a === 'add-product') {
    if (FIELD) {
      const p = CAT && CAT.items.find(x => x.id === b.dataset.productId);
      if (!p) return resultToast('Product is no longer available', false);
      const c = fcart.find(x => x.pid === p.id);
      if (p.stock < (c ? c.qty : 0) + 1) return toast('Not enough stock');
      c ? c.qty = r3(c.qty + 1) : fcart.push({ pid: p.id, name: p.name, unit: p.unit, qty: 1, price: p.price });
      return renderField();
    }
    const p = prod(b.dataset.productId);
    if (!p) return resultToast('Product is no longer available', false);
    const c = cart.find(x => x.pid === p.id);
    if ((c ? c.qty : 0) + 1 > stock(p.id)) return toast('Only ' + stock(p.id) + ' ' + p.unit + ' of ' + p.name + ' in stock');
    c ? c.qty = r3(c.qty + 1) : cart.push({ pid: p.id, name: p.name, unit: p.unit, qty: 1, price: p.sell });
    return render();
  }
  if (a === 'editprod') {
    const p = prod(b.dataset.id);
    if (p) showProductEdit(p);
    return;
  }
  if (a === 'use-product-name') {
    $('#pn').value = b.dataset.name;
    $('#product-name-suggestions').innerHTML = '';
    $('#pn').focus();
    return;
  }
  if (a === 'search-stock') {
    stockQuery = $('#stock-search').value.trim();
    return render();
  }
  if (a === 'clear-stock-search') {
    stockQuery = '';
    return render();
  }
  if (a === 'saveprod') {
    const p = prod(b.dataset.id), name = $('#edit-prod-name').value.trim(), sellInput = $('#edit-prod-sell').value, sell = P(sellInput), costInput = $('#edit-prod-cost').value, cost = P(costInput);
    if (!name) return resultToast('Enter a product name', false);
    if (!sellInput.trim() || !Number.isFinite(sell) || sell < 0) return resultToast('Enter a valid selling price', false);
    if (!costInput.trim() || !Number.isFinite(cost) || cost < 0) return resultToast('Enter a valid product cost', false);
    api('/api/products', { method: 'POST', body: JSON.stringify({ id: p.id, name, bangla_name: p.bn || '', unit: p.unit, sell_price: sell, cost_price: cost, reorder_level: p.reorder || 0 }) })
      .then(async () => { $('#modal').innerHTML = ''; await refreshState(); render(); resultToast('Product updated', true) })
      .catch(error => resultToast(error.message, false));
    return;
  }
  if (a === 'refresh') return window.shopLedgerDesktop.refresh();
  if (a === 'return-sale') {
    const sale = S.sales.find(x => x.id === b.dataset.id);
    if (sale) showReturnForm(sale);
    return;
  }
  if (a === 'submit-return') {
    const items = [...$('#modal').querySelectorAll('[data-return-item]')]
      .map(input => ({ sale_item_id: input.dataset.returnItem, qty: parseFloat(input.value) || 0 }))
      .filter(item => item.qty > 0);
    if (!items.length) return resultToast('Enter at least one quantity to return', false);
    if (returnSubmitting) return;
    const sale = S.sales.find(item => item.id === b.dataset.id);
    const refundAmount = P($('#return-refund').value), note = $('#return-note').value.trim();
    const itemText = items.map(item => {
      const line = sale.items.find(x => x.id === item.sale_item_id);
      return `${item.qty} ${line.unit} ${line.name}`;
    }).join(', ');
    holdConfirm('Confirm sales return', sumT([
      ['Invoice', esc(sale.no)], ['Items going back to stock', esc(itemText)], ['Cash refunded now', TK(refundAmount)]
    ]) + '<p class="st">The invoice credit and customer balance will be recalculated from the original invoice.</p>', 'Hold to save return', async () => {
      if (returnSubmitting) return;
      returnSubmitting = true;
      try {
        const result = await api('/api/sales/' + encodeURIComponent(sale.id) + '/returns', {
          method: 'POST', body: JSON.stringify({ items, refund_amount: refundAmount, note })
        });
        await refreshState();
        const creditNote = S.returns.find(item => item.id === result.id);
        if (!creditNote) throw new Error('Return was saved, but the credit note could not be loaded');
        showDocX('return', creditNote);
        resultToast('Return saved; stock and customer balance updated', true);
      } catch (error) {
        resultToast(error.message, false);
      } finally {
        returnSubmitting = false;
      }
    });
    return;
  }
  if (a === 'field-login') return doFieldLogin();
  if (a === 'field-logout') {
    (async () => {
      try { await api('/api/field/logout', { method: 'POST' }); FIELD_USER = null; CAT = null; FIELD_ORDERS = []; fcart = []; fieldDiscount = 0; renderFieldLogin() }
      catch (error) { toast(error.message) }
    })();
    return;
  }
  if (a === 'field-manager-add') {
    const body = { id: $('#fmid').value.trim(), name: $('#fmname').value.trim(), password: $('#fmpw').value };
    if (!body.id || !body.name || !body.password) { managerError = 'Enter a manager ID, name, and password'; return render() }
    api('/api/field-managers', { method: 'POST', body: JSON.stringify(body) }).then(async () => {
      managerError = '';
      await loadFieldManagers();
      resultToast('Field manager added', true);
    }).catch(error => { managerError = error.message; render(); resultToast(error.message, false) });
    return;
  }
  if (a === 'field-manager-toggle') {
    api('/api/field-managers/' + encodeURIComponent(b.dataset.id) + '/status', {
      method: 'POST', body: JSON.stringify({ active: b.dataset.active === 'true' })
    }).then(async () => {
      await loadFieldManagers();
      resultToast('Field manager status updated', true);
    }).catch(error => resultToast(error.message, false));
    return;
  }
  if (a === 'field-history') {
    managerHistoryFor = b.dataset.id;
    managerHistory = null;
    render();
    api('/api/field-managers/' + encodeURIComponent(managerHistoryFor) + '/orders')
      .then(orders => { managerHistory = orders; if (tab === 'fm') render() })
      .catch(error => { managerHistory = []; resultToast(error.message, false); if (tab === 'fm') render() });
    return;
  }
  if (a === 'field-history-close') { managerHistoryFor = ''; managerHistory = null; return render() }
  if (a === 'field-history-refresh') {
    api('/api/field/orders').then(orders => { FIELD_ORDERS = orders; renderField(); toast('Order history refreshed') })
      .catch(error => resultToast(error.message, false));
    return;
  }
  if (a === 'checkout') {
    const sub = cart.reduce((x, c) => x + Math.round(c.qty * c.price), 0), d = Math.min(P($('#disc').value), sub), pay = $('#pay').value;
    const customer = { n: $('#cn').value.trim(), p: $('#cp').value.trim(), a: $('#ca').value.trim() };
    if (customer.p && !validPhone(customer.p)) return resultToast('Phone number must be exactly 11 digits', false);
    cu = { n: customer.n, p: customer.p, a: customer.a };
    const tot = sub - d, rv = $('#rcv').value, creditUsed = Math.min(customerCredit(customer.n, customer.p), tot), paid = Math.min(P(rv), tot - creditUsed); if (paid + creditUsed < tot && (!customer.p || !customer.n)) return resultToast('Enter the customer name and phone for a sale with a balance due', false);
    const sale = { id: uid(), no: '', ts: Date.now(), disc: d, total: tot, paid, creditUsed, pay, cloud: false, cust: (customer.n || customer.p) ? customer : null, items: cart.filter(c => c.qty > 0).map(c => ({ pid: c.pid, name: c.name, unit: c.unit, qty: c.qty, price: c.price, cost: prod(c.pid).cost })) };
    if (!sale.items.length) return resultToast('Add at least one item', false);
    holdConfirm('Confirm sale', sumT([['Customer', esc(customer.n || 'Walk-in customer')], ['Items', sale.items.length], ['Total', TK(tot)], ['Customer credit applied', TK(creditUsed)], ['Received now', TK(paid)], ['Balance due', TK(tot - creditUsed - paid)]]), 'Hold to sell', () => { sale.no = nextNo('INV', 'seq'); cart = []; cu = { p: '', n: '', a: '' }; commitSale(sale); render() })
  }
  if (a === 'lang') { lang = lang === 'en' ? 'bn' : 'en'; lsSet('sl-lang', lang); $('#modal').innerHTML = ''; render() }
  if (a === 'fullrcv') { const sub = cart.reduce((x, c) => x + Math.round(c.qty * c.price), 0), total = sub - Math.min(P($('#disc').value), sub); $('#rcv').value = Math.max(0, total - Math.min(customerCredit(cu.n, cu.p), total)) / 100; sumUp() }
  if (a === 'fullbd') { $('#bd').value = Math.round((parseFloat($('#bq').value) || 0) * P($('#bc').value)) / 100 || ''; $('#bd').dispatchEvent(new Event('input', { bubbles: true })) }
  if (a === 'hcancel') $('#hold').innerHTML = '';
  if (a === 'unlock') doUnlock(); if (a === 'lock') lockNow(); if (a === 'chpw') showChpw(); if (a === 'chpw2') doChpw();
  if (a === 'backup-options') showBackupOptions();
  if (a === 'backup-create') showBackupPassword();
  if (a === 'backup-pick') $('#backup-file').click();
  if (a === 'backup-save') createBackup();
  if (a === 'backup-restore') restoreBackup();
  if (a === 'request-date-clear') { reqDate = ''; return render() }
  if (a === 'sales-date-clear') { salesDate = ''; return render() }
  if (a === 'rmprod') { const p = prod(b.dataset.id); holdConfirm('Remove product', `<p><b>${esc(p.name)}</b></p><p class="st">It will be hidden from selling and stock. Its history is kept and you can restore it later.</p>`, 'Hold to remove', async () => { try { await api('/api/products/' + encodeURIComponent(b.dataset.id) + '/remove', { method: 'POST' }); await refreshState(); resultToast('Product removed', true); render() } catch (e) { resultToast(e.message, false) } }) }
  if (a === 'restore') { prod(b.dataset.id).gone = false; save(); resultToast('Product restored', true); render() }
  if (a === 'reqno') { const o = S.orders.find(x => x.id === b.dataset.id); if (o) api('/api/orders/' + encodeURIComponent(o.id) + '/reject', { method: 'POST' }).then(async () => { await refreshState(); render(); resultToast('Sell request rejected', true) }).catch(e => resultToast(e.message, false)) }
  if (a === 'reqok') {
    const o = S.orders.find(x => x.id === b.dataset.id), L = reqLines(o);
    if (L.some(l => !l.ok)) return resultToast('Some items are short in stock. Receive stock first.', false);
    const subtotal = L.reduce((x, l) => x + l.line, 0), discount = Math.min(o.disc || 0, subtotal), tot = subtotal - discount;
    const creditUsed = Math.min(customerCredit(o.cust.n, o.cust.p), tot);
    holdConfirm('Confirm sell request', sumT([['Retailer', esc(o.cust.n)], ['Items', L.length], ['Subtotal', TK(subtotal)], ['Discount', TK(discount)], ['Total', TK(tot)], ['Customer credit applied', TK(creditUsed)], ['Balance after credit', TK(tot-creditUsed)]]) + '<label>Received now (৳)</label><input id="orcv" type="number" min="0" max="' + ((tot-creditUsed)/100) + '" placeholder="Blank = 0">', 'Hold to confirm', async () => {
      try {
        await api('/api/orders/' + encodeURIComponent(o.id) + '/confirm', { method: 'POST', body: JSON.stringify({ paid: Math.min(P($('#orcv').value), tot-creditUsed), payment_method: 'Cash' }) });
        await refreshState(); render(); resultToast('Sell request confirmed', true);
      } catch (e) { resultToast(e.message, false) }
    })
  }
  if (a === 'fsend') {
    if (!fc.n.trim() || !fc.p.trim()) return resultToast('Enter the retailer name and phone', false);
    if (!validPhone(fc.p.trim())) return resultToast('Phone number must be exactly 11 digits', false);
    const subtotal = fcart.reduce((x, c) => x + Math.round(c.qty * c.price), 0), discount = Math.min(fieldDiscount, subtotal), total = subtotal - discount;
    holdConfirm('Confirm sending request', sumT([['Retailer', esc(fc.n)], ['Items', fcart.length], ['Subtotal', TK(subtotal)], ['Discount', TK(discount)], ['Total', TK(total)]]), 'Hold to send', async () => {
      try {
        await api('/api/field/orders', { method: 'POST', body: JSON.stringify({ customer_name: fc.n.trim(), customer_phone: fc.p.trim(), customer_address: fc.a.trim(), discount, items: fcart.map(c => ({ product_id: c.pid, qty: c.qty, price: c.price })) }) });
        fcart = []; fieldDiscount = 0; fc.n = fc.p = fc.a = ''; resultToast('Request sent', true);
        try { FIELD_ORDERS = await api('/api/field/orders'); renderField() }
        catch (error) { resultToast('Request sent, but history could not be refreshed: ' + error.message, false) }
      } catch (e) { resultToast(e.message, false) }
    })
  }
  if (a === 'settle') {
    const kind = b.dataset.kind, key = b.dataset.key, amt = P($('#pa').value), r = parties(kind).find(x => x.k === key);
    if (!amt || amt <= 0) return resultToast('Enter an amount', false); if (amt > r.due) return resultToast('More than the balance due (' + TK(r.due) + ')', false);
    api('/api/payments', { method: 'POST', body: JSON.stringify({ kind: kind === 'rec' ? 'receivable' : 'payable', party_name: r.n, party_phone: r.p || null, amount: amt, method: $('#pm').value, note: $('#pn2').value.trim() }) }).then(async y => { await refreshState(); if (tab === 'acct') render(); showDocX('pay', { ...y, kind, party: key, amt, name: y.party_name, phone: y.party_phone, ts: y.created_at, method: y.method, note: y.note }); resultToast('Recorded ' + TK(amt), true) }).catch(e => resultToast(e.message, false))
  }
  if (a === 'close') {
    $('#modal').innerHTML = '';
    if (desktopExitPending) {
      desktopExitPending = false;
      window.shopLedgerDesktop.backupComplete(false);
    }
  }
  if (a === 'print') { try { window.print() } catch (e) { toast('Printing is not available here. Use Download.') } }
  if (a === 'sync') { (async () => { let n = 0; for (const x of S.sales.filter(y => !y.cloud)) if (await push(x)) n++; toast(DB ? n + ' invoice(s) saved to cloud' : 'Cloud is not connected'); render() })() }
  if (a === 'addprod') {
    const n = $('#pn').value.trim(); if (!n) return resultToast('Enter a product name', false);
    const id = uid(), o = parseFloat($('#po').value) || 0;
    api('/api/products', { method: 'POST', body: JSON.stringify({ name: n, bangla_name: $('#pb').value.trim(), unit: $('#pu').value, sell_price: P($('#ps').value), cost_price: P($('#pc').value), reorder_level: +$('#pr').value || 0, opening_quantity: o }) }).then(async () => { await refreshState(); render(); resultToast('Product added', true) }).catch(e => resultToast(e.message, false))
  }
  if (a === 'buy') {
    const id = $('#bp').value, qy = parseFloat($('#bq').value), uc = P($('#bc').value);
    if (!qy || qy <= 0 || !uc) return resultToast('Enter quantity and cost per unit', false);
    const tot = Math.round(qy * uc), bd = $('#bd').value.trim(), paid = Math.min(P(bd), tot), sup = $('#bs').value.trim();
    if (paid < tot && !sup) return resultToast('Enter the supplier name when part of the bill is unpaid', false);
    api('/api/purchases', { method: 'POST', body: JSON.stringify({ product_id: id, qty: qy, unit_cost: uc, paid, supplier: sup || 'Cash purchase' }) }).then(async bu => { await refreshState(); render(); showDocX('buy', { ...bu, name: bu.supplier_name, unit: bu.unit, qty: bu.qty / (['kg', 'litre'].includes(bu.unit) ? 1000 : 1), unitCost: bu.unit_cost, total: bu.total, paid: bu.paid, supplier: bu.supplier_name, ts: bu.created_at }); resultToast('Stock purchase saved', true) }).catch(e => resultToast(e.message, false))
  }
  if (a === 'exp') {
    const am = P($('#ea').value); if (!am) return resultToast('Enter an amount', false);
    api('/api/expenses', { method: 'POST', body: JSON.stringify({ category: $('#ec').value, amount: am, note: $('#en').value }) }).then(async () => { await refreshState(); render(); resultToast('Expense saved', true) }).catch(e => resultToast(e.message, false))
  }
  if (a === 'csv') {
    const pre = rp[mode], ss = S.sales.filter(s => ymd(s.ts).startsWith(pre)), rr = S.returns.filter(x => ymd(x.ts).startsWith(pre));
    const r = ['date,type,document,payment,items,discount,total']
      .concat(ss.map(s => [new Date(s.ts).toISOString(), 'Invoice', s.no, s.pay, '"' + s.items.map(i => i.qty + ' ' + i.unit + ' ' + i.name).join('; ') + '"', s.disc / 100, s.total / 100].join(',')))
      .concat(rr.map(x => [new Date(x.ts).toISOString(), 'Return', x.no, 'Credit note', '"' + x.items.map(i => i.qty + ' ' + i.unit + ' ' + i.name).join('; ') + '"', 0, -x.total / 100].join(',')));
    saveFile('sales-' + pre + '.csv', r.join('\n'))
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'pn') { $('#product-name-suggestions').innerHTML = productNameSuggestions(e.target.value); applyLang($('#product-name-suggestions')) }
  if (e.target.id === 'sell-product-search') {
    sellSearch = e.target.value;
    $('#sell-product-results').innerHTML = productResults(live(), sellSearch, false, pn, sellShowAll);
    applyLang($('#sell-product-results'));
  }
  if (e.target.id === 'field-product-search') {
    fieldSearch = e.target.value;
    const name = p => lang === 'bn' && p.bn ? p.bn : p.name;
    $('#field-product-results').innerHTML = productResults(CAT ? CAT.items : [], fieldSearch, true, name, fieldShowAll);
    applyLang($('#field-product-results'));
  }
  if (e.target.id === 'qa') { qa = e.target.value; render() }
  if (e.target.id === 'fdisc') { fieldDiscount = Math.max(0, P(e.target.value) || 0); sumFieldUp() }
  if (e.target.id === 'fn') fc.n = e.target.value; if (e.target.id === 'fp') fc.p = e.target.value; if (e.target.id === 'fa') fc.a = e.target.value;
  if (e.target.id === 'qi') { qi = e.target.value; render() }
  if (e.target.id === 'cp') cu.p = e.target.value; if (e.target.id === 'cn') cu.n = e.target.value; if (e.target.id === 'ca') cu.a = e.target.value;
  if (e.target.id === 'disc' || e.target.id === 'rcv' || e.target.id === 'cp' || e.target.id === 'cn') sumUp(); if (false) { const sub = cart.reduce((x, c) => x + Math.round(c.qty * c.price), 0); $('#total').textContent = TK(sub - Math.min(P(e.target.value), sub)) }
  if (['bq', 'bc', 'bd'].includes(e.target.id)) { const h = $('#bh'), t = Math.round((parseFloat($('#bq').value) || 0) * P($('#bc').value)), bd = $('#bd').value, p = Math.min(P(bd), t); if (h) h.textContent = 'Total ' + TK(t) + ' · Paid ' + TK(p) + ' · Due to supplier ' + TK(t - p) }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'cp') cu.p = t.value;
  if (t.id === 'cn') cu.n = t.value;
  if (t.id === 'ca') cu.a = t.value;
  if (t.id === 'backup-file') {
    const file = t.files && t.files[0]; if (!file) return;
    if (file.size > 50 * 1024 * 1024) { backupFile = null; toast('Backup file is too large'); return }
    backupFile = file; showRestorePassword(); return;
  }
  if (t.id === 'cp') { const m = [...S.sales].reverse().find(x => x.cust && x.cust.p === t.value.trim()); if (m && !cu.n) { cu.n = m.cust.n; cu.a = m.cust.a || ''; render(); sumUp() } }
  if (t.dataset.qty !== undefined) { const c = cart[+t.dataset.qty], v = Math.max(0, parseFloat(t.value) || 0), s = stock(c.pid); if (v > s) toast('Only ' + s + ' ' + c.unit + ' in stock'); c.qty = Math.min(v, s) || 1; render() }
  if (t.dataset.fqty !== undefined) { const c = fcart[+t.dataset.fqty], p = CAT.items.find(x => x.id === c.pid), v = Math.max(0, parseFloat(t.value) || 0); if (v > p.stock) toast('Only ' + p.stock + ' ' + c.unit + ' available'); c.qty = Math.min(v, p.stock) || 1; renderField() }
  if (t.id === 'request-date') { reqDate = t.value; render() }
  if (t.id === 'sales-date') { salesDate = t.value; render() }
  if (t.id === 'xd' && t.value) { rp.day = t.value; render() } if (t.id === 'xmn' && t.value) { rp.month = t.value; render() } if (t.id === 'xy' && t.value) { rp.year = t.value; render() }
  if (t.id === 'rd' && t.value) { rp.day = t.value; render() } if (t.id === 'rm' && t.value) { rp.month = t.value; render() } if (t.id === 'ry' && t.value) { rp.year = t.value; render() }
});
async function initApp() {
  try { localStorage.removeItem('sl-pw') } catch (e) { }
  if (FIELD) {
    document.body.classList.add('field');
    try {
      const user = await api('/api/field/session');
      await openFieldApp(user);
    } catch (error) {
      FIELD_USER = null;
      CAT = null;
      renderFieldLogin();
    }
  } else {
    try {
      AUTH_USER = await api('/api/session');
      await load();
      LOCKED = false;
      render();
    } catch (error) { showLock() }
  }
}
initApp();
document.head.insertAdjacentHTML('beforeend', '<style>' + INVCSS + '</style>');
if (window.shopLedgerDesktop) {
  $('#refresh-app').hidden = false;
  window.shopLedgerDesktop.onBackupBeforeExit(() => {
    desktopExitPending = true;
    showBackupPassword();
  });
  window.shopLedgerDesktop.ready();
}
(async () => {
  try { DB = await window.claude.use('db') } catch (e) { } try { DL = await window.claude.use('downloads') } catch (e) { }
  $('#sy').innerHTML = '<b>●</b> Saved to database<br>Server: ' + (await fetch('/api/health').then(r => r.ok).catch(() => false) ? 'connected' : 'not connected');
  if (!FIELD) pubCat()
})();
