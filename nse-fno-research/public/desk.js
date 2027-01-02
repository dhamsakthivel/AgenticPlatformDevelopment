const chips = ["NIFTY", "BANKNIFTY", "SENSEX", "FINNIFTY", "MIDCPNIFTY", "INDIAVIX", "RELIANCE", "HDFCBANK", "TCS", "INFY"];
    const chipBox = document.querySelector("#chips");
    const board = document.querySelector("#board");
    const statusEl = document.querySelector("#status");
    const symbolInput = document.querySelector("#symbol");
    let session = null;
    let streamAbort = null;
    let askToken = 0;

    const watchKey = "desk-watchlist";
    function readWatchlist() {
      try {
        const saved = JSON.parse(localStorage.getItem(watchKey) || "null");
        if (Array.isArray(saved) && saved.length) return saved.map((name) => String(name).toUpperCase()).slice(0, 16);
      } catch {}
      return chips.slice();
    }
    let watchlist = readWatchlist();
    function saveWatchlist() {
      try { localStorage.setItem(watchKey, JSON.stringify(watchlist)); } catch {}
    }
    function renderWatchlist() {
      chipBox.innerHTML = "";
      watchlist.forEach((name) => {
        const chip = document.createElement("span");
        chip.className = "chip";
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = name;
        button.addEventListener("click", () => {
          symbolInput.value = name;
          loadSymbol(name);
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "chip-remove";
        remove.setAttribute("aria-label", `Remove ${name}`);
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          watchlist = watchlist.filter((item) => item !== name);
          saveWatchlist();
          renderWatchlist();
          toast(`${name} removed from the watchlist`);
        });
        chip.append(button, remove);
        chipBox.appendChild(chip);
      });
    }
    renderWatchlist();

    document.querySelector("#symbol-form").addEventListener("submit", (event) => {
      event.preventDefault();
      loadSymbol(symbolInput.value);
    });
    document.querySelector("#ask-form").addEventListener("submit", (event) => {
      event.preventDefault();
      askAgent();
    });
    document.querySelector("#clear").addEventListener("click", () => {
      session = null;
      askToken += 1;
      if (streamAbort) streamAbort.abort();
      showAsk("<p class='hint'>Chat cleared. The next question starts a new note.</p>");
    });

    function showAsk(html) {
      const rail = document.querySelector("#ask-note");
      const note = document.querySelector("#note");
      if (rail) {
        rail.innerHTML = html;
        rail.scrollIntoView({ block: "nearest" });
      }
      if (note) note.innerHTML = html;
    }

    function num(value, digits = 2) {
      if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
      return Number(value).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    function rupees(value) {
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
      return `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
    }
    function valueTotal(rows) {
      return (rows || []).reduce((sum, row) => sum + (Number(row.matchedValue) || 0), 0);
    }
    function signed(value, digits = 2) {
      if (value === null || value === undefined) return "—";
      const text = num(value, digits);
      return value > 0 ? `+${text}` : text;
    }
    function publicLink(url) {
      if (typeof url !== "string") return "";
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
        return parsed.href;
      } catch {
        return "";
      }
    }
    function escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    }
    function renderNote(text) {
      return escapeHtml(text).split("\n").map((line) => {
        const rich = line.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
        if (line.startsWith("## ")) return `<h3>${rich.slice(3)}</h3>`;
        if (line.startsWith("# ")) return `<h2>${rich.slice(2)}</h2>`;
        if (!line.trim()) return "";
        return `<p>${rich}</p>`;
      }).join("");
    }
    function changeClass(value) {
      if (value > 0) return "up-text";
      if (value < 0) return "down-text";
      return "";
    }

    let scanPayload = null;
    function scanTilt(row) {
      return Math.abs(row.callChange || 0) + Math.abs(row.putChange || 0);
    }
    function scanRows(title, rows, tone) {
      const body = (rows || []).map((row, index) => `
        <tr>
          <td class="rank">${index + 1}</td>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button></td>
          <td>${num(row.underlying)}</td>
          <td class="${changeClass(row.changePercent)}">${signed(row.changePercent)}%</td>
          <td>${num(scanTilt(row), 0)}</td>
          <td class="${row.callChange > 0 ? "up-text" : "down-text"}">${signed(row.callChange, 0)}</td>
          <td class="${row.putChange > 0 ? "up-text" : "down-text"}">${signed(row.putChange, 0)}</td>
        </tr>`).join("");
      return `
        <section class="scan-pane">
          <h2>${escapeHtml(title)} <span class="bias ${tone}">${(rows || []).length}</span></h2>
          <div class="table-wrap">
            <table>
              <thead><tr><th class="rank">#</th><th>Symbol</th><th>Last</th><th>Change</th><th>Tilt</th><th>Call</th><th>Put</th></tr></thead>
              <tbody>${body || "<tr><td colspan='7'>None on this scan.</td></tr>"}</tbody>
            </table>
          </div>
        </section>`;
    }
    function paintScan(scan) {
      scanPayload = scan;
      const calls = scan.callLoaded?.length || 0;
      const puts = scan.putLoaded?.length || 0;
      const matched = calls + puts;
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">F&amp;O scan</h2>
            <p class="sub">Nearest expiry ${escapeHtml(scan.expiry || "—")} · ${escapeHtml(scan.asOf || "time unavailable")}</p>
          </div>
          <button type="button" class="secondary" id="refresh-scan">Refresh</button>
        </div>
        <div class="metrics three">
          <div class="metric"><span>Call loaded, put unwound</span><b>${calls}</b></div>
          <div class="metric"><span>Put loaded, call unwound</span><b>${puts}</b></div>
          <div class="metric"><span>Names scanned</span><b>${matched} / ${num(scan.scanned, 0)}</b></div>
        </div>
        <div class="scan-tools">
          <input id="scan-filter" type="search" placeholder="Find a symbol" autocomplete="off" />
          <p class="hint">Tilt is the call change plus the put change. The largest tilt is first. Click a heading to sort.</p>
        </div>
        <div class="segmented" role="tablist" aria-label="Scan side" id="scan-side">
          <button type="button" class="tab" role="tab" data-side="all" aria-pressed="true" aria-selected="true">Both <span class="tab-count">${matched}</span></button>
          <button type="button" class="tab" role="tab" data-side="calls" aria-pressed="false" aria-selected="false">Calls <span class="tab-count">${calls}</span></button>
          <button type="button" class="tab" role="tab" data-side="puts" aria-pressed="false" aria-selected="false">Puts <span class="tab-count">${puts}</span></button>
        </div>
        <div class="scan-split" id="scan-split">
          <div data-side-pane="calls">${scanRows("Call loaded, put unwound", scan.callLoaded, "down")}</div>
          <div data-side-pane="puts">${scanRows("Put loaded, call unwound", scan.putLoaded, "up")}</div>
        </div>
        <p class="hint">${escapeHtml(scan.note || "")}</p>
        ${scan.missed ? `<p class="hint">${num(scan.missed, 0)} names did not return a chain.</p>` : ""}`;
      board.querySelector("#refresh-scan")?.addEventListener("click", () => loadScan(true));
      board.querySelector("#scan-side")?.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        const side = button.dataset.side;
        board.querySelectorAll("#scan-side button").forEach((item) => {
          const on = item === button ? "true" : "false";
          item.setAttribute("aria-pressed", on);
          item.setAttribute("aria-selected", on);
        });
        board.querySelectorAll("#scan-split [data-side-pane]").forEach((pane) => {
          pane.hidden = side !== "all" && pane.dataset.sidePane !== side;
        });
      });
      board.querySelector("#scan-filter")?.addEventListener("input", (event) => {
        const query = event.target.value.trim().toUpperCase();
        board.querySelectorAll(".scan-pane tbody tr").forEach((row) => {
          const symbol = row.querySelector("[data-symbol]")?.dataset.symbol || "";
          row.hidden = Boolean(query) && !symbol.includes(query);
        });
      });
      wireSymbols();
    }
    let morningPayload = null;
    let directionPayload = null;
    let premarketPayload = null;
    let rangePayload = null;
    let patternPayload = null;
    let profilePayload = null;
    let sectorPayload = null;
    let growthPayload = null;
    let sarPayload = null;
    let viewToken = 0;
    function premarketTable(title, rows) {
      const body = (rows || []).map((row, index) => `
        <tr>
          <td>${index + 1}</td>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button></td>
          <td>${row.entryState === "ready" ? num(row.entry) : "—"}<div class="hint">${escapeHtml(row.entryLabel || "")}</div></td>
          <td>${escapeHtml(row.sector || "—")}</td>
          <td>${num(row.previousClose)}${row.priorClose ? `<div class="hint">Ex-action base. Unadjusted close ${num(row.priorClose)}</div>` : ""}</td>
          <td>${num(row.bidQty, 0)} @ ${num(row.bidPrice)}</td>
          <td>${num(row.askQty, 0)} @ ${num(row.askPrice)}</td>
          <td>${rupees(row.matchedValue)}</td>
          <td class="${changeClass(row.bidVsClose)}">${signed(row.bidVsClose)}%</td>
          <td class="${changeClass(row.askVsClose)}">${signed(row.askVsClose)}%</td>
        </tr>`).join("");
      return `
        <h2>${escapeHtml(title)}</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>Entry</th><th>Sector</th><th>Previous close</th><th>Bid</th><th>Ask</th><th>Value</th><th>Bid vs close</th><th>Ask vs close</th></tr></thead>
            <tbody>${body || "<tr><td colspan='10'>None on this scan.</td></tr>"}</tbody>
          </table>
        </div>`;
    }
    function wireSymbols() {
      board.querySelectorAll("[data-symbol]").forEach((button) => {
        button.addEventListener("click", () => {
          symbolInput.value = button.dataset.symbol;
          loadSymbol(button.dataset.symbol);
        });
      });
    }
    function premarketArchivePicker(scan) {
      const sessions = scan.archive || [];
      if (!sessions.length) return "";
      const options = sessions.map((entry) => {
        const selected = entry.sessionDate === scan.sessionDate ? " selected" : "";
        return `<option value="${escapeHtml(entry.sessionDate)}"${selected}>${escapeHtml(entry.sessionLabel || entry.sessionDate)}</option>`;
      }).join("");
      return `
        <label for="premarket-date">Saved session</label>
        <div class="row">
          <select id="premarket-date">${options}</select>
        </div>
        <p class="hint">Each session's top 4 buy and top 4 sell stay on this desk.</p>`;
    }
    function wirePremarketArchive() {
      board.querySelector("#premarket-date")?.addEventListener("change", (event) => {
        const date = event.target.value;
        if (date) loadPremarket(false, date);
      });
    }
    function paintPremarket(scan) {
      if (!scan.archived) premarketPayload = scan;
      if (!scan.ready) {
        board.innerHTML = `
          <div class="head">
            <div>
              <h2 class="name">Premarket</h2>
              <p class="sub">Next run ${escapeHtml(scan.nextRunLabel || "09:10 IST")}</p>
            </div>
            <button type="button" class="secondary" id="refresh-premarket">Run now</button>
          </div>
          <p class="hint">${escapeHtml(scan.note || "The premarket scan runs at 09:10 IST on weekdays.")}</p>
          ${premarketArchivePicker(scan)}`;
        board.querySelector("#refresh-premarket")?.addEventListener("click", () => loadPremarket(true));
        wirePremarketArchive();
        return;
      }
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Premarket</h2>
            <p class="sub">${escapeHtml(scan.sessionLabel || "—")} · ${escapeHtml(scan.asOf || "time unavailable")} · ${num(scan.advances, 0)} up · ${num(scan.declines, 0)} down · ${num(scan.unchanged, 0)} unchanged</p>
          </div>
          <button type="button" class="secondary" id="refresh-premarket">${scan.archived ? "Latest" : "Refresh"}</button>
        </div>
        ${premarketArchivePicker(scan)}
        <p class="hint">${escapeHtml(scan.note || "")} The 09:15 candle is not an entry. A sell entry is the close of the first red 15-minute candle after it. A buy entry is the close of the first green 15-minute candle after it. Quotes can be delayed. This is a research label, not an order. Next scheduled run ${escapeHtml(scan.nextRunLabel || "09:10 IST")}.</p>
        <div class="metrics three">
          <div class="metric"><span>Top 4 buy value</span><b>${rupees(valueTotal(scan.buys))}</b></div>
          <div class="metric"><span>Top 4 sell value</span><b>${rupees(valueTotal(scan.sells))}</b></div>
          <div class="metric"><span>Total transactional value</span><b>${rupees(valueTotal(scan.buys) + valueTotal(scan.sells))}</b></div>
        </div>
        ${premarketTable("Top 4 buy", scan.buys)}
        ${premarketTable("Top 4 sell", scan.sells)}`;
      board.querySelector("#refresh-premarket")?.addEventListener("click", () => loadPremarket(!scan.archived));
      wirePremarketArchive();
      wireSymbols();
    }
    function sessionText(sessions) {
      return (sessions || []).map((value) => `${signed(value)}%`).join(", ") || "—";
    }
    function morningRows(rows) {
      const body = (rows || []).map((row) => `
        <tr>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.sector ? `${row.sector} · ` : "")}${escapeHtml(row.name || "")}</div></td>
          <td>${sessionText(row.sessions)}</td>
          <td>${num(row.close)}</td>
          <td class="${changeClass(row.changePercent)}">${signed(row.changePercent)}%</td>
          <td>${escapeHtml(row.deal || "—")}</td>
          <td class="${row.action === "Buy watch" ? "up" : row.action === "Sell watch" ? "down" : ""}"><b>${escapeHtml(row.action || "")}</b><div class="hint">${escapeHtml(row.reason || "")}${row.headline ? ` ${escapeHtml(row.headline)}` : ""}</div></td>
        </tr>`).join("");
      return `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Symbol</th><th>Last 3 sessions</th><th>Close</th><th>Last session</th><th>Bulk or block</th><th>Action</th></tr></thead>
            <tbody>${body || "<tr><td colspan='6'>None.</td></tr>"}</tbody>
          </table>
        </div>`;
    }
    function giftLevelsBlock(gift) {
      if (!gift?.levels?.length) return "";
      const near = (level) => {
        if (gift.nearestSupport && level.name === gift.nearestSupport.name && level.price === gift.nearestSupport.price) return "support";
        if (gift.nearestResistance && level.name === gift.nearestResistance.name && level.price === gift.nearestResistance.price) return "resistance";
        return "";
      };
      const rows = gift.levels.map((level) => `
        <tr class="${near(level)}">
          <td>${escapeHtml(level.name)}</td>
          <td>${num(level.price)}</td>
          <td>${level.side === "support" ? "Below the print" : level.side === "resistance" ? "Above the print" : "At the print"}</td>
        </tr>`).join("");
      return `
        <h2>Gift Nifty levels</h2>
        <p class="hint">The print is ${num(gift.level)} at ${escapeHtml(gift.asOf)}. Levels use the ${escapeHtml(gift.sessionDate)} Nifty cash session. Pivot is (high + low + close) / 3. Resistance 1 is 2 × pivot − low. Support 1 is 2 × pivot − high.</p>
        <div class="metrics">
          <div class="metric"><span>Nearest support</span><b>${gift.nearestSupport ? num(gift.nearestSupport.price) : "—"}</b><span>${escapeHtml(gift.nearestSupport?.name || "None below the print")}</span></div>
          <div class="metric"><span>Nearest resistance</span><b>${gift.nearestResistance ? num(gift.nearestResistance.price) : "—"}</b><span>${escapeHtml(gift.nearestResistance?.name || "None above the print")}</span></div>
          <div class="metric"><span>Pivot</span><b>${num(gift.pivot)}</b></div>
          <div class="metric"><span>Prior high / low</span><b>${num(gift.previousLow)}–${num(gift.previousHigh)}</b></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Level</th><th>Price</th><th>Versus Gift Nifty</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>`;
    }
    function paintMorning(report) {
      morningPayload = report;
      if (!report.ready) {
        board.innerHTML = `
          <div class="head">
            <div>
              <h2 class="name">Morning brief</h2>
              <p class="sub">Next run ${escapeHtml(report.nextRunLabel || "08:45 IST")}</p>
            </div>
            <button type="button" class="secondary" id="refresh-morning">Run now</button>
          </div>
          <p class="hint">${escapeHtml(report.note || "The morning brief runs at 08:45 IST on weekdays.")}</p>`;
        board.querySelector("#refresh-morning")?.addEventListener("click", () => loadMorning(true));
        return;
      }
      const globals = (report.globals || []).map((item) => `<div class="metric"><span>${escapeHtml(item.label)}</span><b class="${changeClass(item.changePercent)}">${signed(item.changePercent)}%</b>${item.level != null ? `<small>${num(item.level)}${item.asOf ? ` · ${escapeHtml(item.asOf)}` : ""}</small>` : ""}</div>`).join("");
      const themes = (report.themes || []).map((line) => `<p>${escapeHtml(line)}</p>`).join("");
      const headlines = (report.headlines || []).map((item) => {
        const href = publicLink(item.url);
        const title = escapeHtml(item.title);
        const label = href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title;
        return `<li>${label}<span>${escapeHtml(item.source)}</span></li>`;
      }).join("");
      const sectors = (report.sectors || []).map((sector) => `
        <h2>${escapeHtml(sector.sector)} <span class="hint">${signed(sector.median)}% median · ${num(sector.count, 0)} names</span></h2>
        ${morningRows(sector.rows)}`).join("");
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Morning brief</h2>
            <p class="sub">${escapeHtml(report.briefingLabel || "—")} · session ${escapeHtml(report.marketLabel || "—")} · ${num(report.advances, 0)} up · ${num(report.declines, 0)} down</p>
          </div>
          <button type="button" class="secondary" id="refresh-morning">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")} Next scheduled run ${escapeHtml(report.nextRunLabel || "08:45 IST")}.</p>
        <div class="metrics">${globals}</div>
        ${giftLevelsBlock(report.gift)}
        ${themes}
        <p class="hint">${(report.deals || []).length
          ? `${num((report.deals || []).length, 0)} F&O bulk or block rows in the NSE file${report.dealAsOf ? ` dated ${escapeHtml(report.dealAsOf)}` : ""}.`
          : `The NSE bulk and block file${report.dealAsOf ? ` dated ${escapeHtml(report.dealAsOf)}` : ""} had no F&O name. Intraday prints below that disclosure are not in this brief.`}</p>
        <h2>Potential actions</h2>
        ${morningRows(report.lead)}
        <h2>Newsletter headlines</h2>
        <ul class="news-list">${headlines || "<li>No headlines returned.</li>"}</ul>
        ${sectors}`;
      board.querySelector("#refresh-morning")?.addEventListener("click", () => loadMorning(true));
      wireSymbols();
    }
    async function loadMorning(fresh) {
      const token = ++viewToken;
      if (!fresh && morningPayload) {
        paintMorning(morningPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Building the 08:45 brief from the previous session, the wires, and the deal file…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading the morning brief…";
      try {
        const response = await fetch(fresh ? "/api/morning?fresh=1" : "/api/morning", { signal: AbortSignal.timeout(90000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The morning brief did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Morning brief is loaded. Open a name for the full board.";
        paintMorning(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The morning brief did not answer in time." : (error.message || "The morning brief did not answer."))}</p>`;
      }
    }
    function directionCell(day) {
      if (!day) return "<td>—</td>";
      const tone = day.reading === "New shorts" || day.reading === "Longs leaving" ? "down" : day.reading === "New longs" || day.reading === "Shorts covering" ? "up" : "";
      return `<td class="${tone}"><b>${escapeHtml(day.reading)}</b><div class="hint">${num(day.close)} · ${signed(day.priceChange)}% vs prior<br />OI ${signed(day.oiChangePercent)}%</div></td>`;
    }
    function directionRows(rows) {
      const body = (rows || []).map((row) => `
        <tr>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.sector || "")} · ${escapeHtml(row.name || "")}</div></td>
          ${directionCell(row.days?.[0])}
          ${directionCell(row.days?.[1])}
          ${directionCell(row.days?.[2])}
          <td class="${changeClass(row.change3)}">${signed(row.change3)}%</td>
        </tr>`).join("");
      const labels = (rows?.[0]?.days || []).map((day) => escapeHtml(day.label || ""));
      return `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Symbol</th><th>${labels[0] || "Day 1"}</th><th>${labels[1] || "Day 2"}</th><th>${labels[2] || "Day 3"}</th><th>3-day move</th></tr></thead>
            <tbody>${body || "<tr><td colspan='5'>None in the last three sessions.</td></tr>"}</tbody>
          </table>
        </div>`;
    }
    function sessionLabels(report) {
      return (report.sessions || []).map((key) => {
        const [year, month, day] = key.split("-");
        return `${Number(day)} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(month) - 1]} ${year}`;
      });
    }
    function gateOf(report) {
      if (report.gate?.shorts && report.gate?.longs) return report.gate;
      return {
        shorts: (report.shorts || []).filter((row) => row.shortDays >= 2).slice(0, 3),
        longs: (report.longs || []).filter((row) => row.longDays >= 2).slice(0, 3),
      };
    }
    function yearExtremes(rangeReport, directionReport) {
      const latest = new Map((directionReport?.book || []).map((row) => [row.symbol, row]));
      const joined = [];
      for (const row of rangeReport?.rows || []) {
        const futures = latest.get(row.symbol);
        if (!futures || !futures.priceChange) continue;
        joined.push({ ...row, futures });
      }
      const up = (row) => row.futures.priceChange >= 0.3;
      const down = (row) => row.futures.priceChange <= -0.3;
      const nearHigh = (a, b) => b.fromHigh - a.fromHigh;
      const nearLow = (a, b) => a.fromLow - b.fromLow;
      return {
        highUp: joined.filter(up).sort(nearHigh).slice(0, 5),
        highDown: joined.filter(down).sort(nearHigh).slice(0, 5),
        lowUp: joined.filter(up).sort(nearLow).slice(0, 5),
        lowDown: joined.filter(down).sort(nearLow).slice(0, 5),
      };
    }
    function extremeTable(title, rows, edge) {
      const levelName = edge === "high" ? "52-week high" : "52-week low";
      const body = (rows || []).map((row) => {
        const level = edge === "high" ? row.high : row.low;
        const gap = edge === "high" ? row.fromHigh : row.fromLow;
        const side = row.futures.priceChange >= 0.3 ? "Up" : "Down";
        const tone = side === "Up" ? "up" : "down";
        return `
          <tr>
            <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.sector || "")} · ${escapeHtml(row.name || "")}</div></td>
            <td>${num(row.price)}</td>
            <td>${num(level)}</td>
            <td class="${changeClass(gap)}">${signed(gap)}%</td>
            <td class="${tone}"><b>${side}</b><div class="hint">${signed(row.futures.priceChange)}% vs prior<br />OI ${signed(row.futures.oiChangePercent)}%</div></td>
            <td class="${tone}">${escapeHtml(row.futures.reading || "")}</td>
          </tr>`;
      }).join("");
      return `
        <h2>${escapeHtml(title)}</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Symbol</th><th>Last</th><th>${levelName}</th><th>Versus level</th><th>Futures</th><th>Reading</th></tr></thead>
            <tbody>${body || "<tr><td colspan='6'>None in this category.</td></tr>"}</tbody>
          </table>
        </div>`;
    }
    function extremeBlocks(rangeReport, directionReport) {
      if (!rangeReport?.rows || !directionReport?.book) return "";
      const lists = yearExtremes(rangeReport, directionReport);
      const sessionKey = (directionReport.sessions || [])[directionReport.sessions.length - 1] || "";
      const session = sessionKey ? sessionLabels({ sessions: [sessionKey] })[0] : "";
      return `
        <p class="hint">Top 5 closest to the 52-week high with the last futures session up, and top 5 with that session down. The same split for the 52-week low. Futures up is a higher close${session ? ` on ${escapeHtml(session)}` : ""}. Futures down is a lower close. The reading pairs that close with the open-interest change. These labels are a research brief, not an order.</p>
        ${extremeTable("52-week high, futures up", lists.highUp, "high")}
        ${extremeTable("52-week high, futures down", lists.highDown, "high")}
        ${extremeTable("52-week low, futures up", lists.lowUp, "low")}
        ${extremeTable("52-week low, futures down", lists.lowDown, "low")}`;
    }
    function paintGate(report, rangeReport) {
      directionPayload = report;
      if (rangeReport) rangePayload = rangeReport;
      const gate = gateOf(report);
      const labels = sessionLabels(report);
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Research gate</h2>
            <p class="sub">${escapeHtml(labels.join(" · ") || "Last three sessions")}</p>
          </div>
          <button type="button" class="secondary" id="refresh-gate">Refresh</button>
        </div>
        <div class="bento">
          <div class="metric wide tint-peri"><span>Sessions</span><b>${labels.length ? labels.map((label) => escapeHtml(label)).join("<br>") : "Last three"}</b><span>Futures direction uses these closes</span></div>
          <div class="metric tint-blush"><span>New shorts</span><b class="down-text">${num(gate.shorts.length, 0)}</b><span>At least two sessions</span></div>
          <div class="metric tint-mint"><span>New longs</span><b class="up-text">${num(gate.longs.length, 0)}</b><span>At least two sessions</span></div>
        </div>
        ${extremeBlocks(rangeReport, report)}
        <h2>Top 3 new shorts</h2>
        <p class="hint">A name needs new shorts on at least two of the last three sessions. More of those sessions ranks first.</p>
        ${directionRows(gate.shorts)}
        <h2>Top 3 new longs</h2>
        ${directionRows(gate.longs)}
        <p class="hint stack-gap"><button type="button" class="secondary" id="open-direction">Full direction</button> <button type="button" class="secondary" id="open-range">Full 52-week book</button></p>`;
      board.querySelector("#refresh-gate")?.addEventListener("click", () => loadGate(true));
      board.querySelector("#open-direction")?.addEventListener("click", () => loadDirection(false));
      board.querySelector("#open-range")?.addEventListener("click", () => loadRange(false));
      wireSymbols();
    }
    async function loadJson(path, fresh) {
      const response = await fetch(fresh ? `${path}?fresh=1` : path, { signal: AbortSignal.timeout(90000) });
      const payload = await response.json();
      if (!response.ok || payload.ok === false) throw new Error(payload.error || "The desk did not load.");
      return payload;
    }
    async function loadGate(fresh) {
      const token = ++viewToken;
      if (!fresh && directionPayload?.book && rangePayload?.rows) {
        paintGate(directionPayload, rangePayload);
        return;
      }
      board.innerHTML = `<p class="hint">Reading the 52-week extremes and the last futures session…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading the research gate…";
      try {
        const [directionResult, rangeResult] = await Promise.all([
          loadJson("/api/direction", fresh),
          loadJson("/api/range", fresh),
        ]);
        if (token !== viewToken) return;
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Research gate is loaded. Open a name for the full board.";
        paintGate(directionResult, rangeResult);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The research gate did not answer in time." : (error.message || "The research gate did not answer."))}</p>`;
      }
    }
    function paintDirection(report) {
      directionPayload = report;
      const labels = sessionLabels(report);
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Futures direction</h2>
            <p class="sub">${escapeHtml(labels.join(" · ") || "Last three sessions")} · ${num((report.shorts || []).length, 0)} new shorts · ${num((report.longs || []).length, 0)} new longs</p>
          </div>
          <button type="button" class="secondary" id="refresh-direction">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        <div class="segmented" role="tablist" aria-label="Direction side" id="direction-side">
          <button type="button" class="tab" role="tab" data-side="all" aria-pressed="true" aria-selected="true">All <span class="tab-count">${num((report.shorts || []).length + (report.longs || []).length, 0)}</span></button>
          <button type="button" class="tab" role="tab" data-side="shorts" aria-pressed="false" aria-selected="false">Shorts <span class="tab-count">${num((report.shorts || []).length, 0)}</span></button>
          <button type="button" class="tab" role="tab" data-side="longs" aria-pressed="false" aria-selected="false">Longs <span class="tab-count">${num((report.longs || []).length, 0)}</span></button>
        </div>
        <div data-side-pane="shorts">
          <h2>New shorts</h2>
          ${directionRows(report.shorts)}
        </div>
        <div data-side-pane="longs">
          <h2>New longs</h2>
          ${directionRows(report.longs)}
        </div>`;
      board.querySelector("#refresh-direction")?.addEventListener("click", () => loadDirection(true));
      board.querySelector("#direction-side")?.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        const side = button.dataset.side;
        board.querySelectorAll("#direction-side button").forEach((item) => {
          const on = item === button ? "true" : "false";
          item.setAttribute("aria-pressed", on);
          item.setAttribute("aria-selected", on);
        });
        board.querySelectorAll("[data-side-pane]").forEach((pane) => {
          pane.hidden = side !== "all" && pane.dataset.sidePane !== side;
        });
      });
      wireSymbols();
    }
    async function loadDirection(fresh) {
      const token = ++viewToken;
      if (!fresh && directionPayload) {
        paintDirection(directionPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Reading the last three futures sessions…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading futures direction…";
      try {
        const response = await fetch(fresh ? "/api/direction?fresh=1" : "/api/direction", { signal: AbortSignal.timeout(90000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The futures direction did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Futures direction is loaded. Open a name for the full board.";
        paintDirection(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The futures direction did not answer in time." : (error.message || "The futures direction did not answer."))}</p>`;
      }
    }
    function rangeRows(rows) {
      const body = (rows || []).map((row) => `
        <tr>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.name || "")}</div></td>
          <td>${escapeHtml(row.sector || "")}</td>
          <td>${num(row.price)}</td>
          <td>${num(row.low)}</td>
          <td>${num(row.high)}</td>
          <td class="${changeClass(row.fromLow)}">${signed(row.fromLow)}%</td>
          <td class="${changeClass(row.fromHigh)}">${signed(row.fromHigh)}%</td>
        </tr>`).join("");
      return body || "<tr><td colspan='7'>None in this book.</td></tr>";
    }
    function paintRange(report) {
      rangePayload = report;
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">52-week range</h2>
            <p class="sub">${num((report.rows || []).length, 0)} of ${num(report.scanned, 0)} F&O names · ${escapeHtml(report.asOf || "time unavailable")}</p>
          </div>
          <button type="button" class="secondary" id="refresh-range">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        ${extremeBlocks(report, directionPayload)}
        <h2>All F&amp;O names</h2>
        <div class="row stack-gap">
          <input id="range-find" type="text" placeholder="Find a name" autocomplete="off" maxlength="32" />
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Symbol</th><th>Sector</th><th>Last</th><th>52-week low</th><th>52-week high</th><th>From low</th><th>From high</th></tr></thead>
            <tbody id="range-body">${rangeRows(report.rows)}</tbody>
          </table>
        </div>
        ${report.missed ? `<p class="hint">${num(report.missed, 0)} names did not return a 52-week high and low.</p>` : ""}`;
      board.querySelector("#refresh-range")?.addEventListener("click", () => loadRange(true));
      board.querySelector("#range-find")?.addEventListener("input", (event) => {
        const query = event.target.value.trim().toUpperCase();
        const rows = (report.rows || []).filter((row) => !query || `${row.symbol} ${row.name} ${row.sector}`.toUpperCase().includes(query));
        const body = board.querySelector("#range-body");
        if (body) body.innerHTML = rangeRows(rows);
        wireSymbols();
      });
      wireSymbols();
    }
    async function loadRange(fresh) {
      const token = ++viewToken;
      if (!fresh && rangePayload?.rows && directionPayload?.book) {
        paintRange(rangePayload);
        return;
      }
      board.innerHTML = `<p class="hint">Reading the 52-week high and low for the F&O book…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading the 52-week range…";
      try {
        const [payload, directionResult] = await Promise.all([
          loadJson("/api/range", fresh),
          loadJson("/api/direction", fresh),
        ]);
        if (token !== viewToken) return;
        directionPayload = directionResult;
        statusEl.innerHTML = "<strong>Desk ready</strong><br />52-week range is loaded. Open a name for the full board.";
        paintRange(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The 52-week range did not answer in time." : (error.message || "The 52-week range did not answer."))}</p>`;
      }
    }
    function patternSvg(hit, side, title) {
      const chart = hit.chart;
      const bars = chart?.bars || [];
      if (!bars.length) return "";
      const width = 680;
      const height = 250;
      const pad = { l: 62, r: 14, t: 22, b: 34 };
      let min = chart.trigger;
      let max = chart.trigger;
      for (const bar of bars) {
        min = Math.min(min, bar.low);
        max = Math.max(max, bar.high);
      }
      const padY = (max - min || 1) * 0.08;
      min -= padY;
      max += padY;
      const ySpan = max - min || 1;
      const x = (index) => pad.l + (bars.length === 1 ? 0 : (index / (bars.length - 1)) * (width - pad.l - pad.r));
      const y = (price) => pad.t + (1 - (price - min) / ySpan) * (height - pad.t - pad.b);
      const fixed = (value) => Number(value).toFixed(1);
      const sticks = bars.map((bar, index) => `<line x1="${fixed(x(index))}" y1="${fixed(y(bar.high))}" x2="${fixed(x(index))}" y2="${fixed(y(bar.low))}" stroke="var(--muted-foreground)" stroke-width="1"/>`).join("");
      const closes = bars.map((bar, index) => `${index ? "L" : "M"}${fixed(x(index))},${fixed(y(bar.close))}`).join("");
      const shape = (chart.shape || []).map((point, index) => `${index ? "L" : "M"}${fixed(x(point.index))},${fixed(y(point.price))}`).join("");
      const tone = side === "Up" ? "var(--up)" : "var(--down)";
      const labels = (chart.shape || []).filter((point) => point.label).map((point) => `<text x="${fixed(x(point.index))}" y="${fixed(Math.max(12, y(point.price) - 8))}" text-anchor="middle" font-size="11" fill="var(--ink)">${escapeHtml(point.label)}</text>`).join("");
      const neck = chart.neckline
        ? `<line x1="${fixed(x(chart.neckline.from))}" y1="${fixed(y(chart.neckline.fromPrice))}" x2="${fixed(x(chart.neckline.to))}" y2="${fixed(y(chart.neckline.toPrice))}" stroke="var(--ink)" stroke-width="1.5"/>`
        : "";
      const triggerFrom = Math.max(0, Math.min(bars.length - 1, chart.triggerFrom || 0));
      const lastDate = bars[bars.length - 1].date;
      return `
        <article class="chart-card">
          <h3><button type="button" class="link" data-symbol="${escapeHtml(hit.symbol)}">${escapeHtml(hit.symbol)}</button> · ${escapeHtml(title)}</h3>
          <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(hit.symbol)} daily chart with ${escapeHtml(title)} drawn, through ${escapeHtml(lastDate)}">
            ${sticks}
            <path d="${closes}" fill="none" stroke="var(--ink)" stroke-width="1.25"/>
            <path d="${shape}" fill="none" stroke="${tone}" stroke-width="2"/>
            ${neck}
            <line x1="${fixed(x(triggerFrom))}" y1="${fixed(y(chart.trigger))}" x2="${fixed(x(bars.length - 1))}" y2="${fixed(y(chart.trigger))}" stroke="${tone}" stroke-width="1.25" stroke-dasharray="4 3"/>
            ${labels}
            <text x="${pad.l - 6}" y="${fixed(y(max))}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">${num(max)}</text>
            <text x="${pad.l - 6}" y="${fixed(y(min))}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">${num(min)}</text>
            <text x="${fixed(x(0))}" y="${height - 10}" font-size="11" fill="var(--muted-foreground)">${escapeHtml(bars[0].date)}</text>
            <text x="${fixed(x(bars.length - 1))}" y="${height - 10}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">${escapeHtml(lastDate)}</text>
          </svg>
          <p class="hint">Daily high, low, and close in rupees. The coloured line is the pattern. The dashed line is the trigger at ${num(chart.trigger)}. Source: Yahoo Finance.</p>
        </article>`;
    }
    function patternCall(pattern, hit, futures) {
      const reading = futures?.reading;
      if (hit.status === "Confirmed" && pattern.side === "Up" && reading === "New longs") {
        return { name: "Buy", reason: "Confirmed upward pattern, and the last futures session is new longs." };
      }
      if (hit.status === "Confirmed" && pattern.side === "Down" && reading === "New shorts") {
        return { name: "Sell", reason: "Confirmed downward pattern, and the last futures session is new shorts." };
      }
      if (hit.status !== "Confirmed") return { name: "Stand aside", reason: "The pattern has not confirmed." };
      if (!reading) return { name: "Stand aside", reason: "The last futures session is not on this desk yet." };
      return { name: "Stand aside", reason: `The last futures session is ${reading}.` };
    }
    function paintPatterns(report) {
      const book = new Map((directionPayload?.book || []).map((row) => [row.symbol, row]));
      const calls = [];
      for (const pattern of report.patterns || []) {
        for (const hit of pattern.roster || pattern.hits || []) {
          const futures = book.get(hit.symbol);
          const call = patternCall(pattern, hit, futures);
          calls.push({ pattern, hit, futures, call });
        }
      }
      const callTable = (title, name) => {
        const rows = calls.filter((row) => row.call.name === name).map((row) => `
          <tr>
            <td class="${name === "Buy" ? "up-text" : "down-text"}">${name}</td>
            <td><button type="button" class="link" data-symbol="${escapeHtml(row.hit.symbol)}">${escapeHtml(row.hit.symbol)}</button></td>
            <td>${escapeHtml(row.pattern.name)}</td>
            <td>${num(row.hit.close)}</td>
            <td>${num(row.hit.trigger)}</td>
            <td class="${changeClass(row.hit.distance)}">${signed(row.hit.distance)}%</td>
            <td>${row.futures ? `${escapeHtml(row.futures.reading)} · ${signed(row.futures.priceChange)}%` : "—"}</td>
            <td>${escapeHtml(row.call.reason)}</td>
          </tr>`).join("");
        const empty = name === "Buy"
          ? "No confirmed upward pattern has new longs on the last futures session."
          : "No confirmed downward pattern has new shorts on the last futures session.";
        const charts = calls.filter((row) => row.call.name === name).map((row) => patternSvg(row.hit, row.pattern.side, row.pattern.name)).join("");
        return `
          <h2>${title}</h2>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Call</th><th>Symbol</th><th>Pattern</th><th>Last</th><th>Trigger</th><th>From trigger</th><th>Last futures</th><th>Why</th></tr></thead>
              <tbody>${rows || `<tr><td colspan="8">${empty}</td></tr>`}</tbody>
            </table>
          </div>
          ${charts ? `<div class="chart-grid">${charts}</div>` : ""}`;
      };
      const blocks = (report.patterns || []).map((pattern) => {
        const rows = (pattern.hits || []).map((hit) => {
          const futures = book.get(hit.symbol);
          const call = patternCall(pattern, hit, futures);
          const tone = call.name === "Buy" ? "up-text" : call.name === "Sell" ? "down-text" : "";
          const futuresText = futures ? `${escapeHtml(futures.reading)} · ${signed(futures.priceChange)}%` : "—";
          return `
            <tr>
              <td class="${tone}">${call.name}</td>
              <td><button type="button" class="link" data-symbol="${escapeHtml(hit.symbol)}">${escapeHtml(hit.symbol)}</button></td>
              <td>${escapeHtml(hit.sector)}</td>
              <td>${escapeHtml(hit.status)}</td>
              <td>${num(hit.close)}</td>
              <td>${num(hit.trigger)}</td>
              <td class="${changeClass(hit.distance)}">${signed(hit.distance)}%</td>
              <td>${futuresText}</td>
              <td>${escapeHtml(hit.detail)}</td>
            </tr>`;
        }).join("");
        const side = pattern.side === "Up" ? "higher" : "lower";
        return `
          <h2>${pattern.rank}. ${escapeHtml(pattern.name)}</h2>
          <p class="hint">${num(pattern.reachedFivePercent, 0)}% of the published trades moved at least 5% ${side} before reversing. Break-even failure rate ${num(pattern.failureRate, 0)}%. ${escapeHtml(pattern.averageMove)}. ${escapeHtml(pattern.sample)}. ${publicLink(pattern.source) ? `<a href="${escapeHtml(publicLink(pattern.source))}" target="_blank" rel="noopener noreferrer">Source</a>` : ""}</p>
          <p class="hint">${escapeHtml(pattern.rule)} ${pattern.matched > (pattern.hits || []).length ? `Showing ${(pattern.hits || []).length} of ${pattern.matched}.` : `${num(pattern.matched, 0)} names match.`}</p>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Call</th><th>Symbol</th><th>Sector</th><th>Status</th><th>Last</th><th>Trigger</th><th>From trigger</th><th>Last futures</th><th>Trace</th></tr></thead>
              <tbody>${rows || "<tr><td colspan='9'>No F&O name has this pattern inside the follow-up window.</td></tr>"}</tbody>
            </table>
          </div>
          ${(pattern.hits || []).some((hit) => hit.chart) ? `<div class="chart-grid">${(pattern.hits || []).map((hit) => patternSvg(hit, pattern.side, pattern.name)).join("")}</div>` : ""}`;
      }).join("");
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Pattern trace</h2>
            <p class="sub">${num(report.scanned, 0)} F&O names · daily bars through ${escapeHtml(report.asOf || "the last session")}${report.missed ? ` · ${num(report.missed, 0)} charts missing` : ""}</p>
          </div>
          <button type="button" class="secondary" id="refresh-patterns">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        <p class="hint">Buy is a confirmed upward pattern whose last futures session is new longs. Sell is a confirmed downward pattern whose last futures session is new shorts. Every other pair is stand aside. This is a research label.</p>
        ${callTable("Buy", "Buy")}
        ${callTable("Sell", "Sell")}
        ${blocks}`;
      board.querySelector("#refresh-patterns")?.addEventListener("click", () => loadPatterns(true));
      wireSymbols();
    }
    async function loadPatterns(fresh) {
      const token = ++viewToken;
      if (!fresh && patternPayload?.patterns) {
        paintPatterns(patternPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Tracing the five patterns across the F&O book…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Tracing chart patterns…";
      try {
        const response = await fetch(fresh ? "/api/patterns?fresh=1" : "/api/patterns", { signal: AbortSignal.timeout(120000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The pattern trace did not load.")}</p>`;
          return;
        }
        patternPayload = payload;
        try {
          directionPayload = await loadJson("/api/direction", false);
        } catch {
          directionPayload = directionPayload;
        }
        if (token !== viewToken) return;
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Pattern trace is loaded. Open a name for the full board.";
        paintPatterns(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The pattern trace did not answer in time." : (error.message || "The pattern trace did not answer."))}</p>`;
      }
    }
    function profileRows(rows, empty) {
      const body = (rows || []).map((row) => `
        <tr>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}" title="${escapeHtml(row.check || "")}">${escapeHtml(row.symbol)}</button><div class="hint">${row.throughBook ? "Book already reached" : "Shelf still open"}</div></td>
          <td>${escapeHtml(row.sector || "")}</td>
          <td>${num(row.last)}</td>
          <td>${num(row.entry)}</td>
          <td>${num(row.book)}</td>
          <td>${num(row.val)}</td>
          <td>${num(row.vah)}</td>
          <td>${num(row.poc)}</td>
        </tr>`).join("");
      return body || `<tr><td colspan='8'>${empty}</td></tr>`;
    }
    function paintProfile(report) {
      profilePayload = report;
      const sells = report.sells || [];
      const buys = report.buys || [];
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Stock profile</h2>
            <p class="sub">${num(sells.length + buys.length, 0)} signals · ${num(report.scanned, 0)} F&O names · ${escapeHtml(report.asOf || "time unavailable")}</p>
          </div>
          <button type="button" class="secondary" id="refresh-profile">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        <div class="row stack-gap">
          <input id="profile-find" type="text" placeholder="Find a name" autocomplete="off" maxlength="32" />
        </div>
        <div class="scan-split">
          <section class="scan-pane">
            <h2>Sell <span class="hint">${num(sells.length, 0)}</span></h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Symbol</th><th>Sector</th><th>Last</th><th>Entry</th><th>Book</th><th>Value low</th><th>Value high</th><th>Control</th></tr></thead>
                <tbody id="profile-sells">${profileRows(sells, "No sell is under yesterday's value.")}</tbody>
              </table>
            </div>
          </section>
          <section class="scan-pane">
            <h2>Buy <span class="hint">${num(buys.length, 0)}</span></h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Symbol</th><th>Sector</th><th>Last</th><th>Entry</th><th>Book</th><th>Value low</th><th>Value high</th><th>Control</th></tr></thead>
                <tbody id="profile-buys">${profileRows(buys, "No buy is over yesterday's value.")}</tbody>
              </table>
            </div>
          </section>
        </div>
        ${report.missed ? `<p class="hint">${num(report.missed, 0)} names did not return a 5-minute chart.</p>` : ""}`;
      board.querySelector("#refresh-profile")?.addEventListener("click", () => loadProfile(true));
      board.querySelector("#profile-find")?.addEventListener("input", (event) => {
        const query = event.target.value.trim().toUpperCase();
        const match = (row) => !query || `${row.symbol} ${row.name} ${row.sector}`.toUpperCase().includes(query);
        const sellBody = board.querySelector("#profile-sells");
        const buyBody = board.querySelector("#profile-buys");
        if (sellBody) sellBody.innerHTML = profileRows(sells.filter(match), "No sell matches.");
        if (buyBody) buyBody.innerHTML = profileRows(buys.filter(match), "No buy matches.");
        wireSymbols();
      });
      wireSymbols();
    }
    async function loadProfile(fresh) {
      const token = ++viewToken;
      if (!fresh && profilePayload?.sells && profilePayload?.buys) {
        paintProfile(profilePayload);
        return;
      }
      board.innerHTML = `<p class="hint">Reading yesterday's volume profile for the F&amp;O book…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Building the profile signal…";
      try {
        const payload = await loadJson("/api/profile", fresh);
        if (token !== viewToken) return;
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Profile signal is loaded. Open a name for the full board.";
        paintProfile(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The profile signal did not answer in time." : (error.message || "The profile signal did not answer."))}</p>`;
      }
    }
    async function loadPremarket(fresh, date) {
      const token = ++viewToken;
      if (!fresh && !date && premarketPayload) {
        paintPremarket(premarketPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Loading the premarket scan…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading the premarket scan…";
      try {
        const query = date ? `?date=${encodeURIComponent(date)}` : fresh ? "?fresh=1" : "";
        const response = await fetch(`/api/preopen${query}`, { signal: AbortSignal.timeout(45000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The premarket scan did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Premarket scan is loaded. Open a name for the full board.";
        paintPremarket(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The premarket scan did not answer in time." : (error.message || "The premarket scan did not answer."))}</p>`;
      }
    }
    async function loadScan(fresh) {
      const token = ++viewToken;
      if (!fresh && scanPayload) {
        paintScan(scanPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Scanning every equity F&amp;O name. This takes a few seconds.</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Scanning open interest…";
      try {
        const response = await fetch(fresh ? "/api/scan?fresh=1" : "/api/scan", { signal: AbortSignal.timeout(90000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The scan did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />F&amp;O scan is loaded. Open a name for the full board.";
        paintScan(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The scan did not answer in time." : (error.message || "The scan did not answer."))}</p>`;
      }
    }
    async function loadSymbol(raw) {
      const symbol = raw.trim();
      if (!symbol) return;
      const token = ++viewToken;
      symbolInput.value = symbol.toUpperCase();
      board.innerHTML = `<p class="hint">Loading ${escapeHtml(symbolInput.value)}…</p>`;
      try {
        const response = await fetch("/api/research", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ symbol }),
          signal: AbortSignal.timeout(45000),
        });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || !payload.ok) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "Research did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Figures, Stage 2, open interest, news, and deals are loaded.";
        markNav("");
        paint(payload.market?.result, payload.results?.result, payload.brief, payload.screen, payload.optionChain, payload.volume);
        if (typeof paintCrumbs === "function") paintCrumbs("", symbolInput.value);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The quote feed did not answer in time." : (error.message || "The desk did not answer."))}</p>`;
      }
    }

    function safeLink(url) {
      if (typeof url !== "string") return "";
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" || !parsed.hostname.endsWith("moneycontrol.com")) return "";
        return parsed.href;
      } catch {
        return "";
      }
    }
    function briefBlock(brief) {
      if (!brief) return "";
      if (brief.ok === false) {
        return `<h2>News and deals</h2><p class="error">${escapeHtml(brief.error || "Moneycontrol did not answer.")}</p>`;
      }
      if (!brief.applicable) {
        return `<h2>News and deals</h2><p>${escapeHtml(brief.reason || "Not available for this symbol.")}</p>`;
      }
      const articles = (brief.news || []).map((item) => {
        const href = safeLink(item.url);
        const title = escapeHtml(item.headline || "Untitled");
        const label = href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title;
        return `<li>${label}<span>${escapeHtml(item.date || "Moneycontrol")}</span></li>`;
      }).join("");
      const deals = (brief.bulkDeals || []).map((deal) => `
        <tr>
          <td>${escapeHtml(deal.date || "—")}</td>
          <td>${escapeHtml(deal.client || "—")}</td>
          <td>${escapeHtml(deal.side || "—")}</td>
          <td>${num(deal.quantity, 0)}</td>
          <td>${num(deal.price)}</td>
          <td>${deal.percentTraded === null || deal.percentTraded === undefined ? "—" : num(deal.percentTraded)}%</td>
        </tr>`).join("");
      const dealTable = deals
        ? `<table>
             <thead><tr><th>Date</th><th>Client</th><th>Side</th><th>Quantity</th><th>Price</th><th>% of equity</th></tr></thead>
             <tbody>${deals}</tbody>
           </table>`
        : `<p>Moneycontrol shows no bulk deals in ${escapeHtml(brief.bulkWindow || "the last 5 days")}.</p>`;
      const largeRows = (brief.largeDeals || []).map((deal) => `
        <tr>
          <td>${escapeHtml(deal.date || "—")}</td>
          <td>${escapeHtml(deal.time || "—")}</td>
          <td>${escapeHtml(deal.exchange || "—")}</td>
          <td>${num(deal.quantity, 0)}</td>
          <td>${num(deal.price)}</td>
          <td>${deal.valueCrore === null || deal.valueCrore === undefined ? "—" : num(deal.valueCrore, 0)}</td>
        </tr>`).join("");
      const largeTable = brief.largeError
        ? `<p class="error">${escapeHtml(brief.largeError)}</p>`
        : largeRows
          ? `<table>
               <thead><tr><th>Date</th><th>Time</th><th>Exchange</th><th>Quantity</th><th>Price</th><th>Value (Rs cr)</th></tr></thead>
               <tbody>${largeRows}</tbody>
             </table>`
          : `<p>Moneycontrol shows no large deals in ${escapeHtml(brief.bulkWindow || "the last 5 days")}.</p>`;
      return `
        <h2>Latest news</h2>
        <p class="hint">Source: Moneycontrol${brief.name ? " · " + escapeHtml(brief.name) : ""}</p>
        ${articles ? `<ul class="news-list">${articles}</ul>` : "<p>Moneycontrol returned no headlines.</p>"}
        <h2>Bulk deals, last 5 days</h2>
        <p class="hint">${escapeHtml(brief.bulkNote || "")} Window: ${escapeHtml(brief.bulkWindow || "last 5 days")}. <a href="https://www.moneycontrol.com/markets/stock-deals/bulk-deals/" target="_blank" rel="noopener noreferrer">Moneycontrol bulk deals</a></p>
        ${dealTable}
        <h2>Large deals, last 5 days</h2>
        <p class="hint">Big prints Moneycontrol lists on its large-deals page. Value is rupee crore, as they report it. Window: ${escapeHtml(brief.bulkWindow || "last 5 days")}. <a href="https://www.moneycontrol.com/markets/stock-deals/large-deals/" target="_blank" rel="noopener noreferrer">Moneycontrol large deals</a></p>
        ${largeTable}`;
    }
    function ruleList(rules) {
      return `<ul class="rules">${(rules || []).map((rule) => `
        <li class="${rule.pass ? "pass" : "fail"}">
          <b>${rule.pass ? "Pass" : "Fail"}</b>
          <span>${escapeHtml(rule.label || "")}</span>
          <small>${escapeHtml(rule.detail || "")}</small>
        </li>`).join("")}</ul>`;
    }
    function stageBlock(screen) {
      if (!screen) return "";
      if (screen.ok === false) {
        return `<h2>Stage 2 screen</h2><p class="error">${escapeHtml(screen.error || "The screen did not load.")}</p>`;
      }
      if (!screen.applicable) {
        return `<h2>Stage 2 screen</h2><p>${escapeHtml(screen.reason || "Not available for this symbol.")}</p>`;
      }
      const tone = screen.verdict === "breakout" ? "up" : screen.verdict === "watch" ? "range" : "down";
      return `
        <h2>Stage 2 screen</h2>
        <p class="bias ${tone}">${escapeHtml(screen.verdict || "")}</p>
        <p>${escapeHtml(screen.verdictDetail || "")}</p>
        <h2>Trend template</h2>
        <p class="hint">${screen.template?.pass ? "All eight rules pass." : "One failed rule takes the stock out."}</p>
        ${ruleList(screen.template?.rules)}
        <h2>Earnings and relative strength</h2>
        <p class="hint">${screen.fundamentals?.pass ? "Earnings growth and Nifty leadership pass." : "A miss here takes the stock out even when the template passes."}</p>
        ${ruleList(screen.fundamentals?.rules)}
        <h2>Entry</h2>
        <p class="hint">A tight base is not an entry. The entry is a close through the pivot within 5 sessions on at least 1.5 times the prior 50-session volume.</p>
        ${ruleList(screen.entry?.rules)}
        <p class="hint">${escapeHtml(screen.note || "")}</p>`;
    }
    function oiBlock(chain) {
      if (!chain) return "";
      if (chain.ok === false) {
        return `<h2>Open interest</h2><p class="error">${escapeHtml(chain.error || "The option chain did not load.")}</p>`;
      }
      if (!chain.applicable) {
        return `<h2>Open interest</h2><p>${escapeHtml(chain.reason || "No option chain for this symbol.")}</p>`;
      }
      const rows = (chain.strikes || []).map((row) => {
        const marks = [];
        if (row.strike === chain.maxPutStrike) marks.push("Highest put OI");
        if (row.strike === chain.maxCallStrike) marks.push("Highest call OI");
        return `
        <tr class="${row.atTheMoney ? "atm" : ""}">
          <td>${num(row.callOi, 0)}</td>
          <td class="${changeClass(row.callChange)}">${signed(row.callChange, 0)}</td>
          <td>${row.callIv ? num(row.callIv, 1) : "—"}</td>
          <td><b>${num(row.strike, 0)}</b>${marks.length ? `<div class="hint">${marks.join(" · ")}</div>` : ""}</td>
          <td>${row.putIv ? num(row.putIv, 1) : "—"}</td>
          <td class="${changeClass(row.putChange)}">${signed(row.putChange, 0)}</td>
          <td>${num(row.putOi, 0)}</td>
        </tr>`;
      }).join("");
      const callStrike = chain.maxCallStrike;
      const putStrike = chain.maxPutStrike;
      const hasRange = typeof callStrike === "number" && typeof putStrike === "number";
      const low = hasRange ? Math.min(callStrike, putStrike) : null;
      const high = hasRange ? Math.max(callStrike, putStrike) : null;
      const spot = chain.underlying;
      let place = "The two strikes are the open-interest range for this expiry.";
      if (hasRange && typeof spot === "number") {
        if (spot < low) place = `Underlying ${num(spot)} is below ${num(low, 0)}–${num(high, 0)}.`;
        else if (spot > high) place = `Underlying ${num(spot)} is above ${num(low, 0)}–${num(high, 0)}.`;
        else place = `Underlying ${num(spot)} sits inside ${num(low, 0)}–${num(high, 0)}.`;
      }
      const rangeBlock = `
        <div class="metrics three">
          <div class="metric"><span>Highest put OI</span><b>${num(putStrike, 0)}</b><span>${num(chain.maxPutOi, 0)} contracts</span></div>
          <div class="metric"><span>Highest call OI</span><b>${num(callStrike, 0)}</b><span>${num(chain.maxCallOi, 0)} contracts</span></div>
          <div class="metric"><span>OI strike range</span><b>${hasRange ? `${num(low, 0)}–${num(high, 0)}` : "—"}</b></div>
        </div>
        <p class="hint">${place} Highest put OI is the strike with the most put contracts. Highest call OI is the strike with the most call contracts.</p>`;
      return `
        <h2 id="open-interest" class="board-section">Open interest</h2>
        <p>${escapeHtml(chain.biasDetail || "")}</p>
        <p class="hint">${escapeHtml(chain.nseSymbol || "")} · expiry ${escapeHtml(chain.expiry || "—")} · as of ${escapeHtml(chain.asOf || "time unavailable")} · underlying ${num(chain.underlying)} · <a href="https://www.nseindia.in/option-chain" target="_blank" rel="noopener noreferrer">NSE option chain</a></p>
        <div class="metrics">
          <div class="metric"><span>Call OI</span><b>${num(chain.callOi, 0)}</b></div>
          <div class="metric"><span>Put OI</span><b>${num(chain.putOi, 0)}</b></div>
          <div class="metric"><span>Put-call ratio</span><b>${num(chain.pcr)}</b></div>
          <div class="metric"><span>OI change, call / put</span><b class="${changeClass(chain.callChange)}">${signed(chain.callChange, 0)}</b> <b class="${changeClass(chain.putChange)}">${signed(chain.putChange, 0)}</b></div>
        </div>
        ${rangeBlock}
        <p class="hint">Contracts for the nearest expiry. The highlighted strike is nearest the underlying.</p>
        <table>
          <thead><tr><th>Call OI</th><th>Call change</th><th>Call IV</th><th>Strike</th><th>Put IV</th><th>Put change</th><th>Put OI</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <p class="hint">${escapeHtml(chain.note || "")}</p>
        ${optionBuyBlock(chain.optionBuy)}`;
    }
    function optionBuyBlock(read) {
      if (!read) return "";
      const side = read.side === "call" ? "Call" : read.side === "put" ? "Put" : "No option buy";
      const tone = read.side === "call" ? "up" : read.side === "put" ? "down" : "range";
      const rows = (read.nearby || []).map((row) => `
        <tr class="${row.strike === read.strike ? "atm" : ""}">
          <td><b>${num(row.strike, 0)}</b></td>
          <td>${num(row.premium)}</td>
          <td>${num(row.delta, 3)}</td>
          <td>${num(row.theta, 3)}</td>
          <td>${num(row.vega, 3)}</td>
          <td>${num(row.gamma, 4)}</td>
          <td>${num(row.openInterest, 0)}</td>
        </tr>`).join("");
      const principles = (read.principles || []).map((line) => `<li>${escapeHtml(line)}</li>`).join("");
      return `
        <h2 id="option-buy" class="board-section">Option buy</h2>
        <p class="bias ${tone}">${escapeHtml(side)}</p>
        <p>${escapeHtml(read.reason || "")}</p>
        <div class="metrics">
          <div class="metric"><span>Expiry</span><b>${escapeHtml(read.expiry || "—")}</b><span>${num(read.daysToExpiry, 0)} days left</span></div>
          <div class="metric"><span>Strike</span><b>${read.strike === null || read.strike === undefined ? "—" : num(read.strike, 0)}</b><span>${read.premium === null || read.premium === undefined ? "No premium" : `Premium ${num(read.premium)}`}</span></div>
          <div class="metric"><span>Delta</span><b>${read.delta === null || read.delta === undefined ? "—" : num(read.delta, 3)}</b><span>Move with the underlying</span></div>
          <div class="metric"><span>Theta / day</span><b>${read.theta === null || read.theta === undefined ? "—" : num(read.theta, 3)}</b><span>Time cost</span></div>
          <div class="metric"><span>Vega</span><b>${read.vega === null || read.vega === undefined ? "—" : num(read.vega, 3)}</b><span>Implied volatility</span></div>
          <div class="metric"><span>Gamma</span><b>${read.gamma === null || read.gamma === undefined ? "—" : num(read.gamma, 4)}</b><span>Delta change</span></div>
        </div>
        ${rows ? `<table>
          <thead><tr><th>Strike</th><th>Premium</th><th>Delta</th><th>Theta</th><th>Vega</th><th>Gamma</th><th>OI</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : ""}
        <ul class="principles">${principles}</ul>
        <p class="hint">Greeks are estimated from the NSE implied volatility, the underlying, the strike, and the days left. This is a research brief, not an order.</p>`;
    }
    function todayPriceStatus(change) {
      if (typeof change !== "number" || !Number.isFinite(change) || change === 0) {
        return { tone: "range", word: "Flat" };
      }
      return change > 0 ? { tone: "up", word: "Up" } : { tone: "down", word: "Down" };
    }
    function oiStatus(chain) {
      if (!chain || chain.ok === false) return { tone: "range", word: "Unavailable" };
      if (!chain.applicable) return { tone: "range", word: "None" };
      if (chain.bias === "buy") return { tone: "up", word: "Buy" };
      if (chain.bias === "sell") return { tone: "down", word: "Sell" };
      return { tone: "range", word: "Neutral" };
    }
    function dayLevelsBlock(levels) {
      if (!levels) {
        return `<h2>Day levels</h2><p>A prior completed session is required for the day pivot.</p>`;
      }
      const near = (level) => {
        if (levels.nearestSupport && level.name === levels.nearestSupport.name && level.price === levels.nearestSupport.price) return "support";
        if (levels.nearestResistance && level.name === levels.nearestResistance.name && level.price === levels.nearestResistance.price) return "resistance";
        return "";
      };
      const rows = (levels.levels || []).map((level) => `
        <tr class="${near(level)}">
          <td>${escapeHtml(level.name)}</td>
          <td>${num(level.price)}</td>
          <td>${level.side === "support" ? "Below price" : level.side === "resistance" ? "Above price" : "At price"}</td>
        </tr>`).join("");
      return `
        <h2 id="day-levels" class="board-section">Day levels</h2>
        <p class="hint">Previous session ${escapeHtml(levels.sessionDate || "date unavailable")}. Pivot is (high + low + close) / 3. Resistance 1 is 2 × pivot − low. Support 1 is 2 × pivot − high.</p>
        <div class="metrics">
          <div class="metric"><span>Nearest support</span><b>${levels.nearestSupport ? num(levels.nearestSupport.price) : "—"}</b><span>${escapeHtml(levels.nearestSupport?.name || "None below the price")}</span></div>
          <div class="metric"><span>Nearest resistance</span><b>${levels.nearestResistance ? num(levels.nearestResistance.price) : "—"}</b><span>${escapeHtml(levels.nearestResistance?.name || "None above the price")}</span></div>
          <div class="metric"><span>Pivot</span><b>${num(levels.pivot)}</b></div>
          <div class="metric"><span>Prior high / low</span><b>${num(levels.previousLow)}–${num(levels.previousHigh)}</b></div>
        </div>
        <table>
          <thead><tr><th>Level</th><th>Price</th><th>Versus price</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <p class="hint">${escapeHtml(levels.note || "")}</p>`;
    }
    function volumeBlock(volume) {
      if (!volume) return "";
      if (volume.ok === false) return `<h2>10-minute volume</h2><p class="error">${escapeHtml(volume.error || "The volume section did not load.")}</p>`;
      if (!volume.applicable) return `<h2>10-minute volume</h2><p>${escapeHtml(volume.reason || "Not used for this symbol.")}</p>`;
      const lead = [...(volume.candles || [])].reverse().find((candle) => candle.decision === "Buy" || candle.decision === "Sell") || volume.candles?.[volume.candles.length - 1];
      const tone = volume.decision === "Buy" ? "up" : volume.decision === "Sell" ? "down" : "range";
      const rows = (volume.candles || []).map((candle) => `
        <tr>
          <td>${escapeHtml(candle.time || "")}</td>
          <td>${num(candle.open)} → ${num(candle.close)}</td>
          <td>${num(candle.volumeMultiple, 1)}×</td>
          <td class="${candle.side === "Buy" ? "up" : candle.side === "Sell" ? "down" : ""}">${escapeHtml(candle.side || "")}</td>
          <td>${candle.followUp ? "Yes" : "No"}</td>
          <td>${escapeHtml(candle.oi || "")}</td>
          <td class="${candle.decision === "Buy" ? "up" : candle.decision === "Sell" ? "down" : ""}"><b>${escapeHtml(candle.decision || "")}</b></td>
        </tr>
        <tr class="candle-detail">
          <td colspan="7">${escapeHtml(candle.followUpDetail || "")} ${escapeHtml(candle.oiDetail || "")} ${escapeHtml(candle.reason || "")}</td>
        </tr>`).join("");
      return `
        <h2 id="volume" class="board-section">10-minute volume</h2>
        <div class="volume-head">
          <p>${escapeHtml(lead?.reason || "No very high volume 10-minute candle in the last five sessions.")}</p>
          <div class="bias ${tone}">${escapeHtml(volume.decision || "None")}</div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Candle</th><th>Open to close</th><th>Volume</th><th>Close</th><th>Follow-up</th><th>Futures OI</th><th>Decision</th></tr></thead>
            <tbody>${rows || "<tr><td colspan='7'>None in the last five sessions.</td></tr>"}</tbody>
          </table>
        </div>
        <p class="hint">${escapeHtml(volume.note || "")}</p>`;
    }
    function quickRead(market, volume, chain) {
      const buy = chain?.optionBuy;
      const option = buy?.side === "call" || buy?.side === "put"
        ? `${buy.side === "call" ? "Call" : "Put"} ${num(buy.strike, 0)}`
        : "No option buy";
      const optionDetail = buy?.expiry ? `${buy.expiry} · ${num(buy.daysToExpiry, 0)} days` : "Expiry unavailable";
      const volumeWord = volume?.applicable ? (volume.decision || "None") : "—";
      const oi = oiStatus(chain);
      const support = market.dayLevels?.nearestSupport;
      const resistance = market.dayLevels?.nearestResistance;
      return `
        <div class="metrics">
          <div class="metric"><span>Volume</span><b>${escapeHtml(volumeWord)}</b><span>10-minute decision</span></div>
          <div class="metric"><span>Open interest</span><b>${escapeHtml(oi.word)}</b><span>Put and call change</span></div>
          <div class="metric"><span>Option strike</span><b>${escapeHtml(option)}</b><span>${escapeHtml(optionDetail)}</span></div>
          <div class="metric"><span>Support / resistance</span><b>${support ? num(support.price) : "—"} / ${resistance ? num(resistance.price) : "—"}</b><span>${escapeHtml(support?.name || "Support")} · ${escapeHtml(resistance?.name || "Resistance")}</span></div>
        </div>
        <nav class="jumps" aria-label="Board sections">
          <a href="#option-buy">Option buy</a>
          <a href="#open-interest">Open interest</a>
          <a href="#day-levels">Day levels</a>
          <a href="#volume">Volume</a>
          <a href="#stage-2">Stage 2</a>
          <a href="#news">News</a>
        </nav>`;
    }
    function paint(market, results, brief, screen, optionChain, volume) {
      if (!market || market.ok === false) {
        board.innerHTML = `<p class="error">${escapeHtml(market?.error || "No technicals.")}</p>`;
        return;
      }
      const change = market.dayChangePercent;
      const low = market.fiftyTwoWeekLow;
      const high = market.fiftyTwoWeekHigh;
      const span = high !== null && low !== null ? high - low : 0;
      const pos = (value) => (span > 0 && value !== null ? Math.min(100, Math.max(0, ((value - low) / span) * 100)) : null);
      const pricePos = pos(market.price);
      const sma20Pos = pos(market.sma20);
      const sma50Pos = pos(market.sma50);
      const history = results && results.applicable ? results.history || [] : [];
      const rows = history.map((row) => `
        <tr>
          <td>${escapeHtml(row.quarter || "—")}</td>
          <td>${num(row.epsActual)}</td>
          <td>${num(row.epsEstimate)}</td>
          <td class="${changeClass(row.surprisePercent)}">${signed(row.surprisePercent)}%</td>
        </tr>`).join("");
      const resultsBlock = !results
        ? ""
        : results.ok === false
          ? `<h2>Published results</h2><p class="error">${escapeHtml(results.error)}</p>`
          : results.applicable
            ? `<h2>Published results</h2>
               <p class="hint">Most recent quarter ${escapeHtml(results.mostRecentQuarter || "—")} · trailing EPS ${num(results.trailingEps)} · forward P/E ${num(results.forwardPe)} · quarterly earnings growth ${signed(results.quarterlyEarningsGrowthPercent)}%</p>
               <table>
                 <thead><tr><th>Quarter</th><th>EPS actual</th><th>Estimate</th><th>Surprise</th></tr></thead>
                 <tbody>${rows || "<tr><td colspan='4'>No quarterly history in this feed.</td></tr>"}</tbody>
               </table>
               <p>Next earnings ${escapeHtml(results.nextEarnings?.date || "—")}${results.nextEarnings?.isEstimate ? " (estimated date)" : ""}. Current-quarter EPS estimate ${num(results.currentQuarter?.epsEstimate)}.</p>
               <p class="hint">Analyst figures are third-party estimates, not NSE filings. Surprise is the percent gap versus the estimate.</p>`
            : `<h2>Published results</h2><p>${escapeHtml(results.reason || "Company results do not apply.")}</p>`;
      const marks = [
        sma20Pos === null ? "" : `<span class="mark sma" style="left:${sma20Pos}%" title="SMA20"></span>`,
        sma50Pos === null ? "" : `<span class="mark sma" style="left:${sma50Pos}%" title="SMA50"></span>`,
        pricePos === null ? "" : `<span class="dot" style="left:${pricePos}%" title="Last price"></span>`,
      ].join("");
      const today = todayPriceStatus(change);
      const oi = oiStatus(optionChain);
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">${escapeHtml(market.name || market.symbol)}</h2>
            <p class="sub">${escapeHtml(market.yahooSymbol)} · ${escapeHtml(market.asOf || "time unavailable")} · ${escapeHtml(market.currency || "")}</p>
          </div>
          <div class="statuses">
            <div class="status-card">
              <span class="status-label">Trend Status</span>
              <div class="bias ${escapeHtml(market.trend)}">${escapeHtml(market.trend)}</div>
            </div>
            <div class="status-card">
              <span class="status-label">Today Price Status</span>
              <div class="bias ${today.tone}">${today.word}</div>
            </div>
            <div class="status-card">
              <span class="status-label">OI Status</span>
              <div class="bias ${oi.tone}">${oi.word}</div>
            </div>
          </div>
        </div>
        <p class="price">${num(market.price)} <span class="${changeClass(change)}">${signed(change)}% today</span></p>
        <p class="sub">${escapeHtml(market.trendDetail || "")}</p>
        ${market.corporateAction ? `<p class="banner">${escapeHtml(market.corporateAction)}</p>` : ""}
        <ol class="stepper" aria-label="Research steps">
          <li><a href="#option-buy" aria-current="step">1 Quote</a></li>
          <li><a href="#open-interest">2 Open interest</a></li>
          <li><a href="#day-levels">3 Levels</a></li>
          <li><a href="#volume">4 Volume</a></li>
          <li><a href="#stage-2">5 Stage 2</a></li>
          <li><a href="#news">6 News</a></li>
        </ol>
        ${quickRead(market, volume, optionChain)}
        ${oiBlock(optionChain)}
        ${dayLevelsBlock(market.dayLevels)}
        ${volumeBlock(volume)}
        <div class="metrics">
          <div class="metric"><span>SMA 20</span><b>${num(market.sma20)}</b></div>
          <div class="metric"><span>SMA 50</span><b>${num(market.sma50)}</b></div>
          <div class="metric"><span>RSI 14</span><b>${num(market.rsi14, 1)}</b></div>
          <div class="metric"><span>21-session return</span><b>${signed(market.return21d)}%</b></div>
          <div class="metric"><span>5-session return</span><b>${signed(market.return5d)}%</b></div>
          <div class="metric"><span>63-session return</span><b>${signed(market.return63d)}%</b></div>
          <div class="metric"><span>20-session vol</span><b>${num(market.realizedVol20d, 1)}%</b></div>
          <div class="metric"><span>Day range</span><b>${num(market.dayLow)}–${num(market.dayHigh)}</b></div>
        </div>
        <div class="track-wrap">
          <div class="track">${marks}</div>
          <div class="scale"><span>52-week low ${num(low)}</span><span>20 sessions ${num(market.range20?.low)}–${num(market.range20?.high)}</span><span>52-week high ${num(high)}</span></div>
        </div>
        <details class="fold" id="stage-2">
          <summary>Stage 2 screen</summary>
          <div class="board-section">${stageBlock(screen)}</div>
        </details>
        <details class="fold">
          <summary>Published results</summary>
          ${resultsBlock}
        </details>
        <details class="fold" id="news">
          <summary>News and deals</summary>
          <div class="board-section">${briefBlock(brief)}</div>
        </details>
        <details class="fold">
          <summary>Agent note</summary>
          <div class="note" id="note"><p class="hint">Use “Write the note” to ask the agent. The figures above already come from its tools.</p></div>
        </details>
        <p class="gap">Outside this feed: ${(market.coverage?.notIncluded || []).map(escapeHtml).join(", ")}. ${escapeHtml(market.coverage?.priceDelay || "")} This is research context, not investment advice or a trade recommendation.</p>
      `;
    }

    async function writeDeskNote(symbol, message) {
      const response = await fetch("/api/note", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol, message }),
        signal: AbortSignal.timeout(60000),
      });
      const payload = await response.json();
      if (!response.ok || payload.ok === false || !payload.text) {
        throw new Error(payload.error || "The research note did not load.");
      }
      showAsk(renderNote(payload.text));
      statusEl.innerHTML = "<strong>Desk ready</strong><br />The note uses the figures loaded for " + escapeHtml(payload.symbol || symbol) + ".";
    }

    async function askAgent() {
      const symbol = window.deskDetailSymbol || symbolInput.value.trim() || "";
      const custom = document.querySelector("#question").value.trim();
      const boardName = document.querySelector("#crumb-board")?.textContent || "the open board";
      const named = symbol || "the selected underlying";
      const context = `Context: board ${boardName}; selected name ${named}. Use only figures already on the desk or returned by the research tools. Separate source data, calculated metrics, and interpretation. Do not invent prices, news, or results. Do not place orders.`;
      const message = `${custom || `Write an NSE F&O research note for ${named}. Cover published results, technical analysis, and the overall trend.`}\n\n${context}`;
      const button = document.querySelector("#ask");
      const token = ++askToken;
      button.disabled = true;
      showAsk("<p class='hint'>Writing the note…</p>");
      try {
        const written = await readAgentNote(message);
        if (token !== askToken) return;
        if (written) {
          showAsk(renderNote(written));
          statusEl.innerHTML = "<strong>Desk ready</strong><br />The research agent wrote the note.";
          return;
        }
        await writeDeskNote(symbol, message);
      } catch (error) {
        if (token !== askToken) return;
        try {
          await writeDeskNote(symbol, message);
        } catch (fallback) {
          if (token !== askToken) return;
          showAsk(`<p class="error">${escapeHtml(fallback.message || error.message || "The request failed.")}</p>`);
        }
      } finally {
        if (token === askToken) button.disabled = false;
      }
    }

    async function readAgentNote(message) {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message,
          sessionId: session?.sessionId,
          continuationToken: session?.continuationToken,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok === false || (!payload.sessionId && !session?.sessionId)) return "";
      session = {
        sessionId: payload.sessionId || session?.sessionId,
        continuationToken: payload.continuationToken || session?.continuationToken,
      };
      return readStream(session.sessionId);
    }

    async function readStream(sessionId) {
      if (streamAbort) streamAbort.abort();
      streamAbort = new AbortController();
      const response = await fetch(`/api/stream?sessionId=${encodeURIComponent(sessionId)}&startIndex=0`, {
        signal: streamAbort.signal,
      });
      if (!response.ok || !response.body) return "";
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let event;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.type === "message.appended" || event.type === "message.completed") {
            text = event.data?.text || text;
            if (text) showAsk(renderNote(text));
          }
          if (event.type === "actions.requested" && !text) {
            const names = (event.data?.calls || []).map((call) => call.name || call.toolName).filter(Boolean);
            if (names.length) showAsk(`<p class="hint">Calling ${escapeHtml(names.join(", "))}…</p>`);
          }
          if (event.type === "turn.failed" || event.type === "session.failed") return "";
          if (event.type === "turn.completed") return text;
        }
      }
      return text;
    }

    fetch("/api/health").then((response) => response.json()).then(() => {
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading figures…";
    }).catch(() => {
      statusEl.textContent = "Desk status unavailable. Stop the window with Ctrl+C and run npm run desk again.";
    });
    function phaseClass(phase) {
      if (phase === "Leading" || phase === "Improving") return "up-text";
      if (phase === "Weakening" || phase === "Lagging") return "down-text";
      return "";
    }
    function averageCell(value) {
      if (value === null || value === undefined) return "<td>—</td>";
      return `<td class="${value ? "up-text" : "down-text"}">${value ? "Above" : "Below"}</td>`;
    }
    function sectorMap(report) {
      const points = (report.sectors || []).filter((sector) => sector.rsWeek !== null && sector.rsQuarter !== null);
      if (!points.length) return "";
      const width = 760;
      const height = 460;
      const pad = { l: 58, r: 18, t: 28, b: 40 };
      let minX = 0;
      let maxX = 0;
      let minY = 0;
      let maxY = 0;
      for (const point of points) {
        minX = Math.min(minX, point.rsQuarter);
        maxX = Math.max(maxX, point.rsQuarter);
        minY = Math.min(minY, point.rsWeek);
        maxY = Math.max(maxY, point.rsWeek);
      }
      const xPad = Math.max(1, (maxX - minX) * 0.16);
      const yPad = Math.max(0.5, (maxY - minY) * 0.18);
      minX -= xPad;
      maxX += xPad;
      minY -= yPad;
      maxY += yPad;
      const x = (value) => pad.l + ((value - minX) / (maxX - minX || 1)) * (width - pad.l - pad.r);
      const y = (value) => pad.t + (1 - (value - minY) / (maxY - minY || 1)) * (height - pad.t - pad.b);
      const fixed = (value) => Number(value).toFixed(1);
      const zeroX = x(0);
      const zeroY = y(0);
      const placed = [];
      const marks = points.map((point) => {
        const cx = x(point.rsQuarter);
        const cy = y(point.rsWeek);
        let ly = cy - 11;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const crowded = placed.some((item) => Math.abs(item.x - cx) < 70 && Math.abs(item.y - ly) < 13);
          if (!crowded) break;
          ly += cy < zeroY ? 13 : -13;
        }
        placed.push({ x: cx, y: ly });
        const tone = phaseClass(point.phase) === "down-text" ? "var(--down)" : "var(--up)";
        return `<g><title>${escapeHtml(point.sector)}: week ${signed(point.rsWeek)} pts, quarter ${signed(point.rsQuarter)} pts</title><circle cx="${fixed(cx)}" cy="${fixed(cy)}" r="4.5" fill="${tone}"></circle><text x="${fixed(cx)}" y="${fixed(Math.max(14, ly))}" text-anchor="middle" font-size="11" fill="var(--ink)">${escapeHtml(point.sector)}</text></g>`;
      }).join("");
      return `
        <div class="sector-map">
          <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Sector rotation versus ${escapeHtml(report.benchmark?.name || "the benchmark")}. Right is ahead on the quarter. Up is ahead on the week.">
            <line x1="${fixed(zeroX)}" y1="${pad.t}" x2="${fixed(zeroX)}" y2="${height - pad.b}" stroke="var(--line)"></line>
            <line x1="${pad.l}" y1="${fixed(zeroY)}" x2="${width - pad.r}" y2="${fixed(zeroY)}" stroke="var(--line)"></line>
            <text x="${pad.l + 6}" y="${pad.t + 14}" font-size="12" fill="var(--muted-foreground)">Improving</text>
            <text x="${width - pad.r - 6}" y="${pad.t + 14}" text-anchor="end" font-size="12" fill="var(--muted-foreground)">Leading</text>
            <text x="${pad.l + 6}" y="${height - pad.b - 8}" font-size="12" fill="var(--muted-foreground)">Lagging</text>
            <text x="${width - pad.r - 6}" y="${height - pad.b - 8}" text-anchor="end" font-size="12" fill="var(--muted-foreground)">Weakening</text>
            ${marks}
            <text x="${pad.l}" y="${height - 12}" font-size="11" fill="var(--muted-foreground)">Quarter ${signed(minX)}</text>
            <text x="${width - pad.r}" y="${height - 12}" text-anchor="end" font-size="11" fill="var(--muted-foreground)">Quarter ${signed(maxX)}</text>
            <text x="6" y="${fixed(y(maxY))}" font-size="11" fill="var(--muted-foreground)">${signed(maxY)}</text>
            <text x="6" y="${fixed(y(minY))}" font-size="11" fill="var(--muted-foreground)">${signed(minY)}</text>
          </svg>
          <p class="hint">Each dot is one sector. Right of the upright line, the quarter is ahead of the ${escapeHtml(report.benchmark?.name || "benchmark")}. Above the level line, the week is ahead. The numbers are percentage points versus that benchmark.</p>
        </div>`;
    }
    function sectorRows(sectors) {
      return (sectors || []).map((sector) => `
        <tr>
          <td><button type="button" class="link" data-sector="${escapeHtml(sector.sector)}">${escapeHtml(sector.sector)}</button></td>
          <td class="${phaseClass(sector.phase)}">${escapeHtml(sector.phase)}</td>
          <td>${num(sector.count, 0)}</td>
          <td class="${changeClass(sector.day)}">${signed(sector.day)}%</td>
          <td class="${changeClass(sector.week)}">${signed(sector.week)}%</td>
          <td class="${changeClass(sector.month)}">${signed(sector.month)}%</td>
          <td class="${changeClass(sector.quarter)}">${signed(sector.quarter)}%</td>
          <td class="${changeClass(sector.rsWeek)}">${signed(sector.rsWeek)}</td>
          <td class="${changeClass(sector.rsQuarter)}">${signed(sector.rsQuarter)}</td>
          <td>${num(sector.above20, 0)}/${num(sector.count, 0)}</td>
          <td>${num(sector.above50, 0)}/${num(sector.count, 0)}</td>
          <td>${num(sector.advances, 0)} up · ${num(sector.declines, 0)} down</td>
        </tr>`).join("");
    }
    function sectorNameRows(rows) {
      const body = (rows || []).map((row) => `
        <tr>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button></td>
          <td>${escapeHtml(row.name || "")}</td>
          <td>${escapeHtml(row.sector)}</td>
          <td>${num(row.close)}</td>
          <td class="${changeClass(row.day)}">${signed(row.day)}%</td>
          <td class="${changeClass(row.week)}">${signed(row.week)}%</td>
          <td class="${changeClass(row.month)}">${signed(row.month)}%</td>
          <td class="${changeClass(row.quarter)}">${signed(row.quarter)}%</td>
          ${averageCell(row.above20)}
          ${averageCell(row.above50)}
        </tr>`).join("");
      return body || "<tr><td colspan='10'>None in this list.</td></tr>";
    }
    function paintSectors(report) {
      sectorPayload = report;
      const bench = report.benchmark || {};
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Sector rotation</h2>
            <p class="sub">${num((report.names || []).length, 0)} of ${num(report.scanned, 0)} F&O names · ${num((report.sectors || []).length, 0)} sectors · daily bars through ${escapeHtml(report.asOf || "the last session")}</p>
          </div>
          <button type="button" class="secondary" id="refresh-sectors">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        <p class="hint">${escapeHtml(bench.name || "Benchmark")} day ${signed(bench.day)}%, week ${signed(bench.week)}%, month ${signed(bench.month)}%, quarter ${signed(bench.quarter)}%.</p>
        <div class="metrics">
          <div class="metric"><b class="up-text">${num(report.counts?.leading, 0)}</b><span>Leading</span></div>
          <div class="metric"><b class="up-text">${num(report.counts?.improving, 0)}</b><span>Improving</span></div>
          <div class="metric"><b class="down-text">${num(report.counts?.weakening, 0)}</b><span>Weakening</span></div>
          <div class="metric"><b class="down-text">${num(report.counts?.lagging, 0)}</b><span>Lagging</span></div>
        </div>
        ${sectorMap(report)}
        <h2>Sectors</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Sector</th><th>Rotation</th><th>Names</th><th>Day</th><th>Week</th><th>Month</th><th>Quarter</th><th>Week vs benchmark</th><th>Quarter vs benchmark</th><th>Above 20-day</th><th>Above 50-day</th><th>Last session</th></tr></thead>
            <tbody>${sectorRows(report.sectors) || "<tr><td colspan='12'>No sector returned a move.</td></tr>"}</tbody>
          </table>
        </div>
        <h2 id="sector-names">All F&amp;O names</h2>
        <div class="row stack-gap">
          <input id="sector-find" type="text" placeholder="Find a name or a sector" autocomplete="off" maxlength="40" />
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Symbol</th><th>Name</th><th>Sector</th><th>Last</th><th>Day</th><th>Week</th><th>Month</th><th>Quarter</th><th>20-day</th><th>50-day</th></tr></thead>
            <tbody id="sector-body">${sectorNameRows(report.names)}</tbody>
          </table>
        </div>
        ${report.missed ? `<p class="hint">${num(report.missed, 0)} names did not return a daily close.</p>` : ""}`;
      board.querySelector("#refresh-sectors")?.addEventListener("click", () => loadSectors(true));
      const applyFilter = (query) => {
        const rows = (report.names || []).filter((row) => !query || `${row.symbol} ${row.name} ${row.sector}`.toUpperCase().includes(query));
        const body = board.querySelector("#sector-body");
        if (body) body.innerHTML = sectorNameRows(rows);
        wireSymbols();
      };
      board.querySelector("#sector-find")?.addEventListener("input", (event) => applyFilter(event.target.value.trim().toUpperCase()));
      board.querySelectorAll("[data-sector]").forEach((button) => {
        button.addEventListener("click", () => {
          const input = board.querySelector("#sector-find");
          if (input) input.value = button.dataset.sector || "";
          applyFilter((button.dataset.sector || "").toUpperCase());
          board.querySelector("#sector-names")?.scrollIntoView({ block: "start" });
        });
      });
      wireSymbols();
    }
    async function loadSectors(fresh) {
      const token = ++viewToken;
      if (!fresh && sectorPayload?.sectors) {
        paintSectors(sectorPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Ranking every F&O sector against the Nifty…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Loading sector rotation…";
      try {
        const response = await fetch(fresh ? "/api/sectors?fresh=1" : "/api/sectors", { signal: AbortSignal.timeout(120000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The sector rotation did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Sector rotation is loaded. Open a name for the full board.";
        paintSectors(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The sector rotation did not answer in time." : (error.message || "The sector rotation did not answer."))}</p>`;
      }
    }
    function growthClass(verdict) {
      if (verdict === "Breakout" || verdict === "Watch") return "up-text";
      if (verdict === "Early") return "down-text";
      return "";
    }
    function growthRows(rows) {
      return (rows || []).map((row) => `
        <tr>
          <td>${num(row.rank, 0)}</td>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.name || "")}</div></td>
          <td>${escapeHtml(row.exchanges || "")}</td>
          <td>${num(row.marketCapCrore, 0)}</td>
          <td>${num(row.averageVolume, 0)}</td>
          <td>${num(row.price)}</td>
          <td>${num(row.templatePass, 0)}/${num(row.templateTotal, 0)}</td>
          <td class="${changeClass(row.relativeStrength)}">${signed(row.relativeStrength, 1)}</td>
          <td>${row.fromHigh === null || row.fromHigh === undefined ? "—" : `${num(row.fromHigh, 1)}%`}</td>
          <td>${row.volumeRatio === null || row.volumeRatio === undefined ? "—" : num(row.volumeRatio, 2)}</td>
          <td>${row.earningsTotal ? `${num(row.earningsPass, 0)}/${num(row.earningsTotal, 0)}` : "—"}</td>
          <td class="${growthClass(row.verdict)}" title="${escapeHtml(row.detail || "")}">${escapeHtml(row.verdict || "")}</td>
        </tr>`).join("");
    }
    function paintGrowth(report) {
      growthPayload = report;
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Non-F&amp;O growth</h2>
            <p class="sub">Top ${num((report.rows || []).length, 0)} of ${num(report.universe, 0)} liquid large-caps · ${num(report.charted, 0)} charted · daily bars through ${escapeHtml(report.asOf || "the last session")}</p>
          </div>
          <button type="button" class="secondary" id="refresh-growth">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        <p class="hint">Nifty 12-month return ${signed(report.niftyYear, 1)}%. Market cap is in ₹ crore. The 12-month column is percentage points versus that Nifty return.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>Exchange</th><th>Market cap</th><th>Avg volume</th><th>Last</th><th>Stage 2</th><th>12-month</th><th>From high</th><th>Volume</th><th>Earnings</th><th>Label</th></tr></thead>
            <tbody>${growthRows(report.rows) || "<tr><td colspan='12'>No name cleared the screen.</td></tr>"}</tbody>
          </table>
        </div>
        ${report.missed ? `<p class="hint">${num(report.missed, 0)} charted names did not return enough daily history.</p>` : ""}`;
      board.querySelector("#refresh-growth")?.addEventListener("click", () => loadGrowth(true));
      wireSymbols();
    }
    function sarStrike(row) {
      const strike = row.strike;
      if (!strike) return `<td colspan="3">${escapeHtml(row.strikeError || "Option chain unavailable")}</td>`;
      const side = strike.side === "call" ? "Call" : "Put";
      const enter = strike.enterStrike === null || strike.enterStrike === undefined ? "—" : `${side} ${num(strike.enterStrike, 0)}`;
      const exit = strike.exitStrike === null || strike.exitStrike === undefined ? "—" : `${side} ${num(strike.exitStrike, 0)}`;
      const enterNote = strike.enterPremium === null || strike.enterPremium === undefined ? escapeHtml(strike.expiry || "") : `${escapeHtml(strike.expiry || "")} · ${num(strike.enterPremium)}`;
      const exitNote = strike.exitPremium === null || strike.exitPremium === undefined ? "Nearest SAR" : `Premium ${num(strike.exitPremium)}`;
      return `<td><b>${escapeHtml(enter)}</b><div class="hint">${enterNote}</div>${sarHour(row)}</td><td><b>${escapeHtml(exit)}</b><div class="hint">${exitNote}</div></td><td>${escapeHtml(strike.expiry || "—")}</td>`;
    }
    function sarHour(row) {
      const hour = row.hour;
      if (!hour) return "";
      if (!hour.side) return `<div class="hint">${escapeHtml(hour.detail || "1-hour chart unavailable")}</div>`;
      const label = hour.startedToday ? `1h ${hour.side === "up" ? "uptrend" : "downtrend"} started today` : `1h ${hour.side === "up" ? "uptrend" : "downtrend"}`;
      const tone = hour.side === "up" ? "up-text" : "down-text";
      const reading = hour.reading ? ` · ${hour.reading}` : "";
      return `<div class="${tone}">Option ${num(hour.price)} · ${escapeHtml(label)}${escapeHtml(reading)}</div>`;
    }
    function sarRows(rows, empty) {
      if (!rows || rows.length === 0) return `<tr><td colspan="11">${escapeHtml(empty)}</td></tr>`;
      return rows.map((row) => `
        <tr>
          <td>${num(row.rank, 0)}</td>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.sector || "")}</div></td>
          <td>${num(row.price)}</td>
          <td>${num(row.weekHigh)}</td>
          <td>${num(row.weekLow)}</td>
          <td class="${row.futuresSide === "Up" ? "up-text" : row.futuresSide === "Down" ? "down-text" : ""}">${escapeHtml(row.futuresSide || "—")}<div class="hint">${row.futuresChange === null || row.futuresChange === undefined ? "" : `${signed(row.futuresChange, 2)}%`}</div></td>
          <td>${num(row.sar)}</td>
          <td class="${row.side === "up" ? "up-text" : "down-text"}">${signed(row.gapPercent, 2)}%</td>
          ${sarStrike(row)}
        </tr>`).join("");
    }
    function paintSar(report) {
      sarPayload = report;
      board.innerHTML = `
        <div class="head">
          <div>
            <h2 class="name">Parabolic SAR</h2>
            <p class="sub">${num(report.scanned, 0)} F&amp;O names · daily bars through ${escapeHtml(report.asOf || "the last session")}${report.missed ? ` · ${num(report.missed, 0)} charts missing` : ""}</p>
          </div>
          <button type="button" class="secondary" id="refresh-sar">Refresh</button>
        </div>
        <p class="hint">${escapeHtml(report.note || "")}</p>
        <div id="sar-alerts">${(report.alerts || []).length ? (report.alerts || []).map((item) => `<p>${escapeHtml(item)}</p>`).join("") : `<p>No watchlist option started a 1-hour trend today.</p>`}</div>
        <h3>Watchlist · Top 3 uptrend</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>Last</th><th>52w high</th><th>52w low</th><th>Futures</th><th>SAR</th><th>Gap</th><th>Enter</th><th>Exit</th><th>Expiry</th></tr></thead>
            <tbody>${sarRows(report.uptrend, "No uptrend cleared the SAR scan.")}</tbody>
          </table>
        </div>
        <h3>Watchlist · Top 3 downtrend</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>Last</th><th>52w high</th><th>52w low</th><th>Futures</th><th>SAR</th><th>Gap</th><th>Enter</th><th>Exit</th><th>Expiry</th></tr></thead>
            <tbody>${sarRows(report.downtrend, "No downtrend cleared the SAR scan.")}</tbody>
          </table>
        </div>
        <h3>Option trend started today</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>52w high</th><th>52w low</th><th>Futures</th><th>Option</th><th>Option price</th><th>1h trend</th><th>Reading</th><th>Entry value</th><th>Exit value</th><th>Expiry</th></tr></thead>
            <tbody>${sarStartedRows(report.started)}</tbody>
          </table>
        </div>
        ${sarMonth(report.month)}
        ${(report.prior || []).map((day) => sarPrior(day)).join("")}`;
      board.querySelector("#refresh-sar")?.addEventListener("click", () => loadSar(true));
      wireSymbols();
    }
    function sarStartedRows(rows) {
      if (!rows || rows.length === 0) return `<tr><td colspan="12">No watchlist option started a 1-hour uptrend or downtrend today.</td></tr>`;
      return rows.map((row) => {
        const strike = row.strike || {};
        const hour = row.hour || {};
        const side = strike.side === "call" ? "CE" : "PE";
        const trend = hour.side === "up" ? "Uptrend" : "Downtrend";
        const reading = hour.reading || (hour.side === "up" ? `Buy and hold the ${side} for target` : `Exit the ${side}`);
        return `<tr>
          <td>${num(row.rank, 0)}</td>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.sector || "")}</div></td>
          <td>${num(row.weekHigh)}</td>
          <td>${num(row.weekLow)}</td>
          <td class="${row.futuresSide === "Up" ? "up-text" : row.futuresSide === "Down" ? "down-text" : ""}">${escapeHtml(row.futuresSide || "—")}<div class="hint">${row.futuresChange === null || row.futuresChange === undefined ? "" : `${signed(row.futuresChange, 2)}%`}</div></td>
          <td><b>${escapeHtml(side)} ${num(strike.enterStrike, 0)}</b></td>
          <td>${num(hour.price)}</td>
          <td class="${hour.side === "up" ? "up-text" : "down-text"}">${escapeHtml(trend)}</td>
          <td>${escapeHtml(reading)}</td>
          <td>${num(hour.entryValue)}</td>
          <td>${num(hour.exitValue)}<div class="hint">When the trend vanishes</div></td>
          <td>${escapeHtml(strike.expiry || "—")}</td>
        </tr>`;
      }).join("");
    }
    function sarPriorRows(rows, empty) {
      if (!rows || rows.length === 0) return `<tr><td colspan="6">${escapeHtml(empty)}</td></tr>`;
      return rows.map((row) => {
        const strike = row.strike || {};
        const side = strike.side === "call" ? "Call" : "Put";
        const result = row.result;
        const stock = result ? `${signed(result.directionMovePercent, 2)}%` : "—";
        const option = result && result.optionMovePercent !== null && result.optionMovePercent !== undefined ? `${signed(result.optionMovePercent, 2)}%` : "—";
        const follow = result ? `${result.reversed ? "SAR reversed" : "SAR held"}${result.hitExit ? " · reached exit" : ""}` : "No later session";
        return `<tr>
          <td>${num(row.rank, 0)}</td>
          <td><button type="button" class="link" data-symbol="${escapeHtml(row.symbol)}">${escapeHtml(row.symbol)}</button><div class="hint">${escapeHtml(row.sector || "")}</div></td>
          <td>${num(row.price)}<div class="hint">SAR ${num(row.sar)}</div></td>
          <td><b>${escapeHtml(side)} ${num(strike.enterStrike, 0)}</b><div class="hint">${num(strike.enterPremium)} · exit ${num(strike.exitStrike, 0)}</div></td>
          <td class="${result && result.directionMovePercent > 0 ? "up-text" : "down-text"}">${stock}<div class="hint">${escapeHtml(follow)}</div></td>
          <td class="${result && result.optionMovePercent > 0 ? "up-text" : "down-text"}">${option}<div class="hint">${result && result.enterPremiumNow !== null && result.enterPremiumNow !== undefined ? `Now ${num(result.enterPremiumNow)}` : "No later mark"}</div></td>
        </tr>`;
      }).join("");
    }
    function sarMonth(month) {
      if (!month || !month.days || month.days.length === 0) return "";
      const rows = month.days.map((day) => {
        const picks = (day.picks || []).map((pick) => `${pick.symbol} PE ${num(pick.strike, 0)}`).join(", ") || "—";
        const follow = day.peFollowPercent === null || day.peFollowPercent === undefined ? "—" : `${signed(day.peFollowPercent, 2)}%`;
        return `<tr>
          <td>${escapeHtml(day.session)}${day.best ? `<div class="hint">Best day</div>` : ""}</td>
          <td>${num(day.downside, 0)}</td>
          <td>${num(day.downtrend, 0)}</td>
          <td>${escapeHtml(picks)}</td>
          <td class="${day.peFollowPercent > 0 ? "up-text" : "down-text"}">${follow}</td>
        </tr>`;
      }).join("");
      return `
        <h3>Last month · downside and PE days</h3>
        <p>${escapeHtml(month.summary || "")}</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Stocks moved down</th><th>SAR downtrend</th><th>Top 2 PE</th><th>Next-session PE</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>`;
    }
    function sarPrior(day) {
      return `
        <h3>Session ${escapeHtml(day.session || "")}</h3>
        <p>${escapeHtml(day.summary || "")}</p>
        <h3>Top 3 uptrend</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>Close</th><th>Enter</th><th>With SAR</th><th>Option result</th></tr></thead>
            <tbody>${sarPriorRows(day.uptrend, "No uptrend cleared that session.")}</tbody>
          </table>
        </div>
        <h3>Top 3 downtrend</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Symbol</th><th>Close</th><th>Enter</th><th>With SAR</th><th>Option result</th></tr></thead>
            <tbody>${sarPriorRows(day.downtrend, "No downtrend cleared that session.")}</tbody>
          </table>
        </div>`;
    }
    const sarAlertSeen = new Set();
    let sarAlertPrimed = false;
    function announceSarAlerts(alerts) {
      const fresh = [];
      for (const text of alerts || []) {
        if (!sarAlertSeen.has(text)) fresh.push(text);
        sarAlertSeen.add(text);
      }
      if (!sarAlertPrimed) {
        sarAlertPrimed = true;
        for (const text of alerts || []) document.dispatchEvent(new CustomEvent("desk-alert", { detail: text }));
        return;
      }
      if (fresh.length === 0) return;
      const banner = document.querySelector("#alarm-banner");
      if (banner) {
        banner.textContent = fresh.join(" ");
        banner.classList.add("show");
      }
      for (const text of fresh) document.dispatchEvent(new CustomEvent("desk-alert", { detail: text }));
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("SAR option alert", { body: fresh.join(" ") });
      }
    }
    async function loadSarHour() {
      try {
        const response = await fetch("/api/sar-hour", { signal: AbortSignal.timeout(120000) });
        const payload = await response.json();
        if (!response.ok || payload.ok === false) return;
        if (sarPayload) {
          sarPayload = { ...sarPayload, alerts: payload.alerts, uptrend: payload.uptrend, downtrend: payload.downtrend, started: payload.started };
          if (document.querySelector("#refresh-sar")) paintSar(sarPayload);
        }
        announceSarAlerts(payload.alerts || []);
      } catch {
        /* The hourly option check can wait for the next pass. */
      }
    }
    async function loadSar(fresh) {
      const token = ++viewToken;
      if (!fresh && sarPayload?.uptrend) {
        paintSar(sarPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Scanning Parabolic SAR across the F&amp;O book…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Scanning Parabolic SAR…";
      try {
        const response = await fetch(fresh ? "/api/sar?fresh=1" : "/api/sar", { signal: AbortSignal.timeout(180000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The Parabolic SAR scan did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Parabolic SAR scan is loaded. Open a name for the full board.";
        paintSar(payload);
        announceSarAlerts(payload.alerts || []);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The Parabolic SAR scan did not answer in time." : (error.message || "The Parabolic SAR scan did not answer."))}</p>`;
      }
    }
    async function loadGrowth(fresh) {
      const token = ++viewToken;
      if (!fresh && growthPayload?.rows) {
        paintGrowth(growthPayload);
        return;
      }
      board.innerHTML = `<p class="hint">Ranking liquid non-F&amp;O names on NSE and BSE…</p>`;
      statusEl.innerHTML = "<strong>Desk ready</strong><br />Ranking the non-F&amp;O growth list…";
      try {
        const response = await fetch(fresh ? "/api/growth?fresh=1" : "/api/growth", { signal: AbortSignal.timeout(180000) });
        const payload = await response.json();
        if (token !== viewToken) return;
        if (!response.ok || payload.ok === false) {
          board.innerHTML = `<p class="error">${escapeHtml(payload.error || "The growth list did not load.")}</p>`;
          return;
        }
        statusEl.innerHTML = "<strong>Desk ready</strong><br />Growth list is loaded. Open a name for the full board.";
        paintGrowth(payload);
      } catch (error) {
        if (token !== viewToken) return;
        board.innerHTML = `<p class="error">${escapeHtml(error.name === "TimeoutError" ? "The growth list did not answer in time." : (error.message || "The growth list did not answer."))}</p>`;
      }
    }
    document.querySelector("#gate").addEventListener("click", () => loadGate(false));
    document.querySelector("#home").addEventListener("click", () => loadScan(false));
    document.querySelector("#morning").addEventListener("click", () => loadMorning(false));
    document.querySelector("#direction").addEventListener("click", () => loadDirection(false));
    document.querySelector("#premarket").addEventListener("click", () => loadPremarket(false));
    function paintThemeToggle() {
      const dark = document.documentElement.dataset.theme === "dark";
      document.querySelector("#theme-dark")?.setAttribute("aria-pressed", dark ? "true" : "false");
      document.querySelector("#theme-light")?.setAttribute("aria-pressed", dark ? "false" : "true");
    }
    function setTheme(next) {
      if (next === "dark") {
        document.documentElement.dataset.theme = "dark";
        document.documentElement.classList.add("dark");
      } else {
        delete document.documentElement.dataset.theme;
        document.documentElement.classList.remove("dark");
      }
      try { localStorage.setItem("desk-theme", next); } catch {}
      paintThemeToggle();
      toast(next === "dark" ? "Dark theme" : "Light theme");
    }
    document.querySelector("#theme-dark")?.addEventListener("click", () => setTheme("dark"));
    document.querySelector("#theme-light")?.addEventListener("click", () => setTheme("light"));
    paintThemeToggle();
    document.querySelector("#range").addEventListener("click", () => loadRange(false));
    document.querySelector("#patterns").addEventListener("click", () => loadPatterns(false));
    document.querySelector("#profile").addEventListener("click", () => loadProfile(false));
    document.querySelector("#sectors").addEventListener("click", () => loadSectors(false));
    document.querySelector("#growth").addEventListener("click", () => loadGrowth(false));
    document.querySelector("#sar").addEventListener("click", () => loadSar(false));

    const navButtons = [...document.querySelectorAll(".nav button[data-board]")];
    function desktopNav() {
      return window.matchMedia("(min-width: 1024px)").matches;
    }
    function closeNavMenus() {
      if (desktopNav()) {
        document.querySelectorAll(".nav-menu").forEach((menu) => { menu.hidden = false; });
        document.querySelectorAll(".nav-group-toggle").forEach((button) => button.setAttribute("aria-expanded", "true"));
        return;
      }
      document.querySelectorAll(".nav-menu").forEach((menu) => { menu.hidden = true; });
      document.querySelectorAll(".nav-group-toggle").forEach((button) => button.setAttribute("aria-expanded", "false"));
    }
    document.querySelectorAll(".nav-group-toggle").forEach((toggle) => {
      toggle.addEventListener("click", () => {
        if (desktopNav()) return;
        const menu = document.getElementById(toggle.getAttribute("aria-controls") || "");
        const open = toggle.getAttribute("aria-expanded") !== "true";
        closeNavMenus();
        if (menu && open) {
          menu.hidden = false;
          toggle.setAttribute("aria-expanded", "true");
        }
      });
    });
    closeNavMenus();
    window.addEventListener("resize", () => closeNavMenus());
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".nav-group")) closeNavMenus();
    });
    function markNav(id) {
      navButtons.forEach((button) => {
        if (button.id === id) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      });
      document.querySelectorAll(".nav-group").forEach((group) => {
        const toggle = group.querySelector(".nav-group-toggle");
        const active = Boolean(id && group.querySelector(`[data-board="${id}"]`));
        if (active) toggle?.setAttribute("aria-current", "page");
        else toggle?.removeAttribute("aria-current");
      });
      closeNavMenus();
    }
    navButtons.forEach((button) => button.addEventListener("click", () => {
      const crumb = document.querySelector("#crumb-board");
      if (crumb) crumb.textContent = button.textContent.trim();
    }));
    navButtons.forEach((button) => button.addEventListener("click", () => markNav(button.id)));
    markNav("gate");

    function istParts(now = new Date()) {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
      const read = (type) => parts.find((part) => part.type === type)?.value || "";
      return { weekday: read("weekday"), minutes: Number(read("hour")) * 60 + Number(read("minute")) };
    }
    function paintMarketStatus() {
      const badge = document.querySelector("#market-status");
      const { weekday, minutes } = istParts();
      const weekend = weekday === "Sat" || weekday === "Sun";
      badge.classList.remove("live", "pre", "closed");
      if (weekend || minutes < 9 * 60) {
        badge.textContent = "Closed";
        badge.classList.add("closed");
      } else if (minutes >= 15 * 60 + 30) {
        badge.textContent = "After hours";
        badge.classList.add("closed");
      } else if (minutes < 9 * 60 + 15) {
        badge.textContent = "Pre-market";
        badge.classList.add("pre");
      } else {
        badge.textContent = "Live";
        badge.classList.add("live");
      }
    }
    paintMarketStatus();
    setInterval(paintMarketStatus, 30000);

    function toast(message) {
      const host = document.querySelector("#toasts");
      if (!host || !message) return;
      const item = document.createElement("div");
      item.className = "toast";
      item.textContent = message;
      host.appendChild(item);
      setTimeout(() => item.remove(), 3200);
    }
    const scrim = document.querySelector("#scrim");
    const palette = document.querySelector("#palette");
    const paletteInput = document.querySelector("#palette-input");
    const paletteList = document.querySelector("#palette-list");
    const boardNames = {
      overview: "Market overview",
      pulse: "Market pulse",
      gate: "Research gate",
      home: "F&O scan",
      screener: "Screener",
      morning: "Morning brief",
      direction: "Direction",
      premarket: "Premarket",
      range: "52-week analysis",
      patterns: "Pattern detection",
      profile: "Stock profile",
      sectors: "Sector analysis",
      growth: "Growth scanner",
      sar: "Parabolic SAR",
      watchlists: "Watchlists",
      saved: "Saved research",
      recent: "Recently viewed",
      preferences: "Preferences",
      sources: "Data sources",
      settings: "Application settings",
    };
    let paletteIndex = 0;
    let paletteItems = [];
    function syncScrim() {
      const open = !palette.hidden || document.body.classList.contains("drawer-open") || document.body.classList.contains("sheet-open");
      scrim.hidden = !open;
      scrim.classList.toggle("show", open);
    }
    function closeLayers() {
      palette.hidden = true;
      palette.classList.remove("open");
      document.body.classList.remove("drawer-open", "sheet-open");
      document.querySelector("#menu-toggle")?.setAttribute("aria-expanded", "false");
      document.querySelector("#ask-toggle")?.setAttribute("aria-expanded", "false");
      document.querySelector("#market-pop").hidden = true;
      document.querySelector("#market-status")?.setAttribute("aria-expanded", "false");
      syncScrim();
    }
    function paletteCatalog(query) {
      if (typeof window.deskSearchCatalog === "function") return window.deskSearchCatalog(query);
      const text = query.trim().toUpperCase();
      const boards = Object.entries(boardNames).map(([id, label]) => ({ kind: "Board", label, run: () => document.querySelector(`#${id}`)?.click() }));
      const names = watchlist.map((label) => ({ kind: "Watchlist", label, run: () => loadSymbol(label) }));
      const matched = [...boards, ...names].filter((item) => !text || item.label.toUpperCase().includes(text));
      const typed = text && /^[A-Z0-9&.-]{1,32}$/.test(text) && !matched.some((item) => item.label.toUpperCase() === text)
        ? [{ kind: "Open", label: text, run: () => loadSymbol(text) }]
        : [];
      return [...matched, ...typed];
    }
    function paintPalette() {
      paletteItems = paletteCatalog(paletteInput.value);
      paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
      paletteList.innerHTML = paletteItems.map((item, index) => `<li><button type="button" role="option" aria-selected="${index === paletteIndex}" data-index="${index}"><span>${escapeHtml(item.label)}</span><small>${escapeHtml(item.kind)}</small></button></li>`).join("") || `<li class="hint">No match. Press Enter to open the typed name.</li>`;
    }
    function openPalette() {
      closeLayers();
      palette.hidden = false;
      palette.classList.add("open");
      paletteInput.value = "";
      paletteIndex = 0;
      paintPalette();
      syncScrim();
      paletteInput.focus();
    }
    function runPalette(index) {
      const item = paletteItems[index];
      closeLayers();
      if (item) item.run();
      else if (paletteInput.value.trim()) loadSymbol(paletteInput.value);
    }
    const searchKey = document.querySelector("#search-trigger kbd");
    if (searchKey) searchKey.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";
    document.querySelector("#search-trigger").addEventListener("click", openPalette);
    let paletteTimer = 0;
    paletteInput.addEventListener("input", () => {
      paletteIndex = 0;
      clearTimeout(paletteTimer);
      paletteTimer = setTimeout(paintPalette, 120);
    });
    paletteList.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (button) runPalette(Number(button.dataset.index));
    });
    document.addEventListener("keydown", (event) => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "k") {
        event.preventDefault();
        openPalette();
        return;
      }
      if (!palette.hidden) {
        if (event.key === "Escape") { event.preventDefault(); closeLayers(); }
        if (event.key === "ArrowDown") { event.preventDefault(); paletteIndex = Math.min(paletteItems.length - 1, paletteIndex + 1); paintPalette(); }
        if (event.key === "ArrowUp") { event.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); paintPalette(); }
        if (event.key === "Enter") { event.preventDefault(); runPalette(paletteIndex); }
        return;
      }
      if (event.key === "Escape") closeLayers();
      if (key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName || "")) {
        event.preventDefault();
        openPalette();
      }
    });
    scrim.addEventListener("click", closeLayers);
    document.querySelector("#menu-toggle").addEventListener("click", () => {
      const open = !document.body.classList.contains("drawer-open");
      closeLayers();
      document.body.classList.toggle("drawer-open", open);
      document.querySelector("#menu-toggle").setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        const active = document.querySelector(".nav button[data-board][aria-current='page']");
        const group = active?.closest(".nav-group");
        const toggle = group?.querySelector(".nav-group-toggle");
        const menu = group?.querySelector(".nav-menu");
        if (toggle && menu) {
          menu.hidden = false;
          toggle.setAttribute("aria-expanded", "true");
        }
      }
      syncScrim();
    });
    document.querySelector("#ask-toggle").addEventListener("click", () => {
      const open = !document.body.classList.contains("sheet-open");
      closeLayers();
      document.body.classList.toggle("sheet-open", open);
      document.querySelector("#ask-toggle").setAttribute("aria-expanded", open ? "true" : "false");
      syncScrim();
      if (open) document.querySelector("#question")?.focus();
    });
    document.querySelector("#desk-nav").addEventListener("click", (event) => {
      if (event.target.closest(".nav-group-toggle")) return;
      if (document.body.classList.contains("drawer-open")) closeLayers();
    });
    document.querySelector("#market-status").addEventListener("click", (event) => {
      event.stopPropagation();
      const pop = document.querySelector("#market-pop");
      const open = pop.hidden;
      pop.hidden = !open;
      document.querySelector("#market-status").setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", (event) => {
      if (!event.target.closest("#market-pop") && !event.target.closest("#market-status")) {
        document.querySelector("#market-pop").hidden = true;
        document.querySelector("#market-status").setAttribute("aria-expanded", "false");
      }
    });
    document.querySelector("#ticker-pause").addEventListener("click", () => {
      const strip = document.querySelector("#market-strip");
      const paused = strip.classList.toggle("paused");
      document.querySelector("#ticker-pause").setAttribute("aria-pressed", paused ? "true" : "false");
      document.querySelector("#ticker-pause").textContent = paused ? "Play strip" : "Pause strip";
    });
    document.addEventListener("visibilitychange", () => {
      document.querySelector("#market-strip")?.classList.toggle("away", document.hidden);
    });
    document.querySelector("#watch-add").addEventListener("click", () => {
      const name = symbolInput.value.trim().toUpperCase();
      if (!name) { toast("Load a name first"); return; }
      if (watchlist.includes(name)) { toast(`${name} is already on the watchlist`); return; }
      watchlist = [name, ...watchlist].slice(0, 16);
      saveWatchlist();
      renderWatchlist();
      toast(`${name} added to the watchlist`);
    });
    document.querySelector("#crumb-desk").addEventListener("click", () => (document.querySelector("#overview") || document.querySelector("#gate"))?.click());
    board.addEventListener("click", (event) => {
      const link = event.target.closest("a[href^='#']");
      if (!link) return;
      const target = board.querySelector(link.getAttribute("href"));
      const fold = target?.closest("details");
      if (fold) fold.open = true;
      board.querySelectorAll(".stepper a").forEach((item) => item.removeAttribute("aria-current"));
      if (link.closest(".stepper")) link.setAttribute("aria-current", "step");
    });

    const comboList = document.querySelector("#symbol-list");
    let comboIndex = 0;
    function comboMatches() {
      const query = symbolInput.value.trim().toUpperCase();
      return watchlist.filter((name) => !query || name.includes(query)).slice(0, 8);
    }
    function paintCombo() {
      const matches = comboMatches();
      comboIndex = Math.min(comboIndex, Math.max(0, matches.length - 1));
      comboList.innerHTML = matches.map((name, index) => `<li><button type="button" role="option" aria-selected="${index === comboIndex}" data-symbol="${escapeHtml(name)}">${escapeHtml(name)}</button></li>`).join("");
      const open = matches.length > 0 && document.activeElement === symbolInput;
      comboList.hidden = !open;
      symbolInput.setAttribute("aria-expanded", open ? "true" : "false");
    }
    symbolInput.addEventListener("focus", paintCombo);
    symbolInput.addEventListener("input", () => { comboIndex = 0; paintCombo(); });
    symbolInput.addEventListener("keydown", (event) => {
      if (comboList.hidden) return;
      const matches = comboMatches();
      if (event.key === "ArrowDown") { event.preventDefault(); comboIndex = Math.min(matches.length - 1, comboIndex + 1); paintCombo(); }
      if (event.key === "ArrowUp") { event.preventDefault(); comboIndex = Math.max(0, comboIndex - 1); paintCombo(); }
      if (event.key === "Enter" && matches[comboIndex] && symbolInput.value.trim().toUpperCase() !== matches[comboIndex]) {
        event.preventDefault();
        symbolInput.value = matches[comboIndex];
        comboList.hidden = true;
        loadSymbol(matches[comboIndex]);
      }
      if (event.key === "Escape") comboList.hidden = true;
    });
    comboList.addEventListener("mousedown", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      event.preventDefault();
      symbolInput.value = button.dataset.symbol;
      comboList.hidden = true;
      loadSymbol(button.dataset.symbol);
    });
    symbolInput.addEventListener("blur", () => setTimeout(() => { comboList.hidden = true; }, 120));

    const refreshLoaders = {
      "refresh-gate": () => loadGate(true),
      "refresh-scan": () => loadScan(true),
      "refresh-direction": () => loadDirection(true),
      "refresh-premarket": () => loadPremarket(true),
      "refresh-profile": () => loadProfile(true),
      "refresh-range": () => loadRange(true),
      "refresh-patterns": () => loadPatterns(true),
      "refresh-morning": () => loadMorning(true),
      "refresh-sectors": () => loadSectors(true),
      "refresh-growth": () => loadGrowth(true),
      "refresh-sar": () => loadSar(true),
    };
    const TEXT_HEADERS = new Set([
      "symbol", "sector", "action", "bulk or block", "level", "reading", "name",
      "pattern", "why", "status", "trace", "control", "client", "side", "exchange",
      "follow-up", "futures oi", "decision", "rotation", "label", "versus gift nifty",
      "versus price", "futures", "last futures",
    ]);
    const STATUS_HEADERS = new Set([
      "action", "status", "decision", "rotation", "label", "side", "reading", "futures", "call",
    ]);
    function headerLabel(th) {
      return (th?.textContent || "").trim().toLowerCase();
    }
    function columnKind(label, labels) {
      if (label === "call" || label === "put") return labels.includes("tilt") ? "num" : "status";
      if (label === "last session") return labels.includes("bulk or block") ? "num" : "text";
      if ((/^\d{1,2} [a-z]{3}(?: \d{4})?$/.test(label) || /^day [123]$/.test(label)) && labels.includes("3-day move")) return "status";
      if (STATUS_HEADERS.has(label)) return "status";
      if (TEXT_HEADERS.has(label)) return "text";
      return "num";
    }
    function pillTone(cell) {
      if (cell.classList.contains("up") || cell.classList.contains("up-text")) return "up";
      if (cell.classList.contains("down") || cell.classList.contains("down-text")) return "down";
      const text = (cell.querySelector("b")?.textContent || cell.textContent || "").trim().toLowerCase();
      if (/^(buy|buy watch|up|new longs|shorts covering|leading|improving|above|breakout|watch|yes)$/.test(text)) return "up";
      if (/^(sell|sell watch|down|new shorts|longs leaving|weakening|lagging|below|early)$/.test(text)) return "down";
      return "range";
    }
    function dressStatus(cell) {
      if (cell.querySelector(".pill") || cell.colSpan > 1) return;
      const host = cell.querySelector("b") || cell;
      const text = (host.textContent || "").trim();
      if (!text || text === "—" || text.length > 28) return;
      const pill = document.createElement("span");
      pill.className = `pill ${pillTone(cell)}`;
      pill.textContent = text;
      host.textContent = "";
      host.appendChild(pill);
    }
    function dressTables() {
      board.querySelectorAll("table").forEach((table) => {
        if (!table.parentElement?.classList.contains("table-wrap")) {
          const wrap = document.createElement("div");
          wrap.className = "table-wrap";
          table.parentNode.insertBefore(wrap, table);
          wrap.appendChild(table);
        }
        const headers = [...table.querySelectorAll("thead th")];
        const labels = headers.map(headerLabel);
        table.classList.toggle("wide", headers.length > 7);
        const rankFirst = labels[0] === "#" || labels[0] === "rank";
        const symbolIndex = labels.indexOf("symbol");
        headers.forEach((th, index) => {
          const kind = columnKind(labels[index], labels);
          th.classList.toggle("num", kind === "num");
          th.classList.toggle("col-status", kind === "status");
          th.classList.toggle("text", kind === "text");
          const sticky = index === 0 || (rankFirst && index === symbolIndex);
          th.classList.toggle("id", sticky);
          th.classList.toggle("id-2", rankFirst && index === symbolIndex);
        });
        table.querySelectorAll("tbody tr").forEach((row) => {
          if (row.classList.contains("candle-detail")) return;
          [...row.cells].forEach((cell, index) => {
            if (cell.colSpan > 1) return;
            const kind = columnKind(labels[index] || "", labels);
            cell.classList.toggle("num", kind === "num");
            cell.classList.toggle("col-status", kind === "status");
            cell.classList.toggle("text", kind === "text");
            const sticky = index === 0 || (rankFirst && index === symbolIndex);
            cell.classList.toggle("id", sticky);
            cell.classList.toggle("id-2", rankFirst && index === symbolIndex);
            if (kind === "status") dressStatus(cell);
          });
        });
        const first = table.querySelector("thead th.id");
        if (first && rankFirst) {
          const offset = `${Math.ceil(first.getBoundingClientRect().width)}px`;
          if (table.style.getPropertyValue("--id-offset") !== offset) table.style.setProperty("--id-offset", offset);
        }
      });
      board.querySelectorAll("p.hint").forEach((hint) => {
        if (hint.closest("td, .note-fold, .scan-pane") || hint.dataset.folded) return;
        if ((hint.textContent || "").trim().length < 160) return;
        hint.dataset.folded = "1";
        const fold = document.createElement("details");
        fold.className = "note-fold";
        fold.innerHTML = "<summary>How this board is read</summary>";
        hint.replaceWith(fold);
        fold.appendChild(hint);
      });
      const jumps = board.querySelector(".jumps");
      if (jumps && !jumps.dataset.dressed) {
        jumps.dataset.dressed = "1";
        const links = [...jumps.querySelectorAll("a")];
        if (links[0]) links[0].setAttribute("aria-current", "true");
        jumps.addEventListener("click", (event) => {
          const link = event.target.closest("a");
          if (!link) return;
          links.forEach((item) => item.setAttribute("aria-current", item === link ? "true" : "false"));
        });
      }
    }
    function enhanceBoard() {
      dressTables();
      const head = board.querySelector(".head");
      if (!head || head.dataset.enhanced) return;
      head.dataset.enhanced = "1";
      const refresh = head.querySelector("button[id^='refresh-']");
      if (refresh && refreshLoaders[refresh.id]) {
        const split = document.createElement("div");
        split.className = "split";
        refresh.replaceWith(split);
        split.appendChild(refresh);
        const arrow = document.createElement("button");
        arrow.type = "button";
        arrow.className = "secondary split-arrow";
        arrow.setAttribute("aria-label", "More refresh actions");
        arrow.setAttribute("aria-expanded", "false");
        arrow.textContent = "▾";
        const menu = document.createElement("div");
        menu.className = "split-menu";
        menu.hidden = true;
        menu.innerHTML = `<button type="button" data-fresh="1">Reload from source</button><button type="button" data-fresh="0">Show the saved read</button>`;
        split.append(arrow, menu);
        arrow.addEventListener("click", () => {
          const open = menu.hidden;
          menu.hidden = !open;
          arrow.setAttribute("aria-expanded", open ? "true" : "false");
        });
        menu.addEventListener("click", (event) => {
          const choice = event.target.closest("button");
          if (!choice) return;
          menu.hidden = true;
          const loader = refreshLoaders[refresh.id];
          if (choice.dataset.fresh === "1") loader();
          else {
            const saved = {
              "refresh-gate": () => loadGate(false),
              "refresh-scan": () => loadScan(false),
              "refresh-direction": () => loadDirection(false),
              "refresh-premarket": () => loadPremarket(false),
              "refresh-profile": () => loadProfile(false),
              "refresh-range": () => loadRange(false),
              "refresh-patterns": () => loadPatterns(false),
              "refresh-morning": () => loadMorning(false),
              "refresh-sectors": () => loadSectors(false),
              "refresh-growth": () => loadGrowth(false),
              "refresh-sar": () => loadSar(false),
            };
            saved[refresh.id]?.();
          }
          toast(choice.dataset.fresh === "1" ? "Reloading from source" : "Showing the saved read");
        });
      }
      const kebab = document.createElement("div");
      kebab.className = "kebab";
      kebab.innerHTML = `<button type="button" aria-label="More actions" aria-expanded="false"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button><div class="kebab-menu" hidden><button type="button" data-act="watch">Add to watchlist</button><button type="button" data-act="copy">Copy the board name</button></div>`;
      head.appendChild(kebab);
      const kebabButton = kebab.querySelector("button");
      const kebabMenu = kebab.querySelector(".kebab-menu");
      kebabButton.addEventListener("click", () => {
        const open = kebabMenu.hidden;
        kebabMenu.hidden = !open;
        kebabButton.setAttribute("aria-expanded", open ? "true" : "false");
      });
      kebabMenu.addEventListener("click", (event) => {
        const choice = event.target.closest("button");
        if (!choice) return;
        kebabMenu.hidden = true;
        if (choice.dataset.act === "watch") document.querySelector("#watch-add").click();
        if (choice.dataset.act === "copy") {
          const name = board.querySelector(".name")?.textContent || "Research desk";
          navigator.clipboard?.writeText(name).then(() => toast("Board name copied")).catch(() => toast(name));
        }
      });
      board.classList.remove("stagger");
      void board.offsetWidth;
      board.classList.add("stagger");
    }
    function paintCrumbs(boardId, symbol) {
      const crumbBoard = document.querySelector("#crumb-board");
      const label = symbol || boardNames[boardId] || "Research gate";
      if (crumbBoard) crumbBoard.textContent = label;
    }

    function tickerItem(item) {
      const change = item.changePercent;
      const tone = change > 0 ? "up-text" : change < 0 ? "down-text" : "";
      const level = item.level == null ? "" : `<span>${num(item.level)}</span>`;
      const points = item.change == null ? "" : `<span class="${tone}">${signed(item.change)}</span>`;
      const stamp = item.asOf ? `<span>${escapeHtml(item.asOf)}</span>` : "";
      return `<span class="tick"><b>${escapeHtml(item.label)}</b>${level}${points}<span class="${tone}">${signed(change)}%</span>${stamp}</span>`;
    }
    function paintTicker(rows) {
      const track = document.querySelector("#ticker");
      const visible = typeof window.deskTickerFilter === "function" ? window.deskTickerFilter(rows) : rows;
      if (!visible.length) {
        track.innerHTML = `<span class="tick">Market ticker unavailable</span>`;
        return;
      }
      const html = visible.map(tickerItem).join("");
      track.innerHTML = html + html;
    }
    fetch("/api/ticker").then((response) => response.json()).then((report) => {
      window.deskTickerRows = report.rows || [];
      paintTicker((report.rows || []).filter((row) => row.ok));
      const status = document.querySelector("#data-status");
      if (status) status.textContent = report.asOf ? `Ticker as of ${report.asOf}. ${report.delay || ""}` : (report.delay || "Ticker loaded.");
    }).catch(() => {
      document.querySelector("#ticker").innerHTML = `<span class="tick">Market ticker unavailable</span>`;
      const status = document.querySelector("#data-status");
      if (status) status.textContent = "The market ticker did not load.";
    });

    function cellValue(cell) {
      const text = (cell?.innerText || "").trim().replace(/,/g, "");
      const numeric = Number(text.replace(/%$/, ""));
      return Number.isFinite(numeric) && text !== "" && text !== "—" ? numeric : text.toUpperCase();
    }
    board.addEventListener("click", (event) => {
      const th = event.target.closest("th");
      if (!th) return;
      const table = th.closest("table");
      const body = table?.tBodies[0];
      if (!body) return;
      const index = [...th.parentNode.children].indexOf(th);
      const next = th.dataset.sort === "asc" ? "desc" : "asc";
      [...table.querySelectorAll("th")].forEach((header) => { delete header.dataset.sort; });
      th.dataset.sort = next;
      const rows = [...body.rows];
      rows.sort((left, right) => {
        const a = cellValue(left.cells[index]);
        const b = cellValue(right.cells[index]);
        if (a === b) return 0;
        const order = a > b ? 1 : -1;
        return next === "asc" ? order : -order;
      });
      rows.forEach((row) => body.appendChild(row));
      table.dispatchEvent(new Event("desk-sorted"));
    });

    const boardWatch = new MutationObserver(() => {
      const hint = board.querySelector(":scope > .hint");
      const loading = Boolean(hint && /^(Loading|Building|Reading|Ranking)\b/i.test(hint.textContent || "") && !board.querySelector("table, .head"));
      const skeleton = board.querySelector(":scope > .skeleton");
      if (loading && !skeleton) {
        board.insertAdjacentHTML("afterbegin", `<div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>`);
      } else if (!loading && skeleton && board.children.length > 1) {
        skeleton.remove();
      }
      const price = board.querySelector(".price");
      if (price && !price.dataset.flashed) {
        price.dataset.flashed = "1";
        price.classList.add(price.querySelector(".down-text") ? "flash-down" : "flash-up");
      }
      if (typeof enhanceBoard === "function") enhanceBoard();
    });
    boardWatch.observe(board, { childList: true, subtree: true });
    const alarmSeen = new Set();
    let alarmArmed = false;
    let alarmPrimed = false;
    function alarmKey(row) {
      return `${row.sessionDate || ""}:${row.symbol}:${row.side}`;
    }
    function playAlarm() {
      const context = new AudioContext();
      const beep = (frequency, start) => {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, context.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + start + 0.28);
        osc.connect(gain);
        gain.connect(context.destination);
        osc.start(context.currentTime + start);
        osc.stop(context.currentTime + start + 0.3);
      };
      beep(880, 0);
      beep(1174, 0.32);
    }
    function paintReversal(report) {
      const strip = document.querySelector("#alarm-strip");
      strip.querySelectorAll(".alarm-card").forEach((card) => card.remove());
      const fresh = [];
      for (const row of report.indexes || []) {
        const card = document.createElement("div");
        card.className = `alarm-card ${row.side === "up" || row.side === "down" ? row.side : ""}`;
        const state = row.side === "up" ? "Up reversal" : row.side === "down" ? "Down reversal" : "No reversal";
        card.innerHTML = `<span>${escapeHtml(row.name)}</span><b>${escapeHtml(state)} · ${num(row.price)}</b><span>${escapeHtml(row.expiryNote || "")}</span>`;
        strip.appendChild(card);
        if (row.side === "up" || row.side === "down") {
          const key = alarmKey(row);
          if (alarmPrimed && !alarmSeen.has(key)) fresh.push(row);
          alarmSeen.add(key);
        }
      }
      alarmPrimed = true;
      const status = document.querySelector("#alarm-status");
      status.textContent = report.asOf ? `As of ${report.asOf}. ${report.note || ""}` : (report.note || "");
      if (!alarmArmed || fresh.length === 0) return;
      const text = fresh.map((row) => `${row.name} ${row.side === "up" ? "up" : "down"} reversal. ${row.expiryNote}`).join(" ");
      const banner = document.querySelector("#alarm-banner");
      banner.textContent = text;
      banner.classList.add("show");
      playAlarm();
      if (Notification.permission === "granted") new Notification("Index reversal", { body: text });
    }
    async function loadReversal() {
      try {
        const response = await fetch("/api/reversal", { signal: AbortSignal.timeout(20000) });
        const report = await response.json();
        if (report?.ok) paintReversal(report);
      } catch {
        document.querySelector("#alarm-status").textContent = "The reversal read did not load.";
      }
    }
    document.querySelector("#alarm-enable").addEventListener("click", () => {
      alarmArmed = true;
      document.querySelector("#alarm-enable").textContent = "Reversal alarm on";
      playAlarm();
      const active = [...document.querySelectorAll(".alarm-card.up, .alarm-card.down")].map((card) => card.innerText.replace(/\s+/g, " ").trim());
      if (active.length > 0) {
        const banner = document.querySelector("#alarm-banner");
        banner.textContent = active.join(" · ");
        banner.classList.add("show");
      }
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
      loadReversal();
    });
    loadReversal();
    setInterval(loadReversal, 60000);
    loadSarHour();
    setInterval(loadSarHour, 180000);
    window.deskApp = {
      board,
      boardNames,
      num,
      signed,
      rupees,
      escapeHtml,
      changeClass,
      loadSymbol,
      loadGate,
      loadScan,
      loadMorning,
      loadDirection,
      loadPremarket,
      loadRange,
      loadPatterns,
      loadProfile,
      loadSectors,
      loadGrowth,
      loadSar,
      markNav,
      paintCrumbs,
      toast,
      wireSymbols,
      paintTicker,
      getWatchlist: () => watchlist.slice(),
      setWatchlist: (names) => {
        watchlist = names.map((name) => String(name).toUpperCase()).slice(0, 16);
        saveWatchlist();
        renderWatchlist();
      },
      payloads: () => ({
        scan: scanPayload,
        morning: morningPayload,
        direction: directionPayload,
        premarket: premarketPayload,
        range: rangePayload,
        patterns: patternPayload,
        profile: profilePayload,
        sectors: sectorPayload,
        growth: growthPayload,
        sar: sarPayload,
      }),
    };
    queueMicrotask(() => {
      if (!window.deskWorkspaceReady) loadGate(false);
    });
