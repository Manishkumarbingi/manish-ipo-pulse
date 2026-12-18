import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  API_BASE,
  getIndianFinancialYear,
  isMainboardCategory,
  normalizeStatusGroup,
  statusMeta,
  formatNumberINR,
  stripHtmlAndDecode,
  countFireRating,
  parseNumericSize,
  FireRating,
} from '../utils/ipoHelpers.jsx';

const STATUS_FILTERS = [
  { key: 'O', label: 'Open', badgeText: 'O', color: '#16a34a' },
  { key: 'C', label: 'Close', badgeText: 'C', color: '#2563eb' },
  { key: 'CT', label: 'Closing Today', badgeText: 'CT', color: '#dc2626' },
  { key: 'U', label: 'Upcoming', badgeText: 'U', color: '#eab308' },
  { key: 'L', label: 'Listed', badgeText: 'L', color: '#06b6d4' },
];

function parseUpdatedTimestamp(str = '') {
  // e.g. "18-Dec 12:37"
  const clean = stripHtmlAndDecode(str);
  if (!clean) return 0;
  const parsed = Date.parse(`${clean} ${new Date().getFullYear()}`);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getRowHighlightClass(highlightRaw = '', status = '') {
  const h = String(highlightRaw).toLowerCase();
  if (status === 'CT') return 'ig-row-ct';
  if (h.includes('green') || status === 'O') return 'ig-row-open';
  if (h.includes('yellow') || status === 'U') return 'ig-row-upcoming';
  return '';
}

export default function HomePage({
  onOpenIpoDetails,
  onOpenGmpTrend,
  scrollEnabled,
  onToggleScroll,
}) {
  const [rows, setRows] = useState([]);
  const [gmpMap, setGmpMap] = useState({});
  const [loading, setLoading] = useState(false);
  const [gmpLoading, setGmpLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const fetchedIdsRef = useRef(new Set());

  // Filters matching Screenshot 2 (Mainboard checked by default)
  const [catFilters, setCatFilters] = useState({ mainboard: true, sme: false });
  const [selectedStatuses, setSelectedStatuses] = useState([]);
  const [nameQuery, setNameQuery] = useState('');

  // Sorting state
  const [sortConfig, setSortConfig] = useState({ key: 'default', dir: 'asc' });

  // Fetch main Live IPO Report (331)
  useEffect(() => {
    let cancelled = false;

    async function fetchLiveReport() {
      setLoading(true);
      setError('');
      const { month, year, fy } = getIndianFinancialYear();

      try {
        const res = await fetch(
          `${API_BASE}/report/data-read/331/1/${month}/${year}/${fy}/0/all`,
          {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} while loading Live IPO report`);
        }
        const json = await res.json();
        if (cancelled) return;

        if (json.msg !== 1 || !Array.isArray(json.reportTableData)) {
          throw new Error(json.error || 'Unexpected response format from report API');
        }

        const normalized = json.reportTableData.map((r, index) => {
          const id = String(r['~id'] || '');
          const name = r['~ipo_name'] || stripHtmlAndDecode(r.Name) || `IPO #${id}`;
          const rawCategory = r['~IPO_Category'] || r['~ipo_category1'] || 'IPO';
          const mainboard = isMainboardCategory(rawCategory);
          const status = String(r['~ipo_status1'] || '').toUpperCase();
          const listedNoteMatch = String(r.Name || '').match(/L@[0-9.,]+\s*\([^)]+\)/i);
          const listedNote = listedNoteMatch ? listedNoteMatch[0].trim() : '';
          const rating = countFireRating(r['&#128293;Rating']);
          const sub = stripHtmlAndDecode(r.Sub) || '-';
          const ipoSize = stripHtmlAndDecode(r['IPO Size']) || '-';
          const priceNum = parseFloat(r['Price (₹)']) || 0;
          const pctCalc = parseFloat(r['~gmp_percent_calc']) || 0;

          // Cached GMP from `all` report (used immediately & permanently for Listed IPOs)
          const estGmpFromPct =
            priceNum > 0
              ? Math.round(((priceNum * pctCalc) / 100) * 2) / 2
              : null;

          return {
            id,
            defaultIndex: index,
            orderBy: Number(r['~Display_Order'] ?? r['~orderby1'] ?? index),
            name,
            rawCategory,
            isMainboard: mainboard,
            categoryBadge: mainboard ? 'IPO' : 'SME',
            status,
            listedNote,
            rating,
            sub,
            ipoSize,
            ipoSizeNum: parseNumericSize(r['IPO Size']),
            open: stripHtmlAndDecode(r.Open) || '-',
            close: stripHtmlAndDecode(r.Close) || '-',
            allotment: stripHtmlAndDecode(r['BoA Dt']) || '-',
            listing: stripHtmlAndDecode(r.Listing) || '-',
            updatedOn: stripHtmlAndDecode(r['Updated-On']) || '-',
            srtAllotment: r['~Srt_BoA_Dt'] || '',
            srtUpdated: parseUpdatedTimestamp(r['Updated-On']),
            highlightRaw: r['~Highlight_Row'] || '',
            fallbackPct: pctCalc,
            fallbackGmp: estGmpFromPct,
          };
        });

        setRows(normalized);
        if (refreshTick > 0) {
          setGmpMap({});
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load Live IPO report.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchLiveReport();
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  // Visible rows matching active Category, Status & Name filters
  const filteredRows = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();

    return rows.filter((row) => {
      if (catFilters.mainboard && !catFilters.sme && !row.isMainboard) return false;
      if (catFilters.sme && !catFilters.mainboard && row.isMainboard) return false;

      const statusGroup = normalizeStatusGroup(row.status);
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(statusGroup)) {
        return false;
      }

      if (q && !row.name.toLowerCase().includes(q) && !row.id.includes(q)) {
        return false;
      }

      return true;
    });
  }, [rows, catFilters, selectedStatuses, nameQuery]);

  // Fetch `/false` ONLY for visible non-listed IPOs that haven't been fetched yet (never call Listed IPOs)
  useEffect(() => {
    if (!filteredRows.length) return;
    let cancelled = false;

    const missingIds = filteredRows
      .filter(
        (r) =>
          r.id &&
          !fetchedIdsRef.current.has(r.id) &&
          normalizeStatusGroup(r.status) !== 'L'
      )
      .map((r) => r.id);

    if (!missingIds.length) return;

    // Prioritize Open & Closing Today first within visible non-listed rows
    const activeSet = new Set(
      filteredRows
        .filter((r) => r.status === 'O' || r.status === 'CT')
        .map((r) => r.id)
    );
    const orderedIds = [
      ...missingIds.filter((id) => activeSet.has(id)),
      ...missingIds.filter((id) => !activeSet.has(id)),
    ];

    orderedIds.forEach((id) => fetchedIdsRef.current.add(id));

    async function fetchBatchGmp() {
      setGmpLoading(true);
      const BATCH_SIZE = 8;

      for (let i = 0; i < orderedIds.length; i += BATCH_SIZE) {
        if (cancelled) break;
        const batch = orderedIds.slice(i, i + BATCH_SIZE);
        const results = await Promise.allSettled(
          batch.map(async (id) => {
            const res = await fetch(`${API_BASE}/ipo/ipo-gmp-read/${id}/false`, {
              headers: { Accept: 'application/json' },
              cache: 'no-store',
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const top = data?.ipoGmpData?.[0];
            if (!top) return { id, entry: { gmp: null, pct: null, dir: 'N' } };
            return {
              id,
              entry: {
                gmp: top.gmp ?? '0',
                pct: top.gmp_percent_raw ?? '0.00',
                dir: (top.up_down_status || 'N').toUpperCase(),
              },
            };
          })
        );

        const patch = {};
        results.forEach((r, idx) => {
          if (r.status === 'fulfilled' && r.value?.id) {
            patch[r.value.id] = r.value.entry || { gmp: null, pct: null, dir: 'N' };
          } else {
            fetchedIdsRef.current.delete(batch[idx]);
          }
        });

        if (Object.keys(patch).length > 0) {
          setGmpMap((prev) => ({ ...prev, ...patch }));
        }
      }

      if (!cancelled) {
        setGmpLoading(false);
      }
    }

    fetchBatchGmp();
    return () => {
      cancelled = true;
    };
  }, [filteredRows]);

  const toggleStatus = useCallback((code) => {
    setSelectedStatuses((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
    );
  }, []);

  const handleClearFilters = useCallback(() => {
    setCatFilters({ mainboard: false, sme: false });
    setSelectedStatuses([]);
    setNameQuery('');
  }, []);

  const handleRefresh = useCallback(() => {
    fetchedIdsRef.current.clear();
    setGmpMap({});
    setRefreshTick((t) => t + 1);
  }, []);

  const handleSort = useCallback((key) => {
    setSortConfig((prev) => {
      if (prev.key === key) {
        if (prev.dir === 'asc') return { key, dir: 'desc' };
        return { key: 'default', dir: 'asc' };
      }
      return { key, dir: 'asc' };
    });
  }, []);

  const getEffectiveGmp = useCallback(
    (row) => {
      const isListed = normalizeStatusGroup(row.status) === 'L';
      const live = gmpMap[row.id];
      if (live && live.gmp !== null && live.gmp !== undefined) {
        return {
          gmp: parseFloat(live.gmp) || 0,
          gmpRaw: live.gmp,
          pct: parseFloat(live.pct) || 0,
          pctRaw: live.pct || '0.00',
          dir: live.dir || 'N',
          loaded: true,
        };
      }
      if (isListed) {
        const gmpVal = row.fallbackGmp ?? 0;
        return {
          gmp: gmpVal,
          gmpRaw: String(gmpVal),
          pct: row.fallbackPct || 0,
          pctRaw: (row.fallbackPct || 0).toFixed(2),
          dir: 'N',
          loaded: true,
        };
      }
      if (row.fallbackGmp !== null) {
        return {
          gmp: row.fallbackGmp,
          gmpRaw: String(row.fallbackGmp),
          pct: row.fallbackPct,
          pctRaw: row.fallbackPct.toFixed(2),
          dir: 'N',
          loaded: false,
        };
      }
      return {
        gmp: null,
        gmpRaw: null,
        pct: row.fallbackPct || 0,
        pctRaw: (row.fallbackPct || 0).toFixed(2),
        dir: 'N',
        loaded: Boolean(live),
      };
    },
    [gmpMap]
  );

  const filteredAndSortedRows = useMemo(() => {
    if (sortConfig.key === 'default') {
      return filteredRows;
    }

    const mult = sortConfig.dir === 'asc' ? 1 : -1;
    return [...filteredRows].sort((a, b) => {
      switch (sortConfig.key) {
        case 'name':
          return a.name.localeCompare(b.name) * mult;
        case 'gmp': {
          const ga = getEffectiveGmp(a).gmp ?? -999999;
          const gb = getEffectiveGmp(b).gmp ?? -999999;
          return (ga - gb) * mult;
        }
        case 'rating':
          return (a.rating - b.rating) * mult;
        case 'ipoSize':
          return (a.ipoSizeNum - b.ipoSizeNum) * mult;
        case 'allotment':
          return String(a.srtAllotment).localeCompare(String(b.srtAllotment)) * mult;
        case 'updatedOn':
          return (a.srtUpdated - b.srtUpdated) * mult;
        default:
          return 0;
      }
    });
  }, [filteredRows, sortConfig, getEffectiveGmp]);

  function renderSortIcon(colKey) {
    if (sortConfig.key !== colKey) {
      return <span className="sort-arrow">↕</span>;
    }
    return <span className="sort-arrow active">{sortConfig.dir === 'asc' ? '↑' : '↓'}</span>;
  }

  return (
    <div className={scrollEnabled ? 'home-page-wrap scroll-locked' : 'home-page-wrap'}>
      {/* Top Filter Box (Matches Screenshot 2) */}
      <section className="ig-filter-card">
        {/* Row 1: Category + Status Checkbox Pills + Clear */}
        <div className="ig-filter-pills-row">
          <label className={`ig-check-pill ${catFilters.mainboard ? 'checked' : ''}`}>
            <input
              type="checkbox"
              checked={catFilters.mainboard}
              onChange={(e) =>
                setCatFilters((prev) => ({ ...prev, mainboard: e.target.checked }))
              }
            />
            <span className="ig-check-box">{catFilters.mainboard ? '✓' : ''}</span>
            <span className="ig-pill-text">Mainboard</span>
          </label>

          <label className={`ig-check-pill ${catFilters.sme ? 'checked' : ''}`}>
            <input
              type="checkbox"
              checked={catFilters.sme}
              onChange={(e) => setCatFilters((prev) => ({ ...prev, sme: e.target.checked }))}
            />
            <span className="ig-check-box">{catFilters.sme ? '✓' : ''}</span>
            <span className="ig-pill-text">SME</span>
          </label>

          {STATUS_FILTERS.map((st) => {
            const isChecked = selectedStatuses.includes(st.key);
            return (
              <label key={st.key} className={`ig-check-pill ${isChecked ? 'checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleStatus(st.key)}
                />
                <span className="ig-check-box">{isChecked ? '✓' : ''}</span>
                <span className="ig-pill-text">{st.label}</span>
                <span className="status-code-pill" style={{ backgroundColor: st.color }}>
                  {st.badgeText}
                </span>
              </label>
            );
          })}

          <button type="button" className="ig-clear-pill" onClick={handleClearFilters}>
            Clear
          </button>
        </div>

        {/* Row 2: Search Name Input + Refresh + Scroll Switch */}
        <div className="ig-filter-toolbar">
          <div className="ig-name-search">
            <span className="ig-search-icon">🔍</span>
            <input
              type="text"
              placeholder="Name"
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
            />
            {nameQuery && (
              <button
                type="button"
                className="ig-name-clear"
                aria-label="Clear name filter"
                onClick={() => setNameQuery('')}
              >
                ✕
              </button>
            )}
          </div>

          <div className="ig-toolbar-right">
            <button
              type="button"
              className="ig-refresh-pill"
              onClick={handleRefresh}
              disabled={loading}
            >
              <span className={loading || gmpLoading ? 'spin-icon' : ''}>↻</span> Refresh
            </button>

            <label className="ig-scroll-toggle">
              <input
                type="checkbox"
                checked={scrollEnabled}
                onChange={(e) => onToggleScroll(e.target.checked)}
              />
              <span className="ig-switch-slider" />
              <span className="ig-scroll-label">Scroll</span>
            </label>
          </div>
        </div>
      </section>

      {/* Error / Loading */}
      {error && <div className="state-box state-error">{error}</div>}

      {!error && loading && rows.length === 0 && (
        <div className="state-box">Loading Live IPO Dashboard…</div>
      )}

      {/* Main Current IPO Table Card (Matches Screenshot 1 + Custom Columns) */}
      {!error && (!loading || rows.length > 0) && (
        <section className="ig-report-card">
          <div className="ig-report-header">
            <h2 className="ig-report-title">Current IPO</h2>
            <span className="ig-records-count">
              🗄️ {filteredAndSortedRows.length}{' '}
              {filteredAndSortedRows.length === 1 ? 'record' : 'records'}
            </span>
          </div>

          <div className={scrollEnabled ? 'ig-table-viewport scroll-mode' : 'ig-table-viewport page-mode'}>
            <table className="ig-home-table scrollable">
              <thead>
                <tr>
                  <th
                    className="sortable sticky-col"
                    onClick={() => handleSort('name')}
                  >
                    NAME {renderSortIcon('name')}
                  </th>
                  <th className="sortable right" onClick={() => handleSort('gmp')}>
                    GMP {renderSortIcon('gmp')}
                  </th>
                  <th className="sortable center" onClick={() => handleSort('rating')}>
                    🔥 RATING {renderSortIcon('rating')}
                  </th>
                  <th className="center">SUB</th>
                  <th className="sortable right" onClick={() => handleSort('ipoSize')}>
                    IPO SIZE {renderSortIcon('ipoSize')}
                  </th>
                  <th className="center">OPEN</th>
                  <th className="center">CLOSE</th>
                  <th className="sortable center" onClick={() => handleSort('allotment')}>
                    ALLOTMENT {renderSortIcon('allotment')}
                  </th>
                  <th className="center">LISTING</th>
                  <th className="sortable center" onClick={() => handleSort('updatedOn')}>
                    UPDATED-ON {renderSortIcon('updatedOn')}
                  </th>
                  <th className="center">GMP TREND</th>
                </tr>
              </thead>
              <tbody>
                {filteredAndSortedRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="ig-empty-row">
                      No IPOs match the selected filters. Click <strong>Clear</strong> to view all.
                    </td>
                  </tr>
                ) : (
                  filteredAndSortedRows.map((row) => {
                    const st = statusMeta(row.status);
                    const gmpInfo = getEffectiveGmp(row);
                    const rowCls = getRowHighlightClass(row.highlightRaw, row.status);

                    const gmpColorCls =
                      gmpInfo.gmp > 0 ? 'val-pos' : gmpInfo.gmp < 0 ? 'val-neg' : 'val-flat';

                    return (
                      <tr key={row.id} className={rowCls}>
                        {/* 1. NAME (Clicks through to IPO Details page) */}
                        <td className="sticky-col name-td">
                          <a
                            href={`#/ipo/${row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-ipo/${row.id}/`}
                            className="ipo-name-link"
                            onClick={(e) => {
                              e.preventDefault();
                              onOpenIpoDetails(row.id, row.name);
                            }}
                          >
                            {row.name}
                          </a>
                          <span className={`ig-cat-badge ${row.isMainboard ? '' : 'sme'}`}>
                            {row.categoryBadge}
                          </span>
                          {st && (
                            <span
                              className="status-code-pill"
                              style={{ backgroundColor: st.pillBg }}
                              title={st.label}
                            >
                              {st.code}
                            </span>
                          )}
                          {row.listedNote && (
                            <span
                              className={row.status === 'LN' ? 'val-neg' : 'val-pos'}
                              style={{ fontSize: '0.73rem' }}
                            >
                              {row.listedNote}
                            </span>
                          )}
                        </td>

                        {/* 2. GMP (Current Price + Percentage) */}
                        <td className="right nowrap">
                          {gmpInfo.gmp === null && !gmpInfo.loaded ? (
                            <span className="gmp-loading-dots">…</span>
                          ) : gmpInfo.gmp === null ? (
                            <span style={{ color: 'var(--text-muted)' }}>--</span>
                          ) : (
                            <span className={gmpColorCls}>
                              ₹{formatNumberINR(gmpInfo.gmpRaw)}{' '}
                              <span className="gmp-pct-sub">({gmpInfo.pctRaw}%)</span>
                              {gmpInfo.dir === 'U' && (
                                <span className="dir-pill dir-up" title="Up">
                                  ▲
                                </span>
                              )}
                              {gmpInfo.dir === 'D' && (
                                <span className="dir-pill dir-down" title="Down">
                                  ▼
                                </span>
                              )}
                            </span>
                          )}
                        </td>

                        {/* 3. FIRE RATING */}
                        <td className="center nowrap">
                          <FireRating rating={row.rating} showEmpty={false} />
                        </td>

                        {/* 4. SUB */}
                        <td className="center nowrap">{row.sub}</td>

                        {/* 5. IPO SIZE */}
                        <td className="right nowrap">{row.ipoSize}</td>

                        {/* 6. OPEN */}
                        <td className="center nowrap">{row.open}</td>

                        {/* 7. CLOSE */}
                        <td className="center nowrap">{row.close}</td>

                        {/* 8. ALLOTMENT (renamed from BoA Dt) */}
                        <td className="center nowrap">{row.allotment}</td>

                        {/* 9. LISTING */}
                        <td className="center nowrap">{row.listing}</td>

                        {/* 10. UPDATED-ON */}
                        <td className="center nowrap updated-on-cell">{row.updatedOn}</td>

                        {/* 11. GMP TREND (Navigates to GMP Tracker page) */}
                        <td className="center nowrap">
                          <a
                            href={`#/gmp-trend/${row.id}`}
                            className="trend-nav-btn"
                            onClick={(e) => {
                              e.preventDefault();
                              onOpenGmpTrend(row.id);
                            }}
                          >
                            📈 GMP Trend →
                          </a>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
