// Your DEX in one file: change these, then the colours at the top of style.css. docs/BUILD.md walks through it.
export default {
  name: "opendex", // used in page titles and messages; the <title> tags are in index.html, list.html and rules.html
  // the mark in the sidebar and top bar: any inline SVG, then the wordmark
  logo: '<svg viewBox="8 8 112 112" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M52 19.59V38.7A28 28 0 0 0 52 89.3v19.11A46 46 0 0 1 52 19.59zM76 19.59V38.7A28 28 0 0 1 76 89.3v19.11A46 46 0 0 0 76 19.59zM60.5 8h7v34H74v44h-6.5v34h-7V86H54V42h6.5z"/></svg><span class="rest">opendex</span>',
  // the quiet row at the foot of the sidebar: label, link, icon (names in js/common.js)
  links: [["Rules", "/rules", "scale"], ["Build", "/", "code"], ["GitHub", "https://github.com/frz14/opendex", "github"]],
  swap: {
    // false shows a link to Jupiter instead of the swap panel
    enabled: !/(^|\.)opendex\.bid$/.test(globalThis.location?.hostname ?? ""), // off on the flagship until its owner turns it on
    // Your fee, on top of nothing: Jupiter drops its own fee while yours is set, and keeps 20% of it. 50 to 255 basis points.
    // Set both. Make the referral account at referral.jup.ag, and a token account in it for SOL: without that the swap
    // still goes through and you earn nothing. Empty = no fee of yours.
    referralAccount: "",
    feeBps: 0,
  },
};
