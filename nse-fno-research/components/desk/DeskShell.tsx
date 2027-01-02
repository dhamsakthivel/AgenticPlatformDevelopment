import { Icon } from "./Icon";

export function DeskShell() {
  return (
    <>
      <a className="skip" href="#board">Skip to the board</a>
      <header className="command">
        <div className="brand">
          <div className="brand-row">
            <span className="brand-mark" aria-hidden="true"></span>
            <div>
              <p className="mast">NSE F&amp;O</p>
              <h1>Intelligence Research Terminal</h1>
            </div>
          </div>
        </div>
        <div className="ticker" id="market-strip" aria-label="Market ticker">
          <div className="ticker-track" id="ticker"><span className="tick">Loading the market ticker…</span></div>
        </div>
        <div className="command-tools">
          <button type="button" className="secondary menu-toggle" id="menu-toggle" aria-expanded="false" aria-controls="desk-nav"><Icon name="menu" />Boards</button>
          <button type="button" className="search-trigger" id="search-trigger" aria-label="Search stocks, boards, and research"><Icon name="search" />Search <kbd>⌘K</kbd></button>
          <div className="segmented" role="group" aria-label="Theme">
            <button type="button" className="theme-choice tab" id="theme-dark" aria-pressed="false">Dark</button>
            <button type="button" className="theme-choice tab" id="theme-light" aria-pressed="true">Light</button>
          </div>
          <button type="button" className="market-badge closed" id="market-status" aria-expanded="false" aria-controls="market-pop">Market</button>
          <div className="popover" id="market-pop" hidden>
            <p className="hint pop-lead">NSE cash session, India time</p>
            <p className="pop-copy">Pre-market from 09:00. Live from 09:15 to 15:30. After hours after that. Weekends are closed.</p>
            <button type="button" className="secondary ticker-pause" id="ticker-pause" aria-pressed="false">Pause strip</button>
            <button type="button" className="secondary" id="ticker-config" aria-expanded="false" aria-controls="ticker-menu">Ticker instruments</button>
            <div id="ticker-menu" className="ticker-menu" hidden></div>
          </div>
          <button type="button" className="secondary icon-btn" id="notify-toggle" aria-expanded="false" aria-controls="notify-pop" aria-label="Notifications"><Icon name="bell" />Alerts</button>
          <div className="popover notify-pop" id="notify-pop" hidden>
            <p className="hint pop-lead">Desk alerts</p>
            <ul className="notify-list" id="notify-list"><li className="hint">No desk alerts yet.</li></ul>
          </div>
          <button type="button" className="secondary icon-btn" id="account-toggle" aria-expanded="false" aria-controls="account-pop">Research</button>
          <div className="popover" id="account-pop" hidden>
            <p className="pop-lead"><strong>Research session</strong></p>
            <p className="hint pop-copy">This terminal reads market figures. It does not place orders.</p>
            <p className="hint stack-gap" id="data-status">Checking the desk…</p>
          </div>
          <button type="button" className="secondary ask-toggle" id="ask-toggle" aria-expanded="false">Ask</button>
        </div>
      </header>
      <div className="crumb-bar">
        <ol className="crumbs" id="crumbs">
          <li><button type="button" id="crumb-desk">Research terminal</button></li>
          <li><span id="crumb-board">Market overview</span></li>
        </ol>
      </div>
      <p className="alarm-banner" id="alarm-banner" role="status"></p>
      <div className="alarm-strip" id="alarm-strip">
        <button type="button" className="secondary" id="alarm-enable">Enable reversal alarm</button>
        <details className="alarm-note">
          <summary>How the reversal alarm is read</summary>
          <span className="hint" id="alarm-status">Watching Nifty, Bank Nifty, and Sensex.</span>
        </details>
      </div>
      <main className="workspace">
        <aside>
          <div className="rail-head">
            <p className="rail-label">Workspace</p>
            <button type="button" className="secondary sidebar-collapse" id="sidebar-collapse" aria-pressed="false" aria-label="Collapse sidebar"><Icon name="chevron-left" /></button>
          </div>
          <nav className="nav" id="desk-nav" aria-label="Desk boards">
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-overview">Overview</button>
              <div className="nav-menu" id="nav-overview">
                <button type="button" className="secondary" id="overview" data-board="overview" title="Market overview">Market overview</button>
                <button type="button" className="secondary" id="pulse" data-board="pulse" title="Market pulse">Market pulse</button>
                <button type="button" className="secondary" id="gate" data-board="gate" title="Research gate">Research gate</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-scans">Scanners</button>
              <div className="nav-menu" id="nav-scans">
                <button type="button" className="secondary" id="home" data-board="home" title="F&amp;O scan">F&amp;O scan</button>
                <button type="button" className="secondary" id="premarket" data-board="premarket" title="Premarket">Premarket</button>
                <button type="button" className="secondary" id="screener" data-board="screener" title="Screener">Screener</button>
                <button type="button" className="secondary" id="sar" data-board="sar" title="Parabolic SAR">Parabolic SAR</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-research">Research</button>
              <div className="nav-menu" id="nav-research">
                <button type="button" className="secondary" id="profile" data-board="profile" title="Stock profile">Stock profile</button>
                <button type="button" className="secondary" id="patterns" data-board="patterns" title="Pattern detection">Pattern detection</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-session">Market session</button>
              <div className="nav-menu" id="nav-session">
                <button type="button" className="secondary" id="morning" data-board="morning" title="Morning brief">Morning brief</button>
                <button type="button" className="secondary" id="direction" data-board="direction" title="Direction">Direction</button>
                <button type="button" className="secondary" id="range" data-board="range" title="52-week analysis">52-week analysis</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-market">Market analytics</button>
              <div className="nav-menu" id="nav-market">
                <button type="button" className="secondary" id="sectors" data-board="sectors" title="Sector analysis">Sector analysis</button>
                <button type="button" className="secondary" id="growth" data-board="growth" title="Growth scanner">Growth scanner</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-personal">Personal workspace</button>
              <div className="nav-menu" id="nav-personal">
                <button type="button" className="secondary" id="watchlists" data-board="watchlists" title="Watchlists">Watchlists</button>
                <button type="button" className="secondary" id="saved" data-board="saved" title="Saved research">Saved research</button>
                <button type="button" className="secondary" id="recent" data-board="recent" title="Recently viewed">Recently viewed</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="true" aria-controls="nav-settings">Settings</button>
              <div className="nav-menu" id="nav-settings">
                <button type="button" className="secondary" id="preferences" data-board="preferences" title="Preferences">Preferences</button>
                <button type="button" className="secondary" id="sources" data-board="sources" title="Data sources">Data sources</button>
                <button type="button" className="secondary" id="settings" data-board="settings" title="Application settings">Application settings</button>
              </div>
            </div>
          </nav>
          <form id="symbol-form">
            <label htmlFor="symbol">Underlying</label>
            <div className="row">
              <div className="combo">
                <input id="symbol" name="symbol" type="text" defaultValue="" placeholder="RELIANCE" autoComplete="off" maxLength={32} role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="symbol-list" />
                <ul className="combo-list" id="symbol-list" role="listbox" hidden></ul>
              </div>
              <button type="submit">Load</button>
            </div>
            <p className="hint cta-note">Research context, not an order.</p>
          </form>
          <p className="hint stack-gap">Watchlist</p>
          <div className="chips" id="chips"></div>
          <button type="button" className="link watch-add" id="watch-add">Add the loaded name</button>
        </aside>
        <section className="board" id="board" aria-live="polite">
          <div className="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>
          <p className="hint">Loading the market overview…</p>
        </section>
        <aside className="rail">
          <p className="status" id="status">Checking the agent…</p>
          <form id="ask-form" className="ask">
            <label htmlFor="question">Ask the research assistant</label>
            <p className="hint" id="ask-context">Context: the open board. Source figures stay separate from the written interpretation.</p>
            <textarea id="question" placeholder="Write an NSE F&O research note. Cover published results, technicals, and the trend."></textarea>
            <div className="row">
              <button type="submit" id="ask">Write the note</button>
              <button type="button" className="secondary" id="clear">New chat</button>
            </div>
            <div className="note ask-note" id="ask-note" aria-live="polite"><p className="hint">The note appears here. Name a symbol, or load one first.</p></div>
            <p className="hint">The note uses the figures on this desk. The assistant does not place orders.</p>
          </form>
        </aside>
      </main>
      <aside className="stock-drawer" id="stock-drawer" hidden aria-labelledby="stock-drawer-title">
        <div className="stock-drawer-head">
          <div>
            <p className="mast">Stock detail</p>
            <h2 id="stock-drawer-title">Name</h2>
          </div>
          <button type="button" className="secondary" id="stock-drawer-close">Close</button>
        </div>
        <div className="segmented" id="stock-drawer-tabs" role="tablist" aria-label="Stock detail"></div>
        <div id="stock-drawer-body"></div>
      </aside>
      <div className="scrim" id="scrim" hidden></div>
      <div className="palette" id="palette" role="dialog" aria-modal="true" aria-labelledby="palette-title" hidden>
        <p id="palette-title" className="hint pop-lead">Search stocks, boards, and research</p>
        <input id="palette-input" type="search" placeholder="Symbol, company, sector, or board" autoComplete="off" aria-label="Search stocks, boards, and research" />
        <ul className="palette-list" id="palette-list" role="listbox"></ul>
      </div>
      <div className="chart-expand" id="chart-expand" hidden>
        <button type="button" className="secondary" id="chart-expand-close">Close chart</button>
        <div id="chart-expand-body"></div>
      </div>
      <div className="toasts" id="toasts" aria-live="polite"></div>
    </>
  );
}
