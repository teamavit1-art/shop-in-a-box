/* =====================================================================
   APP — screens, navigation and interactions.
   Screens:  #/dashboard  #/new  #/edit/<id>  #/orders  #/invoice/<id>  #/report  #/settings
   ===================================================================== */

(function () {
  const C = window.SHOP_CONFIG;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const viewEl = $("#view");

  // In-memory UI state (not saved)
  const state = {
    cart: [],                 // order lines: { productId, sku, name, price, size, colour, qty }
    picker: null,             // product id whose size/colour picker is open
    pick: {},                 // { size, colour } chosen in the open picker
    draft: freshDraft(),      // customer / delivery / payment fields
    editingId: null,          // set when editing an existing order
    editTaken: [],            // items the order being edited already took out of stock
    productQuery: "",
    pmQuery: "",              // search on the Products screen
    pd: null,                 // product being added/edited
    orderQuery: "",
    orderFilter: "all",
    reportDay: U.dayKey(new Date()),
    invQuery: "",             // search on the Inventory screen
    invFilter: "all",         // all | low | out
    invOpen: null,            // product id whose stock grid is open on the Inventory screen
    rs: null,                 // restock form being filled in
    rsQuery: "",              // search on the "pick a product to restock" list
    histFilter: "all",        // Stock history: all | sale | restock | adjust | order
    histLimit: 120,           // rows shown before "Show more"
    histFor: null             // product whose history is shown (null = whole shop)
  };
  function freshDraft() {
    // paid: null means "automatic" (COD = nothing paid yet, other methods = paid in full)
    return { name: "", phone: "", city: "", channel: "Instagram", deliveryId: "colombo", paymentId: "cod", discount: 0, paid: null, notes: "" };
  }
  function resetOrderForm() {
    state.cart = []; state.picker = null; state.pick = {}; state.draft = freshDraft(); state.editingId = null; state.editTaken = []; state.productQuery = "";
  }

  const NAV = [
    { route: "dashboard", label: "Home", icon: "home" },
    { route: "new", label: "New order", short: "New", icon: "plus", cta: true },
    { route: "orders", label: "Orders", icon: "list" },
    { route: "report", label: "Daily report", short: "Report", icon: "chart" },
    { route: "products", label: "Products", icon: "bag" },
    { route: "inventory", label: "Inventory", icon: "box" },
    { route: "settings", label: "Branding", icon: "palette" }
  ];
  // The phone's bottom bar has room for 5: "Shop" opens Products, Inventory and Branding (tabs at the top)
  const BOTTOM_NAV = [NAV[0], NAV[1], NAV[2], NAV[3], { route: "products", label: "Shop", icon: "bag", group: ["products", "inventory", "settings"] }];

  /* ------------------------------------------------------------------
     BRANDING — applies the shop's name, logo and colour everywhere
     ------------------------------------------------------------------ */
  function inkFor(hex) {
    const [r, g, b] = U.hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#16161d" : "#ffffff";
  }
  function logoHTML(brand) {
    return '<div class="logo">' + (brand.logo ? '<img src="' + U.esc(brand.logo) + '" alt="">' : U.esc(U.initials(brand.name || "Shop"))) + "</div>";
  }
  function applyBrand() {
    const b = Store.getBrand();
    const root = document.documentElement.style;
    root.setProperty("--accent", b.accent);
    root.setProperty("--accent-ink", inkFor(b.accent));
    $('meta[name="theme-color"]').setAttribute("content", b.accent);
    document.title = b.name + " · Shop in a Box";
    $("#brand-side").innerHTML = logoHTML(b) + '<div><div class="brand-name">' + U.esc(b.name) + '</div><div class="brand-tag">' + U.esc(b.tagline) + "</div></div>";
    $("#brand-top").innerHTML = logoHTML(b) + '<div class="brand-name">' + U.esc(b.name) + "</div>";
  }

  function renderNav(active) {
    $("#side-nav").innerHTML = NAV.map(n =>
      '<a class="nav-item' + (n.route === active ? " active" : "") + '" href="#/' + n.route + '">' + Icon(n.icon) + n.label +
      (n.cta ? '<span class="nav-cta">' + Icon("plus", 14) + "</span>" : "") + "</a>").join("");
    $("#bottom-nav").innerHTML = BOTTOM_NAV.map(n =>
      '<a class="bn-item' + (n.route === active || (n.group && n.group.includes(active)) ? " active" : "") + '" href="#/' + n.route + '">' +
      (n.cta ? '<span class="bn-plus">' + Icon("plus", 24) + "</span>" : Icon(n.icon, 22) + "<span>" + (n.short || n.label) + "</span>") + "</a>").join("");
  }

  /* ------------------------------------------------------------------
     ROUTER
     ------------------------------------------------------------------ */
  async function route() {
    const hash = location.hash.replace(/^#\/?/, "") || "dashboard";
    const [path, query] = hash.split("?");
    const [name, id] = path.split("/");
    const params = new URLSearchParams(query || "");
    const views = { dashboard: viewDashboard, new: viewNew, edit: viewEdit, orders: viewOrders, invoice: viewInvoice, report: viewReport,
                    products: viewProducts, product: viewProductEdit, inventory: viewInventory, restock: viewRestock, history: viewHistory, settings: viewSettings };
    const fn = views[name] || viewDashboard;
    const navFor = { invoice: "orders", edit: "orders", product: "products", restock: "inventory", history: "inventory" };

    renderNav(navFor[name] || (views[name] ? name : "dashboard"));
    await fn(id, params);
    viewEl.classList.remove("enter"); void viewEl.offsetWidth; viewEl.classList.add("enter");
    window.scrollTo({ top: 0 });
    animateCounts();
  }

  /* ------------------------------------------------------------------
     NUMBERS — stats for a list of orders (cancelled orders don't count)
     ------------------------------------------------------------------ */
  function stats(list) {
    const active = list.filter(o => o.status !== "cancelled");
    let sales = 0, items = 0, toCollect = 0, toDispatch = 0;
    const prod = {}, pay = {}, chan = {}, sizes = {};
    for (const o of active) {
      const t = U.totals(o);
      sales += t.total; items += t.itemCount;
      for (const it of o.items) {
        const p = prod[it.productId] || (prod[it.productId] = { name: it.name, qty: 0, revenue: 0 });
        p.qty += it.qty; p.revenue += it.price * it.qty;
        if (it.size) sizes[it.size] = (sizes[it.size] || 0) + it.qty;
      }
      const py = pay[o.paymentId] || (pay[o.paymentId] = { amount: 0, count: 0 });
      py.amount += t.total; py.count++;
      const ch = chan[o.channel] || (chan[o.channel] = { amount: 0, count: 0 });
      ch.amount += t.total; ch.count++;
      if (o.status !== "delivered") toCollect += t.balance;
      if (o.status === "pending") toDispatch++;
    }
    const best = Object.values(prod).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
    const sizeList = Object.keys(sizes).map(s => ({ size: s, qty: sizes[s] })).sort((a, b) => b.qty - a.qty);
    return { sales, count: active.length, items, avg: active.length ? sales / active.length : 0, best, pay, chan,
             toCollect, toDispatch, sizes: sizeList, cancelled: list.length - active.length };
  }
  const onDay = (orders, key) => orders.filter(o => U.dayKey(o.createdAt) === key);

  // Compare a day with the day before. For TODAY, compare with yesterday up to the same time (fair comparison).
  function previousFor(orders, key) {
    const prevKey = U.dayKey(U.addDays(U.fromDayKey(key), -1));
    let prev = onDay(orders, prevKey);
    const isToday = key === U.dayKey(new Date());
    if (isToday) {
      const now = new Date(), cutoff = now.getHours() * 60 + now.getMinutes();
      prev = prev.filter(o => { const d = new Date(o.createdAt); return d.getHours() * 60 + d.getMinutes() <= cutoff; });
    }
    return { list: prev, label: isToday ? "vs this time yesterday" : "vs previous day" };
  }
  function deltaHTML(now, before, label) {
    if (!before) return '<span class="muted">First sales of the day</span>';
    const pct = Math.round(((now - before) / before) * 100);
    const up = pct >= 0;
    return '<span class="delta ' + (up ? "up" : "down") + '">' + (up ? "▲ " : "▼ ") + Math.abs(pct) + "%</span> " + label;
  }

  // Count-up animation for big numbers
  function animateCounts() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $$("[data-count]").forEach(el => {
      const target = Number(el.dataset.count), fmt = el.dataset.fmt;
      const show = v => { el.textContent = fmt === "money" ? U.money(v) : Math.round(v).toLocaleString("en-US"); };
      if (reduce) return show(target);
      const start = performance.now(), dur = 900;
      (function tick(t) {
        const p = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - p, 3);
        show(target * e);
        if (p < 1) requestAnimationFrame(tick);
      })(start);
    });
  }
  const countMoney = n => '<span class="num" data-count="' + Math.round(n) + '" data-fmt="money">' + U.money(n) + "</span>";
  const countInt = n => '<span class="num" data-count="' + n + '">' + n + "</span>";

  function itemLabel(it) { const v = U.variant(it); return it.name + (v ? " (" + v + ")" : ""); }

  function orderRow(o) {
    const t = U.totals(o);
    const what = o.items.length === 1 ? itemLabel(o.items[0]) + (o.items[0].qty > 1 ? " ×" + o.items[0].qty : "") : t.itemCount + " items";
    return '<li><a class="order-row' + (o.status === "cancelled" ? " is-cancelled" : "") + '" href="#/invoice/' + o.id + '">' +
      '<div class="avatar">' + U.esc(U.initials(o.customer.name)) + "</div>" +
      '<div class="order-main"><div class="order-name">' + U.esc(o.customer.name) + '</div><div class="order-meta">' +
      U.esc(o.invoiceNo) + " · " + U.esc(what) + " · " + U.time(o.createdAt) + "</div></div>" +
      '<div class="order-right"><div class="order-amt num">' + U.money(t.total) + "</div>" +
      '<span class="badge ' + o.status + '">' + o.status + "</span></div></a></li>";
  }

  function rankList(best, limit) {
    if (!best.length) return '<div class="empty">No sales yet</div>';
    const top = best.slice(0, limit), max = top[0].qty;
    return '<ol class="rank-list">' + top.map((p, i) =>
      '<li class="rank"><span class="rank-n">' + (i + 1) + '</span><span class="rank-name">' + U.esc(p.name) +
      '</span><span class="rank-qty"><b>' + p.qty + "</b> sold</span>" +
      '<div class="rank-bar"><span style="width:' + Math.max(6, (p.qty / max) * 100) + "%;animation-delay:" + (i * 0.07) + 's"></span></div></li>').join("") + "</ol>";
  }

  /* ------------------------------------------------------------------
     SCREEN: DASHBOARD
     ------------------------------------------------------------------ */
  async function viewDashboard() {
    const orders = await Store.getOrders();
    const todayKey = U.dayKey(new Date());
    const today = stats(onDay(orders, todayKey));
    const prev = previousFor(orders, todayKey);
    const prevStats = stats(prev.list);

    const open = orders.filter(o => o.status === "pending" || o.status === "dispatched");
    const pending = open.filter(o => o.status === "pending").length;

    // Last 7 days of sales for the chart
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = U.addDays(new Date(), -i), k = U.dayKey(d);
      days.push({ key: k, label: i === 0 ? "Today" : U.weekday(d), sales: stats(onDay(orders, k)).sales, today: i === 0 });
    }
    const max = Math.max(...days.map(d => d.sales), 1);
    const weekList = orders.filter(o => new Date(o.createdAt) >= U.addDays(U.fromDayKey(todayKey), -6));
    const week = stats(weekList);

    const h = new Date().getHours();
    const greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";

    viewEl.innerHTML =
      '<div class="page-head"><div><h1>' + greet + '</h1><div class="sub">' + U.dateLong(new Date()) + " · here's your shop today</div></div>" +
      '<div class="head-actions"><a class="btn btn-hide-m" href="#/report">' + Icon("chart", 18) + "Today's report</a>" +
      '<a class="btn btn-primary" href="#/new">' + Icon("plus", 18) + "New order</a></div></div>" +

      '<div class="grid kpis">' +
        '<div class="card kpi kpi--hero"><div class="kpi-label">' + Icon("trend", 16) + "Today's sales</div>" +
        '<div class="kpi-value">' + countMoney(today.sales) + '</div><div class="kpi-foot">' + deltaHTML(today.sales, prevStats.sales, prev.label) + "</div></div>" +
        '<div class="card kpi"><div class="kpi-label">' + Icon("receipt", 16) + 'Orders today</div><div class="kpi-value">' + countInt(today.count) +
        '</div><div class="kpi-foot">Avg. ' + U.money(today.avg) + " per order</div></div>" +
        '<div class="card kpi"><div class="kpi-label">' + Icon("bag", 16) + 'Items sold</div><div class="kpi-value">' + countInt(today.items) +
        '</div><div class="kpi-foot">' + (today.sizes[0] ? "Top size: " + U.esc(today.sizes[0].size) : today.best[0] ? "Top: " + U.esc(today.best[0].name) : "—") + "</div></div>" +
        '<div class="card kpi"><div class="kpi-label">' + Icon("truck", 16) + 'To deliver</div><div class="kpi-value">' + countInt(open.length) +
        '</div><div class="kpi-foot">' + pending + " to pack · " + (open.length - pending) + " on the way</div></div>" +
      "</div>" +

      '<div class="grid split">' +
        '<div class="card"><div class="card-head"><h2>Sales, last 7 days</h2><span class="hint">' + U.money(week.sales) + " total</span></div>" +
        '<div class="chart"><div class="bars">' + days.map((d, i) =>
          '<div class="bar-col"><div class="bar' + (d.today ? " today" : "") + '" style="height:' + Math.max(3, (d.sales / max) * 100) + "%;animation-delay:" + (i * 0.05) + 's">' +
          '<span class="bar-val">' + U.compact(d.sales) + '</span></div><span class="bar-day' + (d.today ? " today" : "") + '">' + d.label + "</span></div>").join("") +
        "</div></div></div>" +
        '<div class="card"><div class="card-head"><h2>Best sellers</h2><span class="hint">This week</span></div>' + rankList(week.best, 5) + "</div>" +
      "</div>" +

      '<div class="card"><div class="card-head"><h2>Latest orders</h2><a href="#/orders">View all</a></div>' +
      '<ul class="order-list">' + orders.slice(0, 6).map(orderRow).join("") + "</ul></div>";
  }

  /* ------------------------------------------------------------------
     SCREEN: NEW ORDER  /  EDIT ORDER  (same form)
     ------------------------------------------------------------------ */
  const productById = id => Store.getProducts().find(p => p.id === id);
  const hasOptions = p => !!((p.sizes && p.sizes.length) || (p.colours && p.colours.length));
  const productCode = p => (p.sku || "").split("-")[0] || U.initials(p.name);

  function addLine(p, size, colour) {
    const line = state.cart.find(l => l.productId === p.id && l.size === size && l.colour === colour);
    if (line) line.qty++;
    // cost is saved with the line, so later cost changes don't rewrite past profit
    else state.cart.push({ productId: p.id, sku: p.sku, name: p.name, price: p.price, cost: p.cost, size, colour, qty: 1 });
  }

  /* How many of one size/colour are still free while this order is being made:
     stock, minus what's in the cart, plus what this order already took (when editing). */
  function freeStock(productId, key, stock) {
    const have = ((stock || Store.getStock())[productId] || {})[key] || 0;
    const qtyIn = items => items.filter(l => l.productId === productId && U.stockKey(l.size, l.colour) === key).reduce((s, l) => s + l.qty, 0);
    return have + qtyIn(state.editTaken) - qtyIn(state.cart);
  }
  // After adding something: warn if there wasn't enough in stock
  function warnIfShort(p, size, colour) {
    const left = freeStock(p.id, U.stockKey(size, colour));
    if (left < 0) toast("Not enough " + p.name + (U.variant({ size, colour }) ? " (" + U.variant({ size, colour }) + ")" : "") + " in stock. You can still save the order.", true);
  }

  // Turn the form into an order object (and work out the "paid now" amount)
  function draftOrder() {
    const d = state.draft, del = C.delivery.find(x => x.id === d.deliveryId);
    const o = {
      customer: { name: d.name.trim(), phone: d.phone.trim(), city: d.city.trim() },
      channel: d.channel, items: state.cart.map(l => Object.assign({}, l)), discount: Math.max(0, Number(d.discount) || 0),
      deliveryId: d.deliveryId, deliveryFee: del ? del.fee : 0, paymentId: d.paymentId, notes: d.notes.trim()
    };
    const total = U.totals(Object.assign({}, o, { paid: 0 })).total;
    const auto = d.paymentId === "cod" ? 0 : total;
    o.paid = Math.min(total, d.paid == null ? auto : d.paid);
    return o;
  }

  async function viewNew() {
    if (state.editingId) resetOrderForm();
    renderOrderForm(null);
  }

  async function viewEdit(id) {
    const o = await Store.getOrder(id);
    if (!o) { viewEl.innerHTML = '<div class="empty">Order not found. <a href="#/orders">Back to orders</a></div>'; return; }
    if (state.editingId !== id) {
      state.editingId = id;
      state.cart = o.items.map(it => Object.assign({}, it));
      state.editTaken = o.stockTaken && o.status !== "cancelled" ? o.items.map(it => Object.assign({}, it)) : [];
      state.picker = null; state.pick = {}; state.productQuery = "";
      state.draft = { name: o.customer.name, phone: o.customer.phone, city: o.customer.city, channel: o.channel, deliveryId: o.deliveryId,
                      paymentId: o.paymentId, discount: o.discount || 0, paid: U.totals(o).paid, notes: o.notes || "" };
    }
    renderOrderForm(o);
  }

  function renderOrderForm(editing) {
    const d = state.draft;
    const seg = (key, options) => '<div class="seg" data-seg="' + key + '">' + options.map(o =>
      '<button type="button" data-val="' + o.id + '" class="' + (d[key] === o.id ? "active" : "") + '">' + U.esc(o.label) + (o.sub ? "<small>" + o.sub + "</small>" : "") + "</button>").join("") + "</div>";

    viewEl.innerHTML =
      (editing ? '<a class="back-link" href="#/invoice/' + editing.id + '">' + Icon("back", 16) + "Back to invoice</a>" : "") +
      '<div class="page-head"><div><h1>' + (editing ? "Edit order " + U.esc(editing.invoiceNo) : "New order") + '</h1><div class="sub">' +
      (editing ? "Change sizes, items or customer details. The invoice number stays the same." : "Pick items, add the customer, done. The invoice is made for you.") + "</div></div>" +
      (editing ? "" : '<div class="head-actions"><button class="btn btn-sm" data-action="quick-fill">' + Icon("refresh", 16) + "Fill sample customer</button></div>") + "</div>" +

      '<div class="order-layout order-page"><div>' +
        '<div class="card card-pad"><div class="section-title"><span class="step-n">1</span>Products' +
          '<a class="title-link" href="#/products">Manage products</a></div>' +
          '<div class="search" style="margin-bottom:12px">' + Icon("search", 18) + '<input id="p-search" placeholder="Search products…" value="' + U.esc(state.productQuery) + '"></div>' +
          '<div class="products" id="products"></div></div>' +

        '<div class="card card-pad"><div class="section-title"><span class="step-n">2</span>Customer</div><div class="form-grid">' +
          '<div class="field"><label for="f-name">Customer name</label><input class="input" id="f-name" data-field="name" autocomplete="off" placeholder="e.g. Nadeesha Perera" value="' + U.esc(d.name) + '"></div>' +
          '<div class="field"><label for="f-phone">Phone / WhatsApp</label><input class="input" id="f-phone" data-field="phone" inputmode="tel" autocomplete="off" placeholder="07X XXX XXXX" value="' + U.esc(d.phone) + '"></div>' +
          '<div class="field full"><label for="f-city">Delivery address / city</label><input class="input" id="f-city" data-field="city" autocomplete="off" placeholder="e.g. 12/3 Lake Rd, Kandy" value="' + U.esc(d.city) + '"></div>' +
          '<div class="field full"><label>Order came from</label>' + seg("channel", C.channels.map(c => ({ id: c, label: c }))) + "</div>" +
        "</div></div>" +

        '<div class="card card-pad"><div class="section-title"><span class="step-n">3</span>Delivery & payment</div><div class="form-grid">' +
          '<div class="field full"><label>Delivery</label>' + seg("deliveryId", C.delivery.map(x => ({ id: x.id, label: x.label.replace("Courier — ", ""), sub: x.fee ? U.money(x.fee) : "Free" }))) + "</div>" +
          '<div class="field full"><label>Payment</label>' + seg("paymentId", C.payments) +
          '<div class="field-hint">Customer paid only part now? Enter the advance in <b>Paid now</b> in the summary.</div></div>' +
          '<div class="field full"><label for="f-notes">Note on invoice (optional)</label><textarea class="input" id="f-notes" data-field="notes" placeholder="e.g. Gift wrap, deliver after 5pm">' + U.esc(d.notes) + "</textarea></div>" +
        "</div></div>" +
      "</div>" +

      '<div class="card summary"><div class="card-head"><h2>Order summary</h2><span class="hint" id="sum-count"></span></div>' +
        '<div class="sum-lines" id="sum-lines"></div>' +
        '<div class="sum-totals" id="sum-totals"></div>' +
        '<div class="sum-foot"><button class="btn btn-primary btn-lg btn-block" data-action="save-order">' + Icon(editing ? "check" : "receipt", 19) +
        (editing ? "Save changes" : "Create order & invoice") + "</button></div>" +
      "</div></div>" +

      '<div class="mobile-bar"><div><div class="mb-total num" id="mb-total"></div><div class="mb-sub" id="mb-sub"></div></div>' +
      '<button class="btn btn-primary" data-action="save-order">' + Icon(editing ? "check" : "receipt", 18) + (editing ? "Save changes" : "Create invoice") + "</button></div>";

    renderProducts();
    renderSummary();
  }

  function colourDot(name) {
    const hex = (C.colourHex || {})[name] || "#c8c8d0";
    return '<span class="cdot" style="background:' + hex + '"></span>';
  }

  function renderProducts() {
    const q = state.productQuery.toLowerCase();
    const list = Store.getProducts().filter(p => p.active !== false).filter(p => !q || (p.name + " " + p.sku + " " + p.category + " " + (p.colours || []).join(" ")).toLowerCase().includes(q));
    const stock = Store.getStock();
    $("#products").innerHTML = list.length ? list.map(p => {
      const inCart = state.cart.filter(l => l.productId === p.id).reduce((s, l) => s + l.qty, 0);
      const hint = p.sizes && p.sizes.length ? p.sizes.join(" · ") : p.colours && p.colours.length ? p.colours.length + " colours" : "";
      const open = state.picker === p.id;
      const sizes = p.sizes && p.sizes.length ? p.sizes : null, colours = p.colours && p.colours.length ? p.colours : null;
      // Free stock for any choice; leaving size or colour out adds up all of them
      const free = (size, colour) => U.variants(p)
        .filter(v => (size == null || v.size === size) && (colour == null || v.colour === colour))
        .reduce((s, v) => s + freeStock(p.id, v.key, stock), 0);
      const left = free(), limit = U.lowLimit(p);
      const stockTag = left <= 0 ? '<span class="stock-tag out">Sold out</span>'
        : '<span class="stock-tag' + (left <= limit ? " low" : "") + '">' + left + " left</span>";
      let html = '<div class="product' + (inCart ? " in-cart" : "") + (open ? " picking" : "") + (left <= 0 && !inCart ? " sold-out" : "") + '">' +
        '<div class="product-top"><div class="swatch">' + U.esc(productCode(p)) + '</div><div style="min-width:0"><div class="product-name">' + U.esc(p.name) +
        '</div><div class="product-price num">' + U.money(p.price) + (hint ? ' <span class="p-hint">· ' + U.esc(hint) + "</span>" : "") +
        "</div><div>" + stockTag + (inCart ? ' <span class="in-count">' + inCart + " added</span>" : "") + "</div></div></div>" +
        (open ? "" : '<button class="add-btn" data-add="' + p.id + '">' + Icon("plus", 15) + "Add</button>");
      if (open) {
        const s = state.pick;
        const ready = (!sizes || s.size) && (!colours || s.colour);
        // A chip's count follows the other choice once it's made (e.g. pick Blue -> sizes show Blue stock)
        const chipCount = n => '<small class="ck' + (n <= 0 ? " out" : n <= limit ? " low" : "") + '">' + (n <= 0 ? "0" : n) + "</small>";
        const sizeN = z => free(z, colours ? (s.colour || null) : undefined);
        const colourN = c => free(sizes ? (s.size || null) : undefined, c);
        const chosenLeft = ready ? free(sizes ? s.size : undefined, colours ? s.colour : undefined) : 1;
        html += '<div class="picker">' +
          (sizes ? '<div class="pk-label">Size</div><div class="pk-chips">' + sizes.map(z => { const n = sizeN(z);
            return '<button class="chip chip-sm' + (s.size === z ? " active" : "") + (n <= 0 ? " chip-out" : "") + '" data-pick-size="' + U.esc(z) + '">' + U.esc(z) + chipCount(n) + "</button>"; }).join("") + "</div>" : "") +
          (colours ? '<div class="pk-label">Colour</div><div class="pk-chips">' + colours.map(c => { const n = colourN(c);
            return '<button class="chip chip-sm' + (s.colour === c ? " active" : "") + (n <= 0 ? " chip-out" : "") + '" data-pick-colour="' + U.esc(c) + '">' + colourDot(c) + U.esc(c) + chipCount(n) + "</button>"; }).join("") + "</div>" : "") +
          (chosenLeft <= 0 ? '<div class="pk-warn">' + Icon("box", 16) + "Sold out. You can still add it, and stock will go below zero until you restock.</div>" : "") +
          '<div class="pk-actions"><button class="btn btn-sm" data-action="picker-close">Cancel</button>' +
          '<button class="btn btn-sm btn-primary" data-action="picker-add"' + (ready ? "" : " disabled") + ">" + Icon("plus", 15) + "Add to order</button></div></div>";
      }
      return html + "</div>";
    }).join("") : '<div class="empty" style="grid-column:1/-1">No products match “' + U.esc(state.productQuery) + "”</div>";
  }

  function renderSummary() {
    const o = draftOrder(), t = U.totals(o);
    $("#sum-count").textContent = t.itemCount ? t.itemCount + (t.itemCount === 1 ? " item" : " items") : "";
    const stock = Store.getStock();
    $("#sum-lines").innerHTML = state.cart.length
      ? state.cart.map((l, i) => {
          const v = U.variant(l), short = freeStock(l.productId, U.stockKey(l.size, l.colour), stock) < 0;
          return '<div class="sum-line"><div class="sl-main"><div class="sl-name">' + U.esc(l.name) + '</div><div class="sl-var">' +
            (l.colour ? colourDot(l.colour) : "") + U.esc(v ? v + " · " : "") + U.money(l.price) +
            (short ? ' <span class="sl-warn">· not enough in stock</span>' : "") + "</div></div>" +
            '<div class="stepper"><button class="icon-btn" data-line-dec="' + i + '" aria-label="Remove one">' + Icon("minus", 15) + '</button><span class="qty">' + l.qty +
            '</span><button class="icon-btn" data-line-inc="' + i + '" aria-label="Add one">' + Icon("plus", 15) + "</button></div></div>";
        }).join("")
      : '<div class="sum-empty">No items yet — tap “Add” on a product.</div>';

    const amtInput = (id, val) => '<span class="inline-input"><input class="input num" id="' + id + '" inputmode="numeric" value="' + (val || "") + '" placeholder="0"></span>';
    $("#sum-totals").innerHTML =
      '<div class="sum-row"><span>Subtotal</span><span class="num">' + U.money(t.subtotal) + "</span></div>" +
      '<div class="sum-row"><span>Discount</span>' + amtInput("f-discount", state.draft.discount) + "</div>" +
      '<div class="sum-row"><span>Delivery</span><span class="num">' + (t.delivery ? U.money(t.delivery) : "Free") + "</span></div>" +
      (C.tax.enabled ? '<div class="sum-row"><span>' + C.tax.label + '</span><span class="num">' + U.money(t.tax) + "</span></div>" : "") +
      '<div class="sum-row total"><span>Total</span><span class="num">' + U.money(t.total) + "</span></div>" +
      '<div class="sum-row paid-row"><span>Paid now</span>' + amtInput("f-paid", t.paid) + "</div>" +
      (t.balance > 0 && t.itemCount ? '<div class="sum-row balance"><span>Balance due' + (o.paymentId === "cod" ? " on delivery" : "") +
        '</span><span class="num">' + U.money(t.balance) + "</span></div>" : "");
    $("#mb-total").textContent = U.money(t.total);
    $("#mb-sub").textContent = !t.itemCount ? "No items yet" : t.balance > 0 ? "Balance due " + U.money(t.balance) : "Paid in full · " + U.paymentLabel(o.paymentId);
  }

  async function saveOrder() {
    const o = draftOrder();
    const missing = [];
    if (!o.items.length) missing.push("at least one product");
    if (!o.customer.name) { missing.push("customer name"); $("#f-name").classList.add("invalid"); }
    if (!o.customer.phone) { missing.push("phone number"); $("#f-phone").classList.add("invalid"); }
    if (missing.length) { toast("Please add " + missing.join(", "), true); return; }
    if (!o.customer.city) o.customer.city = o.deliveryId === "pickup" ? "Store pickup" : "—";

    if (state.editingId) {
      const id = state.editingId;
      await Store.updateOrder(id, o);
      resetOrderForm();
      location.hash = "#/invoice/" + id + "?saved=1";
    } else {
      const saved = await Store.addOrder(o);
      resetOrderForm();
      location.hash = "#/invoice/" + saved.id + "?new=1";
    }
  }

  /* ------------------------------------------------------------------
     SCREEN: ORDERS
     ------------------------------------------------------------------ */
  async function viewOrders() {
    viewEl.innerHTML =
      '<div class="page-head"><div><h1>Orders</h1><div class="sub">Every order and invoice in one place.</div></div>' +
      '<div class="head-actions"><a class="btn btn-primary" href="#/new">' + Icon("plus", 18) + "New order</a></div></div>" +
      '<div class="card"><div class="toolbar"><label class="search">' + Icon("search", 18) +
      '<input id="o-search" placeholder="Search name, phone, invoice or city…" value="' + U.esc(state.orderQuery) + '"></label>' +
      '<div class="chips" id="o-chips"></div></div><div id="o-list"></div></div>';
    await renderOrderList();
  }

  async function renderOrderList() {
    const orders = await Store.getOrders();
    const q = state.orderQuery.toLowerCase().trim();
    const searched = orders.filter(o => !q || [o.customer.name, o.customer.phone, o.customer.city, o.invoiceNo].join(" ").toLowerCase().includes(q));
    const counts = { all: searched.length, pending: 0, dispatched: 0, delivered: 0, cancelled: 0 };
    searched.forEach(o => counts[o.status]++);
    $("#o-chips").innerHTML = ["all", "pending", "dispatched", "delivered", "cancelled"].filter(f => f !== "cancelled" || counts.cancelled).map(f =>
      '<button class="chip' + (state.orderFilter === f ? " active" : "") + '" data-filter="' + f + '">' + (f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)) +
      '<span class="count">' + counts[f] + "</span></button>").join("");

    const list = searched.filter(o => state.orderFilter === "all" || o.status === state.orderFilter);
    if (!list.length) { $("#o-list").innerHTML = '<div class="empty">' + Icon("search", 28) + "No orders match.</div>"; return; }

    // Group by day, show at most 80 rows for speed
    let html = "", lastDay = "";
    list.slice(0, 80).forEach(o => {
      const k = U.dayKey(o.createdAt);
      if (k !== lastDay) {
        if (lastDay) html += "</ul>";
        const s = stats(onDay(list, k));
        html += '<div class="list-group-title">' + U.relDay(o.createdAt) + " · " + s.count + " orders · " + U.money(s.sales) + '</div><ul class="order-list">';
        lastDay = k;
      }
      html += orderRow(o);
    });
    $("#o-list").innerHTML = html + "</ul>";
  }

  /* ------------------------------------------------------------------
     SCREEN: INVOICE
     ------------------------------------------------------------------ */
  function paymentStatus(o) {
    const t = U.totals(o);
    if (o.status === "cancelled") return { text: "Cancelled", color: "var(--red)" };
    if (t.balance <= 0) return { text: "Paid in full", color: "var(--green)" };
    if (t.paid > 0) return { text: "Balance due " + U.money(t.balance), color: "var(--amber)" };
    return { text: o.paymentId === "cod" ? "Due on delivery" : "Payment pending", color: "var(--amber)" };
  }

  function invoiceHTML(o, brand) {
    const t = U.totals(o), ps = paymentStatus(o);
    return '<div class="paper">' + (o.status === "cancelled" ? '<div class="stamp">Cancelled</div>' : "") +
      '<div class="inv-top"><div class="inv-shop">' + logoHTML(brand) + '<div><div class="inv-shop-name">' + U.esc(brand.name) +
      '</div><div class="inv-shop-meta">' + U.esc(brand.address) + "<br>" + U.esc(brand.phone) + " · " + U.esc(brand.email) + "</div></div></div>" +
      '<div class="inv-title"><h2>INVOICE</h2><div class="num">' + U.esc(o.invoiceNo) + "</div></div></div>" +

      '<div class="inv-info">' +
        '<div><div class="lbl">Billed to</div><div class="val">' + U.esc(o.customer.name) + "<small>" + U.esc(o.customer.phone) + "</small><small>" + U.esc(o.customer.city) + "</small></div></div>" +
        '<div><div class="lbl">Date</div><div class="val">' + U.date(o.createdAt) + "<small>" + U.time(o.createdAt) + "</small></div></div>" +
        '<div><div class="lbl">Payment</div><div class="val">' + U.esc(U.paymentLabel(o.paymentId)) + '<small style="color:' + ps.color + ';font-weight:600">' + ps.text + "</small></div></div>" +
      "</div>" +

      '<table class="inv-table"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>' +
      o.items.map(it => "<tr><td>" + U.esc(it.name) + '<div class="sku">' + U.esc(it.sku) + (U.variant(it) ? ' · <b>' + U.esc(U.variant(it)) + "</b>" : "") +
        '</div></td><td class="r num">' + it.qty + '</td><td class="r num">' + U.money(it.price, true) + '</td><td class="r num">' + U.money(it.price * it.qty, true) + "</td></tr>").join("") +
      "</tbody></table>" +

      '<div class="inv-totals">' +
        '<div class="sum-row"><span>Subtotal</span><span class="num">' + U.money(t.subtotal, true) + "</span></div>" +
        (t.discount ? '<div class="sum-row"><span>Discount</span><span class="num">− ' + U.money(t.discount, true) + "</span></div>" : "") +
        '<div class="sum-row"><span>Delivery</span><span class="num">' + U.money(t.delivery, true) + "</span></div>" +
        (C.tax.enabled ? '<div class="sum-row"><span>' + C.tax.label + " (" + Math.round(C.tax.rate * 100) + '%)</span><span class="num">' + U.money(t.tax, true) + "</span></div>" : "") +
        '<div class="grand"><span>Total</span><span class="num">' + U.money(t.total, true) + "</span></div>" +
        (t.balance > 0 && o.status !== "cancelled"
          ? (t.paid > 0 ? '<div class="sum-row" style="margin-top:8px"><span>Paid (advance)</span><span class="num">− ' + U.money(t.paid, true) + "</span></div>" : "") +
            '<div class="sum-row balance-due"><span>Balance due' + (o.paymentId === "cod" ? " on delivery" : "") + '</span><span class="num">' + U.money(t.balance, true) + "</span></div>"
          : "") +
      "</div>" +
      (o.notes ? '<div style="margin-top:18px;font-size:12.5px"><b>Note:</b> ' + U.esc(o.notes) + "</div>" : "") +
      '<div class="inv-foot"><div><div class="inv-thanks">Thank you for shopping with ' + U.esc(brand.name) + "!</div>Questions? WhatsApp us on " + U.esc(brand.phone) + "</div>" +
      "<div>" + U.esc(brand.poweredBy || "") + "</div></div></div>";
  }

  async function viewInvoice(id, params) {
    const o = await Store.getOrder(id);
    if (!o) { viewEl.innerHTML = '<div class="empty">Order not found. <a href="#/orders">Back to orders</a></div>'; return; }
    const brand = Store.getBrand(), t = U.totals(o);
    const cancelled = o.status === "cancelled";
    const steps = [["pending", "Order received"], ["dispatched", "Dispatched"], ["delivered", "Delivered"]];
    const idx = steps.findIndex(s => s[0] === o.status);

    viewEl.innerHTML =
      '<a class="back-link" href="#/orders">' + Icon("back", 16) + "All orders</a>" +
      (params.get("new") ? '<div class="success"><span class="tick">' + Icon("check", 18) + "</span>Order saved — invoice " + U.esc(o.invoiceNo) + " is ready to send.</div>" : "") +
      (params.get("saved") ? '<div class="success"><span class="tick">' + Icon("check", 18) + "</span>Changes saved — the invoice is updated.</div>" : "") +
      (cancelled ? '<div class="alert-red"><span>This order is cancelled. It isn\'t counted in your sales or reports.</span>' +
        '<button class="btn btn-sm" data-action="restore-order" data-id="' + o.id + '">Restore order</button></div>' : "") +
      '<div class="page-head"><div><h1>Invoice ' + U.esc(o.invoiceNo) + '</h1><div class="sub">' + U.esc(o.customer.name) + " · " + U.relDay(o.createdAt) + ", " + U.time(o.createdAt) + "</div></div></div>" +
      '<div class="inv-actions">' +
        '<button class="btn btn-primary" data-action="inv-pdf" data-id="' + o.id + '">' + Icon("download", 18) + "Download PDF</button>" +
        (cancelled ? "" : '<button class="btn btn-wa" data-action="inv-wa" data-id="' + o.id + '">' + Icon("whatsapp", 18) + "Send on WhatsApp</button>" +
          '<a class="btn" href="#/edit/' + o.id + '">' + Icon("receipt", 18) + "Edit order</a>") +
      "</div>" +
      '<div class="inv-layout">' + invoiceHTML(o, brand) +
        '<div class="card side-card">' +
          (cancelled ? "" :
            '<div class="card-pad"><div class="section-title" style="margin-bottom:12px">Delivery status</div><div class="status-steps">' +
            steps.map((s, i) => '<button class="status-step' + (i <= idx ? " done" : "") + '" data-status="' + s[0] + '" data-id="' + o.id + '"><span class="dot">' + Icon("check", 13) + "</span>" + s[1] + "</button>").join("") +
            "</div></div>") +
          '<div class="card-pad"><div class="section-title" style="margin-bottom:8px">Payment</div>' +
            '<div class="kv"><span>Total</span><span class="num">' + U.money(t.total) + "</span></div>" +
            '<div class="kv"><span>Paid</span><span class="num">' + U.money(t.paid) + "</span></div>" +
            '<div class="kv"><span>Balance</span><span class="num" style="font-weight:700;color:' + (t.balance > 0 ? "var(--amber)" : "var(--green)") + '">' + U.money(t.balance) + "</span></div>" +
            (t.balance > 0 && !cancelled ? '<button class="btn btn-sm btn-block" style="margin-top:10px" data-action="mark-paid" data-id="' + o.id + '">' + Icon("check", 15) + "Mark balance as received</button>" : "") +
          "</div>" +
          '<div class="card-pad"><div class="kv"><span>Came from</span><span>' + U.esc(o.channel) + '</span></div>' +
          '<div class="kv"><span>Delivery</span><span>' + U.esc(U.deliveryLabel(o.deliveryId).replace("Courier — ", "")) + "</span></div>" +
          '<div class="kv"><span>Payment</span><span>' + U.esc(U.paymentLabel(o.paymentId)) + "</span></div></div>" +
          (cancelled ? "" : '<div class="card-pad"><button class="link-btn danger" data-action="cancel-order" data-id="' + o.id + '">Cancel this order</button></div>') +
        "</div>" +
      "</div>";
  }

  async function shareInvoice(id) {
    const o = await Store.getOrder(id), brand = Store.getBrand(), t = U.totals(o);
    const first = o.customer.name.split(" ")[0];
    const text =
      "Hi " + first + ", thank you for your order from *" + brand.name + "*! 🛍️\n\n" +
      "🧾 Invoice: " + o.invoiceNo + "\n" +
      o.items.map(it => "• " + itemLabel(it) + " × " + it.qty).join("\n") + "\n" +
      "💰 Total: *" + U.money(t.total) + "*\n" +
      (t.balance > 0
        ? (t.paid > 0 ? "✅ Advance received: " + U.money(t.paid) + "\n" : "") + "💵 Balance to pay" + (o.paymentId === "cod" ? " on delivery" : "") + ": *" + U.money(t.balance) + "*\n"
        : "✅ Paid in full — thank you!\n") + "\n" +
      (o.deliveryId === "pickup" ? "Your order is ready for pickup." : "We'll dispatch your parcel within 1–2 working days. 🚚");
    await shareFile(PDF.invoice(o, brand), o.invoiceNo + ".pdf", text);
  }

  /* ------------------------------------------------------------------
     SCREEN: DAILY REPORT
     ------------------------------------------------------------------ */
  async function reportData(key) {
    const orders = await Store.getOrders();
    const all = onDay(orders, key).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const prev = previousFor(orders, key);
    return { key, list: all.filter(o => o.status !== "cancelled"), s: stats(all), prev: stats(prev.list), prevLabel: prev.label };
  }

  function reportText(r, brand) {
    const s = r.s;
    const pct = r.prev.sales ? Math.round(((s.sales - r.prev.sales) / r.prev.sales) * 100) : null;
    const lines = [
      "*" + brand.name + " — Daily Report*",
      U.dateLong(U.fromDayKey(r.key)), "",
      "💰 Total sales: *" + U.money(s.sales) + "*",
      "🧾 Orders: " + s.count + " (" + s.items + " items)" + (s.cancelled ? ", " + s.cancelled + " cancelled" : ""),
      pct === null ? null : (pct >= 0 ? "📈 +" : "📉 ") + pct + "% " + r.prevLabel,
      s.best[0] ? "🏆 Best seller: " + s.best[0].name + " × " + s.best[0].qty : null,
      s.sizes[0] ? "📏 Most popular size: " + s.sizes[0].size + " (" + s.sizes[0].qty + " sold)" : null, "",
      "*Payments*"
    ].concat(C.payments.filter(p => s.pay[p.id]).map(p => "• " + p.label + ": " + U.money(s.pay[p.id].amount)))
     .concat(["", s.toCollect ? "💵 Still to collect: " + U.money(s.toCollect) : null,
              s.toDispatch ? "🚚 To pack & dispatch: " + s.toDispatch + " orders" : "✅ All orders dispatched"]);
    return lines.filter(l => l !== null).join("\n");
  }

  function splitBars(obj, labels, total) {
    const entries = labels.filter(l => obj[l.id]).map(l => ({ label: l.label, v: obj[l.id] }));
    if (!entries.length) return '<div class="empty">—</div>';
    return '<div class="split-bars">' + entries.sort((a, b) => b.v.amount - a.v.amount).map((e, i) =>
      '<div class="split-row"><div class="top"><b>' + U.esc(e.label) + '</b><span class="num">' + U.money(e.v.amount) + ' <span class="muted">· ' + e.v.count + "</span></span></div>" +
      '<div class="track"><span style="width:' + Math.max(3, (e.v.amount / total) * 100) + "%;animation-delay:" + i * 0.08 + 's"></span></div></div>').join("") + "</div>";
  }

  function sizeBars(sizes) {
    if (!sizes.length) return "";
    const max = sizes[0].qty;
    return '<div class="card-head" style="padding-top:2px"><h2>Sizes sold</h2></div><div class="size-bars">' + sizes.map((z, i) =>
      '<div class="size-col"><div class="size-track"><span style="height:' + Math.max(6, (z.qty / max) * 100) + "%;animation-delay:" + i * 0.06 + 's"></span></div>' +
      '<b class="num">' + z.qty + "</b><small>" + U.esc(z.size) + "</small></div>").join("") + "</div>";
  }

  async function viewReport() {
    const r = await reportData(state.reportDay), s = r.s, brand = Store.getBrand();
    const isToday = r.key === U.dayKey(new Date());
    const day = U.fromDayKey(r.key);

    const head =
      '<div class="page-head"><div><h1>Daily sales report</h1><div class="sub">What the owner receives every evening.</div></div>' +
      '<div class="head-actions">' +
        '<div class="date-nav"><button class="icon-btn" data-action="day-prev" aria-label="Previous day">' + Icon("back", 18) + "</button>" +
        '<span class="date-label">' + (isToday ? "Today" : U.weekday(day)) + ", " + U.date(day).replace(/ \d{4}$/, "") + "</span>" +
        '<button class="icon-btn" data-action="day-next" aria-label="Next day"' + (isToday ? " disabled" : "") + ">" + Icon("next", 18) + "</button></div>" +
      "</div></div>";

    if (!s.count) {
      viewEl.innerHTML = head + '<div class="card"><div class="empty">' + Icon("chart", 30) + "No orders on this day.</div></div>";
      return;
    }

    viewEl.innerHTML = head +
      '<div class="inv-actions"><button class="btn btn-primary" data-action="rep-pdf">' + Icon("download", 18) + "Download PDF report</button>" +
      '<button class="btn btn-wa" data-action="rep-wa">' + Icon("whatsapp", 18) + "Send to owner on WhatsApp</button></div>" +

      '<div class="report-hero"><div class="eyebrow">' + U.esc(brand.name) + " · " + U.dateLong(day) + "</div>" +
        '<div class="big">' + countMoney(s.sales) + '</div><div class="sub">Total sales · ' + deltaHTML(s.sales, r.prev.sales, r.prevLabel) + "</div>" +
        '<div class="mini"><div><b>' + countInt(s.count) + "</b><span>Orders" + (s.cancelled ? " (" + s.cancelled + " cancelled)" : "") + "</span></div><div><b>" + countInt(s.items) + "</b><span>Items sold</span></div>" +
        "<div><b>" + U.money(s.avg) + "</b><span>Avg. order</span></div><div><b>" + U.money(s.toCollect) + "</b><span>Still to collect</span></div></div></div>" +

      '<div class="grid report-grid">' +
        '<div class="card"><div class="card-head"><h2>Best sellers</h2><span class="hint">by quantity</span></div>' + rankList(s.best, 5) + sizeBars(s.sizes) + "</div>" +
        '<div class="card"><div class="card-head"><h2>How customers paid</h2></div>' + splitBars(s.pay, C.payments, s.sales) +
        '<div class="card-head" style="padding-top:4px"><h2>Where orders came from</h2></div>' + splitBars(s.chan, C.channels.map(c => ({ id: c, label: c })), s.sales) + "</div>" +
      "</div>" +

      '<div class="grid report-grid report-grid--b">' +
        '<div class="card"><div class="card-head"><h2>WhatsApp summary</h2><span class="hint">8:00 PM daily</span></div>' +
        '<div class="wa-preview" style="margin-top:14px">' + U.esc(reportText(r, brand)).replace(/\*(.+?)\*/g, "<b>$1</b>") + "</div></div>" +
        '<div class="card"><div class="card-head"><h2>Orders</h2><span class="hint">' + s.count + " total</span></div>" +
        (s.toDispatch ? '<div class="note" style="margin-top:12px">' + Icon("truck", 18) + s.toDispatch + " order" + (s.toDispatch > 1 ? "s" : "") + " still to pack & dispatch</div>" : "") +
        '<div class="table-wrap"><table class="table"><thead><tr><th>Time</th><th>Customer</th><th>Payment</th><th class="r">Total</th></tr></thead><tbody>' +
        r.list.map(o => {
          const t = U.totals(o);
          return '<tr class="click" data-href="#/invoice/' + o.id + '"><td class="muted">' + U.time(o.createdAt) + "</td><td>" + U.esc(o.customer.name) +
            '</td><td class="muted">' + U.esc(U.paymentLabel(o.paymentId)) + '</td><td class="r num">' + U.money(t.total) +
            (t.balance > 0 && o.status !== "delivered" ? '<div class="due">' + U.money(t.balance) + " due</div>" : "") + "</td></tr>";
        }).join("") +
        "</tbody></table></div></div>" +
      "</div>";
  }

  /* ------------------------------------------------------------------
     SCREEN: PRODUCTS  (list)  and  PRODUCT EDITOR  (#/product/<id|new>)
     ------------------------------------------------------------------ */
  const SIZE_PRESETS = { adult: ["S", "M", "L", "XL", "XXL"], kids: ["2-3Y", "4-5Y", "6-7Y", "8-9Y", "10-11Y"], none: [] };

  function shopTabs(active) {
    return '<div class="tabs">' +
      '<a class="' + (active === "products" ? "active" : "") + '" href="#/products">' + Icon("bag", 16) + "Products</a>" +
      '<a class="' + (active === "inventory" ? "active" : "") + '" href="#/inventory">' + Icon("box", 16) + "Inventory</a>" +
      '<a class="' + (active === "settings" ? "active" : "") + '" href="#/settings">' + Icon("palette", 16) + "Branding</a></div>";
  }
  function productHint(p) {
    const parts = [];
    if (p.sizes && p.sizes.length) parts.push(p.sizes.join(" · "));
    if (p.colours && p.colours.length) parts.push(p.colours.length === 1 ? p.colours[0] : p.colours.length + " colours");
    return parts.join("  ·  ") || "Free size";
  }

  async function viewProducts() {
    state.pd = null; // forget any half-finished edit
    viewEl.innerHTML = shopTabs("products") +
      '<div class="page-head"><div><h1>Products</h1><div class="sub">Add new designs, change prices, or hide items that are sold out.</div></div>' +
      '<div class="head-actions"><a class="btn btn-primary" href="#/product/new">' + Icon("plus", 18) + "Add product</a></div></div>" +
      '<div class="card"><div class="toolbar"><label class="search">' + Icon("search", 18) +
      '<input id="pm-search" placeholder="Search products…" value="' + U.esc(state.pmQuery || "") + '"></label></div><div id="pm-list"></div></div>' +
      '<div class="reset-row"><button class="link-btn" data-action="products-reset">Reset to the sample product list</button></div>';
    renderProductList();
  }

  function renderProductList() {
    const q = (state.pmQuery || "").toLowerCase().trim();
    const list = Store.getProducts().filter(p => !q || (p.name + " " + p.sku + " " + p.category + " " + (p.colours || []).join(" ")).toLowerCase().includes(q));
    if (!list.length) {
      $("#pm-list").innerHTML = '<div class="empty">' + Icon("bag", 28) + (q ? "No products match." : "No products yet — tap “Add product”.") + "</div>";
      return;
    }
    const stock = Store.getStock();
    const units = p => Object.values(stock[p.id] || {}).reduce((s, q) => s + Math.max(0, q), 0);
    const cats = [];
    list.forEach(p => { const c = p.category || "Other"; if (!cats.includes(c)) cats.push(c); });
    $("#pm-list").innerHTML = cats.map(cat => {
      const items = list.filter(p => (p.category || "Other") === cat);
      return '<div class="list-group-title">' + U.esc(cat) + " · " + items.length + '</div><ul class="order-list">' + items.map(p =>
        '<li><a class="order-row prod-row' + (p.active === false ? " is-hidden" : "") + '" href="#/product/' + p.id + '">' +
        '<div class="swatch">' + U.esc(productCode(p)) + '</div>' +
        '<div class="order-main"><div class="order-name">' + U.esc(p.name) + '</div><div class="order-meta">' + U.esc(productHint(p)) + " · " + units(p) + " in stock</div></div>" +
        '<div class="order-right"><div class="order-amt num">' + U.money(p.price) + "</div>" +
        (p.active === false ? '<span class="badge hidden-b">Hidden</span>' : "") + "</div></a></li>").join("") + "</ul>";
    }).join("");
  }

  async function viewProductEdit(id) {
    const existing = id && id !== "new" ? productById(id) : null;
    if (id !== "new" && !existing) { viewEl.innerHTML = '<div class="empty">Product not found. <a href="#/products">Back to products</a></div>'; return; }
    if (!state.pd || state.pd._for !== id) {
      const stock = {};
      if (existing) { const ps = Store.getProductStock(id); Object.keys(ps).forEach(k => { stock[k] = String(ps[k]); }); }
      state.pd = existing
        ? { _for: id, name: existing.name, price: String(existing.price), cost: existing.cost > 0 ? String(existing.cost) : "",
            category: existing.category || "", sku: existing.sku || "",
            sizes: (existing.sizes || []).slice(), colours: (existing.colours || []).slice(), active: existing.active !== false,
            lowAt: existing.lowAt != null ? String(existing.lowAt) : "", stock }
        : { _for: id, name: "", price: "", cost: "", category: "", sku: "", sizes: [], colours: [], active: true, lowAt: "", stock };
    }
    const d = state.pd;
    const cats = [...new Set(Store.getProducts().map(p => p.category).filter(Boolean))];

    viewEl.innerHTML =
      '<a class="back-link" href="#/products">' + Icon("back", 16) + "All products</a>" +
      '<div class="page-head"><div><h1>' + (existing ? "Edit product" : "Add a product") + '</h1><div class="sub">' +
      (existing ? "Changing the price won't change invoices you've already sent." : "It appears on the New order screen as soon as you save.") + "</div></div></div>" +
      '<div class="pe-layout"><div class="card card-pad"><div class="form-grid">' +
        '<div class="field full"><label for="pe-name">Product name</label><input class="input" id="pe-name" data-pfield="name" autocomplete="off" placeholder="e.g. Batik Maxi Dress" value="' + U.esc(d.name) + '"></div>' +
        '<div class="field"><label for="pe-price">Price (Rs.)</label><input class="input num" id="pe-price" data-pfield="price" inputmode="numeric" autocomplete="off" placeholder="e.g. 4500" value="' + U.esc(d.price) + '"></div>' +
        '<div class="field"><label for="pe-cost">Cost price (' + U.esc(C.currency) + ') <span class="muted" style="font-weight:400">(optional)</span></label>' +
          '<input class="input num" id="pe-cost" data-pfield="cost" inputmode="numeric" autocomplete="off" placeholder="What you pay for one" value="' + U.esc(d.cost) + '">' +
          '<div class="field-hint" id="pe-margin" style="margin-top:0"></div></div>' +
        '<div class="field full"><label for="pe-cat">Category</label><input class="input" id="pe-cat" data-pfield="category" list="pe-cats" autocomplete="off" placeholder="e.g. Women" value="' + U.esc(d.category) + '">' +
          '<datalist id="pe-cats">' + cats.map(c => '<option value="' + U.esc(c) + '">').join("") + "</datalist></div>" +
        '<div class="field full"><label>Sizes</label><div id="pe-sizes"></div></div>' +
        '<div class="field full"><label>Colours</label><div id="pe-colours"></div></div>' +
        '<div class="field full"><label>Stock right now</label><div id="pe-stock"></div>' +
          '<div class="low-row"><label for="pe-low">Warn me when a size/colour has</label>' +
          '<input class="input num" id="pe-low" data-pfield="lowAt" inputmode="numeric" autocomplete="off" placeholder="' + U.lowLimit({}) + '" value="' + U.esc(d.lowAt) + '">' +
          "<span>or fewer left</span></div></div>" +
        '<div class="field full"><label class="switch-row"><input type="checkbox" id="pe-active"' + (d.active ? " checked" : "") + '><span class="switch"></span>' +
          "<span><b>Show on the New order screen</b><small>Turn off when it's sold out. You can turn it back on any time.</small></span></label></div>" +
        '<div class="field full"><label for="pe-sku">Product code <span class="muted" style="font-weight:400">(optional — made for you if empty)</span></label>' +
          '<input class="input" id="pe-sku" data-pfield="sku" autocomplete="off" placeholder="e.g. BTK-MAX" value="' + U.esc(d.sku) + '"></div>' +
      "</div>" +
      '<div class="pe-actions">' + (existing ? '<button class="link-btn danger" data-action="product-delete">Delete product</button>' : "<span></span>") +
        '<div class="pe-buttons"><a class="btn" href="#/products">Cancel</a><button class="btn btn-primary" data-action="product-save">' + Icon("check", 17) +
        (existing ? "Save changes" : "Add product") + "</button></div></div>" +
      "</div>" +
      '<div class="card card-pad pe-side"><div class="section-title">How it will look</div><div id="pe-preview"></div>' +
      '<div class="field-hint" style="margin-top:12px">This is how the product shows on the New order screen.</div></div></div>';
    renderSizeEditor(); renderColourEditor(); renderStockEditor(); renderProductPreview();
  }

  // Numbers typed by people: "4,500" -> 4500, "" -> 0. toInt keeps a minus sign (stock owed to customers).
  const toNum = v => Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0;
  const toInt = v => { const n = parseInt(String(v == null ? "" : v).replace(/[^\d-]/g, ""), 10); return isNaN(n) ? 0 : n; };

  // A table with one cell per size/colour: sizes down the side, colours across the top.
  // cell(v) returns the HTML for one cell, where v = { key, size, colour }.
  function variantGrid(p, cell) {
    const sizes = p.sizes && p.sizes.length ? p.sizes : null, colours = p.colours && p.colours.length ? p.colours : null;
    if (!sizes && !colours) return '<div class="vgrid-single">' + cell({ key: U.stockKey() }) + "</div>";
    const colHead = c => colourDot(c) + U.esc(c);
    if (sizes && colours) {
      return '<div class="vgrid-wrap"><table class="vgrid"><thead><tr><th></th>' + colours.map(c => "<th>" + colHead(c) + "</th>").join("") + "</tr></thead><tbody>" +
        sizes.map(s => '<tr><th class="rh">' + U.esc(s) + "</th>" +
          colours.map(c => "<td>" + cell({ key: U.stockKey(s, c), size: s, colour: c }) + "</td>").join("") + "</tr>").join("") +
        "</tbody></table></div>";
    }
    // Only sizes, or only colours: one row
    const list = sizes || colours;
    return '<div class="vgrid-wrap"><table class="vgrid"><thead><tr>' + list.map(x => "<th>" + (sizes ? U.esc(x) : colHead(x)) + "</th>").join("") +
      "</tr></thead><tbody><tr>" +
      list.map(x => "<td>" + cell(sizes ? { key: U.stockKey(x, ""), size: x } : { key: U.stockKey("", x), colour: x }) + "</td>").join("") +
      "</tr></tbody></table></div>";
  }

  function renderStockEditor() {
    const d = state.pd, el = $("#pe-stock"); if (!el) return;
    el.innerHTML = variantGrid(d, v =>
      '<input class="input num vg-in" inputmode="numeric" autocomplete="off" placeholder="0" data-stock-key="' + U.esc(v.key) + '" aria-label="' +
      U.esc((U.variant(v) || "Stock") + " in stock") + '" value="' + U.esc(d.stock[v.key] != null ? d.stock[v.key] : "") + '">') +
      '<div class="stock-total" id="pe-stock-total"></div>';
    renderStockTotal();
  }
  function renderStockTotal() {
    const d = state.pd, el = $("#pe-stock-total"); if (!el) return;
    const vars = U.variants(d), total = vars.reduce((s, v) => s + toInt(d.stock[v.key]), 0);
    el.textContent = vars.length > 1 ? "Total: " + total + (total === 1 ? " item" : " items") : "";
  }
  function renderMargin() {
    const d = state.pd, el = $("#pe-margin"); if (!el) return;
    const price = toNum(d.price), cost = toNum(d.cost);
    el.classList.remove("warn");
    if (!cost) { el.textContent = "Used to work out profit and what your stock is worth."; return; }
    if (!price) { el.textContent = ""; return; }
    const m = price - cost;
    el.textContent = (m >= 0 ? "You make " : "You lose ") + U.money(Math.abs(m)) + " on each one (" + Math.round((m / price) * 100) + "%)";
    if (m < 0) el.classList.add("warn");
  }

  function renderSizeEditor() {
    const d = state.pd, el = $("#pe-sizes"); if (!el) return;
    el.innerHTML = '<div class="tag-list">' + (d.sizes.length
        ? d.sizes.map((s, i) => '<span class="tag">' + U.esc(s) + '<button data-rm-size="' + i + '" aria-label="Remove ' + U.esc(s) + '">×</button></span>').join("")
        : '<span class="muted" style="font-size:13px">No sizes — free size (good for sarees, scarves, bags)</span>') + "</div>" +
      '<div class="presets"><span>Quick fill:</span>' +
        '<button class="chip chip-sm" data-size-preset="adult">S to XXL</button>' +
        '<button class="chip chip-sm" data-size-preset="kids">Kids ages</button>' +
        '<button class="chip chip-sm" data-size-preset="none">Free size</button></div>' +
      '<div class="add-row"><input class="input" id="pe-size-in" placeholder="Add a size, e.g. 3XL" autocomplete="off"><button class="btn btn-sm" data-action="add-size">' + Icon("plus", 15) + "Add</button></div>";
  }

  function renderColourEditor() {
    const d = state.pd, el = $("#pe-colours"); if (!el) return;
    const suggestions = Object.keys(C.colourHex || {}).filter(c => !d.colours.includes(c));
    el.innerHTML = '<div class="tag-list">' + (d.colours.length
        ? d.colours.map((c, i) => '<span class="tag">' + colourDot(c) + U.esc(c) + '<button data-rm-colour="' + i + '" aria-label="Remove ' + U.esc(c) + '">×</button></span>').join("")
        : '<span class="muted" style="font-size:13px">No colours — one design only</span>') + "</div>" +
      (suggestions.length ? '<div class="presets"><span>Tap to add:</span>' + suggestions.map(c =>
        '<button class="chip chip-sm" data-add-colour-name="' + U.esc(c) + '">' + colourDot(c) + U.esc(c) + "</button>").join("") + "</div>" : "") +
      '<div class="add-row"><input class="input" id="pe-colour-in" placeholder="Another colour, e.g. Peach" autocomplete="off"><button class="btn btn-sm" data-action="add-colour">' + Icon("plus", 15) + "Add</button></div>";
  }

  function renderProductPreview() {
    renderMargin();
    const d = state.pd, el = $("#pe-preview"); if (!el) return;
    const p = { name: d.name || "Product name", price: Number(d.price) || 0, sku: d.sku || makeSku(d.name || "New"), sizes: d.sizes, colours: d.colours };
    el.innerHTML = '<div class="product' + (d.active ? "" : " is-hidden") + '"><div class="product-top"><div class="swatch">' + U.esc(productCode(p)) +
      '</div><div style="min-width:0"><div class="product-name">' + U.esc(p.name) + '</div><div class="product-price num">' + U.money(p.price) +
      ' <span class="p-hint">· ' + U.esc(productHint(p)) + "</span></div></div></div>" +
      '<span class="add-btn">' + Icon("plus", 15) + "Add</span></div>" +
      (d.active ? "" : '<div class="field-hint" style="color:var(--amber)">Hidden — customers\' orders can\'t include it until you turn it back on.</div>');
  }

  // "Batik Maxi Dress" -> "BAT-DRE" (made unique if needed)
  function makeSku(name, ownId) {
    const words = String(name).toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    let base = words.length ? words[0].slice(0, 3) + (words.length > 1 ? "-" + words[words.length - 1].slice(0, 3) : "") : "PRD";
    const taken = Store.getProducts().filter(p => p.id !== ownId).map(p => p.sku);
    let sku = base, n = 2;
    while (taken.includes(sku)) sku = base + n++;
    return sku;
  }

  function addTags(listKey, inputId) {
    const inp = $("#" + inputId); if (!inp) return;
    const values = inp.value.split(",").map(v => v.trim()).filter(Boolean);
    if (!values.length) { inp.focus(); return; }
    values.forEach(v => { if (!state.pd[listKey].some(x => x.toLowerCase() === v.toLowerCase())) state.pd[listKey].push(v); });
    listKey === "sizes" ? renderSizeEditor() : renderColourEditor();
    renderStockEditor(); renderProductPreview();
    $("#" + inputId).focus();
  }

  function saveProduct() {
    const d = state.pd, id = d._for;
    const name = d.name.trim(), price = toNum(d.price), cost = toNum(d.cost);
    let bad = false;
    if (!name) { $("#pe-name").classList.add("invalid"); bad = true; }
    if (!(price > 0)) { $("#pe-price").classList.add("invalid"); bad = true; }
    if (bad) { toast("Please add a name and a price", true); return; }
    const pid = id === "new" ? "p" + Date.now().toString(36) : id;
    const product = {
      id: pid, name, price: Math.round(price), cost: cost > 0 ? Math.round(cost) : undefined, category: d.category.trim() || "Other",
      sku: d.sku.trim().toUpperCase() || makeSku(name, pid),
      sizes: d.sizes.length ? d.sizes.slice() : undefined, colours: d.colours.length ? d.colours.slice() : undefined,
      lowAt: String(d.lowAt).trim() === "" ? undefined : Math.max(0, toInt(d.lowAt)),
      active: d.active
    };

    // Stock for every size/colour the product has now. Removed sizes/colours lose their stock, so ask first.
    const counts = {};
    U.variants(product).forEach(v => { counts[v.key] = toInt(d.stock[v.key]); });
    const old = Store.getProductStock(pid);
    const lost = Object.keys(old).filter(k => !(k in counts) && old[k] > 0);
    if (lost.length && !confirm("These sizes/colours still have stock, and it will be removed:\n\n" +
        lost.map(k => "• " + (U.variant(U.keyParts(k)) || "Free size") + ": " + old[k]).join("\n") + "\n\nSave anyway?")) return;

    Store.saveProduct(product);
    Store.setProductStock(product, counts, id === "new" ? "opening" : "adjust", id === "new" ? "Opening stock" : "Changed on the product page");
    state.pd = null;
    toast(id === "new" ? name + " added" : "Changes saved");
    location.hash = "#/products";
  }

  /* ------------------------------------------------------------------
     SCREEN: INVENTORY  (#/inventory)  and  RESTOCK  (#/restock/<id>)
     ------------------------------------------------------------------ */
  // Everything the inventory screens need to know about one product's stock
  function stockInfo(p, ps) {
    const limit = U.lowLimit(p);
    const vars = U.variants(p).map(v => { const qty = ps[v.key] || 0; return Object.assign(v, { qty, level: U.stockLevel(qty, limit) }); });
    return {
      p, vars,
      units: vars.reduce((s, v) => s + Math.max(0, v.qty), 0),
      low: vars.filter(v => v.level === "low"),
      out: vars.filter(v => v.level === "out")
    };
  }
  const isShown = p => p.active !== false; // hidden products don't raise low-stock alerts
  const unitsLabel = n => n + (n === 1 ? " item" : " items");

  async function viewInventory() {
    state.rs = null; // forget any half-finished restock
    const stock = Store.getStock();
    const infos = Store.getProducts().map(p => stockInfo(p, stock[p.id] || {}));
    const units = infos.reduce((s, i) => s + i.units, 0);
    const atCost = infos.reduce((s, i) => s + i.units * (i.p.cost || 0), 0);
    const atPrice = infos.reduce((s, i) => s + i.units * i.p.price, 0);
    const noCost = infos.filter(i => i.units && !(i.p.cost > 0)).length;
    const shown = infos.filter(i => isShown(i.p));
    const lowN = shown.reduce((s, i) => s + i.low.length, 0), outN = shown.reduce((s, i) => s + i.out.length, 0);
    const kpi = (cls, icon, label, value, foot) =>
      '<div class="card kpi' + cls + '"><div class="kpi-label">' + Icon(icon, 16) + label + '</div><div class="kpi-value">' + value + '</div><div class="kpi-foot">' + foot + "</div></div>";

    viewEl.innerHTML = shopTabs("inventory") +
      '<div class="page-head"><div><h1>Inventory</h1><div class="sub">How many of each size and colour you have, and what it\'s worth.</div></div>' +
      '<div class="head-actions"><a class="btn" href="#/history">' + Icon("clock", 18) + "History</a>" +
      '<a class="btn btn-primary" href="#/restock">' + Icon("plus", 18) + "Restock</a></div></div>" +
      '<div class="grid kpis">' +
        kpi(" kpi--hero", "trend", "Stock value", countMoney(atCost),
            noCost ? noCost + " product" + (noCost > 1 ? "s have" : " has") + " no cost price yet" : "at cost · sells for " + U.money(atPrice)) +
        kpi("", "box", "Items in stock", countInt(units), "across " + infos.length + " products") +
        kpi("", "clock", "Running low", countInt(lowN), (lowN === 1 ? "size/colour" : "sizes/colours") + " with " + U.lowLimit({}) + " or fewer left") +
        kpi("", "bag", "Sold out", countInt(outN), outN ? "restock or hide them" : "nothing sold out") +
      "</div>" +
      '<div class="card"><div class="toolbar"><label class="search">' + Icon("search", 18) +
      '<input id="inv-search" placeholder="Search products…" value="' + U.esc(state.invQuery) + '"></label>' +
      '<div class="chips" id="inv-chips"></div></div><div id="inv-list"></div></div>';
    renderInvList();
  }

  function renderInvList() {
    if (!$("#inv-list")) return;
    const stock = Store.getStock(), q = state.invQuery.toLowerCase().trim();
    const infos = Store.getProducts().map(p => stockInfo(p, stock[p.id] || {}))
      .filter(i => !q || (i.p.name + " " + i.p.sku + " " + i.p.category + " " + (i.p.colours || []).join(" ")).toLowerCase().includes(q));
    const counts = { all: infos.length, low: 0, out: 0 };
    infos.forEach(i => { if (isShown(i.p)) { if (i.low.length) counts.low++; if (i.out.length) counts.out++; } });
    $("#inv-chips").innerHTML = [["all", "All"], ["low", "Running low"], ["out", "Sold out"]].map(f =>
      '<button class="chip' + (state.invFilter === f[0] ? " active" : "") + '" data-inv-filter="' + f[0] + '">' + f[1] +
      '<span class="count">' + counts[f[0]] + "</span></button>").join("");

    const list = infos.filter(i => state.invFilter === "all" || (isShown(i.p) && i[state.invFilter].length));
    if (!list.length) {
      $("#inv-list").innerHTML = '<div class="empty">' + Icon("box", 28) +
        (q ? "No products match." : state.invFilter === "low" ? "Nothing is running low." : state.invFilter === "out" ? "Nothing is sold out." : "No products yet.") + "</div>";
      return;
    }
    const cats = [];
    list.forEach(i => { const c = i.p.category || "Other"; if (!cats.includes(c)) cats.push(c); });
    $("#inv-list").innerHTML = cats.map(cat => {
      const items = list.filter(i => (i.p.category || "Other") === cat);
      return '<div class="list-group-title">' + U.esc(cat) + " · " + items.length + '</div><ul class="order-list">' + items.map(invRow).join("") + "</ul>";
    }).join("");
  }

  function invRow(i) {
    const p = i.p, open = state.invOpen === p.id, shown = isShown(p);
    const flags = (!shown ? '<span class="badge hidden-b">Hidden</span>' : "") +
      (i.out.length ? '<span class="badge out">' + i.out.length + " sold out</span>" : "") +
      (i.low.length ? '<span class="badge low">' + i.low.length + " low</span>" : "") +
      (shown && !i.out.length && !i.low.length ? '<span class="badge ok">In stock</span>' : "");
    // The sizes/colours that need attention, e.g. "M / Blue: 1 left · L / Maroon: sold out"
    const watch = i.out.concat(i.low);
    const watchText = watch.slice(0, 3).map(v => (U.variant(v) ? U.variant(v) + ": " : "") + (v.qty <= 0 ? "sold out" : v.qty + " left")).join(" · ") +
      (watch.length > 3 ? " · +" + (watch.length - 3) + " more" : "");
    const byKey = {};
    i.vars.forEach(v => { byKey[v.key] = v; });

    return '<li class="inv-item"><button class="order-row inv-row' + (shown ? "" : " is-hidden") + (open ? " open" : "") + '" data-inv-open="' + p.id + '" aria-expanded="' + open + '">' +
      '<div class="swatch">' + U.esc(productCode(p)) + "</div>" +
      '<div class="order-main"><div class="order-name">' + U.esc(p.name) + '</div><div class="order-meta">' + U.money(p.price) + " each" +
        (p.cost > 0 ? " · " + U.money(i.units * p.cost) + " at cost" : "") + "</div>" +
        (watch.length && shown ? '<div class="inv-watch">' + U.esc(watchText) + "</div>" : "") + "</div>" +
      '<div class="order-right"><div class="order-amt num">' + i.units + ' <small class="muted">in stock</small></div><div class="inv-flags">' + flags + "</div></div>" +
      "</button>" +
      (open ? '<div class="inv-detail">' +
        variantGrid(p, v => { const x = byKey[v.key]; return '<span class="vq ' + x.level + '">' + x.qty + "</span>"; }) +
        '<div class="inv-detail-actions"><a class="btn btn-sm btn-primary" href="#/restock/' + p.id + '">' + Icon("plus", 15) + "Restock</a>" +
        '<a class="btn btn-sm" href="#/history/' + p.id + '">' + Icon("clock", 15) + "History</a>" +
        '<a class="btn btn-sm" href="#/product/' + p.id + '">Edit product</a></div></div>' : "") +
      "</li>";
  }

  async function viewRestock(id) {
    const p = id ? productById(id) : null;
    if (id && !p) { viewEl.innerHTML = '<div class="empty">Product not found. <a href="#/inventory">Back to inventory</a></div>'; return; }
    const back = '<a class="back-link" href="#/inventory">' + Icon("back", 16) + "Inventory</a>";

    // No product chosen yet: pick one
    if (!p) {
      viewEl.innerHTML = back +
        '<div class="page-head"><div><h1>Restock</h1><div class="sub">Which product arrived?</div></div></div>' +
        '<div class="card"><div class="toolbar"><label class="search">' + Icon("search", 18) +
        '<input id="rs-search" placeholder="Search products…" value="' + U.esc(state.rsQuery) + '"></label></div><div id="rs-pick"></div></div>';
      renderRestockPick();
      return;
    }

    if (!state.rs || state.rs._for !== id) state.rs = { _for: id, add: {}, cost: p.cost > 0 ? String(p.cost) : "", note: "" };
    const many = U.variants(p).length > 1;
    viewEl.innerHTML = back +
      '<div class="page-head"><div><h1>Restock: ' + U.esc(p.name) + '</h1><div class="sub">Type how many of each arrived. Leave the rest empty.</div></div></div>' +
      '<div class="pe-layout"><div class="card card-pad">' +
        '<div class="section-title">How many arrived?</div>' +
        (many ? '<div class="add-row rs-fill"><input class="input" id="rs-all" inputmode="numeric" autocomplete="off" placeholder="Same number for all, e.g. 5">' +
          '<button class="btn btn-sm" data-action="rs-fill">Fill all</button></div>' : "") +
        '<div id="rs-grid"></div>' +
        '<div class="form-grid" style="margin-top:22px">' +
          '<div class="field"><label for="rs-cost">Cost per item (' + U.esc(C.currency) + ')</label>' +
            '<input class="input num" id="rs-cost" data-rsfield="cost" inputmode="numeric" autocomplete="off" placeholder="What you paid for one" value="' + U.esc(state.rs.cost) + '">' +
            '<div class="field-hint" style="margin-top:0">If it changed, this becomes the product\'s new cost price.</div></div>' +
          '<div class="field"><label for="rs-note">Note <span class="muted" style="font-weight:400">(optional)</span></label>' +
            '<input class="input" id="rs-note" data-rsfield="note" autocomplete="off" placeholder="e.g. From the Kandy supplier" value="' + U.esc(state.rs.note) + '"></div>' +
        "</div>" +
      "</div>" +
      '<div class="card card-pad pe-side"><div class="section-title">Summary</div><div id="rs-sum"></div>' +
        '<button class="btn btn-primary btn-lg btn-block" style="margin-top:16px" data-action="rs-save">' + Icon("check", 18) + "Add to stock</button></div>" +
      "</div>";
    renderRestockGrid();
    renderRestockSummary();
  }

  function renderRestockPick() {
    const el = $("#rs-pick"); if (!el) return;
    const stock = Store.getStock(), q = state.rsQuery.toLowerCase().trim();
    const list = Store.getProducts().filter(p => !q || (p.name + " " + p.sku + " " + p.category).toLowerCase().includes(q));
    if (!list.length) { el.innerHTML = '<div class="empty">' + Icon("search", 28) + "No products match.</div>"; return; }
    el.innerHTML = '<ul class="order-list">' + list.map(p => {
      const i = stockInfo(p, stock[p.id] || {});
      return '<li><a class="order-row prod-row' + (isShown(p) ? "" : " is-hidden") + '" href="#/restock/' + p.id + '">' +
        '<div class="swatch">' + U.esc(productCode(p)) + '</div><div class="order-main"><div class="order-name">' + U.esc(p.name) +
        '</div><div class="order-meta">' + unitsLabel(i.units) + " in stock" + (i.out.length && isShown(p) ? " · " + i.out.length + " sold out" : "") + "</div></div>" +
        '<div class="order-right muted">' + Icon("next", 18) + "</div></a></li>";
    }).join("") + "</ul>";
  }

  function renderRestockGrid() {
    const el = $("#rs-grid"); if (!el) return;
    const p = productById(state.rs._for), ps = Store.getProductStock(p.id);
    el.innerHTML = variantGrid(p, v =>
      '<div class="rs-cell"><input class="input num vg-in" inputmode="numeric" autocomplete="off" placeholder="0" data-rs-key="' + U.esc(v.key) + '" aria-label="' +
      U.esc((U.variant(v) || p.name) + " arrived") + '" value="' + U.esc(state.rs.add[v.key] || "") + '"><small>has ' + (ps[v.key] || 0) + "</small></div>");
  }

  function restockAdds() {
    const p = productById(state.rs._for);
    return U.variants(p).map(v => ({ productId: p.id, name: p.name, key: v.key, change: Math.max(0, toInt(state.rs.add[v.key])) })).filter(c => c.change > 0);
  }

  function renderRestockSummary() {
    const el = $("#rs-sum"); if (!el) return;
    const p = productById(state.rs._for), adds = restockAdds();
    const n = adds.reduce((s, c) => s + c.change, 0), cost = toNum(state.rs.cost);
    const now = stockInfo(p, Store.getProductStock(p.id)).units;
    el.innerHTML =
      '<div class="kv"><span>Arriving</span><span class="num"><b>' + unitsLabel(n) + "</b></span></div>" +
      (cost ? '<div class="kv"><span>Batch cost</span><span class="num">' + U.money(n * cost) + "</span></div>" : "") +
      '<div class="kv"><span>In stock now</span><span class="num">' + now + "</span></div>" +
      '<div class="kv"><span>After restock</span><span class="num"><b>' + (now + n) + "</b></span></div>" +
      (cost && p.cost > 0 && Math.round(cost) !== p.cost
        ? '<div class="field-hint">Cost price changes from ' + U.money(p.cost) + " to " + U.money(cost) + ".</div>" : "");
  }

  function restockFillAll() {
    const inp = $("#rs-all"); if (!inp || !state.rs) return;
    const n = Math.max(0, toInt(inp.value));
    if (!n) { inp.focus(); return; }
    U.variants(productById(state.rs._for)).forEach(v => { state.rs.add[v.key] = String(n); });
    renderRestockGrid(); renderRestockSummary();
  }

  function saveRestock() {
    const rs = state.rs, p = productById(rs._for), adds = restockAdds();
    if (!adds.length) { toast("Type how many arrived first", true); return; }
    const cost = Math.round(toNum(rs.cost));
    if (cost > 0 && cost !== p.cost) Store.saveProduct(Object.assign({}, p, { cost }));
    const extra = {};
    if (rs.note.trim()) extra.note = rs.note.trim();
    if (cost > 0) extra.unitCost = cost;
    Store.changeStock(adds, "restock", extra);
    const n = adds.reduce((s, c) => s + c.change, 0);
    state.rs = null;
    state.invOpen = p.id; // show its new stock straight away
    toast("Added " + unitsLabel(n) + " to " + p.name);
    location.hash = "#/inventory";
  }

  /* ------------------------------------------------------------------
     SCREEN: STOCK HISTORY  (#/history  or  #/history/<productId>)
     ------------------------------------------------------------------ */
  const REASONS = {
    opening: "Opening stock", restock: "Restocked", adjust: "Corrected",
    sale: "Sold", edit: "Order edited", cancel: "Order cancelled", restore: "Order restored"
  };
  const HIST_FILTERS = [
    ["all", "All", () => true],
    ["sale", "Sales", e => e.reason === "sale"],
    ["restock", "Restocks", e => e.reason === "restock" || e.reason === "opening"],
    ["order", "Edits & cancels", e => e.reason === "edit" || e.reason === "cancel" || e.reason === "restore"],
    ["adjust", "Corrections", e => e.reason === "adjust"]
  ];

  async function viewHistory(productId) {
    const p = productId ? productById(productId) : null;
    state.histLimit = 120;
    // A deleted product keeps its history: take its name from the log
    const name = p ? p.name : productId ? ((Store.getStockLog(productId)[0] || {}).name || "Deleted product") : "";
    viewEl.innerHTML =
      '<a class="back-link" href="#/inventory">' + Icon("back", 16) + "Inventory</a>" +
      '<div class="page-head"><div><h1>' + (productId ? "History: " + U.esc(name) : "Stock history") + '</h1><div class="sub">' +
      "Every item that came in or went out, newest first.</div></div>" +
      (p ? '<div class="head-actions"><a class="btn btn-primary" href="#/restock/' + p.id + '">' + Icon("plus", 18) + "Restock</a></div>" : "") + "</div>" +
      '<div class="card"><div class="toolbar"><div class="chips" id="h-chips"></div></div><div id="h-list"></div></div>';
    state.histFor = productId || null;
    renderHistory();
  }

  function renderHistory() {
    const el = $("#h-list"); if (!el) return;
    const all = Store.getStockLog(state.histFor).slice().reverse();
    $("#h-chips").innerHTML = HIST_FILTERS.map(f => {
      const n = all.filter(f[2]).length;
      return f[0] !== "all" && !n ? "" : '<button class="chip' + (state.histFilter === f[0] ? " active" : "") + '" data-hist-filter="' + f[0] + '">' + f[1] +
        '<span class="count">' + n + "</span></button>";
    }).join("");
    const test = (HIST_FILTERS.find(f => f[0] === state.histFilter) || HIST_FILTERS[0])[2];
    const list = all.filter(test);
    if (!list.length) { el.innerHTML = '<div class="empty">' + Icon("clock", 28) + "Nothing here yet.</div>"; return; }

    let html = "", lastDay = "";
    list.slice(0, state.histLimit).forEach(e => {
      const k = U.dayKey(e.at);
      if (k !== lastDay) { html += (lastDay ? "</ul>" : "") + '<div class="list-group-title">' + U.relDay(e.at) + '</div><ul class="order-list">'; lastDay = k; }
      const v = U.variant(U.keyParts(e.key));
      const what = (state.histFor ? (v || "Free size") : e.name + (v ? " · " + v : ""));
      const meta = [REASONS[e.reason] || e.reason, e.invoiceNo, U.time(e.at), e.note].filter(Boolean).join(" · ");
      const inner = '<div class="h-sign ' + (e.change > 0 ? "in" : "out") + '">' + (e.change > 0 ? "+" : "−") + Math.abs(e.change) + "</div>" +
        '<div class="order-main"><div class="order-name">' + U.esc(what) + '</div><div class="order-meta">' + U.esc(meta) + "</div></div>" +
        '<div class="order-right"><div class="order-amt num">' + e.after + '</div><div class="h-after">left after</div></div>';
      html += "<li>" + (e.orderId ? '<a class="order-row h-row" href="#/invoice/' + e.orderId + '">' + inner + "</a>" : '<div class="order-row h-row">' + inner + "</div>") + "</li>";
    });
    html += "</ul>";
    if (list.length > state.histLimit) html += '<div class="reset-row" style="padding-bottom:16px"><button class="btn btn-sm" data-action="hist-more">Show more (' + (list.length - state.histLimit) + " left)</button></div>";
    el.innerHTML = html;
  }

  /* ------------------------------------------------------------------
     SCREEN: BRANDING
     ------------------------------------------------------------------ */
  const PRESETS = ["#3b3fb6", "#0f766e", "#9f1239", "#15803d", "#b45309", "#1d4ed8", "#7e22ce", "#db2777", "#27272a"];

  async function viewSettings() {
    const b = Store.getBrand();
    viewEl.innerHTML = shopTabs("settings") +
      '<div class="page-head"><div><h1>Branding</h1><div class="sub">Type a shop name, pick a colour — screens, invoices and reports update instantly.</div></div></div>' +
      '<div class="brand-layout"><div class="card card-pad">' +
        '<div class="form-grid">' +
          '<div class="field full"><label for="b-name">Shop name</label><input class="input" id="b-name" data-brand="name" value="' + U.esc(b.name) + '"></div>' +
          '<div class="field full"><label for="b-tag">Tagline</label><input class="input" id="b-tag" data-brand="tagline" value="' + U.esc(b.tagline) + '"></div>' +
          '<div class="field"><label for="b-phone">Phone</label><input class="input" id="b-phone" data-brand="phone" value="' + U.esc(b.phone) + '"></div>' +
          '<div class="field"><label for="b-email">Email</label><input class="input" id="b-email" data-brand="email" value="' + U.esc(b.email) + '"></div>' +
          '<div class="field full"><label for="b-addr">Address</label><input class="input" id="b-addr" data-brand="address" value="' + U.esc(b.address) + '"></div>' +
          '<div class="field full"><label>Brand colour</label><div class="swatches" id="swatches">' +
            PRESETS.map(c => '<button class="sw' + (c.toLowerCase() === b.accent.toLowerCase() ? " active" : "") + '" style="background:' + c + '" data-color="' + c + '" aria-label="Colour ' + c + '"></button>').join("") +
            '<label class="sw sw-custom" title="Custom colour"><input type="color" id="b-color" value="' + U.esc(b.accent) + '"></label>' +
          "</div></div>" +
          '<div class="field full"><label>Logo</label><div class="logo-drop"><span id="logo-prev">' + logoHTML(b) + "</span>" +
            '<label class="btn btn-sm">' + Icon("upload", 16) + 'Upload logo<input type="file" id="b-logo" accept="image/*" hidden></label>' +
            (b.logo ? '<button class="link-btn" data-action="logo-remove">Remove</button>' : '<span class="muted" style="font-size:13px">No logo? Initials are used.</span>') +
          "</div></div>" +
        "</div>" +
        '<div style="display:flex;gap:10px;margin-top:22px;flex-wrap:wrap"><button class="btn" data-action="brand-reset">' + Icon("refresh", 16) + "Reset to " + U.esc(C.shop.name) + "</button>" +
        '<button class="btn" data-action="reset-demo">Reset demo orders</button></div>' +
        '<div class="app-version" id="app-version"></div>' +
      "</div>" +
      '<div><div class="preview-phone" id="brand-preview"></div></div></div>';
    renderBrandPreview();
    // Which version this phone has saved (the service worker's cache name, e.g. "sib-v5")
    if (window.caches) caches.keys().then(keys => {
      const v = keys.filter(k => k.indexOf("sib-") === 0).sort().pop(), el = $("#app-version");
      if (v && el) el.textContent = "App version: " + v.replace("sib-", "");
    }).catch(() => {});
  }

  function renderBrandPreview() {
    const el = $("#brand-preview"); if (!el) return;
    const b = Store.getBrand();
    el.innerHTML =
      '<div class="pp-top">' + logoHTML(b) + '<div><div class="brand-name" style="font-size:14px">' + U.esc(b.name) + '</div><div class="brand-tag">' + U.esc(b.tagline) + "</div></div></div>" +
      '<div class="pp-body"><div class="card kpi kpi--hero"><div class="kpi-label">' + Icon("trend", 15) + 'Today\'s sales</div><div class="kpi-value">' + U.money(48250) + "</div></div>" +
      '<div class="pp-mini-inv"><div style="display:flex;justify-content:space-between;align-items:center"><b>' + U.esc(b.name) +
      '</b><b style="color:var(--accent-strong);letter-spacing:.1em">INVOICE</b></div><div class="pp-line" style="width:70%"></div><div class="pp-line" style="width:45%"></div>' +
      '<div style="margin-top:12px;padding:8px 10px;border-radius:7px;background:var(--accent);color:var(--accent-ink);display:flex;justify-content:space-between;font-weight:700"><span>Total</span><span>' + U.money(9250) + "</span></div></div>" +
      '<button class="btn btn-primary btn-block">' + Icon("plus", 17) + "New order</button></div>";
  }

  let brandTimer;
  function setBrand(patch, now) {
    Store.saveBrand(patch);
    clearTimeout(brandTimer);
    const run = () => {
      applyBrand(); renderBrandPreview();
      const lp = $("#logo-prev"); if (lp) lp.innerHTML = logoHTML(Store.getBrand());
    };
    now ? run() : (brandTimer = setTimeout(run, 120));
  }

  // Resize any uploaded image to a 256px square PNG (keeps storage small, works in PDFs)
  function processLogo(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const size = 256, c = document.createElement("canvas"); c.width = c.height = size;
          const ctx = c.getContext("2d"), s = Math.min(img.width, img.height);
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
          resolve(c.toDataURL("image/png"));
        };
        img.onerror = reject; img.src = reader.result;
      };
      reader.onerror = reject; reader.readAsDataURL(file);
    });
  }

  /* ------------------------------------------------------------------
     SHARING & TOASTS
     ------------------------------------------------------------------ */
  // On phones: share the real PDF file (pick WhatsApp from the share sheet).
  // On laptops: download the PDF and open WhatsApp with the message ready.
  async function shareFile(doc, filename, text) {
    const isPhone = window.matchMedia("(pointer: coarse)").matches;
    try {
      const file = new File([doc.output("blob")], filename, { type: "application/pdf" });
      if (isPhone && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
    } catch (e) { if (e.name === "AbortError") return; }
    doc.save(filename);
    const owner = Store.getBrand().ownerWhatsApp;
    window.open("https://wa.me/" + (owner || "") + "?text=" + encodeURIComponent(text), "_blank", "noopener");
    toast("PDF downloaded — attach it in WhatsApp");
  }

  function toast(msg, warn) {
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = (warn ? "" : Icon("check", 18)) + U.esc(msg);
    $("#toasts").appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 2600);
  }

  /* ------------------------------------------------------------------
     EVENTS (one listener for the whole app)
     ------------------------------------------------------------------ */
  document.addEventListener("click", async e => {
    const t = e.target.closest("button, [data-href]");
    if (!t) return;
    const ds = t.dataset;

    if (ds.href) { location.hash = ds.href; return; }

    // --- product picking ---
    if (ds.add) {
      const p = productById(ds.add);
      if (hasOptions(p)) {
        state.picker = p.id;
        state.pick = { size: null, colour: p.colours && p.colours.length === 1 ? p.colours[0] : null };
      } else { addLine(p); warnIfShort(p); renderSummary(); }
      renderProducts();
      return;
    }
    if (ds.pickSize != null) { state.pick.size = ds.pickSize; renderProducts(); return; }
    if (ds.pickColour != null) { state.pick.colour = ds.pickColour; renderProducts(); return; }
    if (ds.lineInc != null) { state.cart[+ds.lineInc].qty++; renderProducts(); renderSummary(); return; }
    if (ds.lineDec != null) {
      const l = state.cart[+ds.lineDec];
      if (--l.qty <= 0) state.cart.splice(+ds.lineDec, 1);
      renderProducts(); renderSummary(); return;
    }

    // --- product editor ---
    if (ds.rmSize != null) { state.pd.sizes.splice(+ds.rmSize, 1); renderSizeEditor(); renderStockEditor(); renderProductPreview(); return; }
    if (ds.rmColour != null) { state.pd.colours.splice(+ds.rmColour, 1); renderColourEditor(); renderStockEditor(); renderProductPreview(); return; }
    if (ds.sizePreset) { state.pd.sizes = SIZE_PRESETS[ds.sizePreset].slice(); renderSizeEditor(); renderStockEditor(); renderProductPreview(); return; }
    if (ds.addColourName) { state.pd.colours.push(ds.addColourName); renderColourEditor(); renderStockEditor(); renderProductPreview(); return; }

    // --- inventory ---
    if (ds.invOpen) { state.invOpen = state.invOpen === ds.invOpen ? null : ds.invOpen; renderInvList(); return; }
    if (ds.invFilter) { state.invFilter = ds.invFilter; renderInvList(); return; }
    if (ds.histFilter) { state.histFilter = ds.histFilter; state.histLimit = 120; renderHistory(); return; }

    if (ds.filter) { state.orderFilter = ds.filter; renderOrderList(); return; }
    if (ds.color) { setBrand({ accent: ds.color }, true); $$(".sw").forEach(s => s.classList.toggle("active", s === t)); return; }
    if (ds.status) {
      const o = await Store.getOrder(ds.id), tt = U.totals(o), patch = { status: ds.status };
      // Delivered = the courier collected the balance
      if (ds.status === "delivered" && tt.balance > 0) { patch.paid = tt.total; toast("Delivered · balance " + U.money(tt.balance) + " collected"); }
      else toast("Marked as " + ds.status);
      await Store.updateOrder(ds.id, patch);
      viewInvoice(ds.id, new URLSearchParams());
      return;
    }
    const seg = t.closest("[data-seg]");
    if (seg) {
      state.draft[seg.dataset.seg] = ds.val;
      $$("button", seg).forEach(b => b.classList.toggle("active", b === t));
      if (seg.dataset.seg === "paymentId") state.draft.paid = null; // back to automatic
      if (seg.dataset.seg === "channel" && ds.val === "Walk-in") selectSeg("deliveryId", "pickup");
      renderSummary();
      return;
    }

    switch (ds.action) {
      case "picker-add": {
        const p = productById(state.picker);
        addLine(p, state.pick.size || undefined, state.pick.colour || undefined);
        if (freeStock(p.id, U.stockKey(state.pick.size, state.pick.colour)) < 0) warnIfShort(p, state.pick.size || undefined, state.pick.colour || undefined);
        else toast("Added " + p.name + (U.variant(state.pick) ? " · " + U.variant(state.pick) : ""));
        state.picker = null; state.pick = {};
        renderProducts(); renderSummary();
        return;
      }
      case "picker-close": state.picker = null; state.pick = {}; return renderProducts();
      case "save-order": return saveOrder();
      case "add-size": return addTags("sizes", "pe-size-in");
      case "add-colour": return addTags("colours", "pe-colour-in");
      case "product-save": return saveProduct();
      case "rs-fill": return restockFillAll();
      case "rs-save": return saveRestock();
      case "hist-more": state.histLimit += 120; return renderHistory();
      case "product-delete": {
        if (!confirm("Delete “" + state.pd.name + "”? Invoices you've already made will still show it.")) return;
        Store.deleteProduct(state.pd._for); state.pd = null;
        toast("Product deleted");
        location.hash = "#/products";
        return;
      }
      case "products-reset":
        if (!confirm("Go back to the sample product list? Products you added or changed will be lost.")) return;
        Store.resetProducts(); toast("Sample products restored"); return renderProductList();
      case "quick-fill": return quickFill();
      case "inv-pdf": {
        const o = await Store.getOrder(ds.id);
        PDF.invoice(o, Store.getBrand()).save(o.invoiceNo + ".pdf");
        return toast("Invoice " + o.invoiceNo + " downloaded");
      }
      case "inv-wa": return shareInvoice(ds.id);
      case "mark-paid": {
        const o = await Store.getOrder(ds.id);
        await Store.updateOrder(ds.id, { paid: U.totals(o).total });
        toast("Balance received · paid in full");
        return viewInvoice(ds.id, new URLSearchParams());
      }
      case "cancel-order": {
        if (!confirm("Cancel this order? It will be removed from your sales and reports. You can restore it later.")) return;
        const o = await Store.getOrder(ds.id);
        await Store.updateOrder(ds.id, { status: "cancelled", prevStatus: o.status });
        toast(o.stockTaken ? "Order cancelled · items back in stock" : "Order cancelled");
        return viewInvoice(ds.id, new URLSearchParams());
      }
      case "restore-order": {
        const o = await Store.getOrder(ds.id);
        await Store.updateOrder(ds.id, { status: o.prevStatus || "pending" });
        toast(o.stockTaken ? "Order restored · items taken from stock again" : "Order restored");
        return viewInvoice(ds.id, new URLSearchParams());
      }
      case "rep-pdf": {
        const r = await reportData(state.reportDay);
        PDF.report(r, Store.getBrand()).save("Sales-report-" + r.key + ".pdf");
        return toast("Report downloaded");
      }
      case "rep-wa": {
        const r = await reportData(state.reportDay), b = Store.getBrand();
        return shareFile(PDF.report(r, b), "Sales-report-" + r.key + ".pdf", reportText(r, b));
      }
      case "day-prev": state.reportDay = U.dayKey(U.addDays(U.fromDayKey(state.reportDay), -1)); return viewReport().then(animateCounts);
      case "day-next": state.reportDay = U.dayKey(U.addDays(U.fromDayKey(state.reportDay), 1)); return viewReport().then(animateCounts);
      case "logo-remove": setBrand({ logo: null }, true); return viewSettings();
      case "brand-reset": Store.resetBrand(); applyBrand(); toast("Branding reset"); return viewSettings();
      case "reset-demo":
        if (!confirm("Reset all demo orders? Any orders you added will be removed.")) return;
        await Store.resetDemo(); toast("Fresh demo data loaded"); return route();
      case "app-update": location.reload(); return;
      case "install":
        if (installPrompt) { installPrompt.prompt(); installPrompt = null; $$("[data-action=install]").forEach(b => b.remove()); }
        return;
    }
  });

  function selectSeg(key, val) {
    state.draft[key] = val;
    const seg = $('[data-seg="' + key + '"]');
    if (seg) $$("button", seg).forEach(b => b.classList.toggle("active", b.dataset.val === val));
  }

  function quickFill() {
    const people = [["Nadeesha Perera", "077 000 3184", "45/2 Galle Road, Dehiwala"], ["Kasun Jayasinghe", "071 000 7720", "12 Peradeniya Road, Kandy"],
      ["Tharushi Fernando", "076 000 2291", "8 Lake Drive, Negombo"], ["Fathima Rizna", "075 000 6408", "Main Street, Kurunegala"]];
    const p = people[Math.floor(Math.random() * people.length)];
    Object.assign(state.draft, { name: p[0], phone: p[1], city: p[2] });
    $("#f-name").value = p[0]; $("#f-phone").value = p[1]; $("#f-city").value = p[2];
    $$(".input.invalid").forEach(i => i.classList.remove("invalid"));
    selectSeg("deliveryId", /Colombo|Dehiwala|Nugegoda/.test(p[2]) ? "colombo" : "outstation");
    if (!state.cart.length) {
      // Add the first two visible products, picking their first size/colour
      Store.getProducts().filter(x => x.active !== false).slice(2, 4).forEach(pr =>
        addLine(pr, pr.sizes ? pr.sizes[Math.min(1, pr.sizes.length - 1)] : undefined, pr.colours ? pr.colours[0] : undefined));
      renderProducts();
    }
    renderSummary();
  }

  // Re-render the summary while typing an amount, keeping the cursor in place
  function amountInput(t, key) {
    const digits = t.value.replace(/[^\d]/g, "");
    state.draft[key] = digits === "" ? (key === "paid" ? 0 : 0) : Number(digits);
    const pos = t.selectionStart, id = t.id;
    renderSummary();
    const again = $("#" + id); again.focus();
    try { again.setSelectionRange(pos, pos); } catch (e) {}
  }

  document.addEventListener("input", async e => {
    const t = e.target;
    if (t.id === "p-search") { state.productQuery = t.value; renderProducts(); return; }
    if (t.id === "o-search") { state.orderQuery = t.value; renderOrderList(); return; }
    if (t.id === "pm-search") { state.pmQuery = t.value; renderProductList(); return; }
    if (t.id === "inv-search") { state.invQuery = t.value; renderInvList(); return; }
    if (t.id === "rs-search") { state.rsQuery = t.value; renderRestockPick(); return; }
    if (t.dataset.stockKey != null) { state.pd.stock[t.dataset.stockKey] = t.value; renderStockTotal(); return; }
    if (t.dataset.rsKey != null) { state.rs.add[t.dataset.rsKey] = t.value; renderRestockSummary(); return; }
    if (t.dataset.rsfield) { state.rs[t.dataset.rsfield] = t.value; renderRestockSummary(); return; }
    if (t.dataset.pfield) { state.pd[t.dataset.pfield] = t.value; t.classList.remove("invalid"); renderProductPreview(); return; }
    if (t.id === "f-discount") return amountInput(t, "discount");
    if (t.id === "f-paid") return amountInput(t, "paid");
    if (t.dataset.field) { state.draft[t.dataset.field] = t.value; t.classList.remove("invalid"); return; }
    if (t.dataset.brand) {
      const patch = { [t.dataset.brand]: t.value };
      // New invoices follow the shop's initials, e.g. "Kandy Spice House" -> KSH-1201
      if (t.dataset.brand === "name" && t.value.trim()) patch.invoicePrefix = t.value.trim().split(/\s+/).slice(0, 3).map(w => w[0].toUpperCase()).join("");
      setBrand(patch);
      return;
    }
    if (t.id === "b-color") { setBrand({ accent: t.value }); $$(".sw").forEach(s => s.classList.remove("active")); return; }
  });

  // Enter in the "add size/colour" boxes = press Add
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    if (e.target.id === "pe-size-in") { e.preventDefault(); addTags("sizes", "pe-size-in"); }
    if (e.target.id === "pe-colour-in") { e.preventDefault(); addTags("colours", "pe-colour-in"); }
    if (e.target.id === "rs-all") { e.preventDefault(); restockFillAll(); }
  });

  document.addEventListener("change", async e => {
    if (e.target.id === "pe-active") { state.pd.active = e.target.checked; renderProductPreview(); return; }
    if (e.target.id === "b-logo" && e.target.files[0]) {
      try { setBrand({ logo: await processLogo(e.target.files[0]) }, true); viewSettings(); toast("Logo updated"); }
      catch (err) { toast("Couldn't read that image", true); }
    }
  });

  /* ------------------------------------------------------------------
     INSTALLABLE APP (PWA)
     ------------------------------------------------------------------ */
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); installPrompt = e;
    if ($("[data-action=install]")) return;
    const btn = '<button class="btn btn-sm btn-primary" data-action="install">' + Icon("download", 15) + "Install app</button>";
    $(".topbar").insertAdjacentHTML("beforeend", btn);
    $(".side-foot").insertAdjacentHTML("beforebegin", '<div style="padding:0 8px 12px">' + btn.replace("btn-sm", "btn-sm btn-block") + "</div>");
  });
  /* Keep installed apps up to date. Phones usually RESUME the app instead of reloading it,
     so check for a new version when it starts and every time it comes back on screen.
     When a new version takes over, reload, unless the owner is in the middle of a form:
     then show a bar and let them tap it when they're ready. */
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    let hadVersion = !!navigator.serviceWorker.controller, reloading = false;
    navigator.serviceWorker.register("sw.js").then(reg => {
      const check = () => { if (navigator.onLine !== false) reg.update().catch(() => {}); };
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
      setInterval(check, 30 * 60 * 1000);
    }).catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadVersion) { hadVersion = true; return; } // first install: nothing to update
      if (reloading) return;
      const busy = state.cart.length || state.pd || state.rs;
      if (busy) return showUpdateBar();
      reloading = true;
      location.reload();
    });
  }
  function showUpdateBar() {
    if ($(".update-bar")) return;
    document.body.insertAdjacentHTML("beforeend",
      '<button class="update-bar" data-action="app-update">' + Icon("refresh", 17) + "New version ready · Tap to update</button>");
  }

  /* ------------------------------------------------------------------
     START
     ------------------------------------------------------------------ */
  applyBrand();
  window.addEventListener("hashchange", route);
  route();
})();
