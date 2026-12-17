require('dotenv').config();

const express = require('express');
const crypto = require('crypto');
const path = require('path');
const session = require('express-session');
const PgSessionStore = require('connect-pg-simple')(session);
const { db, initializeDatabase, pool } = require('./db');

const app = express();
let sessionMiddleware;
let fieldSessionMiddleware;

app.set('trust proxy', 1);
app.use(express.json({ limit: '50mb' }));
app.use((req, res, next) => {
  const middleware = req.path.startsWith('/api/field/') ? fieldSessionMiddleware : sessionMiddleware;
  if (!middleware) return res.status(503).json({ error: 'Session service is starting' });
  middleware(req, res, next);
});

function uuid() { return crypto.randomUUID(); }
function integerMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('Money must be a finite number');
  return Math.round(n);
}
async function nextNumber(prefix, key, database = db) {
  const row = await database.prepare(`INSERT INTO doc_counters(key, prefix, last_number)
    VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET last_number = doc_counters.last_number + 1, prefix = EXCLUDED.prefix
    RETURNING last_number`).get(key, prefix);
  return `${prefix}-${String(row.last_number).padStart(6, '0')}`;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function verifyPassword(password, stored) {
  const [name, salt, digest] = String(stored).split('$');
  if (name !== 'scrypt') return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  const expected = Buffer.from(digest, 'hex');
  return crypto.timingSafeEqual(actual && Buffer.from(actual, 'hex'), expected);
}
async function productStock(productId, database = db) {
  return (await database.prepare('SELECT COALESCE(SUM(qty), 0) AS qty FROM stock_movements WHERE product_id = ?').get(productId)).qty;
}
async function customerAccountDue(database, name, phone) {
  const byPhone = Boolean(phone);
  const salesMatch = byPhone ? 'customer_phone=?' : 'customer_name=?';
  const partyMatch = byPhone ? 'party_phone=?' : 'party_name=?';
  const value = byPhone ? phone : name;
  await database.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`${byPhone ? 'phone' : 'name'}:${value}`);
  const sales = await database.prepare(`SELECT COALESCE(SUM(total),0) AS billed,
    COALESCE(SUM(paid),0) AS settled FROM sales WHERE ${salesMatch}`).get(value);
  const returns = await database.prepare(`SELECT COALESCE(SUM(sr.total),0) AS returned,
    COALESCE(SUM(sr.refund_amount),0) AS refunded
    FROM sales_returns sr JOIN sales s ON s.id=sr.sale_id WHERE s.${salesMatch}`).get(value);
  const collections = await database.prepare(`SELECT COALESCE(SUM(amount),0) AS amount
    FROM payments WHERE kind='receivable' AND ${partyMatch}`).get(value);
  return sales.billed - sales.settled - returns.returned - collections.amount + returns.refunded;
}
function requireFields(body, fields) {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      throw new Error(`Missing field: ${field}`);
    }
  }
}
function requirePhone(value) {
  if (!/^\d{11}$/.test(String(value || ''))) throw new Error('Phone number must be exactly 11 digits');
}
function roundQty(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Quantity must be positive');
  const qty = ['kg', 'litre'].includes(unit) ? Math.round(n * 1000) : Math.round(n);
  if (qty <= 0) throw new Error('Quantity is too small for this unit');
  return qty;
}
function quantityForMoney(qty, unit) {
  return ['kg', 'litre'].includes(unit) ? qty / 1000 : qty;
}
function fuzzy(text, query) {
  if (!query) return true;
  return String(text || '').toLowerCase().includes(query.toLowerCase());
}
const BACKUP_COLUMNS = {
  products: ['id', 'name', 'bangla_name', 'unit', 'sell_price', 'cost_price', 'reorder_level', 'removed', 'created_at'],
  stock_movements: ['id', 'product_id', 'qty', 'type', 'reference', 'created_at'],
  suppliers: ['id', 'name', 'phone', 'address', 'removed', 'created_at'],
  purchases: ['id', 'no', 'supplier_id', 'supplier_name', 'product_id', 'qty', 'unit', 'unit_cost', 'total', 'paid', 'created_at'],
  customers: ['id', 'name', 'phone', 'address', 'removed', 'created_at'],
  sales: ['id', 'no', 'customer_id', 'customer_name', 'customer_phone', 'customer_address', 'discount', 'total', 'paid', 'credit_used', 'payment_method', 'agent_id', 'agent_name', 'request_no', 'created_at'],
  sale_items: ['id', 'sale_id', 'product_id', 'name', 'unit', 'qty', 'price', 'cost'],
  sales_returns: ['id', 'no', 'sale_id', 'total', 'refund_amount', 'note', 'created_at'],
  sales_return_items: ['id', 'return_id', 'sale_item_id', 'product_id', 'name', 'unit', 'qty', 'price', 'cost', 'gross_amount'],
  payments: ['id', 'no', 'kind', 'party_id', 'party_name', 'party_phone', 'amount', 'method', 'note', 'created_at'],
  expenses: ['id', 'category', 'amount', 'note', 'created_at'],
  orders: ['id', 'no', 'status', 'customer_name', 'customer_phone', 'customer_address', 'discount', 'agent_id', 'agent_name', 'sale_id', 'sale_no', 'created_at'],
  order_items: ['id', 'order_id', 'product_id', 'name', 'unit', 'qty', 'price'],
  doc_counters: ['key', 'prefix', 'last_number']
};
const BACKUP_DELETE_ORDER = [
  'order_items', 'orders', 'sales_return_items', 'sales_returns', 'sale_items', 'sales', 'payments', 'purchases',
  'stock_movements', 'expenses', 'customers', 'suppliers', 'products', 'doc_counters'
];
const BACKUP_INSERT_ORDER = [
  'products', 'suppliers', 'customers', 'sales', 'purchases', 'stock_movements',
  'sale_items', 'sales_returns', 'sales_return_items', 'payments', 'expenses', 'orders', 'order_items', 'doc_counters'
];

const adminUsername = process.env.SHOP_LEDGER_ADMIN_USER || 'admin';
const adminPassword = process.env.SHOP_LEDGER_ADMIN_PASSWORD || 'admin123';
async function initializeAdmin() {
  await db.transaction(async database => {
    const admin = await database.prepare('SELECT id FROM users WHERE username = ?').get(adminUsername);
    const marker = await database.prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('admin_password_env_hash');
    const environmentPasswordChanged = !marker || !verifyPassword(adminPassword, marker.value);
    if (!admin) {
      await database.prepare(`INSERT INTO users(id, username, password_hash, role, order_taker_id, created_at)
        VALUES (?, ?, ?, 'admin', NULL, ?)`)
        .run(uuid(), adminUsername, hashPassword(adminPassword), Date.now());
    } else if (environmentPasswordChanged) {
      await database.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .run(hashPassword(adminPassword), admin.id);
    }
    if (environmentPasswordChanged) {
      await database.prepare(`INSERT INTO app_settings(key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value`)
        .run('admin_password_env_hash', hashPassword(adminPassword));
    }
  });
}
async function initializeSessions() {
  const generatedSecret = crypto.randomBytes(32).toString('hex');
  const setting = await db.prepare(`INSERT INTO app_settings(key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = app_settings.value
    RETURNING value`).get('session_secret', generatedSecret);
  const store = new PgSessionStore({ pool, tableName: 'app_sessions' });
  const createSession = name => session({
    name,
    store,
    secret: process.env.SESSION_SECRET || setting.value,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER),
      sameSite: 'lax',
      maxAge: 12 * 60 * 60 * 1000
    }
  });
  sessionMiddleware = createSession('shop-ledger.sid');
  fieldSessionMiddleware = createSession('shop-ledger.field.sid');
}
async function requireAuth(req, res, next) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: 'Please sign in' });
    const user = await db.prepare('SELECT id, username, role, order_taker_id, display_name FROM users WHERE id = ? AND removed = 0')
      .get(req.session.userId);
    if (!user) return res.status(401).json({ error: 'Please sign in again' });
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}
function requireRole(role) {
  return (req, res, next) => {
    if (req.authUser.role !== role) return res.status(403).json({ error: 'You do not have permission to do this' });
    next();
  };
}

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.get('/api/catalog', async (req, res) => {
  const rows = await db.prepare(`SELECT p.id, p.name, p.bangla_name, p.unit, p.sell_price,
    COALESCE(SUM(m.qty), 0) AS stock
    FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id
    WHERE p.removed = 0 GROUP BY p.id ORDER BY p.created_at, p.name`).all();
  const frontQty = (qty, unit) => ['kg', 'litre'].includes(unit) ? qty / 1000 : qty;
  res.json({
    products: rows.map(p => ({ id: p.id, name: p.name, bn: p.bangla_name || '', unit: p.unit, sell: p.sell_price })),
    moves: rows.map(p => ({ id: p.id, pid: p.id, qty: frontQty(p.stock, p.unit) }))
  });
});
app.post('/api/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const user = await db.prepare(`SELECT * FROM users WHERE username = ? AND role IN ('admin','manager') AND removed = 0`).get(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    await new Promise((resolve, reject) => {
      req.session.regenerate(error => error ? reject(error) : resolve());
    });
    req.session.userId = user.id;
    await new Promise((resolve, reject) => {
      req.session.save(error => error ? reject(error) : resolve());
    });
    res.json({ id: user.id, username: user.username, role: user.role, order_taker_id: user.order_taker_id, display_name: user.display_name });
  } catch (error) {
    console.error('Login failed:', error);
    res.status(500).json({ error: 'Unable to sign in' });
  }
});
app.post('/api/logout', (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie('shop-ledger.sid', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER)
    });
    res.json({ ok: true });
  });
});
app.post('/api/field/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toUpperCase();
    const password = String(req.body.password || '');
    const user = await db.prepare(`SELECT * FROM users WHERE username=? AND role='order_taker' AND removed=0`)
      .get(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid manager ID or password' });
    }
    await new Promise((resolve, reject) => {
      req.session.regenerate(error => error ? reject(error) : resolve());
    });
    req.session.userId = user.id;
    await new Promise((resolve, reject) => {
      req.session.save(error => error ? reject(error) : resolve());
    });
    res.json({ id: user.id, username: user.username, role: user.role, order_taker_id: user.order_taker_id, display_name: user.display_name });
  } catch (error) {
    console.error('Field manager login failed:', error);
    res.status(500).json({ error: 'Unable to sign in' });
  }
});
app.post('/api/field/logout', (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie('shop-ledger.field.sid', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER)
    });
    res.json({ ok: true });
  });
});
app.post('/api/field/orders', requireAuth, requireRole('order_taker'), async (req, res) => {
  try {
    requireFields(req.body, ['customer_name', 'customer_phone', 'items']);
    requirePhone(req.body.customer_phone);
    if (!Array.isArray(req.body.items) || !req.body.items.length) throw new Error('Order items are required');
    const order = await db.transaction(async database => {
      let subtotal = 0;
      const items = [];
      for (const item of req.body.items) {
        const product = await database.prepare('SELECT * FROM products WHERE id=? AND removed=0').get(item.product_id);
        if (!product) throw new Error(`Product not found: ${item.product_id}`);
        const qty = roundQty(item.qty, product.unit);
        subtotal += Math.round(quantityForMoney(qty, product.unit) * product.sell_price);
        items.push({ product, qty });
      }
      const discount = integerMoney(req.body.discount || 0);
      if (discount < 0 || discount > subtotal) throw new Error('Discount must be between 0 and the order subtotal');
      const no = await nextNumber('REQ', 'REQUEST', database);
      const id = uuid();
      await database.prepare(`INSERT INTO orders(id,no,status,customer_name,customer_phone,customer_address,discount,agent_id,agent_name,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, no, 'pending', req.body.customer_name, req.body.customer_phone,
        req.body.customer_address || null, discount, req.authUser.order_taker_id, req.authUser.display_name, Date.now());
      const itemStmt = database.prepare('INSERT INTO order_items(id,order_id,product_id,name,unit,qty,price) VALUES (?,?,?,?,?,?,?)');
      for (const { product, qty } of items) {
        await itemStmt.run(uuid(), id, product.id, product.name, product.unit, qty, product.sell_price);
      }
      return database.prepare('SELECT * FROM orders WHERE id=?').get(id);
    });
    res.status(201).json(order);
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.use('/api', requireAuth);
app.get('/api/backup', async (req, res, next) => {
  try {
    const data = {};
    for (const table of Object.keys(BACKUP_COLUMNS)) {
      data[table] = await db.prepare(`SELECT * FROM ${table}`).all();
    }
    res.json({ format: 'shop-ledger-backup', version: 1, createdAt: Date.now(), data });
  } catch (error) {
    next(error);
  }
});
app.post('/api/backup/restore', async (req, res) => {
  try {
    const backup = req.body;
    if (!backup || backup.format !== 'shop-ledger-backup' || backup.version !== 1 || !backup.data) {
      return res.status(400).json({ error: 'This is not a supported Shop Ledger backup' });
    }
    backup.data.sales_returns = backup.data.sales_returns || [];
    backup.data.sales_return_items = backup.data.sales_return_items || [];
    for (const row of Array.isArray(backup.data.sales) ? backup.data.sales : []) {
      if (row && typeof row === 'object' && !Object.prototype.hasOwnProperty.call(row, 'credit_used')) row.credit_used = 0;
    }
    for (const row of Array.isArray(backup.data.orders) ? backup.data.orders : []) {
      if (row && typeof row === 'object' && !Object.prototype.hasOwnProperty.call(row, 'discount')) row.discount = 0;
    }
    for (const [table, columns] of Object.entries(BACKUP_COLUMNS)) {
      if (!Array.isArray(backup.data[table])) {
        return res.status(400).json({ error: `Backup is missing ${table} data` });
      }
      for (const row of backup.data[table]) {
        if (!row || typeof row !== 'object' || columns.some(column => !Object.prototype.hasOwnProperty.call(row, column))) {
          return res.status(400).json({ error: `Backup contains an invalid ${table} record` });
        }
      }
    }
    await db.transaction(async database => {
      for (const table of BACKUP_DELETE_ORDER) {
        await database.prepare(`DELETE FROM ${table}`).run();
      }
      for (const table of BACKUP_INSERT_ORDER) {
        const columns = BACKUP_COLUMNS[table];
        const placeholders = columns.map(() => '?').join(', ');
        const insert = database.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`);
        for (const row of backup.data[table]) {
          await insert.run(...columns.map(column => row[column]));
        }
      }
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('Backup restore failed:', error);
    res.status(400).json({ error: 'Backup could not be restored. Check the file and try again.' });
  }
});
app.get('/api/session', (req, res) => res.json(req.authUser));
app.get('/api/field/session', requireRole('order_taker'), (req, res) => res.json(req.authUser));
app.get('/api/field/orders', requireRole('order_taker'), async (req, res, next) => {
  try {
    const rows = await db.prepare('SELECT * FROM orders WHERE agent_id=? ORDER BY created_at DESC')
      .all(req.authUser.order_taker_id);
    const orders = await Promise.all(rows.map(async order => {
      const items = (await db.prepare('SELECT product_id AS pid,name,unit,qty,price FROM order_items WHERE order_id=?').all(order.id))
        .map(item => ({ ...item, qty: quantityForMoney(item.qty, item.unit) }));
      return {
        id: order.id, no: order.no, ts: order.created_at, status: order.status,
        cust: { n: order.customer_name, p: order.customer_phone || '', a: order.customer_address || '' },
        agentId: order.agent_id || '', agent: order.agent_name || '', saleNo: order.sale_no || '',
        disc: order.discount || 0,
        total: items.reduce((sum, item) => sum + Math.round(item.qty * item.price), 0) - (order.discount || 0), items
      };
    }));
    res.json(orders);
  } catch (error) {
    next(error);
  }
});
app.get('/api/field-managers', requireRole('admin'), async (req, res, next) => {
  try {
    const managers = await db.prepare(`SELECT u.id,u.order_taker_id AS manager_id,u.display_name AS name,
      u.removed,u.created_at,COUNT(o.id) AS order_count,
      COUNT(o.id) FILTER (WHERE o.status='pending') AS pending_count,MAX(o.created_at) AS last_order
      FROM users u LEFT JOIN orders o ON o.agent_id=u.order_taker_id
      WHERE u.role='order_taker' GROUP BY u.id ORDER BY u.created_at DESC`).all();
    res.json(managers.map(manager => ({ ...manager, active: !manager.removed })));
  } catch (error) {
    next(error);
  }
});
app.post('/api/field-managers', requireRole('admin'), async (req, res) => {
  try {
    const managerId = String(req.body.id || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const password = String(req.body.password || '');
    requireFields({ id: managerId, name, password }, ['id', 'name', 'password']);
    if (!/^[A-Z0-9._-]{1,40}$/.test(managerId)) throw new Error('Use up to 40 letters, numbers, dots, underscores or hyphens for the manager ID');
    if (name.length > 100) throw new Error('Name must be 100 characters or fewer');
    if (password.length < 8 || password.length > 128) throw new Error('Password must be 8 to 128 characters');
    const id = uuid();
    await db.prepare(`INSERT INTO users(id,username,password_hash,role,order_taker_id,display_name,removed,created_at)
      VALUES (?,?,?,'order_taker',?,?,0,?)`)
      .run(id, managerId, hashPassword(password), managerId, name, Date.now());
    res.status(201).json({ id, manager_id: managerId, name, active: true });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That manager ID is already in use' });
    res.status(400).json({ error: error.message });
  }
});
app.post('/api/field-managers/:id/status', requireRole('admin'), async (req, res) => {
  try {
    if (typeof req.body.active !== 'boolean') throw new Error('Choose an active or inactive status');
    const result = await db.prepare(`UPDATE users SET removed=? WHERE id=? AND role='order_taker'`)
      .run(req.body.active ? 0 : 1, req.params.id);
    if (!result.rowCount) return res.status(404).json({ error: 'Field manager not found' });
    res.json({ ok: true, active: req.body.active });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});
app.get('/api/field-managers/:id/orders', requireRole('admin'), async (req, res, next) => {
  try {
    const manager = await db.prepare(`SELECT order_taker_id FROM users WHERE id=? AND role='order_taker'`)
      .get(req.params.id);
    if (!manager) return res.status(404).json({ error: 'Field manager not found' });
    const rows = await db.prepare('SELECT * FROM orders WHERE agent_id=? ORDER BY created_at DESC')
      .all(manager.order_taker_id);
    const orders = await Promise.all(rows.map(async order => {
      const items = (await db.prepare('SELECT product_id AS pid,name,unit,qty,price FROM order_items WHERE order_id=?').all(order.id))
        .map(item => ({ ...item, qty: quantityForMoney(item.qty, item.unit) }));
      return {
        id: order.id, no: order.no, ts: order.created_at, status: order.status,
        cust: { n: order.customer_name, p: order.customer_phone || '', a: order.customer_address || '' },
        agentId: order.agent_id || '', agent: order.agent_name || '', saleNo: order.sale_no || '',
        disc: order.discount || 0,
        total: items.reduce((sum, item) => sum + Math.round(item.qty * item.price), 0) - (order.discount || 0), items
      };
    }));
    res.json(orders);
  } catch (error) {
    next(error);
  }
});
app.post('/api/password', async (req, res) => {
  try {
    requireFields(req.body, ['current_password', 'new_password']);
    const currentUser = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.authUser.id);
    if (!verifyPassword(String(req.body.current_password), currentUser.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    const newPassword = String(req.body.new_password);
    if (newPassword.length < 4) throw new Error('Password must be at least 4 characters');
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(hashPassword(newPassword), req.authUser.id);
    res.json({ ok: true });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.get('/api/products', async (req, res) => {
  const rows = await db.prepare('SELECT * FROM products WHERE removed = 0 ORDER BY created_at, name').all();
  res.json(await Promise.all(rows.map(async p => ({ ...p, stock: await productStock(p.id) }))));
});
app.post('/api/products', async (req, res) => {
  try {
    requireFields(req.body, ['name', 'unit', 'sell_price', 'cost_price']);
    const id = req.body.id || uuid();
    const existing = await db.prepare('SELECT id FROM products WHERE id = ?').get(id);
    const values = [req.body.name.trim(), req.body.bangla_name || '', req.body.unit,
      integerMoney(req.body.sell_price), integerMoney(req.body.cost_price),
      integerMoney(req.body.reorder_level || 0), id];
    if (existing) {
      await db.prepare(`UPDATE products SET name=?, bangla_name=?, unit=?, sell_price=?, cost_price=?, reorder_level=? WHERE id=?`).run(...values);
    } else {
      await db.prepare(`INSERT INTO products(id,name,bangla_name,unit,sell_price,cost_price,reorder_level,removed,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id, ...values.slice(0, 6), 0, Date.now());
    }
    if (Number(req.body.opening_quantity) > 0) {
      await db.prepare(`INSERT INTO stock_movements(id,product_id,qty,type,reference,created_at)
        VALUES (?,?,?,?,?,?)`).run(uuid(), id, roundQty(req.body.opening_quantity, req.body.unit), 'purchase', 'Opening stock', Date.now());
    }
    res.status(existing ? 200 : 201).json(await db.prepare('SELECT * FROM products WHERE id = ?').get(id));
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/products/:id/remove', async (req, res) => {
  await db.prepare('UPDATE products SET removed = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/purchases', async (req, res) => {
  const tx = async database => {
    requireFields(req.body, ['product_id', 'qty', 'unit_cost']);
    const product = await database.prepare('SELECT * FROM products WHERE id = ? AND removed = 0').get(req.body.product_id);
    if (!product) throw new Error('Product not found');
    const qty = roundQty(req.body.qty, product.unit);
    const unitCost = integerMoney(req.body.unit_cost);
    const total = Math.round(quantityForMoney(qty, product.unit) * unitCost);
    const paid = Math.min(integerMoney(req.body.paid || 0), total);
    const supplier = String(req.body.supplier || 'Cash purchase').trim();
    let supplierId = null;
    let supplierRow = await database.prepare('SELECT id FROM suppliers WHERE name=? AND removed=0').get(supplier);
    if (!supplierRow && supplier !== 'Cash purchase') {
      supplierId = uuid();
      await database.prepare('INSERT INTO suppliers(id,name,removed,created_at) VALUES (?,?,0,?)').run(supplierId, supplier, Date.now());
    } else if (supplierRow) {
      supplierId = supplierRow.id;
    }
    const no = await nextNumber('PUR', 'PURCHASE', database);
    const id = uuid();
    await database.prepare(`INSERT INTO purchases(id,no,supplier_id,supplier_name,product_id,qty,unit,unit_cost,total,paid,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, no, supplierId, supplier, product.id, qty, product.unit, unitCost, total, paid, Date.now());
    await database.prepare(`INSERT INTO stock_movements(id,product_id,qty,type,reference,created_at)
      VALUES (?,?,?,?,?,?)`).run(uuid(), product.id, qty, 'purchase', supplier, Date.now());
    return database.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
  };
  try { res.json(await db.transaction(tx)); } catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/sales', async (req, res) => {
  const tx = async database => {
    requireFields(req.body, ['items', 'payment_method']);
    if (!Array.isArray(req.body.items) || !req.body.items.length) throw new Error('Sale items are required');
    const items = [];
    let subtotal = 0;
    for (const item of req.body.items) {
      const product = await database.prepare('SELECT * FROM products WHERE id = ? AND removed = 0').get(item.product_id);
      if (!product) throw new Error(`Product not found: ${item.product_id}`);
      const qty = roundQty(item.qty, product.unit);
      if (await productStock(product.id, database) < qty) throw new Error(`Insufficient stock: ${product.name}`);
      const price = integerMoney(item.price ?? product.sell_price);
      const cost = integerMoney(item.cost ?? product.cost_price);
      const line = Math.round(quantityForMoney(qty, product.unit) * price);
      subtotal += line;
      items.push({ product_id: product.id, name: product.name, unit: product.unit, qty, price, cost });
    }
    const discount = Math.min(integerMoney(req.body.discount || 0), subtotal);
    const total = subtotal - discount;
    const requestedPaid = integerMoney(req.body.paid || 0);
    if (requestedPaid < 0) throw new Error('Received amount cannot be negative');
    const no = await nextNumber('INV', 'INVOICE', database);
    const id = uuid();
    const customer = req.body.customer || null;
    if (customer?.phone) requirePhone(customer.phone);
    const creditUsed = customer && (customer.name || customer.phone)
      ? Math.min(Math.max(0, -await customerAccountDue(database, customer.name, customer.phone)), total) : 0;
    if (requestedPaid > total - creditUsed) throw new Error('Received amount exceeds the balance after customer credit');
    const paid = requestedPaid;
    if (paid + creditUsed < total && (!customer?.name || !customer?.phone)) throw new Error('Customer name and phone are required for a balance due');
    let customerId = null;
    if (customer?.name) {
      let customerRow = await database.prepare('SELECT id FROM customers WHERE phone=? AND removed=0').get(customer.phone || '');
      if (!customerRow) {
        customerId = uuid();
        await database.prepare('INSERT INTO customers(id,name,phone,address,removed,created_at) VALUES (?,?,?,?,0,?)')
          .run(customerId, customer.name, customer.phone || null, customer.address || null, Date.now());
      } else {
        customerId = customerRow.id;
      }
    }
    await database.prepare(`INSERT INTO sales(id,no,customer_id,customer_name,customer_phone,customer_address,discount,total,paid,credit_used,payment_method,agent_id,agent_name,request_no,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, no, customerId, customer?.name || null, customer?.phone || null, customer?.address || null,
      discount, total, paid, creditUsed, req.body.payment_method, req.body.agent_id || null, req.body.agent_name || null, req.body.request_no || null, Date.now());
    const saleItem = database.prepare('INSERT INTO sale_items(id,sale_id,product_id,name,unit,qty,price,cost) VALUES (?,?,?,?,?,?,?,?)');
    const move = database.prepare('INSERT INTO stock_movements(id,product_id,qty,type,reference,created_at) VALUES (?,?,?,?,?,?)');
    for (const item of items) {
      await saleItem.run(uuid(), id, item.product_id, item.name, item.unit, item.qty, item.price, item.cost);
      await move.run(uuid(), item.product_id, -item.qty, 'sale', no, Date.now());
    }
    return database.prepare('SELECT * FROM sales WHERE id = ?').get(id);
  };
  try { res.json(await db.transaction(tx)); } catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/sales/:id/returns', async (req, res) => {
  try {
    const result = await db.transaction(async database => {
      const sale = await database.prepare('SELECT * FROM sales WHERE id=? FOR UPDATE').get(req.params.id);
      if (!sale) throw new Error('Invoice not found');
      if (!Array.isArray(req.body.items) || !req.body.items.length) throw new Error('Choose at least one item to return');

      const saleItems = await database.prepare('SELECT * FROM sale_items WHERE sale_id=?').all(sale.id);
      const requested = new Map();
      for (const item of req.body.items) {
        const saleItem = saleItems.find(row => row.id === item.sale_item_id);
        if (!saleItem) throw new Error('An item does not belong to this invoice');
        const qty = roundQty(item.qty, saleItem.unit);
        requested.set(saleItem.id, (requested.get(saleItem.id) || 0) + qty);
      }

      const priorRows = await database.prepare(`SELECT sri.sale_item_id, sri.qty, sri.gross_amount
        FROM sales_return_items sri JOIN sales_returns sr ON sr.id=sri.return_id
        WHERE sr.sale_id=?`).all(sale.id);
      const priorQty = new Map();
      const priorGrossByItem = new Map();
      let priorGross = 0;
      for (const row of priorRows) {
        priorQty.set(row.sale_item_id, (priorQty.get(row.sale_item_id) || 0) + row.qty);
        priorGrossByItem.set(row.sale_item_id, (priorGrossByItem.get(row.sale_item_id) || 0) + row.gross_amount);
        priorGross += row.gross_amount;
      }

      const returnItems = [];
      let returnGross = 0;
      for (const [saleItemId, qty] of requested) {
        const item = saleItems.find(row => row.id === saleItemId);
        const alreadyReturned = priorQty.get(item.id) || 0;
        if (qty > item.qty - alreadyReturned) {
          throw new Error(`Return quantity exceeds the remaining invoiced quantity for ${item.name}`);
        }
        const grossAmount = Math.round(quantityForMoney(alreadyReturned + qty, item.unit) * item.price) -
          (priorGrossByItem.get(item.id) || 0);
        returnGross += grossAmount;
        returnItems.push({ ...item, qty, grossAmount });
      }
      const saleSubtotal = saleItems.reduce((sum, item) =>
        sum + Math.round(quantityForMoney(item.qty, item.unit) * item.price), 0);
      const total = saleSubtotal ? Math.max(0,
        Math.min(sale.total, Math.round(sale.total * (priorGross + returnGross) / saleSubtotal)) -
        Math.min(sale.total, Math.round(sale.total * priorGross / saleSubtotal))) : 0;

      const accountDue = sale.customer_name || sale.customer_phone
        ? await customerAccountDue(database, sale.customer_name, sale.customer_phone)
        : sale.total - sale.paid - sale.credit_used;
      const refundAmount = integerMoney(req.body.refund_amount || 0);
      const refundableNow = Math.min(total, Math.max(0, total - accountDue));
      if (!sale.customer_name && !sale.customer_phone && refundAmount !== total) {
        throw new Error('This walk-in invoice has no customer account; refund the full return credit in cash');
      }
      if (refundAmount < 0 || refundAmount > refundableNow) {
        throw new Error('Cash refund exceeds the customer credit available after this return');
      }

      const returnId = uuid();
      const no = await nextNumber('CRN', 'CREDIT_NOTE', database);
      const createdAt = Date.now();
      await database.prepare(`INSERT INTO sales_returns(id,no,sale_id,total,refund_amount,note,created_at)
        VALUES (?,?,?,?,?,?,?)`).run(returnId, no, sale.id, total, refundAmount,
        String(req.body.note || '').trim() || null, createdAt);
      const insertItem = database.prepare(`INSERT INTO sales_return_items
        (id,return_id,sale_item_id,product_id,name,unit,qty,price,cost,gross_amount)
        VALUES (?,?,?,?,?,?,?,?,?,?)`);
      const insertMovement = database.prepare(`INSERT INTO stock_movements
        (id,product_id,qty,type,reference,created_at) VALUES (?,?,?,?,?,?)`);
      for (const item of returnItems) {
        await insertItem.run(uuid(), returnId, item.id, item.product_id, item.name, item.unit,
          item.qty, item.price, item.cost, item.grossAmount);
        await insertMovement.run(uuid(), item.product_id, item.qty, 'sale_return', no, createdAt);
      }
      return {
        id: returnId, no, sale_id: sale.id, total, refund_amount: refundAmount,
        note: req.body.note || null, created_at: createdAt
      };
    });
    res.status(201).json(result);
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.get('/api/orders', async (req, res) => {
  const orders = await db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  res.json(await Promise.all(orders.map(async o => ({
    ...o, items: await db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id)
  }))));
});
app.post('/api/orders/:id/confirm', async (req, res) => {
  const tx = async database => {
    const order = await database.prepare('SELECT * FROM orders WHERE id=? FOR UPDATE').get(req.params.id);
    if (!order) throw new Error('Order not found');
    if (order.status !== 'pending') throw new Error('Order is no longer pending');
    const rows = await database.prepare('SELECT * FROM order_items WHERE order_id=?').all(order.id);
    const items = rows.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price }));
    let subtotal = 0;
    for (const item of items) {
      const stock = await productStock(item.product_id, database);
      if (stock < item.qty) throw new Error('Insufficient stock');
      const product = await database.prepare('SELECT cost_price FROM products WHERE id=?').get(item.product_id);
      item.cost = product.cost_price;
      const row = await database.prepare('SELECT unit FROM products WHERE id=?').get(item.product_id);
      subtotal += Math.round(quantityForMoney(item.qty, row.unit) * item.price);
    }
    const discount = order.discount || 0;
    if (discount < 0 || discount > subtotal) throw new Error('The order discount exceeds the updated subtotal');
    const total = subtotal - discount;
    const requestedPaid = integerMoney(req.body.paid || 0);
    if (requestedPaid < 0) throw new Error('Received amount cannot be negative');
    const saleId = uuid();
    const saleNo = await nextNumber('INV', 'INVOICE', database);
    const creditUsed = Math.min(Math.max(0, -await customerAccountDue(database, order.customer_name, order.customer_phone)), total);
    if (requestedPaid > total - creditUsed) throw new Error('Received amount exceeds the balance after customer credit');
    const paid = requestedPaid;
    await database.prepare(`INSERT INTO sales(id,no,customer_name,customer_phone,customer_address,total,paid,credit_used,discount,payment_method,agent_id,agent_name,request_no,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(saleId, saleNo, order.customer_name, order.customer_phone, order.customer_address,
      total, paid, creditUsed, discount, req.body.payment_method || 'Cash', order.agent_id, order.agent_name, order.no, Date.now());
    const saleItem = database.prepare('INSERT INTO sale_items(id,sale_id,product_id,name,unit,qty,price,cost) VALUES (?,?,?,?,?,?,?,?)');
    const move = database.prepare('INSERT INTO stock_movements(id,product_id,qty,type,reference,created_at) VALUES (?,?,?,?,?,?)');
    for (const row of rows) {
      const product = await database.prepare('SELECT cost_price FROM products WHERE id=?').get(row.product_id);
      await saleItem.run(uuid(), saleId, row.product_id, row.name, row.unit, row.qty, row.price, product.cost_price);
      await move.run(uuid(), row.product_id, -row.qty, 'sale', saleNo, Date.now());
    }
    await database.prepare('UPDATE orders SET status=?, sale_id=?, sale_no=? WHERE id=?').run('confirmed', saleId, saleNo, order.id);
    return database.prepare('SELECT * FROM orders WHERE id=?').get(order.id);
  };
  try { res.json(await db.transaction(tx)); } catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/orders/:id/reject', async (req, res) => {
  await db.prepare('UPDATE orders SET status=? WHERE id=? AND status=?').run('rejected', req.params.id, 'pending');
  res.json({ ok: true });
});

app.post('/api/payments', async (req, res) => {
  try {
    requireFields(req.body, ['kind', 'party_name', 'amount', 'method']);
    if (!['receivable', 'payable'].includes(req.body.kind)) throw new Error('Invalid payment kind');
    const amount = integerMoney(req.body.amount);
    if (amount <= 0) throw new Error('Payment amount must be positive');
    const payment = await db.transaction(async database => {
      if (req.body.kind === 'receivable') {
        const due = await customerAccountDue(database, req.body.party_name, req.body.party_phone || null);
        if (amount > due) throw new Error(`Collection exceeds the customer balance due (৳${(Math.max(0, due) / 100).toFixed(2)})`);
      }
      const no = await nextNumber(req.body.kind === 'receivable' ? 'RCT' : 'PAY',
        req.body.kind === 'receivable' ? 'RECEIPT' : 'PAYMENT', database);
      const id = uuid();
      await database.prepare(`INSERT INTO payments(id,no,kind,party_name,party_phone,amount,method,note,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id, no, req.body.kind, req.body.party_name, req.body.party_phone || null,
        amount, req.body.method, req.body.note || null, Date.now());
      return database.prepare('SELECT * FROM payments WHERE id=?').get(id);
    });
    res.status(201).json(payment);
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.get('/api/accounts/receivable', async (req, res) => {
  const sales = await db.prepare(`SELECT COALESCE(customer_name,customer_phone) AS name, customer_phone AS phone,
    SUM(total) AS billed, SUM(paid) AS initially_paid
    FROM sales WHERE customer_name IS NOT NULL OR customer_phone IS NOT NULL
    GROUP BY customer_name, customer_phone`).all();
  const returns = await db.prepare(`SELECT s.customer_name, s.customer_phone,
    SUM(sr.total) AS returned, SUM(sr.refund_amount) AS refunded
    FROM sales_returns sr JOIN sales s ON s.id=sr.sale_id
    GROUP BY s.customer_name, s.customer_phone`).all();
  const collections = await db.prepare(`SELECT party_name, party_phone, SUM(amount) AS amount
    FROM payments WHERE kind='receivable' GROUP BY party_name, party_phone`).all();
  const returned = new Map(returns.map(r => [`${r.customer_phone || ''}:${r.customer_name || r.customer_phone}`, r]));
  res.json(sales.map(r => {
    const adjustment = returned.get(`${r.phone || ''}:${r.name}`) || {};
    const billed = r.billed - (adjustment.returned || 0);
    const collected = collections.filter(p => p.party_phone ? p.party_phone === r.phone : p.party_name === r.name)
      .reduce((sum, p) => sum + p.amount, 0);
    const paid = r.initially_paid + collected - (adjustment.refunded || 0);
    return { name: r.name, phone: r.phone, billed, paid, due: billed - paid };
  }).filter(r => r.due > 0));
});
app.get('/api/accounts/payable', async (req, res) => {
  const rows = await db.prepare(`SELECT supplier_name AS name, SUM(total) AS billed, SUM(paid) AS paid
    FROM purchases GROUP BY supplier_name`).all();
  const payments = await db.prepare(`SELECT party_name, SUM(amount) AS amount FROM payments WHERE kind='payable' GROUP BY party_name`).all();
  const map = new Map(payments.map(p => [p.party_name, p.amount]));
  res.json(rows.map(r => ({ name: r.name, billed: r.billed, paid: r.paid + (map.get(r.name) || 0),
    due: r.billed - r.paid - (map.get(r.name) || 0) })).filter(r => r.due > 0));
});

app.get('/api/reports', async (req, res) => {
  const mode = ['day', 'month', 'year'].includes(req.query.mode) ? req.query.mode : 'day';
  res.json({ mode, sales: await db.prepare('SELECT * FROM sales').all(),
    returns: await db.prepare('SELECT * FROM sales_returns').all(),
    expenses: await db.prepare('SELECT * FROM expenses').all() });
});
app.get('/api/reports/order-takers', async (req, res) => {
  const rows = await db.prepare(`SELECT s.agent_id, s.agent_name, COUNT(*) AS orders,
    SUM(s.total - COALESCE(r.total,0)) AS sales
    FROM sales s LEFT JOIN (
      SELECT sale_id,SUM(total) AS total FROM sales_returns GROUP BY sale_id
    ) r ON r.sale_id=s.id
    WHERE s.agent_id IS NOT NULL GROUP BY s.agent_id, s.agent_name ORDER BY sales DESC`).all();
  res.json(rows);
});
app.get('/api/expenses', async (req, res) => res.json(await db.prepare('SELECT * FROM expenses ORDER BY created_at DESC').all()));
app.post('/api/expenses', async (req, res) => {
  try {
    requireFields(req.body, ['category', 'amount']);
    const id = uuid();
    await db.prepare('INSERT INTO expenses(id,category,amount,note,created_at) VALUES (?,?,?,?,?)')
      .run(id, req.body.category, integerMoney(req.body.amount), req.body.note || null, Date.now());
    res.status(201).json(await db.prepare('SELECT * FROM expenses WHERE id=?').get(id));
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.get('/api/documents', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const documents = [];
  for (const s of await db.prepare('SELECT * FROM sales ORDER BY created_at DESC').all()) {
    if (fuzzy(`${s.no} ${s.customer_name} ${s.customer_phone}`, q)) documents.push({ type: 'sale', ...s });
  }
  for (const p of await db.prepare('SELECT * FROM purchases ORDER BY created_at DESC').all()) {
    if (fuzzy(`${p.no} ${p.supplier_name}`, q)) documents.push({ type: 'purchase', ...p });
  }
  for (const p of await db.prepare('SELECT * FROM payments ORDER BY created_at DESC').all()) {
    if (fuzzy(`${p.no} ${p.party_name} ${p.party_phone}`, q)) documents.push({ type: 'payment', ...p });
  }
  for (const r of await db.prepare(`SELECT sr.*,s.no AS sale_no,s.customer_name,s.customer_phone
    FROM sales_returns sr JOIN sales s ON s.id=sr.sale_id ORDER BY sr.created_at DESC`).all()) {
    if (fuzzy(`${r.no} ${r.sale_no} ${r.customer_name} ${r.customer_phone}`, q)) documents.push({ type: 'return', ...r });
  }
  res.json(documents);
});

app.get('/api/state', async (req, res) => {
  const frontQty = (qty, unit) => ['kg', 'litre'].includes(unit) ? qty / 1000 : qty;
  const products = (await db.prepare('SELECT * FROM products WHERE removed=0').all()).map(p => ({
    id:p.id,name:p.name,bn:p.bangla_name||'',unit:p.unit,sell:p.sell_price,cost:p.cost_price,reorder:p.reorder_level
  }));
  const moves = (await db.prepare(`SELECT m.id,m.product_id AS pid,m.qty,m.type,m.reference AS ref,m.created_at AS ts,p.unit
    FROM stock_movements m JOIN products p ON p.id=m.product_id`).all()).map(m => ({
      id:m.id,pid:m.pid,qty:frontQty(m.qty,m.unit),type:m.type,ref:m.ref,ts:m.ts
    }));
  const returnRows = await db.prepare(`SELECT sr.*,s.no AS sale_no,s.customer_name,s.customer_phone,s.customer_address
    FROM sales_returns sr JOIN sales s ON s.id=sr.sale_id ORDER BY sr.created_at`).all();
  const returnItemRows = await db.prepare('SELECT * FROM sales_return_items ORDER BY id').all();
  const returnItemsById = new Map();
  const returnedQtyBySaleItem = new Map();
  for (const item of returnItemRows) {
    const items = returnItemsById.get(item.return_id) || [];
    items.push({ id:item.id,saleItemId:item.sale_item_id,pid:item.product_id,name:item.name,unit:item.unit,
      qty:frontQty(item.qty,item.unit),price:item.price,cost:item.cost,grossAmount:item.gross_amount });
    returnItemsById.set(item.return_id, items);
    returnedQtyBySaleItem.set(item.sale_item_id, (returnedQtyBySaleItem.get(item.sale_item_id) || 0) + item.qty);
  }
  const returns = returnRows.map(r => ({
    id:r.id,no:r.no,saleId:r.sale_id,saleNo:r.sale_no,total:r.total,refund:r.refund_amount,
    note:r.note||'',ts:r.created_at,cust:{n:r.customer_name||r.customer_phone||'',p:r.customer_phone||'',a:r.customer_address||''},
    items:returnItemsById.get(r.id)||[]
  }));
  const returnsBySale = new Map();
  for (const r of returns) {
    const list = returnsBySale.get(r.saleId) || [];
    list.push(r);
    returnsBySale.set(r.saleId, list);
  }
  const saleRows = await db.prepare('SELECT * FROM sales ORDER BY created_at').all();
  const sales = await Promise.all(saleRows.map(async s => ({
    id:s.id,no:s.no,ts:s.created_at,disc:s.discount,total:s.total,paid:s.paid,creditUsed:s.credit_used||0,pay:s.payment_method,cloud:true,
    cust:(s.customer_name||s.customer_phone) ? {n:s.customer_name||s.customer_phone,p:s.customer_phone||'',a:s.customer_address||''}:null,
    agentId:s.agent_id||'',agent:s.agent_name||'',reqNo:s.request_no||'',
    returns:returnsBySale.get(s.id)||[],
    returnTotal:(returnsBySale.get(s.id)||[]).reduce((sum,r)=>sum+r.total,0),
    items:(await db.prepare('SELECT id,product_id AS pid,name,unit,qty,price,cost FROM sale_items WHERE sale_id=?').all(s.id))
      .map(i => ({...i, qty:frontQty(i.qty,i.unit),returned:frontQty(returnedQtyBySaleItem.get(i.id)||0,i.unit)}))
  })));
  const exps = await db.prepare('SELECT id,category AS cat,amount AS amt,note,created_at AS ts FROM expenses').all();
  const buys = (await db.prepare('SELECT id,no,supplier_name AS supplier,product_id AS pid,qty,unit,unit_cost AS unitCost,total,paid,created_at AS ts FROM purchases').all())
    .map(b => ({...b, qty:frontQty(b.qty,b.unit)}));
  const pays = await db.prepare(`SELECT id,no,kind AS kind,party_name AS party,party_name AS name,party_phone AS phone,
    amount AS amt,method,note,created_at AS ts FROM payments`).all();
  const orderRows = await db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  const orders = await Promise.all(orderRows.map(async o => ({
    id:o.id,no:o.no,ts:o.created_at,status:o.status,cust:{n:o.customer_name,p:o.customer_phone||'',a:o.customer_address||''},
    agentId:o.agent_id||'',agent:o.agent_name||'',saleNo:o.sale_no||'',disc:o.discount||0,
    items:(await db.prepare('SELECT product_id AS pid,name,unit,qty,price FROM order_items WHERE order_id=?').all(o.id))
      .map(i => ({...i, qty:frontQty(i.qty,i.unit)}))
  })));
  res.json({products,moves,sales,returns,exps,buys,pays,orders,
    seq:sales.length,seqB:buys.length,seqP:pays.length});
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/index.html', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/styles.css', (req, res) => res.sendFile(path.join(__dirname, 'styles.css')));
app.get('/script.js', (req, res) => res.sendFile(path.join(__dirname, 'script.js')));

async function start() {
  await initializeDatabase();
  await initializeAdmin();
  await initializeSessions();
  app.listen(Number(process.env.PORT || 3000), () => {
    console.log(`Shop Ledger running at http://localhost:${process.env.PORT || 3000}`);
  });
}

start().catch(async error => {
  console.error('Failed to start Shop Ledger:', error);
  await pool.end();
  process.exitCode = 1;
});
