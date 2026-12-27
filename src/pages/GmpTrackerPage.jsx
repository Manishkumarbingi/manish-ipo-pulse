import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  API_BASE,
  getIndianFinancialYear,
  isMainboardCategory,
  formatCategoryLabel,
  statusMeta,
  formatNumberINR,
  stripHtmlAndDecode,
  toIpoSlug,
  isPlainLeftClick,
  FireRating,
} from '../utils/ipoHelpers.jsx';

function toDdMmYyyy(isoStr = '') {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function extractCompanyNameFromHtml(tableHtml) {
  if (!tableHtml) return '';
  const match = tableHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
  if (!match) return '';
  return match[1]
    .replace(/<[^>]+>/g, '')
    .replace(/Daily GMP Trend/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractRowBadgesFromHtml(tableHtml) {
  if (!tableHtml || typeof DOMParser === 'undefined') return [];
  try {
    const doc = new DOMParser().parseFromString(tableHtml, 'text/html');
    const trs = Array.from(doc.querySelectorAll('tbody tr'));
    return trs.map((tr) => {
      const firstTd = tr.querySelector('td');
      if (!firstTd) return [];
      return Array.from(firstTd.querySelectorAll('.gmp-badge')).map((el) => ({
        text: el.textContent.trim(),
        cls: el.className || '',
      }));
    });
  } catch {
    return [];
  }
}

function getTrendBadgeClass(trendDir = '') {
  const lower = trendDir.toLowerCase();
  if (lower.includes('up')) return 'trend-badge trend-up';
  if (lower.includes('down')) return 'trend-badge trend-down';
  if (lower.includes('volat')) return 'trend-badge trend-volatile';
  return 'trend-badge trend-stable';
}

function SyntaxHighlightedJson({ data }) {
  const jsonStr = useMemo(() => JSON.stringify(data, null, 2), [data]);

  const tokens = useMemo(() => {
    const regex =
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;
    const parts = [];
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(jsonStr)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: 'plain', text: jsonStr.slice(lastIndex, match.index) });
      }
      const token = match[0];
      let cls = 'json-number';
      if (/^"/.test(token)) {
        cls = /:$/.test(token) ? 'json-key' : 'json-string';
      } else if (/true|false/.test(token)) {
        cls = 'json-boolean';
      } else if (/null/.test(token)) {
        cls = 'json-null';
      }
      parts.push({ type: cls, text: token });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < jsonStr.length) {
      parts.push({ type: 'plain', text: jsonStr.slice(lastIndex) });
    }
    return parts;
  }, [jsonStr]);

  return (
    <pre className="json-pre">
      {tokens.map((part, i) =>
        part.type === 'plain' ? (
          <React.Fragment key={i}>{part.text}</React.Fragment>
        ) : (
          <span key={i} className={part.type}>
            {part.text}
          </span>
        )
      )}
    </pre>
  );
}

export default function GmpTrackerPage({
  routeIpoId,
  onNavigateHome,
  onNavigateIpo,
  onOpenIpoDetails,
}) {
  const [ipoDirectory, setIpoDirectory] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [ipoIdInput, setIpoIdInput] = useState(routeIpoId || '');
  const [activeIpoId, setActiveIpoId] = useState(routeIpoId || '');

  const [gmpResponse, setGmpResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [lastRefreshedAt, setLastRefreshedAt] = useState('');

  const [selectedRowJson, setSelectedRowJson] = useState(null);
  const [selectedRowSeq, setSelectedRowSeq] = useState(null);
  const [copied, setCopied] = useState(false);

  const searchWrapRef = useRef(null);

  // Sync if routeIpoId changes via URL navigation
  useEffect(() => {
    const nextId = routeIpoId ? String(routeIpoId) : '';
    if (nextId !== String(activeIpoId)) {
      setIpoIdInput(nextId);
      setActiveIpoId(nextId);
      if (!nextId) {
        setSearchQuery('');
        setGmpResponse(null);
        setError('');
      }
    }
  }, [routeIpoId, activeIpoId]);

  // Close search dropdown when clicking outside
  useEffect(() => {
    function handleOutsideClick(e) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Close JSON modal on Escape
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setSelectedRowJson(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Load IPO Directory for Search
  useEffect(() => {
    let cancelled = false;
    async function loadDirectory() {
      const { month, year, fy } = getIndianFinancialYear();
      const map = new Map();

      try {
        const [listRes, reportRes] = await Promise.allSettled([
          fetch(`${API_BASE}/ipo/list-read`, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }),
          fetch(`${API_BASE}/report/data-read/331/1/${month}/${year}/${fy}/0/all`, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }),
        ]);

        if (listRes.status === 'fulfilled' && listRes.value.ok) {
          const listJson = await listRes.value.json();
          for (const item of listJson.ipoList || []) {
            if (item.id) {
              map.set(String(item.id), {
                id: String(item.id),
                name: item.company_short_name || `IPO #${item.id}`,
                category: formatCategoryLabel(item.ipo_category || item.issue_category || 'IPO'),
                status: item.ipo_status || '',
              });
            }
          }
        }

        if (reportRes.status === 'fulfilled' && reportRes.value.ok) {
          const repJson = await reportRes.value.json();
          for (const row of repJson.reportTableData || []) {
            const id = row['~id'] ? String(row['~id']) : '';
            if (id && !map.has(id)) {
              map.set(id, {
                id,
                name: row['~ipo_name'] || `IPO #${id}`,
                category: formatCategoryLabel(row['~IPO_Category'] || row['~ipo_category1'] || 'IPO'),
                status: row['~ipo_status1'] || '',
              });
            }
          }
        }

        if (!cancelled) {
          const items = Array.from(map.values());
          setIpoDirectory(items);

          if (routeIpoId) {
            const match = items.find((x) => x.id === String(routeIpoId));
            if (match) setSearchQuery(match.name);
          }
        }
      } catch {
        // Directory is optional convenience
      }
    }

    loadDirectory();
    return () => {
      cancelled = true;
    };
  }, [refreshTick, routeIpoId]);

  // Fetch GMP Trend data from `/ipo/ipo-detail-read/{id}` (`gmpData`) whenever activeIpoId or refreshTick changes
  useEffect(() => {
    if (!activeIpoId) return;
    let cancelled = false;

    async function fetchGmpTrend() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(
          `${API_BASE}/ipo/ipo-detail-read/${encodeURIComponent(activeIpoId)}`,
          {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} while fetching IPO ID ${activeIpoId}`);
        }
        const data = await res.json();
        if (cancelled) return;

        const gmpList = Array.isArray(data.gmpData)
          ? data.gmpData
          : Array.isArray(data.ipoGmpData)
          ? data.ipoGmpData
          : null;

        if (data.msg !== 1 || !gmpList) {
          setGmpResponse(null);
          setError(data.error || `No GMP data returned for IPO ID "${activeIpoId}".`);
        } else {
          setGmpResponse({ ...data, resolvedGmpList: gmpList });
          setLastRefreshedAt(
            new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        }
      } catch (err) {
        if (!cancelled) {
          setGmpResponse(null);
          setError(err.message || 'Failed to fetch GMP trend data.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchGmpTrend();
    return () => {
      cancelled = true;
    };
  }, [activeIpoId, refreshTick]);

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ipoDirectory.slice(0, 25);
    return ipoDirectory
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.id.includes(q) ||
          item.category.toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [ipoDirectory, searchQuery]);

  const quickPickIpos = useMemo(() => {
    return ipoDirectory.filter(
      (x) => (x.status === 'O' || x.status === 'CT') && isMainboardCategory(x.category)
    );
  }, [ipoDirectory]);

  const matchedDirectoryItem = useMemo(
    () => ipoDirectory.find((x) => x.id === String(activeIpoId)),
    [ipoDirectory, activeIpoId]
  );

  const ipoMeta = gmpResponse?.ipoData?.[0] || null;

  const companyName = useMemo(() => {
    if (ipoMeta?.company_short_name) return ipoMeta.company_short_name;
    const fromHtml = extractCompanyNameFromHtml(gmpResponse?.ipoGmpTable);
    if (fromHtml) return fromHtml;
    if (matchedDirectoryItem?.name) return matchedDirectoryItem.name;
    return `IPO #${activeIpoId}`;
  }, [ipoMeta, gmpResponse, matchedDirectoryItem, activeIpoId]);

  const gmpRows = gmpResponse?.resolvedGmpList || gmpResponse?.gmpData || gmpResponse?.ipoGmpData || [];
  const latestRow = gmpRows[0] || null;

  const rowBadges = useMemo(() => {
    const htmlBadges = extractRowBadgesFromHtml(gmpResponse?.ipoGmpTable);
    if (htmlBadges.length > 0) return htmlBadges;

    const openDt = toDdMmYyyy(ipoMeta?.issue_open_date || ipoMeta?.issue_open_dt);
    const closeDt = toDdMmYyyy(ipoMeta?.issue_close_date || ipoMeta?.issue_end_dt);

    return gmpRows.map((r) => {
      const list = [];
      if (r.total && String(r.total).trim() !== '' && String(r.total) !== '0') {
        list.push({ text: `Sub: ${r.total}x`, cls: 'sub' });
      }
      if (openDt && r.gmp_date === openDt) {
        list.push({ text: 'O', cls: 'open' });
      }
      if (closeDt && r.gmp_date === closeDt) {
        list.push({ text: 'C', cls: 'close' });
      }
      return list;
    });
  }, [gmpResponse, ipoMeta, gmpRows]);

  const latestPctStr = useMemo(() => {
    if (!latestRow) return '0.00';
    return (
      latestRow.gmp_percent_raw ??
      (stripHtmlAndDecode(latestRow.gmp_percent_calc || '').replace(/[()%]/g, '') || '0.00')
    );
  }, [latestRow]);

  const latestTrendLabel = useMemo(() => {
    if (!latestRow) return 'N/A';
    if (latestRow.trend_dir) return latestRow.trend_dir;
    if (gmpRows.length <= 1) return 'Initial';
    const curr = parseFloat(latestRow.gmp) || 0;
    const prev = parseFloat(gmpRows[1]?.gmp) || 0;
    if (curr > prev) return 'Upward';
    if (curr < prev) return 'Downward';
    return 'Stable';
  }, [latestRow, gmpRows]);

  const commentaryText = useMemo(() => {
    const raw = latestRow?.trend_ai_commentary || latestRow?.gmp_compare_desc || '';
    if (!raw) return '';
    return stripHtmlAndDecode(raw)
      .replace(/Bookmark this page[^.]*\./gi, '')
      .replace(/Investor\s*Gain(?:'s|\.com)?\s*/gi, '')
      .trim()
      .replace(/^([a-z])/, (m) => m.toUpperCase());
  }, [latestRow]);

  const gmpStats = useMemo(() => {
    if (!gmpRows.length) return { min: 0, max: 0 };
    const nums = gmpRows.map((r) => parseFloat(r.gmp)).filter((n) => !Number.isNaN(n));
    if (!nums.length) return { min: 0, max: 0 };
    return {
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }, [gmpRows]);

  function selectIpoId(id, name) {
    const strId = String(id);
    if (name !== undefined) setSearchQuery(name);
    setIpoIdInput(strId);
    if (String(activeIpoId) === strId) {
      setRefreshTick((t) => t + 1);
    } else {
      setActiveIpoId(strId);
      onNavigateIpo?.(strId);
    }
    setDropdownOpen(false);
  }

  function handleSelectIpo(item) {
    selectIpoId(item.id, item.name);
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    const trimmedId = ipoIdInput.trim();
    if (!trimmedId) return;
    selectIpoId(trimmedId);
  }

  function handleRefresh() {
    setRefreshTick((t) => t + 1);
  }

  async function handleCopyJson() {
    if (!selectedRowJson) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(selectedRowJson, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // fallback ignored
    }
  }

  return (
    <div>
      {/* Breadcrumb / Back bar */}
      <div className="subpage-bar">
        <a
          href="#/"
          className="back-link-btn"
          onClick={(e) => {
            if (isPlainLeftClick(e)) {
              e.preventDefault();
              onNavigateHome();
            }
          }}
        >
          ← Back to Live IPO Dashboard
        </a>
        {activeIpoId && onOpenIpoDetails && (
          <a
            href={`#/ipo/${toIpoSlug(companyName)}/${activeIpoId}/`}
            className="secondary-btn sm"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onOpenIpoDetails(activeIpoId, companyName);
              }
            }}
          >
            ⓘ View IPO Details →
          </a>
        )}
      </div>

      {/* Search + ID Input Form */}
      <section className="control-card">
        <form className="control-grid" onSubmit={handleFormSubmit}>
          {/* Search by IPO Name */}
          <div className="field-group" ref={searchWrapRef}>
            <label className="field-label" htmlFor="ipo-name-search">
              Search IPO by Name
            </label>
            <div className="input-wrap">
              <input
                id="ipo-name-search"
                type="text"
                className="text-input"
                placeholder="Search company name (e.g. Carlsberg, InCred, Transline)..."
                value={searchQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                autoComplete="off"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="clear-btn"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    setDropdownOpen(true);
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            {dropdownOpen && (
              <div className="search-dropdown">
                {filteredDirectory.length === 0 ? (
                  <div className="dropdown-empty">
                    No matching IPO in current list — enter any numeric IPO ID on the right!
                  </div>
                ) : (
                  filteredDirectory.map((item) => {
                    const st = statusMeta(item.status);
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`dropdown-item ${item.id === activeIpoId ? 'active' : ''}`}
                        onClick={() => handleSelectIpo(item)}
                      >
                        <span className="dropdown-name">{item.name}</span>
                        <span className="dropdown-meta">
                          <span className="badge badge-neutral">{item.category}</span>
                          {st && (
                            <span
                              className="status-code-pill"
                              style={{ backgroundColor: st.pillBg }}
                              title={st.label}
                            >
                              {st.code}
                            </span>
                          )}
                          <span className="id-tag">#{item.id}</span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Direct IPO ID Input */}
          <div className="field-group">
            <label className="field-label" htmlFor="ipo-id-input">
              IPO ID
            </label>
            <div className="input-wrap">
              <input
                id="ipo-id-input"
                type="text"
                inputMode="numeric"
                className="text-input mono"
                placeholder="e.g. 2343"
                value={ipoIdInput}
                onChange={(e) => setIpoIdInput(e.target.value.replace(/[^\d]/g, ''))}
              />
            </div>
          </div>

          {/* Submit + Refresh */}
          <div className="action-btn-group">
            <button
              type="submit"
              className="primary-btn"
              disabled={loading || !ipoIdInput.trim()}
            >
              {loading ? 'Fetching…' : 'Fetch GMP Trend'}
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleRefresh}
              disabled={loading || !activeIpoId}
              title="Re-fetch latest GMP & IPO list"
            >
              <span className={loading ? 'spin-icon' : ''}>↻</span>
              Refresh
            </button>
          </div>
        </form>

        {/* Quick Picks (Open & Closing Today Mainboard Only) */}
        {quickPickIpos.length > 0 && (
          <div
            className={`quick-picks ${activeIpoId ? 'is-compact-scroll' : 'is-expanded'}`}
          >
            <span className="quick-label">Open Mainboard:</span>
            {quickPickIpos.map((item) => {
              const st = statusMeta(item.status);
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`chip-btn ${item.id === String(activeIpoId) ? 'selected' : ''}`}
                  onClick={() => handleSelectIpo(item)}
                >
                  {item.name} ({item.id}){st ? ` • ${st.label}` : ''}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Empty / Error / Loading States */}
      {!activeIpoId && !loading && !error && (
        <div className="state-box">
          Select an IPO from the search bar, click an <strong>Open Mainboard</strong> chip above, or
          enter an IPO ID to view its day-wise GMP trend.
        </div>
      )}

      {error && <div className="state-box state-error">{error}</div>}

      {!error && loading && !gmpResponse && (
        <div className="state-box">Loading GMP trend history for IPO #{activeIpoId}…</div>
      )}

      {/* Summary Banner + Classic Table */}
      {!error && gmpResponse && (
        <>
          <section className="summary-section">
            <div className="ipo-banner">
              <div className="ipo-banner-top">
                <div className="ipo-heading">
                  <h2>{companyName} IPO GMP Trend</h2>
                  <span className="id-tag">IPO ID: {activeIpoId}</span>
                  {matchedDirectoryItem?.category && (
                    <span className="badge badge-neutral">{matchedDirectoryItem.category}</span>
                  )}
                  {matchedDirectoryItem?.status && statusMeta(matchedDirectoryItem.status) && (
                    <span
                      className="status-code-pill"
                      style={{ backgroundColor: statusMeta(matchedDirectoryItem.status).pillBg }}
                    >
                      {statusMeta(matchedDirectoryItem.status).label}
                    </span>
                  )}
                </div>
                {gmpResponse.currentTime && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Server Time: <strong>{gmpResponse.currentTime}</strong>
                  </span>
                )}
              </div>

              {latestRow && (
                <div className="kpi-grid">
                  <div className="kpi-box">
                    <div className="kpi-title">Issue Price</div>
                    <div className="kpi-value">
                      {Number(latestRow.max_ipo_price) > 0
                        ? `₹${formatNumberINR(latestRow.max_ipo_price)}`
                        : 'TBA'}
                    </div>
                    <div className="kpi-sub">Upper Price Band</div>
                  </div>

                  <div className="kpi-box">
                    <div className="kpi-title">Latest GMP</div>
                    <div
                      className={`kpi-value ${
                        parseFloat(latestRow.gmp) > 0
                          ? 'val-pos'
                          : parseFloat(latestRow.gmp) < 0
                          ? 'val-neg'
                          : ''
                      }`}
                    >
                      ₹{formatNumberINR(latestRow.gmp)}{' '}
                      <span style={{ fontSize: '0.86rem' }}>({latestPctStr}%)</span>
                    </div>
                    <div className="kpi-sub">{latestRow.last_updated_gmp || latestRow.gmp_date}</div>
                  </div>

                  <div className="kpi-box">
                    <div className="kpi-title">Est. Listing Price</div>
                    <div className="kpi-value">
                      {Number(latestRow.estimated_listing_price) > 0
                        ? `₹${formatNumberINR(latestRow.estimated_listing_price)}`
                        : '--'}
                    </div>
                    <div className="kpi-sub">
                      Est. Profit/Lot:{' '}
                      <strong>₹{formatNumberINR(latestRow.est_profit || '0')}</strong>
                    </div>
                  </div>

                  <div className="kpi-box">
                    <div className="kpi-title">Fire Rating</div>
                    <div className="kpi-value">
                      <FireRating rating={latestRow.gmp_rating} />
                    </div>
                    <div className="kpi-sub">Rating: {latestRow.gmp_rating || 0} / 5</div>
                  </div>

                  <div className="kpi-box">
                    <div className="kpi-title">GMP Range ({gmpRows.length} Days)</div>
                    <div className="kpi-value">
                      ₹{formatNumberINR(gmpStats.min)} – ₹{formatNumberINR(gmpStats.max)}
                    </div>
                    <div className="kpi-sub">Trend: {latestTrendLabel}</div>
                  </div>
                </div>
              )}

              {commentaryText && <div className="ai-commentary">{commentaryText}</div>}
            </div>
          </section>

          {/* Day-wise GMP Trend Table */}
          <section className="table-card">
            <div className="table-card-header">
              <div className="table-card-title">
                <span>📊 {companyName} — Day-wise GMP Trend</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                {lastRefreshedAt && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Refreshed at {lastRefreshedAt}
                  </span>
                )}
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {gmpRows.length} {gmpRows.length === 1 ? 'Day' : 'Days'} Tracked
                </span>
                <button
                  type="button"
                  className="secondary-btn sm"
                  onClick={handleRefresh}
                  disabled={loading}
                >
                  <span className={loading ? 'spin-icon' : ''}>↻</span>
                  {loading ? 'Refreshing…' : 'Refresh GMP'}
                </button>
              </div>
            </div>

            {gmpRows.length === 0 ? (
              <div className="state-box" style={{ border: 'none' }}>
                No day-wise GMP records available yet for this IPO.
              </div>
            ) : (
              <div className="table-scroll">
                <table className="gmp-table">
                  <thead>
                    <tr>
                      <th>GMP Date</th>
                      <th className="num">Issue Price</th>
                      <th className="num">GMP</th>
                      <th className="num">Est. Listing Price</th>
                      <th className="num">Est. Profit</th>
                      <th className="center">Fire Rating</th>
                      <th className="center">Trend</th>
                      <th>Last Updated</th>
                      <th className="center">Full Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gmpRows.map((row, idx) => {
                      const gmpNum = parseFloat(row.gmp) || 0;
                      const pctStr =
                        row.gmp_percent_raw ??
                        (stripHtmlAndDecode(row.gmp_percent_calc || '').replace(/[()%]/g, '') ||
                          '0.00');
                      const pctNum = parseFloat(pctStr) || 0;
                      const profitNum = parseFloat(row.est_profit) || 0;
                      const issuePriceNum = parseFloat(row.max_ipo_price) || 0;
                      const estListingNum = parseFloat(row.estimated_listing_price) || 0;

                      const prevRow = gmpRows[idx + 1];
                      const prevGmpNum = prevRow ? parseFloat(prevRow.gmp) || 0 : null;

                      const upDown = row.up_down_status
                        ? row.up_down_status.toUpperCase()
                        : prevGmpNum === null
                        ? 'N'
                        : gmpNum > prevGmpNum
                        ? 'U'
                        : gmpNum < prevGmpNum
                        ? 'D'
                        : 'N';

                      const dirInfo =
                        upDown === 'U'
                          ? { symbol: '▲', cls: 'dir-pill dir-up', label: 'Up' }
                          : upDown === 'D'
                          ? { symbol: '▼', cls: 'dir-pill dir-down', label: 'Down' }
                          : { symbol: '─', cls: 'dir-pill dir-flat', label: 'Flat' };

                      const computedTrend =
                        row.trend_dir ||
                        (prevGmpNum === null
                          ? 'Initial'
                          : gmpNum > prevGmpNum
                          ? 'Upward'
                          : gmpNum < prevGmpNum
                          ? 'Downward'
                          : 'Stable');

                      const badgesForRow = rowBadges[idx] || [];
                      const isLatest = row.gmp_active_record_flag === 1 || idx === 0;

                      return (
                        <tr
                          key={row.id || `${row.gmp_date}-${idx}`}
                          className={isLatest ? 'latest-row' : ''}
                        >
                          <td>
                            <div className="date-cell">
                              <span className="date-main">
                                {row.gmp_date}
                                {isLatest && <span className="badge badge-open">Latest</span>}
                              </span>
                              {badgesForRow.length > 0 && (
                                <div className="badge-row">
                                  {badgesForRow.map((b, bIdx) => {
                                    let bCls = 'badge badge-sub';
                                    if (b.cls.includes('open')) bCls = 'badge badge-open';
                                    else if (b.cls.includes('close')) bCls = 'badge badge-close';
                                    return (
                                      <span key={bIdx} className={bCls}>
                                        {b.text}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </td>

                          <td className="num">
                            {issuePriceNum > 0 ? `₹${formatNumberINR(row.max_ipo_price)}` : '--'}
                          </td>

                          <td className="num">
                            <span
                              className={
                                gmpNum > 0 ? 'val-pos' : gmpNum < 0 ? 'val-neg' : 'val-flat'
                              }
                            >
                              ₹{formatNumberINR(row.gmp)}
                            </span>
                            <span className={dirInfo.cls} title={`Movement: ${dirInfo.label}`}>
                              {dirInfo.symbol}
                            </span>
                          </td>

                          <td className="num">
                            {estListingNum > 0 ? (
                              <>
                                <strong>₹{formatNumberINR(row.estimated_listing_price)}</strong>{' '}
                                <span
                                  className={
                                    pctNum > 0 ? 'val-pos' : pctNum < 0 ? 'val-neg' : 'val-flat'
                                  }
                                  style={{ fontSize: '0.8rem' }}
                                >
                                  ({pctStr}%)
                                </span>
                              </>
                            ) : (
                              '--'
                            )}
                          </td>

                          <td
                            className={`num ${
                              profitNum > 0 ? 'val-pos' : profitNum < 0 ? 'val-neg' : 'val-flat'
                            }`}
                          >
                            {row.est_profit !== '' && row.est_profit !== null
                              ? `₹${formatNumberINR(row.est_profit)}`
                              : '--'}
                          </td>

                          <td className="center">
                            <FireRating rating={row.gmp_rating} />
                          </td>

                          <td className="center">
                            {computedTrend ? (
                              <span className={getTrendBadgeClass(computedTrend)}>
                                {computedTrend}
                              </span>
                            ) : (
                              '--'
                            )}
                          </td>

                          <td style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {row.last_updated_gmp || row.last_updated || '--'}
                          </td>

                          <td className="center">
                            <button
                              type="button"
                              className="details-btn"
                              onClick={() => {
                                setCopied(false);
                                setSelectedRowSeq(row.Seq ?? gmpRows.length - idx);
                                setSelectedRowJson(row);
                              }}
                            >
                              {'{ }'} View Details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="table-footer">
              <span>* Estimated Profit / Loss is calculated per lot (GMP × Market Lot).</span>
              <span>Click &ldquo;View Details&rdquo; on any row to inspect that date&apos;s raw JSON.</span>
            </div>
          </section>
        </>
      )}

      {/* Raw JSON Modal for Selected Date */}
      {selectedRowJson && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedRowJson(null);
          }}
        >
          <div className="modal-panel" role="dialog" aria-modal="true">
            <div className="modal-header">
              <div>
                <div className="modal-title">
                  {companyName} — Raw JSON ({selectedRowJson.gmp_date})
                </div>
                <div className="modal-subtitle">
                  Record ID: {selectedRowJson.id} • Day #{selectedRowSeq} • Updated:{' '}
                  {selectedRowJson.last_updated_gmp || selectedRowJson.last_updated}
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="copy-btn" onClick={handleCopyJson}>
                  {copied ? '✓ Copied!' : 'Copy JSON'}
                </button>
                <button
                  type="button"
                  className="close-modal-btn"
                  aria-label="Close modal"
                  onClick={() => setSelectedRowJson(null)}
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="modal-body">
              <SyntaxHighlightedJson data={selectedRowJson} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
