/* =====================================================================
   APP — screens, navigation and interactions.
   Screens:  #/dashboard  #/new  #/orders  #/invoice/<id>  #/report  #/settings
   ===================================================================== */

(function () {
  const C = window.SHOP_CONFIG;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const viewEl = $("#view");

  // In-memory UI state (not saved)
  const state = {
    cart: {},                 // productId -> qty
    draft: freshDraft(),      // new-order form fields
    productQuery: "",
    orderQuery: "",
    orderFilter: "all",
    reportDay: U.dayKey(new Date())
  };
  function freshDraft() {
    return { name: "", phone: "", city: "", channel: "Instagram", deliveryId: "colombo", paymentId: "cod", discount: 0, notes: "" };
  }

  const NAV = [
    { route: "dashboard", label: "Home", icon: "home" },
    { route: "new", label: "New order", short: "New", icon: "plus", cta: true },
    { route: "orders", label: "Orders", icon: "list" },
    { route: "report", label: "Daily report", short: "Report", icon: "chart" },
    { route: "settings", label: "Branding", icon: "palette" }
  ];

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
    const block = logoHTML(b) + '<div><div class="brand-name">' + U.esc(b.name) + '</div><div class="brand-tag">' + U.esc(b.tagline) + "</div></div>";
    $("#brand-side").innerHTML = block;
    $("#brand-top").innerHTML = logoHTML(b) + '<div class="brand-name">' + U.esc(b.name) + "</div>";
  }

  function renderNav(active) {
    $("#side-nav").innerHTML = NAV.map(n =>
      '<a class="nav-item' + (n.route === active ? " active" : "") + '" href="#/' + n.route + '">' + Icon(n.icon) + n.label +
      (n.cta ? '<span class="nav-cta">' + Icon("plus", 14) + "</span>" : "") + "</a>").join("");
    $("#bottom-nav").innerHTML = NAV.map(n =>
      '<a class="bn-item' + (n.route === active ? " active" : "") + '" href="#/' + n.route + '">' +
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
    const views = { dashboard: viewDashboard, new: viewNewOrder, orders: viewOrders, invoice: viewInvoice, report: viewReport, settings: viewSettings };
    const fn = views[name] || viewDashboard;

    renderNav(name === "invoice" ? "orders" : (views[name] ? name : "dashboard"));
    await fn(id, params);
    viewEl.classList.remove("enter"); void viewEl.offsetWidth; viewEl.classList.add("enter");
    window.scrollTo({ top: 0 });
    animateCounts();
  }

  /* ------------------------------------------------------------------
     NUMBERS — stats for a list of orders
     ------------------------------------------------------------------ */
  function stats(list) {
    let sales = 0, items = 0, cod = 0, toDispatch = 0;
    const prod = {}, pay = {}, chan = {};
    for (const o of list) {
      const t = U.totals(o);
      sales += t.total; items += t.itemCount;
      for (const it of o.items) {
        const p = prod[it.productId] || (prod[it.productId] = { name: it.name, qty: 0, revenue: 0 });
        p.qty += it.qty; p.revenue += it.price * it.qty;
      }
      const py = pay[o.paymentId] || (pay[o.paymentId] = { amount: 0, count: 0 });
      py.amount += t.total; py.count++;
      const ch = chan[o.channel] || (chan[o.channel] = { amount: 0, count: 0 });
      ch.amount += t.total; ch.count++;
      if (o.paymentId === "cod") cod += t.total;
      if (o.status === "pending") toDispatch++;
    }
    const best = Object.values(prod).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
    return { sales, count: list.length, items, avg: list.length ? sales / list.length : 0, best, pay, chan, cod, toDispatch };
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
    if (!before) return '<span class="muted">First sales ' + (label.includes("yesterday") ? "today" : "") + "</span>";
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

  function orderRow(o) {
    const t = U.totals(o);
    const what = o.items.length === 1 ? o.items[0].name + (o.items[0].qty > 1 ? " ×" + o.items[0].qty : "") : t.itemCount + " items";
    return '<li><a class="order-row" href="#/invoice/' + o.id + '">' +
      '<div class="avatar">' + U.esc(U.initials(o.customer.name)) + "</div>" +
      '<div class="order-main"><div class="order-name">' + U.esc(o.customer.name) + '</div><div class="order-meta">' +
      U.esc(o.invoiceNo) + " · " + U.esc(what) + " · " + U.time(o.createdAt) + "</div></div>" +
      '<div class="order-right"><div class="order-amt num">' + U.money(t.total) + '</div><span class="badge ' + o.status + '">' + o.status + "</span></div></a></li>";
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

    const open = orders.filter(o => o.status !== "delivered");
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
        '</div><div class="kpi-foot">' + (today.best[0] ? "Top: " + U.esc(today.best[0].name) : "—") + "</div></div>" +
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
     SCREEN: NEW ORDER
     ------------------------------------------------------------------ */
  function cartItems() {
    return C.products.filter(p => state.cart[p.id] > 0).map(p => ({ productId: p.id, sku: p.sku, name: p.name, price: p.price, qty: state.cart[p.id] }));
  }
  function draftOrder() {
    const d = state.draft, del = C.delivery.find(x => x.id === d.deliveryId);
    return {
      customer: { name: d.name.trim(), phone: d.phone.trim(), city: d.city.trim() },
      channel: d.channel, items: cartItems(), discount: Math.max(0, Number(d.discount) || 0),
      deliveryId: d.deliveryId, deliveryFee: del ? del.fee : 0, paymentId: d.paymentId, notes: d.notes.trim()
    };
  }

  async function viewNewOrder() {
    const d = state.draft;
    const seg = (key, options) => '<div class="seg" data-seg="' + key + '">' + options.map(o =>
      '<button type="button" data-val="' + o.id + '" class="' + (d[key] === o.id ? "active" : "") + '">' + U.esc(o.label) + (o.sub ? "<small>" + o.sub + "</small>" : "") + "</button>").join("") + "</div>";

    viewEl.innerHTML =
      '<div class="page-head"><div><h1>New order</h1><div class="sub">Pick items, add the customer, done. The invoice is made for you.</div></div>' +
      '<div class="head-actions"><button class="btn btn-sm" data-action="quick-fill">' + Icon("refresh", 16) + "Fill sample customer</button></div></div>" +

      '<div class="order-layout order-page"><div>' +
        '<div class="card card-pad"><div class="section-title"><span class="step-n">1</span>Products</div>' +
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
          '<div class="field full"><label>Payment</label>' + seg("paymentId", C.payments) + "</div>" +
          '<div class="field full"><label for="f-notes">Note on invoice (optional)</label><textarea class="input" id="f-notes" data-field="notes" placeholder="e.g. Gift wrap, deliver after 5pm">' + U.esc(d.notes) + "</textarea></div>" +
        "</div></div>" +
      "</div>" +

      '<div class="card summary"><div class="card-head"><h2>Order summary</h2><span class="hint" id="sum-count"></span></div>' +
        '<div class="sum-lines" id="sum-lines"></div>' +
        '<div class="sum-totals" id="sum-totals"></div>' +
        '<div class="sum-foot"><button class="btn btn-primary btn-lg btn-block" data-action="create-order">' + Icon("receipt", 19) + "Create order & invoice</button></div>" +
      "</div></div>" +

      '<div class="mobile-bar"><div><div class="mb-total num" id="mb-total"></div><div class="mb-sub" id="mb-sub"></div></div>' +
      '<button class="btn btn-primary" data-action="create-order">' + Icon("receipt", 18) + "Create invoice</button></div>";

    renderProducts();
    renderSummary();
  }

  function renderProducts() {
    const q = state.productQuery.toLowerCase();
    const list = C.products.filter(p => !q || (p.name + " " + p.sku + " " + p.category).toLowerCase().includes(q));
    $("#products").innerHTML = list.length ? list.map(p => {
      const qty = state.cart[p.id] || 0;
      return '<div class="product' + (qty ? " in-cart" : "") + '">' +
        '<div class="product-top"><div class="swatch">' + U.esc(p.sku.split("-")[0]) + '</div><div><div class="product-name">' + U.esc(p.name) +
        '</div><div class="product-price num">' + U.money(p.price) + "</div></div></div>" +
        (qty
          ? '<div class="stepper"><button class="icon-btn" data-dec="' + p.id + '" aria-label="Remove one">' + Icon("minus", 16) + '</button><span class="qty">' + qty +
            '</span><button class="icon-btn" data-inc="' + p.id + '" aria-label="Add one">' + Icon("plus", 16) + "</button></div>"
          : '<button class="add-btn" data-inc="' + p.id + '">' + Icon("plus", 15) + "Add</button>") + "</div>";
    }).join("") : '<div class="empty" style="grid-column:1/-1">No products match “' + U.esc(state.productQuery) + "”</div>";
  }

  function renderSummary() {
    const o = draftOrder(), t = U.totals(o);
    $("#sum-count").textContent = t.itemCount ? t.itemCount + (t.itemCount === 1 ? " item" : " items") : "";
    $("#sum-lines").innerHTML = o.items.length
      ? o.items.map(it => '<div class="sum-item"><span>' + U.esc(it.name) + " × " + it.qty + '</span><span class="num">' + U.money(it.price * it.qty) + "</span></div>").join("")
      : '<div class="sum-empty">No items yet — tap “Add” on a product.</div>';
    const discountRow = '<div class="sum-row"><span>Discount</span><span class="inline-input">' + Icon("minus", 14) +
      '<input class="input num" id="f-discount" inputmode="numeric" value="' + (state.draft.discount || "") + '" placeholder="0"></span></div>';
    $("#sum-totals").innerHTML =
      '<div class="sum-row"><span>Subtotal</span><span class="num">' + U.money(t.subtotal) + "</span></div>" + discountRow +
      '<div class="sum-row"><span>Delivery</span><span class="num">' + (t.delivery ? U.money(t.delivery) : "Free") + "</span></div>" +
      (C.tax.enabled ? '<div class="sum-row"><span>' + C.tax.label + '</span><span class="num">' + U.money(t.tax) + "</span></div>" : "") +
      '<div class="sum-row total"><span>Total</span><span class="num">' + U.money(t.total) + "</span></div>";
    $("#mb-total").textContent = U.money(t.total);
    $("#mb-sub").textContent = t.itemCount ? t.itemCount + (t.itemCount === 1 ? " item" : " items") + " · " + U.paymentLabel(state.draft.paymentId) : "No items yet";
  }

  async function createOrder() {
    const o = draftOrder();
    const missing = [];
    if (!o.items.length) missing.push("at least one product");
    if (!o.customer.name) { missing.push("customer name"); $("#f-name").classList.add("invalid"); }
    if (!o.customer.phone) { missing.push("phone number"); $("#f-phone").classList.add("invalid"); }
    if (missing.length) { toast("Please add " + missing.join(", "), true); return; }
    if (!o.customer.city) o.customer.city = o.deliveryId === "pickup" ? "Store pickup" : "—";

    const saved = await Store.addOrder(o);
    state.cart = {}; state.draft = freshDraft(); state.productQuery = "";
    location.hash = "#/invoice/" + saved.id + "?new=1";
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
    const counts = { all: searched.length, pending: 0, dispatched: 0, delivered: 0 };
    searched.forEach(o => counts[o.status]++);
    $("#o-chips").innerHTML = ["all", "pending", "dispatched", "delivered"].map(f =>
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
    if (o.paymentId === "cod" && o.status !== "delivered") return { text: "Due on delivery", paid: false };
    return { text: "Paid", paid: true };
  }

  function invoiceHTML(o, brand) {
    const t = U.totals(o), ps = paymentStatus(o);
    return '<div class="paper">' +
      '<div class="inv-top"><div class="inv-shop">' + logoHTML(brand) + '<div><div class="inv-shop-name">' + U.esc(brand.name) +
      '</div><div class="inv-shop-meta">' + U.esc(brand.address) + "<br>" + U.esc(brand.phone) + " · " + U.esc(brand.email) + "</div></div></div>" +
      '<div class="inv-title"><h2>INVOICE</h2><div class="num">' + U.esc(o.invoiceNo) + "</div></div></div>" +

      '<div class="inv-info">' +
        '<div><div class="lbl">Billed to</div><div class="val">' + U.esc(o.customer.name) + "<small>" + U.esc(o.customer.phone) + "</small><small>" + U.esc(o.customer.city) + "</small></div></div>" +
        '<div><div class="lbl">Date</div><div class="val">' + U.date(o.createdAt) + "<small>" + U.time(o.createdAt) + "</small></div></div>" +
        '<div><div class="lbl">Payment</div><div class="val">' + U.esc(U.paymentLabel(o.paymentId)) + '<small style="color:' + (ps.paid ? "var(--green)" : "var(--amber)") + ';font-weight:600">' + ps.text + "</small></div></div>" +
      "</div>" +

      '<table class="inv-table"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>' +
      o.items.map(it => "<tr><td>" + U.esc(it.name) + '<div class="sku">' + U.esc(it.sku) + '</div></td><td class="r num">' + it.qty +
        '</td><td class="r num">' + U.money(it.price, true) + '</td><td class="r num">' + U.money(it.price * it.qty, true) + "</td></tr>").join("") +
      "</tbody></table>" +

      '<div class="inv-totals">' +
        '<div class="sum-row"><span>Subtotal</span><span class="num">' + U.money(t.subtotal, true) + "</span></div>" +
        (t.discount ? '<div class="sum-row"><span>Discount</span><span class="num">− ' + U.money(t.discount, true) + "</span></div>" : "") +
        '<div class="sum-row"><span>Delivery</span><span class="num">' + U.money(t.delivery, true) + "</span></div>" +
        (C.tax.enabled ? '<div class="sum-row"><span>' + C.tax.label + " (" + Math.round(C.tax.rate * 100) + '%)</span><span class="num">' + U.money(t.tax, true) + "</span></div>" : "") +
        '<div class="grand"><span>Total</span><span class="num">' + U.money(t.total, true) + "</span></div>" +
      "</div>" +
      (o.notes ? '<div style="margin-top:18px;font-size:12.5px"><b>Note:</b> ' + U.esc(o.notes) + "</div>" : "") +
      '<div class="inv-foot"><div><div class="inv-thanks">Thank you for shopping with ' + U.esc(brand.name) + "!</div>Questions? WhatsApp us on " + U.esc(brand.phone) + "</div>" +
      "<div>" + U.esc(brand.poweredBy || "") + "</div></div></div>";
  }

  async function viewInvoice(id, params) {
    const o = await Store.getOrder(id);
    if (!o) { viewEl.innerHTML = '<div class="empty">Order not found. <a href="#/orders">Back to orders</a></div>'; return; }
    const brand = Store.getBrand();
    const steps = [["pending", "Order received"], ["dispatched", "Dispatched"], ["delivered", "Delivered"]];
    const idx = steps.findIndex(s => s[0] === o.status);

    viewEl.innerHTML =
      '<a class="back-link" href="#/orders">' + Icon("back", 16) + "All orders</a>" +
      (params.get("new") ? '<div class="success"><span class="tick">' + Icon("check", 18) + "</span>Order saved — invoice " + U.esc(o.invoiceNo) + " is ready to send.</div>" : "") +
      '<div class="page-head"><div><h1>Invoice ' + U.esc(o.invoiceNo) + '</h1><div class="sub">' + U.esc(o.customer.name) + " · " + U.relDay(o.createdAt) + ", " + U.time(o.createdAt) + "</div></div></div>" +
      '<div class="inv-actions">' +
        '<button class="btn btn-primary" data-action="inv-pdf" data-id="' + o.id + '">' + Icon("download", 18) + "Download PDF</button>" +
        '<button class="btn btn-wa" data-action="inv-wa" data-id="' + o.id + '">' + Icon("whatsapp", 18) + "Send on WhatsApp</button>" +
      "</div>" +
      '<div class="inv-layout">' + invoiceHTML(o, brand) +
        '<div class="card side-card">' +
          '<div class="card-pad"><div class="section-title" style="margin-bottom:12px">Delivery status</div><div class="status-steps">' +
          steps.map((s, i) => '<button class="status-step' + (i <= idx ? " done" : "") + '" data-status="' + s[0] + '" data-id="' + o.id + '"><span class="dot">' + Icon("check", 13) + "</span>" + s[1] + "</button>").join("") +
          "</div></div>" +
          '<div class="card-pad"><div class="kv"><span>Came from</span><span>' + U.esc(o.channel) + '</span></div>' +
          '<div class="kv"><span>Delivery</span><span>' + U.esc(U.deliveryLabel(o.deliveryId).replace("Courier — ", "")) + "</span></div>" +
          '<div class="kv"><span>Payment</span><span>' + U.esc(U.paymentLabel(o.paymentId)) + "</span></div></div>" +
        "</div>" +
      "</div>";
  }

  async function shareInvoice(id) {
    const o = await Store.getOrder(id), brand = Store.getBrand(), t = U.totals(o);
    const first = o.customer.name.split(" ")[0];
    const text =
      "Hi " + first + ", thank you for your order from *" + brand.name + "*! 🛍️\n\n" +
      "🧾 Invoice: " + o.invoiceNo + "\n" +
      o.items.map(it => "• " + it.name + " × " + it.qty).join("\n") + "\n" +
      "💰 Total: *" + U.money(t.total) + "* (" + U.paymentLabel(o.paymentId) + ")\n\n" +
      (o.deliveryId === "pickup" ? "Your order is ready for pickup." : "We'll dispatch your parcel within 1–2 working days. 🚚");
    await shareFile(PDF.invoice(o, brand), o.invoiceNo + ".pdf", text);
  }

  /* ------------------------------------------------------------------
     SCREEN: DAILY REPORT
     ------------------------------------------------------------------ */
  async function reportData(key) {
    const orders = await Store.getOrders();
    const list = onDay(orders, key).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const prev = previousFor(orders, key);
    return { key, list, s: stats(list), prev: stats(prev.list), prevLabel: prev.label };
  }

  function reportText(r, brand) {
    const s = r.s;
    const pct = r.prev.sales ? Math.round(((s.sales - r.prev.sales) / r.prev.sales) * 100) : null;
    const lines = [
      "*" + brand.name + " — Daily Report*",
      U.dateLong(U.fromDayKey(r.key)), "",
      "💰 Total sales: *" + U.money(s.sales) + "*",
      "🧾 Orders: " + s.count + " (" + s.items + " items)",
      pct === null ? null : (pct >= 0 ? "📈 " : "📉 ") + (pct >= 0 ? "+" : "") + pct + "% " + r.prevLabel,
      s.best[0] ? "🏆 Best seller: " + s.best[0].name + " × " + s.best[0].qty : null, "",
      "*Payments*"
    ].concat(C.payments.filter(p => s.pay[p.id]).map(p => "• " + p.label + ": " + U.money(s.pay[p.id].amount)))
     .concat(["", s.toDispatch ? "🚚 To pack & dispatch: " + s.toDispatch + " orders" : "✅ All orders dispatched"]);
    return lines.filter(l => l !== null).join("\n");
  }

  function splitBars(obj, labels, total) {
    const entries = labels.filter(l => obj[l.id]).map(l => ({ label: l.label, v: obj[l.id] }));
    if (!entries.length) return '<div class="empty">—</div>';
    return '<div class="split-bars">' + entries.sort((a, b) => b.v.amount - a.v.amount).map((e, i) =>
      '<div class="split-row"><div class="top"><b>' + U.esc(e.label) + '</b><span class="num">' + U.money(e.v.amount) + ' <span class="muted">· ' + e.v.count + "</span></span></div>" +
      '<div class="track"><span style="width:' + Math.max(3, (e.v.amount / total) * 100) + "%;animation-delay:" + i * 0.08 + 's"></span></div></div>').join("") + "</div>";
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
        '<div class="mini"><div><b>' + countInt(s.count) + "</b><span>Orders</span></div><div><b>" + countInt(s.items) + "</b><span>Items sold</span></div>" +
        "<div><b>" + U.money(s.avg) + "</b><span>Avg. order</span></div><div><b>" + U.money(s.cod) + "</b><span>Cash on delivery</span></div></div></div>" +

      '<div class="grid report-grid">' +
        '<div class="card"><div class="card-head"><h2>Best sellers</h2><span class="hint">by quantity</span></div>' + rankList(s.best, 5) + "</div>" +
        '<div class="card"><div class="card-head"><h2>How customers paid</h2></div>' + splitBars(s.pay, C.payments, s.sales) +
        '<div class="card-head" style="padding-top:4px"><h2>Where orders came from</h2></div>' + splitBars(s.chan, C.channels.map(c => ({ id: c, label: c })), s.sales) + "</div>" +
      "</div>" +

      '<div class="grid report-grid report-grid--b">' +
        '<div class="card"><div class="card-head"><h2>WhatsApp summary</h2><span class="hint">8:00 PM daily</span></div>' +
        '<div class="wa-preview" style="margin-top:14px">' + U.esc(reportText(r, brand)).replace(/\*(.+?)\*/g, "<b>$1</b>") + "</div></div>" +
        '<div class="card"><div class="card-head"><h2>Orders</h2><span class="hint">' + s.count + " total</span></div>" +
        (s.toDispatch ? '<div class="note" style="margin-top:12px">' + Icon("truck", 18) + s.toDispatch + " order" + (s.toDispatch > 1 ? "s" : "") + " still to pack & dispatch</div>" : "") +
        '<div class="table-wrap"><table class="table"><thead><tr><th>Time</th><th>Customer</th><th>Payment</th><th class="r">Total</th></tr></thead><tbody>' +
        r.list.map(o => '<tr class="click" data-href="#/invoice/' + o.id + '"><td class="muted">' + U.time(o.createdAt) + "</td><td>" + U.esc(o.customer.name) +
          '</td><td class="muted">' + U.esc(U.paymentLabel(o.paymentId)) + '</td><td class="r num">' + U.money(U.totals(o).total) + "</td></tr>").join("") +
        "</tbody></table></div></div>" +
      "</div>";
  }

  /* ------------------------------------------------------------------
     SCREEN: BRANDING
     ------------------------------------------------------------------ */
  const PRESETS = ["#3b3fb6", "#0f766e", "#9f1239", "#15803d", "#b45309", "#1d4ed8", "#7e22ce", "#db2777", "#27272a"];

  async function viewSettings() {
    const b = Store.getBrand();
    viewEl.innerHTML =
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
      "</div>" +
      '<div><div class="preview-phone" id="brand-preview"></div></div></div>';
    renderBrandPreview();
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

    if (t.dataset.href) { location.hash = t.dataset.href; return; }
    if (t.dataset.inc) { state.cart[t.dataset.inc] = (state.cart[t.dataset.inc] || 0) + 1; renderProducts(); renderSummary(); return; }
    if (t.dataset.dec) { state.cart[t.dataset.dec] = Math.max(0, (state.cart[t.dataset.dec] || 0) - 1); renderProducts(); renderSummary(); return; }
    if (t.dataset.filter) { state.orderFilter = t.dataset.filter; renderOrderList(); return; }
    if (t.dataset.color) { setBrand({ accent: t.dataset.color }, true); $$(".sw").forEach(s => s.classList.toggle("active", s === t)); return; }
    if (t.dataset.status) {
      await Store.updateOrder(t.dataset.id, { status: t.dataset.status });
      toast("Marked as " + t.dataset.status);
      viewInvoice(t.dataset.id, new URLSearchParams());
      return;
    }
    const seg = t.closest("[data-seg]");
    if (seg) {
      state.draft[seg.dataset.seg] = t.dataset.val;
      $$("button", seg).forEach(b => b.classList.toggle("active", b === t));
      if (seg.dataset.seg === "channel" && t.dataset.val === "Walk-in") selectSeg("deliveryId", "pickup");
      renderSummary();
      return;
    }

    switch (t.dataset.action) {
      case "create-order": return createOrder();
      case "quick-fill": return quickFill();
      case "inv-pdf": {
        const o = await Store.getOrder(t.dataset.id);
        PDF.invoice(o, Store.getBrand()).save(o.invoiceNo + ".pdf");
        return toast("Invoice " + o.invoiceNo + " downloaded");
      }
      case "inv-wa": return shareInvoice(t.dataset.id);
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
    if (!cartItems().length) { state.cart.p03 = 1; state.cart.p07 = 1; renderProducts(); }
    renderSummary();
  }

  document.addEventListener("input", async e => {
    const t = e.target;
    if (t.id === "p-search") { state.productQuery = t.value; renderProducts(); return; }
    if (t.id === "o-search") { state.orderQuery = t.value; renderOrderList(); return; }
    if (t.id === "f-discount") {
      state.draft.discount = Number(t.value.replace(/[^\d]/g, "")) || 0;
      const pos = t.selectionStart; renderSummary();
      const again = $("#f-discount"); again.focus(); again.setSelectionRange(pos, pos);
      return;
    }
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

  document.addEventListener("change", async e => {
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
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  /* ------------------------------------------------------------------
     START
     ------------------------------------------------------------------ */
  applyBrand();
  window.addEventListener("hashchange", route);
  route();
})();
