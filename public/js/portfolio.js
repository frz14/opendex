// Portfolio: what a wallet holds and what it is worth at the last traded price. Your own once connected, or any address you paste.
// Balances come from Jupiter, prices from this site's own trades. It only reads.
import { site, sample, boot, api, el, avatar, price, usd, sol, amount, pct, every, icon, solMark, short, isMint, symbolOf, nameOf } from "./common.js";
import { SOL, balances, fromUnits } from "./swap.js";
import { me, onMe, leave, reconnect, connector } from "./wallet.js";

const MOST = 200; // coins priced per wallet: 4 requests. Airdropped junk can run to thousands

/**
 * Balances plus prices -> { rows, total, solUsd }. rows are the coins this site has a price for, biggest first, likely fakes last.
 * Likely fakes stay out of the total: anyone can airdrop a coin with a made-up price.
 */
export function worth(held, coins, solUsd) {
  const solAmount = Number(fromUnits((held[SOL]?.units ?? 0n) + (held[SOL]?.wrapped ?? 0n), 9));
  const rows = coins.filter((c) => c.priceUsd && held[c.mint] && held[c.mint].decimals === c.decimals).map((c) => {
    const n = Number(fromUnits(held[c.mint].units, held[c.mint].decimals));
    return { coin: c, amount: n, value: n * c.priceUsd, fake: !!c.suspect?.length };
  }).sort((a, b) => a.fake - b.fake || b.value - a.value || (a.coin.mint < b.coin.mint ? -1 : 1));
  return { rows, solAmount, solValue: solUsd ? solAmount * solUsd : null, total: rows.reduce((s, r) => s + (r.fake ? 0 : r.value), 0) + (solUsd ? solAmount * solUsd : 0) };
}

export async function mount(root, { signal }) {
  await boot(); // sample is only known after it
  if (signal.aborted) return;
  document.title = `Portfolio · ${site.name}`;
  const note = el("p", { class: "one-line", role: "status", hidden: true });
  const say = (...kids) => { note.replaceChildren(...kids); note.hidden = !kids.length || !kids[0]; };
  const { pick, choose } = connector(say);
  const head = el("div", { class: "pf-head" }), body = el("div"), top = el("div", { class: "pf-top" }, head, pick, note);
  root.append(el("section", { class: "pf" }, el("h1", { text: "Portfolio" }), top, body));
  if (sample) return say("The portfolio is off while this page shows sample data.");

  let shown = null; // the address on screen
  const pasted = () => { const w = new URLSearchParams(location.search).get("wallet"); return w && isMint(w) ? w : null; };
  const who = () => pasted() || me.account?.address || null;

  const input = el("input", { class: "input", id: "pfLook", placeholder: "Paste an address", autocomplete: "off", spellcheck: "false", "aria-label": "Look up any wallet address" });
  const look = el("form", { class: "pf-look" }, el("label", { class: "lbl", for: "pfLook", text: "Look up any wallet" }), input, el("button", { class: "btn ghost", type: "submit", text: "Look up" }));
  look.addEventListener("submit", (e) => {
    e.preventDefault();
    const w = input.value.trim();
    if (!isMint(w)) return say("That isn't a wallet address.");
    history.replaceState(null, "", "/portfolio?wallet=" + w);
    refresh();
  });
  top.append(look);
  const back = () => { history.replaceState(null, "", "/portfolio"); input.value = ""; refresh(); };

  function drawHead(total) {
    const w = who();
    head.replaceChildren(...(w ? [
      el("span", { class: "lbl", text: "Total value" }),
      el("b", { class: "pf-total", title: total == null ? "Not known yet" : "SOL and every coin with a price here, at the last traded price. Likely fakes are left out.", text: total == null ? "–" : usd(total) || "$0" }),
      el("p", { class: "pf-who" }, pasted() ? "Wallet " : "Your wallet ", el("a", { class: "addr", href: "https://solscan.io/account/" + w, target: "_blank", rel: "noopener", title: w, text: short(w, 4) }),
        el("button", { class: "pf-link", type: "button", text: pasted() ? "Close" : "Disconnect", onclick: pasted() ? back : leave }))]
      : [el("p", { class: "pf-intro", text: "See what you hold and what it's worth at the last traded price. Connecting shares your address and nothing else." }),
        el("button", { class: "btn", type: "button", text: "Connect wallet", onclick: choose })]));
  }

  function draw(r, others, unread) {
    const cell = (c, ...kids) => el("td", { class: c }, ...kids);
    const row = (av, name, more, cells, cls) => el("tr", { class: cls }, cell("l", el("div", { class: "pf-coin" }, av, name, more)), ...cells);
    const rows = [
      row(el("span", { class: "av fb" }, solMark(12)), el("b", { text: "SOL" }), null, [cell("", sol(r.solAmount)), cell("c-hide", r.solAmount && r.solValue ? price(r.solValue / r.solAmount) : "–"), cell("c-hide"), cell("", el("b", { text: r.solValue == null ? "–" : usd(r.solValue) }))]),
      ...r.rows.map((x) => {
        const [t, cls] = pct(x.coin.change?.h24 ?? x.coin.change?.h1);
        return row(avatar(x.coin), el("a", { class: "rl", href: "/t/" + x.coin.mint, text: symbolOf(x.coin) }),
          x.fake ? el("span", { class: "pf-fake", title: "Likely fake. Not counted in the total." }, el("span", { class: "sus-ic", html: icon("alert", 13) }), "Likely fake, not counted") : el("span", { class: "nm", text: nameOf(x.coin) }),
          [cell("", amount(x.amount)), cell("c-hide", price(x.coin.priceUsd)), cell("c-hide " + cls, t || "–"), cell("", el("b", { text: usd(x.value) }))], x.fake ? "sus" : null);
      })];
    body.replaceChildren(el("table", { class: "dt pf-t" }, el("caption", { class: "sr", text: "Coins in this wallet" }),
      el("thead", {}, el("tr", {}, [["Coin", "l"], ["Amount", ""], ["Price", "c-hide"], ["Change", "c-hide", "Price change over the last 24 hours, or the last hour for a coin newer than that"], ["Value", "", "Amount times the last traded price"]]
        .map(([t, c, title]) => el("th", { scope: "col", class: c, title, text: t })))), el("tbody", {}, rows)),
      el("p", { class: "pf-note" }, "Values use the last traded price. Selling a lot of a small coin gets less. ",
        others ? `${others.toLocaleString("en-US")} other token${others > 1 ? "s" : ""} in this wallet ${others > 1 ? "have" : "has"} no price here.` : "", unread ? ` ${unread.toLocaleString("en-US")} more were not checked, so the total may be low.` : ""));
  }

  let turn = 0;
  async function refresh() {
    const w = who(), my = ++turn;
    if (w !== shown) { shown = w; body.replaceChildren(); say(w ? "Reading the wallet…" : ""); drawHead(null); }
    if (!w) return;
    try {
      const held = await balances(w, signal), mints = Object.keys(held).filter((m) => m !== SOL && held[m].units > 0n), ask = mints.slice(0, MOST), lots = [];
      while (ask.length) lots.push(ask.splice(0, 50));
      const [health, ...answers] = await Promise.all([api("/api/health"), ...lots.map((l) => api("/api/coins?mints=" + l.join(",")))]);
      if (my !== turn || signal.aborted) return;
      const r = worth(held, answers.flatMap((a) => a.coins), health.solUsd);
      say();
      drawHead(health.solUsd ? r.total : null);
      draw(r, Math.min(MOST, mints.length) - r.rows.length, Math.max(0, mints.length - MOST));
    } catch (e) { if (my === turn && !signal.aborted) say(`${e.message} Trying again in 30 seconds.`); }
  }

  onMe(refresh, signal);
  reconnect(signal);
  drawHead(null);
  every(30_000, refresh, signal);
}
