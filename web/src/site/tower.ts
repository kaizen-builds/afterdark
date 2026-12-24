// The playable building. Floors are prices, lit windows are public stops, and
// one dark window hides an Afterdark stop. Dragging the slider drops the price.
import { usd } from "../lib/chain";

const FLOORS = 11, ROOMS = 7, STEP = 0.0125; // each floor is 1.25% under the one above
const LIT = new Map<string, number>([
  ["1,2", 0.4], ["2,5", 1.1], ["3,0", 0.25], ["3,3", 2.6], ["4,1", 0.8], ["4,6", 3.2], ["5,4", 0.15], ["6,2", 1.9],
  ["6,5", 0.6], ["7,0", 5.4], ["8,3", 0.9], ["8,6", 0.3], ["9,1", 1.4], ["10,5", 2.2],
]);
const SEALED = ["0x1f64a94c…ae0c06", "0xe3ad0747…610500", "0xf3cd6e3b…0b5533", "0x9b77d1c0…44e1a2", "0x5ab0c8fe…7d2091"];

interface Parts { el: HTMLElement; read: HTMLElement; slider: HTMLInputElement; now: HTMLElement; views: HTMLButtonElement[] }

export class Tower {
  private top = 47_000;
  private mine: [number, number] = [7, 4];
  private view: "street" | "you" = "street";
  private wins: HTMLButtonElement[][] = [];
  private labels: HTMLElement[] = [];
  private line = document.createElement("div");
  private fired = false;
  private asked = 0;

  constructor(private p: Parts) {
    for (let f = 0; f < FLOORS; f++) {
      const row = document.createElement("div");
      row.className = "floor";
      const label = document.createElement("span");
      this.labels.push(label);
      row.append(label);
      this.wins.push(Array.from({ length: ROOMS }, (_, c) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "win";
        b.addEventListener("click", () => this.click(f, c));
        row.append(b);
        return b;
      }));
      p.el.append(row);
    }
    this.line.className = "line";
    this.line.innerHTML = "<b></b>";
    p.el.append(this.line);
    p.slider.addEventListener("input", () => { this.note(null); this.paint(); });
    for (const v of p.views) v.addEventListener("click", () => {
      this.view = v.dataset.view as typeof this.view;
      for (const x of p.views) x.setAttribute("aria-pressed", String(x === v));
      this.note(null);
      this.paint();
    });
    addEventListener("resize", () => this.paint());
    this.paint();
  }

  price(top: number) { this.top = top; this.paint(); }

  private at = (f: number) => this.top * (1 - f * STEP);
  private get fall() { return (Number(this.p.slider.value) / 1000) * (FLOORS - 0.5); } // floors fallen

  private click(f: number, c: number) {
    const key = `${f},${c}`, size = LIT.get(key);
    if (this.view === "you" && size === undefined && this.fall < 0.3) {
      if (f === 0) return this.note("That floor is the price right now. Pick a lower one.");
      this.mine = [f, c];
      this.paint();
      return this.note(`Your stop now hides at <em>${usd(this.at(f))}</em>. Step outside and look for it.`);
    }
    for (const row of this.wins) for (const w of row) w.classList.remove("asked");
    this.wins[f]![c]!.classList.add("asked");
    if (size !== undefined) return this.note(f <= this.fall
      ? `Sold. Everyone knew this one was at ${usd(this.at(f))}.`
      : `Stop-loss at <em>${usd(this.at(f))}</em>, ${size} BTC. You just read a stranger's order.`);
    if (this.fired && this.isMine(f, c)) return this.note(this.soldLine());
    this.asked++;
    this.note(this.asked % 3 === 0
      ? `Dark again. This might even be the one. You would not know.`
      : `Dark. All the chain has is <code>${SEALED[(f * 3 + c) % SEALED.length]}</code> It could be anything.`);
  }

  private isMine = (f: number, c: number) => this.mine[0] === f && this.mine[1] === c;
  private soldLine = () => `The light came on at <em>${usd(this.at(this.mine[0]))}</em>. Sold 0.5 BTC. Nobody saw it coming.`;
  private note(html: string | null) { this.p.read.innerHTML = html ?? ""; this.manual = html !== null; }
  private manual = false;

  private paint() {
    const fall = this.fall, price = this.top * (1 - fall * STEP);
    this.fired = fall >= this.mine[0];
    this.p.el.classList.toggle("you", this.view === "you");
    this.labels.forEach((l, f) => { l.textContent = usd(this.at(f), 0); });
    let lost = 0;
    this.wins.forEach((row, f) => row.forEach((w, c) => {
      const size = LIT.get(`${f},${c}`), hit = f <= fall && fall > 0.3;
      const mine = this.isMine(f, c);
      if (size !== undefined && hit) lost++;
      w.classList.toggle("lit", size !== undefined && !hit);
      w.classList.toggle("gone", size !== undefined && hit);
      w.classList.toggle("mine", mine);
      w.classList.toggle("fired", mine && this.fired);
      w.setAttribute("aria-label", size !== undefined ? `Public stop at ${usd(this.at(f), 0)}` : mine && (this.fired || this.view === "you") ? `Hidden stop at ${usd(this.at(f), 0)}` : `Dark window at ${usd(this.at(f), 0)}`);
    }));
    const row = this.p.el.querySelector<HTMLElement>(".floor")!;
    this.line.style.top = `${row.offsetTop + row.offsetHeight * (0.5 + fall)}px`;
    this.line.firstElementChild!.textContent = usd(price, 0);
    this.p.now.textContent = usd(price, 0);
    this.p.slider.style.setProperty("--p", `${Number(this.p.slider.value) / 10}%`);
    this.p.slider.setAttribute("aria-valuetext", usd(price, 0));
    if (this.manual) return;
    this.p.read.innerHTML = this.fired ? this.soldLine()
      : fall > 0.3 ? `${lost} public ${lost === 1 ? "stop" : "stops"} gone. ${this.view === "you" ? "Yours is still dark, further down." : "The hidden one is still in here somewhere."}`
      : this.view === "you" ? `Yours is the outlined window, at <em>${usd(this.at(this.mine[0]))}</em>. Click another dark one to move it.`
      : `${LIT.size} stops you can read. One you cannot.`;
  }
}
