// index.html serves every app route through the Worker's single-page fallback: /app (Trending) and the other lists,
// /pulse, /multichart, /portfolio and /t/<mint>. "/" is the landing page; without one it is Trending too.
// A coin opens beside the list it came from: the list stays mounted and live in #list while the coin draws in #detail.
// Every other page draws alone in #app. /list and /rules are their own documents.
import { site, $, el, icon, isMint } from "./common.js";
import { initShell, setActive, setNavigator } from "./shell.js";

const TABS = ["new", "graduating", "graduated", "gainers", "watchlist"];
const listEl = $("#list"), detailEl = $("#detail"), pageEl = $("#app"), root = document.documentElement;
const wide = matchMedia("(min-width: 1280px)");
let ctl = null; // the coin or the page on screen
let list = null; // { tab, ctl, api, scroll } the list that stays alive behind a coin
let view = "";

function route(path) {
  path = path.replace(/\/+$/, "") || "/";
  if (["/app", "/", "/index.html"].includes(path)) return { kind: "list", nav: "trending", tab: "trending" };
  const tab = path.match(/^\/([a-z]+)$/)?.[1];
  if (TABS.includes(tab)) return { kind: "list", nav: tab, tab };
  if (path === "/pulse") return { kind: "page", nav: "pulse", load: () => import("./pulse.js"), args: {} };
  if (path === "/multichart") return { kind: "page", nav: "multichart", load: () => import("./multichart.js"), args: {} };
  if (path === "/portfolio") return { kind: "page", nav: "portfolio", load: () => import("./portfolio.js"), args: {} };
  const coin = path.match(/^\/t\/([^/]+)$/);
  if (coin && isMint(coin[1])) return { kind: "coin", nav: "coin", mint: coin[1] };
  return { kind: "none", bad: !!coin };
}

const lastTab = () => { try { const t = sessionStorage.getItem("opendex.tab"); return t === "trending" || TABS.includes(t) ? t : "trending"; } catch { return "trending"; } };
async function mountList(tab) {
  dropList();
  const my = (list = { tab, ctl: new AbortController(), api: null, scroll: 0 });
  try { sessionStorage.setItem("opendex.tab", tab); } catch { /* private mode */ }
  let mod;
  try { mod = await import("./screener.js"); } catch { /* offline, or a file replaced by a deploy */ }
  if (list !== my || my.ctl.signal.aborted) return;
  if (!mod) { if (view === "list") message(listEl, "Couldn't load this page.", "Check your connection, then reload."); return; }
  listEl.replaceChildren();
  my.api = mod.mount(listEl, { tab, signal: my.ctl.signal, behind: view !== "list" }); // as things are now: a coin may have been opened while the file loaded
  if (view === "coin") my.api.select(location.pathname.split("/").pop());
}
const arrive = (box) => { box.classList.remove("in"); void box.offsetWidth; box.classList.add("in"); };
function dropList() { list?.ctl.abort(); list = null; listEl.replaceChildren(); }

async function render() {
  const r = route(location.pathname), was = view;
  if (was === "list" && list) list.scroll = scrollY;
  ctl?.abort();
  ctl = new AbortController();
  const signal = ctl.signal;
  setActive(r.nav);
  view = r.kind;
  document.body.dataset.view = r.kind;

  if (r.kind === "list") {
    detailEl.replaceChildren();
    pageEl.replaceChildren();
    // the same list coming back from a coin is only shown again; a link with its own filters starts fresh
    const same = list?.tab === r.tab && list.api && (!location.search || location.search === new URL(list.api.url(), location.href).search);
    if (same) { list.api.show(); requestAnimationFrame(() => scrollTo(0, was === "coin" ? list.scroll : 0)); }
    else { mountList(r.tab); scrollTo(0, 0); }
    return;
  }
  if (r.kind === "coin") {
    pageEl.replaceChildren();
    if (list?.api) { list.api.hide(); list.api.select(r.mint); }
    else if (!list && wide.matches) mountList(lastTab());
    let mod;
    try { mod = await import("./coin.js"); } catch { /* reported below */ }
    if (signal.aborted) return;
    if (!mod) return message(detailEl, "Couldn't load this coin.", "Check your connection, then reload.");
    detailEl.replaceChildren();
    if (was !== "coin") arrive(detailEl); // walking from coin to coin swaps in place
    mod.mount(detailEl, { mint: r.mint, signal, close: closeCoin });
    scrollTo(0, 0);
    return;
  }
  dropList();
  detailEl.replaceChildren();
  scrollTo(0, 0);
  if (r.kind === "none") {
    document.title = `Not found · ${site.name}`;
    return r.bad ? message(pageEl, "That isn't a coin address.", "A Solana mint address is 32 to 44 letters and digits, like 9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump.")
      : message(pageEl, "Nothing here.", `This page doesn't exist. Every coin ${site.name} has seen is on the lists.`);
  }
  let mod;
  try { mod = await r.load(); } catch { /* reported below */ }
  if (signal.aborted) return;
  if (!mod) return message(pageEl, "Couldn't load this page.", "Check your connection, then reload.");
  pageEl.replaceChildren();
  arrive(pageEl);
  mod.mount(pageEl, { ...r.args, signal });
}

function message(box, title, text) {
  box.replaceChildren(el("section", { class: "not-seen" }, el("h1", { text: title }), el("p", { text }),
    el("div", { class: "row" }, el("a", { class: "btn ghost", href: "/app", html: icon("back", 16) + "Back to the lists" }))));
}

/** Back to the list the coin was opened from, with its filters. Opened from that list: step back, so Back doesn't reopen the coin. */
const closeCoin = () => (history.state?.from === "list" && list?.api ? history.back() : go(list?.api ? list.api.url() : "/app", true));

/** Same-origin links to routes this page can draw are swapped in place; everything else loads normally. */
const inApp = (u) => u.origin === location.origin && u.pathname !== "/" && route(u.pathname).kind !== "none" && !/\.(html|json)$/.test(u.pathname);
export function go(url, replace = false) {
  const u = new URL(url, location.href);
  if (!inApp(u)) { location.href = u.href; return; }
  if (u.pathname + u.search === location.pathname + location.search && !replace) return;
  history[replace ? "replaceState" : "pushState"](replace ? history.state : { from: view }, "", u.pathname + u.search + u.hash);
  render();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (!inApp(u)) return;
  e.preventDefault();
  go(u.href);
});
addEventListener("popstate", render);
wide.addEventListener("change", () => { if (wide.matches && view === "coin" && !list) mountList(lastTab()); });

// ---------- keys: J K walk the list, Enter opens, Esc closes the coin, [ folds the list away ----------
const setRail = (on) => { if (on) delete root.dataset.rail; else root.dataset.rail = "off"; try { localStorage.setItem("opendex.rail", on ? "" : "off"); } catch { /* private mode */ } dispatchEvent(new Event("resize")); };
document.addEventListener("keydown", (e) => {
  const a = document.activeElement;
  // not while typing, and not under an open menu or dialog (one that is on screen: a list hidden behind a coin may hold one)
  if (e.ctrlKey || e.metaKey || e.altKey || root.classList.contains("cmd-on") || /INPUT|TEXTAREA|SELECT/.test(a?.tagName) || a?.isContentEditable || [...document.querySelectorAll("dialog[open], .pop:not([hidden]):not(.w-pop)")].some((n) => n.getClientRects().length)) return;
  const k = e.key;
  if (k === "Escape" && view === "coin") { e.preventDefault(); closeCoin(); }
  else if (k === "[" && view === "coin") { e.preventDefault(); setRail(root.dataset.rail === "off"); }
  else if (list?.api && (k === "j" || k === "k" || (view === "coin" && wide.matches && a === document.body && (k === "ArrowDown" || k === "ArrowUp")))) {
    e.preventDefault();
    const mint = list.api.step(k === "j" || k === "ArrowDown" ? 1 : -1);
    if (mint && view === "coin") go("/t/" + mint, true); // walking coins replaces the page, so Back still leaves to the list
  } else if (k === "Enter" && view === "list" && list?.api && a === document.body) {
    const mint = list.api.cursor();
    if (mint) { e.preventDefault(); go("/t/" + mint); }
  }
});
addEventListener("opendex:rail", () => setRail(root.dataset.rail === "off"));

initShell(route(location.pathname).nav);
setNavigator((url) => go(url));
render();
