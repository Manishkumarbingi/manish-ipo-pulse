import React, { useState, useEffect, useMemo } from 'react';
import {
  API_BASE,
  LOGO_BASE,
  formatNumberINR,
  stripHtmlAndDecode,
  sanitizeRichHtml,
  formatShortDateWithOrdinal,
  isPlainLeftClick,
} from '../utils/ipoHelpers.jsx';

const TABS = [
  { id: 'details', label: 'Details', icon: 'ⓘ' },
  { id: 'subscription', label: 'Subscription', icon: '👥' },
  { id: 'allotment', label: 'Allotment', icon: '✔' },
];

function StarRating({ rating }) {
  const r = Math.max(0, Math.min(5, Number(rating) || 0));
  if (!r) return null;
  return (
    <div className="ipo-star-rating">
      <span className="rated-lbl">Rated</span>
      <span className="stars-row" aria-label={`${r} out of 5 stars`}>
        {Array.from({ length: 5 }).map((_, i) => (
          <span key={i} className={i < r ? 'star-filled' : 'star-empty'}>
            ★
          </span>
        ))}
      </span>
      <strong className="rating-fraction">{r}/5</strong>
    </div>
  );
}

function parsePeerComparisonHtml(peerHtml = '') {
  if (!peerHtml || typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(peerHtml, 'text/html');
    const cards = Array.from(doc.querySelectorAll('.peer-card'));
    if (!cards.length) return null;

    const columns = [];
    const colSet = new Set();

    const rows = cards.map((card) => {
      const isSubject =
        card.classList.contains('peer-card--subject') ||
        Boolean(card.querySelector('.peer-subject-badge'));

      const nameEl = card.querySelector('.peer-company-name');
      let company = '';
      if (nameEl) {
        const clone = nameEl.cloneNode(true);
        clone.querySelectorAll('.peer-subject-badge').forEach((b) => b.remove());
        company = clone.textContent.trim();
      }

      const metrics = {};
      card.querySelectorAll('.peer-chip').forEach((chip) => {
        const lbl = chip.querySelector('.peer-chip-lbl')?.textContent.trim();
        const val = chip.querySelector('.peer-chip-val')?.textContent.trim();
        if (lbl) {
          if (!colSet.has(lbl)) {
            colSet.add(lbl);
            columns.push(lbl);
          }
          metrics[lbl] = val || '--';
        }
      });

      return { company: company || '--', isSubject, metrics };
    });

    return { columns, rows };
  } catch {
    return null;
  }
}

export default function IpoDetailsPage({ ipoId, onNavigateHome, onOpenGmpTrend }) {
  const [activeTab, setActiveTab] = useState('details');
  const [detailResp, setDetailResp] = useState(null);
  const [subRows, setSubRows] = useState([]);
  const [subFetched, setSubFetched] = useState(false);
  const [subLoading, setSubLoading] = useState(false);

  const [allotmentInfo, setAllotmentInfo] = useState(null);
  const [allotFetched, setAllotFetched] = useState(false);
  const [allotLoading, setAllotLoading] = useState(false);

  const [logoError, setLogoError] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  // Reset tab, lazy-fetch flags & logo error when ipoId changes
  useEffect(() => {
    setActiveTab('details');
    setLogoError(false);
    setSubRows([]);
    setSubFetched(false);
    setAllotmentInfo(null);
    setAllotFetched(false);
  }, [ipoId]);

  // 1. Initial Load: Fetch ONLY `ipo-detail-read` (1 single call)
  useEffect(() => {
    if (!ipoId) return;
    let cancelled = false;

    async function loadMainDetails() {
      setLoading(true);
      setError('');

      try {
        const res = await fetch(`${API_BASE}/ipo/ipo-detail-read/${encodeURIComponent(ipoId)}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });

        if (cancelled) return;

        if (!res.ok) {
          throw new Error(`Failed to fetch details for IPO #${ipoId}`);
        }

        const detJson = await res.json();
        if (detJson.msg !== 1 || !Array.isArray(detJson.ipoData) || !detJson.ipoData.length) {
          throw new Error(detJson.error || `No IPO details found for ID #${ipoId}`);
        }

        setDetailResp(detJson);
        // Seed initial subscription total for the Hero Card from built-in biddingData
        setSubRows(detJson.biddingData?.ipoBiddingData || []);
      } catch (err) {
        if (!cancelled) {
          setDetailResp(null);
          setError(err.message || 'Unable to load IPO details.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadMainDetails();
    return () => {
      cancelled = true;
    };
  }, [ipoId, refreshTick]);

  // 2. Lazy Load `ipo-subscription-read` ONLY when Subscription tab is clicked
  useEffect(() => {
    if (!ipoId || activeTab !== 'subscription' || subFetched) return;
    let cancelled = false;

    async function loadSubscriptionTab() {
      setSubLoading(true);
      try {
        const res = await fetch(
          `${API_BASE}/ipo/ipo-subscription-read/${encodeURIComponent(ipoId)}`,
          {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }
        );
        if (!cancelled && res.ok) {
          const subJson = await res.json();
          if (Array.isArray(subJson?.data?.ipoBiddingData) && subJson.data.ipoBiddingData.length) {
            setSubRows(subJson.data.ipoBiddingData);
          }
        }
      } catch {
        // Keep seeded biddingData fallback if network fails
      } finally {
        if (!cancelled) {
          setSubFetched(true);
          setSubLoading(false);
        }
      }
    }

    loadSubscriptionTab();
    return () => {
      cancelled = true;
    };
  }, [ipoId, activeTab, subFetched]);

  // 3. Lazy Load `ipo-allotment-read` ONLY when Allotment tab is clicked
  useEffect(() => {
    if (!ipoId || activeTab !== 'allotment' || allotFetched) return;
    let cancelled = false;

    async function loadAllotmentTab() {
      setAllotLoading(true);
      try {
        const res = await fetch(
          `${API_BASE}/ipo/ipo-allotment-read/${encodeURIComponent(ipoId)}`,
          {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }
        );
        if (!cancelled && res.ok) {
          const allotJson = await res.json();
          setAllotmentInfo(allotJson?.allotmentStatusDetails?.[0] || null);
        }
      } catch {
        // Keep registrarInfo fallback
      } finally {
        if (!cancelled) {
          setAllotFetched(true);
          setAllotLoading(false);
        }
      }
    }

    loadAllotmentTab();
    return () => {
      cancelled = true;
    };
  }, [ipoId, activeTab, allotFetched]);

  const ipo = detailResp?.ipoData?.[0] || null;
  const latestSub = subRows.length > 0 ? subRows[subRows.length - 1] : null;
  const leadManagers = detailResp?.ipoLeadManagersList || [];
  const registrar = detailResp?.registrarInfo || null;
  const parsedPeers = useMemo(
    () => parsePeerComparisonHtml(detailResp?.peerTable),
    [detailResp?.peerTable]
  );

  const statusUpper = String(ipo?.ipo_status || '').toUpperCase();
  const openVerb = statusUpper === 'U' ? 'OPENS' : 'OPENED';
  const closeVerb =
    statusUpper === 'C' || statusUpper === 'L' || statusUpper === 'LP' || statusUpper === 'LN'
      ? 'CLOSED'
      : 'CLOSES';

  const openDateBadge = formatShortDateWithOrdinal(ipo?.issue_open_date || ipo?.issue_open_dt);
  const closeDateBadge = formatShortDateWithOrdinal(ipo?.issue_close_date || ipo?.issue_end_dt);
  const listingDateBadge = formatShortDateWithOrdinal(
    ipo?.timetable_listing_dt || ipo?.ipo_listing_date
  );

  const priceBandDisplay = useMemo(() => {
    if (!ipo) return 'TBA';
    if (ipo.issue_price && String(ipo.issue_price) !== '0') {
      return `₹${stripHtmlAndDecode(ipo.issue_price)} per share`;
    }
    if (Number(ipo.issue_price_upper) > 0) {
      return `₹${ipo.issue_price_lower}-${ipo.issue_price_upper} per share`;
    }
    return 'TBA';
  }, [ipo]);

  const overallSubDisplay = latestSub?.total ? `${latestSub.total}x` : '--';
  const issueSizeDisplay = stripHtmlAndDecode(ipo?.issue_size) || 'TBA';
  const rhpOrDrhpUrl = ipo?.prospectus_rhp || ipo?.final_prospectus || ipo?.prospectus_drhp || '';

  return (
    <div>
      {/* Back + Top Actions */}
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <button
            type="button"
            className="secondary-btn sm"
            onClick={() => {
              setSubFetched(false);
              setAllotFetched(false);
              setRefreshTick((t) => t + 1);
            }}
            disabled={loading || subLoading || allotLoading}
          >
            <span className={loading || subLoading || allotLoading ? 'spin-icon' : ''}>↻</span>{' '}
            Refresh
          </button>
          <a
            href={`#/gmp-trend/${ipoId}`}
            className="primary-btn sm-btn"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onOpenGmpTrend(ipoId);
              }
            }}
          >
            📈 View GMP Trend →
          </a>
        </div>
      </div>

      {/* Section Tabs Bar (Details | Subscription | Allotment) */}
      <nav className="ipo-detail-tabs-bar" aria-label="IPO Sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`ipo-section-tab ${activeTab === t.id ? 'active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            <span className="tab-ic">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {/* Error / Loading */}
      {error && <div className="state-box state-error">{error}</div>}
      {!error && loading && !ipo && (
        <div className="state-box">Loading IPO Details for #{ipoId}…</div>
      )}

      {!error && ipo && (
        <>
          {/* Hero Summary Card (Matches Uploaded Screenshot) */}
          <section className="ipo-hero-card">
            <div className="ipo-hero-body">
              {/* Left: Company Logo + Star Rating */}
              <div className="ipo-hero-left">
                <div className="ipo-logo-box">
                  {ipo.logo_url && !logoError ? (
                    <img
                      src={`${LOGO_BASE}${ipo.logo_url}`}
                      alt={ipo.company_short_name}
                      onError={() => setLogoError(true)}
                    />
                  ) : (
                    <span className="ipo-logo-fallback">
                      {(ipo.company_short_name || 'IPO').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>
                <StarRating rating={ipo.adm_rating} />
              </div>

              {/* Right: Heading, Meta, Date Badges, Summary Paragraphs */}
              <div className="ipo-hero-right">
                <h1 className="ipo-hero-title">
                  {stripHtmlAndDecode(
                    ipo.page_heading || `${ipo.company_short_name} IPO Details`
                  ).replace(/\bInvestor\s*Gain\b/gi, '')}
                </h1>

                <div className="ipo-meta-strip">
                  {ipo.company_sector && (
                    <span>🏢 {stripHtmlAndDecode(ipo.company_sector)}</span>
                  )}
                  {ipo.ipo_category_desc && (
                    <span>🏛️ {stripHtmlAndDecode(ipo.ipo_category_desc)}</span>
                  )}
                  {ipo.ipo_listing_at && (
                    <span>🏦 {stripHtmlAndDecode(ipo.ipo_listing_at)}</span>
                  )}
                </div>

                <div className="ipo-date-pills">
                  {openDateBadge && (
                    <span className="ipo-dt-pill dt-open">
                      {openVerb} - {openDateBadge}
                    </span>
                  )}
                  {closeDateBadge && (
                    <span className="ipo-dt-pill dt-close">
                      {closeVerb} - {closeDateBadge}
                    </span>
                  )}
                  {listingDateBadge && (
                    <span className="ipo-dt-pill dt-listing">
                      LISTING - {listingDateBadge}
                    </span>
                  )}
                </div>

                {ipo.ipo_detail && (
                  <div
                    className="ipo-summary-prose"
                    dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(ipo.ipo_detail) }}
                  />
                )}
              </div>
            </div>

            {/* Bottom 4-Column Stat Strip */}
            <div className="ipo-hero-stats-bar">
              <div className="hero-stat-cell">
                {rhpOrDrhpUrl ? (
                  <a
                    href={rhpOrDrhpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hero-doc-link"
                  >
                    <span className="hero-doc-icon">↗</span>
                    <span className="hero-stat-label">PROSPECTUS / RHP</span>
                  </a>
                ) : (
                  <a
                    href={`#/gmp-trend/${ipoId}`}
                    className="hero-doc-link"
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onOpenGmpTrend(ipoId);
                      }
                    }}
                  >
                    <span className="hero-doc-icon">📈</span>
                    <span className="hero-stat-label">VIEW GMP TREND</span>
                  </a>
                )}
              </div>

              <div className="hero-stat-cell">
                <div className="hero-stat-val">{priceBandDisplay}</div>
                <div className="hero-stat-label">PRICE BAND</div>
              </div>

              <div className="hero-stat-cell">
                <div className="hero-stat-val">{overallSubDisplay}</div>
                <div className="hero-stat-label">SUBSCRIPTION</div>
              </div>

              <div className="hero-stat-cell">
                <div className="hero-stat-val">{issueSizeDisplay}</div>
                <div className="hero-stat-label">TOTAL ISSUE SIZE</div>
              </div>
            </div>
          </section>

          {/* ==================== TAB 1: DETAILS ==================== */}
          {activeTab === 'details' && (
            <div className="ipo-details-grid">
              {/* Key Issue Details & Tentative Schedule */}
              <div className="ipo-two-col">
                <section className="detail-section-card">
                  <h3 className="detail-card-title">📋 IPO Issue Details</h3>
                  <table className="kv-table">
                    <tbody>
                      <tr>
                        <th>Company Name</th>
                        <td>{ipo.company_name || ipo.company_short_name}</td>
                      </tr>
                      <tr>
                        <th>Issue Type</th>
                        <td>
                          {ipo.issue_process_type_desc || ipo.issue_type || 'Book Built Issue IPO'}
                        </td>
                      </tr>
                      <tr>
                        <th>Face Value</th>
                        <td>{ipo.face_value ? `₹${ipo.face_value} per share` : '--'}</td>
                      </tr>
                      <tr>
                        <th>Price Band</th>
                        <td>{priceBandDisplay}</td>
                      </tr>
                      <tr>
                        <th>Lot Size</th>
                        <td>
                          {ipo.market_lot_size ? `${ipo.market_lot_size} Shares` : '--'}
                          {Number(ipo.min_order_amount) > 0
                            ? ` (Min ₹${formatNumberINR(ipo.min_order_amount)})`
                            : ''}
                        </td>
                      </tr>
                      <tr>
                        <th>Total Issue Size</th>
                        <td>{issueSizeDisplay}</td>
                      </tr>
                      {ipo.fresh_issue && stripHtmlAndDecode(ipo.fresh_issue) !== '0' && (
                        <tr>
                          <th>Fresh Issue</th>
                          <td>{stripHtmlAndDecode(ipo.fresh_issue)}</td>
                        </tr>
                      )}
                      {ipo.ofs && stripHtmlAndDecode(ipo.ofs) !== '0' && (
                        <tr>
                          <th>Offer for Sale (OFS)</th>
                          <td>{stripHtmlAndDecode(ipo.ofs)}</td>
                        </tr>
                      )}
                      <tr>
                        <th>Listing At</th>
                        <td>{ipo.ipo_listing_at || '--'}</td>
                      </tr>
                      {(ipo.nse_symbol || ipo.bse_scripcode) && (
                        <tr>
                          <th>Symbol / Scrip Code</th>
                          <td>
                            {[ipo.nse_symbol, ipo.bse_scripcode].filter(Boolean).join(' / ')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </section>

                <section className="detail-section-card">
                  <h3 className="detail-card-title">🗓️ Tentative IPO Schedule</h3>
                  <table className="kv-table">
                    <tbody>
                      <tr>
                        <th>IPO Open Date</th>
                        <td>{openDateBadge || '--'}</td>
                      </tr>
                      <tr>
                        <th>IPO Close Date</th>
                        <td>{closeDateBadge || '--'}</td>
                      </tr>
                      <tr>
                        <th>Basis of Allotment</th>
                        <td>
                          {formatShortDateWithOrdinal(
                            ipo.timetable_boa_dt || ipo.basic_of_allotment_dt
                          ) || '--'}
                        </td>
                      </tr>
                      <tr>
                        <th>Initiation of Refunds</th>
                        <td>
                          {formatShortDateWithOrdinal(
                            ipo.timetable_refunds_dt || ipo.initiation_of_refund_dt
                          ) || '--'}
                        </td>
                      </tr>
                      <tr>
                        <th>Credit of Shares to Demat</th>
                        <td>
                          {formatShortDateWithOrdinal(
                            ipo.timetable_share_credit_dt || ipo.demat_acct_credit_dt
                          ) || '--'}
                        </td>
                      </tr>
                      <tr>
                        <th>Tentative Listing Date</th>
                        <td>{listingDateBadge || '--'}</td>
                      </tr>
                      {Number(ipo.listing_price) > 0 && (
                        <tr>
                          <th>Actual Listing Price</th>
                          <td className="val-pos">₹{formatNumberINR(ipo.listing_price)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>

                  {/* Key Valuation / KPI Strip if available */}
                  {(ipo.pe_ratio || ipo.kpi_roe || ipo.kpi_roce || ipo.market_cap) && (
                    <>
                      <h4 className="detail-sub-heading">Key Ratios &amp; Valuation</h4>
                      <div className="mini-kpi-grid">
                        {ipo.pe_ratio && (
                          <div className="mini-kpi">
                            <span>P/E (Pre / Post)</span>
                            <strong>
                              {ipo.pe_ratio}
                              {ipo.post_pe_ratio ? ` / ${ipo.post_pe_ratio}` : ''}
                            </strong>
                          </div>
                        )}
                        {ipo.market_cap && (
                          <div className="mini-kpi">
                            <span>Market Cap</span>
                            <strong>₹{formatNumberINR(ipo.market_cap)} Cr</strong>
                          </div>
                        )}
                        {ipo.kpi_roe && (
                          <div className="mini-kpi">
                            <span>ROE</span>
                            <strong>{ipo.kpi_roe}%</strong>
                          </div>
                        )}
                        {ipo.kpi_roce && (
                          <div className="mini-kpi">
                            <span>ROCE</span>
                            <strong>{ipo.kpi_roce}%</strong>
                          </div>
                        )}
                        {ipo.kpi_debt_equity && (
                          <div className="mini-kpi">
                            <span>Debt / Equity</span>
                            <strong>{ipo.kpi_debt_equity}</strong>
                          </div>
                        )}
                        {ipo.kpi_pat_margin && (
                          <div className="mini-kpi">
                            <span>PAT Margin</span>
                            <strong>{ipo.kpi_pat_margin}%</strong>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </section>
              </div>

              {/* Lot Size Table & Reservation */}
              {(ipo.lotTableHtml || ipo.ipo_reservation_desc) && (
                <div className="ipo-two-col">
                  {ipo.lotTableHtml && (
                    <section className="detail-section-card">
                      <h3 className="detail-card-title">📦 IPO Lot Size Breakdown</h3>
                      <div
                        className="rich-html-box"
                        dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(ipo.lotTableHtml) }}
                      />
                    </section>
                  )}

                  {ipo.ipo_reservation_desc && (
                    <section className="detail-section-card">
                      <h3 className="detail-card-title">🎯 IPO Reservation</h3>
                      <div
                        className="rich-html-box"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeRichHtml(ipo.ipo_reservation_desc),
                        }}
                      />
                    </section>
                  )}
                </div>
              )}

              {/* Company Financials */}
              {ipo.financial && (
                <section className="detail-section-card">
                  <h3 className="detail-card-title">💰 Company Financials</h3>
                  <div
                    className="rich-html-box"
                    dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(ipo.financial) }}
                  />
                </section>
              )}

              {/* Peer Comparison (Clean Side-by-Side Table) */}
              {detailResp?.peerTable && (
                <section className="detail-section-card">
                  <h3 className="detail-card-title">⚖️ Peer Comparison</h3>
                  {parsedPeers ? (
                    <div className="table-scroll">
                      <table className="gmp-table" style={{ minWidth: '640px' }}>
                        <thead>
                          <tr>
                            <th>Company</th>
                            {parsedPeers.columns.map((col) => (
                              <th key={col} className="num">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {parsedPeers.rows.map((peer, idx) => (
                            <tr
                              key={`${peer.company}-${idx}`}
                              className={peer.isSubject ? 'latest-row' : ''}
                            >
                              <td style={{ fontWeight: peer.isSubject ? 700 : 600 }}>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.45rem',
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span>{peer.company}</span>
                                  {peer.isSubject && (
                                    <span className="badge badge-open">Subject IPO</span>
                                  )}
                                </span>
                              </td>
                              {parsedPeers.columns.map((col) => (
                                <td key={col} className="num">
                                  {peer.metrics[col] || '--'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div
                      className="rich-html-box"
                      dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(detailResp.peerTable) }}
                    />
                  )}
                </section>
              )}

              {/* Objects of the Issue & Promoters */}
              {(ipo.issue_objects || ipo.promoters) && (
                <div className="ipo-two-col">
                  {ipo.issue_objects && (
                    <section className="detail-section-card">
                      <h3 className="detail-card-title">🎯 Objects of the Issue</h3>
                      <div
                        className="rich-html-box"
                        dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(ipo.issue_objects) }}
                      />
                    </section>
                  )}

                  {ipo.promoters && (
                    <section className="detail-section-card">
                      <h3 className="detail-card-title">👔 Promoters &amp; Shareholding</h3>
                      <div
                        className="rich-html-box"
                        dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(ipo.promoters) }}
                      />
                    </section>
                  )}
                </div>
              )}

              {/* About Company */}
              {(ipo.about_company || ipo.company_desc) && (
                <section className="detail-section-card">
                  <h3 className="detail-card-title">🏢 About {ipo.company_short_name}</h3>
                  <div
                    className="rich-html-box"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeRichHtml(ipo.about_company || ipo.company_desc),
                    }}
                  />
                </section>
              )}

              {/* Registrar & Lead Managers */}
              {(registrar?.registrar_name || leadManagers.length > 0) && (
                <div className="ipo-two-col">
                  {registrar?.registrar_name && (
                    <section className="detail-section-card">
                      <h3 className="detail-card-title">🗂️ IPO Registrar</h3>
                      <p style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
                        {registrar.registrar_name}
                      </p>
                      {ipo.registrar_email && (
                        <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                          Email: {ipo.registrar_email}
                        </p>
                      )}
                    </section>
                  )}

                  {leadManagers.length > 0 && (
                    <section className="detail-section-card">
                      <h3 className="detail-card-title">🏦 Book Running Lead Managers</h3>
                      <ul className="lead-mgr-list">
                        {leadManagers.map((lm, i) => (
                          <li key={lm.id || i}>
                            {lm.lead_manager_name || lm.name || stripHtmlAndDecode(JSON.stringify(lm))}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: SUBSCRIPTION ==================== */}
          {activeTab === 'subscription' && (
            <section className="detail-section-card">
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '1rem',
                }}
              >
                <h3 className="detail-card-title" style={{ marginBottom: 0 }}>
                  👥 Live IPO Subscription Status
                </h3>
                {latestSub?.bid_date && (
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Last Updated: <strong>{latestSub.bid_date}</strong>
                  </span>
                )}
              </div>

              {subRows.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', padding: '1rem 0' }}>
                  Subscription bidding data is not available yet for this IPO.
                </p>
              ) : (
                <>
                  {/* Category Snapshot Cards */}
                  {latestSub && (
                    <div className="sub-cat-grid">
                      {[
                        { label: 'QIB', val: latestSub.qib, shares: latestSub.qib_shares_bid_for, offered: latestSub.qib_offered },
                        { label: 'NII (HNI)', val: latestSub.nii, shares: latestSub.nii_shares_bid_for, offered: latestSub.nii_offered },
                        { label: 'sNII (< ₹10L)', val: latestSub.nii_small, shares: latestSub.nii_shares_bid_for_small, offered: latestSub.nii_offered_small },
                        { label: 'bNII (> ₹10L)', val: latestSub.nii_big, shares: latestSub.nii_shares_bid_for_big, offered: latestSub.nii_offered_big },
                        { label: 'Retail (RII)', val: latestSub.rii, shares: latestSub.rii_shares_bid_for, offered: latestSub.rii_offered },
                        ...(Number(latestSub.emp) > 0
                          ? [{ label: 'Employee', val: latestSub.emp, shares: latestSub.emp_shares_bid_for, offered: latestSub.emp_offered }]
                          : []),
                        { label: 'Overall Total', val: latestSub.total, shares: latestSub.total_shares_bid_for, offered: latestSub.total_offered, highlight: true },
                      ].map((cat) => (
                        <div
                          key={cat.label}
                          className={`sub-cat-card ${cat.highlight ? 'total' : ''}`}
                        >
                          <div className="sub-cat-name">{cat.label}</div>
                          <div className="sub-cat-mult">{cat.val || '0.00'}x</div>
                          <div className="sub-cat-meta">
                            Bid: {cat.shares || '0'} / Off: {cat.offered || '0'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Day-wise Subscription Table */}
                  <div className="table-scroll" style={{ marginTop: '1.1rem' }}>
                    <table className="gmp-table" style={{ minWidth: '820px' }}>
                      <thead>
                        <tr>
                          <th>Day</th>
                          <th>Date &amp; Time</th>
                          <th className="num">QIB</th>
                          <th className="num">NII</th>
                          <th className="num">sNII</th>
                          <th className="num">bNII</th>
                          <th className="num">Retail (RII)</th>
                          <th className="num">Employee</th>
                          <th className="num">Total</th>
                          <th className="num">Total Bid Amt (₹ Cr)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subRows.map((s, idx) => {
                          const isLast = idx === subRows.length - 1;
                          return (
                            <tr key={s.id || idx} className={isLast ? 'latest-row' : ''}>
                              <td style={{ fontWeight: 700 }}>Day {s.Seq || idx + 1}</td>
                              <td>{s.bid_date}</td>
                              <td className="num">{s.qib}x</td>
                              <td className="num">{s.nii}x</td>
                              <td className="num">{s.nii_small}x</td>
                              <td className="num">{s.nii_big}x</td>
                              <td className="num">{s.rii}x</td>
                              <td className="num">{s.emp}x</td>
                              <td className="num val-pos">{s.total}x</td>
                              <td className="num">
                                {s.total_bid_amt ? `₹${s.total_bid_amt}` : '--'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          )}

          {/* ==================== TAB 4: ALLOTMENT ==================== */}
          {activeTab === 'allotment' && (
            <section className="detail-section-card">
              <h3 className="detail-card-title">✔ IPO Allotment Status &amp; Registrar</h3>

              <div className="allotment-grid">
                <table className="kv-table">
                  <tbody>
                    <tr>
                      <th>IPO Name</th>
                      <td>{ipo.company_short_name}</td>
                    </tr>
                    <tr>
                      <th>Basis of Allotment Date</th>
                      <td>
                        <strong>
                          {allotmentInfo?.timetable_boa_dt ||
                            formatShortDateWithOrdinal(ipo.timetable_boa_dt) ||
                            'TBA'}
                        </strong>
                      </td>
                    </tr>
                    <tr>
                      <th>Tentative Listing Date</th>
                      <td>
                        {allotmentInfo?.timetable_listing_dt || listingDateBadge || 'TBA'}
                      </td>
                    </tr>
                    <tr>
                      <th>Registrar</th>
                      <td>
                        {allotmentInfo?.reg_comp_short_name ||
                          registrar?.registrar_name ||
                          '--'}
                      </td>
                    </tr>
                    {(allotmentInfo?.registrar_email || ipo.registrar_email) && (
                      <tr>
                        <th>Registrar Email</th>
                        <td>{allotmentInfo?.registrar_email || ipo.registrar_email}</td>
                      </tr>
                    )}
                  </tbody>
                </table>

                <div className="allotment-cta-box">
                  <h4>Check Official Allotment Status</h4>
                  <p>
                    Once the Basis of Allotment is finalized, you can check your application
                    allotment status using your PAN, Application Number, or DP/Client ID on the
                    registrar portal.
                  </p>
                  {allotmentInfo?.reg_website || ipo.ipo_allotment_url ? (
                    <a
                      href={allotmentInfo?.reg_website || ipo.ipo_allotment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primary-btn"
                      style={{ textDecoration: 'none', marginTop: '0.75rem' }}
                    >
                      Check Allotment on Registrar Portal ↗
                    </a>
                  ) : (
                    <span className="badge badge-neutral" style={{ marginTop: '0.75rem' }}>
                      Registrar Allotment Link Not Active Yet
                    </span>
                  )}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
