// Плоттер монитора порта: числа из строк программы превращаются в графики.
// Разбор понимает оба вида вывода: «имя:значение» через пробел, запятую или табуляцию
// (как Serial Plotter в Arduino IDE) и просто числа подряд — тогда ряды нумеруются.

/** @returns {{name:string, value:number}[]} */
export function parseSeries(line) {
  const out = [];
  const parts = String(line).trim().split(/[\s,;]+/).filter(Boolean);
  let n = 0;
  for (const p of parts) {
    const named = /^([^:]+):(-?\d+(?:\.\d+)?)$/.exec(p);
    if (named) { out.push({ name: named[1], value: +named[2] }); continue; }
    if (/^-?\d+(?:\.\d+)?$/.test(p)) { n++; out.push({ name: String(n), value: +p }); }
  }
  return out;
}

const COLORS = ['#4f8cf7', '#ffd23c', '#3ddc84', '#ff8a8a', '#c0a6ff', '#7fd6e8', '#ffa45c', '#9aa4b0'];

export class Plot {
  constructor(canvas, depth = 600) {
    this.canvas = canvas;
    this.depth = depth;
    this.series = new Map();        // имя → массив значений
  }

  clear() { this.series.clear(); this.draw(); }

  push(line) {
    const vals = parseSeries(line);
    if (!vals.length) return false;
    for (const { name, value } of vals) {
      let a = this.series.get(name);
      if (!a) { a = []; this.series.set(name, a); }
      a.push(value);
      if (a.length > this.depth) a.shift();
    }
    return true;
  }

  draw() {
    const c = this.canvas, g = c.getContext('2d');
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const all = [...this.series.values()].flat();
    if (!all.length) return;
    let lo = Math.min(...all), hi = Math.max(...all);
    if (hi - lo < 1e-9) { hi = lo + 1; lo -= 1; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const pl = 46, pr = 8, pt = 8, pb = 16;
    const x = (i, n) => pl + (n < 2 ? 0 : (i / (n - 1)) * (w - pl - pr));
    const y = (v) => pt + (1 - (v - lo) / (hi - lo)) * (h - pt - pb);

    g.strokeStyle = '#2a3039'; g.lineWidth = 1;
    g.fillStyle = '#6b7482'; g.font = '11px Inter, system-ui, sans-serif'; g.textAlign = 'right';
    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4, yy = Math.round(y(v)) + 0.5;
      g.beginPath(); g.moveTo(pl, yy); g.lineTo(w - pr, yy); g.stroke();
      g.fillText(v.toFixed(Math.abs(hi - lo) < 10 ? 2 : 0), pl - 6, yy + 4);
    }

    let k = 0;
    for (const [, a] of this.series) {
      g.strokeStyle = COLORS[k % COLORS.length]; g.lineWidth = 1.6;
      g.beginPath();
      a.forEach((v, i) => (i ? g.lineTo(x(i, a.length), y(v)) : g.moveTo(x(i, a.length), y(v))));
      g.stroke(); k++;
    }
  }

  /** Подписи рядов с цветами — для легенды. */
  legend() {
    return [...this.series.keys()].map((name, i) => ({ name, color: COLORS[i % COLORS.length] }));
  }
}
