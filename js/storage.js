/* =====================================================================
   STORAGE — every save/load in the app goes through this one file.

   DEMO version: keeps data in the browser (localStorage).
   REAL CLIENT version: replace the inside of these functions with calls
   to Google Sheets / a database. The rest of the app does not change,
   because it only ever calls Store.something(...).

   All functions return Promises (async), so swapping in a network
   backend later needs no changes elsewhere.
   ===================================================================== */

window.Store = (function () {
  const KEY_ORDERS = "sib.orders";
  const KEY_META = "sib.meta";
  const KEY_BRAND = "sib.brand";

  // localStorage can be blocked (private mode etc.) — fall back to memory
  const mem = {};
  function read(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return key in mem ? mem[key] : fallback; }
  }
  function write(key, value) {
    mem[key] = value;
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* memory only */ }
  }

  // On first open (or a new day), load fresh sample orders so the demo looks alive
  // Bump DATA_VERSION when the order format changes, so old demo data is replaced
  const DATA_VERSION = 2;
  function ensureSeeded() {
    const meta = read(KEY_META, null);
    const today = U.dayKey(new Date());
    if (!meta || meta.seedDay !== today || meta.v !== DATA_VERSION) seed();
  }
  function seed() {
    const orders = SampleData.generate();
    write(KEY_ORDERS, orders);
    write(KEY_META, { seedDay: U.dayKey(new Date()), nextInvoice: 1001 + orders.length, v: DATA_VERSION });
  }

  async function getOrders() {
    ensureSeeded();
    return read(KEY_ORDERS, []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function getOrder(id) {
    return read(KEY_ORDERS, []).find(o => o.id === id) || null;
  }

  async function addOrder(order) {
    ensureSeeded();
    const orders = read(KEY_ORDERS, []);
    const meta = read(KEY_META, { nextInvoice: 1001, v: DATA_VERSION });
    const saved = Object.assign({}, order, {
      id: "o" + Date.now().toString(36),
      invoiceNo: getBrand().invoicePrefix + "-" + meta.nextInvoice,
      createdAt: new Date().toISOString(),
      status: order.deliveryId === "pickup" ? "delivered" : "pending",
      stockTaken: true // this order's items come out of stock (see syncOrderStock)
    });
    orders.push(saved);
    meta.nextInvoice++;
    write(KEY_ORDERS, orders);
    write(KEY_META, meta);
    syncOrderStock(null, saved);
    return saved;
  }

  // Any change to an order (edit, cancel, restore) also fixes the stock it takes
  async function updateOrder(id, patch) {
    const orders = read(KEY_ORDERS, []);
    const o = orders.find(x => x.id === id);
    if (!o) return null;
    const before = JSON.parse(JSON.stringify(o));
    Object.assign(o, patch);
    write(KEY_ORDERS, orders);
    syncOrderStock(before, o);
    return o;
  }

  /* What an order has taken out of stock, by product + size/colour.
     Cancelled orders take nothing. Orders without stockTaken (the demo's sample
     orders) never touched stock, so they are left out. */
  function takenBy(o) {
    const out = {};
    if (!o || !o.stockTaken || o.status === "cancelled") return out;
    o.items.forEach(it => {
      const key = U.stockKey(it.size, it.colour), id = it.productId + "::" + key;
      (out[id] = out[id] || { productId: it.productId, name: it.name, key, qty: 0 }).qty += it.qty;
    });
    return out;
  }
  // Compare an order before/after a change and move only the difference in or out of stock
  function syncOrderStock(before, after) {
    const was = takenBy(before), now = takenBy(after);
    const changes = Array.from(new Set(Object.keys(was).concat(Object.keys(now)))).map(id => {
      const x = now[id] || was[id];
      return { productId: x.productId, name: x.name, key: x.key, change: (was[id] ? was[id].qty : 0) - (now[id] ? now[id].qty : 0) };
    }).filter(c => c.change);
    if (!changes.length) return;
    const reason = !before ? "sale"
      : after.status === "cancelled" && before.status !== "cancelled" ? "cancel"
      : before.status === "cancelled" && after.status !== "cancelled" ? "restore" : "edit";
    changeStock(changes, reason, { orderId: after.id, invoiceNo: after.invoiceNo });
  }

  // Branding: config.js gives defaults, the Branding screen can override them
  function getBrand() {
    return Object.assign({}, SHOP_CONFIG.shop, read(KEY_BRAND, {}));
  }
  function saveBrand(patch) {
    write(KEY_BRAND, Object.assign(read(KEY_BRAND, {}), patch));
  }
  function resetBrand() {
    try { localStorage.removeItem(KEY_BRAND); } catch (e) {}
    delete mem[KEY_BRAND];
  }

  async function resetDemo() { seed(); }

  // Products: config.js gives the starting list; the owner can then add,
  // edit, hide or delete products from the Products screen.
  // (Kept synchronous like getBrand, because the screens read it while drawing.)
  const KEY_PRODUCTS = "sib.products";
  function getProducts() {
    const saved = read(KEY_PRODUCTS, null);
    // Products saved before cost prices existed pick up the cost from config.js
    const base = {};
    SHOP_CONFIG.products.forEach(p => { base[p.id] = p; });
    return (saved || SHOP_CONFIG.products).map(p => Object.assign({ active: true }, p,
      p.cost == null && base[p.id] && base[p.id].cost != null ? { cost: base[p.id].cost } : {}));
  }
  function saveProduct(p) {
    const list = getProducts();
    const i = list.findIndex(x => x.id === p.id);
    if (i >= 0) list[i] = p; else list.push(p);
    write(KEY_PRODUCTS, list);
    return p;
  }
  function deleteProduct(id) {
    write(KEY_PRODUCTS, getProducts().filter(p => p.id !== id));
  }
  // Going back to the sample products also brings back the sample stock
  function resetProducts() {
    [KEY_PRODUCTS, KEY_STOCK, KEY_STOCKLOG].forEach(k => {
      try { localStorage.removeItem(k); } catch (e) {}
      delete mem[k];
    });
  }

  /* ------------------------------------------------------------------
     STOCK (inventory): how many of each size/colour the shop has.
       sib.stock    = { productId: { "M|Blue": 4, "|Red": 2, "|": 10 } }   (keys: see U.stockKey)
       sib.stocklog = every change, oldest first:
                      { id, at, productId, name, key, change, after, reason, note, orderId, invoiceNo }
       reason: "opening" | "restock" | "adjust"            (set by the owner)
               "sale" | "edit" | "cancel" | "restore"       (made by orders, see syncOrderStock)
     Kept synchronous like getProducts, because screens read it while drawing.
     Deleting a product keeps its stock and history.
     ------------------------------------------------------------------ */
  const KEY_STOCK = "sib.stock", KEY_STOCKLOG = "sib.stocklog", LOG_MAX = 3000;

  function ensureStock() {
    if (read(KEY_STOCK, null)) return;
    const s = SampleData.stock(getProducts());
    write(KEY_STOCK, s.stock);
    write(KEY_STOCKLOG, s.log);
  }
  function getStock() { ensureStock(); return read(KEY_STOCK, {}); }
  function getProductStock(id) { return Object.assign({}, getStock()[id] || {}); }

  // Add or remove stock and log it. changes: [{ productId, name, key, change }]
  function changeStock(changes, reason, extra) {
    ensureStock();
    const stock = read(KEY_STOCK, {}), log = read(KEY_STOCKLOG, []);
    const at = new Date().toISOString(), stamp = Date.now().toString(36);
    changes.forEach((c, i) => {
      if (!c.change) return;
      const ps = stock[c.productId] || (stock[c.productId] = {});
      ps[c.key] = (ps[c.key] || 0) + c.change;
      log.push(Object.assign({ id: "s" + stamp + i, at, productId: c.productId, name: c.name, key: c.key,
                               change: c.change, after: ps[c.key], reason }, extra || {}));
    });
    if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
    write(KEY_STOCK, stock);
    write(KEY_STOCKLOG, log);
  }

  // Set a product's counts outright (product editor). Sizes/colours missing from `counts` are removed.
  function setProductStock(p, counts, reason, note) {
    const old = getProductStock(p.id);
    const keys = Array.from(new Set(Object.keys(old).concat(Object.keys(counts))));
    changeStock(keys.map(key => ({ productId: p.id, name: p.name, key, change: (counts[key] || 0) - (old[key] || 0) })),
                reason, note ? { note } : null);
    const stock = read(KEY_STOCK, {});
    stock[p.id] = Object.assign({}, counts);
    write(KEY_STOCK, stock);
  }

  function getStockLog(productId) {
    const log = read(KEY_STOCKLOG, []);
    return productId ? log.filter(e => e.productId === productId) : log;
  }

  return { getOrders, getOrder, addOrder, updateOrder, getBrand, saveBrand, resetBrand, resetDemo,
           getProducts, saveProduct, deleteProduct, resetProducts,
           getStock, getProductStock, changeStock, setProductStock, getStockLog };
})();
