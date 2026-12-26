// The landing page: the hero machine that opens and closes, and the film that follows one trade.
// Markup and real data are in landing.html, looks in landing.css. With this file off, the page still shows everything.
const $ = (id) => document.getElementById(id);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, mouse = matchMedia("(hover: hover)").matches;

// coin images, over the letter that is already there
for (const box of document.querySelectorAll("[data-mint]")) {
  const im = new Image();
  im.alt = "";
  im.onload = () => box.replaceChildren(im);
  im.src = "/api/image/" + box.dataset.mint;
}

// ---------- the hero: closed it is the app, open it is the parts ----------
const rig = $("rig"), hero = rig.parentElement, say = $("say"), tog = $("tog"), rest = say.innerHTML;
const news = [...rig.querySelectorAll("tr[data-px]")].reverse(), mc = rig.querySelector(".mc b"), px = rig.querySelector(".px");
let seen = false, still = reduce, loop = []; // still: the visitor took over with the button, or asked for less motion
const isOpen = () => rig.classList.contains("open");
const stop = () => { loop.forEach(clearTimeout); loop = []; };
const at = (ms, fn) => loop.push(setTimeout(fn, ms));
const show = (row) => { row.hidden = false; row.classList.add("in"); px.textContent = row.dataset.px; mc.textContent = row.dataset.mc; $("tip").setAttribute("d", row.dataset.tip); };
function set(open) {
  rig.classList.toggle("open", open);
  tog.textContent = open ? "Put it together" : "Take it apart";
}
/** Closed, the app runs: its last three trades come in one by one, as they did on the day. */
function run() {
  news.forEach((r) => { r.hidden = true; r.classList.remove("in"); });
  $("tip").setAttribute("d", "");
  news.forEach((r, i) => at(1300 + i * 750, () => show(r)));
}
/** Open for a while, closed for a while. Nothing runs off screen, in a hidden tab, or while a part is held. */
function cycle() {
  stop();
  news.forEach(show);
  if (still || !seen || document.hidden || rig.classList.contains("held")) return;
  if (!isOpen()) return void at(900, () => { set(true); cycle(); });
  at(6500, () => { set(false); run(); });
  at(11000, () => { set(true); cycle(); });
}
if (reduce) set(true);
new IntersectionObserver(([e]) => { seen = e.isIntersecting; cycle(); }).observe(rig);
document.addEventListener("visibilitychange", cycle);
tog.hidden = false;
tog.addEventListener("click", () => { still = true; stop(); news.forEach(show); set(!isOpen()); if (!isOpen() && !reduce) run(); });

/** Lifts a part and says what it is, or lets go of it. */
function hold(part) {
  const was = rig.querySelector(".part.on");
  if (part === was) return;
  was?.classList.remove("on");
  part?.classList.add("on");
  rig.classList.toggle("held", !!part);
  if (part) {
    const [name, path] = part.querySelector("a").children, link = part.querySelector("a").cloneNode();
    link.className = "lnk nb";
    link.textContent = path.textContent;
    say.replaceChildren(name.cloneNode(true), ` ${part.dataset.say} `, ...(mouse ? [] : [link]));
  } else say.innerHTML = rest;
  cycle();
}
rig.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse" && isOpen()) hold(e.target.closest(".part")); });
rig.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hold(null); });
rig.addEventListener("focusin", (e) => { const part = e.target.closest(".part"); if (part && !isOpen()) set(true); hold(part); });
rig.addEventListener("focusout", () => hold(null));
// a click opens the part's file; a tap has no hover to show first, so it lifts the part and offers the link
document.addEventListener("click", (e) => {
  const part = e.target.closest(".part");
  if (!part) { if (!mouse && !e.target.closest(".under")) hold(null); return; }
  if (e.target.closest("a")) return;
  if (!isOpen()) tog.click(); else if (mouse) part.querySelector("a").click(); else hold(part);
});
// the machine leans towards the pointer
if (mouse && !reduce) {
  const lean = (x, y) => { rig.style.setProperty("--px", x); rig.style.setProperty("--py", y); };
  hero.addEventListener("pointermove", (e) => {
    const r = hero.getBoundingClientRect();
    lean((((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3), (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  });
  hero.addEventListener("pointerleave", () => lean(0, 0));
}

// ---------- the film ----------
const steps = [...$("steps").children], stage = $("stage"), view = stage.firstElementChild, scenes = [...view.querySelectorAll(".sc")], tr = $("tr"), faces = [...tr.children];
const PART = [["Indexer", "src/indexer.js"], ["Decoder", "src/decode.js"], ["Candles", "src/agg.js"], ["Rules", "src/rules.js"], ["Screener", "public/js/screener.js"], ["Swap", "public/js/swap.js"]];
let cur = -1, here = null, timers = [];
const later = (ms, fn) => (reduce ? fn() : timers.push(setTimeout(fn, ms)));
const spot = (i, cls = ".at") => scenes[i].querySelector(cls);
const face = (i) => faces.forEach((f, n) => f.classList.toggle("on", n === i));
const name = (i) => { [$("fName").textContent, $("fPath").textContent] = PART[i]; };
/** Puts the trade where the scene has a place for it, never too small to read. */
function place(el = here) {
  if (!(here = el)) return;
  const a = el.getBoundingClientRect(), b = view.getBoundingClientRect(), w = Math.max(a.width, 66), h = Math.max(a.height, 26);
  Object.assign(tr.style, { left: a.left - b.left + (a.width - w) / 2 + "px", top: a.top - b.top + (a.height - h) / 2 + "px", width: w + "px", height: h + "px" });
}
/** Scrolls the log so the trade's own line stops in the middle. */
function centre() {
  const line = spot(0);
  $("log").style.setProperty("--to", Math.round(view.clientHeight * 0.46 - line.offsetTop - line.offsetHeight / 2) + "px");
}
const PLAY = [
  () => {
    scenes[0].classList.remove("run");
    centre();
    tr.style.opacity = 0;
    void view.offsetWidth; // restarts the roll
    if (!reduce) scenes[0].classList.add("run");
    later(1250, () => { place(spot(0)); tr.style.opacity = 1; });
  },
  () => place(spot(1)),
  () => { scenes[2].classList.remove("go"); place(spot(2)); later(750, () => { scenes[2].classList.add("go"); place(); }); },
  () => place(spot(3)),
  () => place(spot(4)),
  () => {
    const s = scenes[5], buy = $("buy"), key = s.querySelector(".wal i");
    s.classList.remove("ask", "ok", "done");
    buy.textContent = "Buy neet";
    key.textContent = "Approve";
    place(spot(5));
    later(1400, () => { s.classList.add("ask"); buy.textContent = "Waiting for your wallet…"; });
    later(3000, () => { s.classList.add("ok"); key.textContent = "Approved"; buy.textContent = "Swapping…"; });
    later(4200, () => { s.classList.add("done"); place(spot(5, ".back")); face(6); name(0); });
  },
];
function setStep(i) {
  if (i === cur) return;
  cur = i;
  timers.forEach(clearTimeout);
  timers = [];
  steps.forEach((s, n) => s.classList.toggle("on", n === i));
  scenes.forEach((s, n) => s.classList.toggle("on", n === i));
  name(i);
  tr.style.opacity = 1;
  face(i);
  PLAY[i]();
}
const stacked = matchMedia("(max-width: 999px)");
/** The step being read is the last one whose top has passed the reading line. */
function track() {
  const box = stage.getBoundingClientRect();
  if (box.top > innerHeight * 0.75 || box.bottom < 0) return;
  const line = stacked.matches ? box.bottom + 110 : innerHeight * 0.6;
  setStep(Math.max(0, steps.findLastIndex((s) => s.getBoundingClientRect().top <= line)));
}
let queued = false;
const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; track(); }); } };
// a phone fires resize when its address bar folds away, so this moves the trade and never replays the scene
const refit = () => {
  const plot = scenes[2].querySelector("svg"), b = plot.getBoundingClientRect(); // a tall plate shows the newest candles, bigger
  plot.setAttribute("preserveAspectRatio", plot.classList.toggle("cut", b.width / b.height < 1.3) ? "xMaxYMid slice" : "xMidYMid meet");
  if (cur === 0) centre();
  place();
  onScroll();
};
addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", refit);
document.fonts?.ready.then(refit);
track();

// ---------- the closing mark opens once, when it is reached ----------
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { $("big").classList.add("open"); o.disconnect(); } }, { threshold: 0.45 }).observe($("big"));

// ---------- copy the commands ----------
const copy = $("copy");
copy.hidden = !navigator.clipboard;
copy.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText([...$("cmds").children].map((c) => c.textContent).join("\n")); copy.textContent = "Copied"; } catch { copy.textContent = "Couldn't copy"; }
  setTimeout(() => (copy.textContent = "Copy"), 1500);
});
