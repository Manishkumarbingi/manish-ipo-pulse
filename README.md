# Manish's IPO Pulse — Personal IPO & GMP Desk

**Live App:** https://manishkumarbingi.github.io/manish-ipo-pulse/

Personal Primary Market, Live Subscription, Allotment & Day-wise GMP Tracker crafted by **Bingi Manish Kumar**.

---

## Features & Pages

### 1. Live IPO Dashboard (`#/`)
- Multi-select filter pills (`Mainboard`, `SME`, `Open`, `Close`, `Closing Today`, `Upcoming`, `Listed`, and `Clear`) + instant `Name` search.
- **Scroll Lock Toggle**: Scroll table rows internally with pinned headers and a sticky `NAME` column without moving the page.
- Live `GMP` (`₹` + `%`), Fire Rating (`🔥`), Subscription (`x`), IPO Size, Open/Close/Allotment/Listing dates, and Updated timestamp.
- Click any **IPO Name** to open its **IPO Details** page, or **`📈 GMP Trend →`** to inspect its day-wise GMP history.

### 2. IPO Details Page (`#/ipo/:slug/:id/`)
- **Hero Summary Card**: Company logo, star rating, sector & exchange tags, Open/Close/Listing badges, issue overview, and Price Band / Subscription / Issue Size strip.
- **Details Tab**: Issue breakdown, tentative schedule, valuation ratios, lot size cards, reservation table, restated financials, side-by-side **Peer Comparison** table, objects of the issue, promoters, and registrar/lead managers.
- **Subscription Tab**: Category snapshot cards (`QIB`, `NII`, `sNII`, `bNII`, `Retail`, `Employee`, `Overall`) + day-by-day bidding progression table.
- **Allotment Tab**: Allotment & listing dates, registrar info, and direct link to the official registrar allotment portal.

### 3. GMP Trend Tracker (`#/gmp-trend` & `#/gmp-trend/:id`)
- Search by company name, pick from **Open Mainboard** quick-select chips, or enter any numeric `ipo_id`.
- Day-wise GMP trend table (`GMP Date`, `Issue Price`, `GMP`, `Est. Listing Price`, `Est. Profit`, `Fire Rating`, `Trend`, `Last Updated`).
- **Raw JSON Inspector**: Click **`{ } View Details`** on any row to inspect and copy that date's raw JSON payload.

---

## Clone & Run Locally

```bash
git clone https://github.com/Manishkumarbingi/manish-ipo-pulse.git
cd manish-ipo-pulse
npm install
npm run dev
```

Build for production locally:

```bash
npm run build
```

---

## Deploying Future Updates

Every push to `main` automatically triggers [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) to build and publish the updated site to GitHub Pages (~30–45 seconds):

```bash
git add .
git commit -m "Describe your changes"
git push
```

---

## Project Structure

```text
manish-ipo-pulse/
├── .github/workflows/deploy.yml   # GitHub Actions CI/CD to GitHub Pages
├── index.html                     # App entry & custom SVG crest favicon
├── vite.config.js                 # Vite config
└── src/
    ├── main.jsx                   # React root
    ├── App.jsx                    # Router, personalized header & footer
    ├── styles.css                 # Desktop & mobile-responsive styles
    ├── pages/
    │   ├── HomePage.jsx           # Live IPO Dashboard
    │   ├── IpoDetailsPage.jsx     # IPO Details, Subscription & Allotment tabs
    │   └── GmpTrackerPage.jsx     # Day-wise GMP Trend table & JSON modal
    └── utils/
        └── ipoHelpers.jsx         # API helpers, formatters & HTML sanitizer
```

---

Crafted by **Bingi Manish Kumar**
