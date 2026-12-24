// The chart in the hero. Same market twice: once with a stop-loss everyone can
// see, once with a hidden one. An example, not real prices.
type Mode = "public" | "hidden";
const STOP = 0.76; // how far down the chart the stop sits
// Points as [x, y], both 0 to 1, y going down. The two only part ways at x = 0.5.
const START: [number, number][] = [[0, 0.5], [0.05, 0.42], [0.09, 0.47], [0.14, 0.33], [0.19, 0.39], [0.24, 0.27], [0.29, 0.36], [0.34, 0.31], [0.39, 0.43], [0.44, 0.38], [0.5, 0.48]];
const PATHS: Record<Mode, [number, number][]> = {
  public: [...START, [0.54, 0.45], [0.58, 0.62], [0.61, 0.59], [0.66, STOP], [0.7, 0.6], [0.74, 0.64], [0.8, 0.4], [0.85, 0.44], [0.91, 0.25], [0.95, 0.29], [1, 0.16]],
  hidden: [...START, [0.55, 0.42], [0.6, 0.55], [0.65, 0.49], [0.7, 0.57], [0.75, 0.44], [0.8, 0.48], [0.85, 0.33], [0.9, 0.37], [0.95, 0.24], [1, 0.2]],
};
const HIT = 0.66;

export function startDemo(root: HTMLElement, still: boolean) {
  const svg = root.querySelector("svg")!, stop = root.querySelector<HTMLElement>("#stop")!, note = root.querySelector<HTMLElement>("#note")!;
  const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-mode]")];
  let mode: Mode = "public", began = 0, raf = 0, auto = true, seen = false;

  const yAt = (pts: [number, number][], x: number) => {
    const i = Math.max(1, pts.findIndex((p) => p[0] >= x));
    const [a, b] = [pts[i - 1]!, pts[i]!];
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  };
  function draw(t: number) {
    const W = root.clientWidth, H = root.clientHeight, pts = PATHS[mode], end = Math.min(1, t);
    const px = (x: number) => (x * W).toFixed(1), py = (y: number) => (y * H).toFixed(1);
    const line = [...pts.filter((p) => p[0] < end), [end, yAt(pts, end)] as [number, number]];
    const d = line.map((p, i) => `${i ? "L" : "M"}${px(p[0])} ${py(p[1])}`).join("");
    const tip = line.at(-1)!, hit = mode === "public" && end >= HIT;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = `<path d="${d}L${px(end)} ${H}L0 ${H}Z" fill="#1d4fff"/>`
      + (mode === "public" ? `<line x1="0" x2="${W}" y1="${py(STOP)}" y2="${py(STOP)}" stroke="#ffd208" stroke-width="3" stroke-dasharray="10 8"/>` : "")
      + `<path d="${d}" fill="none" stroke="#12153a" stroke-width="4" stroke-linejoin="round"/>`
      + (hit ? `<circle cx="${px(HIT)}" cy="${py(STOP)}" r="11" fill="#ffd208" stroke="#12153a" stroke-width="4"/>` : "")
      + (end < 1 ? `<circle cx="${px(tip[0])}" cy="${py(tip[1])}" r="8" fill="#fff" stroke="#12153a" stroke-width="4"/>` : "");
    stop.innerHTML = mode === "public" ? "Stop-loss <b>$43,230</b>. Everyone can see it." : "Stop-loss <b>••••••</b> Only you can see it.";
    stop.classList.toggle("hid", mode === "hidden");
    stop.style.top = `${STOP * H + 14}px`;
    note.textContent = mode === "public" ? "Forced to sell here." : "Nobody knows what price to aim for.";
    const on = mode === "public" ? end >= HIT : end >= 0.75;
    note.classList.toggle("is", on);
    const at = mode === "public" ? HIT : 0.7, w = note.offsetWidth;
    note.style.left = `${Math.max(16, Math.min(W - w - 16, at * W - (W < 700 ? w + 18 : -28)))}px`;
    note.style.top = `${(mode === "public" ? STOP : 0.57) * H + (mode === "public" ? (W < 700 ? -54 : -78) : 26)}px`;
  }
  function frame(now: number) {
    const t = (now - began) / 5200;
    draw(t);
    if (t < 1.45) raf = requestAnimationFrame(frame);
    else if (auto && mode === "public") set("hidden");
  }
  function set(m: Mode) {
    mode = m;
    for (const b of tabs) b.setAttribute("aria-pressed", String(b.dataset.mode === m));
    cancelAnimationFrame(raf);
    if (still) return draw(1);
    began = performance.now();
    raf = requestAnimationFrame(frame);
  }
  for (const b of tabs) b.addEventListener("click", () => { auto = false; set(b.dataset.mode as Mode); });
  addEventListener("resize", () => draw(still ? 1 : (performance.now() - began) / 5200));
  draw(still ? 1 : 0);
  new IntersectionObserver(([e]) => { if (e!.isIntersecting && !seen) { seen = true; set("public"); } }, { threshold: 0.2 }).observe(root);
}
