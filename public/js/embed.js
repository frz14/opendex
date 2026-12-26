// /embed/<mint>?res=5m: a coin's live chart for other people's sites, in an <iframe>. It is the only page that may be framed,
// so it has no wallet, no swap and no form: nothing here is worth tricking someone into clicking.
import { api, $, $$, el, avatar, price, usd, pct, every, site, symbolOf, isMint } from "./common.js";
import { candleChart, RES } from "./chart.js";

const mint = location.pathname.split("/").filter(Boolean).pop() || "", asked = new URLSearchParams(location.search).get("res");
let res = RES.includes(asked) ? asked : "5m", chart = null, shown = false;
const signal = new AbortController().signal, head = $("#head"), box = $("#chart");
const say = (text) => head.replaceChildren(el("p", { class: "muted", text }));

const link = el("a", { class: "e-coin", href: "/t/" + mint, target: "_blank", rel: "noopener" }), figs = el("div", { class: "e-figs" });
const pick = (r) => {
  res = r;
  $$("button", seg).forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === r)));
  chart?.setRes(r);
};
const seg = el("div", { class: "seg", role: "group", "aria-label": "Candle size" }, RES.map((r) => el("button", { type: "button", "aria-pressed": String(r === res), text: r, onclick: () => pick(r) })));

function draw(c) {
  shown = true;
  document.title = `${symbolOf(c)} · ${site.name}`;
  link.append(avatar(c), el("b", { text: symbolOf(c) }));
  head.replaceChildren(link, figs, seg, el("a", { class: "mark", href: "/t/" + mint, target: "_blank", rel: "noopener", title: `Open on ${site.name}`, "aria-label": `Open on ${site.name}`, html: site.logo }));
  const started = res;
  candleChart(box, { mint, res, signal, view: () => ({ k: 1, volK: 1, fmt: (n) => price(n, ""), volFmt: usd }) }).then((x) => { chart = x; if (res !== started) x?.setRes(res); });
}

if (!isMint(mint)) say("That isn't a coin address.");
else every(5000, async () => {
  let c;
  try { c = (await api("/api/coin/" + mint)).coin; } catch (e) {
    if (!shown) say(e.status === 404 ? `${site.name} hasn't seen this coin trade yet.` : e.message);
    return;
  }
  if (!shown) draw(c);
  const w = c.change?.h24 != null ? "h24" : "h1", [t, cls] = pct(c.change?.[w]);
  figs.replaceChildren(el("b", { text: price(c.priceUsd) || "–" }), t ? el("span", { class: cls, text: `${t} ${w === "h24" ? "24H" : "1H"}` }) : "",
    c.mcapUsd ? el("span", { class: "muted e-mc", text: "MC " + usd(c.mcapUsd) }) : "");
}, signal);
