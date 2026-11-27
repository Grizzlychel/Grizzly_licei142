'use strict';
import * as THREE from 'three';
// Самопроверка приложения без человека: VSOSH_SELFTEST=1 | tour | nocli.
// Файл подгружается только при самопроверке, в обычной работе не читается.
// Всё, что нужно из app.js, приходит в объекте app (см. selftestCtx в app.js);
// изменяемые ссылки (robot, plot, wallGroup, led1, buttonMark, displayMesh) — как app.robot и т. д.
let app;
let $, sleep, state, camera, renderer, controls, frameTimes, cargoMeshes, markPress, DEFAULT_SKETCH, clearCargo, addCargoAhead, ctrlLocal, compileAndRun, serialAppend, setPower, setView, showTab;

export async function run(kind, ctx) {
  app = ctx;
  ({ $, sleep, state, camera, renderer, controls, frameTimes, cargoMeshes, markPress, DEFAULT_SKETCH, clearCargo, addCargoAhead, ctrlLocal, compileAndRun, serialAppend, setPower, setView, showTab } = ctx);
  if (kind === 'nocli') return selftestNoCli();
  if (kind === 'tour') return selftestTour();
  return selftest();
}

const BUTTON_SKETCH = `#include "robot_pins.h"
// SB1 на плате 5.2.1G: нажата — HIGH (подтяжка к земле на плате)
void setup() { pinMode(BTN_START, INPUT); Serial.begin(115200); }
int last = -1;
void loop() {
  int v = digitalRead(BTN_START);
  if (v != last) { Serial.print("BTN "); Serial.println(v); last = v; }
  delay(5);
}
`;
// Драйвер DRV8870: вперёд — ШИМ на IN1 и 0 на IN2, назад — наоборот
const MOTORS = `void motor(int in1, int in2, int v) {
  v = constrain(v, -255, 255);
  if (v >= 0) { analogWrite(in1, v); analogWrite(in2, 0); } else { analogWrite(in1, 0); analogWrite(in2, -v); }
}
void motors(int l, int r) { motor(MOTOR_L_IN1, MOTOR_L_IN2, l); motor(MOTOR_R_IN1, MOTOR_R_IN2, r); }
`;
const LINE_SKETCH = `// Езда по линии двумя аналоговыми датчиками (П-регулятор)
#include "robot_pins.h"
const int BASE = 150;      // базовый ШИМ
const float K = 0.18;      // коэффициент поворота
${MOTORS}
void setup() {}
void loop() {
  int l = analogRead(LINE_L), r = analogRead(LINE_R);   // на чёрном значение больше
  int u = (int)(K * (l - r));                            // линия левее — поворачиваем влево
  motors(BASE - u, BASE + u);
  delay(2);
}
`;
const PUSH_SKETCH = `// Измерить расстояние до груза, повернуть хват и толкнуть груз
#include "robot_pins.h"
#include <Servo.h>
Servo s;
${MOTORS}
long usMm() {
  digitalWrite(US_TRIG, LOW); delayMicroseconds(2); digitalWrite(US_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_TRIG, LOW);
  return pulseIn(US_ECHO, HIGH, 60000UL) * 343L / 2000L;   // мм при 343 м/с
}
void setup() {
  Serial.begin(115200);
  pinMode(US_TRIG, OUTPUT); pinMode(US_ECHO, INPUT);
  s.attach(SERVO_PIN, 500, 2500); s.write(90); delay(600);
  Serial.print("US "); Serial.println(usMm());
  Serial.print("IR "); Serial.println(analogRead(IR_SHARP));
  s.write(60); delay(500);            // повернуть хват
  motors(120, 120); delay(1500); motors(0, 0);
  Serial.println("DONE");
}
void loop() {}
`;
async function waitSim(ns, maxMs = 30000) { const t0 = performance.now(); while (state.simNanos < ns && performance.now() - t0 < maxMs) await sleep(50); }
// щелчок мышью по органу управления на модели (через проекцию его точки на экран)
function clickAt(ctrl, phase) {
  const p = ctrlLocal(ctrl); p.y = (ctrl.position_mm[2]) / 1000;
  const w = app.robot.localToWorld(p.clone()).project(camera);
  const r = renderer.domElement.getBoundingClientRect();
  const x = r.left + (w.x + 1) / 2 * r.width, y = r.top + (1 - w.y) / 2 * r.height;
  const target = phase === 'down' ? renderer.domElement : window;
  target.dispatchEvent(new PointerEvent(phase === 'down' ? 'pointerdown' : 'pointerup', { clientX: x, clientY: y, bubbles: true }));
}
async function selftest() {
  const rep = {};
  const c = app.robot.position.clone();
  // вид сверху на корму робота, где тумблер и кнопка
  camera.position.set(c.x + 0.12, 0.42, c.z + 0.05); controls.target.copy(c); controls.update();
  await sleep(300);
  // 1. Кнопка: нажать и отпустить щелчком по модели
  state.editor.setValue(BUTTON_SKETCH);
  rep.buttonCompiled = await compileAndRun();
  await waitSim(0.5e9);
  clickAt(state.profile.controls.button, 'down');
  let t = state.simNanos; await waitSim(t + 0.3e9);
  rep.buttonMarkPressed = app.buttonMark ? app.buttonMark.material === markPress : $('btnRobot').classList.contains('pressed');
  clickAt(state.profile.controls.button, 'up');
  { const w0 = performance.now(); while (!state.serialLines.some((l) => l[1] === 'BTN 1') && performance.now() - w0 < 2000) await sleep(20); }
  rep.buttonSerial = state.serialLines.map((l) => l[1]);
  rep.buttonLatencyMs = (state.btnLat || []).map((x) => ({ action: x.down ? 'нажатие' : 'отпускание', wallMs: x.latWallMs }));
  // 2. Тумблер: выключить щелчком по модели — время эмуляции стоит; включить — программа начинается заново
  clickAt(state.profile.controls.power_switch, 'down'); clickAt(state.profile.controls.power_switch, 'up');
  await sleep(300); const tOff = state.simNanos; await sleep(1000);
  rep.powerOff = { power: state.power, simSecondsAtOff: +(tOff / 1e9).toFixed(3), simFrozen: state.simNanos === tOff };
  clickAt(state.profile.controls.power_switch, 'down'); clickAt(state.profile.controls.power_switch, 'up');
  await waitSim(0.5e9);
  rep.powerOn = { power: state.power, simSecondsNow: +(state.simNanos / 1e9).toFixed(3), serialFromStart: state.serialLines.map((l) => l[1]) };
  // 3. Виды камеры и перемещение робота мышью во время работы программы
  const toScreen = (v) => { const w = v.clone().project(camera); const r = renderer.domElement.getBoundingClientRect(); return [r.left + (w.x + 1) / 2 * r.width, r.top + (1 - w.y) / 2 * r.height]; };
  const pe = (target, type, [x, y]) => target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
  setView('top'); await sleep(400); await window.sim.capture('view_top');
  const from = app.robot.position.clone(), to = new THREE.Vector3(0.30, 0, 0.10);
  const runningBefore = state.power;
  pe(renderer.domElement, 'pointerdown', toScreen(from));
  pe(window, 'pointermove', toScreen(from.clone().lerp(to, 0.5)));
  pe(window, 'pointermove', toScreen(to));
  pe(window, 'pointerup', toScreen(to));
  for (let i = 0; i < 9; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
  rep.drag = { from: from.toArray().map((v) => +v.toFixed(3)), to: app.robot.position.toArray().map((v) => +v.toFixed(3)),
    errorMm: +(app.robot.position.distanceTo(to) * 1000).toFixed(1), headingDeg: +THREE.MathUtils.radToDeg(app.robot.rotation.y).toFixed(1), powerStayedOn: runningBefore && state.power };
  await sleep(200); await window.sim.capture('view_top_moved');
  setView('chase'); await sleep(800); await window.sim.capture('view_chase');
  setView('overview'); await sleep(400); await window.sim.capture('view_overview');
  // 3а. Езда по линии с физикой: горизонталь поля дня 1 (Y = 615–644 мм), старт со смещением 12 мм и курсом 4°
  app.robot.position.set((520 - 1250) / 1000, 0, (641.5 - 750) / 1000); app.robot.rotation.set(0, THREE.MathUtils.degToRad(4), 0);
  state.editor.setValue(LINE_SKETCH);
  rep.lineCompiled = await compileAndRun();
  let lineMax = 0, lineLate = 0;
  const tl0 = performance.now();
  while (state.simNanos < 4e9 && performance.now() - tl0 < 30000) {
    await sleep(30);
    const r = state.robotState; if (!r) continue;
    const dev = Math.abs(r.z * 1000 + 750 - 629.5);
    lineMax = Math.max(lineMax, dev); if (state.simNanos > 1.5e9) lineLate = Math.max(lineLate, dev);
  }
  rep.line = { maxDevMm: +lineMax.toFixed(1), devAfter1_5sMm: +lineLate.toFixed(1), reachedXmm: state.robotState ? Math.round(state.robotState.x * 1000 + 1250) : null,
    sensors: $('sensLine').textContent, encoders: $('sensEnc').textContent };
  setView('top'); await sleep(400); await window.sim.capture('line_follow');
  // 3б. Часть Б: груз перед роботом, Sharp и ультразвук, сервопривод с проволокой, толкание
  await setPower(false);
  clearCargo();
  app.robot.position.set(-0.20, 0, 0.45); app.robot.rotation.set(0, 0, 0);       // свободное место поля, смотрит вправо
  const cid = addCargoAhead();
  const c0 = cargoMeshes.get(cid).mesh.position.clone();
  state.editor.setValue(PUSH_SKETCH);
  rep.pushCompiled = await compileAndRun();
  const tp0 = performance.now();
  while (!state.serialLines.some((l) => l[1] === 'DONE') && performance.now() - tp0 < 30000) await sleep(50);
  await waitSim(state.simNanos + 0.5e9);
  const val = (tag) => { const l = state.serialLines.map((x) => x[1]).find((x) => x.startsWith(tag)); return l ? Number(l.split(' ')[1]) : null; };
  const c1 = cargoMeshes.get(cid).mesh.position;
  rep.push = { usMm: val('US'), irAdc: val('IR'), cargoMovedMm: Math.round((c1.x - c0.x) * 1000), servoDeg: +state.servoAngle.toFixed(1),
    hud: { sharp: $('sensSharp').textContent, us: $('sensUs').textContent, servo: $('sensServo').textContent } };
  setView('close'); await sleep(500); await window.sim.capture('servo_cargo');
  // 4. Скетч по умолчанию: светодиод на плате Pico (GP25), счётчик в Serial
  state.editor.setValue(DEFAULT_SKETCH);
  rep.compiled = await compileAndRun();
  await waitSim(3.6e9);
  const per = (edges) => { const r = edges.filter((e) => e[0] === 1).map((e) => e[1]); return r.slice(1).map((x, i) => +((x - r[i]) / 1e6).toFixed(3)); };
  rep.ledPeriodsMs = per(state.ledEdges);
  rep.led18PeriodsMs = per(state.led1Edges);
  rep.serial = state.serialLines.map((l) => l[1]);
  rep.robotLoaded = !!app.robot; rep.field = state.field && state.field.id;
  rep.led18World = app.led1 ? app.led1.group.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(4)) : null;
  // снимок: крупно светодиод, если он есть в профиле (у «БУБЫ» отдельного светодиода нет — светит Pico)
  if (app.led1) {
    const lp = app.led1.group.getWorldPosition(new THREE.Vector3());
    camera.position.set(lp.x + 0.16, lp.y + 0.14, lp.z + 0.12); controls.target.copy(lp); controls.update();
    const t0 = performance.now(); while (!$('led18').classList.contains('on') && performance.now() - t0 < 3000) await sleep(20);
    await sleep(60);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // кадр со светящимся светодиодом
    rep.led18LitInSnapshot = $('led18').classList.contains('on');
  }
  const ft = frameTimes.slice().sort((a, b) => a - b);
  rep.frameMs = { median: +ft[Math.floor(ft.length / 2)].toFixed(1), max: +ft[ft.length - 1].toFixed(1), note: 'длительность кадра 3D в среде проверки (программная отрисовка без видеокарты)' };
  await window.sim.selftestDone(rep);
}

// Самопроверка без arduino-cli: компиляция должна открыть окно настроек с понятной подсказкой
/** Проверка интерфейса без компиляции: панель заданий, телеметрия, модель робота. */
async function selftestTour() {
  const rep = { panel: !!$('tourPanel'), errors: [] };
  // предупреждение ResizeObserver безвредно и к работе приложения отношения не имеет
window.addEventListener('error', (e) => { if (!/ResizeObserver/.test(e.message)) rep.errors.push(String(e.message)); });
  // экран робота: проверочный кадр — рамка и буква «F» в левом верхнем углу (видно, что картинка не отражена)
  if (!$('hudScreenRow').hidden) {
    const px = new Uint8Array(128 * 64);
    const dot = (x, y) => { px[y * 128 + x] = 1; };
    for (let x = 0; x < 128; x++) { dot(x, 0); dot(x, 63); }
    for (let y = 0; y < 64; y++) { dot(0, y); dot(127, y); }
    for (let y = 8; y < 40; y++) for (let x = 8; x < 12; x++) dot(x, y);
    for (let x = 8; x < 32; x++) for (let y = 8; y < 12; y++) dot(x, y);
    for (let x = 8; x < 24; x++) for (let y = 22; y < 26; y++) dot(x, y);
    app.drawScreen({ w: 128, h: 64, on: true, px });
    const c = $('hudScreen').getContext('2d').getImageData(9, 9, 1, 1).data, c2 = $('hudScreen').getContext('2d').getImageData(100, 40, 1, 1).data;
    rep.screen = { shown: true, litPixel: c[2] === 255, darkPixel: c2[2] < 32 };
  }
  $('btnRobot2').dispatchEvent(new PointerEvent('pointerdown'));
  rep.hudButtons = { first: $('btnRobot').textContent, second: $('btnRobot2').hidden ? null : $('btnRobot2').textContent,
    secondPressed: !$('btnRobot2').hidden && $('btnRobot2').classList.contains('pressed') && !!state.button2Down };
  $('btnRobot2').dispatchEvent(new PointerEvent('pointerup'));
  // адресные светодиоды: цвета от потока эмуляции — на модели и в телеметрии
  if (!$('rgbRow').hidden) {
    app.setRgb([[255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 0, 0], [40, 40, 0], [0, 0, 0], [0, 0, 0], [3, 0, 3]]);
    const dots = $('rgbLeds').children;
    rep.rgb = { dots: dots.length, red: dots[0].style.background, off: dots[3].style.background === '',
      onModel: app.rgbLeds.length, lit: app.rgbLeds.filter((l) => l.group.visible).length };
  }
  {                                               // вкладки файлов скетча
    const T = app.tabs, keepMain = T.mainCode(), keepFiles = T.tabFiles();
    $('fileTabs').querySelector('.add').click(); await sleep(50);
    const inp = $('fileTabs').querySelector('input');
    inp.value = 'bad name.h'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const badRefused = !!$('fileTabs').querySelector('input') && /латиница/.test($('fileTabs').querySelector('.hint').textContent);
    inp.value = 'util.h'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); await sleep(50);
    const added = T.tabFiles().some((f) => f.name === 'util.h') && state.editor.getModel() === state.files[state.files.length - 1].model;
    state.editor.setValue('#pragma once\nint twice(int x) { return 2 * x; }\n');
    $('hud').classList.add('collapsed'); await sleep(200); await window.sim.capture('ui_file_tabs'); $('hud').classList.remove('collapsed');
    T.selectTab(0);
    const mainBack = state.editor.getValue() === keepMain;
    T.showBuildMarks('/tmp/x/sketch/util.h:2:5: error: тест\n/tmp/x/sketch/sketch.ino:1:1: warning: тест\n');
    const errTab = [...$('fileTabs').children].find((t) => t.textContent.startsWith('util.h'));
    const marked = !!errTab && errTab.classList.contains('err') && state.editor.getModel() === state.files.find((f) => f.name === 'util.h').model;
    const marks = monaco.editor.getModelMarkers({ owner: 'arduino' }).length;
    const conf = window.confirm; window.confirm = () => true;
    T.closeTab(state.files.findIndex((f) => f.name === 'util.h')); window.confirm = conf;
    T.showBuildMarks('');
    rep.fileTabs = { badRefused, added, mainBack, marked, marks, closed: !T.tabFiles().some((f) => f.name === 'util.h') };
    // переход к объявлению: из основного файла — в функцию на вкладке и в распиновку робота
    T.selectTab(0);
    state.editor.setValue('#include "nav.h"\nvoid setup() { pinMode(BTN_1, INPUT); }\nvoid loop() { int k = triple(2); k++; }\n');
    T.addTab('nav.h', '#pragma once\n// утроить\nint triple(int x) { return 3 * x; }\n', false);
    const goTo = async (line, word) => {
      const col = state.editor.getModel().getLineContent(line).indexOf(word) + 2;
      state.editor.setPosition({ lineNumber: line, column: col });
      state.editor.trigger('selftest', 'editor.action.revealDefinition', {}); await sleep(600);
      const f = state.files[state.files.findIndex((q) => q.model === state.editor.getModel())];
      return { file: f && f.name, line: state.editor.getPosition().lineNumber, ro: !!(f && f.readonly) };
    };
    const toFn = await goTo(3, 'triple');
    T.selectTab(0);
    const toLocal = await goTo(3, 'k++');
    T.selectTab(0);
    const toPin = await goTo(2, 'BTN_1');
    rep.codeNav = { toFn, toLocal, toPin };
    for (const n of ['robot_pins.h', 'nav.h']) { const k = state.files.findIndex((q) => q.name === n); if (k > 0) { const c = window.confirm; window.confirm = () => true; T.closeTab(k); window.confirm = c; } }
    T.selectTab(0); state.editor.setValue('void setup(){Serial.begin(115200);}\nvoid loop(){}\n');
    await state.editor.getAction('editor.action.formatDocument').run(); await sleep(300);
    rep.autoformat = state.editor.getValue().startsWith('void setup() {\n  Serial.begin(115200);\n}');
    T.setSketch(keepMain, keepFiles);
  }
  {                                               // окно библиотек открывается и закрывается (без arduino-cli — пояснение)
    $('btnLibs').click(); await sleep(1500);
    rep.libs = { open: $('libs').open, installedText: $('libInstalled').textContent.slice(0, 60) };
    await window.sim.capture('ui_libs');
    $('libClose').click(); await sleep(100); rep.libs.closed = !$('libs').open;
  }
  {                                               // задания и судья сворачиваются и разворачиваются
    const t = $('tourPanel'), was = t.classList.contains('collapsed');
    $('tourToggle').click(); const c1 = t.classList.contains('collapsed') !== was;
    const hiddenBody = getComputedStyle(t.querySelector('.tourBody')).display === 'none';
    $('tourToggle').click(); rep.tourCollapse = { toggled: c1, bodyHidden: hiddenBody || was, back: t.classList.contains('collapsed') === was };
  }
  if (app.voltmeter) {                            // вольтметр: цифры на стенке и строка «Аккумулятор»
    app.drawVoltmeter(app.batteryVolts({ current: { L: 1, R: 1 } }));
    rep.voltmeter = { text: $('sensBatt').textContent, shown: app.voltmeter.shown, hud: !$('voltRow').hidden };
  }
  $('hud').classList.add('collapsed');            // снимок робота — без панели поверх него
  setView('close'); await sleep(900);
  await window.sim.capture('robot_close');
  // крупно скользящая опора на торце левой балки (там, где её видно со стороны)
  const sp = state.profile.geometry && state.profile.geometry.supports;
  if (app.robot && sp && sp.length > 1) {
    const f = sp[1].position_mm || sp[1];
    const sv = app.robot.localToWorld(new THREE.Vector3(f[0] / 1000, 0.028, -f[1] / 1000));
    const cv = app.robot.localToWorld(new THREE.Vector3(f[0] / 1000 + 0.10, 0.05, -f[1] / 1000 - 0.12));
    camera.position.copy(cv); controls.target.copy(sv); controls.update(); await sleep(500);
    await window.sim.capture('robot_support');
  }
  if (app.voltmeter) {                            // крупно задняя стенка: вольтметр, гнездо питания, кнопка
    const F = app.voltmeter.mesh.position;
    const lp = app.robot.localToWorld(F.clone().add(new THREE.Vector3(0, 0.005, -0.04)));
    const cp = app.robot.localToWorld(F.clone().add(new THREE.Vector3(-0.17, 0.09, -0.06)));
    camera.position.copy(cp); controls.target.copy(lp); controls.update(); await sleep(400);
    await window.sim.capture('robot_rear');
    app.drawVoltmeter(null);
  }
  if (app.rgbLeds.length) {                       // крупно светодиоды на плате
    const L = app.rgbLeds[3].group.position;
    const lp = app.robot.localToWorld(L.clone()), cp = app.robot.localToWorld(L.clone().add(new THREE.Vector3(-0.07, 0.06, 0.03)));
    camera.position.copy(cp); controls.target.copy(lp); controls.update(); await sleep(400);
    await window.sim.capture('robot_rgb');
  }
  $('hud').classList.remove('collapsed');
  rep.display = !!app.displayMesh;
  setView('top'); await sleep(500);
  rep.field = { id: state.field && state.field.id, title: $('field').selectedOptions[0] && $('field').selectedOptions[0].textContent,
    count: $('field').options.length };
  rep.robotFile = state.profileFile;
  rep.tasks = { visible: $('tourPanel').style.display !== 'none', count: $('tourTask').options.length,
    option: $('tourTask').selectedOptions[0] && $('tourTask').selectedOptions[0].textContent,
    text: ($('tourTaskText').textContent || '').slice(0, 60) };
  await window.sim.capture('ui_tasks');
  // телеметрия: свернуть и развернуть
  $('hudToggle').click(); await sleep(300);
  rep.hudCollapsed = $('hud').classList.contains('collapsed');
  await window.sim.capture('ui_hud_collapsed');
  $('hudToggle').click(); await sleep(300);
  rep.hudRestored = !$('hud').classList.contains('collapsed');

  // плоттер: подаём строки как от программы и смотрим, что ряды разобрались
  showTab('plot');
  for (let i = 0; i < 160; i++) {
    const a = 500 + 300 * Math.sin(i / 9), b = 90 + 8 * Math.sin(i / 3), c = 240 - i;
    serialAppend(`l:${a.toFixed(0)} r:${b.toFixed(0)} us:${c}\n`);
  }
  await sleep(300);
  rep.plot = { series: app.plot ? app.plot.legend().map((x) => x.name) : null, legend: $('plotLegend').children.length };
  await window.sim.capture('ui_plot');

  // темп и пауза
  document.querySelector('#speed button[data-speed="4"]').click(); await sleep(120);
  rep.speed4 = document.querySelector('#speed button[data-speed="4"]').classList.contains('active');
  $('btnPause').click(); await sleep(120);
  rep.paused = $('btnPause').classList.contains('on');
  $('btnPause').click(); await sleep(120);
  rep.resumed = !$('btnPause').classList.contains('on');
  document.querySelector('#speed button[data-speed="1"]').click();

  // границы панелей
  rep.splits = { v: !!$('splitV'), h: !!$('splitH'),
    left: getComputedStyle(document.documentElement).getPropertyValue('--left').trim() };
  showTab('serial');

  // другое поле: стол, бортики и список полигонов
  if (state.info.fields.includes('slalom-po-linii')) {
    $('field').value = 'slalom-po-linii'; await $('field').onchange(); await sleep(900);
    rep.other = { id: state.field.id, size: state.field.size_mm, line: state.field.line_width_mm,
      walls: !!app.wallGroup, tasks: $('tourPanel').style.display !== 'none' };
    setView('top'); await sleep(500);
    await window.sim.capture('ui_slalom');
    $('field').value = 'zakl-2026-day1'; await $('field').onchange(); await sleep(700);
  }

  // поле с предметами: кегли должны появиться в сцене и стоять на своих местах
  for (const id of ['kegelring-makro', 'inversnaya-liniya']) {
    if (!state.info.fields.includes(id)) continue;
    $('field').value = id; await $('field').onchange(); await sleep(900);
    const objs = state.field.objects || [];
    rep.fields = rep.fields || {};
    rep.fields[id] = { size: state.field.size_mm, zones: (state.field.zones || []).length,
      objects: objs.length, meshes: app.objectMeshes.size,
      tasks: $('tourPanel').style.display !== 'none' ? $('tourTask').options.length : 0,
      task: $('tourTaskText').textContent.slice(0, 40) };
    setView('overview'); await sleep(400);
    await window.sim.capture('ui_' + id.replace(/-/g, '_'));
    if (objs.length) {
      // без компилятора прошивки нет, а физике нужен работающий контроллер:
      // подставляем холостую прошивку — бесконечный цикл (команда «b .» ядра Cortex-M0+)
      if (!state.firmware) { state.firmware = new Uint8Array([0xFE, 0xE7, 0xFE, 0xE7]); state.cpuHz = 125e6; rep.idleFirmware = true; }
      // физика: кегли не должны проваливаться и разъезжаться сами
      const before = app.objectMeshes.get(objs[0].id).position.clone();
      await setPower(true); await sleep(1200);
      const after = app.objectMeshes.get(objs[0].id).position;
      rep.fields[id].stable = { dy: +(after.y - before.y).toFixed(4), moved: +before.distanceTo(after).toFixed(4) };
      // жеребьёвка из разметки: после неё каждая кегля стоит в центре одной из зон-положений
      if ((state.field.tasks || []).some((t) => t.lottery)) {
        // как у человека: питание включено, сразу «Жеребьёвка» (попытка начинается сама)
        $('tourDraw').click(); await sleep(900);
        const [W, H] = state.field.size_mm;
        const pos = state.field.zones.filter((z) => /^POS/.test(z.id));
        const spot = (o) => { const m = app.objectMeshes.get(o.id);
          const x = (m.position.x + W / 2000) * 1000, y = (m.position.z + H / 2000) * 1000;
          return pos.find((z) => Math.hypot(z.center[0] - x, z.center[1] - y) < 2); };
        const spots = objs.map(spot);
        rep.fields[id].lottery = { power: state.power, onPosition: spots.filter(Boolean).length,
          distinct: new Set(spots.filter(Boolean).map((z) => z.id)).size,
          // до жребия кегли стоят в наружном ряду; после — хотя бы одна должна переехать
          moved: objs.filter((o, i) => !spots[i] || Math.hypot(spots[i].center[0] - o.center[0], spots[i].center[1] - o.center[1]) > 2).length,
          text: $('tourLot').textContent.slice(0, 60) };
        await window.sim.capture('ui_lottery');
      }
      await setPower(false);
    }
  }
  $('field').value = 'zakl-2026-day1'; await $('field').onchange(); await sleep(700);

  // профиль робота сохранили в редакторе: модель берётся заново, робот остаётся на своём месте
  {
    app.robot.position.x += 0.123; app.robot.rotation.y = 0.5;
    const at = app.robot.position.clone(), old = app.robot;
    await app.loadRobot(state.profileFile);
    rep.robotReload = { replaced: app.robot !== old, oldRemoved: !app.scene.children.includes(old),
      inScene: app.scene.children.includes(app.robot),
      poseKept: app.robot.position.distanceTo(at) < 1e-6 && Math.abs(app.robot.rotation.y - 0.5) < 1e-6 };
  }
  // робот загружается без ошибок: модель, сервоприводы, метки кнопок
  {
    await app.loadRobot(state.profileFile); await sleep(300);
    await window.sim.capture('robot_' + state.profileFile.replace(/\.json$/, ''));
    rep.robot = { inScene: app.scene.children.includes(app.robot), meshes: (() => { let n = 0; app.robot.traverse((x) => { if (x.isMesh) n++; }); return n; })(),
      pins: Object.keys(state.pinDefines || {}).length };
  }
  {
    const sz = renderer.getDrawingBufferSize(new (camera.position.constructor)());
    rep.render = { buffer: [sz.x, sz.y], triangles: renderer.info.render.triangles };
  }
  await window.sim.selftestDone(rep);
}

async function selftestNoCli() {
  const ok = await compileAndRun();
  await sleep(1500);
  await window.sim.selftestDone({
    compiled: ok, settingsOpen: $('settings').open, cliText: $('setCli').textContent,
    status: $('status').textContent, buildLog: $('build').textContent,
  });
}
