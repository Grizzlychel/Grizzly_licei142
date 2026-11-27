'use strict';
/**
 * Цепочка адресных светодиодов SK6812 / WS2812 на одном выводе — разбор сигнала по фронтам.
 *
 * Бит — импульс «1» в начале периода 1,25 мкс: короткий (SK6812 — 0,3 мкс, WS2812 — 0,4 мкс) — ноль,
 * длинный (0,6…0,9 мкс) — единица; порог 0,5 мкс подходит обоим. Пауза в «0» дольше 50 мкс (у SK6812 —
 * 80 мкс) защёлкивает принятое: первые 24 бита — первому светодиоду, следующие — второму и т. д.
 * Порядок цветов в слове — G, R, B, старший бит вперёд (SK6812, WS2812B). Лишние биты уходят дальше
 * по цепочке и здесь отбрасываются; если бит не хватает — последние светодиоды не меняются.
 */
const BIT_THRESHOLD_NS = 500;
const LATCH_NS = 50000;
const MAX_HIGH_NS = 5000;                      // «1» дольше — это не бит данных (вывод просто поднят)

class Ws2812Chain {
  constructor(count = 8) {
    this.count = count;
    this.colors = Array.from({ length: count }, () => [0, 0, 0]);
    this.version = 0;                          // растёт при каждом защёлкивании, менявшем цвета
    this.frames = 0;                           // сколько раз приняты данные
    this._bits = []; this._rise = null; this._fall = null; this._level = 0;
  }

  /** Изменение уровня на выводе в момент tNs. */
  edge(level, tNs) {
    if (level === this._level) return;
    this._level = level;
    if (level === 1) {
      if (this._fall !== null && tNs - this._fall >= LATCH_NS) this._latch();
      this._rise = tNs;
    } else if (level === 0) {
      if (this._rise !== null) {
        const w = tNs - this._rise;
        if (w <= MAX_HIGH_NS) this._bits.push(w > BIT_THRESHOLD_NS ? 1 : 0);
        else this._bits = [];
      }
      this._rise = null; this._fall = tNs;
    }
  }

  /** Вызывать периодически: пауза после последнего бита тоже защёлкивает данные. */
  poll(tNs) {
    if (this._level === 0 && this._fall !== null && this._bits.length && tNs - this._fall >= LATCH_NS) this._latch();
  }

  _latch() {
    const b = this._bits; this._bits = [];
    const n = Math.min(this.count, Math.floor(b.length / 24));
    if (!n) return;
    let changed = false;
    for (let i = 0; i < n; i++) {
      const byte = (k) => { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | b[i * 24 + k * 8 + j]; return v; };
      const rgb = [byte(1), byte(0), byte(2)];
      const c = this.colors[i];
      if (c[0] !== rgb[0] || c[1] !== rgb[1] || c[2] !== rgb[2]) { this.colors[i] = rgb; changed = true; }
    }
    this.frames++;
    if (changed) this.version++;
  }
}

module.exports = { Ws2812Chain };
