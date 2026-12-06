/* =====================================================================
   PDF — draws the invoice and the daily report as real A4 PDFs
   using jsPDF (vendor/jspdf.umd.min.js). Units are millimetres.
   ===================================================================== */

window.PDF = (function () {
  const C = window.SHOP_CONFIG;
  const W = 210, H = 297, M = 18;
  const DARK = [22, 22, 29], MUTED = [107, 107, 123], LINE = [228, 228, 236], SOFT = [246, 246, 249];
  const GREEN = [21, 128, 61], AMBER = [180, 83, 9];

  // Built-in PDF fonts only know basic Latin characters, so swap the rest
  function t(s) {
    return String(s == null ? "" : s)
      .replace(/[–—−]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/…/g, "...").replace(/[^\x00-\xFF]/g, "");
  }
  const money = n => t(U.money(n, true));

  function colours(brand) {
    const accent = U.hexToRgb(brand.accent);
    const lum = (0.299 * accent[0] + 0.587 * accent[1] + 0.114 * accent[2]) / 255;
    return { accent, ink: lum > 0.62 ? DARK : [255, 255, 255], tint: U.mix(accent, [255, 255, 255], 0.92) };
  }

  function newDoc() {
    const doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setLineHeightFactor(1.2);
    return doc;
  }
  function font(doc, style, size, color) {
    doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor.apply(doc, color || DARK);
  }

  // Right-aligned text with letter spacing (jsPDF's align:right ignores the spacing)
  function rightSpaced(doc, text, x, y, cs) {
    const w = doc.getTextWidth(text) + cs * (text.length - 1);
    doc.text(text, x - w, y, { charSpace: cs });
  }
  // Shorten text with "..." so it never runs into the next column
  function fit(doc, text, maxW) {
    text = t(text);
    if (doc.getTextWidth(text) <= maxW) return text;
    while (text.length > 1 && doc.getTextWidth(text + "...") > maxW) text = text.slice(0, -1);
    return text.trim() + "...";
  }

  function drawLogo(doc, brand, x, y, size, col, onAccent) {
    if (brand.logo) {
      if (onAccent) { doc.setFillColor(255, 255, 255); doc.roundedRect(x - 1, y - 1, size + 2, size + 2, 3, 3, "F"); }
      try { doc.addImage(brand.logo, "PNG", x, y, size, size); return; } catch (e) { /* fall back to initials */ }
    }
    const bg = onAccent ? [255, 255, 255] : col.accent, fg = onAccent ? col.accent : col.ink;
    doc.setFillColor.apply(doc, bg);
    doc.roundedRect(x, y, size, size, size * 0.22, size * 0.22, "F");
    font(doc, "bold", size * 1.25, fg);
    doc.text(t(U.initials(brand.name || "S")), x + size / 2, y + size / 2 + size * 0.16, { align: "center" });
  }

  function pill(doc, text, x, y, color) { // right-aligned outline pill
    font(doc, "bold", 7.5, color);
    const w = doc.getTextWidth(text) + 7;
    doc.setDrawColor.apply(doc, color); doc.setLineWidth(0.35);
    doc.roundedRect(x - w, y - 4.2, w, 6.2, 3.1, 3.1, "S");
    doc.text(text, x - w / 2, y, { align: "center" });
  }

  /* ---------------------------- INVOICE ---------------------------- */
  function invoice(o, brand) {
    const doc = newDoc(), col = colours(brand), tot = U.totals(o);
    const due = o.paymentId === "cod" && o.status !== "delivered";

    doc.setFillColor.apply(doc, col.accent); doc.rect(0, 0, W, 4, "F");

    // Shop
    drawLogo(doc, brand, M, 15, 17, col);
    font(doc, "bold", 15); doc.text(t(brand.name), M + 22, 21);
    font(doc, "normal", 8.5, MUTED);
    doc.text(t(brand.tagline), M + 22, 25.5);
    doc.text(t(brand.address), M + 22, 29.5);
    doc.text(t(brand.phone + "  |  " + brand.email), M + 22, 33.5);

    // Title
    font(doc, "bold", 22, col.accent); rightSpaced(doc, "INVOICE", W - M, 22, 1.2);
    font(doc, "normal", 9.5, MUTED); doc.text(t(o.invoiceNo), W - M, 28, { align: "right" });
    pill(doc, due ? "DUE ON DELIVERY" : "PAID", W - M, 35, due ? AMBER : GREEN);

    // Info strip
    let y = 45;
    doc.setFillColor.apply(doc, col.tint); doc.roundedRect(M, y, W - 2 * M, 28, 3, 3, "F");
    const cols = [
      ["BILLED TO", o.customer.name, [o.customer.phone, o.customer.city]],
      ["DATE", U.date(o.createdAt), [U.time(o.createdAt)]],
      ["PAYMENT", U.paymentLabel(o.paymentId), [U.deliveryLabel(o.deliveryId)]]
    ];
    cols.forEach((c, i) => {
      const x = M + 6 + i * 60;
      font(doc, "bold", 7, MUTED); doc.text(c[0], x, y + 7.5, { charSpace: 0.4 });
      font(doc, "bold", 10); doc.text(t(c[1]), x, y + 13.5, { maxWidth: 54 });
      font(doc, "normal", 8.5, MUTED);
      c[2].forEach((line, j) => doc.text(t(line), x, y + 18.5 + j * 4.2, { maxWidth: 54 }));
    });

    // Items table
    y = 84;
    const X_QTY = 122, X_PRICE = 156, X_AMT = W - M;
    font(doc, "bold", 7, MUTED);
    doc.text("ITEM", M, y, { charSpace: 0.4 });
    rightSpaced(doc, "QTY", X_QTY, y, 0.4);
    rightSpaced(doc, "PRICE", X_PRICE, y, 0.4);
    rightSpaced(doc, "AMOUNT", X_AMT, y, 0.4);
    doc.setDrawColor.apply(doc, DARK); doc.setLineWidth(0.4); doc.line(M, y + 2.5, W - M, y + 2.5);
    y += 9;
    o.items.forEach(it => {
      if (y > 235) { doc.addPage(); y = 24; }
      font(doc, "normal", 10); doc.text(fit(doc, it.name, 85), M, y);
      font(doc, "normal", 7.5, MUTED); doc.text(t(it.sku), M, y + 4.3);
      font(doc, "normal", 10);
      doc.text(String(it.qty), X_QTY, y, { align: "right" });
      doc.text(money(it.price), X_PRICE, y, { align: "right" });
      doc.text(money(it.price * it.qty), X_AMT, y, { align: "right" });
      doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.25); doc.line(M, y + 7.5, W - M, y + 7.5);
      y += 13;
    });

    // Totals
    y += 2;
    const rows = [["Subtotal", money(tot.subtotal)]];
    if (tot.discount) rows.push(["Discount", "- " + money(tot.discount)]);
    rows.push(["Delivery", money(tot.delivery)]);
    if (C.tax.enabled) rows.push([C.tax.label + " (" + Math.round(C.tax.rate * 100) + "%)", money(tot.tax)]);
    rows.forEach(r => {
      font(doc, "normal", 9.5, MUTED); doc.text(r[0], 124, y);
      font(doc, "normal", 9.5); doc.text(r[1], W - M, y, { align: "right" });
      y += 6.5;
    });
    doc.setFillColor.apply(doc, col.accent); doc.roundedRect(119, y - 2, W - M - 119, 12, 2.5, 2.5, "F");
    font(doc, "bold", 12, col.ink);
    doc.text("Total", 124, y + 5.8); doc.text(money(tot.total), W - M - 5, y + 5.8, { align: "right" });
    y += 18;

    if (o.notes) {
      font(doc, "bold", 9); doc.text("Note:", M, y);
      font(doc, "normal", 9, MUTED); doc.text(t(o.notes), M + 10, y, { maxWidth: 160 });
    }

    // Footer
    const fy = 268;
    doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.line(M, fy, W - M, fy);
    font(doc, "bold", 10.5); doc.text(t("Thank you for shopping with " + brand.name + "!"), M, fy + 7);
    font(doc, "normal", 8.5, MUTED); doc.text(t("Questions? WhatsApp us on " + brand.phone), M, fy + 12);
    if (brand.poweredBy) { font(doc, "normal", 8, MUTED); doc.text(t(brand.poweredBy), W - M, fy + 12, { align: "right" }); }
    return doc;
  }

  /* ---------------------------- DAILY REPORT ---------------------------- */
  function report(r, brand) {
    const doc = newDoc(), col = colours(brand), s = r.s;
    const day = U.fromDayKey(r.key);

    // Header band
    doc.setFillColor.apply(doc, col.accent); doc.rect(0, 0, W, 50, "F");
    drawLogo(doc, brand, M, 13, 14, col, true);
    font(doc, "bold", 14, col.ink); doc.text(t(brand.name), M + 19, 19);
    font(doc, "normal", 9, col.ink); doc.text("Daily Sales Report", M + 19, 24.5);
    font(doc, "bold", 10.5, col.ink); doc.text(t(U.dateLong(day)), M, 40);

    font(doc, "bold", 7.5, col.ink); rightSpaced(doc, "TOTAL SALES", W - M, 18, 0.6);
    font(doc, "bold", 24, col.ink); doc.text(money(s.sales), W - M, 30, { align: "right" });
    if (r.prev.sales) {
      const pct = Math.round(((s.sales - r.prev.sales) / r.prev.sales) * 100);
      font(doc, "normal", 9, col.ink);
      doc.text(t((pct >= 0 ? "+" : "") + pct + "% " + r.prevLabel), W - M, 37, { align: "right" });
    }

    // KPI boxes
    let y = 58;
    const kpis = [["ORDERS", String(s.count)], ["ITEMS SOLD", String(s.items)], ["AVG. ORDER", money(s.avg)], ["CASH ON DELIVERY", money(s.cod)]];
    const gap = 4, bw = (W - 2 * M - gap * 3) / 4;
    kpis.forEach((k, i) => {
      const x = M + i * (bw + gap);
      doc.setFillColor.apply(doc, SOFT); doc.roundedRect(x, y, bw, 21, 2.5, 2.5, "F");
      font(doc, "bold", 6.8, MUTED); doc.text(k[0], x + 5, y + 7.5, { charSpace: 0.4 });
      font(doc, "bold", 13); doc.text(k[1], x + 5, y + 15.5);
    });

    // Best sellers
    y = 92;
    font(doc, "bold", 11.5); doc.text("Best sellers", M, y);
    y += 7;
    font(doc, "bold", 7, MUTED);
    doc.text("PRODUCT", M + 7, y); doc.text("QTY", 150, y, { align: "right" }); doc.text("REVENUE", W - M, y, { align: "right" });
    y += 3;
    const top = s.best.slice(0, 5), maxQ = top.length ? top[0].qty : 1;
    top.forEach((p, i) => {
      y += 7.5;
      font(doc, "bold", 9, MUTED); doc.text(String(i + 1), M, y);
      font(doc, "normal", 9.5); doc.text(t(p.name), M + 7, y);
      doc.setFillColor.apply(doc, SOFT); doc.roundedRect(95, y - 2.6, 42, 2.8, 1.4, 1.4, "F");
      doc.setFillColor.apply(doc, col.accent); doc.roundedRect(95, y - 2.6, Math.max(3, 42 * p.qty / maxQ), 2.8, 1.4, 1.4, "F");
      font(doc, "bold", 9.5); doc.text(String(p.qty), 150, y, { align: "right" });
      font(doc, "normal", 9.5); doc.text(money(p.revenue), W - M, y, { align: "right" });
    });

    // Payments + channels side by side
    y += 15;
    const colW = (W - 2 * M - 10) / 2;
    function splitBlock(title, obj, labels, x) {
      let yy = y;
      font(doc, "bold", 11.5); doc.text(title, x, yy);
      yy += 4;
      labels.filter(l => obj[l.id]).sort((a, b) => obj[b.id].amount - obj[a.id].amount).forEach(l => {
        const v = obj[l.id];
        yy += 8;
        font(doc, "normal", 9); doc.text(t(l.label + "  (" + v.count + ")"), x, yy);
        font(doc, "bold", 9); doc.text(money(v.amount), x + colW, yy, { align: "right" });
        doc.setFillColor.apply(doc, SOFT); doc.roundedRect(x, yy + 1.8, colW, 2.2, 1.1, 1.1, "F");
        doc.setFillColor.apply(doc, col.accent); doc.roundedRect(x, yy + 1.8, Math.max(2.2, colW * v.amount / (s.sales || 1)), 2.2, 1.1, 1.1, "F");
      });
      return yy;
    }
    const y1 = splitBlock("How customers paid", s.pay, C.payments, M);
    const y2 = splitBlock("Where orders came from", s.chan, C.channels.map(c => ({ id: c, label: c })), M + colW + 10);
    y = Math.max(y1, y2) + 16;

    // Orders table
    font(doc, "bold", 11.5); doc.text("Orders (" + s.count + ")", M, y);
    if (s.toDispatch) { font(doc, "bold", 8.5, AMBER); doc.text(s.toDispatch + " still to pack & dispatch", W - M, y, { align: "right" }); }
    const X = { time: M, inv: M + 18, cust: M + 38, city: M + 82, pay: M + 116, total: W - M };
    function tableHead() {
      y += 7;
      font(doc, "bold", 7, MUTED);
      doc.text("TIME", X.time, y); doc.text("INVOICE", X.inv, y); doc.text("CUSTOMER", X.cust, y);
      doc.text("CITY", X.city, y); doc.text("PAYMENT", X.pay, y); doc.text("TOTAL", X.total, y, { align: "right" });
      doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.3); doc.line(M, y + 2, W - M, y + 2);
      y += 1;
    }
    tableHead();
    r.list.forEach(o => {
      if (y > 272) { footer(); doc.addPage(); y = 16; tableHead(); }
      y += 6.5;
      font(doc, "normal", 8.5, MUTED); doc.text(t(U.time(o.createdAt)), X.time, y);
      font(doc, "normal", 8.5); doc.text(t(o.invoiceNo), X.inv, y);
      doc.text(fit(doc, o.customer.name, 42), X.cust, y);
      font(doc, "normal", 8.5, MUTED); doc.text(fit(doc, o.customer.city, 29), X.city, y);
      doc.text(t(U.paymentLabel(o.paymentId)), X.pay, y);
      font(doc, "bold", 8.5); doc.text(money(U.totals(o).total), X.total, y, { align: "right" });
    });

    function footer() {
      font(doc, "normal", 7.5, MUTED);
      doc.text(t("Generated " + U.date(new Date()) + ", " + U.time(new Date())), M, H - 8);
      if (brand.poweredBy) doc.text(t(brand.poweredBy), W - M, H - 8, { align: "right" });
    }
    footer();
    return doc;
  }

  return { invoice, report };
})();
