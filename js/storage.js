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
      status: order.deliveryId === "pickup" ? "delivered" : "pending"
    });
    orders.push(saved);
    meta.nextInvoice++;
    write(KEY_ORDERS, orders);
    write(KEY_META, meta);
    return saved;
  }

  async function updateOrder(id, patch) {
    const orders = read(KEY_ORDERS, []);
    const o = orders.find(x => x.id === id);
    if (o) Object.assign(o, patch);
    write(KEY_ORDERS, orders);
    return o;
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
    return (saved || SHOP_CONFIG.products).map(p => Object.assign({ active: true }, p));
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
  function resetProducts() {
    try { localStorage.removeItem(KEY_PRODUCTS); } catch (e) {}
    delete mem[KEY_PRODUCTS];
  }

  return { getOrders, getOrder, addOrder, updateOrder, getBrand, saveBrand, resetBrand, resetDemo,
           getProducts, saveProduct, deleteProduct, resetProducts };
})();
