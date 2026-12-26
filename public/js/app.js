// index.html serves every app route through the Worker's single-page fallback: /app (Trending) and the other screener
// tabs, /pulse, /multichart, /portfolio and /t/<mint>. "/" is the landing page; without one it is Trending too. Links between them swap the page in place; /list and /rules are their own pages.
import { site, $, el, icon, isMint } from "./common.js";
import { initShell, setActive, setNavigator } from "./shell.js";

const TABS = ["new", "graduating", "graduated", "gainers", "watchlist"];
const root = $("#app");
let ctl = null;

function route(path) {
  path = path.replace(/\/+$/, "") || "/";
  if (["/app", "/", "/index.html"].includes(path)) return { nav: "trending", load: () => import("./screener.js"), args: { tab: "trending" } };
  const tab = path.match(/^\/([a-z]+)$/)?.[1];
  if (TABS.includes(tab)) return { nav: tab, load: () => import("./screener.js"), args: { tab } };
  if (path === "/pulse") return { nav: "pulse", load: () => import("./pulse.js"), args: {} };
  if (path === "/multichart") return { nav: "multichart", load: () => import("./multichart.js"), args: {} };
  if (path === "/portfolio") return { nav: "portfolio", load: () => import("./portfolio.js"), args: {} };
  const coin = path.match(/^\/t\/([^/]+)$/);
  if (coin && isMint(coin[1])) return { nav: null, load: () => import("./coin.js"), args: { mint: coin[1] } };
  return { nav: null, load: null, args: { bad: !!coin } };
}

async function render() {
  ctl?.abort();
  ctl = new AbortController();
  const signal = ctl.signal;
  const r = route(location.pathname);
  setActive(r.nav);
  document.body.dataset.page = r.nav || (r.args.mint ? "coin" : "none");
  if (!r.load) return notFound(r.args.bad);
  let mod;
  try { mod = await r.load(); } catch { /* offline, or a file replaced by a deploy */ }
  if (signal.aborted) return;
  if (!mod) return message("Couldn't load this page.", "Check your connection, then reload.");
  root.replaceChildren();
  mod.mount(root, { ...r.args, signal });
}

function notFound(badMint) {
  document.title = `Not found · ${site.name}`;
  if (badMint) message("That isn't a coin address.", "A Solana mint address is 32 to 44 letters and digits, like 9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump.");
  else message("Nothing here.", `This page doesn't exist. Every coin ${site.name} has seen is on the screener.`);
}
function message(title, text) {
  root.replaceChildren(el("section", { class: "not-seen" }, el("h1", { text: title }), el("p", { text }),
    el("div", { class: "row" }, el("a", { class: "btn ghost", href: "/app", html: icon("back", 16) + "Back to the screener" }))));
}

/** Same-origin links to routes this page can draw are swapped in place; everything else loads normally. */
const inApp = (u) => u.origin === location.origin && u.pathname !== "/" && route(u.pathname).load && !/\.(html|json)$/.test(u.pathname);
export function go(url, replace = false) {
  const u = new URL(url, location.href);
  if (!inApp(u)) { location.href = u.href; return; }
  if (u.pathname + u.search === location.pathname + location.search && !replace) return;
  history[replace ? "replaceState" : "pushState"](null, "", u.pathname + u.search + u.hash);
  render();
  if (!replace) scrollTo(0, 0);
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

initShell(route(location.pathname).nav);
setNavigator((url) => go(url));
render();
