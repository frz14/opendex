// Pulse: three live lists side by side. New coins, coins near the end of their curve, and coins that just graduated.
// A list holds still while the pointer is over it. On a narrow screen the three names are the switch, one list at a time.
import { site, api, $, el, avatar, price, usd, count, pct, age, ago, every, icon, ring, serverNow, symbolOf, nameOf, onCurve, starBtn } from "./common.js";

// key, name, the window its numbers cover, how it is ordered, and the line for an empty list
const COLS = [
  ["new", "New", "m5", "Newest first, from the moment they trade.", "No coins yet. They appear here the moment they trade."],
  ["graduating", "Graduating", "h1", "On the bonding curve, closest to graduating first.", "No coin on a bonding curve has traded in the last hour."],
  ["graduated", "Graduated", "h1", "Moved to a PumpSwap pool, newest first.", "No graduated coins yet."],
];
const SPAN = { m5: "5 minutes", h1: "hour" };

export function mount(root, { signal }) {
  document.title = `Pulse · ${site.name}`;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const wrap = el("div", { class: "pulse", "data-col": "new" });
  const tabs = el("div", { class: "p-switch", role: "group", "aria-label": "Column" },
    COLS.map(([k, label], i) => el("button", { type: "button", "data-col": k, "aria-pressed": String(i === 0), text: label })));
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    wrap.dataset.col = b.dataset.col;
    for (const x of tabs.children) x.setAttribute("aria-pressed", String(x === b));
  });
  root.append(el("h1", { class: "sr", text: "Pulse" }), tabs, wrap);

  for (const [key, label, win, what, empty] of COLS) {
    const paused = el("span", { class: "paused", role: "status", html: icon("pause", 13) }, "Paused");
    const list = el("ol", { class: "p-list", "aria-label": label });
    wrap.append(el("section", { class: "p-col", "data-col": key },
      el("header", { class: "p-head" }, el("h2", {}, el("a", { href: "/" + key, title: `Open the whole ${label} list`, text: label })), paused),
      el("p", { class: "p-what" }, el("span", { text: what }), el("span", { class: "p-win", title: "The change, volume and trades on each row cover this long", text: "Last " + SPAN[win] })), list));
    list.replaceChildren(...Array.from({ length: 8 }, () => el("li", { class: "p-row sk", "aria-hidden": "true" }, el("i"), el("i"), el("i"))));

    const cards = new Map(); // mint -> { li, ctl, ... }
    let hold = false, waiting = null, firstDraw = true, needsIndexer = false;
    function card(c) {
      const r = { ctl: new AbortController(), av: el("div", { class: "p-av" }), sym: el("b", { class: "sym" }), nm: el("span", { class: "nm" }), ven: el("span", { class: "p-ven" }),
        px: el("b", { class: "p-px" }), ch: el("span"), stats: el("div", { class: "p-stats" }), bar: el("div", { class: "p-bar" }) };
      r.li = el("li", { class: "p-row" }, r.av,
        el("div", { class: "p-l1" }, el("a", { class: "rl", href: "/t/" + c.mint }, r.sym), r.nm, r.ven, c.createdAt ? ago(c.createdAt) : null, starBtn(c.mint, r.ctl.signal)),
        r.px, r.stats, r.ch, r.bar);
      return r;
    }
    function fill(r, c) {
      if (r.img !== c.image) { r.img = c.image; r.av.replaceChildren(avatar(c)); }
      r.sym.textContent = symbolOf(c);
      r.nm.textContent = nameOf(c);
      r.li.title = `${symbolOf(c)} ${nameOf(c)}`.trim();
      r.px.textContent = price(c.priceUsd) || "–";
      const [t, cls] = pct(c.change?.[win]);
      r.ch.className = "p-ch " + cls;
      r.ch.textContent = t || "–";
      r.ch.title = t ? `Price change over the last ${SPAN[win]}` : `No trade to compare with in the last ${SPAN[win]}`;
      const tx = c.txns?.[win];
      r.stats.replaceChildren(
        !onCurve(c) && c.completedAt ? el("span", {}, "Graduated ", el("b", { text: age(serverNow() - c.completedAt) + " ago" })) : "",
        el("span", {}, "MC ", el("b", { text: usd(c.mcapUsd) || "–" })),
        el("span", {}, "Vol ", el("b", { text: usd(c.vol?.[win]) || "–" })),
        el("span", {}, "Trades ", el("b", { text: tx ? count(tx.buys + tx.sells) : "–" })),
        el("span", {}, "Liq ", el("b", { text: usd(c.liqUsd) || "–" })));
      // on the curve: the ring beside the name and the line under the row are both how much of it has sold
      const p = onCurve(c) ? c.curvePct ?? null : null, pk = p == null ? "" : p.toFixed(1); // unknown progress shows nothing, not 0%
      if (pk === r.pk) return;
      r.pk = pk;
      r.ven.replaceChildren(...(p == null ? [] : [el("span", { class: "ven", html: ring(p, 13) }, Math.floor(p) + "%")]));
      r.bar.replaceChildren(...(p == null ? [] : [el("i", { style: `--p:${p}%`, role: "img", "aria-label": `Bonding curve ${pk}% sold`, title: `${pk}% of the bonding curve sold` })]));
    }
    function draw(coins) {
      if (firstDraw) list.replaceChildren();
      const keep = new Set(coins.map((c) => c.mint));
      for (const [m, r] of cards) if (!keep.has(m)) { r.ctl.abort(); r.li.remove(); cards.delete(m); }
      coins.forEach((c, i) => {
        let r = cards.get(c.mint);
        if (!r) { cards.set(c.mint, (r = card(c))); if (!firstDraw && !reduce.matches) r.li.classList.add("fresh"); }
        fill(r, c);
        if (list.children[i] !== r.li) list.insertBefore(r.li, list.children[i] || null);
      });
      $(".none", list)?.remove();
      if (!coins.length) list.append(el("li", { class: "one-line none", text: needsIndexer ? `This list needs ${site.name}'s own indexer, which is off right now.` : empty }));
      firstDraw = false;
    }
    list.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { hold = true; paused.classList.add("on"); } });
    list.addEventListener("pointerleave", () => { hold = false; paused.classList.remove("on"); if (waiting) { draw(waiting); waiting = null; } });
    signal.addEventListener("abort", () => cards.forEach((r) => r.ctl.abort()));
    every(4000, async () => {
      let coins;
      try { ({ coins, needsIndexer } = await api(`/api/coins?tab=${key}&window=${win}&limit=40`)); } catch (e) {
        if (firstDraw) { list.replaceChildren(el("li", { class: "one-line none", text: `Couldn't load this column. ${e.message}` })); }
        return;
      }
      if (signal.aborted) return;
      if (hold && !firstDraw) waiting = coins; else draw(coins);
    }, signal);
  }
}
