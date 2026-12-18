# NSE F&O research

This agent writes a short research note for an NSE futures and options underlying.

It does three things:

- It reads delayed prices for the underlying and computes the trend.
- It computes SMA20, SMA50, RSI14, recent returns, realized volatility, and ranges.
- It loads published quarterly EPS and the next earnings date for a stock.

Prices come from Yahoo Finance. Open interest for the nearest expiry comes from the NSE option-chain page when you load a symbol. Futures basis, lot size, and the F&O ban list are outside this feed.

Supported index names: `NIFTY`, `BANKNIFTY`, `FINNIFTY`, `MIDCPNIFTY`, `INDIAVIX`. Stocks use the NSE ticker, such as `RELIANCE`.

## Get started

1. Open a terminal in this folder.
2. Run `npm run desk`.
3. Open http://127.0.0.1:4173.
4. Load a symbol. The board shows the quote, the 10-minute volume decision, a Stage 2 screen, NSE open interest, results, Moneycontrol headlines, bulk deals, and large deals from the last 5 days. A very high 10-minute candle is at least six times the rest of that session. Buy or sell needs a later close beyond that candle and futures open interest that rose with it. The candle close chooses the side.
5. The desk opens on **Research gate**. Scroll to **MCX · crude oil, natural gas, gold**, or choose **MCX** in the left column. The first lists are the top 5 names closest to the 52-week high with the last futures session up, the top 5 at that high with futures down, and the same split for the 52-week low. Futures up is a higher close. Futures down is a lower close. Below that are the top 3 new shorts and the top 3 new longs. A name needs that reading on at least two sessions. **Direction** is the full futures list. A new short is a lower close with open interest up. A new long is a higher close with open interest up. Choose **Morning** for the 08:45 IST weekday brief. Its market row includes Gift Nifty, the latest NSE IX Nifty futures print, and the day levels from the previous Nifty cash session. It ranks up to three F&O names in each sector from the previous session, with the last three daily moves, NSE bulk and block deals, and headlines from Economic Times, Moneycontrol, Business Standard, and Mint. **Strength** reads Nifty 50 and Nifty Bank in 30-minute steps: Fell is the points from yesterday's close down to the low, and Regained is how many of those points the last price has taken back. **Signal** joins the profile, the latest futures open interest, and RSI(14): Buy or Sell needs all three on the same side, otherwise it is Watch, with entry and book on the value edges and the week level at yesterday's value. **Levels** reads the nearest option chain for Nifty, Bank Nifty, and every equity F&O name. The buy level is the heaviest put open interest within 5% under the price. The short level is the heaviest call open interest within 5% above the price. Sell the put when the price is within 2.5% of the buy level and that wall is the closer one. The breakeven is the strike minus the put premium. Sell the call is the mirror at the short level. Between means both walls are farther than 2.5%. Sensex options trade on the BSE, so the index row is Nifty. **Profile** runs at 15:35 IST on weekdays, after the cash session. Brackets are 30 minutes from 09:15. The point of control is the price with the most brackets, and value is the 70% around it. Below value with the close still outside yesterday's value is accepted lower. Above value with the close still outside yesterday's value is accepted higher. A move that opens outside yesterday's value and closes back inside it is a failed auction. **ORB** runs at 09:26 IST on weekdays, after the first 10 minutes. The opening range is the 09:15 bar. A breakout is a 09:20 close above that high, and a breakdown is a 09:20 close below that low, only when that bar's volume is at least twice its usual size. Clearing yesterday's high or low adds score. **Premarket** is the 09:10 IST auction. Each name shows its F&O sector. An ex-action name is compared with the exchange base price. A buy there has today's bid and ask above the previous close, with more shares on the bid. A sell has both below that close, with more shares on the ask. **F&O scan** is the open-interest list. **52-week** repeats those top 5 lists, then the 52-week high and the 52-week low for every F&O name. **Danger**, also on the research gate, lists names in the upper part of an older one-day fall. While the session is open, check the ceiling, the halfway price, and the floor. Replayed means the last session already traded to that floor. A date shared by 12 or more names is marked market-wide. **Patterns** traces five chart patterns across the F&O book, ranked by the published share of trades that moved at least 5% in the breakout direction: cup with handle, inverse head and shoulders, Eve and Eve double bottom, head and shoulders, and Eve and Eve double top. A name is confirmed when that close printed in the last 15 sessions, or forming when the last close is still within 4% of the trigger. Each listed name has a daily chart with the pattern drawn and the trigger as a dashed line. The rates are US equity studies. A Buy is a confirmed upward pattern whose last futures session is new longs. A Sell is a confirmed downward pattern whose last futures session is new shorts. Every other pair is stand aside. **Growth** lists 50 non-F&O names from NSE and BSE. Each has a market cap of at least ₹10,000 crore and a 3-month average volume of at least 2 lakh shares. The rank uses the eight Stage 2 rules, the 12-month return versus the Nifty, distance from the 52-week high, recent volume, and the earnings checks. **Sectors** ranks every F&O sector against the Nifty 50. Leading is ahead on the quarter and the week. Improving is behind on the quarter and ahead on the week. Weakening is ahead on the quarter and behind on the week. Lagging is behind on both. The page lists every F&O name with the day, week, month, and quarter move. The label is research, not an order. **Stops** watches open Alice Blue positions and keeps a stop on each one while the trade is open. It does not open a trade. A long gets a sell stop. A short gets a buy stop. The stop only tightens. Save the app code and API secret in the desk, set the Alice Blue app redirect to `http://127.0.0.1:4173/api/alice/callback`, then sign in. The desk sends an order only after Arm and Send are both on. Credentials stay in `desk/.cache` on this machine.
6. Choose **Write the note** for the agent's written research. That step needs `npx --yes "@grok/agent-sdk@0.6.0" login`.

Stop an old desk with Ctrl+C before you start it again. `npm run desk` must run inside this folder, not in your home directory.

The desk listens on `127.0.0.1:4173` and starts the agent on `127.0.0.1:3921` when it is not already running. Set `DESK_PORT`, `AGENT_PORT`, or `AGENT_URL` to use other addresses.

The generic playground is still available:

1. Run `npx --yes "@grok/agent-sdk@0.6.0" login` if you are not signed in to Cursor.
2. Run `npx --yes "@grok/agent-sdk@0.6.0" dev`.
3. Open the playground URL the command prints.

Other prompts:

- `What is the trend in NIFTY and BANKNIFTY?`
- `Write a research note for HDFCBANK.`
- `How do the last four TCS results sit against the price trend?`

## Check the project

```bash
npx --yes "@grok/agent-sdk@0.6.0" validate --dir .
npx tsc --noEmit -p .
npx --yes "@grok/agent-sdk@0.6.0" tool call market_technicals --input '{"symbol":"NIFTY"}'
npx --yes "@grok/agent-sdk@0.6.0" eval --dir .
```

`eval` and `dev` need a Cursor credential. `validate` and `tool call` do not.

## Deploy

Deploy from your own terminal so the alias token is not printed into a shared log. See the Agent SDK deploy guide. Set egress to `query1.finance.yahoo.com` and `fc.yahoo.com` (already declared on the agent).
