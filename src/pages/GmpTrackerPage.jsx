import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  API_BASE,
  fetchRecordedGmpHistory,
  getIndianFinancialYear,
  isMainboardCategory,
  normalizeStatusGroup,
  formatCategoryLabel,
  statusMeta,
  formatNumberINR,
  stripHtmlAndDecode,
  countFireRating,
  toIpoSlug,
  isPlainLeftClick,
  parseOptionalNumber,
  extractReportRowGmp,
  FireRating,
} from '../utils/ipoHelpers.jsx';

function getTodayIstDdMmYyyy(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.day}-${parts.month}-${parts.year}`;
}

function isoToDdMmYyyy(isoStr = '') {
  if (!isoStr) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(isoStr)) {
    const [yyyy, mm, dd] = isoStr.slice(0, 10).split('-');
    return `${dd}-${mm}-${yyyy}`;
  }
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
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
  const [historyStore, setHistoryStore] = useState({});
  const [historyUpdatedAt, setHistoryUpdatedAt] = useState('');
  const [liveReportMap, setLiveReportMap] = useState({});
  const [fallbackDetailMeta, setFallbackDetailMeta] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [ipoIdInput, setIpoIdInput] = useState(routeIpoId || '');
  const [activeIpoId, setActiveIpoId] = useState(routeIpoId || '');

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
      setFallbackDetailMeta(null);
      if (!nextId) {
        setSearchQuery('');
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

  // Load Recorded GMP History + Live Report 331 + Active IPO Directory in parallel
  useEffect(() => {
    let cancelled = false;

    async function loadDataSources() {
      setLoading(true);
      setError('');
      const { month, year, fy } = getIndianFinancialYear();
      const todayIst = getTodayIstDdMmYyyy();

      try {
        const [histJson, listRes, reportRes] = await Promise.all([
          fetchRecordedGmpHistory(),
          fetch(`${API_BASE}/ipo/list-read`, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }).catch(() => null),
          fetch(`${API_BASE}/report/data-read/331/1/${month}/${year}/${fy}/0/all`, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }).catch(() => null),
        ]);

        if (cancelled) return;

        const savedIpos = histJson?.ipos || {};
        setHistoryStore(savedIpos);
        setHistoryUpdatedAt(histJson?.updatedAt || '');

        const dirMap = new Map();
        const liveMap = {};

        if (listRes && listRes.ok) {
          const listJson = await listRes.json();
          for (const item of listJson.ipoList || []) {
            if (item.id) {
              dirMap.set(String(item.id), {
                id: String(item.id),
                name: item.company_short_name || `IPO #${item.id}`,
                category: formatCategoryLabel(item.ipo_category || item.issue_category || 'IPO'),
                status: item.ipo_status || '',
              });
            }
          }
        }

        if (reportRes && reportRes.ok) {
          const repJson = await reportRes.json();
          for (const row of repJson.reportTableData || []) {
            const id = row['~id'] ? String(row['~id']) : '';
            if (!id) continue;

            const name = row['~ipo_name'] || stripHtmlAndDecode(row.Name) || `IPO #${id}`;
            const category = formatCategoryLabel(
              row['~IPO_Category'] || row['~ipo_category1'] || 'IPO'
            );
            const status = String(row['~ipo_status1'] || '').toUpperCase();
            const isListed = normalizeStatusGroup(status) === 'L';

            if (!dirMap.has(id)) {
              dirMap.set(id, { id, name, category, status });
            } else {
              // Keep status fresher from report 331
              const existingItem = dirMap.get(id);
              dirMap.set(id, { ...existingItem, status: status || existingItem.status });
            }

            const gmpInfo = extractReportRowGmp(row);
            const priceNum = gmpInfo.price;
            const lotNum = parseInt(row.Lot, 10) || 0;
            const gmpNum = gmpInfo.gmp;
            const pctNum = gmpInfo.gmpPct;

            const estListing =
              gmpInfo.hasValidGmp && priceNum > 0
                ? Math.round((priceNum + gmpNum) * 100) / 100
                : 0;
            const estProfit =
              gmpInfo.hasValidGmp && lotNum > 0 ? Math.round(gmpNum * lotNum) : null;
            const rating = countFireRating(row['&#128293;Rating']);
            const subClean = stripHtmlAndDecode(row.Sub).replace(/x$/i, '').trim();
            const totalSub = subClean && subClean !== '-' ? subClean : '';
            const updatedOn = stripHtmlAndDecode(row['Updated-On']) || 'Live';
            const listingDt = isoToDdMmYyyy(row['~Str_Listing']);

            liveMap[id] = {
              id,
              name,
              category,
              status,
              isListed,
              hasValidGmp: gmpInfo.hasValidGmp,
              openDate: isoToDdMmYyyy(row['~Srt_Open']),
              closeDate: isoToDdMmYyyy(row['~Srt_Close']),
              listingDate: listingDt,
              todayRecord: {
                gmp_date: isListed ? listingDt || todayIst : todayIst,
                max_ipo_price: priceNum > 0 ? String(priceNum) : '0',
                gmp: gmpInfo.hasValidGmp ? String(gmpNum) : null,
                gmp_percent_calc: gmpInfo.hasValidGmp ? pctNum.toFixed(2) : null,
                estimated_listing_price: estListing > 0 ? String(estListing) : '0',
                est_profit: estProfit !== null ? String(estProfit) : null,
                gmp_rating: rating,
                total: totalSub,
                lot_size: lotNum,
                ipo_status: status,
                last_updated: updatedOn,
                last_updated_gmp: `${updatedOn} (Live)`,
              },
            };
          }
        }

        // Also include all historical IPOs persisted in gmp-history.json so old IPOs stay searchable forever!
        for (const [savedId, savedEntry] of Object.entries(savedIpos)) {
          if (!dirMap.has(savedId)) {
            dirMap.set(savedId, {
              id: savedId,
              name: savedEntry.name || `IPO #${savedId}`,
              category: formatCategoryLabel(savedEntry.category || 'IPO'),
              status: savedEntry.status || 'L',
            });
          }
        }

        const items = Array.from(dirMap.values());
        setIpoDirectory(items);
        setLiveReportMap(liveMap);
        setLastRefreshedAt(
          new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );

        if (routeIpoId) {
          const match = items.find((x) => x.id === String(routeIpoId));
          if (match) setSearchQuery(match.name);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load GMP history data.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadDataSources();
    return () => {
      cancelled = true;
    };
  }, [refreshTick, routeIpoId]);

  // If user enters an older IPO ID not present in gmp-history.json or liveReportMap, fetch its metadata
  useEffect(() => {
    if (!activeIpoId) return;
    if (historyStore[activeIpoId] || liveReportMap[activeIpoId]) {
      setFallbackDetailMeta(null);
      return;
    }

    let cancelled = false;
    async function fetchOldIpoMeta() {
      try {
        const res = await fetch(
          `${API_BASE}/ipo/ipo-detail-read/${encodeURIComponent(activeIpoId)}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' }
        );
        if (!res.ok) return;
        const json = await res.json();
        const meta = json?.ipoData?.[0];
        if (!cancelled && meta) {
          setFallbackDetailMeta(meta);
        }
      } catch {
        // Ignore
      }
    }
    fetchOldIpoMeta();
    return () => {
      cancelled = true;
    };
  }, [activeIpoId, historyStore, liveReportMap]);

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ipoDirectory.slice(0, 30);
    return ipoDirectory
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.id.includes(q) ||
          item.category.toLowerCase().includes(q)
      )
      .slice(0, 30);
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

  // Merge recorded daily history from `gmp-history.json` with today's live intra-day update
  const resolvedData = useMemo(() => {
    if (!activeIpoId) return null;
    const saved = historyStore[activeIpoId];
    const live = liveReportMap[activeIpoId];

    if (!saved && !live && !fallbackDetailMeta) return null;

    const records = [...(saved?.records || [])];

    if (live?.todayRecord) {
      if (live.hasValidGmp) {
        if (!live.isListed) {
          const idx = records.findIndex((r) => r.gmp_date === live.todayRecord.gmp_date);
          if (idx >= 0) {
            records[idx] = live.todayRecord;
          } else {
            records.unshift(live.todayRecord);
          }
        } else if (records.length === 0) {
          records.push(live.todayRecord);
        }
      } else if (records.length === 0) {
        // Brand-new IPO with no archived history and missing/stripped live GMP fields -> show -- (N/A)
        records.push(live.todayRecord);
      }
    }

    return {
      name:
        live?.name ||
        saved?.name ||
        fallbackDetailMeta?.company_short_name ||
        matchedDirectoryItem?.name ||
        `IPO #${activeIpoId}`,
      category:
        live?.category ||
        saved?.category ||
        formatCategoryLabel(fallbackDetailMeta?.ipo_category_desc || 'IPO'),
      status: live?.status || saved?.status || fallbackDetailMeta?.ipo_status || '',
      openDate:
        live?.openDate ||
        saved?.openDate ||
        isoToDdMmYyyy(fallbackDetailMeta?.issue_open_date || ''),
      closeDate:
        live?.closeDate ||
        saved?.closeDate ||
        isoToDdMmYyyy(fallbackDetailMeta?.issue_close_date || ''),
      records,
    };
  }, [activeIpoId, historyStore, liveReportMap, fallbackDetailMeta, matchedDirectoryItem]);

  const companyName = resolvedData?.name || matchedDirectoryItem?.name || `IPO #${activeIpoId}`;
  const gmpRows = resolvedData?.records || [];
  const latestRow = gmpRows[0] || null;

  const rowBadges = useMemo(() => {
    const openDt = resolvedData?.openDate || '';
    const closeDt = resolvedData?.closeDate || '';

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
  }, [resolvedData, gmpRows]);

  const gmpStats = useMemo(() => {
    if (!gmpRows.length) return { hasStats: false, min: 0, max: 0 };
    const nums = gmpRows.map((r) => parseOptionalNumber(r.gmp)).filter((n) => n !== null);
    if (!nums.length) return { hasStats: false, min: 0, max: 0 };
    return {
      hasStats: true,
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }, [gmpRows]);

  const latestTrendLabel = useMemo(() => {
    if (!latestRow) return 'N/A';
    const curr = parseOptionalNumber(latestRow.gmp);
    if (curr === null) return 'N/A';
    if (gmpRows.length <= 1) return 'Initial';
    const prev = parseOptionalNumber(gmpRows[1]?.gmp);
    if (prev === null) return 'Initial';
    if (curr > prev) return 'Upward';
    if (curr < prev) return 'Downward';
    return 'Stable';
  }, [latestRow, gmpRows]);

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
                placeholder="Search company name..."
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
                    No matching IPO in recorded directory — enter any numeric IPO ID on the right!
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
                placeholder="e.g. 1893"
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
              disabled={loading}
              title="Re-fetch latest recorded history & live GMP"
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

      {!error && activeIpoId && loading && !resolvedData && (
        <div className="state-box">Loading GMP trend history for IPO #{activeIpoId}…</div>
      )}

      {!error && activeIpoId && !loading && !resolvedData && (
        <div className="state-box">
          No recorded GMP history found yet for IPO ID <strong>#{activeIpoId}</strong>.
        </div>
      )}

      {/* Summary Banner + Day-wise GMP Table */}
      {!error && activeIpoId && resolvedData && (
        <>
          <section className="summary-section">
            <div className="ipo-banner">
              <div className="ipo-banner-top">
                <div className="ipo-heading">
                  <h2>{companyName} IPO GMP Trend</h2>
                  <span className="id-tag">IPO ID: {activeIpoId}</span>
                  {resolvedData.category && (
                    <span className="badge badge-neutral">{resolvedData.category}</span>
                  )}
                  {resolvedData.status && statusMeta(resolvedData.status) && (
                    <span
                      className="status-code-pill"
                      style={{ backgroundColor: statusMeta(resolvedData.status).pillBg }}
                    >
                      {statusMeta(resolvedData.status).label}
                    </span>
                  )}
                </div>
                {historyUpdatedAt && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Archive Sync:{' '}
                    <strong>
                      {new Date(historyUpdatedAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </strong>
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
                    {parseOptionalNumber(latestRow.gmp) === null ? (
                      <div className="kpi-value" style={{ color: 'var(--text-muted)' }}>
                        -- <span style={{ fontSize: '0.86rem' }}>(N/A)</span>
                      </div>
                    ) : (
                      <div
                        className={`kpi-value ${
                          parseOptionalNumber(latestRow.gmp) > 0
                            ? 'val-pos'
                            : parseOptionalNumber(latestRow.gmp) < 0
                            ? 'val-neg'
                            : ''
                        }`}
                      >
                        ₹{formatNumberINR(latestRow.gmp)}{' '}
                        <span style={{ fontSize: '0.86rem' }}>
                          ({latestRow.gmp_percent_calc ?? '0.00'}%)
                        </span>
                      </div>
                    )}
                    <div className="kpi-sub">{latestRow.last_updated || latestRow.gmp_date}</div>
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
                      <strong>
                        {parseOptionalNumber(latestRow.est_profit) !== null
                          ? `₹${formatNumberINR(latestRow.est_profit)}`
                          : '--'}
                      </strong>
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
                      {gmpStats.hasStats
                        ? `₹${formatNumberINR(gmpStats.min)} – ₹${formatNumberINR(gmpStats.max)}`
                        : '--'}
                    </div>
                    <div className="kpi-sub">Trend: {latestTrendLabel}</div>
                  </div>
                </div>
              )}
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
                No recorded daily GMP snapshots for this older IPO yet. All active and upcoming IPOs
                are automatically archived daily.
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
                      const gmpParsed = parseOptionalNumber(row.gmp);
                      const hasRowGmp = gmpParsed !== null;
                      const gmpNum = gmpParsed ?? 0;
                      const pctParsed = parseOptionalNumber(row.gmp_percent_calc);
                      const pctStr = pctParsed !== null ? pctParsed.toFixed(2) : null;
                      const pctNum = pctParsed ?? 0;
                      const profitParsed = parseOptionalNumber(row.est_profit);
                      const profitNum = profitParsed ?? 0;
                      const issuePriceNum = parseFloat(row.max_ipo_price) || 0;
                      const estListingNum = parseFloat(row.estimated_listing_price) || 0;

                      const prevRow = gmpRows[idx + 1];
                      const prevGmpNum = prevRow ? parseOptionalNumber(prevRow.gmp) : null;

                      const upDown =
                        !hasRowGmp || prevGmpNum === null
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

                      const computedTrend = !hasRowGmp
                        ? 'N/A'
                        : prevGmpNum === null
                        ? 'Initial'
                        : gmpNum > prevGmpNum
                        ? 'Upward'
                        : gmpNum < prevGmpNum
                        ? 'Downward'
                        : 'Stable';

                      const badgesForRow = rowBadges[idx] || [];
                      const isLatest = idx === 0;

                      return (
                        <tr key={`${row.gmp_date}-${idx}`} className={isLatest ? 'latest-row' : ''}>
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
                            {!hasRowGmp ? (
                              <span style={{ color: 'var(--text-muted)' }}>-- (N/A)</span>
                            ) : (
                              <>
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
                              </>
                            )}
                          </td>

                          <td className="num">
                            {hasRowGmp && estListingNum > 0 ? (
                              <>
                                <strong>₹{formatNumberINR(row.estimated_listing_price)}</strong>{' '}
                                {pctStr !== null && (
                                  <span
                                    className={
                                      pctNum > 0 ? 'val-pos' : pctNum < 0 ? 'val-neg' : 'val-flat'
                                    }
                                    style={{ fontSize: '0.8rem' }}
                                  >
                                    ({pctStr}%)
                                  </span>
                                )}
                              </>
                            ) : (
                              '--'
                            )}
                          </td>

                          <td
                            className={`num ${
                              hasRowGmp && profitParsed !== null
                                ? profitNum > 0
                                  ? 'val-pos'
                                  : profitNum < 0
                                  ? 'val-neg'
                                  : 'val-flat'
                                : ''
                            }`}
                          >
                            {hasRowGmp && Number(row.lot_size) > 0 && profitParsed !== null
                              ? `₹${formatNumberINR(row.est_profit)}`
                              : '--'}
                          </td>

                          <td className="center">
                            <FireRating rating={row.gmp_rating} />
                          </td>

                          <td className="center">
                            <span className={getTrendBadgeClass(computedTrend)}>
                              {computedTrend}
                            </span>
                          </td>

                          <td style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {row.last_updated || row.last_updated_gmp || '--'}
                          </td>

                          <td className="center">
                            <button
                              type="button"
                              className="details-btn"
                              onClick={() => {
                                setCopied(false);
                                setSelectedRowSeq(gmpRows.length - idx);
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
              <span>
                Daily snapshots are archived automatically 4×/day + merged with live intra-day GMP.
              </span>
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
                  Day #{selectedRowSeq} • Updated:{' '}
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
