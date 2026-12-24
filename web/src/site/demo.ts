// The chart in the hero. The same order twice: once where everyone can see its two
// prices, once where nobody can. An example, not real prices.
type Mode = "public" | "hidden";
const HIGH = 0.24, STOP = 0.78; // how far down the chart the two prices sit
// Points as [x, y], both 0 to 1, y going down. The two only part ways at x = 0.5.
const START: [number, number][] = [[0, 0.59], [0.05, 0.53], [0.09, 0.57], [0.14, 0.46], [0.19, 0.51], [0.24, 0.41], [0.29, 0.48], [0.34, 0.44], [0.39, 0.53], [0.44, 0.49], [0.5, 0.58]];
const PATHS: Record<Mode, [number, number][]> = {
  public: [...START, [0.54, 0.55], [0.58, 0.68], [0.61, 0.65], [0.66, STOP], [0.7, 0.62], [0.74, 0.65], [0.8, 0.46], [0.85, 0.5], [0.91, 0.32], [0.95, 0.35], [1, 0.2]],
  hidden: [...START, [0.55, 0.54], [0.6, 0.64], [0.65, 0.59], [0.7, 0.66], [0.75, 0.52], [0.8, 0.56], [0.85, 0.37], [0.88, 0.4], [0.93, HIGH], [0.97, 0.29], [1, 0.26]],
};
const HIT: Record<Mode, [number, number]> = { public: [0.66, STOP], hidden: [0.93, HIGH] };

export function startDemo(root: HTMLElement, still: boolean) {
  const svg = root.querySelector("svg")!, stop = root.querySelector<HTMLElement>("#stop")!, high = root.querySelector<HTMLElement>("#high")!, note = root.querySelector<HTMLElement>("#note")!;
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
    const tip = line.at(-1)!, [hx, hy] = HIT[mode], hit = end >= hx;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = `<path d="${d}L${px(end)} ${H}L0 ${H}Z" style="fill:var(--main)"/>`
      + (mode === "public" ? [HIGH, STOP].map((y) => `<line x1="0" x2="${W}" y1="${py(y)}" y2="${py(y)}" stroke="${y === HIGH ? "#0d0d0d" : "#fff"}" stroke-width="3" stroke-dasharray="10 8"/>`).join("") : "")
      + `<path d="${d}" fill="none" stroke="#0d0d0d" stroke-width="4" stroke-linejoin="round"/>`
      + (hit ? `<circle cx="${px(hx)}" cy="${py(hy)}" r="11" fill="#fff" stroke="#0d0d0d" stroke-width="4"/>` : "")
      + (end < 1 ? `<circle cx="${px(tip[0])}" cy="${py(tip[1])}" r="8" fill="#fff" stroke="#0d0d0d" stroke-width="4"/>` : "");
    const open = mode === "public";
    high.innerHTML = "Take-profit <b>$51,850</b>";
    high.hidden = !open;
    stop.innerHTML = open ? "Stop-loss <b>$43,230</b>. Everyone can see it." : "Both prices are encrypted. Only you see them.";
    stop.classList.toggle("hid", !open);
    high.style.top = `${HIGH * H + 10}px`;
    stop.style.top = `${STOP * H + 14}px`;
    note.textContent = open ? "Forced to sell here." : "Take-profit reached. Sold.";
    note.classList.toggle("is", hit);
    const w = note.offsetWidth, left = !open || W < 700;
    note.style.left = `${Math.max(16, Math.min(W - w - 16, hx * W + (left ? -w - 18 : 28)))}px`;
    note.style.top = `${hy * H + (open ? (W < 700 ? -54 : -78) : -21)}px`;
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
