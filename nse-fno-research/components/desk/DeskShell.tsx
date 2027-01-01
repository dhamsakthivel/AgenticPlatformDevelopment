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
              <h1>Research desk</h1>
            </div>
            <span className="mode-badge">Research</span>
          </div>
        </div>
        <div className="ticker" id="market-strip" aria-label="Market strip">
          <div className="ticker-track" id="ticker"><span className="tick">Loading the market strip…</span></div>
        </div>
        <div className="command-tools">
          <button type="button" className="secondary menu-toggle" id="menu-toggle" aria-expanded="false" aria-controls="desk-nav">Boards</button>
          <button type="button" className="search-trigger" id="search-trigger" aria-label="Search boards and names">Search <kbd>⌘K</kbd></button>
          <div className="segmented" role="group" aria-label="Theme">
            <button type="button" className="theme-choice tab" id="theme-dark" aria-pressed="false">Dark</button>
            <button type="button" className="theme-choice tab" id="theme-light" aria-pressed="true">Light</button>
          </div>
          <button type="button" className="market-badge closed" id="market-status" aria-expanded="false" aria-controls="market-pop">Market</button>
          <div className="popover" id="market-pop" hidden>
            <p className="hint" style={{ margin: "0 0 6px" }}>NSE cash session, India time</p>
            <p style={{ margin: 0 }}>Pre-market from 09:00. Live from 09:15 to 15:30. After hours after that. Weekends are closed.</p>
            <button type="button" className="secondary ticker-pause" id="ticker-pause" aria-pressed="false">Pause strip</button>
          </div>
          <button type="button" className="secondary ask-toggle" id="ask-toggle" aria-expanded="false">Ask</button>
        </div>
      </header>
      <div className="crumb-bar">
        <ol className="crumbs" id="crumbs">
          <li><button type="button" id="crumb-desk">Research desk</button></li>
          <li><span id="crumb-board">Research gate</span></li>
        </ol>
        <p className="purpose">Read the session figures, then open a name.</p>
      </div>
      <p className="alarm-banner" id="alarm-banner" role="status"></p>
      <div className="alarm-strip" id="alarm-strip">
        <button type="button" className="secondary" id="alarm-enable">Enable reversal alarm</button>
        <span className="hint" id="alarm-status">Watching Nifty, Bank Nifty, and Sensex.</span>
      </div>
      <main className="workspace">
        <aside>
          <p className="rail-label">Workspace</p>
          <nav className="nav" id="desk-nav" aria-label="Desk boards">
            <button type="button" className="secondary" id="gate" data-board="gate">Gate</button>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="false" aria-controls="nav-scans">Scans</button>
              <div className="nav-menu" id="nav-scans" hidden>
                <button type="button" className="secondary" id="home" data-board="home">F&amp;O scan</button>
                <button type="button" className="secondary" id="premarket" data-board="premarket">Premarket</button>
                <button type="button" className="secondary" id="profile" data-board="profile">Profile</button>
                <button type="button" className="secondary" id="patterns" data-board="patterns">Patterns</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="false" aria-controls="nav-session">Session</button>
              <div className="nav-menu" id="nav-session" hidden>
                <button type="button" className="secondary" id="morning" data-board="morning">Morning</button>
                <button type="button" className="secondary" id="direction" data-board="direction">Direction</button>
                <button type="button" className="secondary" id="range" data-board="range">52-week</button>
              </div>
            </div>
            <div className="nav-group">
              <button type="button" className="secondary nav-group-toggle" aria-expanded="false" aria-controls="nav-market">Market</button>
              <div className="nav-menu" id="nav-market" hidden>
                <button type="button" className="secondary" id="sectors" data-board="sectors">Sectors</button>
                <button type="button" className="secondary" id="growth" data-board="growth">Growth</button>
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
          <p className="hint" style={{ marginTop: 12 }}>Watchlist</p>
          <div className="chips" id="chips"></div>
          <button type="button" className="link" id="watch-add" style={{ marginTop: 8 }}>Add the loaded name</button>
        </aside>
        <section className="board" id="board" aria-live="polite">
          <div className="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>
          <p className="hint">Loading the research gate…</p>
        </section>
        <aside className="rail">
          <p className="status" id="status">Checking the agent…</p>
          <form id="ask-form" className="ask">
            <label htmlFor="question">Ask the agent</label>
            <textarea id="question" placeholder="Write an NSE F&O research note. Cover published results, technicals, and the trend."></textarea>
            <div className="row">
              <button type="submit" id="ask">Write the note</button>
              <button type="button" className="secondary" id="clear">New chat</button>
            </div>
            <p className="hint">The board uses the agent tools and does not need a model sign-in. The written note does.</p>
          </form>
        </aside>
      </main>
      <div className="scrim" id="scrim" hidden></div>
      <div className="palette" id="palette" role="dialog" aria-modal="true" aria-labelledby="palette-title" hidden>
        <p id="palette-title" className="hint" style={{ margin: "0 0 6px" }}>Go to a board or a name</p>
        <input id="palette-input" type="search" placeholder="Type a board or symbol" autoComplete="off" />
        <ul className="palette-list" id="palette-list" role="listbox"></ul>
      </div>
      <div className="toasts" id="toasts" aria-live="polite"></div>
    </>
  );
}
