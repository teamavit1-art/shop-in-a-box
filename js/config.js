/* =====================================================================
   SHOP CONFIG  —  the ONLY file you need to edit for a new client.
   Change the shop details, colours and product list below, save,
   and refresh the page. Everything (screens, invoices, reports)
   picks it up automatically.
   ===================================================================== */

window.SHOP_CONFIG = {
  shop: {
    name: "Lassana Threads",
    tagline: "Handloom & Batik, made in Sri Lanka",
    phone: "077 000 4821",
    email: "hello@lassanathreads.lk",
    address: "No. 24, Temple Road, Nugegoda",
    accent: "#3b3fb6",          // brand colour (any hex colour)
    logo: null,                  // null = auto monogram, or a path like "icons/client-logo.png"
    invoicePrefix: "LT",         // invoices look like LT-1001
    ownerWhatsApp: "",           // e.g. "94770000000" — leave empty in the demo
    poweredBy: "Powered by AVIT" // your footer on every invoice/report (set "" to hide)
  },

  currency: "Rs.",

  // Delivery options shown on the order form
  delivery: [
    { id: "colombo",    label: "Courier — Colombo & suburbs", fee: 350 },
    { id: "outstation", label: "Courier — Outstation",        fee: 450 },
    { id: "pickup",     label: "Store pickup",                fee: 0 }
  ],

  payments: [
    { id: "cod",  label: "Cash on delivery" },
    { id: "cash", label: "Cash (in store)" },
    { id: "bank", label: "Bank transfer" },
    { id: "card", label: "Card / online link" }
  ],

  channels: ["Instagram", "Facebook", "WhatsApp", "Walk-in"],

  // VAT is off for most small sellers. Set enabled: true to add a VAT line.
  tax: { enabled: false, label: "VAT", rate: 0.18 },

  products: [
    { id: "p01", sku: "BTK-SAR", name: "Batik Sarong (Men's)",         price: 3450,  category: "Men" },
    { id: "p02", sku: "HLM-SAR", name: "Handloom Cotton Saree",        price: 8900,  category: "Women" },
    { id: "p03", sku: "BTK-KFT", name: "Batik Kaftan Dress",           price: 5250,  category: "Women" },
    { id: "p04", sku: "OSR-SET", name: "Osariya Set (Kandyan)",        price: 12500, category: "Women" },
    { id: "p05", sku: "BTK-SHT", name: "Batik Shirt, Short Sleeve",    price: 4200,  category: "Men" },
    { id: "p06", sku: "HLM-SRG", name: "Handloom Sarong",              price: 2950,  category: "Men" },
    { id: "p07", sku: "BTK-SCF", name: "Batik Silk Scarf",             price: 1850,  category: "Accessories" },
    { id: "p08", sku: "KID-FRK", name: "Kids' Batik Frock",            price: 2750,  category: "Kids" },
    { id: "p09", sku: "LIN-KRT", name: "Linen Kurta Top",              price: 3900,  category: "Women" },
    { id: "p10", sku: "HLM-TOT", name: "Handloom Tote Bag",            price: 2400,  category: "Accessories" },
    { id: "p11", sku: "BTK-CSN", name: "Batik Cushion Covers (pair)",  price: 2200,  category: "Home" },
    { id: "p12", sku: "BRL-BLS", name: "Beeralu Lace Blouse",          price: 4750,  category: "Women" }
  ]
};
