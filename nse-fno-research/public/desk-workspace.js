(() => {
  const app = window.deskApp;
  if (!app) return;
  window.deskWorkspaceReady = true;

  const board = app.board;
  const recentKey = "desk-recent";
  const savedKey = "desk-saved-research";
  const listsKey = "desk-watchlists";
  const notesKey = "desk-research-notes";
  const tickerKey = "desk-ticker-visible";
  const searchKey = "desk-recent-searches";
  const prefKey = "desk-preferences";

  const readJson = (key, fallback) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "null");
      return value == null ? fallback : value;
    } catch {
      return fallback;
    }
  };
  const writeJson = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  };

  const shorts = {
    overview: "OV", pulse: "PU", gate: "GT", home: "FO", premarket: "PM", screener: "SC",
    profile: "PR", patterns: "PT", morning: "MB", direction: "DR", range: "52",
    sectors: "SE", growth: "GR", sar: "SA", watchlists: "WL", saved: "SV", recent: "RC",
    preferences: "PF", sources: "DS", settings: "ST",
  };
  document.querySelectorAll(".nav button[data-board]").forEach((button) => {
    button.dataset.short = shorts[button.dataset.board] || button.textContent.trim().slice(0, 2);
  });

  function rememberSearch(label) {
    const next = [label, ...readJson(searchKey, []).filter((item) => item !== label)].slice(0, 8);
    writeJson(searchKey, next);
  }
  function rememberRecent(symbol) {
    const name = String(symbol || "").trim().toUpperCase();
    if (!name) return;
    writeJson(recentKey, [name, ...readJson(recentKey, []).filter((item) => item !== name)].slice(0, 20));
  }

  function fuzzy(hay, needle) {
    const text = hay.toUpperCase();
    const query = needle.toUpperCase();
    if (!query) return true;
    if (text.includes(query)) return true;
    let index = 0;
    for (const char of text) {
      if (char === query[index]) index += 1;
      if (index === query.length) return true;
    }
    return false;
  }

  let catalogCache = [];
  async function warmCatalog() {
    if (catalogCache.length) return catalogCache;
    const sectors = await loadJson("/api/sectors").catch(() => null);
    catalogCache = sectors?.names || [];
    return catalogCache;
  }

  function catalogNames() {
    const payloads = app.payloads();
    const rows = [];
    const add = (symbol, name, sector, kind) => {
      if (!symbol) return;
      rows.push({ symbol: String(symbol).toUpperCase(), name: name || "", sector: sector || "", kind });
    };
    (payloads.sectors?.names || catalogCache).forEach((row) => add(row.symbol, row.name, row.sector, "Stock"));
    (payloads.range?.rows || []).forEach((row) => add(row.symbol, row.name, row.sector, "Stock"));
    (payloads.direction?.book || []).forEach((row) => add(row.symbol, row.name, row.sector, "Stock"));
    (payloads.growth?.rows || []).forEach((row) => add(row.symbol, row.name, "", "Stock"));
    (payloads.patterns?.patterns || []).forEach((pattern) => {
      (pattern.hits || []).forEach((hit) => add(hit.symbol, "", hit.sector, "Pattern"));
    });
    return rows;
  }

  window.deskSearchCatalog = (query) => {
    const text = query.trim();
    const items = [];
    Object.entries(app.boardNames).forEach(([id, label]) => {
      items.push({ kind: "Board", label, hay: label, run: () => document.querySelector(`#${id}`)?.click() });
    });
    ["NIFTY", "BANKNIFTY", "SENSEX", "FINNIFTY", "MIDCPNIFTY", "INDIAVIX"].forEach((label) => {
      items.push({ kind: "Index", label, hay: label, run: () => openDetail(label) });
    });
    const sectors = new Set((app.payloads().sectors?.sectors || []).map((row) => row.sector).filter(Boolean));
    sectors.forEach((label) => {
      items.push({ kind: "Sector", label, hay: label, run: () => { document.querySelector("#sectors")?.click(); } });
    });
    app.getWatchlist().forEach((label) => {
      items.push({ kind: "Watchlist", label, hay: label, run: () => openDetail(label) });
    });
    readJson(recentKey, []).forEach((label) => {
      items.push({ kind: "Recent", label, hay: label, run: () => openDetail(label) });
    });
    readJson(savedKey, []).forEach((item) => {
      items.push({ kind: "Saved", label: item.title, hay: `${item.title} ${item.symbol || ""}`, run: () => document.querySelector("#saved")?.click() });
    });
    catalogNames().forEach((row) => {
      items.push({
        kind: row.kind,
        label: row.name ? `${row.symbol} · ${row.name}` : row.symbol,
        hay: `${row.symbol} ${row.name} ${row.sector}`,
        run: () => openDetail(row.symbol),
      });
    });
    const seen = new Set();
    const needle = text.toUpperCase();
    const unique = items.filter((item) => {
      const key = `${item.kind}:${item.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const direct = unique.filter((item) => !needle || item.hay.toUpperCase().includes(needle));
    const matched = (direct.length || needle.length < 4 ? direct : unique.filter((item) => fuzzy(item.hay, needle))).sort((left, right) => {
      const rank = (item) => item.hay.toUpperCase().startsWith(needle) ? 0 : item.hay.toUpperCase().includes(needle) ? 1 : 2;
      return rank(left) - rank(right);
    }).slice(0, 24);
    if (!text) {
      const recent = readJson(searchKey, []).map((label) => ({
        kind: "Recent search",
        label,
        run: () => openDetail(label),
      }));
      return [...recent, ...matched].slice(0, 24);
    }
    const typed = /^[A-Z0-9&.-]{1,32}$/i.test(text)
      ? [{ kind: "Open", label: text.toUpperCase(), run: () => openDetail(text) }]
      : [];
    return [...matched, ...typed];
  };

  const originalLoad = app.loadSymbol;
  app.loadSymbol = async (raw) => {
    rememberRecent(raw);
    rememberSearch(String(raw || "").trim().toUpperCase());
    return originalLoad(raw);
  };
  window.loadSymbol = app.loadSymbol;

  function visibleTickerIds() {
    const saved = readJson(tickerKey, null);
    if (Array.isArray(saved) && saved.length) return saved;
    return ["nifty", "banknifty", "sensex", "finnifty", "midcpnifty", "nasdaq", "spx", "nikkei", "gold", "silver", "copper", "brent"];
  }
  window.deskTickerFilter = (rows) => {
    const ids = new Set(visibleTickerIds());
    return rows.filter((row) => row.ok && ids.has(row.id));
  };

  function paintTickerMenu() {
    const menu = document.querySelector("#ticker-menu");
    if (!menu) return;
    const ids = new Set(visibleTickerIds());
    const rows = window.deskTickerRows || [];
    menu.innerHTML = rows.map((row) => `
      <label><input type="checkbox" data-ticker="${app.escapeHtml(row.id)}" ${ids.has(row.id) ? "checked" : ""} /> ${app.escapeHtml(row.label)}</label>
    `).join("") || `<p class="hint">Ticker instruments load with the quotes.</p>`;
  }

  document.querySelector("#ticker-config")?.addEventListener("click", (event) => {
    event.stopPropagation();
    const menu = document.querySelector("#ticker-menu");
    const open = menu.hidden;
    paintTickerMenu();
    menu.hidden = !open;
    document.querySelector("#ticker-config").setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.querySelector("#ticker-menu")?.addEventListener("change", (event) => {
    const box = event.target.closest("input[data-ticker]");
    if (!box) return;
    const ids = new Set(visibleTickerIds());
    if (box.checked) ids.add(box.dataset.ticker);
    else ids.delete(box.dataset.ticker);
    writeJson(tickerKey, [...ids]);
    app.paintTicker((window.deskTickerRows || []).filter((row) => row.ok));
  });

  function setSidebar(collapsed) {
    if (collapsed) document.documentElement.dataset.sidebar = "collapsed";
    else delete document.documentElement.dataset.sidebar;
    try { localStorage.setItem("desk-sidebar", collapsed ? "collapsed" : "open"); } catch {}
    const button = document.querySelector("#sidebar-collapse");
    if (button) {
      button.setAttribute("aria-pressed", collapsed ? "true" : "false");
      button.innerHTML = collapsed
        ? `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`
        : `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`;
    }
  }
  setSidebar(document.documentElement.dataset.sidebar === "collapsed");
  document.querySelector("#sidebar-collapse")?.addEventListener("click", () => {
    setSidebar(document.documentElement.dataset.sidebar !== "collapsed");
  });

  function bindPop(toggleId, popId) {
    const toggle = document.querySelector(toggleId);
    const pop = document.querySelector(popId);
    if (!toggle || !pop) return;
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = pop.hidden;
      document.querySelectorAll(".command .popover").forEach((item) => { item.hidden = true; });
      pop.hidden = !open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }
  bindPop("#notify-toggle", "#notify-pop");
  bindPop("#account-toggle", "#account-pop");
  document.addEventListener("click", (event) => {
    if (event.target.closest(".command .popover") || event.target.closest("#notify-toggle") || event.target.closest("#account-toggle") || event.target.closest("#market-status")) return;
    document.querySelector("#notify-pop") && (document.querySelector("#notify-pop").hidden = true);
    document.querySelector("#account-pop") && (document.querySelector("#account-pop").hidden = true);
  });

  const alerts = [];
  function pushAlert(text) {
    if (!text || alerts.includes(text)) return;
    alerts.unshift(text);
    const list = document.querySelector("#notify-list");
    if (!list) return;
    list.innerHTML = alerts.slice(0, 8).map((item) => `<li>${app.escapeHtml(item)}</li>`).join("");
  }
  document.addEventListener("desk-alert", (event) => {
    if (typeof event.detail === "string") pushAlert(event.detail);
  });
  const banner = document.querySelector("#alarm-banner");
  if (banner) {
    new MutationObserver(() => {
      if (banner.classList.contains("show") && banner.textContent.trim()) pushAlert(banner.textContent.trim());
    }).observe(banner, { attributes: true, childList: true, characterData: true, subtree: true });
  }

  function metric(label, value, note) {
    return `<div class="metric"><span>${app.escapeHtml(label)}</span><b>${value}</b>${note ? `<small class="metric-note">${note}</small>` : ""}</div>`;
  }

  async function loadJson(path) {
    const response = await fetch(path, { signal: AbortSignal.timeout(90000) });
    const payload = await response.json();
    if (!response.ok || payload.ok === false) throw new Error(payload.error || "The board did not load.");
    return payload;
  }

  function symbolButton(symbol) {
    return `<button type="button" class="link" data-symbol="${app.escapeHtml(symbol)}">${app.escapeHtml(symbol)}</button>`;
  }

  async function paintOverview() {
    app.markNav("overview");
    app.paintCrumbs("overview");
    board.innerHTML = `<p class="hint">Loading the market overview…</p>`;
    try {
      const [ticker, morning, direction, premarket, reversal, sectors] = await Promise.all([
        loadJson("/api/ticker").catch(() => null),
        loadJson("/api/morning").catch(() => null),
        loadJson("/api/direction").catch(() => null),
        loadJson("/api/preopen").catch(() => null),
        loadJson("/api/reversal").catch(() => null),
        loadJson("/api/sectors").catch(() => null),
      ]);
      const indices = (ticker?.rows || []).filter((row) => row.ok).slice(0, 6);
      const book = direction?.book || [];
      const up = book.filter((row) => row.priceChange > 0).length;
      const down = book.filter((row) => row.priceChange < 0).length;
      const leaders = [...book].sort((a, b) => b.priceChange - a.priceChange).slice(0, 5);
      const laggards = [...book].sort((a, b) => a.priceChange - b.priceChange).slice(0, 5);
      const sectorRows = [...(sectors?.sectors || [])].filter((row) => row.day != null).sort((a, b) => b.day - a.day);
      const strongSectors = sectorRows.slice(0, 4);
      const weakSectors = [...sectorRows].reverse().slice(0, 4);
      const sectorLine = (row) => `<tr><td>${app.escapeHtml(row.sector)}</td><td>${app.escapeHtml(row.phase || "")}</td><td class="${app.changeClass(row.day)}">${app.signed(row.day)}%</td><td>${app.num(row.advances, 0)} / ${app.num(row.declines, 0)}</td></tr>`;
      const indexCards = indices.map((row) => metric(row.label, `${app.num(row.level)}`, `<span class="${app.changeClass(row.changePercent)}">${app.signed(row.changePercent)}%</span> · ${app.escapeHtml(row.asOf || "time unavailable")}`)).join("");
      const moveRows = (rows) => rows.map((row) => `<tr><td>${symbolButton(row.symbol)}</td><td>${app.escapeHtml(row.sector || "")}</td><td class="${app.changeClass(row.priceChange)}">${app.signed(row.priceChange)}%</td><td>${app.escapeHtml(row.reading || "")}</td></tr>`).join("");
      board.innerHTML = `
        <div class="head"><div><h2 class="name">Market overview</h2><p class="sub">Delayed Yahoo prints and the saved desk boards. Research context, not an order.</p></div></div>
        <p class="freshness">${app.escapeHtml(ticker?.delay || "Quotes can be delayed.")} ${ticker?.asOf ? `Ticker as of ${app.escapeHtml(ticker.asOf)}.` : ""}</p>
        <div class="metrics">${indexCards || metric("Indices", "—", "Ticker unavailable")}</div>
        <div class="metrics three">
          ${metric("Futures book up", app.num(up, 0), "Last futures session")}
          ${metric("Futures book down", app.num(down, 0), "Last futures session")}
          ${metric("Premarket", premarket?.ready ? `${app.num(premarket.advances, 0)} up` : "Not ready", premarket?.sessionLabel || premarket?.note || "")}
        </div>
        <div class="overview-grid">
          <section><h2>Top futures gainers</h2><div class="table-wrap"><table><thead><tr><th>Symbol</th><th>Sector</th><th>Change</th><th>Reading</th></tr></thead><tbody>${moveRows(leaders) || "<tr><td colspan='4'>Direction board unavailable.</td></tr>"}</tbody></table></div></section>
          <section><h2>Top futures losers</h2><div class="table-wrap"><table><thead><tr><th>Symbol</th><th>Sector</th><th>Change</th><th>Reading</th></tr></thead><tbody>${moveRows(laggards) || "<tr><td colspan='4'>Direction board unavailable.</td></tr>"}</tbody></table></div></section>
        </div>
        <div class="overview-grid">
          <section><h2>Strongest sectors</h2><div class="table-wrap"><table><thead><tr><th>Sector</th><th>Phase</th><th>Day</th><th>Up / down</th></tr></thead><tbody>${strongSectors.map(sectorLine).join("") || "<tr><td colspan='4'>Sector board unavailable.</td></tr>"}</tbody></table></div></section>
          <section><h2>Weakest sectors</h2><div class="table-wrap"><table><thead><tr><th>Sector</th><th>Phase</th><th>Day</th><th>Up / down</th></tr></thead><tbody>${weakSectors.map(sectorLine).join("") || "<tr><td colspan='4'>Sector board unavailable.</td></tr>"}</tbody></table></div></section>
        </div>
        <h2>Index reversal watch</h2>
        <div class="metrics three">${(reversal?.indexes || []).map((row) => metric(row.name, app.num(row.price), row.side === "up" ? "Up reversal" : row.side === "down" ? "Down reversal" : "No reversal")).join("") || metric("Reversal", "—", "Unavailable")}</div>
        <h2>Morning snapshot</h2>
        <p class="hint">${morning?.ready ? `${app.escapeHtml(morning.briefingLabel || "")} · ${app.num(morning.advances, 0)} up · ${app.num(morning.declines, 0)} down` : app.escapeHtml(morning?.note || "The morning brief is not ready.")}</p>
        <p class="hint"><button type="button" class="link" id="open-gate">Open the research gate</button> · <button type="button" class="link" id="open-morning">Open the morning brief</button></p>`;
      board.querySelector("#open-gate")?.addEventListener("click", () => document.querySelector("#gate")?.click());
      board.querySelector("#open-morning")?.addEventListener("click", () => document.querySelector("#morning")?.click());
      wireDetailButtons();
    } catch (error) {
      board.innerHTML = `<p class="error">${app.escapeHtml(error.message || "The market overview did not load.")}</p>`;
    }
  }

  async function paintPulse() {
    app.markNav("pulse");
    app.paintCrumbs("pulse");
    board.innerHTML = `<p class="hint">Loading market pulse…</p>`;
    try {
      const [direction, reversal, morning] = await Promise.all([
        loadJson("/api/direction"),
        loadJson("/api/reversal").catch(() => null),
        loadJson("/api/morning").catch(() => null),
      ]);
      const book = direction.book || [];
      const counts = {};
      book.forEach((row) => { counts[row.reading] = (counts[row.reading] || 0) + 1; });
      board.innerHTML = `
        <div class="head"><div><h2 class="name">Market pulse</h2><p class="sub">${app.num(book.length, 0)} futures names · ${app.escapeHtml(direction.sessions?.at(-1) || "session unavailable")}</p></div></div>
        <p class="hint">${app.escapeHtml(direction.note || "")}</p>
        <div class="metrics">
          ${["New longs", "Shorts covering", "New shorts", "Longs leaving", "Flat"].map((name) => metric(name, app.num(counts[name] || 0, 0))).join("")}
        </div>
        <h2>Breadth</h2>
        <p>${morning?.ready ? `${app.num(morning.advances, 0)} cash advances and ${app.num(morning.declines, 0)} declines in the morning brief.` : "Morning breadth is not ready."}</p>
        <h2>Index pulse</h2>
        <div class="table-wrap"><table><thead><tr><th>Index</th><th>Last</th><th>State</th><th>Note</th></tr></thead><tbody>
          ${(reversal?.indexes || []).map((row) => `<tr><td>${app.escapeHtml(row.name)}</td><td>${app.num(row.price)}</td><td>${row.side === "up" ? "Up reversal" : row.side === "down" ? "Down reversal" : "No reversal"}</td><td>${app.escapeHtml(row.expiryNote || "")}</td></tr>`).join("") || "<tr><td colspan='4'>Reversal read unavailable.</td></tr>"}
        </tbody></table></div>`;
    } catch (error) {
      board.innerHTML = `<p class="error">${app.escapeHtml(error.message || "Market pulse did not load.")}</p>`;
    }
  }

  async function paintScreener() {
    app.markNav("screener");
    app.paintCrumbs("screener");
    board.innerHTML = `<p class="hint">Loading the screener from the saved F&O boards…</p>`;
    try {
      const [sectors, range, direction, patterns] = await Promise.all([
        loadJson("/api/sectors"),
        loadJson("/api/range"),
        loadJson("/api/direction"),
        loadJson("/api/patterns").catch(() => null),
      ]);
      const rangeBy = new Map((range.rows || []).map((row) => [row.symbol, row]));
      const dirBy = new Map((direction.book || []).map((row) => [row.symbol, row]));
      const patternBy = new Map();
      (patterns?.patterns || []).forEach((pattern) => {
        (pattern.hits || []).forEach((hit) => {
          if (!patternBy.has(hit.symbol)) patternBy.set(hit.symbol, pattern.name);
        });
      });
      const rows = (sectors.names || []).map((row) => ({
        ...row,
        fromHigh: rangeBy.get(row.symbol)?.fromHigh ?? null,
        reading: dirBy.get(row.symbol)?.reading || "—",
        pattern: patternBy.get(row.symbol) || "—",
      }));
      const sectorOptions = [...new Set(rows.map((row) => row.sector).filter(Boolean))].sort();
      board.innerHTML = `
        <div class="head"><div><h2 class="name">Screener</h2><p class="sub">${app.num(rows.length, 0)} F&O names from the sector, range, direction, and pattern boards.</p></div></div>
        <p class="hint">Filters use figures already calculated on those boards. A match is research context, not an order.</p>
        <div class="table-tools">
          <input id="screen-find" type="search" placeholder="Symbol or name" />
          <select id="screen-sector"><option value="">All sectors</option>${sectorOptions.map((name) => `<option>${app.escapeHtml(name)}</option>`).join("")}</select>
          <select id="screen-reading"><option value="">All futures readings</option>${["New longs", "New shorts", "Longs leaving", "Shorts covering", "Flat"].map((name) => `<option>${name}</option>`).join("")}</select>
          <select id="screen-pattern"><option value="">All patterns</option><option value="any">Has a traced pattern</option></select>
          <label class="hint"><input id="screen-near-high" type="checkbox" /> Within 5% of the 52-week high</label>
          <input id="screen-min" type="number" inputmode="decimal" placeholder="Min last" />
          <input id="screen-max" type="number" inputmode="decimal" placeholder="Max last" />
        </div>
        <div class="table-wrap"><table id="screen-table"><thead><tr><th>Symbol</th><th>Name</th><th>Sector</th><th>Last</th><th>Day</th><th>From high</th><th>Futures</th><th>Pattern</th></tr></thead><tbody></tbody></table></div>`;
      const paint = () => {
        const query = board.querySelector("#screen-find").value.trim().toUpperCase();
        const sector = board.querySelector("#screen-sector").value;
        const reading = board.querySelector("#screen-reading").value;
        const pattern = board.querySelector("#screen-pattern").value;
        const near = board.querySelector("#screen-near-high").checked;
        const minLast = Number(board.querySelector("#screen-min").value);
        const maxLast = Number(board.querySelector("#screen-max").value);
        const filtered = rows.filter((row) => {
          if (query && !`${row.symbol} ${row.name}`.toUpperCase().includes(query)) return false;
          if (sector && row.sector !== sector) return false;
          if (reading && row.reading !== reading) return false;
          if (pattern === "any" && row.pattern === "—") return false;
          if (near && !(row.fromHigh != null && row.fromHigh >= -5)) return false;
          if (Number.isFinite(minLast) && board.querySelector("#screen-min").value !== "" && !(row.close >= minLast)) return false;
          if (Number.isFinite(maxLast) && board.querySelector("#screen-max").value !== "" && !(row.close <= maxLast)) return false;
          return true;
        });
        board.querySelector("#screen-table tbody").innerHTML = filtered.map((row) => `
          <tr>
            <td>${symbolButton(row.symbol)}</td>
            <td>${app.escapeHtml(row.name || "")}</td>
            <td>${app.escapeHtml(row.sector || "")}</td>
            <td>${app.num(row.close)}</td>
            <td class="${app.changeClass(row.day)}">${app.signed(row.day)}%</td>
            <td>${row.fromHigh == null ? "—" : `${app.signed(row.fromHigh)}%`}</td>
            <td>${app.escapeHtml(row.reading)}</td>
            <td>${app.escapeHtml(row.pattern)}</td>
          </tr>`).join("") || `<tr><td colspan="8">No name matches these filters.</td></tr>`;
        wireDetailButtons();
      };
      ["#screen-find", "#screen-sector", "#screen-reading", "#screen-pattern", "#screen-near-high", "#screen-min", "#screen-max"].forEach((selector) => {
        board.querySelector(selector)?.addEventListener("input", paint);
        board.querySelector(selector)?.addEventListener("change", paint);
      });
      paint();
    } catch (error) {
      board.innerHTML = `<p class="error">${app.escapeHtml(error.message || "The screener did not load.")}</p>`;
    }
  }

  function readLists() {
    const saved = readJson(listsKey, null);
    if (saved && Array.isArray(saved.lists) && saved.lists.length) return saved;
    return { active: "Desk", lists: [{ name: "Desk", symbols: app.getWatchlist() }] };
  }
  function saveLists(state) {
    writeJson(listsKey, state);
    const active = state.lists.find((list) => list.name === state.active) || state.lists[0];
    if (active) app.setWatchlist(active.symbols);
  }

  function paintWatchlists() {
    app.markNav("watchlists");
    app.paintCrumbs("watchlists");
    const state = readLists();
    const active = state.lists.find((list) => list.name === state.active) || state.lists[0];
    board.innerHTML = `
      <div class="head"><div><h2 class="name">Watchlists</h2><p class="sub">Saved in this browser. Opening a name uses the existing research board.</p></div></div>
      <div class="table-tools">
        <select id="list-pick">${state.lists.map((list) => `<option ${list.name === active.name ? "selected" : ""}>${app.escapeHtml(list.name)}</option>`).join("")}</select>
        <input id="list-new-name" maxlength="40" placeholder="New watchlist" />
        <button type="button" id="list-new">New watchlist</button>
        <input id="list-rename-name" maxlength="40" placeholder="Rename to" value="${app.escapeHtml(active.name)}" />
        <button type="button" class="secondary" id="list-rename">Rename</button>
        <button type="button" class="secondary" id="list-add">Add loaded name</button>
        <button type="button" class="secondary" id="list-delete">Delete watchlist</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Symbol</th><th>Note</th><th></th></tr></thead><tbody>
        ${(active.symbols || []).map((symbol) => {
          const note = readJson(notesKey, {})[symbol] || "";
          return `<tr><td>${symbolButton(symbol)}</td><td><input data-note="${app.escapeHtml(symbol)}" value="${app.escapeHtml(note)}" maxlength="140" /></td><td><button type="button" class="secondary" data-remove="${app.escapeHtml(symbol)}">Remove</button></td></tr>`;
        }).join("") || "<tr><td colspan='3'>This watchlist is empty.</td></tr>"}
      </tbody></table></div>`;
    board.querySelector("#list-pick")?.addEventListener("change", (event) => {
      state.active = event.target.value;
      saveLists(state);
      paintWatchlists();
    });
    board.querySelector("#list-new")?.addEventListener("click", () => {
      const name = board.querySelector("#list-new-name")?.value.trim();
      if (!name) { app.toast("Enter a watchlist name"); return; }
      if (state.lists.some((list) => list.name === name)) { app.toast("That watchlist already exists"); return; }
      state.lists.push({ name, symbols: [] });
      state.active = name;
      saveLists(state);
      paintWatchlists();
    });
    board.querySelector("#list-rename")?.addEventListener("click", () => {
      const name = board.querySelector("#list-rename-name")?.value.trim();
      if (!name) { app.toast("Enter a new watchlist name"); return; }
      if (state.lists.some((list) => list.name === name && list !== active)) { app.toast("That watchlist already exists"); return; }
      active.name = name;
      state.active = name;
      saveLists(state);
      paintWatchlists();
    });
    board.querySelector("#list-delete")?.addEventListener("click", () => {
      if (state.lists.length < 2) { app.toast("Keep at least one watchlist"); return; }
      if (!confirm(`Delete the ${active.name} watchlist from this browser?`)) return;
      state.lists = state.lists.filter((list) => list !== active);
      state.active = state.lists[0].name;
      saveLists(state);
      paintWatchlists();
    });
    board.querySelector("#list-add")?.addEventListener("click", () => {
      const symbol = document.querySelector("#symbol")?.value.trim().toUpperCase();
      if (!symbol) { app.toast("Load a name first"); return; }
      if (!active.symbols.includes(symbol)) active.symbols.unshift(symbol);
      saveLists(state);
      paintWatchlists();
    });
    board.querySelectorAll("[data-remove]").forEach((button) => {
      button.addEventListener("click", () => {
        active.symbols = active.symbols.filter((symbol) => symbol !== button.dataset.remove);
        saveLists(state);
        paintWatchlists();
      });
    });
    board.querySelectorAll("[data-note]").forEach((input) => {
      input.addEventListener("change", () => {
        const notes = readJson(notesKey, {});
        notes[input.dataset.note] = input.value.trim();
        writeJson(notesKey, notes);
        app.toast("Note saved");
      });
    });
    wireDetailButtons();
  }

  function paintSaved() {
    app.markNav("saved");
    app.paintCrumbs("saved");
    const items = readJson(savedKey, []);
    board.innerHTML = `
      <div class="head"><div><h2 class="name">Saved research</h2><p class="sub">Notes stay in this browser.</p></div></div>
      <form id="save-form" class="table-tools">
        <input id="save-title" placeholder="Title" maxlength="80" />
        <input id="save-symbol" placeholder="Symbol" maxlength="32" />
        <button type="submit">Save note</button>
        <button type="button" class="secondary" id="save-export">Export summary</button>
      </form>
      <textarea id="save-body" placeholder="Research note"></textarea>
      <div class="compare-grid stack-gap">
        <input id="compare-a" placeholder="Compare symbol" maxlength="32" />
        <input id="compare-b" placeholder="With symbol" maxlength="32" />
      </div>
      <button type="button" class="secondary watch-add" id="compare-run">Compare</button>
      <div id="compare-out"></div>
      <div class="table-wrap stack-gap"><table><thead><tr><th>Title</th><th>Symbol</th><th>Saved</th><th></th></tr></thead><tbody>
        ${items.map((item, index) => `<tr><td>${app.escapeHtml(item.title)}</td><td>${item.symbol ? symbolButton(item.symbol) : "—"}</td><td>${app.escapeHtml(item.savedAt)}</td><td><button type="button" class="secondary" data-drop="${index}">Remove</button></td></tr>`).join("") || "<tr><td colspan='4'>No saved research yet.</td></tr>"}
      </tbody></table></div>`;
    board.querySelector("#save-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = board.querySelector("#save-title").value.trim();
      const symbol = board.querySelector("#save-symbol").value.trim().toUpperCase();
      const body = board.querySelector("#save-body").value.trim();
      if (!title || !body) { app.toast("Add a title and a note"); return; }
      writeJson(savedKey, [{ title, symbol, body, savedAt: new Date().toISOString() }, ...items].slice(0, 40));
      paintSaved();
    });
    board.querySelector("#save-export")?.addEventListener("click", () => {
      const text = items.map((item) => `${item.title}\n${item.symbol || ""}\n${item.body}`).join("\n\n") || "No saved research.";
      download("saved-research.txt", text, "text/plain");
    });
    board.querySelectorAll("[data-drop]").forEach((button) => {
      button.addEventListener("click", () => {
        items.splice(Number(button.dataset.drop), 1);
        writeJson(savedKey, items);
        paintSaved();
      });
    });
    board.querySelector("#compare-run")?.addEventListener("click", async () => {
      const left = board.querySelector("#compare-a").value.trim();
      const right = board.querySelector("#compare-b").value.trim();
      const out = board.querySelector("#compare-out");
      if (!left || !right) { out.innerHTML = `<p class="error">Enter two symbols.</p>`; return; }
      out.innerHTML = `<p class="hint">Loading both names…</p>`;
      try {
        const [a, b] = await Promise.all([research(left), research(right)]);
        out.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Figure</th><th>${app.escapeHtml(left.toUpperCase())}</th><th>${app.escapeHtml(right.toUpperCase())}</th></tr></thead><tbody>
          ${compareRow("Last", a.market?.price, b.market?.price)}
          ${compareRow("Day", a.market?.dayChangePercent, b.market?.dayChangePercent, true)}
          ${compareRow("52-week high", a.market?.fiftyTwoWeekHigh, b.market?.fiftyTwoWeekHigh)}
          ${compareRow("52-week low", a.market?.fiftyTwoWeekLow, b.market?.fiftyTwoWeekLow)}
          ${compareRow("RSI 14", a.market?.rsi14, b.market?.rsi14)}
        </tbody></table></div>
        <p class="hint">Figures come from the existing research feed. This comparison is not an order.</p>`;
      } catch (error) {
        out.innerHTML = `<p class="error">${app.escapeHtml(error.message || "The comparison did not load.")}</p>`;
      }
    });
    wireDetailButtons();
  }

  function compareRow(label, left, right, percent) {
    const show = (value) => value == null ? "—" : percent ? `${app.signed(value)}%` : app.num(value);
    return `<tr><td>${label}</td><td>${show(left)}</td><td>${show(right)}</td></tr>`;
  }

  async function research(symbol) {
    const response = await fetch("/api/research", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol }),
      signal: AbortSignal.timeout(45000),
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || "Research did not load.");
    return {
      market: payload.market?.result,
      results: payload.results?.result,
      brief: payload.brief,
      screen: payload.screen,
      optionChain: payload.optionChain,
      volume: payload.volume,
    };
  }

  function paintRecent() {
    app.markNav("recent");
    app.paintCrumbs("recent");
    const items = readJson(recentKey, []);
    board.innerHTML = `
      <div class="head"><div><h2 class="name">Recently viewed</h2><p class="sub">Names opened on this browser.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Symbol</th></tr></thead><tbody>
        ${items.map((symbol) => `<tr><td>${symbolButton(symbol)}</td></tr>`).join("") || "<tr><td>No names opened yet.</td></tr>"}
      </tbody></table></div>`;
    wireDetailButtons();
  }

  function paintPreferences() {
    app.markNav("preferences");
    app.paintCrumbs("preferences");
    const prefs = readJson(prefKey, { density: "comfortable" });
    board.innerHTML = `
      <div class="head"><div><h2 class="name">Preferences</h2><p class="sub">Stored in this browser.</p></div></div>
      <label for="pref-density">Table density</label>
      <select id="pref-density"><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select>
      <p class="hint">Theme stays on the header control. Ticker instruments stay in the market menu.</p>`;
    const select = board.querySelector("#pref-density");
    select.value = prefs.density || "comfortable";
    document.body.dataset.density = select.value;
    select.addEventListener("change", () => {
      writeJson(prefKey, { density: select.value });
      document.body.dataset.density = select.value;
    });
  }

  function paintSources() {
    app.markNav("sources");
    app.paintCrumbs("sources");
    board.innerHTML = `
      <div class="head"><div><h2 class="name">Data sources</h2><p class="sub">The desk keeps the feeds it already uses.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Board</th><th>Source</th><th>Freshness</th></tr></thead><tbody>
        <tr><td>Quotes, ticker, 52-week</td><td>Yahoo Finance</td><td>Delayed. Not the NSE live feed.</td></tr>
        <tr><td>Open interest, premarket</td><td>NSE</td><td>Session snapshots saved on this desk.</td></tr>
        <tr><td>Morning brief</td><td>Yahoo Finance, NSE, news wires</td><td>Weekday 08:45 IST, or the saved read.</td></tr>
        <tr><td>News and deals</td><td>Moneycontrol</td><td>Loaded with a stock.</td></tr>
        <tr><td>Gift Nifty</td><td>NSE IX</td><td>Shown on the morning brief.</td></tr>
      </tbody></table></div>
      <p class="hint">A missing print stays blank. The desk does not fill it with a made-up value.</p>`;
  }

  function paintSettings() {
    app.markNav("settings");
    app.paintCrumbs("settings");
    board.innerHTML = `
      <div class="head"><div><h2 class="name">Application settings</h2><p class="sub">Local display settings for this browser.</p></div></div>
      <div class="row">
        <button type="button" id="settings-light">Use light workspace</button>
        <button type="button" class="secondary" id="settings-dark">Use dark theme</button>
        <button type="button" class="secondary" id="settings-sidebar">Toggle sidebar</button>
      </div>
      <p class="hint">Clearing saved research removes notes, recent names, and extra watchlists from this browser. The desk boards themselves stay on the server.</p>
      <button type="button" class="secondary" id="settings-clear">Clear local research</button>`;
    board.querySelector("#settings-light")?.addEventListener("click", () => document.querySelector("#theme-light")?.click());
    board.querySelector("#settings-dark")?.addEventListener("click", () => document.querySelector("#theme-dark")?.click());
    board.querySelector("#settings-sidebar")?.addEventListener("click", () => document.querySelector("#sidebar-collapse")?.click());
    board.querySelector("#settings-clear")?.addEventListener("click", () => {
      if (!confirm("Clear saved research, recent names, and extra watchlists from this browser?")) return;
      ["desk-recent", "desk-saved-research", "desk-watchlists", "desk-research-notes", "desk-recent-searches"].forEach((key) => localStorage.removeItem(key));
      app.toast("Local research cleared");
    });
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  function tableMatrix(table) {
    const headers = [...table.querySelectorAll("thead th")].map((cell) => cell.innerText.trim());
    const query = (table.dataset.filter || "").trim().toUpperCase();
    const rows = [...table.querySelectorAll("tbody tr")]
      .filter((row) => !row.classList.contains("candle-detail"))
      .filter((row) => !query || row.innerText.toUpperCase().includes(query))
      .map((row) => [...row.cells].map((cell) => cell.innerText.trim().replace(/\s+/g, " ")));
    return { headers, rows };
  }
  function csvEscape(value) {
    const text = String(value ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }
  function exportTable(table, kind) {
    const { headers, rows } = tableMatrix(table);
    if (kind === "csv") {
      const text = [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
      download("desk-table.csv", text, "text/csv");
      return;
    }
    const html = `<table><thead><tr>${headers.map((cell) => `<th>${app.escapeHtml(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${app.escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    download("desk-table.xls", html, "application/vnd.ms-excel");
  }

  function enhanceTables() {
    board.querySelectorAll("table").forEach((table) => {
      if (table.dataset.tools === "1" || !table.tHead) return;
      table.dataset.tools = "1";
      const tools = document.createElement("div");
      tools.className = "table-tools";
      tools.innerHTML = `<input type="search" placeholder="Filter rows" aria-label="Filter rows" /><button type="button" class="secondary" data-export="csv">Export CSV</button><button type="button" class="secondary" data-export="xls">Export Excel</button><button type="button" class="secondary" data-cols="1">Columns</button>`;
      table.parentElement?.before(tools);
      const menu = document.createElement("div");
      menu.className = "col-menu";
      menu.hidden = true;
      [...table.querySelectorAll("thead th")].forEach((th, index) => {
        const label = document.createElement("label");
        label.innerHTML = `<input type="checkbox" checked data-col="${index}" /> ${app.escapeHtml(th.innerText.trim() || `Column ${index + 1}`)}`;
        menu.appendChild(label);
      });
      tools.after(menu);
      const pageSize = 40;
      let page = 0;
      const pager = document.createElement("div");
      pager.className = "table-pager";
      menu.after(pager);
      const applyView = () => {
        const query = tools.querySelector("input")?.value.trim().toUpperCase() || "";
        table.dataset.filter = query;
        const rows = [...table.querySelectorAll("tbody tr")].filter((row) => !row.classList.contains("candle-detail"));
        const matched = rows.filter((row) => !query || row.innerText.toUpperCase().includes(query));
        const pages = Math.max(1, Math.ceil(matched.length / pageSize));
        if (page >= pages) page = pages - 1;
        rows.forEach((row) => { row.hidden = true; });
        matched.slice(page * pageSize, page * pageSize + pageSize).forEach((row) => { row.hidden = false; });
        table.querySelectorAll("tbody tr.candle-detail").forEach((row) => {
          row.hidden = Boolean(row.previousElementSibling?.hidden);
        });
        if (matched.length > pageSize) {
          pager.hidden = false;
          pager.innerHTML = `<button type="button" class="secondary" data-page="prev">Previous</button><span>${page + 1} / ${pages}</span><button type="button" class="secondary" data-page="next">Next</button>`;
        } else {
          pager.hidden = true;
          pager.innerHTML = "";
        }
      };
      tools.querySelector("input")?.addEventListener("input", () => { page = 0; applyView(); });
      pager.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-page]");
        if (!button) return;
        page += button.dataset.page === "next" ? 1 : -1;
        if (page < 0) page = 0;
        applyView();
      });
      table.addEventListener("desk-sorted", () => { page = 0; applyView(); });
      applyView();
      tools.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.dataset.export) exportTable(table, button.dataset.export);
        if (button.dataset.cols) menu.hidden = !menu.hidden;
      });
      menu.addEventListener("change", (event) => {
        const box = event.target.closest("input[data-col]");
        if (!box) return;
        const index = Number(box.dataset.col);
        table.querySelectorAll("tr").forEach((row) => {
          const cell = row.children[index];
          if (cell) cell.hidden = !box.checked;
        });
      });
    });
    board.querySelectorAll(".chart-grid figure, .chart-grid .chart-card, .chart-grid > *").forEach((card) => {
      if (card.querySelector(".chart-expand-btn") || card.dataset.expand === "1") return;
      card.dataset.expand = "1";
      card.classList.add("chart-card");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary chart-expand-btn";
      button.textContent = "Expand";
      button.addEventListener("click", () => {
        const host = document.querySelector("#chart-expand");
        const body = document.querySelector("#chart-expand-body");
        body.innerHTML = card.innerHTML;
        body.querySelector(".chart-expand-btn")?.remove();
        host.hidden = false;
      });
      card.appendChild(button);
    });
  }

  document.querySelector("#chart-expand-close")?.addEventListener("click", () => {
    document.querySelector("#chart-expand").hidden = true;
  });

  const drawer = document.querySelector("#stock-drawer");
  let detailTab = "Overview";
  let detailPayload = null;
  let detailSymbol = "";

  function closeDetail() {
    if (drawer) drawer.hidden = true;
    detailSymbol = "";
    window.deskDetailSymbol = "";
    const context = document.querySelector("#ask-context");
    const boardName = document.querySelector("#crumb-board")?.textContent;
    if (context && boardName) context.textContent = `Context: ${boardName}. Source figures stay separate from the written interpretation.`;
  }
  document.querySelector("#stock-drawer-close")?.addEventListener("click", closeDetail);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && drawer && !drawer.hidden) closeDetail();
  });

  function detailValue(value, digits = 2) {
    return value == null || Number.isNaN(Number(value)) ? "—" : app.num(value, digits);
  }

  function paintDetail() {
    if (!detailPayload || !drawer) return;
      const market = detailPayload.market || {};
      const priorClose = market.price != null && market.dayChangePercent != null
        ? market.price / (1 + market.dayChangePercent / 100)
        : market.dayLevels?.previousClose;
    const chain = detailPayload.optionChain || {};
    const payloads = app.payloads();
    const pattern = (payloads.patterns?.patterns || []).flatMap((item) => (item.hits || []).map((hit) => ({ ...hit, pattern: item.name }))).find((hit) => hit.symbol === detailSymbol);
    const pre = [...(payloads.premarket?.buys || []), ...(payloads.premarket?.sells || [])].find((row) => row.symbol === detailSymbol);
    const profileBuy = (payloads.profile?.buys || []).find((row) => row.symbol === detailSymbol);
    const profileSell = (payloads.profile?.sells || []).find((row) => row.symbol === detailSymbol);
    const profile = profileBuy || profileSell;
    const range = (payloads.range?.rows || []).find((row) => row.symbol === detailSymbol);
    const direction = (payloads.direction?.book || []).find((row) => row.symbol === detailSymbol);
    const classification = profileBuy ? "Buy profile" : profileSell ? "Sell profile" : pattern ? pattern.pattern : "No research label loaded";
    const entry = profile?.entry ?? pre?.entry ?? pattern?.trigger ?? null;
    const signals = [
      profileBuy ? "Buy profile signal" : "",
      profileSell ? "Sell profile signal" : "",
      pattern ? `${pattern.pattern} pattern` : "",
      direction?.reading ? `Futures: ${direction.reading}` : "",
      pre ? "Premarket row" : "",
    ].filter(Boolean);
    document.querySelector("#stock-drawer-title").textContent = `${market.name || detailSymbol} · ${detailSymbol}`;
    const tabs = ["Overview", "Premarket", "Profile", "Patterns", "52-Week", "Historical Research"];
    document.querySelector("#stock-drawer-tabs").innerHTML = tabs.map((tab) => `<button type="button" class="tab" role="tab" data-tab="${tab}" aria-selected="${tab === detailTab}">${tab}</button>`).join("");
    const body = document.querySelector("#stock-drawer-body");
    if (market.ok === false) {
      body.innerHTML = `<p class="error">${app.escapeHtml(market.error || "No quote.")}</p>`;
      return;
    }
    const overview = `
      <p class="price">${detailValue(market.price)} <span class="${app.changeClass(market.dayChangePercent)}">${market.dayChangePercent == null ? "—" : `${app.signed(market.dayChangePercent)}%`}</span></p>
      <div class="metrics">
        ${metric("Sector", app.escapeHtml(range?.sector || direction?.sector || "—"))}
        ${metric("Previous close", detailValue(priorClose))}
        ${metric("Entry", detailValue(entry), profile ? "Profile entry" : pre ? "Premarket entry" : pattern ? "Pattern trigger" : "No entry loaded")}
        ${metric("Research label", app.escapeHtml(classification))}
        ${metric("52-week high", detailValue(market.fiftyTwoWeekHigh))}
        ${metric("52-week low", detailValue(market.fiftyTwoWeekLow))}
        ${metric("Futures", app.escapeHtml(direction?.reading || "—"), direction ? `${app.signed(direction.priceChange)}%` : "")}
        ${metric("Bid / ask", pre ? `${detailValue(pre.bidPrice)} / ${detailValue(pre.askPrice)}` : "—", pre ? "Premarket book" : "No premarket row")}
      </div>
      <p class="hint">${signals.length ? `Related signals: ${app.escapeHtml(signals.join(" · "))}` : "No related research signal is loaded for this name."}</p>
      <p class="hint">Source: ${app.escapeHtml(market.yahooSymbol || "Yahoo Finance")} · ${app.escapeHtml(market.asOf || "time unavailable")}. ${app.escapeHtml(market.coverage?.priceDelay || "Quotes can be delayed.")}</p>
      <p class="hint">A research label does not say what the price will do next.</p>
      <button type="button" id="detail-board">Open the full research board</button>`;
    const panels = {
      Overview: overview,
      Premarket: pre ? `<p>Entry ${pre.entryState === "ready" ? detailValue(pre.entry) : "—"} · ${app.escapeHtml(pre.entryLabel || "")}</p><p>Bid ${detailValue(pre.bidQty, 0)} @ ${detailValue(pre.bidPrice)} · Ask ${detailValue(pre.askQty, 0)} @ ${detailValue(pre.askPrice)}</p><p class="hint">${app.escapeHtml(payloads.premarket?.asOf || "")}</p>` : `<p class="hint">No premarket row is loaded for this name.</p>`,
      Profile: profile ? `<p>Last ${detailValue(profile.last)} · entry ${detailValue(profile.entry)} · book ${detailValue(profile.book)}</p><p>Value ${detailValue(profile.val)}–${detailValue(profile.vah)} · control ${detailValue(profile.poc)}</p>` : `<p class="hint">No profile signal is loaded for this name.</p>`,
      Patterns: pattern ? `<p>${app.escapeHtml(pattern.pattern)} · ${app.escapeHtml(pattern.status || "")}</p><p>Last ${detailValue(pattern.close)} · trigger ${detailValue(pattern.trigger)} · ${pattern.distance == null ? "—" : `${app.signed(pattern.distance)}% from trigger`}</p><p class="hint">${app.escapeHtml(pattern.detail || "")}</p>` : `<p class="hint">No traced pattern is loaded for this name.</p>`,
      "52-Week": range ? `<p>Last ${detailValue(range.price)} · low ${detailValue(range.low)} · high ${detailValue(range.high)}</p><p>From low ${range.fromLow == null ? "—" : `${app.signed(range.fromLow)}%`} · from high ${range.fromHigh == null ? "—" : `${app.signed(range.fromHigh)}%`}</p>` : `<p>High ${detailValue(market.fiftyTwoWeekHigh)} · low ${detailValue(market.fiftyTwoWeekLow)}</p>`,
      "Historical Research": `<p>${app.escapeHtml(market.trendDetail || "Open the full board for the session history.")}</p><p class="hint">Published results and the written note stay on the full research board.</p>`,
    };
    body.innerHTML = panels[detailTab] || overview;
    body.querySelector("#detail-board")?.addEventListener("click", () => {
      closeDetail();
      app.loadSymbol(detailSymbol);
    });
    document.querySelector("#stock-drawer-tabs").onclick = (event) => {
      const button = event.target.closest("button[data-tab]");
      if (!button) return;
      detailTab = button.dataset.tab;
      paintDetail();
    };
  }

  function snapshotFromBoards(symbol) {
    const payloads = app.payloads();
    const sector = [...(payloads.sectors?.names || []), ...catalogCache].find((row) => row.symbol === symbol);
    const range = (payloads.range?.rows || []).find((row) => row.symbol === symbol);
    const price = range?.price ?? sector?.close ?? null;
    if (price == null && !sector && !range) return null;
    return {
      market: {
        ok: true,
        name: sector?.name || symbol,
        price,
        dayChangePercent: sector?.day ?? null,
        fiftyTwoWeekHigh: range?.high ?? null,
        fiftyTwoWeekLow: range?.low ?? null,
        asOf: payloads.range?.asOf || payloads.sectors?.asOf || null,
        yahooSymbol: `${symbol}.NS`,
        coverage: { priceDelay: "Board figures while the research quote loads. Quotes can be delayed." },
      },
    };
  }

  async function openDetail(symbol) {
    const name = String(symbol || "").trim().toUpperCase();
    if (!name || !drawer) return;
    rememberRecent(name);
    rememberSearch(name);
    detailSymbol = name;
    window.deskDetailSymbol = name;
    detailTab = "Overview";
    drawer.hidden = false;
    document.querySelector("#stock-drawer-title").textContent = name;
    const snapshot = snapshotFromBoards(name);
    if (snapshot) {
      detailPayload = snapshot;
      paintDetail();
    } else {
      document.querySelector("#stock-drawer-body").innerHTML = `<p class="hint">Loading ${app.escapeHtml(name)}…</p>`;
    }
    const context = document.querySelector("#ask-context");
    if (context) context.textContent = `Context: ${document.querySelector("#crumb-board")?.textContent || "board"} · ${name}. Source figures stay separate from the written interpretation.`;
    try {
      const payload = await research(name);
      if (detailSymbol !== name) return;
      detailPayload = payload;
      paintDetail();
    } catch (error) {
      if (detailSymbol !== name) return;
      if (!snapshot) document.querySelector("#stock-drawer-body").innerHTML = `<p class="error">${app.escapeHtml(error.message || "The stock detail did not load.")}</p>`;
    }
  }

  function wireDetailButtons() {
    board.querySelectorAll("[data-symbol]").forEach((button) => {
      if (button.dataset.detail === "1") return;
      button.dataset.detail = "1";
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        openDetail(button.dataset.symbol);
      }, true);
    });
  }

  const routes = {
    overview: paintOverview,
    pulse: paintPulse,
    screener: paintScreener,
    watchlists: paintWatchlists,
    saved: paintSaved,
    recent: paintRecent,
    preferences: paintPreferences,
    sources: paintSources,
    settings: paintSettings,
  };
  Object.entries(routes).forEach(([id, paint]) => {
    document.querySelector(`#${id}`)?.addEventListener("click", () => {
      closeDetail();
      paint();
    });
  });
  document.querySelectorAll(".nav button[data-board]").forEach((button) => {
    button.addEventListener("click", () => closeDetail());
  });

  let refreshingTables = false;
  const observer = new MutationObserver((records) => {
    enhanceTables();
    wireDetailButtons();
    const rowsChanged = records.some((record) => record.target instanceof Element && (record.target.tagName === "TBODY" || record.target.closest?.("tbody")));
    if (!refreshingTables && rowsChanged) {
      refreshingTables = true;
      board.querySelectorAll("table[data-tools='1']").forEach((table) => table.dispatchEvent(new Event("desk-sorted")));
      refreshingTables = false;
    }
    const context = document.querySelector("#ask-context");
    const boardName = document.querySelector("#crumb-board")?.textContent;
    if (context && boardName && !detailSymbol) context.textContent = `Context: ${boardName}. Source figures stay separate from the written interpretation.`;
  });
  observer.observe(board, { childList: true, subtree: true });

  document.querySelector("#watch-add")?.addEventListener("click", () => {
    const state = readLists();
    const active = state.lists.find((list) => list.name === state.active) || state.lists[0];
    if (active) {
      active.symbols = app.getWatchlist();
      saveLists(state);
    }
  });

  warmCatalog();
  paintOverview();
})();
