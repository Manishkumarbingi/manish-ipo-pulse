# Manish's IPO Pulse — Personal IPO & GMP Desk

Personal Primary Market, Live Subscription, Allotment & Day-wise GMP Tracker crafted by **Bingi Manish Kumar**.

---

## Features & Pages

### 1. Live IPO Dashboard (`#/`)
- Multi-select filter pills (`Mainboard`, `SME`, `Open`, `Close`, `Closing Today`, `Upcoming`, `Listed`, and `Clear`) + instant `Name` search.
- **Scroll Lock Toggle**: Scroll table rows internally with pinned headers and sticky `NAME` column without moving the screen.
- Live `GMP` (`₹` + `%`), Fire Rating (`🔥`), Subscription (`x`), IPO Size, Open/Close/Allotment/Listing dates, and Updated timestamp.
- Click any **IPO Name** to open its **IPO Details** page, or **`📈 GMP Trend →`** to inspect its day-wise GMP history.

### 2. IPO Details Page (`#/ipo/:slug/:id/`)
- **Hero Summary Card**: Company logo, star rating, sector & exchange tags, Open/Close/Listing badges, issue overview, and Price Band / Subscription / Issue Size strip.
- **Details Tab**: Issue breakdown, tentative schedule, valuation ratios, lot size cards, reservation table, restated financials, side-by-side **Peer Comparison** table, objects of the issue, promoters, and registrar/lead managers.
- **Subscription Tab**: Category snapshot cards (`QIB`, `NII`, `sNII`, `bNII`, `Retail`, `Employee`, `Overall`) + day-by-day bidding progression table.
- **Allotment Tab**: Allotment & listing dates, registrar info, and direct link to the official registrar allotment portal.

### 3. GMP Trend Tracker (`#/gmp-trend` & `#/gmp-trend/:id`)
- Starts clean so you can search by company name, pick from **Open Mainboard** quick-select chips, or enter any numeric `ipo_id`.
- Day-wise GMP trend table (`GMP Date`, `Issue Price`, `GMP`, `Est. Listing Price`, `Est. Profit`, `Fire Rating`, `Trend`, `Last Updated`).
- **Raw JSON Inspector**: Click **`{ } View Details`** on any row to inspect and copy that date's raw JSON payload.

### Mobile & Desktop Responsive
- Optimized separately for desktop/laptop wide screens and mobile devices (swipeable filter strips, pinned first columns for horizontal table traversal, and zero card clipping).

---

## Project Structure

```text
ipo-gmp-tracker/
├── .github/workflows/deploy.yml   # Automatic GitHub Pages CI/CD workflow
├── index.html                     # App entry & custom SVG crest favicon
├── vite.config.js                 # Vite config (relative base './' for GitHub Pages)
└── src/
    ├── main.jsx                   # React root
    ├── App.jsx                    # Hash router, personalized header & footer
    ├── styles.css                 # Desktop & mobile-responsive styles
    ├── pages/
    │   ├── HomePage.jsx           # Live IPO Dashboard
    │   ├── IpoDetailsPage.jsx     # IPO Details, Subscription & Allotment tabs
    │   └── GmpTrackerPage.jsx     # Day-wise GMP Trend table & JSON modal
    └── utils/
        └── ipoHelpers.jsx         # API helpers, formatters & HTML sanitizer
```

---

## Run Locally

```powershell
npm install
npm run dev
```

Production build check:

```powershell
npm run build
```

---

## Deployment (GitHub Pages)

This repository includes [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which automatically builds `./dist` and deploys to **GitHub Pages** on every push to `main`.

### One-Time Setup
1. Create a new **Public** repository on GitHub (leave *Add a README* unchecked).
2. In your GitHub repo, go to **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
3. Push the project:
   ```powershell
   git init
   git add .
   git commit -m "Initial commit: Manish's IPO Pulse"
   git branch -M main
   git remote add origin https://github.com/<YOUR-USERNAME>/<YOUR-REPO>.git
   git push -u origin main
   ```

### Pushing Future Updates
```powershell
git add .
git commit -m "Describe your update"
git push
```

---

Crafted by **Bingi Manish Kumar**
