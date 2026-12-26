// Text helpers shared by the site and the rules, so what people see and what is compared start from the same string.

// Characters that draw nothing: "PNUT" plus one of them looks like PNUT and compares as another ticker.
const BLANK = /[\p{Cf}\u115f\u1160\u2800\u3164\uffa0]/gu;
/** Text as it is shown. The joiner U+200D stays, because emoji are built with it. */
export const visible = (s) => String(s || "").replace(BLANK, (c) => (c === "\u200d" ? c : "")).trim();
/** A ticker as it is compared: no invisible characters at all, full-width letters folded, no case, no leading $. */
export const tickerKey = (s) => String(s || "").normalize("NFKC").replace(BLANK, "").replace(/[\ufe00-\ufe0f]/g, "").trim().toLowerCase().replace(/^\$/, "");
