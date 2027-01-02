// The shell on every page: the top bar (three places, a ··· menu, the search box, the wallet), the phone tab bar,
// and the command box that Ctrl K or / opens: coins, places and actions in one list.
import { site, $, $$, el, api, icon, avatar, price, usd, pct, symbolOf, nameOf, isMint, short, watch, theme, recent, popMenu, copyText } from "./common.js";
import { me, onMe, leave, reconnect, connector } from "./wallet.js";

const PLACES = [["markets", "/app", "list", "Markets"], ["pulse", "/pulse", "cols", "Pulse"], ["portfolio", "/portfolio", "wallet", "Portfolio"]];
const LISTS = new Set(["trending", "new", "graduating", "graduated", "gainers", "watchlist", "coin"]);
const GO = [["Trending", "/app", "flame"], ["New coins", "/new", "sprout"], ["Graduating", "/graduating", "gauge"], ["Graduated", "/graduated", "cap"], ["Gainers", "/gainers", "trend"],
  ["Watchlist", "/watchlist", "star"], ["Pulse", "/pulse", "cols"], ["Multichart", "/multichart", "grid"], ["Portfolio", "/portfolio", "wallet"], ["List your coin", "/list", "plus"]];
const forever = new AbortController().signal;
const mac = /Mac|iPhone|iPad/.test(navigator.platform || "");
let go = (url) => { location.href = url; };
/** app.js routes inside the single page; other pages load the address. */
export const setNavigator = (fn) => { go = fn; };

export function initShell(active) {
  const top = $("#top"), bar = $("#tabbar");
  const more = popMenu(el("button", { class: "icon-btn", type: "button", "aria-label": "More", title: "More", html: icon("more", 18) }), "More", moreItems, forever);
  more.classList.add("top-more");
  const open = el("button", { class: "cmd-open", type: "button", "aria-label": "Search coins, or jump to a page", html: icon("search", 16) },
    el("span", { text: "Search coins, or jump to…" }), el("kbd", { "aria-hidden": "true", text: mac ? "⌘K" : "Ctrl K" }));
  open.addEventListener("click", () => palette.open());
  top.replaceChildren(
    el("a", { class: "mark", href: "/app", "aria-label": `${site.name} home`, html: site.logo }),
    el("nav", { class: "top-nav", "aria-label": "Main" }, PLACES.map(([key, href, , label]) => el("a", { href, "data-nav": key, text: label }))),
    more, open, walletButton());
  if (bar) bar.replaceChildren(
    ...[["markets", "/app", "list", "Markets"], ["pulse", "/pulse", "cols", "Pulse"], ["watchlist", "/watchlist", "star", "Watchlist"], ["portfolio", "/portfolio", "wallet", "Portfolio"]]
      .map(([key, href, ico, label]) => el("a", { href, "data-nav": key, html: icon(ico, 20) }, el("span", { text: label }))),
    el("button", { type: "button", html: icon("more", 20), onclick: (e) => { e.stopPropagation(); more.toggle(); } }, el("span", { text: "More" })));
  setActive(active);
  palette.init();
  reconnect(forever);
}

/** key: a list name, "coin", "pulse", "multichart", "portfolio", or a page name. */
export function setActive(key) {
  const tab = key === "watchlist" ? "watchlist" : LISTS.has(key) ? "markets" : key;
  for (const a of $$("#tabbar a[data-nav]")) { if (a.dataset.nav === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  for (const a of $$(".top-nav a")) { if (a.dataset.nav === (LISTS.has(key) ? "markets" : key)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
}

function moreItems() {
  const link = ([label, href, ico]) => {
    const ext = href.startsWith("http");
    return el("a", { role: "menuitem", tabindex: "-1", href, target: ext ? "_blank" : null, rel: ext ? "noopener" : null, "aria-current": !ext && href === location.pathname ? "page" : null },
      el("span", { text: label }), el("span", { html: icon(ext ? "ext" : ico, 15) }));
  };
  const cur = theme.get();
  const pick = (v, label) => el("button", { type: "button", role: "menuitemradio", tabindex: "-1", "aria-checked": String(cur === v), "data-stay": "", onclick: (e) => { theme.set(v); $$("[role=menuitemradio]", e.currentTarget.parentNode).forEach((b) => b.setAttribute("aria-checked", String(b === e.currentTarget))); } },
    el("span", { text: label }), el("span", { html: icon("check", 15, 2) }));
  return [link(["Multichart", "/multichart", "grid"]), link(["List your coin", "/list", "plus"]), el("hr"),
    ...site.links.map(([label, href, ico]) => link([label === "Build" ? "Build your own" : label, href, ico])), el("hr"),
    el("p", { class: "m-h", text: "Theme" }), pick("", "Same as my device"), pick("light", "Light"), pick("dark", "Dark")];
}

// ---------- the wallet: connect once, every page uses it. Connecting shares an address and nothing else ----------
let askConnect = () => {};
function walletButton() {
  const note = el("p", { role: "status", hidden: true });
  const say = (...kids) => { note.replaceChildren(...kids); note.hidden = !kids.length || !kids[0]; };
  const { pick, choose } = connector(say);
  const connect = el("button", { class: "btn ink sm", type: "button", text: "Connect", "aria-label": "Connect wallet", onclick: (e) => { e.stopPropagation(); choose(); } });
  const addr = el("span");
  const chip = popMenu(el("button", { class: "w-chip", type: "button", html: icon("wallet", 16) }, addr), "Wallet", () => [
    el("button", { type: "button", role: "menuitem", tabindex: "-1", onclick: () => copyText(me.account.address) }, el("span", { text: "Copy address" }), el("span", { html: icon("copy", 15) })),
    el("a", { role: "menuitem", tabindex: "-1", href: "/portfolio" }, el("span", { text: "Portfolio" }), el("span", { html: icon("wallet", 15) })),
    el("hr"), el("button", { type: "button", role: "menuitem", tabindex: "-1", onclick: leave }, el("span", { text: "Disconnect" }), el("span", { html: icon("x", 15) }))], forever);
  const wrap = el("div", { class: "wal" }, connect, chip, el("div", { class: "pop w-pop" }, pick, note));
  const paint = () => {
    connect.hidden = !!me.account;
    chip.hidden = !me.account;
    if (me.account) { addr.textContent = short(me.account.address, 4); say(); pick.hidden = true; }
  };
  onMe(paint, forever);
  paint();
  document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) { say(); pick.hidden = true; } });
  askConnect = () => { if (!me.account) choose(); };
  return wrap;
}

// ---------- the command box ----------
const palette = (() => {
  let box, input, list, items = [], sel = 0, seq = 0, timer, last = null, opener = null;
  const row = (it, i) => el(it.href ? "a" : "button", { class: "cmd-i", id: "ci" + i, role: "option", "aria-selected": "false", href: it.href || null, type: it.href ? null : "button", tabindex: "-1" },
    it.coin ? avatar(it.coin) : el("span", { class: "cmd-ic", html: icon(it.icon, 16) }),
    el("span", { class: "cmd-t" }, el("b", { text: it.label }), it.sub ? el("small", { text: it.sub }) : null), ...(it.right || []));
  const busy = () => [...document.querySelectorAll("dialog[open], .pop:not([hidden]):not(.w-pop)")].some((n) => n.getClientRects().length); // a menu or dialog already has the keys
  const coinItem = (c) => {
    const [ch, cls] = pct(c.change?.h24);
    return { coin: c, label: c.symbol ? symbolOf(c) : short(c.mint), sub: nameOf(c) || "", href: "/t/" + c.mint,
      right: c.priceUsd == null ? [] : [el("span", { class: "cmd-n", text: price(c.priceUsd) }), el("span", { class: "cmd-n " + cls, text: ch || "–" }), el("span", { class: "cmd-n cmd-mc", text: usd(c.mcapUsd) || "–" })] };
  };
  function fixed(q) {
    const places = GO.map(([label, href, ico]) => ({ label, href, icon: ico }));
    const acts = [
      { label: theme.dark() ? "Switch to the light theme" : "Switch to the dark theme", icon: theme.dark() ? "sun" : "moon", run: () => theme.set(theme.dark() ? "light" : "dark") },
      me.account ? { label: "Disconnect wallet", icon: "x", run: leave } : { label: "Connect wallet", icon: "wallet", run: () => setTimeout(askConnect) }, // after this click has passed: the page's click-away would close the chooser it opens
      { label: "How the rules work", href: "/rules", icon: "scale" }, { label: "Build your own DEX", href: "/", icon: "code" }];
    const mint = location.pathname.match(/^\/t\/([^/]+)$/)?.[1];
    if (mint) acts.unshift({ label: "Copy this coin's address", icon: "copy", run: () => copyText(mint) },
      { label: watch.has(mint) ? "Remove this coin from the watchlist" : "Add this coin to the watchlist", icon: "star", run: () => watch.toggle(mint) });
    const hit = (it) => !q || it.label.toLowerCase().includes(q);
    return [["Go to", places.filter(hit)], ["Actions", acts.filter(hit)]];
  }
  function draw(groups, failed) {
    items = groups.flatMap(([, g]) => g);
    let i = 0;
    list.replaceChildren(...(failed ? [el("p", { class: "cmd-none", role: "status", text: failed })] : []),
      ...groups.filter(([, g]) => g.length).flatMap(([name, g]) => [el("p", { class: "cmd-h", role: "presentation", text: name }), ...g.map((it) => row(it, i++))]));
    if (!items.length && !failed) list.replaceChildren(el("p", { class: "cmd-none", text: `Nothing matches “${input.value.trim()}”. Try a coin's name, its symbol or its address.` }));
    mark(0);
  }
  function mark(i) {
    sel = i;
    $$(".cmd-i", list).forEach((n, j) => n.setAttribute("aria-selected", String(j === i)));
    const n = $("#ci" + i, list);
    if (n) { input.setAttribute("aria-activedescendant", n.id); n.scrollIntoView({ block: "nearest" }); }
  }
  async function run() {
    const raw = input.value.trim(), q = raw.toLowerCase(), my = ++seq;
    if (!raw) return draw([["Opened lately", recent.list().map(coinItem)], ...fixed("")]);
    draw([["Coins", last?.q === q ? last.items : []], ...fixed(q)]);
    clearTimeout(timer);
    timer = setTimeout(async () => {
      let found = [], failed = null;
      try { found = (await api("/api/search?q=" + encodeURIComponent(raw))).coins.slice(0, 8).map(coinItem); }
      catch (e) { failed = e.status === 429 ? "Too many searches. Wait a moment." : `Couldn't search coins. ${e.message}`; }
      if (my !== seq) return;
      if (!found.length && isMint(raw)) found = [{ label: "Open " + short(raw), sub: "Not seen trading yet", href: "/t/" + raw, icon: "search" }];
      if (!failed) last = { q, items: found };
      draw([["Coins", found], ...fixed(q)], failed);
    }, 250); // one search per pause in typing: the free data source allows few
  }
  function pick(it) {
    if (!it) return;
    close();
    if (it.href) go(it.href); else it.run();
  }
  function open() {
    if (!box.hidden) return;
    opener = document.activeElement;
    box.hidden = false;
    document.documentElement.classList.add("cmd-on");
    input.value = "";
    run();
    input.focus();
  }
  function close() {
    if (box.hidden) return;
    seq++;
    clearTimeout(timer);
    box.hidden = true;
    document.documentElement.classList.remove("cmd-on");
    if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true }); // back to where the keys were
    opener = null;
  }
  function init() {
    input = el("input", { type: "text", placeholder: "Search coins, or jump to a page", autocomplete: "off", spellcheck: "false", autocapitalize: "off", enterkeyhint: "go",
      role: "combobox", "aria-label": "Search coins, pages and actions", "aria-autocomplete": "list", "aria-controls": "cmdList", "aria-expanded": "true" });
    list = el("div", { class: "cmd-list", id: "cmdList", role: "listbox", "aria-label": "Results" });
    box = el("div", { class: "cmd", role: "dialog", "aria-modal": "true", "aria-label": "Search and commands", hidden: true },
      el("div", { class: "cmd-box" },
        el("div", { class: "cmd-in", html: icon("search", 18) }, input, el("button", { class: "cmd-x", type: "button", "aria-label": "Close", onclick: close }, el("kbd", { text: "Esc" }))),
        list,
        el("footer", { class: "cmd-foot", "aria-hidden": "true" }, el("span", {}, el("kbd", { text: "↑" }), el("kbd", { text: "↓" }), "move"), el("span", {}, el("kbd", { html: icon("enter", 11, 2) }), "open"),
          el("span", { class: "cmd-keys" }, el("kbd", { text: "J" }), el("kbd", { text: "K" }), "walk a list"), el("span", { class: "cmd-keys" }, el("kbd", { text: "[" }), "fold the list away"))));
    document.body.append(box);
    input.addEventListener("input", run);
    // on the box, not the input: a click on its footer must not leave Esc and Tab to the page behind
    box.addEventListener("keydown", (e) => {
      const n = items.length;
      if (e.key === "ArrowDown" && n) { e.preventDefault(); mark((sel + 1) % n); }
      else if (e.key === "ArrowUp" && n) { e.preventDefault(); mark((sel - 1 + n) % n); }
      else if (e.key === "Enter") { e.preventDefault(); const raw = input.value.trim(); pick(items[sel] || (isMint(raw) ? { href: "/t/" + raw } : null)); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") e.preventDefault(); // focus stays in the box while it is open
    });
    list.addEventListener("click", (e) => {
      const n = e.target.closest(".cmd-i");
      if (!n || e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab is the browser's job
      e.preventDefault();
      pick(items[Number(n.id.slice(2))]);
    });
    list.addEventListener("pointermove", (e) => { const n = e.target.closest(".cmd-i"); if (n && n.getAttribute("aria-selected") !== "true") mark(Number(n.id.slice(2))); });
    box.addEventListener("pointerdown", (e) => { if (e.target === box) close(); else if (e.target !== input) { e.preventDefault(); input.focus(); } }); // focus never leaves the input; rows still get their click
    document.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase(), typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      const ask = (k === "k" && (e.ctrlKey || e.metaKey) && !e.altKey) || (k === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !busy());
      if (!ask || (box.hidden && document.querySelector("dialog[open]"))) return; // a modal dialog would sit on top of it
      e.preventDefault();
      box.hidden ? open() : close();
    });
  }
  return { init, open };
})();
