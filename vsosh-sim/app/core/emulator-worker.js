'use strict';
// Поток эмуляции: прошивка на PicoMachine и физика робота (RobotSim) поочерёдно шагами по 1 мс
// времени эмуляции; темп — реальное время (или с множителем speed).
const fs = require('fs');
const { parentPort } = require('worker_threads');
const { PNG } = require('pngjs');
const { PicoMachine } = require('./pico-machine.js');
const { RobotSim } = require('./robot-sim.js');
const { World } = require('./world.js');
const { TourRunner } = require('./judge/runner.js');
const { Ssd1306 } = require('./ssd1306.js');
const { readText } = require('./display-text.js');
const { Ws2812Chain } = require('./ws2812.js');

const STEP_NS = 1e6;                        // шаг физики 1 мс
let m = null, robot = null, running = false, speed = 1, wall0 = 0, sim0 = 0;
let tour = null;                            // режим «Тур»: судья попытки
let display = null;                         // дисплей на шине I²C, если он есть у робота
let leds = null;                            // цепочка SK6812 на плате: { pin, chain, sent }
let displayRead = { version: -1, lines: [], at: 0 };  // прочитанный с экрана текст — пересчёт только при изменении

/**
 * Строки текста на экране робота; [] — дисплея у робота нет, погашенный экран — пустые строки.
 * lazy — для панели телеметрии: пересчитывать не чаще 4 раз в секунду, судья же всегда читает свежий кадр.
 */
function displayText(lazy = false) {
  if (!display) return [];
  if (displayRead.version !== display.version && !(lazy && performance.now() - displayRead.at < 250)) {
    const lines = display.on ? readText(display.pixels(), display.w, display.h) : new Array(display.h >> 3).fill('');
    displayRead = { version: display.version, lines, at: performance.now() };
  }
  return displayRead.lines;
}
let pinBuf = [], timer = null, flushTimer = null;
const fieldCache = new Map();
let pace = 1, paceAt = { wall: 0, nanos: 0 };

/** Текстура поля → яркость 0–255 на пиксель (для датчиков линии). */
function loadFieldGray(file, sizeMm) {
  if (fieldCache.has(file)) return fieldCache.get(file);
  const png = PNG.sync.read(fs.readFileSync(file));
  const gray = new Uint8Array(png.width * png.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = Math.round(0.299 * png.data[j] + 0.587 * png.data[j + 1] + 0.114 * png.data[j + 2]);
  }
  const f = { width_mm: sizeMm[0], height_mm: sizeMm[1], gray, wPx: png.width, hPx: png.height, pxPerMm: png.width / sizeMm[0] };
  fieldCache.set(file, f);
  return f;
}

const simTime = () => (m ? m.nanos / 1e9 : 0);

function flush() {
  if (pinBuf.length) { parentPort.postMessage({ type: 'pins', changes: pinBuf }); pinBuf = []; }
  if (m) {
    // темп: какая доля заданной скорости достигнута за последние полсекунды
    const now = performance.now();
    if (now - paceAt.wall >= 500) {
      pace = speed > 0 && paceAt.wall ? (m.nanos - paceAt.nanos) / 1e6 / (now - paceAt.wall) / speed : 1;
      paceAt = { wall: now, nanos: m.nanos };
    }
    parentPort.postMessage({ type: 'time', nanos: m.nanos, pace: running && speed > 0 ? pace : undefined });
  }
  if (robot) parentPort.postMessage({ type: 'robot', state: robot.state() });
  if (leds && m) {
    leds.chain.poll(m.nanos);
    if (leds.chain.version !== leds.sent) { leds.sent = leds.chain.version; parentPort.postMessage({ type: 'rgb', colors: leds.chain.colors }); }
  }
  if (display && (display.dirty || displayRead.version !== display.version)) parentPort.postMessage({ type: 'display', frame: display.frame(), text: displayText(true) });
  if (tour && tour.tour) {
    tour.tick(simTime());
    parentPort.postMessage({ type: 'tour', status: tour.status(simTime()) });
  }
}

/** Выполнить эмуляцию и физику до момента untilNs (кратно шагу физики). */
function advance(untilNs) {
  while (m.nanos < untilNs) {
    const next = (Math.floor(m.nanos / STEP_NS) + 1) * STEP_NS;
    m.runUntil(next);
    if (robot) robot.step(STEP_NS / 1e9);
  }
}

function loop() {
  if (!running) return;
  const target = sim0 + (performance.now() - wall0) * 1e6 * speed;
  const sliceEnd = performance.now() + 15;
  try {
    while (m.nanos < target && performance.now() < sliceEnd) advance(Math.min(target, m.nanos + STEP_NS));
  } catch (e) {
    running = false;
    parentPort.postMessage({ type: 'error', message: 'Ошибка эмуляции: ' + e.message, fatal: true });
    return;
  }
  if (target - m.nanos > 200e6) { sim0 = m.nanos; wall0 = performance.now(); }
  timer = setTimeout(loop, m.nanos >= target ? 4 : 0);
}

parentPort.on('message', async (msg) => {
  if (msg.type === 'load') {
    await World.init();
    running = false; clearTimeout(timer); clearInterval(flushTimer);
    m = new PicoMachine({ cpuHz: msg.cpuHz });
    // адресные светодиоды: сигнал разбирается здесь, в окно уходят только цвета (фронтов — сотни на кадр)
    const rgb = msg.robot && msg.robot.profile.sensors && msg.robot.profile.sensors.rgb;
    leds = rgb && Number.isInteger(rgb.pin_gpio) ? { pin: rgb.pin_gpio, chain: new Ws2812Chain(rgb.count || 8), sent: -1 } : null;
    m.on('pin', (n, lv, t) => {
      if (leds && n === leds.pin) { leds.chain.edge(lv, t); return; }
      pinBuf.push([n, lv, t]);
    });
    m.on('serial', (port, text) => parentPort.postMessage({ type: 'serial', port, text }));
    m.load(Buffer.from(msg.firmware));
    for (const [pin, high] of msg.inputs || []) m.setPin(pin, high);
    robot = null; display = null; displayRead = { version: -1, lines: [], at: 0 };
    if (msg.robot) {
      // дисплей: адрес — из профиля, шина — по выводу SDA (у RP2040 выводы GP0, GP4, GP8… — I2C0, GP2, GP6… — I2C1)
      const d = msg.robot.profile.sensors && msg.robot.profile.sensors.display;
      if (d && d.address && msg.robot.profile.mounts.items.display) {
        display = new Ssd1306();
        m.addI2CDevice((msg.robot.pins.I2C_SDA >> 1) & 1, parseInt(d.address, 16), display);
      }
      try {
        const field = loadFieldGray(msg.robot.fieldTexture, msg.robot.fieldSizeMm);
        const world = new World(msg.robot.profile, msg.robot.fieldSizeMm, msg.robot.field);
        world.setWires(msg.robot.wireSet);
        for (const c of msg.robot.cargo || []) world.addCargo(c.id, c.preset, { x: c.p[0], y: 0, z: c.p[2] }, c.yaw || 0);
        robot = new RobotSim(m, msg.robot.profile, msg.robot.pins, field, msg.robot.pose, world);
        robot.held = !!msg.robot.held;
        // судья читает экран так же, как человек: текст шрифта Adafruit GFX (core/display-text.js)
        Object.defineProperty(robot, 'display', { configurable: true, get: () => displayText() });
        tour = msg.robot.field ? new TourRunner(robot, msg.robot.field, msg.robot.profile) : null;
      } catch (e) {
        parentPort.postMessage({ type: 'error', message: 'Модель робота: ' + e.message });
      }
    }
    speed = msg.speed || 1;
    running = true; wall0 = performance.now(); sim0 = 0;
    paceAt = { wall: 0, nanos: 0 };
    flushTimer = setInterval(flush, 33);
    loop();
    parentPort.postMessage({ type: 'started' });
  } else if (msg.type === 'set-pin' && m) {
    m.setPin(msg.pin, msg.high);
  } else if (msg.type === 'teleport' && robot) {
    robot.teleport(msg.pose);
  } else if (msg.type === 'set-field' && robot) {
    robot.field = loadFieldGray(msg.fieldTexture, msg.fieldSizeMm); robot.teleport(msg.pose);
    robot.world.setTable(msg.field || { size_mm: msg.fieldSizeMm });
    // смена полигона отменяет начатую попытку: критерии и зоны у полей разные
    tour = msg.field ? new TourRunner(robot, msg.field, robot.p) : null;
    parentPort.postMessage({ type: 'tour', status: { state: 'off' } });
  } else if (msg.type === 'add-cargo' && robot) {
    robot.world.addCargo(msg.id, msg.preset, msg.pos, msg.yaw || 0);
  } else if (msg.type === 'move-cargo' && robot) {
    robot.world.moveCargo(msg.id, msg.pos, msg.yaw);
  } else if (msg.type === 'remove-cargo' && robot) {
    robot.world.removeCargo(msg.id);
  } else if (msg.type === 'hold' && robot) {
    robot.held = msg.held;
  } else if (msg.type === 'serial-in' && m) {
    m.serialWrite(msg.text);
  } else if (msg.type === 'tour') {
    if (!tour) { parentPort.postMessage({ type: 'tour', error: 'режим «Тур» недоступен: нет разметки полигона' }); return; }
    const t = simTime();
    try {
      let extra = null;
      if (msg.action === 'configure') tour.configure(msg.cfg, t);
      else if (msg.action === 'draw') extra = tour.draw(t, msg.preset);
      else if (msg.action === 'start') tour.start(t);
      else if (msg.action === 'restart') extra = tour.restart(t);
      else if (msg.action === 'finish') tour.declareFinish(t);
      else if (msg.action === 'score') extra = { result: tour.score(t), protocol: tour.protocol() };
      else if (msg.action === 'protocol') extra = { protocol: tour.protocol() };
      parentPort.postMessage({ type: 'tour', status: tour.status(t), action: msg.action, extra });
    } catch (e) {
      parentPort.postMessage({ type: 'tour', status: tour.status(t), action: msg.action, error: e.message });
    }
  } else if (msg.type === 'speed') {
    if (m) { sim0 = m.nanos; wall0 = performance.now(); }
    speed = msg.speed;
    paceAt = { wall: 0, nanos: 0 };
  }
});

module.exports = { advance };
