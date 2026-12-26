// One wallet connection, shared by the swap box and the portfolio. Connecting only shares an address; nothing here signs.
import { el } from "./common.js";
import { wallets, onWallets, connect, onAccount } from "./swap.js";

const LAST = "opendex.wallet"; // the wallet used last, reconnected without a prompt
export const me = { wallet: null, account: null, off: null };
const subs = new Set();
const tellAll = () => subs.forEach((f) => f());
/** Calls fn whenever the account changes, here or in the wallet. */
export const onMe = (fn, signal) => { subs.add(fn); signal.addEventListener("abort", () => subs.delete(fn)); };

function setMe(wallet, account) {
  me.off?.();
  Object.assign(me, { wallet: account ? wallet : null, account, off: null });
  if (account) me.off = onAccount(wallet, (a) => { me.account = a; me.wallet = a && wallet; tellAll(); });
  try { account ? localStorage.setItem(LAST, wallet.name) : localStorage.removeItem(LAST); } catch { /* private mode */ }
  tellAll();
}
export function leave() {
  me.wallet?.features["standard:disconnect"]?.disconnect().catch(() => {});
  setMe(null, null);
}

/** Joins the wallet used last by itself, if it still trusts this site. */
export function reconnect(signal) {
  const again = () => {
    let name;
    try { name = localStorage.getItem(LAST); } catch { return; }
    const w = !me.account && wallets().find((x) => x.name === name);
    if (w) connect(w, true).then((a) => { if (a && !me.account && localStorage.getItem(LAST) === name) setMe(w, a); }, () => {});
  };
  onWallets(again, signal);
  again();
}

/** The connect step: pick is the row of wallet buttons (shown only when there is a choice), choose() starts it, say(...nodes) reports. */
export function connector(say) {
  const pick = el("div", { class: "sw-pick", hidden: true });
  async function join(w) {
    pick.hidden = true;
    say(`Approve the connection in ${w.name}.`);
    try {
      const a = await connect(w);
      if (!a) throw new Error("The wallet didn't share an account.");
      setMe(w, a);
      say();
    } catch (e) { say(e?.code === 4001 || /reject|cancel|denied|declin/i.test(e?.message || "") ? "You closed the request in your wallet." : e?.message || "Couldn't connect."); }
  }
  function choose() {
    const list = wallets();
    if (list.length === 1) return join(list[0]);
    if (!list.length) {
      const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
      return say("No Solana wallet in this browser. On a phone, open this page inside ", el("a", { class: "lnk", href: `https://phantom.app/ul/browse/${here}?ref=${ref}`, text: "Phantom" }), " or ",
        el("a", { class: "lnk", href: `https://solflare.com/ul/v1/browse/${here}?ref=${ref}`, text: "Solflare" }), ". On a computer, install one and reload.");
    }
    pick.replaceChildren(...list.map((w) => el("button", { class: "btn ghost sm", type: "button", onclick: () => join(w), text: w.name })));
    pick.hidden = false;
  }
  return { pick, choose };
}
