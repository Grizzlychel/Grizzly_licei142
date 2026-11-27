'use strict';
/**
 * Дисплей OLED на контроллере SSD1306 (128 × 64, I²C) — устройство для PicoMachine.addI2CDevice.
 *
 * Протокол (SSD1306, раздел 8.1.5): после адреса идёт управляющий байт — бит D/C (0x40) говорит, что дальше:
 * команды или данные; бит Co (0x80) — что так помечен только один следующий байт, а за ним снова управляющий.
 * Данные пишутся в память изображения: 8 страниц по 128 столбцов, байт — восемь точек столбца, младший бит сверху.
 * Понимаются оба способа вывода: по страницам (U8g2: 0xB0 + страница, столбец, данные) и сплошным потоком
 * с окном 0x21/0x22 (Adafruit SSD1306).
 */

// Команды с параметрами: сколько байт идёт следом
const ARGS = { 0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5, 0x81: 1, 0x8d: 1, 0xa3: 2, 0xa8: 1,
  0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1 };

class Ssd1306 {
  constructor(width = 128, height = 64) {
    this.w = width; this.h = height; this.pages = height >> 3;
    this.ram = new Uint8Array(this.w * this.pages);
    this.reset();
  }

  /** Состояние после подачи питания (раздел 8.5): экран погашен, развёртка не перевёрнута. */
  reset() {
    this.ram.fill(0);
    this.on = false; this.invert = false; this.allOn = false; this.contrast = 0x7f;
    this.mode = 2;                               // 0 — по строкам, 1 — по столбцам, 2 — по страницам
    this.col = 0; this.page = 0;
    this.colWin = [0, this.w - 1]; this.pageWin = [0, this.pages - 1];
    this.segRemap = false; this.comDec = false;
    this.cmd = null;                             // команда, ждущая параметры: { code, need, args }
    this.dirty = true; this.version = (this.version || 0) + 1;
  }

  // --- шина ---
  start() { this._ctl = null; }
  read() { return this.on ? 0x00 : 0x40; }      // байт состояния: бит 6 — экран погашен
  write(b) {
    if (this._ctl === null) { this._ctl = { data: !!(b & 0x40), once: !!(b & 0x80) }; return true; }
    if (this._ctl.data) this._data(b); else this._command(b);
    if (this._ctl.once) this._ctl = null;
    return true;
  }

  _data(b) {
    this.ram[this.page * this.w + this.col] = b; this.dirty = true; this.version++;
    if (this.mode === 1) {                       // по столбцам: вниз по страницам, затем следующий столбец
      if (++this.page > this.pageWin[1]) { this.page = this.pageWin[0]; if (++this.col > this.colWin[1]) this.col = this.colWin[0]; }
      return;
    }
    if (++this.col > this.colWin[1]) {
      this.col = this.colWin[0];
      if (this.mode === 0 && ++this.page > this.pageWin[1]) this.page = this.pageWin[0];
    }
  }

  _command(b) {
    if (this.cmd) {
      this.cmd.args.push(b);
      if (this.cmd.args.length === this.cmd.need) { const c = this.cmd; this.cmd = null; this._apply(c.code, c.args); }
      return;
    }
    if (ARGS[b]) { this.cmd = { code: b, need: ARGS[b], args: [] }; return; }
    this._apply(b, []);
  }

  _apply(c, a) {
    const clampCol = (v) => Math.min(this.w - 1, v & 0x7f), clampPage = (v) => Math.min(this.pages - 1, v & 0x07);
    if (c === 0x20) this.mode = a[0] & 3;
    else if (c === 0x21) { this.colWin = [clampCol(a[0]), clampCol(a[1])]; this.col = this.colWin[0]; }
    else if (c === 0x22) { this.pageWin = [clampPage(a[0]), clampPage(a[1])]; this.page = this.pageWin[0]; }
    else if (c === 0x81) this.contrast = a[0];
    else if (c <= 0x0f) this.col = clampCol((this.col & 0xf0) | c);                 // столбец, младшие 4 бита
    else if (c <= 0x1f) this.col = clampCol((this.col & 0x0f) | ((c & 0x0f) << 4)); // столбец, старшие биты
    else if (c >= 0xb0 && c <= 0xb7) this.page = clampPage(c);
    else if (c === 0xa0 || c === 0xa1) this.segRemap = c === 0xa1;
    else if (c === 0xc0 || c === 0xc8) this.comDec = c === 0xc8;
    else if (c === 0xa4 || c === 0xa5) this.allOn = c === 0xa5;
    else if (c === 0xa6 || c === 0xa7) this.invert = c === 0xa7;
    else if (c === 0xae || c === 0xaf) this.on = c === 0xaf;
    else return;                                 // прокрутка, частота, напряжения — на картинку не влияют
    this.dirty = true; this.version++;
  }

  /**
   * Картинка, как её видит человек: точки по строкам, 1 — светится. Модуль собран так, что изображение стоит
   * прямо при командах 0xA1 и 0xC8 (их и подают библиотеки); без них оно отражено — как на настоящем дисплее.
   */
  /** Картинка на стекле: по байту на точку (1 — светится), строки сверху вниз. Флаг dirty не трогает. */
  pixels() {
    const { w, h } = this, px = new Uint8Array(w * h);
    if (this.on) {
      for (let y = 0; y < h; y++) {
        const row = this.comDec ? y : h - 1 - y, page = row >> 3, bit = 1 << (row & 7);
        for (let x = 0; x < w; x++) {
          const lit = this.allOn || !!(this.ram[page * w + (this.segRemap ? x : w - 1 - x)] & bit);
          px[y * w + x] = lit !== this.invert ? 1 : 0;
        }
      }
    }
    return px;
  }

  frame() {
    this.dirty = false;
    return { w: this.w, h: this.h, on: this.on, contrast: this.contrast, px: this.pixels() };
  }
}

module.exports = { Ssd1306 };
