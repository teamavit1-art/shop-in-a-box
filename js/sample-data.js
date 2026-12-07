/* =====================================================================
   SAMPLE DATA — creates ~3 weeks of realistic, FICTIONAL orders so the
   demo always looks busy. All names and numbers are made up.
   Orders are generated relative to today, so the demo never looks stale.
   ===================================================================== */

window.SampleData = (function () {
  const C = window.SHOP_CONFIG;

  const CUSTOMERS = [
    "Nadeesha Perera", "Kasun Jayasinghe", "Tharushi Fernando", "Dilan Wickramasinghe",
    "Ishara Silva", "Malith Gunawardena", "Sachini Rathnayake", "Ruwan Bandara",
    "Fathima Rizna", "Arjun Selvaraj", "Chamodi Herath", "Hiruni de Silva",
    "Pradeep Kumara", "Amaya Dissanayake", "Shehan Rodrigo", "Nilmini Karunaratne",
    "Thilini Weerasinghe", "Ayesh Senanayake", "Kavindi Liyanage", "Mohamed Rifkhan",
    "Dinithi Abeysekara", "Lahiru Madushanka", "Priyanka Navaratnam", "Sanduni Ekanayake"
  ];
  const COLOMBO = ["Colombo 05", "Nugegoda", "Maharagama", "Dehiwala", "Battaramulla", "Rajagiriya", "Kottawa", "Wattala"];
  const OUTSTATION = ["Kandy", "Galle", "Kurunegala", "Negombo", "Gampaha", "Matara", "Jaffna", "Anuradhapura", "Ratnapura", "Badulla"];

  // How popular each product is (higher = sells more often)
  const WEIGHTS = { p01: 9, p02: 5, p03: 8, p04: 2, p05: 7, p06: 6, p07: 8, p08: 6, p09: 5, p10: 6, p11: 4, p12: 5 };

  // Tiny seeded random generator so the same day always gives the same data
  function rng(seed) {
    let a = 0;
    for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) | 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function generate(days = 21) {
    const now = new Date();
    const r = rng(U.dayKey(now));
    const pick = arr => arr[Math.floor(r() * arr.length)];
    // Middle sizes (M, L) sell most, like real life
    const pickSize = sizes => {
      const w = sizes.map((_, i) => 1 + Math.min(i, sizes.length - 1 - i) * 2);
      let x = r() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < sizes.length; i++) { x -= w[i]; if (x <= 0) return sizes[i]; }
      return sizes[0];
    };
    const weighted = () => {
      const total = C.products.reduce((s, p) => s + (WEIGHTS[p.id] || 3), 0);
      let x = r() * total;
      for (const p of C.products) { x -= WEIGHTS[p.id] || 3; if (x <= 0) return p; }
      return C.products[0];
    };

    const orders = [];
    for (let back = days - 1; back >= 0; back--) {
      const day = U.addDays(now, -back);
      const dow = day.getDay();
      const isToday = back === 0;

      // Weekends are busier, and sales trend up slightly over the 3 weeks
      let count = 5 + Math.floor(r() * 6) + (dow === 0 || dow === 6 ? 3 : 0) + Math.floor((days - back) / 8);
      if (isToday) count += 3; // today is a good day — nice for the demo

      // Times of day: between 8:00 and 21:30. Today only keeps orders up to "now".
      const startMin = 8 * 60, endMin = 21 * 60 + 30;
      let times = Array.from({ length: count }, () => startMin + Math.floor(r() * (endMin - startMin))).sort((a, b) => a - b);
      if (isToday) {
        const nowMin = now.getHours() * 60 + now.getMinutes() - 5;
        times = times.filter(m => m <= nowMin);
        // Very early in the morning? Still show a few overnight/early orders.
        while (times.length < 3) times.unshift(Math.max(0, Math.min(nowMin, startMin) - 20 * (times.length + 1)));
        times.sort((a, b) => a - b);
      }

      for (const mins of times) {
        const created = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(mins / 60), mins % 60);
        const channel = r() < 0.08 ? "Walk-in" : pick(["Instagram", "Instagram", "Facebook", "WhatsApp", "WhatsApp"]);

        // 1–3 different products, mostly qty 1
        const lineCount = r() < 0.6 ? 1 : r() < 0.75 ? 2 : 3;
        const items = [];
        for (let i = 0; i < lineCount; i++) {
          const p = weighted();
          const size = p.sizes ? pickSize(p.sizes) : undefined;
          const colour = p.colours ? pick(p.colours) : undefined;
          const existing = items.find(it => it.productId === p.id && it.size === size && it.colour === colour);
          if (existing) existing.qty++;
          else items.push({ productId: p.id, sku: p.sku, name: p.name, price: p.price, qty: r() < 0.85 ? 1 : 2, size, colour });
        }

        let deliveryId, city, paymentId;
        if (channel === "Walk-in") {
          deliveryId = "pickup"; city = "Nugegoda (store)"; paymentId = r() < 0.6 ? "cash" : "card";
        } else {
          const inColombo = r() < 0.55;
          deliveryId = inColombo ? "colombo" : "outstation";
          city = inColombo ? pick(COLOMBO) : pick(OUTSTATION);
          const pr = r();
          paymentId = pr < 0.55 ? "cod" : pr < 0.9 ? "bank" : "card";
        }
        const delivery = C.delivery.find(d => d.id === deliveryId);

        // Status depends on how old the order is
        const ageDays = back;
        let status = "delivered";
        if (deliveryId !== "pickup") {
          if (ageDays === 0) status = r() < 0.7 ? "pending" : "dispatched";
          else if (ageDays <= 2) status = r() < 0.5 ? "dispatched" : "delivered";
        }

        // A few orders get cancelled; some COD customers pay an advance
        if (ageDays >= 1 && r() < 0.03) status = "cancelled";
        const order = { items, discount: 0, deliveryFee: delivery.fee };
        const discount = r() < 0.15 ? pick([250, 300, 500]) : 0;
        order.discount = discount;
        const total = U.totals(order).total;
        let paid = total;
        if (paymentId === "cod" && status !== "delivered") paid = r() < 0.2 ? Math.round(total / 2 / 100) * 100 : 0;

        orders.push({
          id: "o" + created.getTime().toString(36) + Math.floor(r() * 1e4).toString(36),
          paid,
          createdAt: created.toISOString(),
          customer: {
            name: pick(CUSTOMERS),
            phone: "07" + pick(["0", "1", "2", "4", "5", "6", "7", "8"]) + " 000 " + String(1000 + Math.floor(r() * 9000)),
            city
          },
          channel,
          items,
          discount,
          deliveryId,
          deliveryFee: delivery.fee,
          paymentId,
          status,
          notes: "",
          sample: true
        });
      }
    }

    // Number the invoices in date order
    orders.forEach((o, i) => { o.invoiceNo = C.shop.invoicePrefix + "-" + (1001 + i); });
    return orders;
  }

  // Starting stock for every size/colour, logged as "Opening stock" two weeks ago.
  // Middle sizes have more. A few are set low or sold out so the demo has alerts to show.
  const DEMO_LOW = {
    p02: { "|Mustard": 0 },
    p03: { "M|Blue": 1, "L|Maroon": 0 },
    p05: { "M|Green": 2, "L|Black": 0 },
    p07: { "|Red": 2 },
    p12: { "S|Black": 1 }
  };
  function stock(products) {
    const r = rng("stock"), out = {}, log = [];
    const at = U.addDays(new Date(), -14);
    at.setHours(10, 0, 0, 0);
    products.forEach(p => {
      const ps = out[p.id] = {}, sizes = p.sizes || [];
      U.variants(p).forEach(v => {
        let qty;
        if (sizes.length) {
          const i = sizes.indexOf(v.size), mid = Math.min(i, sizes.length - 1 - i);
          qty = 4 + mid * 3 + Math.floor(r() * 5);
        } else qty = 5 + Math.floor(r() * 10);
        if (DEMO_LOW[p.id] && v.key in DEMO_LOW[p.id]) qty = DEMO_LOW[p.id][v.key];
        ps[v.key] = qty;
        if (qty) log.push({ id: "s0" + p.id + "-" + log.length, at: at.toISOString(), productId: p.id, name: p.name, key: v.key,
                            change: qty, after: qty, reason: "opening", note: "Opening stock" });
      });
    });
    return { stock: out, log };
  }

  return { generate, stock };
})();
