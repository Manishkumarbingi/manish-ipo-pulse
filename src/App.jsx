import React, { useState, useEffect, useCallback } from 'react';
import HomePage from './pages/HomePage.jsx';
import GmpTrackerPage from './pages/GmpTrackerPage.jsx';
import IpoDetailsPage from './pages/IpoDetailsPage.jsx';

function toSlug(name = '') {
  const s = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!s) return 'ipo';
  return s.endsWith('-ipo') ? s : `${s}-ipo`;
}

function parseLocationRoute() {
  // Prefer hash routing (#/...) so GitHub Pages subpaths & refreshes never 404
  const hashPath = (window.location.hash || '').replace(/^#/, '');
  const candidate = hashPath || window.location.pathname || '/';

  const gmpMatch = candidate.match(/\/gmp-trend(?:\/(\d+))?\/?$/i);
  if (gmpMatch) {
    return { page: 'gmp-trend', ipoId: gmpMatch[1] || '' };
  }

  // Matches /ipo/2374 or /ipo/svatantra-microfin-ipo/2374/
  const ipoMatch = candidate.match(/\/ipo\/(?:[^/]+\/)?(\d+)\/?$/i);
  if (ipoMatch) {
    return { page: 'ipo-details', ipoId: ipoMatch[1] };
  }

  return { page: 'home', ipoId: '' };
}

function ManishBrandLogo() {
  return (
    <div className="manish-crest" aria-hidden="true">
      <svg viewBox="0 0 48 48" width="30" height="30" fill="none">
        <path
          d="M9 35V15l8 11 8-11v20"
          stroke="#ffffff"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M29 29l9.5-13m0 0H32m6.5 0v6.5"
          stroke="#a7f3d0"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="38.5" cy="34" r="2.4" fill="#6ee7b7" />
      </svg>
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState(() => parseLocationRoute());
  const [homeScrollEnabled, setHomeScrollEnabled] = useState(true);

  useEffect(() => {
    function handleRouteChange() {
      setRoute(parseLocationRoute());
    }
    window.addEventListener('hashchange', handleRouteChange);
    window.addEventListener('popstate', handleRouteChange);
    return () => {
      window.removeEventListener('hashchange', handleRouteChange);
      window.removeEventListener('popstate', handleRouteChange);
    };
  }, []);

  const navigateHome = useCallback(() => {
    if (window.location.hash !== '#/' && window.location.hash !== '') {
      window.location.hash = '/';
    }
    setRoute({ page: 'home', ipoId: '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToGmpTrend = useCallback((ipoId = '', replace = false) => {
    const targetHash = ipoId ? `#/gmp-trend/${ipoId}` : '#/gmp-trend';
    if (window.location.hash !== targetHash) {
      if (replace) {
        window.history.replaceState(null, '', targetHash);
      } else {
        window.location.hash = targetHash;
      }
    }
    setRoute({ page: 'gmp-trend', ipoId: ipoId ? String(ipoId) : '' });
    if (!replace) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const navigateToIpoDetails = useCallback((ipoId, companyName = '') => {
    if (!ipoId) return;
    const slug = companyName ? `${toSlug(companyName)}/` : '';
    const targetHash = `#/ipo/${slug}${ipoId}/`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setRoute({ page: 'ipo-details', ipoId: String(ipoId) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const lockViewport = route.page === 'home' && homeScrollEnabled;

  return (
    <div className={lockViewport ? 'app-shell home-scroll-lock' : 'app-shell'}>
      {/* Personalized Top Header */}
      <header className="top-header">
        <div
          className="brand-block clickable"
          onClick={navigateHome}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && navigateHome()}
        >
          <ManishBrandLogo />
          <div>
            <div className="brand-title-row">
              <h1 className="brand-title">Manish&apos;s IPO Pulse</h1>
              <span className="personal-edition-pill">Personal Desk</span>
            </div>
            <p className="brand-subtitle">
              Live Mainboard &amp; SME IPO Dashboard • Details, Subscription &amp; GMP Tracker
            </p>
          </div>
        </div>

        <nav className="top-nav-tabs" aria-label="Primary Navigation">
          <a
            href="#/"
            className={`nav-tab-link ${route.page === 'home' ? 'active' : ''}`}
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                navigateHome();
              }
            }}
          >
            🏠 Live IPOs (Home)
          </a>
          <a
            href="#/gmp-trend"
            className={`nav-tab-link ${route.page === 'gmp-trend' ? 'active' : ''}`}
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                navigateToGmpTrend('');
              }
            }}
          >
            📈 GMP Trend Tracker
          </a>
        </nav>
      </header>

      <main className="app-main-content">
        {route.page === 'home' && (
          <HomePage
            onOpenIpoDetails={navigateToIpoDetails}
            onOpenGmpTrend={(id) => navigateToGmpTrend(id)}
            scrollEnabled={homeScrollEnabled}
            onToggleScroll={setHomeScrollEnabled}
          />
        )}

        {route.page === 'ipo-details' && (
          <IpoDetailsPage
            ipoId={route.ipoId}
            onNavigateHome={navigateHome}
            onOpenGmpTrend={(id) => navigateToGmpTrend(id)}
          />
        )}

        {route.page === 'gmp-trend' && (
          <GmpTrackerPage
            routeIpoId={route.ipoId}
            onNavigateHome={navigateHome}
            onNavigateIpo={navigateToGmpTrend}
            onOpenIpoDetails={navigateToIpoDetails}
          />
        )}
      </main>

      {/* Personalized Footer */}
      <footer className="site-footer">
        <span className="footer-left">
          <span className="footer-dot" /> Manish&apos;s IPO Pulse — Personal Primary Market &amp; GMP Terminal
        </span>
        <span className="footer-credit">
          Crafted by <strong>Bingi Manish Kumar</strong>
        </span>
      </footer>
    </div>
  );
}
