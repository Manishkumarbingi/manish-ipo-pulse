import React from 'react';

export const API_BASE = 'https://webnodejs.investorgain.com/cloud/v2';
export const LOGO_BASE = 'https://www.chittorgarh.net/images/ipo/';
export const GMP_HISTORY_REMOTE_URL =
  'https://raw.githubusercontent.com/Manishkumarbingi/manish-ipo-pulse/gmp-data/gmp-history.json';
export const GMP_HISTORY_LOCAL_URL = './gmp-history.json';

export async function fetchRecordedGmpHistory() {
  try {
    const remoteRes = await fetch(`${GMP_HISTORY_REMOTE_URL}?t=${Date.now()}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (remoteRes.ok) {
      const json = await remoteRes.json();
      if (json && typeof json.ipos === 'object') return json;
    }
  } catch {
    // Fall back to local bundled snapshot if gmp-data branch is not created yet
  }

  try {
    const localRes = await fetch(GMP_HISTORY_LOCAL_URL, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (localRes.ok) {
      const json = await localRes.json();
      if (json && typeof json.ipos === 'object') return json;
    }
  } catch {
    // Ignore
  }

  return { updatedAt: '', ipos: {} };
}

export function sanitizeRichHtml(rawHtml = '') {
  if (!rawHtml) return '';
  let cleaned = String(rawHtml)
    .replace(/&#8377;/g, '₹')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<button\b[^>]*data-bs-toggle[^>]*>[\s\S]*?<\/button>/gi, '');

  // Unwrap internal portal links while keeping PDF/document links intact
  cleaned = cleaned.replace(
    /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (full, href, inner) => {
      if (/\.pdf(\?|$)/i.test(href)) {
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
      }
      return inner;
    }
  );

  // Remove external site branding text if present inside HTML descriptions
  cleaned = cleaned.replace(/\b(?:Team\s+)?Investor\s*Gain(?:\.com|'s)?\b/gi, '');
  return cleaned.trim();
}

export function formatShortDateWithOrdinal(isoOrStr = '') {
  if (!isoOrStr) return '';
  // If already formatted like "23rd Dec 2026", return uppercase
  if (/[a-zA-Z]/.test(isoOrStr) && !isoOrStr.includes('T')) {
    return stripHtmlAndDecode(isoOrStr).toUpperCase();
  }
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return String(isoOrStr).toUpperCase();
  const day = d.getUTCDate();
  const mod10 = day % 10;
  const mod100 = day % 100;
  const suffix =
    mod10 === 1 && mod100 !== 11
      ? 'ST'
      : mod10 === 2 && mod100 !== 12
      ? 'ND'
      : mod10 === 3 && mod100 !== 13
      ? 'RD'
      : 'TH';
  const month = d
    .toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
    .toUpperCase();
  const year = d.getUTCFullYear();
  return `${day}${suffix} ${month} ${year}`;
}

export function getIndianFinancialYear(date = new Date()) {
  const month = date.getMonth() + 1; // 1-12
  const year = date.getFullYear();
  const fyStart = month >= 4 ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  return { month, year, fy: `${fyStart}-${fyEndShort}` };
}

export function toIpoSlug(name = '') {
  const s = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!s) return 'ipo';
  return s.endsWith('-ipo') ? s : `${s}-ipo`;
}

export function isPlainLeftClick(e) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

export function isMainboardCategory(cat = '') {
  const normalized = String(cat).trim().toLowerCase();
  return normalized === 'mainline' || normalized === 'ipo' || normalized === 'mainboard';
}

export function formatCategoryLabel(cat = '') {
  if (isMainboardCategory(cat)) return 'Mainboard';
  return cat || 'IPO';
}

export function normalizeStatusGroup(code = '') {
  const upper = String(code).toUpperCase();
  if (upper === 'LP' || upper === 'LN' || upper === 'L') return 'L';
  return upper;
}

export function statusMeta(code) {
  switch ((code || '').toUpperCase()) {
    case 'O':
      return { code: 'O', label: 'Open', badgeClass: 'badge-open', pillBg: '#16a34a' };
    case 'C':
      return { code: 'C', label: 'Close', badgeClass: 'badge-close-blue', pillBg: '#2563eb' };
    case 'CT':
      return { code: 'CT', label: 'Closing Today', badgeClass: 'badge-ct-red', pillBg: '#dc2626' };
    case 'U':
      return { code: 'U', label: 'Upcoming', badgeClass: 'badge-upcoming-amber', pillBg: '#eab308' };
    case 'L':
    case 'LP':
    case 'LN':
      return { code: 'L', label: 'Listed', badgeClass: 'badge-listed-cyan', pillBg: '#06b6d4' };
    default:
      return code
        ? { code, label: code, badgeClass: 'badge-neutral', pillBg: '#64748b' }
        : null;
  }
}

export function formatNumberINR(value) {
  if (value === null || value === undefined || value === '' || value === '--') return '--';
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function parseOptionalNumber(val) {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  if (
    trimmed === '' ||
    trimmed === '--' ||
    trimmed === '-' ||
    trimmed.toLowerCase() === 'na' ||
    trimmed.toLowerCase() === 'n/a'
  ) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

/**
 * Extracts GMP & percentage from a `data-read/331` row while strictly
 * distinguishing genuine `0` GMP (`"0"` / `"0.00"`) from missing/null/stripped fields.
 */
export function extractReportRowGmp(row = {}) {
  const priceParsed = parseOptionalNumber(row['Price (₹)']);
  const price = priceParsed !== null && priceParsed > 0 ? priceParsed : 0;
  const pctParsed = parseOptionalNumber(row['~gmp_percent_calc']);
  const maxGmpParsed = parseOptionalNumber(row['~max_gmp1']);

  if (price > 0) {
    if (pctParsed === null) {
      return { hasValidGmp: false, gmp: null, gmpPct: null, price };
    }
    const gmp = Math.round(((price * pctParsed) / 100) * 2) / 2;
    return { hasValidGmp: true, gmp, gmpPct: pctParsed, price };
  }

  // Price is TBA / 0: fall back to ~max_gmp1 only if explicitly present as a valid number
  if (maxGmpParsed !== null) {
    return {
      hasValidGmp: true,
      gmp: maxGmpParsed,
      gmpPct: pctParsed ?? 0,
      price: 0,
    };
  }

  return { hasValidGmp: false, gmp: null, gmpPct: null, price: 0 };
}

/**
 * Returns true if at least one row in `reportTableData` still provides
 * usable `~gmp_percent_calc` or `~max_gmp1` fields.
 */
export function hasGmpFieldsInReport(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  return rows.some((r) => extractReportRowGmp(r).hasValidGmp);
}

export function stripHtmlAndDecode(str = '') {
  if (!str) return '';
  return String(str)
    .replace(/<[^>]+>/g, '')
    .replace(/&#8377;/g, '₹')
    .replace(/&#128293;/g, '🔥')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

export function countFireRating(ratingHtml = '') {
  if (!ratingHtml) return 0;
  const matches = String(ratingHtml).match(/&#128293;|🔥/g);
  return matches ? matches.length : 0;
}

export function parseNumericSize(sizeStr = '') {
  const cleaned = stripHtmlAndDecode(sizeStr).replace(/[₹,\sCr]/gi, '');
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? -1 : num;
}

export function parseSubMultiplier(subStr = '') {
  const cleaned = stripHtmlAndDecode(subStr).replace(/x/gi, '').trim();
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? -1 : num;
}

export function FireRating({ rating, showEmpty = true }) {
  const count = Math.max(0, Math.min(5, Number(rating) || 0));
  if (count === 0) {
    return <span style={{ color: 'var(--text-muted)' }}>{showEmpty ? '--' : ''}</span>;
  }
  return (
    <span className="fire-wrap" title={`Fire Rating: ${count} / 5`}>
      {Array.from({ length: 5 }).map((_, idx) => (
        <span key={idx} className={idx < count ? '' : 'fire-dim'}>
          🔥
        </span>
      ))}
    </span>
  );
}
