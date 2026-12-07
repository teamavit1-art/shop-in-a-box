/* =====================================================================
   UTILS — small helpers used everywhere: money, dates, totals.
   ===================================================================== */

window.U = (function () {
  const C = window.SHOP_CONFIG;

  // 12500 -> "Rs. 12,500"   |  money(12500, true) -> "Rs. 12,500.00"
  function money(n, withCents) {
    const opts = withCents
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : { maximumFractionDigits: 0 };
    return C.currency + " " + Number(n || 0).toLocaleString("en-US", opts);
  }

  // Short form for chart labels: 48200 -> "48.2k"
  function compact(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
    return String(Math.round(n));
  }

  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

  // "2026-12-06" in LOCAL time (so 11pm orders stay on the right day)
  function dayKey(d) {
    d = new Date(d);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function fromDayKey(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

  function date(d) { d = new Date(d); return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); }
  function dateLong(d) { d = new Date(d); return DAYS[d.getDay()] + ", " + date(d); }
  function time(d) {
    d = new Date(d);
    let h = d.getHours(); const m = String(d.getMinutes()).padStart(2, "0");
    const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
    return h + ":" + m + " " + ap;
  }
  function weekday(d) { return DAYS[new Date(d).getDay()]; }

  // Friendly relative label for lists
  function relDay(d) {
    const k = dayKey(d), today = dayKey(new Date());
    if (k === today) return "Today";
    if (k === dayKey(addDays(new Date(), -1))) return "Yesterday";
    return date(d);
  }

  // All the money maths for one order lives here, in one place.
  function totals(order) {
    const subtotal = order.items.reduce((s, it) => s + it.price * it.qty, 0);
    const discount = Math.min(order.discount || 0, subtotal);
    const taxable = subtotal - discount;
    const tax = C.tax.enabled ? Math.round(taxable * C.tax.rate) : 0;
    const delivery = order.deliveryFee || 0;
    const itemCount = order.items.reduce((s, it) => s + it.qty, 0);
    const total = taxable + tax + delivery;

    // How much the customer has paid so far (advance or full). Older orders
    // without a "paid" value: COD = nothing paid until delivered, others = fully paid.
    let paid = order.paid;
    if (paid == null) paid = order.paymentId === "cod" && order.status !== "delivered" ? 0 : total;
    paid = Math.max(0, Math.min(paid, total));

    return { subtotal, discount, tax, delivery, total, itemCount, paid, balance: total - paid };
  }

  // "M / Blue" for an order line (empty for free-size items)
  function variant(it) { return [it.size, it.colour].filter(Boolean).join(" / "); }

  /* ---- Stock helpers ----
     Stock is counted for every size + colour of a product. Each one has a key:
     "M|Blue", "M|" (sizes only), "|Blue" (colours only) or "|" (free size, one design). */
  function stockKey(size, colour) { return (size || "") + "|" + (colour || ""); }
  function keyParts(key) {
    const [size, colour] = String(key).split("|");
    return { size: size || undefined, colour: colour || undefined };
  }
  // Every size/colour combination of a product: [{ key, size, colour }]
  function variants(p) {
    const sizes = p.sizes && p.sizes.length ? p.sizes : [""];
    const colours = p.colours && p.colours.length ? p.colours : [""];
    const out = [];
    sizes.forEach(s => colours.forEach(c => out.push({ key: stockKey(s, c), size: s || undefined, colour: c || undefined })));
    return out;
  }
  // "Running low" limit: the product's own, or the shop default from config.js
  function lowLimit(p) {
    return p.lowAt != null ? p.lowAt : ((C.inventory && C.inventory.lowStock) != null ? C.inventory.lowStock : 3);
  }
  function stockLevel(qty, limit) { return qty <= 0 ? "out" : qty <= limit ? "low" : "ok"; }

  function paymentLabel(id) { return (C.payments.find(p => p.id === id) || {}).label || id; }
  function deliveryLabel(id) { return (C.delivery.find(p => p.id === id) || {}).label || id; }

  // Escape user text before putting it into HTML
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function initials(name) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  }

  // Colour helpers (for brand tints in PDFs)
  function hexToRgb(hex) {
    hex = hex.replace("#", "");
    if (hex.length === 3) hex = hex.split("").map(c => c + c).join("");
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(rgb, withRgb, amount) { // amount 0..1 toward withRgb
    return rgb.map((v, i) => Math.round(v + (withRgb[i] - v) * amount));
  }

  return { money, compact, dayKey, fromDayKey, addDays, date, dateLong, time, weekday, relDay,
           totals, variant, stockKey, keyParts, variants, lowLimit, stockLevel, paymentLabel, deliveryLabel, esc, initials, hexToRgb, mix };
})();
