# Manish's IPO Pulse — Personal IPO & GMP Desk

Personal Primary Market, Subscription, Allotment & Day-wise GMP Tracker built by **Bingi Manish Kumar**.

## Pages
1. **Home Page (`/`) — Live IPO Dashboard**
   - Filter by `Mainboard`, `SME`, `Open`, `Close`, `Closing Today`, `Upcoming`, `Listed`, and live `Name` search, with internal table `Scroll` lock.
   - Click any **IPO Name** to open its **IPO Details** page (`/ipo/:slug/:id`), or **`📈 GMP Trend →`** to open its **Day-wise GMP Trend** page (`/gmp-trend/:id`).

2. **IPO Details Page (`/ipo/:slug/:id`)**
   - Hero Summary Card + interactive **Details**, **Subscription**, and **Allotment** tabs, including a side-by-side Peer Comparison table.

3. **GMP Trend Tracker Page (`/gmp-trend/:id`)**
   - Search IPOs by name, select from **Open Mainboard** quick-select chips, or enter any numeric `ipo_id`, with a per-date raw JSON inspector.

## Run Locally

```powershell
cd "C:\Users\mbingi\Documents\ipo-gmp-tracker"
npm install
npm run dev
```
