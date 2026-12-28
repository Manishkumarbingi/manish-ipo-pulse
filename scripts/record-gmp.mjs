#!/usr/bin/env node
/**
 * Fetches the live IPO report (`data-read/331`) and merges/upserts
 * each IPO's daily GMP snapshot into a persistent `gmp-history.json` file.
 * Old IPOs that roll off the live report are preserved permanently.
 */

import fs from 'node:fs';
import path from 'node:path';

const API_BASE = 'https://webnodejs.investorgain.com/cloud/v2';

function getIstParts(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const dd = parts.day;
  const mm = parts.month;
  const yyyy = parts.year;
  const monthNum = Number(mm);
  const yearNum = Number(yyyy);
  const fyStart = monthNum >= 4 ? yearNum : yearNum - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');

  const shortMonth = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
  }).format(now);

  const dayPeriod = (parts.dayPeriod || '').toUpperCase();

  return {
    gmpDate: `${dd}-${mm}-${yyyy}`,
    recordedAt: `${dd}-${shortMonth}-${yyyy} ${parts.hour}:${parts.minute} ${dayPeriod} IST`,
    month: monthNum,
    year: yearNum,
    fy: `${fyStart}-${fyEndShort}`,
  };
}

function stripHtml(str = '') {
  return String(str)
    .replace(/<[^>]+>/g, '')
    .replace(/&#8377;/g, '₹')
    .replace(/&#128293;/g, '🔥')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function countFires(html = '') {
  const m = String(html).match(/&#128293;|🔥/g);
  return m ? m.length : 0;
}

function isListedStatus(status = '') {
  const s = String(status).toUpperCase();
  return s === 'L' || s === 'LP' || s === 'LN';
}

function isoToDdMmYyyy(iso = '') {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [yyyy, mm, dd] = iso.slice(0, 10).split('-');
  return `${dd}-${mm}-${yyyy}`;
}

async function main() {
  const targetFile = path.resolve(process.argv[2] || 'public/gmp-history.json');

  let existing = { updatedAt: '', ipos: {} };
  if (fs.existsSync(targetFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
      if (parsed && typeof parsed.ipos === 'object' && parsed.ipos !== null) {
        existing = parsed;
      }
    } catch {
      // Start fresh object if existing file was empty/invalid
    }
  }

  const prevSnapshotJson = JSON.stringify(existing.ipos);
  const ist = getIstParts();

  const url = `${API_BASE}/report/data-read/331/1/${ist.month}/${ist.year}/${ist.fy}/0/all`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; ManishIpoPulseRecorder/1.0)',
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch report 331: HTTP ${res.status}`);
  }

  const json = await res.json();
  if (json.msg !== 1 || !Array.isArray(json.reportTableData)) {
    throw new Error(`Unexpected API payload: ${JSON.stringify(json).slice(0, 200)}`);
  }

  let updatedCount = 0;

  for (const r of json.reportTableData) {
    const id = String(r['~id'] || '').trim();
    if (!id) continue;

    const name = r['~ipo_name'] || stripHtml(r.Name) || `IPO #${id}`;
    const rawCat = String(r['~IPO_Category'] || r['~ipo_category1'] || 'IPO').trim();
    const category =
      rawCat.toLowerCase() === 'ipo' || rawCat.toLowerCase() === 'mainline'
        ? 'Mainboard'
        : rawCat;
    const status = String(r['~ipo_status1'] || '').toUpperCase();
    const listed = isListedStatus(status);

    const priceNum = parseFloat(r['Price (₹)']) || 0;
    const lotNum = parseInt(r.Lot, 10) || 0;
    const pctNum = parseFloat(r['~gmp_percent_calc']) || 0;
    const maxGmpRaw = r['~max_gmp1'];
    const maxGmpNum =
      maxGmpRaw !== undefined && maxGmpRaw !== '' ? parseFloat(maxGmpRaw) : null;

    const gmpNum =
      priceNum > 0
        ? Math.round(((priceNum * pctNum) / 100) * 2) / 2
        : maxGmpNum !== null && !Number.isNaN(maxGmpNum)
        ? maxGmpNum
        : 0;

    const estListingPrice = priceNum > 0 ? Math.round((priceNum + gmpNum) * 100) / 100 : 0;
    const estProfit = lotNum > 0 ? Math.round(gmpNum * lotNum) : 0;
    const rating = countFires(r['&#128293;Rating']);
    const subClean = stripHtml(r.Sub).replace(/x$/i, '').trim();
    const totalSub = subClean && subClean !== '-' ? subClean : '';
    const updatedOn = stripHtml(r['Updated-On']) || ist.recordedAt;

    const prevIpo = existing.ipos[id] || {
      id,
      name,
      category,
      records: [],
    };

    prevIpo.name = name;
    prevIpo.category = category;
    prevIpo.status = status;
    prevIpo.price = priceNum;
    prevIpo.lot = lotNum;
    prevIpo.openDate = isoToDdMmYyyy(r['~Srt_Open']);
    prevIpo.closeDate = isoToDdMmYyyy(r['~Srt_Close']);
    prevIpo.boaDate = isoToDdMmYyyy(r['~Srt_BoA_Dt']);
    prevIpo.listingDate = isoToDdMmYyyy(r['~Str_Listing']);

    // For already-listed IPOs, only seed 1 final listing-day record if no history existed yet.
    // For active/upcoming/closed IPOs, upsert today's IST date row.
    const recordDate = listed ? prevIpo.listingDate || ist.gmpDate : ist.gmpDate;

    if (listed && prevIpo.records.length > 0) {
      existing.ipos[id] = prevIpo;
      continue;
    }

    const rowPayload = {
      gmp_date: recordDate,
      max_ipo_price: priceNum > 0 ? String(priceNum) : '0',
      gmp: String(gmpNum),
      gmp_percent_calc: pctNum.toFixed(2),
      estimated_listing_price: estListingPrice > 0 ? String(estListingPrice) : '0',
      est_profit: lotNum > 0 ? String(estProfit) : '0',
      gmp_rating: rating,
      total: totalSub,
      lot_size: lotNum,
      ipo_status: status,
      last_updated: updatedOn,
      last_updated_gmp: `${updatedOn} (${ist.recordedAt})`,
    };

    const existingIdx = prevIpo.records.findIndex((x) => x.gmp_date === recordDate);
    if (existingIdx >= 0) {
      const old = prevIpo.records[existingIdx];
      const changed =
        old.gmp !== rowPayload.gmp ||
        old.gmp_percent_calc !== rowPayload.gmp_percent_calc ||
        old.max_ipo_price !== rowPayload.max_ipo_price ||
        old.total !== rowPayload.total ||
        old.gmp_rating !== rowPayload.gmp_rating ||
        old.last_updated !== rowPayload.last_updated;

      if (changed) {
        prevIpo.records[existingIdx] = rowPayload;
        updatedCount += 1;
      }
    } else {
      // Prepend newest day first
      prevIpo.records.unshift(rowPayload);
      updatedCount += 1;
    }

    existing.ipos[id] = prevIpo;
  }

  const nextSnapshotJson = JSON.stringify(existing.ipos);
  const hasChanges = prevSnapshotJson !== nextSnapshotJson || !fs.existsSync(targetFile);

  if (hasChanges) {
    existing.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    fs.writeFileSync(targetFile, JSON.stringify(existing, null, 2) + '\n', 'utf8');
    console.log(
      `Saved ${Object.keys(existing.ipos).length} IPOs (${updatedCount} daily records added/updated) -> ${targetFile}`
    );
  } else {
    console.log('No GMP changes detected since last snapshot.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
