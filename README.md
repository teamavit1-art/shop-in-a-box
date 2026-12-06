# Shop in a Box

A small app for small shops: take an order, get a branded PDF invoice, and see a daily sales report.
It's plain HTML, CSS and JavaScript, so there's nothing to install and no build step.

## Run it

**Quickest:** double-click `index.html`. Everything works except "Install app" (installing needs a web address).

**Like a real app (installable, works offline):** run a tiny local server from this folder:

```powershell
python -m http.server 5192
```

Then open http://localhost:5192.

## What's in the folder

| File | What it does | Edit per client? |
|---|---|---|
| `js/config.js` | Shop name, colour, products, delivery fees, payment types | **Yes, this is the main one** |
| `js/storage.js` | All saving/loading. Demo = browser storage | Swap for Google Sheets for real clients |
| `js/sample-data.js` | Fake orders for the demo (regenerated daily) | Remove for real clients |
| `js/app.js` | The screens and buttons | Rarely |
| `js/pdf.js` | Draws the invoice and report PDFs | Rarely |
| `js/utils.js` | Money/date formatting, order totals | Rarely |
| `css/styles.css` | All styling. The brand colour comes from config | Rarely |
| `manifest.json`, `sw.js`, `icons/` | Make it installable on phones | Name + icon per client |
| `vendor/jspdf.umd.min.js` | PDF library (jsPDF 2.5.1), kept locally so it works offline | No |

## Set it up for a new client (about 30 minutes)

1. Copy this whole folder and rename it after the client.
2. In `js/config.js`: change `shop` (name, phone, address, colour, invoice prefix), the starting `products`, `delivery` fees and `payments`. (After that, the owner can edit products themselves in the app.)
3. Logo: put their logo in `icons/` and set `logo: "icons/their-logo.png"` (a square PNG works best).
4. In `manifest.json`: change `name`, `short_name` and `theme_color`. Replace `icons/icon-192.png` and `icon-512.png` with their icon.
5. In `sw.js`: change `VERSION` (e.g. `"sib-v2"`) **every time you update files**, so installed phones pick up the change.
6. Upload the folder to hosting (GitHub Pages, Netlify or Railway). Open the link on their phone and tap **Install app** (Android) or **Share → Add to Home Screen** (iPhone).

## Before a real client uses it

The demo keeps orders **inside one browser**. For a paying client:

- **Replace `js/storage.js`** with a version that saves to Google Sheets (through Google Apps Script) or a database. The other files only call `Store.getOrders()`, `Store.addOrder()` and so on, so nothing else changes.
- **Remove the sample data:** delete the `ensureSeeded()` calls in `storage.js` and the `sample-data.js` script tag in `index.html`.
- **Automatic evening report:** an Apps Script timer (e.g. 8 PM daily) can email the report. Automatic WhatsApp sending needs Meta's WhatsApp Business API.
- **Message customers directly:** in `app.js` → `shareInvoice`, pass the customer's phone (as `94XXXXXXXXX`) into the `wa.me` link. The demo leaves it out on purpose, because the sample phone numbers are made up.

## Good to know

- **Products:** the owner manages them in the app (**Products** screen): add new designs, change prices, set sizes and colours, hide sold-out items, or delete them. The `products` list in `config.js` is only the **starting list** a new client sees on day one. Changing prices never changes invoices that were already made.
- **Sizes and colours in config.js:** give a product `sizes: ["S", "M", "L"]` and/or `colours: ["Blue", "Red"]`. Leave them out for free-size items. Add any new colour name to `colourHex` to get its colour dot (colours without one get a grey dot).
- **Advance payments:** the order form has a **Paid now** box. It fills itself in automatically (cash on delivery = 0, other methods = full amount), and the owner can type an advance instead. Invoices then show the advance and the **balance due**. Marking an order **Delivered** counts the balance as collected.
- **Cancel / edit:** open an invoice → **Edit order** (the invoice number stays the same) or **Cancel this order** (removed from sales and reports, and can be restored).
- **Sinhala / Tamil:** names and addresses in any language print correctly in PDFs. Non-English text is drawn by the browser and placed in the PDF as a sharp image, because the PDF library can't arrange Sinhala vowel signs itself.
- VAT is off by default. Turn it on in `config.js` → `tax.enabled`.
- "Reset demo" (sidebar or Branding page) reloads fresh sample orders. Sample data also refreshes itself each new day.
