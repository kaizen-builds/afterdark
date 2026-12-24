// The city. Every lit window is a public stop order: the price and the size are
// there for anyone to read. Orders on Afterdark are windows with the light off,
// and from the street a dark room and an empty room look the same.
interface Building { x: number; w: number; top: number; cols: number; rows: number; tone: number; seed: number; roof: number }
export interface Room { b: number; c: number; r: number; lit: boolean; x: number; y: number }

const CELL_W = 19, CELL_H = 25, WIN_W = 9, WIN_H = 14;
const LAMPS = ["#ffd208", "#ffd208", "#ffdd3d", "#ffe567", "#ffc800"];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (a: number, b: number, c: number) => rng(a * 73856093 ^ b * 19349663 ^ c * 83492791)();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number) => `rgb(${a.map((v, i) => Math.round(lerp(v, b[i]!, t))).join(",")})`;
const ease = (t: number) => 1 - (1 - t) ** 3;

// A pale lavender sky. The lights come on one by one.
const SKY = ["#e4defd", "#ece8ff", "#f3f1ff"];

export class City {
  private ctx: CanvasRenderingContext2D;
  private W = 0; private H = 0;
  private near: Building[] = [];
  private far: { x: number; w: number; top: number }[] = [];
  private night = 0; // 0: every light off, 1: all of them on
  private raf = 0;
  private started = 0;
  hover: Room | null = null;
  yours: Room | null = null;

  constructor(private el: HTMLCanvasElement, private still: boolean) {
    this.ctx = el.getContext("2d")!;
  }

  resize() {
    const box = this.el.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = box.width; this.H = box.height;
    this.el.width = Math.round(box.width * dpr); this.el.height = Math.round(box.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.build();
    this.draw();
  }

  private build() {
    const { W, H } = this, phone = W < 760, r = rng(phone ? 11 : 4217);
    this.near = [];
    for (let x = -14, i = 0; x < W; i++) {
      const cols = 3 + Math.floor(r() * (phone ? 3 : 5));
      const w = cols * CELL_W + 14;
      const t = (x + w / 2) / W;
      // Low on the left, where the words are. The skyline climbs to the right.
      const reach = phone ? 0.2 + 0.16 * r() : lerp(0.17, 0.66, Math.min(1, Math.max(0, (t - 0.28) / 0.5))) * (0.72 + 0.42 * r());
      const rows = Math.max(3, Math.floor((H * reach) / CELL_H));
      this.near.push({ x, w, top: H - rows * CELL_H - 22, cols, rows, tone: r(), seed: i + 1, roof: r() });
      x += w + (r() < 0.25 ? 10 + r() * 16 : 2);
    }
    this.far = [];
    for (let x = -30; x < W; ) {
      const w = 34 + r() * 84;
      this.far.push({ x, w, top: H * (phone ? 0.7 : lerp(0.76, 0.3, Math.min(1, Math.max(0, x / W)))) - r() * H * 0.12 });
      x += w - 4;
    }
    // Yours: a dark window in plain view, about two thirds across.
    const goal = W * (phone ? 0.55 : 0.68);
    const b = this.near.findIndex((n) => n.x <= goal && goal < n.x + n.w + 20);
    const n = this.near[Math.max(0, b)]!;
    let best: Room | null = null;
    for (let row = Math.floor(n.rows * 0.4); row < n.rows && !best; row++)
      for (let c = 1; c < n.cols - 1 && !best; c++) if (!this.isLit(n, c, row)) best = this.room(this.near.indexOf(n), c, row);
    this.yours = best;
  }

  private isLit = (n: Building, c: number, r: number) => hash(n.seed, c, r) < 0.4;
  private room(b: number, c: number, r: number): Room {
    const n = this.near[b]!;
    return { b, c, r, lit: this.isLit(n, c, r), x: n.x + 7 + c * CELL_W + (CELL_W - WIN_W) / 2, y: n.top + 12 + r * CELL_H + (CELL_H - WIN_H) / 2 };
  }

  /** The room at a point on the canvas, if there is one. */
  at(px: number, py: number): Room | null {
    for (let b = this.near.length - 1; b >= 0; b--) {
      const n = this.near[b]!;
      if (px < n.x || px > n.x + n.w || py < n.top) continue;
      const c = Math.floor((px - n.x - 7) / CELL_W), r = Math.floor((py - n.top - 12) / CELL_H);
      return c >= 0 && c < n.cols && r >= 0 && r < n.rows ? this.room(b, c, r) : null;
    }
    return null;
  }

  /** A public stop for a lit window. Made up, but the same every time. */
  stopIn(room: Room) {
    const a = hash(this.near[room.b]!.seed, room.c + 40, room.r), b = hash(this.near[room.b]!.seed, room.c, room.r + 90);
    return { under: 0.01 + a * 0.13, size: Math.round((0.05 + b * b * 6) * 100) / 100 };
  }
  /** Lit rooms worth pointing at when nobody is moving the pointer. */
  sights(): Room[] {
    const out: Room[] = [];
    this.near.forEach((n, b) => {
      if (n.x < this.W * (this.W < 760 ? 0.05 : 0.42) || n.x + n.w > this.W * 0.94) return;
      for (let r = 1; r < n.rows - 1; r += 3) for (let c = 0; c < n.cols; c++) if (this.isLit(n, c, r)) { out.push(this.room(b, c, r)); break; }
    });
    return out;
  }

  start() {
    this.resize();
    if (this.still) { this.night = 1; this.draw(); return; }
    this.started = performance.now();
    const loop = (now: number) => {
      this.night = ease(Math.min(1, (now - this.started) / 4200));
      this.draw(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  /** Stop drawing while the city is off screen. */
  pause(off: boolean) {
    cancelAnimationFrame(this.raf);
    if (off || this.still) return;
    const loop = (now: number) => {
      this.night = ease(Math.min(1, (now - this.started) / 4200));
      this.draw(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  repaint() { if (this.still) this.draw(); }

  private draw(now = 0) {
    const { ctx, W, H, night } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    SKY.forEach((c, i) => sky.addColorStop([0, 0.45, 0.9][i]!, c));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#cdc6fa";
    for (const f of this.far) ctx.fillRect(f.x, f.top, f.w, H - f.top);

    this.near.forEach((n, b) => {
      ctx.fillStyle = mix([20, 68, 240], [66, 112, 255], n.tone);
      ctx.fillRect(n.x, n.top, n.w, H - n.top);
      if (n.roof > 0.62) {
        ctx.fillRect(n.x + n.w * 0.55, n.top - 16, n.w * 0.28, 16);
      } else if (n.roof < 0.2) {
        ctx.fillRect(n.x + n.w / 2 - 1, n.top - 38, 2, 38);
      }
      for (let r = 0; r < n.rows; r++)
        for (let c = 0; c < n.cols; c++) {
          const h = hash(n.seed, c, r), x = n.x + 7 + c * CELL_W + (CELL_W - WIN_W) / 2, y = n.top + 12 + r * CELL_H + (CELL_H - WIN_H) / 2;
          // Lights come on one by one as it gets dark.
          const on = h < 0.4 && night > h * 2.1;
          if (on) {
            ctx.fillStyle = LAMPS[Math.floor(h * 1000) % LAMPS.length]!;
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = "#0f36bd";
            ctx.globalAlpha = 0.8;
          }
          ctx.fillRect(x, y, WIN_W, WIN_H);
          ctx.globalAlpha = 1;
          if (this.hover && this.hover.b === b && this.hover.c === c && this.hover.r === r) {
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.strokeRect(x - 3, y - 3, WIN_W + 6, WIN_H + 6);
          }
        }
    });
  }
}
