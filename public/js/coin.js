// A coin: header (who it is, market cap, price, liquidity, the swap button), chart, and the Transactions / Top traders /
// Holders pane on the left; the info panel on the right (its own tab on narrow screens). From 1100 px the page is the
// window's height and the pane and the panel scroll inside themselves. Each number is shown in one place only. Every
// figure comes from /api/coin, /candles, /trades, /traders, /holders, /meta and /health.
import { site, api, $, $$, el, avatar, ring, price, usd, count, pct, amount, sol, when, ago, age, every, icon, brand, solMark, short, symbolOf, nameOf, onCurve,
  serverNow, WINS, WIN_LABEL, WIN_SEC, copyBtn, copyText, starBtn, recent, ROLE, signedBy, fieldsHash, sha256Hex, b64decode, ed25519Verify } from "./common.js";
import { candleChart, RES } from "./chart.js";
import { swapPanel } from "./swap-panel.js";

// the bar a coin clears to be on Trending, as in src/rules.js (test/site.test.mjs keeps the two in step)
const BAR = { liqSol: 1, trades: 20, buys: 5 };
const solscan = (kind, id) => `https://solscan.io/${kind}/${id}`;
const narrow = matchMedia("(max-width: 1099px)");
const child = (signal) => { const c = new AbortController(); signal.addEventListener("abort", () => c.abort(), { once: true }); return c; };
/** A share of supply: 12.8%, 0.42%, <0.01%. */
const share = (p) => (p >= 1 ? p.toFixed(1) + "%" : p >= 0.01 ? p.toFixed(2) + "%" : p > 0 ? "<0.01%" : "0%");
const LINK = { website: ["Website", () => icon("globe", 16)], x: ["X", () => brand("x", 14)], twitter: ["X", () => brand("x", 14)],
  telegram: ["Telegram", () => brand("telegram", 15)], discord: ["Discord", () => brand("discord", 16)] };
const holdWhy = (e) => (e.status === 503 ? e.message : e.status === 429 ? "Too many requests from this connection. Wait a minute."
  : e.status === 502 ? "Couldn't read holders from the chain just now." : e.message);

export async function mount(root, { mint, signal, close }) {
  document.title = `Coin · ${site.name}`;
  root.replaceChildren(el("div", { class: "coin", "aria-busy": "true" },
    el("div", { class: "c-main" },
      el("div", { class: "c-head" }, el("div", { class: "ch-av" }, el("span", { class: "av fb c-sk" })), el("div", { class: "c-id" }, el("i", { class: "sk-bar" }))),
      el("div", { class: "chart" })),
    el("aside", { class: "c-info" })));
  // keep asking until the coin answers: a 404 is a coin that hasn't traded yet, which opens by itself when it does
  const poll = child(signal);
  const first = await new Promise((done) => {
    let shown = "";
    every(5000, async () => {
      try { const d = await api(`/api/coin/${mint}`); poll.abort(); done(d); }
      catch (e) {
        if (signal.aborted) return;
        const s = e.status === 404 ? "404" : "err " + e.message;
        if (s !== shown) { shown = s; root.replaceChildren(e.status === 404 ? notSeen(mint) : failed(e)); }
      }
    }, poll.signal);
  });
  if (!signal.aborted) draw(root, mint, first, signal, close);
}

function notSeen(mint) {
  document.title = `Not seen yet · ${site.name}`;
  return el("section", { class: "not-seen" },
    el("h1", { text: `${site.name} hasn't seen this coin trade yet.` }),
    el("p", { text: `Every pump.fun and PumpSwap coin is listed from its first trade. ${short(mint, 6)} hasn't traded since the indexer started, or it trades somewhere ${site.name} doesn't read. This page opens by itself when it does.` }),
    el("div", { class: "row" },
      el("a", { class: "btn ghost", href: "/app", html: icon("back", 16) + "Screener" }),
      el("a", { class: "btn ghost", href: solscan("token", mint), target: "_blank", rel: "noopener", html: "Solscan" + icon("ext", 14) })));
}
const failed = (e) => el("section", { class: "not-seen" }, el("h1", { text: "Couldn't load this coin." }), el("p", { text: `${e.message} Trying again every 5 seconds.` }));

/** "···": the page's secondary links. Copying the page link closes the menu and the button itself shows the check. */
function moreMenu(copies, links, signal) {
  const btn = el("button", { class: "icon-btn", type: "button", "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "More links", title: "More links", html: icon("more", 18) });
  const items = [...copies.map(([t, text]) => el("button", { type: "button", role: "menuitem", tabindex: "-1", onclick: () => copy(text), html: `<span>${t}</span>${icon("copy", 14)}` })), ...links.map(([t, href]) => el("a", { role: "menuitem", tabindex: "-1", href, target: "_blank", rel: "noopener", html: `<span>${t}</span>${icon("ext", 14)}` }))];
  const menu = el("div", { class: "pop menu", role: "menu", "aria-label": "More links", hidden: true }, items);
  const wrap = el("div", { class: "dd c-more" }, btn, menu);
  const open = () => { menu.hidden = false; btn.setAttribute("aria-expanded", "true"); items[0].focus(); };
  const close = (focus) => { if (menu.hidden) return; menu.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus(); };
  btn.addEventListener("click", () => (menu.hidden ? open() : close()));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
  menu.addEventListener("keydown", (e) => {
    const i = items.indexOf(document.activeElement), n = items.length;
    const to = { ArrowDown: (i + 1) % n, ArrowUp: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (to != null) { e.preventDefault(); items[to].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === "Tab") close();
  });
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) close(); });
  async function copy(text) {
    const ok = typeof text === "function" ? await text() : await copyText(text);
    close(true);
    btn.innerHTML = icon(ok ? "check" : "x", 18, 2);
    btn.classList.add(ok ? "ok" : "bad");
    btn.title = ok ? "Copied" : "Your browser blocked copying.";
    clearTimeout(btn.t);
    btn.t = setTimeout(() => { btn.innerHTML = icon("more", 18); btn.classList.remove("ok", "bad"); btn.title = "More links"; }, 1500);
  }
  document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) close(); }, { signal });
  return wrap;
}

function draw(root, mint, first, signal, close) {
  let { coin, profile, flags, source } = first;
  recent.add(coin);
  let tab = narrow.matches ? "info" : "txns", win = "h1", mode = "price", unit = "usd", devMarks = true;
  let maker = null, side = "", minUsd = null, devOnly = false, chart = null, res = "1m";
  let meta = null, metaAt = 0; // the creator's own description and links: unsigned, outranked by a signed profile
  const sym = () => symbolOf(coin);
  const solUsd = () => (coin.priceSol ? coin.priceUsd / coin.priceSol : null);
  const pumpCoin = coin.source === "pump" || mint.endsWith("pump");

  // ---------- header: who it is, the three numbers a trade starts from, and the one action ----------
  const avBox = el("div", { class: "ch-av" }, avatar(coin));
  const h1 = el("h1"), nm = el("span", { class: "nm" }), venueEl = el("span"), ageEl = el("span", { class: "age", hidden: true }), linksEl = el("span", { class: "links" });
  if (coin.createdAt) ageEl.append("Created ", ago(coin.createdAt, " ago"));
  else if (coin.firstSeen) {
    const a = ago(coin.firstSeen, " ago");
    a.removeAttribute("title");
    ageEl.append("First seen ", a);
    ageEl.title = `${site.name} first saw this coin trade on ${when(coin.firstSeen)}. It was created before that.`;
  }
  ageEl.hidden = !ageEl.firstChild;
  const fig = (label, cls) => { const v = el("dd"); return [el("div", { class: cls }, el("dt", { class: "lbl", text: label }), v), v]; };
  const [fMc, vMc] = fig("Market cap", "f-mc"), [fPx, vPx] = fig("Price"), [fLiq, vLiq] = fig("Liquidity");
  // The chart as a picture for posting: what is on screen, under the coin's name, price and market cap.
  async function chartImage() {
    const shot = chart?.shot();
    if (!shot) return false;
    const k = shot.width / chartBox.clientWidth || 1, pad = 24 * k, top = 76 * k, foot = 44 * k, css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim();
    const c = Object.assign(document.createElement("canvas"), { width: shot.width + pad * 2, height: shot.height + top + foot }), g = c.getContext("2d");
    const font = (w, px) => { g.font = `${w} ${px * k}px "Host Grotesk", system-ui, sans-serif`; };
    g.fillStyle = v("--bg");
    g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = "middle";
    font(700, 26); g.fillStyle = v("--text");
    const name = [...sym()].slice(0, 24).join("");
    g.fillText(name, pad, top / 2);
    const x = pad + g.measureText(name).width + 14 * k;
    font(500, 16); g.fillStyle = v("--muted");
    if (coin.mcapUsd) g.fillText(usd(coin.mcapUsd) + " market cap", x, top / 2 + 2 * k);
    const w = coin.change?.h24 != null ? "h24" : "h1", [t, cls] = pct(coin.change?.[w]);
    g.textAlign = "right";
    let r = c.width - pad;
    if (t) { font(600, 18); g.fillStyle = v(cls === "up" ? "--up" : cls === "down" ? "--down" : "--muted"); const s = `${t} ${WIN_LABEL[w]}`; g.fillText(s, r, top / 2 + k); r -= g.measureText(s).width + 14 * k; }
    font(650, 22); g.fillStyle = v("--text");
    g.fillText(price(coin.priceUsd) || "", r, top / 2);
    g.drawImage(shot, pad, top);
    font(500, 14); g.fillStyle = v("--muted");
    g.fillText(new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }), c.width - pad, c.height - foot / 2);
    g.textAlign = "left";
    g.fillText(`${location.host}/t/${mint}`, pad, c.height - foot / 2);
    const blob = new Promise((done) => c.toBlob(done, "image/png"));
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); return true; } // a promise keeps the click's permission in Safari
    catch { // no image clipboard here: save the file instead
      const a = el("a", { href: URL.createObjectURL(await blob), download: `${name}-chart.png` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      return true;
    }
  }
  const more = moreMenu([["Copy chart image", chartImage], ["Copy page link", location.origin + "/t/" + mint],
    ["Copy chart embed", `<iframe src="${location.origin}/embed/${mint}" width="100%" height="420" style="border:0" title="Live price chart"></iframe>`]], [["Solscan", solscan("token", mint)], pumpCoin ? ["pump.fun", `https://pump.fun/coin/${mint}`] : null,
    ["Search on X", `https://x.com/search?q=${mint}&f=live`]].filter(Boolean), signal);
  const head = el("header", { class: "c-head" }, avBox,
    el("div", { class: "c-id" }, el("div", { class: "c-nm" }, h1, nm),
      el("div", { class: "meta" }, venueEl, ageEl, copyBtn(mint, "Copy contract address", "ca", 13, [short(mint, 4)]), linksEl)),
    el("dl", { class: "c-figs" }, fMc, fPx, fLiq),
    el("div", { class: "c-acts" },
      el("button", { class: "icon-btn rail-show", type: "button", "aria-label": "Show the list", title: "Show the list  [", html: icon("panel", 18), onclick: () => dispatchEvent(new Event("opendex:rail")) }),
      starBtn(mint, signal), more,
      close ? el("button", { class: "icon-btn c-close", type: "button", "aria-label": "Close this coin", title: "Back to the list  Esc", html: icon("x", 18), onclick: close }) : null,
      site.swap.enabled // the panel is beside the chart on wide screens, so its button shows only where the panel is a tab away
        ? el("button", { class: "btn c-swap in", type: "button", html: icon("swap", 16) + "Swap", onclick: () => { setTab("info"); $("#swap").scrollIntoView({ block: "center" }); } })
        : el("a", { class: "btn c-swap", href: `https://jup.ag/swap/SOL-${mint}`, target: "_blank", rel: "noopener", title: "Swap on Jupiter", html: icon("swap", 16) },
          el("span", { class: "l", text: "Swap on Jupiter" }), el("span", { class: "s", text: "Swap" }))));
  const fakeEl = el("p", { class: "c-fake", role: "note", hidden: true }); // the fake-coin rules this coin trips, above the fold

  // ---------- chart and its tools ----------
  const seg = (label, items, cur, on, cls = "seg") => {
    const g = el("div", { class: cls, role: "group", "aria-label": label },
      items.map(([v, t]) => el("button", { type: "button", "data-v": v, "aria-pressed": String(v === cur), text: t })));
    g.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.getAttribute("aria-pressed") === "true") return;
      $$("button", g).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      on(b.dataset.v);
    });
    return g;
  };
  const legend = el("span", { class: "legend", "aria-hidden": "true" });
  const devTgl = el("button", { class: "tgl", type: "button", "aria-pressed": "true", title: "Mark the creator's trades on the chart" }, el("i"),
    el("span", { class: "l", text: "Dev trades" }), el("span", { class: "s", text: "Dev" }));
  devTgl.addEventListener("click", () => { devMarks = !devMarks; devTgl.setAttribute("aria-pressed", String(devMarks)); marks(); });
  const unitSeg = seg("Currency", [["usd", "USD"], ["sol", "SOL"]], unit, (v) => { unit = v; chart?.rescale(); });
  const tools = el("div", { class: "c-tools" },
    seg("Candle size", RES.map((r) => [r, r]), res, (v) => { res = v; chart?.setRes(v); }),
    el("span", { class: "sep" }),
    seg("Chart shows", [["price", "Price"], ["mcap", "MCap"]], mode, (v) => { mode = v; chart?.rescale(); }),
    unitSeg, el("span", { class: "sep" }), devTgl);
  const chartBox = el("section", { class: "chart", "aria-label": "Price chart" });
  const view = () => {
    const s = unit === "sol" && solUsd() ? 1 / solUsd() : 1, m = mode === "mcap" && coin.priceUsd ? coin.mcapUsd / coin.priceUsd : 1;
    return { k: s * m, volK: s, fmt: mode === "mcap" ? (unit === "sol" ? amount : usd) : (n) => price(n, ""), volFmt: unit === "sol" ? (n) => sol(n) + " SOL" : usd };
  };
  // the legend sits over the chart's top left and shows only under the pointer: at rest it would repeat the header's price
  candleChart(chartBox, { mint, res: "1m", signal, view, legend }).then((c) => {
    chart = c;
    if (!c) return;
    chartBox.append(legend);
    if (unit !== "usd" || mode !== "price") c.rescale(); // buttons pressed while the first candles were loading
    if (res !== "1m") c.setRes(res);
    marks();
  });

  // ---------- tabs ----------
  const TABS = [["info", "Info", "Info"], ["txns", "Transactions", "Txns"], ["traders", "Top traders", "Traders"], ["holders", "Holders", "Holders"]];
  const tabBtns = TABS.map(([k, long, s]) => el("button", { type: "button", role: "tab", id: "tab-" + k, "data-tab": k, "aria-controls": "panel-" + k },
    el("span", { class: "l", text: long }), el("span", { class: "s", text: s })));
  const tablist = el("div", { role: "tablist", "aria-label": "Coin details" }, tabBtns);
  const tabTools = el("div", { class: "tools" });
  const panels = Object.fromEntries(["txns", "traders", "holders"].map((k) => [k, el("div", { role: "tabpanel", id: "panel-" + k, "aria-labelledby": "tab-" + k, hidden: true })]));
  const info = el("aside", { class: "c-info", id: "panel-info", "aria-label": "Coin info" });

  const page = el("div", { class: "coin" },
    el("div", { class: "c-main" }, head, fakeEl, tools, chartBox,
      el("div", { class: "c-pane" }, el("div", { class: "c-tabs" }, tablist, tabTools), el("div", { class: "c-panels" }, Object.values(panels)))),
    info);
  root.replaceChildren(page);

  let tabCtl = null;
  function setTab(k, focus) {
    tab = k;
    page.dataset.tab = k;
    tabBtns.forEach((b) => {
      const on = b.dataset.tab === k;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    for (const [n, p] of Object.entries(panels)) p.hidden = n !== k;
    drawTools();
    tabCtl?.abort();
    tabCtl = child(signal);
    if (k === "traders") every(10000, loadTraders, tabCtl.signal);
    if (k === "holders") every(60000, loadHolders, tabCtl.signal);
  }
  tablist.addEventListener("click", (e) => { const b = e.target.closest("[role=tab]"); if (b && b.dataset.tab !== tab) setTab(b.dataset.tab); });
  tablist.addEventListener("keydown", (e) => {
    const vis = tabBtns.filter((b) => b.offsetParent !== null); // the Info tab only shows on narrow screens
    const i = vis.indexOf(document.activeElement);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: vis.length - 1 }[e.key];
    if (to == null || i < 0) return;
    e.preventDefault();
    setTab(vis[(to + vis.length) % vis.length].dataset.tab, true);
  });
  narrow.addEventListener("change", () => { if (!narrow.matches && tab === "info") setTab("txns"); }, { signal });

  // ---------- transactions ----------
  const pausedEl = el("span", { class: "paused", role: "status", html: icon("pause", 13) }, "Paused");
  const sideSeg = seg("Trade type", [["", "All"], ["buy", "Buys"], ["sell", "Sells"]], "", (v) => { side = v; drawTrades(); }, "seg up-dn");
  const minIn = el("input", { class: "input", inputmode: "decimal", placeholder: "Min USD", "aria-label": "Smallest trade to show, in USD", autocomplete: "off" });
  minIn.addEventListener("input", () => { const v = parseFloat(minIn.value.replace(/[$,\s]/g, "")); minUsd = v > 0 ? v : null; drawTrades(); });
  const devOnlyTgl = el("button", { class: "tgl", type: "button", "aria-pressed": "false", title: "Show only the creator's trades" }, el("i"), "Dev only");
  devOnlyTgl.addEventListener("click", () => { devOnly = !devOnly; devOnlyTgl.setAttribute("aria-pressed", String(devOnly)); drawTrades(); });
  function drawTools() {
    const chip = maker ? el("span", { class: "chip" }, "Maker ", el("b", { text: short(maker, 4), title: maker }),
      el("button", { type: "button", "aria-label": "Show every maker", title: "Show every maker", html: icon("x", 14), onclick: () => setMaker(null) })) : null;
    tabTools.replaceChildren(...(tab === "txns" ? [pausedEl, chip, devOnlyTgl, sideSeg, el("label", { class: "min" }, minIn)].filter(Boolean) : []));
  }
  function setMaker(w) {
    maker = w;
    drawTools();
    drawTrades();
    marks();
    if (w && tab !== "txns") setTab("txns");
  }

  const tbody = el("tbody");
  const head8 = [["Date", "t-date l"], ["Type", "t-type l"], ["USD", "t-usd"], [sym(), "t-tok c-hide"], ["SOL", "t-sol"], ["Price", "t-price c-hide"], ["Maker", "t-maker"], ["Txn", "t-txn"]];
  panels.txns.append(el("table", { class: "dt" }, el("caption", { class: "sr", text: "Recent trades" }),
    el("thead", {}, el("tr", {}, head8.map(([t, c]) => el("th", { scope: "col", class: c, title: t === sym() ? t : null, text: t })))), tbody));
  let trades = [], shownTrades = null, tradesPaused = false, tradesWaiting = false;
  const rowsBySig = new Map();
  const usdOf = (t) => (t.sol != null && solUsd() ? t.sol * solUsd() : t.tokens * t.priceUsd); // a pool against USDC moves no SOL
  const who = (w, dev, title) => el("button", { type: "button", class: "who", title }, short(w, 4), dev ? el("span", { class: "dev", text: "DEV" }) : null);
  function tradeRow(t) {
    const buy = t.side === "buy", cls = buy ? "up" : "down", w = who(t.user, t.dev, `Show only this wallet's trades\n${t.user}`);
    w.addEventListener("click", () => setMaker(t.user));
    return el("tr", {},
      el("td", { class: "l" }, ago(t.t)),
      el("td", { class: "l " + cls, text: buy ? "Buy" : "Sell" }),
      el("td", { class: cls, text: usd(usdOf(t)) }),
      el("td", { class: "c-hide", text: amount(t.tokens) }),
      el("td", { text: sol(t.sol) || "–" }),
      el("td", { class: "c-hide", text: price(t.priceUsd) }),
      el("td", {}, w),
      el("td", {}, el("a", { class: "tx", href: solscan("tx", t.sig), target: "_blank", rel: "noopener", title: "View on Solscan", "aria-label": "View transaction on Solscan", html: icon("ext", 14) })));
  }
  function drawTrades() {
    if (shownTrades === null) return;
    // one transaction can hold two trades (a bot's buy and sell), so a row's key is its signature and its place in it
    const seen = new Map(), keys = shownTrades.map((t) => { const i = seen.get(t.sig) || 0; seen.set(t.sig, i + 1); return i ? `${t.sig}#${i}` : t.sig; });
    const list = shownTrades.map((t, i) => [keys[i], t]).filter(([, t]) => (!maker || t.user === maker) && (!side || t.side === side) && (!devOnly || t.dev) && (minUsd == null || usdOf(t) >= minUsd));
    const fresh = rowsBySig.size > 0;
    const nodes = list.map(([k, t]) => {
      let n = rowsBySig.get(k);
      if (!n) { rowsBySig.set(k, (n = tradeRow(t))); if (fresh) n.classList.add("fresh"); }
      return n;
    });
    const keep = new Set(keys);
    for (const s of rowsBySig.keys()) if (!keep.has(s)) rowsBySig.delete(s);
    if (!list.length) {
      const why = shownTrades.length ? "No trades match these filters." : `No recent trades. ${site.name} keeps the last 50 trades of each coin that traded in the past hour.`;
      tbody.replaceChildren(el("tr", { class: "none" }, el("td", { colspan: 8, class: "l", text: why })));
      return;
    }
    for (const r of tbody.querySelectorAll(".none, .sk")) r.remove();
    nodes.forEach((n, i) => { if (tbody.children[i] !== n) tbody.insertBefore(n, tbody.children[i] || null); });
    while (tbody.children.length > nodes.length) tbody.lastElementChild.remove();
  }
  tbody.replaceChildren(...Array.from({ length: 8 }, () => el("tr", { class: "sk", "aria-hidden": "true" }, head8.map(([, c]) => el("td", { class: c.includes("c-hide") ? "c-hide" : null }, el("i"))))));
  // the list holds still under the pointer, as the screener does
  const hold = (on) => {
    if (tradesPaused === on) return;
    tradesPaused = on;
    pausedEl.classList.toggle("on", on);
    if (!on && tradesWaiting) { tradesWaiting = false; shownTrades = trades; drawTrades(); }
  };
  tbody.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && shownTrades) hold(true); });
  tbody.addEventListener("pointerleave", () => hold(false));
  every(3000, async () => {
    try { ({ trades } = await api(`/api/trades/${mint}`)); } catch { return; }
    if (signal.aborted) return;
    marks();
    if (tradesPaused) { tradesWaiting = true; return; }
    shownTrades = trades;
    drawTrades();
  }, signal);

  // chart markers: the creator's trades, and the trades of the maker picked in the table
  function marks() {
    chart?.setMarkers([
      ...(devMarks ? trades.filter((t) => t.dev).map((t) => ({ t: t.t, side: t.side, label: "Dev" })) : []),
      ...(maker ? trades.filter((t) => t.user === maker && !t.dev).map((t) => ({ t: t.t, side: t.side, label: "" })) : []),
    ]);
  }

  // ---------- top traders ----------
  async function loadTraders() {
    const p = panels.traders;
    try {
      const r = await api(`/api/traders/${mint}`);
      if (!r.traders.length) return p.replaceChildren(el("p", { class: "panel-note", text: `No wallet totals yet. They build up from the trades ${site.name} sees.` }));
      const cols = [["#", "t-rank l"], ["Wallet", "t-w l"], ["Bought", "t-b"], ["Sold", "t-b"], ["Net", "t-b"], ["Txns", "t-x c-hide"], ["Last trade", "t-last c-hide"], ["", "t-txn"]];
      p.replaceChildren(
        el("p", { class: "panel-note" }, "Totals since ", el("b", { text: when(r.since) }), ". Net is sold minus bought at today's SOL price: cash flow, not profit."),
        el("table", { class: "dt" }, el("caption", { class: "sr", text: "Top traders" }),
          el("thead", {}, el("tr", {}, cols.map(([t, c]) => el("th", { scope: "col", class: c, text: t })))),
          el("tbody", {}, r.traders.map((t, i) => {
            const w = who(t.wallet, t.dev, `Show this wallet's trades\n${t.wallet}`);
            w.addEventListener("click", () => setMaker(t.wallet));
            const net = t.netUsd, netCls = net > 0 ? "up" : net < 0 ? "down" : "";
            return el("tr", {},
              el("td", { class: "l muted", text: String(i + 1) }),
              el("td", { class: "l" }, w),
              el("td", { title: `${sol(t.boughtSol)} SOL for ${amount(t.tokensBought)} ${sym()}` }, usd(t.boughtUsd) || "–"),
              el("td", { title: `${sol(t.soldSol)} SOL for ${amount(t.tokensSold)} ${sym()}` }, usd(t.soldUsd) || "–"),
              el("td", { class: netCls, text: (net > 0 ? "+" : "") + usd(net) }),
              el("td", { class: "c-hide" }, el("span", { class: "up", text: count(t.buys) }), " / ", el("span", { class: "down", text: count(t.sells) })),
              el("td", { class: "c-hide" }, ago(t.lastT, " ago")),
              el("td", {}, el("a", { class: "tx", href: solscan("account", t.wallet), target: "_blank", rel: "noopener", title: "Wallet on Solscan", "aria-label": "Wallet on Solscan", html: icon("ext", 14) })));
          }))));
    } catch (e) {
      if (!$("table", p)) p.replaceChildren(el("p", { class: "panel-note", text: `Couldn't load top traders. ${e.message}` }));
    }
  }

  // ---------- holders: the 20 largest accounts, from RPC. Rate-limited, so read only when shown, and shared by the
  // Audit lines and the Holders tab ----------
  let holders = null, holdErr = null, holdP = null, holdAt = 0;
  const getHolders = () => {
    if (holdP && Date.now() - holdAt < 55000) return holdP;
    holdAt = Date.now();
    holdP = api(`/api/holders/${mint}`).then((r) => { holders = r; holdErr = null; paintHolders(); return r; }, (e) => { holdErr = e; paintHolders(); throw e; });
    return holdP;
  };
  async function loadHolders() {
    const p = panels.holders;
    if (!p.firstChild) p.append(el("p", { class: "panel-note", text: "Reading the largest holders from the chain." }));
    try {
      const r = await getHolders();
      const max = Math.max(...r.holders.map((h) => h.pct), 0.0001);
      const LAB = { curve: "Bonding curve", pool: "PumpSwap pool" };
      p.replaceChildren(
        // the top-10 sentence shows only where the Audit lines aren't on screen beside it
        el("p", { class: "panel-note" }, el("span", { class: "t10" }, "The top 10 hold ", el("b", { text: share(r.top10Pct) }), " of the supply, leaving out the bonding curve and pool. "),
          "The 20 largest accounts, read from the chain ", ago(r.at, " ago"), "."),
        el("table", { class: "dt" }, el("caption", { class: "sr", text: "Largest holders" }),
          el("thead", {}, el("tr", {}, [["#", "t-rank l"], ["Owner", "t-w l"], ["Amount", "t-amt"], ["Share", "t-share"], ["", "t-txn"]].map(([t, c]) => el("th", { scope: "col", class: c, text: t })))),
          el("tbody", {}, r.holders.map((h, i) => {
            const owner = h.owner || h.account;
            let w;
            if (h.label) w = el("span", { class: "who" }, short(owner, 4), el("span", { class: "lab", text: LAB[h.label] }));
            else { w = who(owner, [coin.creator, coin.origCreator].includes(owner), `Show this wallet's trades\n${owner}`); w.addEventListener("click", () => setMaker(owner)); }
            return el("tr", {},
              el("td", { class: "l muted", text: String(i + 1) }),
              el("td", { class: "l" }, w),
              el("td", { text: amount(h.amount) }),
              el("td", {}, el("span", { class: "bar-pct" }, h.pct.toFixed(2) + "%", el("i", { style: `--p:${((h.pct / max) * 100).toFixed(1)}%` }))),
              el("td", {}, el("a", { class: "tx", href: solscan("account", owner), target: "_blank", rel: "noopener", title: "Owner on Solscan", "aria-label": "Owner on Solscan", html: icon("ext", 14) })));
          }))));
    } catch (e) {
      const note = $(".panel-note", p);
      if ($("table", p)) note.replaceChildren(holdWhy(e), " Showing the last answer.");
      else note.textContent = holdWhy(e);
    }
  }

  // ---------- info panel ----------
  // bonding curve, while the coin trades on it
  const cvPct = el("b"), cvBar = el("i"), cvNote = el("p", { class: "i-note" });
  const cvTrack = el("div", { class: "track", role: "progressbar", "aria-label": "Bonding curve sold", "aria-valuemin": 0, "aria-valuemax": 100 }, cvBar);
  const curveSec = el("section", { class: "i-sec i-curve", hidden: true }, el("div", { class: "i-row" }, el("h2", { class: "i-h", text: "Bonding curve" }), cvPct), cvTrack, cvNote);

  // the window: price change on each tab, then txns, volume, net volume and makers for the picked one
  const winBtns = WINS.map((w) => el("button", { type: "button", "data-w": w }, el("span", { class: "lbl", text: WIN_LABEL[w] }), el("b")));
  const winsEl = el("div", { class: "wins", role: "group", "aria-label": "Window for the numbers below" }, winBtns);
  winsEl.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { win = b.dataset.w; paintStats(); } });
  const split = (label, a, b) => {
    const r = { tot: el("b"), a: el("b"), b: el("b"), ratio: el("div", { class: "ratio" }, el("i"), el("i")) };
    r.n = el("div", { class: "split" }, el("div", { class: "tot" }, el("span", { class: "lbl", text: label }), r.tot),
      el("div", { class: "bs" }, el("span", {}, el("span", { class: "lbl", text: a }), r.a), el("span", {}, el("span", { class: "lbl", text: b }), r.b)), r.ratio);
    return r;
  };
  const sTx = split("Trades", "Buys", "Sells"), sVol = split("Volume", "Bought", "Sold"), sMk = split("Traders", "Buyers", "Sellers");
  const netV = el("b"), netEl = el("div", { class: "net", title: "Buy volume minus sell volume in this window" }, el("span", { class: "lbl", text: "Net volume" }), netV);
  // makers count only over a window the indexer watched without a gap; until then the row says how much it has watched
  const mkText = el("span"), mkBar = el("i"), mkWait = el("div", { class: "mk-wait" }, mkText, el("span", { class: "watched", "aria-hidden": "true" }, mkBar));
  sMk.n.append(mkWait);
  const statsSec = el("section", { class: "i-sec" }, winsEl, sTx.n, sVol.n, netEl, sMk.n);

  // audit: holder concentration from the chain, then the flags
  const t10 = el("dd"), devH = el("dd"), holdNote = el("p", { class: "i-note", hidden: true }), flagList = el("ul", { class: "audit" });
  const devRow = el("div", {}, el("dt", { text: "Dev holds" }), devH); // left out when opendex doesn't know the creator
  const auditSec = el("section", { class: "i-sec" }, el("h2", { class: "i-h", text: "Audit" }),
    el("dl", { class: "facts" }, el("div", {}, el("dt", { text: "Top 10 holders" }), t10), devRow), holdNote, flagList);
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); getHolders().catch(() => {}); } });
  io.observe(auditSec);
  signal.addEventListener("abort", () => io.disconnect());

  // why it is, or isn't, on Trending: the public bar with this coin's own numbers
  const barList = el("dl", { class: "facts" }), barHead = el("b");
  const rulesSec = el("section", { class: "i-sec" }, el("div", { class: "i-row" }, el("h2", { class: "i-h", text: "Trending" }), barHead), barList,
    el("p", { class: "i-note" }, "A coin's place is the square root of the last hour's volume, times its trades. Nothing else counts, and no one can pay. ", el("a", { href: "/rules#trending", text: "How it works" })));
  const aboutSec = el("section", { class: "i-sec i-about", hidden: true });
  const facts = el("dl", { class: "facts" });
  const claim = el("p", {}, "Is this your coin? ", el("a", { href: `/list?mint=${mint}`, text: "Add its profile free" }));
  const credit = el("p"), ext = (href, text) => el("a", { href, target: "_blank", rel: "noopener", text });
  let creditKey;
  if (site.swap.enabled) info.append(swapPanel({ mint, symbol: sym(), decimals: () => coin.decimals, signal }));
  info.append(curveSec, statsSec, auditSec, rulesSec, aboutSec, el("section", { class: "i-sec" }, el("h2", { class: "i-h", text: "Details" }), facts),
    el("footer", { class: "i-end" }, claim,
      credit));

  const setRatio = (r, a, b) => {
    const none = a == null || b == null || a + b <= 0;
    r.classList.toggle("none", none);
    r.children[0].style.flexGrow = none ? 1 : a;
    r.children[1].style.flexGrow = none ? 0 : b;
    r.children[1].hidden = none;
  };
  const dash = (s) => s || "–";
  let hw = null, hwAt = 0, hwTry = 0; // /api/health, read only while a makers count is waiting
  const watchedSec = () => {
    if (Date.now() - hwTry > 30000) {
      hwTry = Date.now();
      api("/api/health").then((h) => { hw = h; hwAt = Date.now(); paintStats(); }, () => {});
    }
    return Number.isFinite(hw?.makersWindow) ? hw.makersWindow + Math.round((Date.now() - hwAt) / 1000) : null;
  };
  function paintStats() {
    winBtns.forEach((b) => {
      const w = b.dataset.w, [t, cls] = pct(coin.change?.[w]);
      b.setAttribute("aria-pressed", String(w === win));
      b.lastChild.textContent = t || "–";
      b.lastChild.className = cls;
      b.title = t ? "" : `No price from ${WIN_LABEL[w].toLowerCase()} ago to compare with yet.`;
    });
    const st = coin.stats?.[win] || {}, tx = coin.txns?.[win];
    sTx.tot.textContent = tx ? count(tx.buys + tx.sells) : "–";
    sTx.a.textContent = tx ? count(tx.buys) : "–";
    sTx.b.textContent = tx ? count(tx.sells) : "–";
    setRatio(sTx.ratio, tx?.buys, tx?.sells);
    sVol.tot.textContent = dash(usd(coin.vol?.[win]));
    sVol.a.textContent = dash(usd(st.buyVolUsd));
    sVol.b.textContent = dash(usd(st.sellVolUsd));
    setRatio(sVol.ratio, st.buyVolUsd, st.sellVolUsd);
    const net = st.buyVolUsd != null && st.sellVolUsd != null ? st.buyVolUsd - st.sellVolUsd : null;
    netV.textContent = net == null ? "–" : (net > 0 ? "+" : net < 0 ? "−" : "") + usd(Math.abs(net));
    netV.className = net > 0 ? "up" : net < 0 ? "down" : "";
    const waiting = st.makers == null;
    sMk.n.classList.toggle("wait", waiting);
    if (waiting) {
      const span = WIN_SEC[win], got = watchedSec(), w = WIN_LABEL[win].toLowerCase();
      const done = got == null ? null : Math.max(0, Math.min(span, got));
      mkText.textContent = done == null ? "Not counted yet" : `Counting: ${age(done)} of ${w} watched`;
      sMk.tot.textContent = "";
      mkBar.style.setProperty("--p", done == null ? "0%" : ((done / span) * 100).toFixed(1) + "%");
      mkWait.title = `Traders, buyers and sellers are counted only over a window ${site.name} has watched without a gap. The ${w} count shows once it has watched a full ${w}.`;
    } else {
      sMk.tot.textContent = count(st.makers);
      sMk.a.textContent = dash(count(st.buyers));
      sMk.b.textContent = dash(count(st.sellers));
      setRatio(sMk.ratio, st.buyers, st.sellers);
    }
  }

  function paintHolders() {
    const devs = [coin.creator, coin.origCreator].filter(Boolean);
    devRow.hidden = !devs.length;
    holdNote.hidden = !holdErr || !!holders;
    holdNote.textContent = holdErr ? holdWhy(holdErr) : "";
    if (!holders) {
      for (const d of [t10, devH]) { d.replaceChildren(holdErr ? "–" : el("i", { class: "sk-bar sm" })); d.title = holdErr ? holdWhy(holdErr) : ""; }
      // the holder list couldn't be read, but the coin's own summary may carry the two shares
      if (holdErr && coin.top10Pct != null) { t10.replaceChildren(el("span", { class: "bar-pct" }, share(coin.top10Pct), el("i", { style: `--p:${Math.min(100, coin.top10Pct).toFixed(1)}%` }))); t10.title = "The 10 largest holders' share of the supply."; holdNote.hidden = true; }
      if (holdErr && coin.devPct != null) { devH.textContent = share(coin.devPct); devH.title = "The creator's share of the supply."; }
      return;
    }
    const at = `Read from the chain ${age(serverNow() - holders.at)} ago.`;
    t10.replaceChildren(el("span", { class: "bar-pct" }, share(holders.top10Pct), el("i", { style: `--p:${Math.min(100, holders.top10Pct).toFixed(1)}%` })));
    t10.title = `The 10 largest holders' share of the supply, leaving out the bonding curve and pool. ${at}`;
    const mine = holders.holders.filter((h) => !h.label && devs.includes(h.owner));
    if (!devs.length) return;
    if (mine.length) { devH.textContent = share(mine.reduce((s, h) => s + h.pct, 0)); devH.title = `The creator's wallet, ${short(devs[0], 4)}. ${at}`; }
    else if (holders.holders.length >= 20) {
      const least = Math.min(...holders.holders.map((h) => h.pct));
      devH.textContent = `<${(Math.ceil(least * 10) / 10).toFixed(1)}%`;
      devH.title = `The creator isn't among the 20 largest holders, so they hold less than the smallest of them (${least.toFixed(2)}%). ${at}`;
    } else { devH.textContent = "0%"; devH.title = `The creator isn't among this coin's ${holders.holders.length} token accounts. ${at}`; }
  }

  function paintLinks() {
    const list = profile ? ["website", "x", "telegram", "discord"].filter((k) => profile.fields?.[k]).map((k) => ({ kind: k, url: profile.fields[k] })) : meta?.links || [];
    const whose = profile ? (profile.role === "holder" ? "Signed by a holder of this coin." : `Signed by the coin's ${ROLE[profile.role] || "authority"}.`) : `Set by the creator in the coin's metadata. ${site.name} hasn't checked it.`;
    linksEl.replaceChildren(...list.filter((l) => LINK[l.kind]).map(({ kind, url }) => {
      const [name, ico] = LINK[kind], where = url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
      return el("a", { class: "icon-btn", href: url, target: "_blank", rel: "noopener noreferrer nofollow", "aria-label": `${name}: ${where}`, title: `${name}: ${where}\n${whose}`, html: ico() });
    }));
  }

  let aboutKey;
  function paintAbout() {
    const k = profile ? "p" + profile.signature : meta ? "m" + meta.description + meta.links.length : "";
    if (k === aboutKey) return;
    aboutKey = k;
    paintLinks();
    claim.hidden = !!profile;
    if (profile) {
      const f = profile.fields || {};
      const banner = profile.bannerSha256 ? el("img", { class: "i-banner", src: `/api/profile/${mint}/banner?v=${profile.bannerSha256.slice(0, 12)}`, alt: "", width: 600, height: 200 }) : null;
      banner?.addEventListener("error", () => bannerFromApi(banner, mint), { once: true }); // sample data serves banners from memory, not a URL
      aboutSec.replaceChildren(el("h2", { class: "i-h", text: "About" }), banner || "", f.description ? el("p", { class: "i-desc", text: f.description }) : "",
        el("button", { class: "signed", type: "button", onclick: () => verify(coin, profile, signal), html: icon("badge", 15) + signedBy(profile.role) }));
      aboutSec.hidden = false;
    } else if (meta && (meta.description || meta.links.length)) {
      aboutSec.replaceChildren(el("h2", { class: "i-h", text: "About" }), meta.description ? el("p", { class: "i-desc", text: meta.description }) : "",
        el("p", { class: "i-note", text: meta.description ? `Written by the creator in the coin's metadata. ${site.name} hasn't checked it.` : `The links above come from the coin's metadata, set by its creator. ${site.name} hasn't checked them.` }));
      aboutSec.hidden = false;
    } else aboutSec.hidden = true;
  }
  const needMeta = () => {
    if (profile || meta || Date.now() - metaAt < 60000) return;
    metaAt = Date.now();
    api(`/api/meta/${mint}`).then((m) => { meta = m; paintAbout(); }, () => {});
  };

  let factsKey, flagsKey, lastMc;
  function paint() {
    const s = sym(), n = nameOf(coin);
    h1.textContent = s;
    h1.title = s;
    nm.textContent = n;
    nm.title = n;
    $(".ring", avBox)?.remove();
    if (onCurve(coin)) avBox.insertAdjacentHTML("beforeend", ring(coin.curvePct, 44, 2));
    venueEl.textContent = onCurve(coin) ? "Bonding curve" : "PumpSwap";
    document.title = `${s} ${price(coin.priceUsd)} · ${site.name}`;

    vMc.textContent = dash(usd(coin.mcapUsd));
    if (lastMc != null && coin.mcapUsd != null && coin.mcapUsd !== lastMc) {
      vMc.classList.remove("fl-up", "fl-dn");
      void vMc.offsetWidth; // restart the flash
      vMc.classList.add(coin.mcapUsd > lastMc ? "fl-up" : "fl-dn");
    }
    lastMc = coin.mcapUsd;
    vPx.replaceChildren(dash(price(coin.priceUsd)), coin.priceSol ? el("small", {}, price(coin.priceSol, ""), solMark(12)) : "");
    vLiq.textContent = dash(usd(coin.liqUsd));
    paintStats();
    unitSeg.querySelector("[data-v=sol]").disabled = !solUsd();

    curveSec.hidden = !onCurve(coin);
    if (onCurve(coin)) {
      const p = coin.curvePct;
      cvPct.textContent = p == null ? "–" : p.toFixed(1) + "%";
      cvBar.style.setProperty("--p", (p ?? 0) + "%");
      if (p == null) cvTrack.removeAttribute("aria-valuenow"); else cvTrack.setAttribute("aria-valuenow", p.toFixed(1));
      cvNote.replaceChildren(...(coin.reservesSol != null ? [sol(coin.reservesSol), " ", solMark(11), " in the curve. "] : []), "At 100% the coin moves to a PumpSwap pool.");
    }

    const fk = [coin.pool, coin.curve, coin.creator, coin.completedAt, coin.supply, coin.complete, coin.source, onCurve(coin) ? "" : coin.reservesSol].join();
    if (fk !== factsKey) {
      factsKey = fk;
      const addr = (label, kind, id) => el("div", {}, el("dt", { text: label }),
        el("dd", {}, el("a", { class: "addr", href: solscan(kind, id), target: "_blank", rel: "noopener", title: id, text: short(id, 4) }), copyBtn(id, `Copy ${label.toLowerCase()} address`)));
      const row = (label, ...v) => el("div", {}, el("dt", { text: label }), el("dd", {}, ...v));
      const venueAddr = onCurve(coin) ? coin.curve : coin.pool;
      facts.replaceChildren(...[
        venueAddr ? addr(onCurve(coin) ? "Curve" : "Pool", "account", venueAddr) : null,
        !onCurve(coin) && coin.reservesSol != null ? row("SOL in pool", sol(coin.reservesSol)) : null,
        coin.creator ? addr("Creator", "account", coin.creator) : null,
        coin.supply ? row("Supply", amount(coin.supply / 10 ** (coin.decimals ?? 6))) : null,
        coin.completedAt ? row("Graduated", ago(coin.completedAt, " ago")) : null].filter(Boolean));
    }

    const blind = coin.priceUsd == null; // no live data: the fake-coin rules had nothing to judge
    const lk = JSON.stringify([flags, coin.suspect, blind]);
    if (lk !== flagsKey) {
      flagsKey = lk;
      const fake = flags.filter((f) => (coin.suspect || []).includes(f.id)), copyOf = fake.find((f) => f.copyOf)?.copyOf;
      fakeEl.hidden = !fake.length;
      fakeEl.replaceChildren(...(fake.length ? [el("span", { class: "c-fake-i", html: icon("alert", 15) }), el("span", {}, el("b", { text: "Likely fake. " }), fake.map((f) => f.text).join(" "),
        copyOf ? [" ", el("a", { href: "/t/" + copyOf, text: "See that coin" }), " ·"] : null, " ", el("a", { href: "/rules#fakes", text: "How we tell" }))] : []));
      // the strip above says the fake-coin reasons, and the profile claim line says "no profile": the list leaves both out
      const rest = flags.filter((f) => f.id !== "noProfile" && !fake.includes(f));
      flagList.replaceChildren(...(rest.length
        ? rest.map((f) => el("li", { class: f.level, html: icon(f.level === "warn" ? "alert" : "info", 15) }, el("span", { text: f.text },
          f.copyOf ? [" ", el("a", { class: "lnk", href: "/t/" + f.copyOf, text: "See that coin" })] : null)))
        : [blind ? el("li", { html: icon("info", 15) }, el("span", { text: "Not checked: there is no live data for this coin right now." }))
          : el("li", { html: icon("check", 15) }, el("span", { text: fake.length ? "No other flags raised." : "No flags raised." }))]));
    }

    if (source !== creditKey) {
      creditKey = source;
      credit.replaceChildren(...(source === "jupiter" ? ["Prices from ", ext("https://jup.ag", "Jupiter"), ", candles and trades from ", ext("https://www.geckoterminal.com", "GeckoTerminal"), `, while ${site.name}'s own indexer is off. `]
        : [`Candles from the on-chain trades ${site.name} has seen. `]), "Chart by ", ext("https://www.tradingview.com/", "TradingView Lightweight Charts"), ".");
    }
    // the Trending bar, with this coin's numbers
    const tx1 = coin.txns?.h1, liqSol = solUsd() && coin.liqUsd != null ? coin.liqUsd / 2 / solUsd() : null;
    const need = (label, have, min, show) => el("div", { class: have != null && have < min ? "short" : null }, el("dt", { text: label }), el("dd", {}, have == null ? "–" : show(have), el("small", { text: "needs " + min })));
    rulesSec.hidden = coin.priceUsd == null;
    barHead.textContent = coin.listed ? "On it now" : "Not on it yet";
    barList.replaceChildren(need("SOL in the pool", liqSol, BAR.liqSol, (v) => sol(v)), need("Trades, last hour", tx1 ? tx1.buys + tx1.sells : null, BAR.trades, count), need("Buys, last hour", tx1?.buys ?? null, BAR.buys, count));

    paintHolders();
    needMeta();
    paintAbout();
  }

  setTab(tab);
  paint();
  every(5000, async () => {
    try { ({ coin, profile, flags, source } = await api(`/api/coin/${mint}`)); } catch { return; } // keep the last good numbers
    if (signal.aborted) return;
    paint();
  }, signal);
}

async function bannerFromApi(img, mint) {
  try { img.src = URL.createObjectURL(new Blob([await api(`/api/profile/${mint}/banner`)])); } catch { img.remove(); }
}

// ---------- "Signed by the creator": the signed text, and every check run again in this browser ----------
async function verify(coin, p, signal) {
  const role = ROLE[p.role] || "authority", holder = p.role === "holder";
  const items = [
    ["names", "The text names this coin and this signer."],
    ["fields", "The description and links hash to the fields line."],
    ["banner", p.bannerSha256 ? "The banner hashes to the banner line." : "No banner: the text says none."],
    ["sig", "The Ed25519 signature is valid for the signer's public key."],
    ["role", holder ? "The signer held 0.1% of the supply when it signed." : `The signer is this coin's ${role}.`],
  ].map(([k, text]) => [k, el("li", { class: "wait", html: icon("circle", 16) }, el("span", { text }))]);
  const kv = (v, what) => el("div", { class: "kv" }, el("code", { text: v }), copyBtn(v, "Copy " + what, "icon-btn", 15));
  const close = el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: icon("x", 18) });
  const dlg = el("dialog", { class: "dlg", "aria-labelledby": "vt" }, el("div", { class: "in", tabindex: "-1", autofocus: true },
    el("header", {}, el("h2", { id: "vt", text: signedBy(p.role) }), close),
    el("p", { text: (holder ? `A wallet holding ${p.holdingPct}% of the coin's supply` : `The coin's ${role}`) + " signed this exact text with their wallet. Only that wallet can make this signature, and anyone can check it." }),
    el("pre", { text: p.message }),
    el("h3", { text: "Signer" }), kv(p.signer, "signer address"),
    el("h3", { text: "Signature, base64" }), kv(p.signature, "signature"),
    el("h3", { text: "Checked again in your browser just now" }),
    el("ul", { class: "checks" }, items.map(([, li]) => li)),
    el("p", { class: "fine" }, "Every profile is in ", el("a", { class: "lnk", href: "/api/profiles.json", target: "_blank", rel: "noopener", text: "/api/profiles.json" }),
      " with its text and signature. Hash the fields and the banner with SHA-256, rebuild the text, then check the signature against the signer's key with any Ed25519 library, for example ",
      el("code", { text: "nacl.sign.detached.verify(message, signature, publicKey)" }), ". ", el("a", { class: "lnk", href: "/rules#profiles", text: "How profiles work" }))));
  close.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => dlg.remove());
  signal.addEventListener("abort", () => dlg.remove(), { once: true });
  document.body.append(dlg);
  dlg.showModal();

  const mark = (k, ok, text) => {
    const li = items.find(([x]) => x === k)[1];
    li.className = ok === true ? "ok" : ok === false ? "bad" : "wait";
    li.innerHTML = icon(ok === true ? "check" : ok === false ? "x" : "info", 16, 2);
    li.append(el("span", { text }));
  };
  const line = (name) => (p.message.split("\n").find((l) => l.startsWith(name + ": ")) || "").slice(name.length + 2);
  const named = line("mint") === coin.mint && line("signer") === p.signer;
  mark("names", named, named ? "The text names this coin and this signer." : "The text names a different coin or signer.");
  const fh = await fieldsHash(p.fields);
  mark("fields", fh === line("fields"), fh === line("fields") ? "The description and links hash to the fields line." : "The description or links don't match the signed text.");
  if (p.bannerSha256) {
    try {
      const h = await sha256Hex(await api(`/api/profile/${coin.mint}/banner`));
      const ok = h === p.bannerSha256 && h === line("banner");
      mark("banner", ok, ok ? "The banner hashes to the banner line." : "The banner doesn't match the signed text.");
    } catch { mark("banner", null, "Couldn't fetch the banner to check it."); }
  } else mark("banner", line("banner") === "none", line("banner") === "none" ? "No banner: the text says none." : "The text names a banner that isn't here.");
  let sigBytes = null;
  try { sigBytes = b64decode(p.signature); } catch { /* reported below */ }
  const good = sigBytes ? await ed25519Verify(p.signer, sigBytes, p.message) : false;
  mark("sig", good, good === null ? "This browser can't check Ed25519. Use the steps below." : good ? "The Ed25519 signature is valid for the signer's public key." : "The signature does not match this text and signer.");
  if (holder) return mark("role", null, `${site.name} read on chain that the signer held ${p.holdingPct}% of the supply when it signed (0.1% is needed). A past balance can't be read again from here.`);
  const auth = [coin.creator, coin.origCreator, coin.updateAuthority, coin.mintAuthority].filter(Boolean);
  mark("role", auth.includes(p.signer), auth.includes(p.signer) ? `The signer is this coin's ${role}.` : "The signer isn't one of this coin's authorities.");
}
