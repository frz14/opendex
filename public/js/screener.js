// The lists: the list names as the heading, one sentence on how this list is ordered, filters, and one calm table that
// refreshes every 5 seconds in place and holds still under the pointer. A coin opens beside it (app.js), and this list
// stays mounted behind: narrower, still live, with the open coin marked.
import { site, api, $, $$, el, avatar, price, usd, count, pct, age, when, every, icon, serverNow, symbolOf, nameOf, onCurve, ring, sparkline, starBtn, watch,
  WINS, WIN_LABEL, dropdown, popMenu } from "./common.js";
import { GROUPS, RANGES, FLAGS, CHOICES, WORDS, QUICK, isOn, describe, fmtIn, parseFilters, filterQuery, countFilters } from "./filterspec.js";

const TABS = [["trending", "/app", "Trending"], ["new", "/new", "New"], ["graduating", "/graduating", "Graduating"],
  ["graduated", "/graduated", "Graduated"], ["gainers", "/gainers", "Gainers"], ["watchlist", "/watchlist", "Watchlist"]];
const TITLE = { trending: "Trending", new: "New coins", graduating: "Graduating", graduated: "Graduated", gainers: "Gainers", watchlist: "Watchlist" };
const INTRO = {
  trending: ["Ranked by one public formula over the last hour. Nobody can pay for a spot. ", ["How it works", "/rules#trending"]],
  volume: ["Most traded in the window you pick."],
  new: ["Newest first, from the moment they trade."],
  graduating: ["On the pump.fun bonding curve, closest to graduating first."],
  graduated: ["Moved from the bonding curve to a PumpSwap pool, newest first."],
  gainers: ["Biggest rise in the window you pick, among coins that clear the Trending bar. ", ["The bar", "/rules#trending"]],
  watchlist: ["Coins you starred. Saved only in this browser."],
};
// "chg" is the change over the window picked; the single-window columns are extras
const COLS = [["rank", "#"], ["tok", "Coin"], ["price", "Price"], ["chg", ""], ["age", "Age"], ["txns", "Trades"], ["vol", "Volume"], ["makers", "Traders"], ["top10", "Top 10"], ["bots", "Bots"],
  ["m5", "5M"], ["h1", "1H"], ["h6", "6H"], ["h24", "24H"], ["liq", "Liquidity"], ["mcap", "Market cap"], ["spark", "24 hours"], ["note", ""],
  ["av", ""], ["meta", ""]]; // the last two only show on phones and in the rail, where a row becomes its own small layout
const EXTRA = [["txns", "Trades"], ["makers", "Traders"], ["top10", "Top 10 holders"], ["bots", "Bot volume"], ["m5", "5 minute change"], ["h1", "1 hour change"], ["h6", "6 hour change"], ["h24", "24 hour change"], ["spark", "24 hour line"]];
const COLKEY = "opendex.cols";
const readCols = () => { try { const a = JSON.parse(localStorage.getItem(COLKEY) || "[]"); return Array.isArray(a) ? a.filter((k) => k === "compact" || EXTRA.some(([x]) => x === k)) : []; } catch { return []; } };
// why a row is marked as a likely fake (same rules as /rules#fakes)
const SUS = { seeded: "Pool seeded with most of the supply", dust: "Heavy volume on tiny liquidity", wash: "Most trades come from a few wallets", copy: "A bigger coin has this ticker",
  holders: "Top 10 hold over 40%", churn: "Mostly wallets trading with themselves" };
const TIPS = { txns: "Buys and sells in the window", vol: "USD traded in the window", makers: "Wallets that traded in the window. Counted only for windows the indexer has watched in full; otherwise –.",
  top10: "Share of the supply the 10 biggest wallets hold, leaving out the curve and pool. – until it has been read", bots: "Share of volume from wallets trading back and forth with themselves. – until a coin has traded 100 SOL",
  liq: "SOL in the curve or pool, both sides, in USD", age: "Time since the coin was created", spark: "Hourly price over the last 24 hours", chg: "Price change over the window picked" };
/** The one thing worth saying about a coin in a list, most serious first. Nothing when there is nothing to say. */
function noteOf(c) {
  const p = (n) => Math.round(n) + "%";
  if (c.suspect?.length) return SUS[c.suspect[0]] || "Likely fake";
  if (c.devPct >= 10) return "Creator holds " + p(c.devPct);
  if (c.top10Pct > 25) return "Top 10 hold " + p(c.top10Pct);
  if (c.botPct > 20) return p(c.botPct) + " bot volume";
  if (c.sniperPct >= 10) return "Snipers hold " + p(c.sniperPct);
  return "";
}
const PAGE = 50;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");

export function mount(root, { tab, signal, behind }) {
  const q = new URLSearchParams(location.search);
  const isWatch = tab === "watchlist";
  let win = WINS.includes(q.get("w")) ? q.get("w") : "h1";
  let rank = tab === "trending" && q.get("rank") === "volume" ? "volume" : "trending";
  let sort = COLS.some(([k]) => k === q.get("sort") && VAL[k]) ? q.get("sort") : null;
  let dir = q.get("dir") === "asc" ? "asc" : "desc";
  // Each list keeps its own filters (Graduating and Gainers want different ones). A link with filters wins over the saved ones.
  const SAVE = "opendex.filters." + tab;
  const f = parseFilters(q);
  if (!countFilters(f).all && !isWatch) { try { Object.assign(f, parseFilters(new URLSearchParams(localStorage.getItem(SAVE) || ""))); } catch {} }
  let pages = 1, total = 0, hiddenN = 0, first = true, gen = 0, paused = false, pending = false, last = [];
  let active = !behind, url = "", openMint = null, curMint = null, source = null, needsIndexer = false; // behind: mounted behind a coin, so the address bar isn't this list's
  let cols = readCols();
  const rows = new Map(), ranks = new Map();

  if (active) document.title = `${TITLE[tab]} · ${site.name}`;

  // ---------- page ----------
  const intro = el("p");
  const tabsEl = el("nav", { class: "tabs", "aria-label": "Lists" });
  const winSeg = el("div", { class: "seg", role: "group", "aria-label": "Time window" },
    WINS.map((w) => el("button", { type: "button", "data-w": w, "aria-pressed": String(w === win), text: WIN_LABEL[w], onclick: () => setWin(w) })));
  const rankDd = tab === "trending" ? dropdown({ label: "Rank by", value: rank, options: [["trending", "Trending"], ["volume", "Volume"]], onChange: (v) => { rank = v; sort = null; reset(); }, signal }) : null;
  const pausedEl = el("span", { class: "paused", role: "status", html: icon("pause", 13) }, "Paused");
  const fBtn = el("button", { class: "f-btn", type: "button", "aria-haspopup": "dialog", "aria-expanded": "false" });
  const chips = el("div", { class: "f-chips", role: "group", "aria-label": "Quick filters" }), found = el("p", { class: "f-found", role: "status" });
  const fPanel = filterPanel();
  const fWrap = isWatch ? null : el("div", { class: "f-wrap" }, fBtn, fPanel);
  const colsDd = popMenu(el("button", { class: "f-btn cols-btn", type: "button", html: icon("cols", 14) + "Columns" }), "Columns", colItems, signal);
  const table = el("table", { class: "tbl", "data-w": win });
  const thead = el("thead", {}, el("tr", {}, COLS.map(([k, label]) => th(k, label))));
  const tbody = el("tbody");
  table.append(el("caption", { class: "sr", text: TITLE[tab] }), thead, tbody);
  const line = el("p", { class: "one-line", hidden: true });
  const more = el("button", { class: "btn ghost", type: "button", text: `Show ${PAGE} more`, onclick: () => { pages++; more.disabled = true; load(true).finally(() => (more.disabled = false)); } });
  const moreRow = el("div", { class: "more-row", hidden: true }, more);
  const fakeNote = el("p", { class: "fake-note", hidden: true });
  const foot = el("p", { class: "scr-foot" });
  // beside an open coin the list is a rail: its name leads back to the full list, and it can be folded away
  const railBack = el("a", { class: "rail-back", html: icon("back", 16) }, el("span", { text: TITLE[tab] }));
  const rail = el("div", { class: "rail-head" }, railBack,
    el("button", { class: "icon-btn", type: "button", "aria-label": "Fold the list away", title: "Fold the list away  [", html: icon("collapse", 18), onclick: () => dispatchEvent(new Event("opendex:rail")) }));

  root.append(el("section", { class: "scr" }, rail,
    el("div", { class: "scr-head" }, el("h1", { class: "sr", text: TITLE[tab] }), tabsEl, el("div", { class: "bar-r" }, pausedEl, rankDd, winSeg)),
    el("div", { class: "scr-sub" }, intro, fakeNote),
    el("div", { class: "f-bar" }, fWrap, chips, found, colsDd),
    el("div", { class: "tbl-wrap" }, table), line, moreRow, foot));

  function colItems() {
    const item = (k, label) => el("button", { type: "button", role: "menuitemcheckbox", tabindex: "-1", "aria-checked": String(cols.includes(k)), "data-stay": "",
      onclick: (e) => { cols = cols.includes(k) ? cols.filter((x) => x !== k) : [...cols, k]; try { localStorage.setItem(COLKEY, JSON.stringify(cols)); } catch {} e.currentTarget.setAttribute("aria-checked", String(cols.includes(k))); applyCols(); } },
      el("span", { text: label }), el("span", { html: icon("check", 15, 2) }));
    return [el("p", { class: "m-h", text: "Add columns" }), ...EXTRA.map(([k, label]) => item(k, label)), el("hr"), item("compact", "Compact rows")];
  }
  function applyCols() {
    for (const [k] of EXTRA) table.classList.toggle("x-" + k, cols.includes(k));
    table.classList.toggle("compact", cols.includes("compact"));
  }
  applyCols();

  function th(k, label) {
    if (!VAL[k]) return el("th", { class: "c-" + k, scope: "col", title: TIPS[k] || null }, label ? el("span", { text: label }) : k === "note" ? el("span", { class: "sr", text: "Note" }) : null);
    const b = el("button", { type: "button", title: TIPS[k] ? TIPS[k] + ". Click to sort." : "Click to sort" }, el("span", { text: label }));
    b.addEventListener("click", () => {
      if (sort !== k) { sort = k; dir = k === "age" ? "asc" : "desc"; }
      else if (dir === (k === "age" ? "asc" : "desc")) dir = dir === "asc" ? "desc" : "asc";
      else sort = null;
      sync();
      render(last, false);
    });
    return el("th", { class: "c-" + k, scope: "col" }, b);
  }

  // ---------- state ↔ URL ----------
  function shared() {
    const u = new URLSearchParams();
    if (win !== "h1") u.set("w", win);
    return filterQuery(f, u);
  }
  function sync() {
    const u = shared();
    if (rank === "volume") u.set("rank", "volume");
    if (sort) { u.set("sort", sort); u.set("dir", dir); }
    const s = u.toString();
    url = TABS.find(([k]) => k === tab)[1] + (s ? "?" + s : "");
    if (active) history.replaceState(null, "", url);
    railBack.href = url;
    if (!isWatch) try { localStorage.setItem(SAVE, filterQuery(f).toString()); } catch {}
    const tq = win !== "h1" ? "?w=" + win : ""; // the window carries across lists; filters stay with their own list
    tabsEl.replaceChildren(...TABS.map(([k, href, label]) => el("a", { href: href + (k !== "watchlist" ? tq : ""), "aria-current": k === tab ? "page" : null },
      label, k === "watchlist" && watch.list().length ? el("span", { class: "n", text: String(watch.list().length) }) : null)));
    $$("button", winSeg).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.w === win)));
    table.dataset.w = win;
    $(".c-chg span", thead).textContent = WIN_LABEL[win];
    for (const t of $$("th", thead)) {
      const k = t.className.slice(2);
      if (sort === k) t.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending"); else t.removeAttribute("aria-sort");
      const b = $("button", t);
      if (b) { $("svg", b)?.remove(); if (sort === k) b.insertAdjacentHTML("beforeend", icon(dir === "asc" ? "arrowUp" : "arrowDown", 11, 2)); }
    }
    fBtn.innerHTML = icon("sliders", 14) + "Filters";
    drawChips();
    const [text, link] = INTRO[tab === "trending" && rank === "volume" ? "volume" : tab];
    intro.replaceChildren(text, link ? el("a", { class: "lnk", href: link[1], text: link[0] }) : "");
  }

  function setWin(w) {
    if (w === win) return;
    win = w;
    // the order itself depends on the window for these; elsewhere only the columns change
    if (tab === "gainers" || rank === "volume" || activeFilters()) return reset();
    sync();
    render(last, false);
    load();
  }

  // ---------- filters ----------
  function activeFilters() { return countFilters(f).all; }
  function clearFilters() { for (const k of Object.keys(f)) delete f[k]; }
  // every filter that is on, by name, then the one-tap ones for this list
  function drawChips() {
    if (isWatch) return;
    const chip = (text, on, tip, act) => el("button", { type: "button", "aria-pressed": String(on), title: tip || null, onclick: () => { act(); reset(); chips.querySelector(`[data-c="${CSS.escape(text)}"]`)?.focus(); }, "data-c": text, html: on ? icon("x", 12, 2) : "" }, el("span", { text }));
    chips.replaceChildren(
      ...describe(f, WIN_LABEL[win], tab).map((d) => chip(d.text, true, "Remove this filter", () => d.keys.forEach((k) => delete f[k]))),
      ...QUICK[tab].map((x) => chip(x.label, isOn(f, x), x.tip, () => { if (isOn(f, x)) for (const k of Object.keys(x.set)) delete f[k]; else Object.assign(f, x.set); })),
      ...(activeFilters() - (f.suspect ? 1 : 0) > 1 ? [el("button", { type: "button", text: "Clear all", onclick: () => { const s = f.suspect; clearFilters(); if (s) f.suspect = s; reset(); } })] : []));
  }
  function filterPanel() {
    let group = GROUPS[0][0];
    const winTags = [];
    const field = (name, ph, unit, signed) => el("label", { class: unit ? "affix" + (unit !== "$" ? " suf" : "") : "plain" }, el("span", { class: "sr", text: ph }),
      el("input", { class: "input", name, inputmode: signed ? "text" : "decimal", autocomplete: "off", placeholder: ph }), unit ? el("i", { text: unit === "min ago" ? "min" : unit }) : null);
    const label = (text, tip, w) => {
      const t = w ? el("i", { class: "f-win" }) : null;
      if (t) winTags.push(t);
      return el("span", { class: "f-l", title: tip || null }, text, t);
    };
    const segs = {};
    const tabBtns = {}, bodies = {};
    const tabs = el("div", { class: "seg f-tabs", role: "tablist", "aria-label": "Filter groups" }, GROUPS.map(([g, name]) => (tabBtns[g] = el("button", {
      type: "button", role: "tab", id: "ft-" + g, "aria-controls": "fg-" + g, "aria-selected": String(g === group), onclick: () => show(g) }, name, el("span", { class: "n" })))));
    for (const [g] of GROUPS) {
      const rows = [];
      for (const c of CHOICES.filter((x) => x.g === g)) {
        segs[c.k] = el("div", { class: "seg", role: "group", "aria-label": c.label }, c.options.map(([v, t]) => el("button", { type: "button", "data-v": v, "aria-pressed": "false", text: t,
          onclick: (e) => { $$("button", segs[c.k]).forEach((x) => x.setAttribute("aria-pressed", String(x === e.currentTarget))); counts(); } })));
        rows.push(el("div", { class: "f-row one" }, label(c.label), segs[c.k]));
      }
      for (const r of RANGES.filter((x) => x.g === g))
        rows.push(el("div", { class: "f-row" }, label(r.label, r.tip, r.w), field("min" + r.k, "Min", r.unit, r.signed), el("span", { class: "to", text: "–" }), field("max" + r.k, "Max", r.unit, r.signed)));
      const flags = FLAGS.filter((x) => x.g === g);
      if (flags.length) rows.push(el("div", { class: "f-flags" }, flags.map((x) => el("label", { class: "chk", title: x.tip || null }, el("input", { type: "checkbox", name: x.k }), x.label))));
      bodies[g] = el("div", { class: "f-body", role: "tabpanel", id: "fg-" + g, "aria-labelledby": "ft-" + g, hidden: g !== group }, rows);
    }
    const err = el("p", { class: "hint bad", role: "alert" }), apply = el("button", { class: "btn sm", type: "submit", text: "Apply" });
    // the button says how many coins the form would show, asked a moment after the last change
    let asking = 0, wait;
    function preview() {
      clearTimeout(wait);
      const my = ++asking, { next, bad } = read();
      apply.textContent = "Apply";
      if (!bad) wait = setTimeout(async () => {
        const u = filterQuery(next);
        u.set("tab", tab === "trending" ? rank : tab); u.set("window", win); u.set("limit", "1");
        try { const { total: n } = await api("/api/coins?" + u); if (my === asking && !panel.hidden) apply.textContent = n ? `Show ${count(n)} coin${n > 1 ? "s" : ""}` : "No coins match"; } catch { /* Apply still works */ }
      }, 250);
    }
    const panel = el("form", { class: "pop filters", role: "dialog", "aria-label": "Filters", hidden: true, novalidate: true },
      el("div", { class: "f-head" }, el("h2", { text: "Filters" }), el("span", { class: "f-for", text: TITLE[tab] })),
      el("div", { class: "f-words" }, WORDS.map((w) => el("label", {}, el("span", { class: "f-l", text: w.label }),
        el("input", { class: "input", name: w.k, autocomplete: "off", spellcheck: "false", placeholder: w.k === "q" ? "cat, dog" : "rug, test" })))),
      tabs, Object.values(bodies), err,
      el("div", { class: "f-foot" },
        el("label", { class: "chk", title: "Coins the fake-coin rules hide. See Rules." }, el("input", { type: "checkbox", name: "suspect" }), "Show likely fakes"),
        el("div", { class: "f-btns" },
          el("button", { class: "btn ghost sm", type: "button", text: "Reset", onclick: () => { clearFilters(); fill(); } }),
          apply)));
    function show(g) {
      group = g;
      for (const [k] of GROUPS) { tabBtns[k].setAttribute("aria-selected", String(k === g)); bodies[k].hidden = k !== g; }
    }
    /** The form as URL params, through the same parser the API uses. bad = first unreadable input. */
    function read() {
      const u = new URLSearchParams();
      let bad = null;
      for (const w of WORDS) u.set(w.k, $(`[name=${w.k}]`, panel).value);
      for (const r of RANGES) for (const side of ["min", "max"]) {
        const n = $(`[name=${side}${r.k}]`, panel), v = parseIn(r, n.value);
        n.setAttribute("aria-invalid", String(Number.isNaN(v)));
        if (Number.isNaN(v)) bad ||= n; else if (v != null) u.set(side + r.k, String(v));
      }
      for (const c of CHOICES) { const v = $("[aria-pressed=true]", segs[c.k])?.dataset.v; if (v) u.set(c.k, v); }
      for (const x of FLAGS) if ($(`[name=${x.k}]`, panel).checked) u.set(x.k, "1");
      return { next: parseFilters(u), bad };
    }
    function counts() {
      const n = countFilters(read().next);
      for (const [g] of GROUPS) $(".n", tabBtns[g]).textContent = n[g] ? String(n[g]) : "";
      preview();
    }
    function fill() {
      for (const w of WORDS) $(`[name=${w.k}]`, panel).value = (f[w.k] || []).join(", ");
      for (const r of RANGES) for (const side of ["min", "max"]) { const n = $(`[name=${side}${r.k}]`, panel); n.value = f[side + r.k] == null ? "" : fmtIn(r, f[side + r.k]); n.removeAttribute("aria-invalid"); }
      for (const c of CHOICES) $$("button", segs[c.k]).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === (f[c.k] || ""))));
      for (const x of FLAGS) $(`[name=${x.k}]`, panel).checked = !!f[x.k];
      for (const t of winTags) t.textContent = WIN_LABEL[win];
      err.textContent = "";
      counts();
    }
    panel.addEventListener("input", counts);
    panel.addEventListener("submit", (e) => {
      e.preventDefault();
      const { next, bad } = read();
      if (bad) {
        err.textContent = "Use plain numbers. 10k, 2.5m and 1b work, and 30m, 2h and 1d for times.";
        show(GROUPS.find(([g]) => bodies[g].contains(bad))?.[0] || group);
        bad.focus();
        return;
      }
      clearFilters();
      Object.assign(f, next);
      close(true);
      reset();
    });
    const open = () => { panel.hidden = false; fill(); panel.style.setProperty("--top", Math.round(panel.getBoundingClientRect().top) + "px"); fBtn.setAttribute("aria-expanded", "true"); $("input", panel).focus(); };
    const close = (focus) => { if (panel.hidden) return; panel.hidden = true; fBtn.setAttribute("aria-expanded", "false"); if (focus) fBtn.focus(); };
    fBtn.addEventListener("click", () => (panel.hidden ? open() : close()));
    document.addEventListener("click", (e) => { if (!panel.hidden && !e.target.closest(".f-wrap")) close(); }, { signal });
    panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(true); } });
    return panel;
  }

  // ---------- rows ----------
  const set = (n, v) => { v = String(v ?? ""); if (n.textContent !== v) n.textContent = v; };
  function make(c) {
    const r = { c: {}, ctl: new AbortController() };
    for (const [k] of COLS) r.c[k] = el("td", { class: "c-" + k });
    r.rk = el("span");
    r.c.rank.append(el("div", { class: "rank-in" }, r.rk, starBtn(c.mint, r.ctl.signal)));
    r.av = el("span", { class: "av-slot" });
    r.sym = el("b", { class: "sym" });
    r.nm = el("span", { class: "nm" });
    r.sig = el("span", { class: "sig", html: icon("badge", 14), hidden: true }, el("span", { class: "sr", text: "Signed profile" }));
    r.ven = el("span", { class: "ven-slot" });
    r.mAge = el("span", { class: "m-age ago" }); // phones show the age here, next to the name
    r.score = el("i", { class: "score", hidden: true }); // the line under the row: how it got its place
    r.c.tok.append(el("div", { class: "tok" }, r.av, el("a", { class: "rl names", href: "/t/" + c.mint }, r.sym, r.nm), r.sig, r.ven, r.mAge), r.score);
    r.px = el("span", { class: "px" });
    r.c.price.append(r.px);
    r.age = el("span", { class: "ago" });
    r.c.age.append(r.age);
    r.tr = el("tr", { "data-mint": c.mint, class: c.mint === openMint ? "open" : null }, Object.values(r.c));
    return r;
  }
  const drop = (m) => { const r = rows.get(m); if (!r) return; r.ctl.abort(); r.tr.remove(); rows.delete(m); };
  signal.addEventListener("abort", () => [...rows.keys()].forEach(drop));

  function flash(n, up) {
    if (reduce.matches) return;
    n.classList.remove("fl-up", "fl-dn");
    void n.offsetWidth; // restart the animation
    n.classList.add(up ? "fl-up" : "fl-dn");
  }

  function update(r, c, animate) {
    const L = r.last || {};
    if (c.image !== L.image || c.symbol !== L.symbol) {
      r.av.replaceChildren(avatar(c));
      r.c.av.replaceChildren(avatar(c));
    }
    set(r.sym, symbolOf(c));
    set(r.nm, nameOf(c));
    r.c.tok.title = `${symbolOf(c)} ${nameOf(c)}`.trim(); // the full name when the cell cuts it short
    r.sig.hidden = !c.profile;
    const why = (c.suspect || []).map((k) => SUS[k] || k).join(". ");
    r.tr.classList.toggle("sus", !!why);
    const nt = noteOf(c);
    set(r.c.note, nt);
    r.c.note.title = why ? "Likely fake: " + why + "." : nt ? nt + ". Open the coin for the full audit." : "";
    const vk = `${c.source}${c.complete}${c.curvePct == null ? "" : Math.floor(c.curvePct)}`;
    // on the curve: how far along it is; a graduated coin needs no mark
    if (vk !== L.vk) r.ven.replaceChildren(...(onCurve(c) ? [el("span", { class: "ven", title: c.curvePct == null ? "On the pump.fun bonding curve" : `On the pump.fun bonding curve, ${c.curvePct.toFixed(1)}% sold`, html: ring(c.curvePct, 13) }, c.curvePct == null ? "" : Math.floor(c.curvePct) + "%")] : []));
    if (c.createdAt) { r.age.dataset.t = c.createdAt; r.age.title = when(c.createdAt); } // the 1s ticker in common.js keeps it current
    else { delete r.age.dataset.t; r.age.title = `Created before ${site.name} started watching`; }
    set(r.age, c.createdAt ? age(serverNow() - c.createdAt) : "–");
    const shown = price(c.priceUsd);
    if (animate && L.price != null && c.priceUsd != null && shown !== r.px.textContent) flash(r.px, c.priceUsd > L.price);
    set(r.px, shown || "–");
    const t = c.txns?.[win];
    set(r.c.txns, t ? count(t.buys + t.sells) : "–");
    r.c.txns.title = t ? `${count(t.buys)} buys, ${count(t.sells)} sells` : "";
    set(r.c.vol, usd(c.vol?.[win]) || "–");
    const mk = c.makers?.[win];
    set(r.c.makers, mk == null ? "–" : count(mk));
    r.c.makers.title = mk == null ? "Not counted: the indexer hasn't watched this whole window" : "";
    for (const w of [...WINS, "chg"]) {
      const [txt, cls] = pct(c.change?.[w === "chg" ? win : w]);
      set(r.c[w], txt || "–");
      r.c[w].className = `c-${w} ${cls}`;
      r.c[w].title = txt ? "" : "No price from before this window";
    }
    for (const [k, v, high] of [["top10", c.top10Pct, 25], ["bots", c.botPct, 20]]) { set(r.c[k], v == null ? "–" : v < 1 ? "<1%" : Math.round(v) + "%"); r.c[k].classList.toggle("hi", v > high); }
    set(r.c.liq, usd(c.liqUsd) || "–");
    set(r.c.mcap, usd(c.mcapUsd) || "–");
    const sk = (c.spark || []).length + ":" + (c.spark || []).at(-1);
    if (sk !== L.sk) r.c.spark.innerHTML = sparkline(c.spark, 84, 24);
    if (c.createdAt) r.mAge.dataset.t = c.createdAt;
    set(r.mAge, c.createdAt ? age(serverNow() - c.createdAt) : "");
    const mkey = [usd(c.mcapUsd), usd(c.vol?.[win]), usd(c.liqUsd)].join();
    // phones: market cap first, liquidity is the one that drops on a narrow screen
    if (mkey !== L.mkey) r.c.meta.replaceChildren(el("span", {}, "MC ", el("b", { text: usd(c.mcapUsd) || "–" })),
      el("span", {}, "Vol ", el("b", { text: usd(c.vol?.[win]) || "–" })), el("span", {}, "Liq ", el("b", { text: usd(c.liqUsd) || "–" })));
    r.last = { price: c.priceUsd, image: c.image, symbol: c.symbol, vk, sk, mkey };
  }

  function sorted(coins) {
    if (!sort) return coins;
    const get = VAL[sort], s = dir === "asc" ? 1 : -1;
    return coins.map((c) => [c, get(c, win)]).sort((a, b) => (a[1] == null) - (b[1] == null) || (a[1] - b[1]) * s).map(([c]) => c);
  }

  function render(coins, live) {
    last = coins;
    const animate = live && !first && !reduce.matches;
    for (const c of coins) {
      let r = rows.get(c.mint);
      if (!r) rows.set(c.mint, (r = make(c)));
      update(r, c, live && !first);
    }
    const list = sorted(coins);
    const before = animate ? new Map([...tbody.children].map((tr) => [tr.dataset.mint, tr.getBoundingClientRect().top])) : null;
    if (first || tbody.querySelector(".sk")) tbody.replaceChildren();
    list.forEach((c, i) => {
      const r = rows.get(c.mint);
      if (tbody.children[i] !== r.tr) tbody.insertBefore(r.tr, tbody.children[i] || null);
      set(r.rk, ranks.get(c.mint) ?? i + 1);
    });
    drawScores(list);
    const keep = new Set(coins.map((c) => c.mint));
    for (const m of [...rows.keys()]) if (!keep.has(m)) drop(m);
    if (before) for (const tr of tbody.children) {
      const was = before.get(tr.dataset.mint), now = tr.getBoundingClientRect().top;
      if (was == null) tr.classList.add("fresh");
      else if (Math.abs(was - now) > 1) tr.animate([{ transform: `translateY(${was - now}px)` }, { transform: "none" }], { duration: 280, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
    first = false;
  }

  // The line under each row is the number the list is ordered by, against the top of the list. Only while that order is showing.
  function drawScores(list) {
    const by = sort ? null : tab === "trending" ? (rank === "volume" ? [(c) => c.vol?.[win], (c, v) => `${usd(v)} traded in this window`] : [(c) => c.score, (c, v) => `Trending score ${count(v)}: the square root of the last hour's volume, times its trades`])
      : tab === "gainers" ? [(c) => c.change?.[win], (c, v) => `Up ${pct(v)[0].slice(1)} in this window`] : tab === "graduating" ? [(c) => c.curvePct, (c, v) => `${v.toFixed(1)}% of the bonding curve sold`, 100] : null;
    const top = by && (by[2] || Math.max(0, ...list.map((c) => by[0](c) || 0)));
    for (const c of list) {
      const r = rows.get(c.mint), v = by ? by[0](c) : null;
      r.score.hidden = !(top > 0 && v > 0);
      if (r.score.hidden) continue;
      const share = Math.max(0.015, Math.min(1, v / top));
      r.score.style.setProperty("--s", (share * 100).toFixed(1) + "%");
      r.score.style.setProperty("--sn", share.toFixed(3));
      r.score.title = by[1](c, v) + (by[2] ? "." : `. ${Math.round((v / top) * 100)}% of the top of this list.`);
    }
  }

  function skeleton() {
    tbody.replaceChildren(...Array.from({ length: 14 }, () => el("tr", { class: "sk", "aria-hidden": "true" }, COLS.map(([k]) => el("td", { class: "c-" + k }, el("i"))))));
  }

  function reset() {
    gen++;
    [...rows.keys()].forEach(drop);
    ranks.clear();
    first = true;
    pages = 1;
    last = [];
    line.hidden = true;
    moreRow.hidden = true;
    skeleton();
    sync();
    load(true);
  }

  // ---------- data ----------
  function query(offset) {
    const u = shared();
    u.delete("w");
    u.set("tab", tab === "trending" ? rank : tab);
    u.set("window", win);
    u.set("limit", String(PAGE));
    u.set("offset", String(offset));
    return "/api/coins?" + u;
  }

  async function load(force) {
    if (!force && !first && !root.getClientRects().length) return; // hidden behind a coin: no reason to keep asking. The first rows still load, so the keys have a list to walk
    if (paused && !force && !first) { pending = true; return; } // the pause never holds back the first rows
    pending = false;
    const my = gen;
    try {
      let coins;
      if (isWatch) {
        const mints = watch.list();
        coins = mints.length ? (await api("/api/coins?mints=" + mints.join(","))).coins : [];
        total = coins.length;
      } else {
        const res = await Promise.all(Array.from({ length: pages }, (_, i) => api(query(i * PAGE))));
        const seen = new Set();
        coins = [];
        for (const r of res) for (const c of r.coins) if (!seen.has(c.mint)) { seen.add(c.mint); coins.push(c); }
        total = res[0].total;
        const some = activeFilters() - (f.suspect ? 1 : 0) > 0 && res[0].of != null;
        found.replaceChildren(...(some ? [el("b", { text: count(total) }), ` of ${count(res[0].of)} coins`] : []));
        hiddenN = res[0].hidden || 0;
        source = res[0].source || null;
        needsIndexer = !!res[0].needsIndexer;
      }
      if (signal.aborted) return;
      if (my !== gen || (paused && !force && !first)) { pending = true; return; }
      ranks.clear();
      coins.forEach((c, i) => ranks.set(c.mint, i + 1));
      render(coins, true);
      mark();
      moreRow.hidden = isWatch || coins.length >= total || pages * PAGE >= 5000;
      line.hidden = coins.length > 0;
      noteFakes();
      if (!coins.length) emptyLine();
    } catch (e) {
      if (my !== gen) return;
      if (first) { tbody.replaceChildren(); first = false; }
      line.hidden = false;
      line.replaceChildren(`${rows.size ? "Couldn't refresh." : "Couldn't load coins."} ${e.message} Trying again every 5 seconds.`);
    }
  }

  function noteFakes() {
    const show = (on) => (e) => { e.preventDefault(); if (on) f.suspect = true; else delete f.suspect; reset(); };
    const how = el("a", { href: "/rules#fakes", text: "How we tell" });
    how.style.marginLeft = "10px";
    if (f.suspect) fakeNote.replaceChildren("Showing likely fakes, marked ", el("span", { class: "sus-ic", html: icon("alert", 12) }), ". ", el("a", { href: "#", text: "Hide them", onclick: show(false) }), " ", how);
    else if (hiddenN) fakeNote.replaceChildren(`${count(hiddenN)} likely fake${hiddenN > 1 ? "s" : ""} hidden. `, el("a", { href: "#", text: "Show them", onclick: show(true) }), " ", how);
    fakeNote.hidden = isWatch || !(f.suspect || hiddenN);
  }

  function emptyLine() {
    // no free source says how far along a bonding curve is: this list exists only while the site reads the chain itself
    if (needsIndexer) return line.replaceChildren(`This list needs ${site.name}'s own indexer, which is off right now. The other lists are running on public data.`);
    if (activeFilters()) return line.replaceChildren("No coins match these filters. ", el("a", { href: location.pathname, text: "Clear filters", onclick: (e) => { e.preventDefault(); clearFilters(); reset(); } }));
    if (!isWatch) api("/api/health").then((h) => { // an indexer that just started has an empty hour behind it
      if (signal.aborted || last.length || activeFilters() || h.source === "jupiter" || !(h.resting || h.error || h.makersWindow < 600)) return;
      line.textContent = h.resting === "limit" ? "Live data is paused until midnight UTC. Today's data limit is used up." : h.error && !h.connected ? "Live data is off right now: the data provider is refusing our connection. Coins come back when it reconnects." : "The indexer just woke up. Coins show here as they trade, usually within a minute or two.";
    }, () => {});
    line.replaceChildren(...({
      trending: rank === "volume" ? ["No coin has traded in this window yet."] : ["No coin clears the trending bar right now: 20 trades in the last hour, 5 of them buys, and 1 SOL of liquidity. ", el("a", { href: "/rules#trending", text: "The rules" })],
      new: ["No coins yet. They appear here the moment they trade."],
      graduating: ["No coin on a bonding curve has traded in the last hour."],
      graduated: ["No graduated coins yet."],
      gainers: ["No coin that clears the trending bar has a price change in this window yet."],
      watchlist: ["Your watchlist is empty. Star a coin in any list or on its page and it shows here."],
    })[tab]);
  }

  // pause while the pointer is over the rows, or keyboard focus is inside them
  const hold = (on) => {
    if (paused === on) return;
    paused = on;
    pausedEl.classList.toggle("on", on);
    if (!on && pending) load();
  };
  tbody.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !first && active) hold(true); }); // as a rail it keeps moving: its "Paused" would be out of sight
  tbody.addEventListener("pointerleave", () => hold(tbody.matches(":has(:focus-visible)")));
  tbody.addEventListener("focusin", () => { if (active && tbody.matches(":has(:focus-visible)")) hold(true); });
  tbody.addEventListener("focusout", (e) => { if (!tbody.contains(e.relatedTarget) && !tbody.matches(":hover")) hold(false); });

  if (isWatch) watch.on(() => { sync(); load(true); }, signal);
  else watch.on(() => sync(), signal);

  // ---------- the open coin, and the row the keys are on ----------
  function mark() {
    for (const tr of tbody.children) { tr.classList.toggle("open", tr.dataset.mint === openMint); tr.classList.toggle("cur", tr.dataset.mint === curMint); }
  }
  const order = () => [...tbody.children].map((tr) => tr.dataset.mint).filter(Boolean);

  // ---------- where the numbers come from, said once under the list ----------
  every(30000, async () => {
    try {
      const h = await api("/api/health");
      const keyless = (source || h.source) === "jupiter";
      foot.replaceChildren(...(keyless ? ["Prices and volumes from Jupiter's public data while this site's own indexer is off. Ranked and filtered by the same ", el("a", { class: "lnk", href: "/rules", text: "rules" }), "."]
        : h.connected ? ["Read straight from the chain: ", el("b", { text: count(h.tradesPerMin) }), " trades a minute", h.lagSec == null ? "" : `, ${age(h.lagSec)} behind`, "."]
        : [h.resting === "limit" ? "Live data is paused until midnight UTC." : h.resting ? "The indexer is waking up." : h.error ? "Live data is off right now." : "The indexer is reconnecting."]));
    } catch { foot.replaceChildren(); }
  }, signal);

  skeleton();
  sync();
  every(5000, () => load(), signal);

  return {
    /** this list's own address, with its filters */
    url: () => url,
    show() { active = true; openMint = null; mark(); document.title = `${TITLE[tab]} · ${site.name}`; sync(); load(true); },
    hide() { active = false; hold(false); colsDd.close(); fPanel.hidden = true; fBtn.setAttribute("aria-expanded", "false"); }, // nothing stays open where it can't be seen
    /** the coin open beside the list */
    select(mint) { openMint = curMint = mint; mark(); requestAnimationFrame(() => $("tr.open", tbody)?.scrollIntoView({ block: "nearest" })); },
    /** moves the key cursor one row and returns its coin */
    step(d) {
      const list = order(), i = list.indexOf(curMint), to = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, i + d))];
      if (!to) return null;
      curMint = to;
      mark();
      $("tr.cur", tbody)?.scrollIntoView({ block: "nearest" });
      return to === list[i] ? null : to;
    },
    cursor: () => curMint,
  };
}

// sort values per column; nulls always sort last
const VAL = {
  price: (c) => c.priceUsd, age: (c) => (c.createdAt ? serverNow() - c.createdAt : null),
  txns: (c, w) => (c.txns?.[w] ? c.txns[w].buys + c.txns[w].sells : null), vol: (c, w) => c.vol?.[w], makers: (c, w) => c.makers?.[w], top10: (c) => c.top10Pct, bots: (c) => c.botPct,
  chg: (c, w) => c.change?.[w], m5: (c) => c.change?.m5, h1: (c) => c.change?.h1, h6: (c) => c.change?.h6, h24: (c) => c.change?.h24, liq: (c) => c.liqUsd, mcap: (c) => c.mcapUsd,
};


/** "10k", "2.5m", "$1,000", "-5%" → numbers; "" → null; anything else → NaN. */
function parseNum(s, signed) {
  s = String(s).trim().replace(/[$,%\s_]/g, "");
  if (!s) return null;
  const m = s.match(signed ? /^(-?\d*\.?\d+)([kmb])?$/i : /^(\d*\.?\d+)([kmb])?$/i);
  if (!m) return NaN;
  return +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]?.toLowerCase()] || 1);
}
const isTime = (r) => r.unit === "min" || r.unit === "min ago";
/** A filter input for range r: times take 30, 30m, 2h or 1d and become minutes. */
function parseIn(r, s) {
  if (!isTime(r)) return parseNum(s, r.signed);
  s = String(s).trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  const m = s.match(/^(\d*\.?\d+)(m|min|h|d)?$/);
  return m ? +m[1] * ({ h: 60, d: 1440 }[m[2]] || 1) : NaN;
}


