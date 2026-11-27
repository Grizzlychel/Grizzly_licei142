// Интерфейс симулятора: редактор, компиляция, монитор порта, 3D-сцена.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { registerArduino, parsePinDefines, parseBuildErrors } from './arduino-lang.js';
import { Plot } from './plotter.js';
import { mergeStatic } from './model-merge.js';
import { findDefinitions, occurrences } from './code-nav.js';

const $ = (id) => document.getElementById(id);
// Скетч по умолчанию для «БУБЫ» (плата 5.2.1G): выводы — по именам из robot_pins.h
const DEFAULT_SKETCH = `// Проверка: светодиод на плате Pico мигает раз в секунду,
// в монитор порта выводятся счётчик и состояние кнопки SB1.
#include "robot_pins.h"

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  pinMode(BTN_1, INPUT);
  Serial.begin(115200);
}

int n = 0;

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  Serial.print("tick ");
  Serial.print(n++);
  Serial.print("  SB1: ");
  Serial.println(digitalRead(BTN_1));
}
`;

const state = { info: null, editor: null, sketchPath: null, ledEdges: [], serialLines: [], simNanos: 0 };

// ---------- Редактор (Monaco, без сети) ----------
function initEditor() {
  return new Promise((resolve) => {
    window.require.config({ paths: { vs: '../node_modules/monaco-editor/min/vs' } });
    window.require(['vs/editor/editor.main'], () => {
      const saved = localStorage.getItem('sketch');
      state.editor = monaco.editor.create($('editor'), {
        value: saved || DEFAULT_SKETCH, language: 'cpp', theme: 'vs-dark', automaticLayout: true,
        fontSize: 14, minimap: { enabled: false }, tabSize: 2,
      });
      initFileTabs();
      state.editor.onDidChangeModelContent(() => saveTabsLocal());
      state.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveSketch());
      state.editor.addCommand(monaco.KeyCode.F5, () => compileAndRun());
      // автоформат: Ctrl+T — как в Arduino IDE; Shift+Alt+F и пункт меню «Format Document» — штатные Monaco
      monaco.languages.registerDocumentFormattingEditProvider('cpp', {
        async provideDocumentFormattingEdits(model) {
          const f = state.files.find((t) => t.model === model);
          const r = await window.sim.formatCode(model.getValue(), f && f.name !== 'sketch.ino' ? f.name : 'sketch.ino');
          if (!r.ok) { setStatus('Автоформат не удался: ' + r.error, 'err'); return []; }
          return r.code === model.getValue() ? [] : [{ range: model.getFullModelRange(), text: r.code }];
        },
      });
      state.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyT, () => state.editor.getAction('editor.action.formatDocument').run());
      registerCodeNav();
      // подсказки: функции Arduino и выводы из распиновки робота
      // список выводов общий для подсказок и меняется на месте при смене робота
      state.pinDefines = {};
      try { registerArduino(monaco, state.pinDefines); } catch (e) { console.warn('подсказки:', e); }
      resolve();
    });
  });
}

// ---------- 3D-сцена ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2c30);
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
// Три уровня графики (Настройки → Графика), выбор запоминается; сглаживание задаётся при создании рендерера,
// поэтому смена уровня перезагружает окно.
//   высокая  — сглаживание, разрешение экрана (до ×2), тени от солнца, чёткие текстуры; кадры без ограничения;
//   средняя  — сглаживание, разрешение 1:1, без теней; до 60 кадров;
//   экономная — для слабых ПК: без сглаживания, сцена в 0,75 разрешения, до 30 кадров, текстуры без фильтрации.
// На всех уровнях сцена в покое (питание выключено, камеру и робота не трогают дольше 1,5 с) перерисовывается
// реже — 5 раз в секунду: видеокарта и процессор отдыхают, пока ничего не меняется.
const GFX = {
  high: { aa: true, ratio: Math.min(window.devicePixelRatio || 1, 2), frameMs: 0, aniso: 8, shadows: true },
  normal: { aa: true, ratio: 1, frameMs: 1000 / 60 - 2, aniso: 4, shadows: false },
  low: { aa: false, ratio: 0.75, frameMs: 1000 / 30 - 2, aniso: 1, shadows: false },
};
const gfxMode = (() => {
  const once = window.sim.gfxOnce;      // VSOSH_GFX=low|normal|high — на один запуск, для замеров
  let m = once;
  try { m = m || localStorage.getItem('gfx'); } catch { /* по умолчанию */ }
  return GFX[m] ? m : 'normal';
})();
const gfx = GFX[gfxMode];
const gfxLow = gfxMode === 'low';
const FRAME_MIN_MS = gfx.frameMs;
const IDLE_FRAME_MS = 200, IDLE_AFTER_MS = 1500;
let lastActivity = performance.now();
const poke = () => { lastActivity = performance.now(); };   // что-то изменилось — рисовать с полной частотой
const renderer = new THREE.WebGLRenderer({ antialias: gfx.aa, preserveDrawingBuffer: true, powerPreference: gfxLow ? 'low-power' : 'high-performance' });
renderer.setPixelRatio(gfx.ratio);
if (gfx.shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('view').appendChild(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1, 3, 2); scene.add(sun);
if (gfx.shadows) {                                   // тень на всё поле: до 3 × 3 м
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 8 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.002;
}
controls.addEventListener('change', poke);
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown']) window.addEventListener(ev, poke, { passive: true });

let fieldMesh = null, robot = null, led1 = null;
// Светодиод 5 мм на макетной плате: красный, полупрозрачный; при «1» на выводе — светится
const ledMatOff = new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: 0.25, transparent: true, opacity: 0.85 });
const ledMatOn = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff2020, emissiveIntensity: 2.5, roughness: 0.25 });

function resize() {
  const el = $('view'); const w = el.clientWidth, h = el.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($('view'));

// Поле: мм, начало — левый верхний угол, X вправо, Y вниз → сцена: x = X−W/2, z = Y−H/2 (м), y вверх
function fieldToScene(field, X, Y) { return new THREE.Vector3((X - field.size_mm[0] / 2) / 1000, 0, (Y - field.size_mm[1] / 2) / 1000); }

let wallGroup = null;

async function loadField(id) {
  const field = await window.sim.readJson(`fields/${id}/field.json`);
  if (fieldMesh) scene.remove(fieldMesh);
  if (wallGroup) { scene.remove(wallGroup); wallGroup = null; }
  const [W, H] = field.size_mm;
  const tex = await new THREE.TextureLoader().loadAsync(state.info.rootUrl + `fields/${id}/${field.texture}`);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = gfx.aniso;
  fieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(W / 1000, H / 1000), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  fieldMesh.rotation.x = -Math.PI / 2;
  fieldMesh.receiveShadow = gfx.shadows;
  scene.add(fieldMesh);

  // стол и бортики — по той же разметке, что и физика
  const t = window.fieldImport.resolveTable(field);
  wallGroup = new THREE.Group();
  if (t.table_mm[0] > W || t.table_mm[1] > H) {
    const top = new THREE.Mesh(new THREE.PlaneGeometry(t.table_mm[0] / 1000, t.table_mm[1] / 1000),
      new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.95 }));
    top.rotation.x = -Math.PI / 2; top.position.y = -0.0005;
    fieldMesh.position.y = 0.0005;
    wallGroup.add(top);
  }
  if (t.walls) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.8 });
    for (const p of t.walls.parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...p.size), mat);
      m.position.set(...p.center);
      wallGroup.add(m);
    }
  }
  if (wallGroup.children.length) scene.add(wallGroup); else wallGroup = null;
  loadObjects(field);
  state.field = field;
  placeRobotAtStart();
  setView(state.view || 'overview');
  if (typeof tourApplyField === 'function' && tourApplyField()) tourConfigure();
}

function startPose(field) {
  // своё место старта поля: field.start = { zone, yaw_deg }; иначе — как у полей ЗЭ 2026
  const own = field.start && field.start.zone && field.zones.find((q) => q.id === field.start.zone);
  const z = own || field.zones.find((q) => q.id === 'START_BLUE') || field.zones.find((q) => q.id === 'CAPITAL');
  if (!z) return fieldToScene(field, field.size_mm[0] / 2, field.size_mm[1] / 2);
  if (z.rect) return fieldToScene(field, z.rect[0] + z.rect[2] / 2, z.rect[1] + z.rect[3] / 2);
  return fieldToScene(field, z.center[0], z.center[1]);
}

function robotPose() { return { x: robot.position.x, z: robot.position.z, yaw: robot.rotation.y }; }
/** Сообщить физике новое положение (перетаскивание, поворот, «На старт»). */
function sendPose() { if (state.power && robot) window.sim.robot({ type: 'teleport', pose: robotPose() }); }
function placeRobotAtStart() {
  if (!robot || !state.field) return;
  const p = startPose(state.field);
  robot.position.set(p.x, 0, p.z);
  const yaw = state.field.start && state.field.start.yaw_deg != null ? state.field.start.yaw_deg : 90;
  robot.rotation.set(0, THREE.MathUtils.degToRad(yaw), 0);   // по умолчанию перед робота (+X модели) — к верхнему краю поля
  sendPose();
}

/** Под какой контроллер собирать скетч выбранного робота. */
const ROBOT_FILE = 'robot-buba-2627.json';   // профиль робота «БУБА»
function simBoard() { return (state.profile && state.profile.controller && state.profile.controller.sim_board) || 'pico'; }

/** Подсказки по выводам — из файла распиновки выбранного робота. */
async function loadPins(profileFile) {
  const { text } = await window.sim.robotPins(profileFile);
  state.pinsText = text;
  if (window.monaco) {                                  // распиновка — для перехода к объявлению (только чтение)
    const uri = monaco.Uri.parse('file:///robot/robot_pins.h'), m = monaco.editor.getModel(uri);
    if (m) m.setValue(text); else monaco.editor.createModel(text, 'cpp', uri);
  }
  if (!state.pinDefines) state.pinDefines = {};
  for (const k of Object.keys(state.pinDefines)) delete state.pinDefines[k];
  Object.assign(state.pinDefines, parsePinDefines(text));
}

async function loadRobot(profileFile) {
  // повторная загрузка (профиль изменили в редакторе): прежняя модель уходит, место на поле остаётся
  const was = robot ? { p: robot.position.clone(), r: robot.rotation.y } : null;
  if (robot) scene.remove(robot);
  state.profileFile = profileFile;
  const prof = await window.sim.readJson(`robots/${profileFile}`);
  const gltf = await new GLTFLoader().loadAsync(state.info.rootUrl + 'models/' + prof.model_glb.file.split('/').pop());
  const model = mergeStatic(gltf.scene);    // тысячи частей из STEP → по одной сетке на материал
  // В GLB из OpenCascade не задан metallicFactor, а по стандарту glTF он равен 1 —
  // детали выглядели бы металлическими и тёмными. Пластик, текстолит, резина — неметаллы.
  model.traverse((o) => { if (o.isMesh && o.material) { o.material.metalness = 0; o.material.roughness = 0.65; } });
  model.position.y = prof.model_glb.lift_mm / 1000;    // низ колёс на пол
  robot = new THREE.Group(); robot.add(model);
  buildRgbLeds(prof);
  buildVoltmeter(prof);
  // Светодиод 5 мм на макетной плате (mounts.led_1): модель из LED 5mm.stp
  led1 = null;
  const lm = prof.mounts && prof.mounts.items.led_1;
  $('led18Row').hidden = !lm;
  // пример в редакторе — под выбранного робота, пока пользователь его не менял
  if (lm && lm.model) {
    const g = (await new GLTFLoader().loadAsync(state.info.rootUrl + 'models/' + lm.model.split('/').pop())).scene;
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox.min.y < -0.003) o.visible = false;   // выводы — внутри макетной платы
      else o.material = ledMatOff;
    });
    g.position.set(lm.position_mm[0] / 1000, lm.position_mm[2] / 1000, -lm.position_mm[1] / 1000);
    led1 = { group: g, pin: lm.pin };
    robot.add(g);
  }
  // Дисплей OLED на макетной плате (mounts.display): модель пользователя, уже в осях робота
  const dm = prof.mounts && prof.mounts.items.display;
  displayMesh = null;
  $('hudScreenRow').hidden = !dm;
  drawScreen(null);
  if (dm && dm.model) {
    const g = new THREE.Group();
    const body = mergeStatic((await new GLTFLoader().loadAsync(state.info.rootUrl + 'models/' + dm.model.split('/').pop())).scene);
    body.traverse((o) => { if (o.isMesh && o.material) { o.material.metalness = 0; o.material.roughness = 0.6; } });
    g.add(body);
    // Экран — та же картинка, что в телеметрии: 21,7 × 10,9 мм поверх стекла, верх изображения — к гребёнке.
    // Место на модуле — ОЦЕНКА: середина модуля, на 1,4 мм ближе к гребёнке.
    const bb = new THREE.Box3().setFromObject(body);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.0217, 0.0109), new THREE.MeshBasicMaterial({ map: screenTex }));
    glass.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)));
    glass.position.set((bb.min.x + bb.max.x) / 2, bb.max.y + 0.0001, (bb.min.z + bb.max.z) / 2 + 0.0014);
    g.add(glass);
    g.position.set(dm.position_mm[0] / 1000, dm.position_mm[2] / 1000, -dm.position_mm[1] / 1000);
    g.rotation.y = THREE.MathUtils.degToRad(dm.model_yaw_deg || 0);
    displayMesh = g;
    robot.add(g);
  }
  // кнопки робота в телеметрии — под теми же названиями, что на плате
  const ctl = prof.controls || {};
  $('btnRobot').textContent = (ctl.button && ctl.button.label) || 'Кнопка';
  $('btnRobot2').hidden = !ctl.button2;
  if (ctl.button2) $('btnRobot2').textContent = ctl.button2.label || 'Кнопка 2';
  // Сервоприводы: группа крепления (оси качалки) → группа вала (поворот вокруг Z качалки).
  // Модель — из assembly (сервопривод с креплением, качалка или хват); без неё — коробка по габариту body_mm.
  const model3 = await window.sim.robotModel(profileFile);
  state.model3 = model3;
  fillCargoTypes();
  const toL = (v) => new THREE.Vector3(v[0], v[2], -v[1]);
  const loadPart = async (file) => {
    const g = (await new GLTFLoader().loadAsync(state.info.rootUrl + 'models/' + file.split('/').pop())).scene;
    g.traverse((o) => { if (o.isMesh && o.material) { o.material.metalness = 0; o.material.roughness = 0.6; } });
    return g;
  };
  servoUnits = [];
  for (const u of model3.servos) {
    const [ex, ey, ez] = u.basis;
    const mount = new THREE.Group(), shaft = new THREE.Group();
    mount.position.copy(toL(u.position_mm).multiplyScalar(0.001));
    mount.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toL(ex), toL(ey), toL(ez)));
    mount.add(shaft);
    const asm = u.assembly;
    if (asm && asm.model_glb) {
      mount.add(await loadPart(asm.model_glb.body));   // крепление и корпус — неподвижны
      // качалка или хват — поворачиваются вместе с валом
      for (const k of ['horn', 'grip']) if (asm.model_glb[k]) shaft.add(await loadPart(asm.model_glb[k]));
    } else {
      const [bx, by, bz] = u.body_mm.map((v) => v / 1000);
      const body = new THREE.Mesh(new THREE.BoxGeometry(bx, by, bz), new THREE.MeshStandardMaterial({ color: 0x1d3f8f, roughness: 0.6 }));
      body.position.set(-0.010, 0, -bz / 2 - 0.004);
      mount.add(body);
      const horn = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.008, 0.003), new THREE.MeshStandardMaterial({ color: 0xeeeeee }));
      horn.position.set(0.014, 0, 0.0015); shaft.add(horn);
    }
    robot.add(mount);
    servoUnits.push({ mount, shaft, neutral: u.neutral, start: u.start });
  }
  // датчики в держателях
  for (const h of model3.holders) {
    const g = new THREE.Group(), [ex, ey, ez] = h.basis;
    g.position.copy(toL(h.position_mm).multiplyScalar(0.001));
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toL(ex), toL(ey), toL(ez)));
    g.add(await loadPart(h.model));
    robot.add(g);
  }
  const servoShaft = servoUnits.length ? servoUnits[0].shaft : new THREE.Group();   // проволока — на валу первого
  const wireMat = new THREE.MeshStandardMaterial({ color: 0xb9b9c2, metalness: 0.6, roughness: 0.35 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x909090, metalness: 0, roughness: 0.6 });
  const V = (p) => new THREE.Vector3(p[0] / 1000, p[1] / 1000, p[2] / 1000);
  for (const w of model3.wires) {
    const pts = w.points.map(V), r = w.diameter_mm / 2000;
    for (let i = 0; i < pts.length - 1; i++) {   // прямые участки и шаги дуг изгиба — трубки, стыки закрыты шариками
      if (pts[i].distanceTo(pts[i + 1]) < 1e-6) continue;
      servoShaft.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(pts[i], pts[i + 1]), 1, r, 10, false), wireMat));
      if (i > 0) { const j = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6), wireMat); j.position.copy(pts[i]); servoShaft.add(j); }
    }
    if (w.tip) {   // насадка: цилиндр со скруглёнными концами по оси от конца проволоки
      const a = V(w.tip.a), b = V(w.tip.b), len = a.distanceTo(b);
      const cap = new THREE.Mesh(new THREE.CapsuleGeometry(w.tip.diameter_mm / 2000, len, 6, 16), tipMat);
      cap.position.copy(a).add(b).multiplyScalar(0.5);
      cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      servoShaft.add(cap);
    }
  }
  setServoAngles(servoUnits.map((u) => u.start));
  if (gfx.shadows) robot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(robot); poke();
  state.profile = prof;
  addControlMarks(prof);
  placeRobotAtStart();
  if (was) { robot.position.copy(was.p); robot.rotation.y = was.r; }
}
let servoUnits = [];   // [{ mount, shaft, neutral }] — по порядку сервоприводов профиля
/** Углы валов (°): поворот вокруг оси вала от нейтрали. */
function setServoAngles(list) {
  servoUnits.forEach((u, k) => { if (list[k] != null) u.shaft.rotation.set(0, 0, THREE.MathUtils.degToRad(list[k] - u.neutral)); });
  state.servoAngle = list[0];
}

// ---------- Грузы ----------
const objectMeshes = new Map();  // id → меш предмета полигона (стенка, куб, цилиндр)

/** Меш предмета: куб или цилиндр заданного размера и цвета. */
function solidMesh(o) {
  const [L, W, H] = o.size_mm.map((v) => v / 1000);
  const mat = new THREE.MeshStandardMaterial({ color: o.color || (o.fixed ? '#8a8f98' : '#ffffff'), roughness: 0.85 });
  const geo = o.shape === 'cylinder' ? new THREE.CylinderGeometry(L / 2, L / 2, H, 24) : new THREE.BoxGeometry(L, H, W);
  const m = new THREE.Mesh(geo, mat);
  if (o.shape !== 'cylinder') m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x555555 })));
  return m;
}

/** Предметы полигона по разметке поля: стенки, кубы, цилиндры. */
function loadObjects(field) {
  for (const [, m] of objectMeshes) scene.remove(m);
  objectMeshes.clear();
  const [W, H] = field.size_mm;
  for (const o of field.objects || []) {
    const m = solidMesh(o);
    m.position.set(o.center[0] / 1000 - W / 2000, o.size_mm[2] / 2000, o.center[1] / 1000 - H / 2000);
    m.rotation.y = -(o.angle_deg || 0) * Math.PI / 180;
    scene.add(m); objectMeshes.set(o.id, m);
  }
}

const cargoMeshes = new Map();   // id → { mesh, preset }
let cargoSeq = 0;
function cargoMesh(preset) {
  const [L, W, H] = preset.size_mm.map((v) => v / 1000);
  const fc = preset.face_colors || {};
  const mat = (c) => new THREE.MeshStandardMaterial({ color: c || '#ffffff', roughness: 0.8 });
  if (preset.shape === 'cylinder') {
    // порядок материалов CylinderGeometry: бок, верх, низ
    const m = new THREE.Mesh(new THREE.CylinderGeometry(L / 2, L / 2, H, 32), [mat(fc.sides), mat(fc.top), mat(fc.bottom)]);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), new THREE.LineBasicMaterial({ color: 0x555555 })));
    return m;
  }
  // порядок граней BoxGeometry: +X, −X, +Y (верх), −Y (низ), +Z, −Z
  const mats = [mat(fc.sides), mat(fc.sides), mat(fc.top), mat(fc.bottom), mat(fc.sides), mat(fc.sides)];
  const m = new THREE.Mesh(new THREE.BoxGeometry(L, H, W), mats);
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x555555 })));
  return m;
}
function addCargo(preset, x, z, yaw = 0, forceId = null) {
  const id = forceId || ('g' + (++cargoSeq));
  const mesh = cargoMesh(preset);
  mesh.position.set(x, preset.size_mm[2] / 2000, z); mesh.rotation.set(0, yaw, 0);
  scene.add(mesh); cargoMeshes.set(id, { mesh, preset });
  if (state.power) window.sim.robot({ type: 'add-cargo', id, preset, pos: { x, y: 0, z }, yaw });
  return id;
}
function clearCargo() { for (const [, c] of cargoMeshes) scene.remove(c.mesh); cargoMeshes.clear(); }
function cargoList() {
  return [...cargoMeshes].map(([id, c]) => ({ id, preset: c.preset, p: c.mesh.position.toArray(), yaw: new THREE.Euler().setFromQuaternion(c.mesh.quaternion, 'YXZ').y }));
}
function fieldCargoPreset() {
  const ids = (state.field && state.field.cargo_presets) || [];
  return (state.model3.cargo.find((c) => c.id === ids[0])) || state.model3.cargo.find((c) => c.tour) || state.model3.cargo[0];
}
// ---------- Наложение на полу: пока питание выключено, физика стоит — грузы не должны входить в робота и друг в друга ----------
/** Габарит робота сверху (вся модель, включая навеску), в его СК: X — вперёд. */
function robotFootprint() {
  const pos = robot.position.clone(), rot = robot.rotation.y;
  robot.position.set(0, 0, 0); robot.rotation.y = 0; robot.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(robot);
  robot.position.copy(pos); robot.rotation.y = rot; robot.updateMatrixWorld(true);
  return { L: b.max.x - b.min.x, W: b.max.z - b.min.z, ox: (b.max.x + b.min.x) / 2, oz: (b.max.z + b.min.z) / 2, front: b.max.x };
}
const yawOf = (m) => new THREE.Euler().setFromQuaternion(m.quaternion, 'YXZ').y;
function robotShape(fp = robotFootprint()) { return { x: robot.position.x, z: robot.position.z, yaw: robot.rotation.y, L: fp.L, W: fp.W, ox: fp.ox, oz: fp.oz }; }
function cargoShape(id) {
  const c = cargoMeshes.get(id), [L, W] = c.preset.size_mm;
  return { id, x: c.mesh.position.x, z: c.mesh.position.z, yaw: yawOf(c.mesh), L: L / 1000, W: W / 1000, cyl: c.preset.shape === 'cylinder' };
}
function objectShapes() {
  const out = [];
  for (const o of (state.field && state.field.objects) || []) {
    const m = objectMeshes.get(o.id); if (!m) continue;
    out.push({ x: m.position.x, z: m.position.z, yaw: yawOf(m), L: o.size_mm[0] / 1000, W: o.size_mm[1] / 1000, cyl: o.shape === 'cylinder' });
  }
  return out;
}
const fieldHalf = () => (state.field ? state.field.size_mm.map((v) => v / 2000) : [Infinity, Infinity]);
/** Поставить меш груза в (x, z); при включённом питании — и тело в физике. */
function placeCargoMesh(id, x, z) {
  const m = cargoMeshes.get(id).mesh;
  m.position.x = x; m.position.z = z;
  if (state.power) window.sim.robot({ type: 'move-cargo', id, pos: { x, y: 0, z }, yaw: yawOf(m) });
}
/** Робот передвинут или повёрнут мышью: он выталкивает грузы, грузы упираются в стенки и друг в друга. */
function robotPushCargo(fp) {
  if (!robot || !cargoMeshes.size) return;
  const ids = [...cargoMeshes.keys()];
  const [hx, hz] = fieldHalf();
  const r = window.overlap.pushOut(robotShape(fp), ids.map(cargoShape), objectShapes(), { hx, hz });
  for (const i of new Set(r.moved.concat(r.stuck))) placeCargoMesh(ids[i], r.shapes[i].x, r.shapes[i].z);
  // груз зажат у стенки — дальше робот не идёт
  if (r.stuck.length) { const t = window.overlap.slideOut(robotShape(fp), r.stuck.map((i) => r.shapes[i])); robot.position.x = t.x; robot.position.z = t.z; }
}
/** Робот не входит в стенки и предметы полигона: скользит вдоль них. */
function robotSlideOut(fp) {
  const t = window.overlap.slideOut(robotShape(fp), objectShapes());
  robot.position.x = t.x; robot.position.z = t.z;
}

/** Груз перед роботом (тип — выбранный рядом с кнопкой «Груз +»): у передней кромки, на свободном месте. */
function addCargoAhead() {
  const preset = ($('cargoType') && state.model3.cargo.find((c) => c.id === $('cargoType').value)) || fieldCargoPreset();
  const fp = robotFootprint();
  const f = new THREE.Vector3(Math.cos(robot.rotation.y), 0, -Math.sin(robot.rotation.y));
  const [L, W] = preset.size_mm.map((v) => v / 1000);
  const ahead = fp.front + (preset.shape === 'cylinder' ? L / 2 : L / 2) + 0.03;
  const p = robot.position.clone().addScaledVector(f, ahead);
  const [hx, hz] = fieldHalf();
  const others = [robotShape(fp), ...[...cargoMeshes.keys()].map(cargoShape), ...objectShapes()];
  const spot = window.overlap.freeSpot({ x: p.x, z: p.z, yaw: robot.rotation.y, L, W, cyl: preset.shape === 'cylinder' }, others,
    { dir: [f.x, f.z], hx, hz });
  if (!spot) { setStatus('Груз некуда положить: рядом с роботом нет свободного места', 'err'); return null; }
  return addCargo(preset, spot.x, spot.z, robot.rotation.y);
}

// ---------- Грузы: список типов и окно «Грузы» (свои грузы — objects/cargo-user.json) ----------
function fillCargoTypes(keep) {
  const sel = $('cargoType'); if (!sel || !state.model3) return;
  const own = state.model3.cargo.filter((c) => !c.tour);
  const cur = keep || sel.value;
  sel.innerHTML = '';
  for (const c of own) {
    const o = document.createElement('option'); o.value = c.id;
    const [L, W, H] = c.size_mm;
    o.textContent = c.title || c.id;
    o.title = `${c.shape === 'cylinder' ? `Ø${L}` : `${L}×${W}`}×${H} мм, ${c.mass_g} г`;
    sel.append(o);
  }
  if (own.some((c) => c.id === cur)) sel.value = cur;
}
async function reloadCargoTypes(keep) {
  const r = await window.sim.cargoTypes();
  if (state.model3) state.model3.cargo = r.cargo;
  fillCargoTypes(keep);
  return r;
}
const cg = { list: [], sel: null };
function cgUser() { return cg.list.filter((c) => c.user); }
function cgShow() {
  const c = cg.list.find((q) => q.id === cg.sel) || null;
  $('cargoList').innerHTML = cgUser().map((q) => `<button data-id="${esc(q.id)}" class="${q.id === cg.sel ? 'on' : ''}">`
    + `<span class="sw${q.shape === 'cylinder' ? ' round' : ''}" style="background:${esc((q.face_colors || {}).sides || '#fff')}"></span>${esc(q.title || q.id)}</button>`).join('');
  $('cargoList').querySelectorAll('button').forEach((b) => (b.onclick = () => { cgRead(); cg.sel = b.dataset.id; cgShow(); }));
  for (const id of ['cgTitle', 'cgShape', 'cgL', 'cgW', 'cgH', 'cgMass', 'cgFr', 'cgColor', 'cgTop']) $(id).disabled = !c;
  $('cgDel').disabled = !c || !!c.base; $('cgCopy').disabled = !c;
  if (!c) return;
  const fc = c.face_colors || {};
  $('cgTitle').value = c.title || ''; $('cgShape').value = c.shape === 'cylinder' ? 'cylinder' : 'box';
  $('cgL').value = c.size_mm[0]; $('cgW').value = c.size_mm[1]; $('cgH').value = c.size_mm[2];
  $('cgMass').value = c.mass_g; $('cgFr').value = c.friction ?? 0.5;
  $('cgColor').value = fc.sides || '#ffffff'; $('cgTop').value = fc.top || fc.sides || '#ffffff';
  cgShape();
  $('cgMsg').textContent = c.base ? 'Основной груз: размеры, цвет и форму можно менять, удалить нельзя.' : ''; $('cgMsg').className = 'muted';
}
function cgShape() {
  const cyl = $('cgShape').value === 'cylinder';
  $('cgWRow').hidden = cyl; $('cgLLabel').textContent = cyl ? 'Диаметр, мм' : 'Длина, мм';
}
/** Поля формы → выбранный груз (без проверки: проверяет «Сохранить»). */
function cgRead() {
  const c = cg.list.find((q) => q.id === cg.sel);
  if (!c || !c.user) return;
  const cyl = $('cgShape').value === 'cylinder';
  c.title = $('cgTitle').value.trim(); c.shape = cyl ? 'cylinder' : 'box';
  c.size_mm = [+$('cgL').value, cyl ? +$('cgL').value : +$('cgW').value, +$('cgH').value];
  c.mass_g = +$('cgMass').value; c.friction = +$('cgFr').value;
  c.face_colors = { sides: $('cgColor').value, bottom: $('cgColor').value, top: $('cgTop').value };
}
function cgAdd(base) {
  const id = window.cargoKit.nextId(cg.list, 'gruz-');
  const c = base ? { ...JSON.parse(JSON.stringify(base)), id, title: (base.title || base.id) + ' 2', user: true }
    : { id, title: 'Груз ' + id.replace('gruz-', ''), shape: 'box', size_mm: [50, 50, 50], mass_g: 50, friction: 0.5, face_colors: { top: '#e0a030', bottom: '#e0a030', sides: '#e0a030' }, user: true };
  delete c.base; delete c.tour; delete c.placeholder; delete c.stackable; delete c.roles; delete c.source;
  cg.list.push(c); cg.sel = c.id; cgShow();
}
async function openCargoDlg() {
  const r = await window.sim.cargoTypes();
  cg.list = r.cargo; cg.sel = ($('cargoType') && $('cargoType').value) || (cgUser()[0] && cgUser()[0].id);
  cgShow(); $('cargoDlg').showModal();
}
async function cgSave() {
  cgRead();
  for (const c of cgUser()) {
    const n = window.cargoKit.normalize(c);
    if (!n.ok) { cg.sel = c.id; cgShow(); $('cgMsg').textContent = n.errors.join('; '); $('cgMsg').className = 'err'; return; }
  }
  const res = await window.sim.saveCargoUser(cgUser());
  if (!res.ok) { $('cgMsg').textContent = res.error; $('cgMsg').className = 'err'; return; }
  await reloadCargoTypes(cg.sel);
  $('cgMsg').textContent = 'Сохранено. Выбранный груз кладётся кнопкой «Груз +».'; $('cgMsg').className = 'muted';
}
function wireCargoDlg() {
  $('btnCargoEdit').onclick = openCargoDlg;
  $('cgShape').onchange = () => { cgShape(); cgRead(); cgShow(); };
  for (const id of ['cgTitle', 'cgL', 'cgW', 'cgH', 'cgMass', 'cgFr', 'cgColor', 'cgTop']) $(id).onchange = () => { cgRead(); cgShow(); };
  $('cgNew').onclick = () => { cgRead(); cgAdd(null); };
  $('cgCopy').onclick = () => { cgRead(); const c = cg.list.find((q) => q.id === cg.sel); if (c) cgAdd(c); };
  $('cgDel').onclick = () => { cg.list = cg.list.filter((q) => !(q.user && !q.base && q.id === cg.sel)); cg.sel = cgUser()[0] && cgUser()[0].id; cgShow(); };
  $('cgSave').onclick = cgSave;
  $('cgClose').onclick = () => { $('cargoDlg').close(); if ($('cargoType').value !== cg.sel && state.model3.cargo.some((c) => c.id === cg.sel && !c.tour)) $('cargoType').value = cg.sel; };
  window.sim.onCargoChanged(() => reloadCargoTypes());
}

// Метки органов управления в СК модели glTF: X — вперёд, Y — вверх, Z = −Y робота
const markOn = new THREE.MeshBasicMaterial({ color: 0x3cff6b, transparent: true, opacity: 0.85 });
const markOff = new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.85 });
const markIdle = new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.5 });
const markPress = new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.9 });
let powerMark = null, buttonMark = null, button2Mark = null, displayMesh = null;

// Экран робота: кадр дисплея рисуется в телеметрии и тем же холстом — на модели
const screenTex = new THREE.CanvasTexture($('hudScreen'));
screenTex.magFilter = THREE.NearestFilter; screenTex.minFilter = THREE.NearestFilter;
screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.generateMipmaps = false;
/** Кадр от эмулятора { w, h, on, px } или null — экран погашен. */
function drawScreen(frame) {
  const cv = $('hudScreen'), ctx = cv.getContext('2d');
  if (frame && (cv.width !== frame.w || cv.height !== frame.h)) { cv.width = frame.w; cv.height = frame.h; }
  const img = ctx.createImageData(cv.width, cv.height);
  for (let i = 0, j = 0; i < cv.width * cv.height; i++, j += 4) {
    const lit = frame && frame.on && frame.px[i];
    img.data[j] = lit ? 0xd2 : 0x05; img.data[j + 1] = lit ? 0xec : 0x07; img.data[j + 2] = lit ? 0xff : 0x0a; img.data[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  screenTex.needsUpdate = true;
  state.screen = frame;
}
function ctrlLocal(c) { return new THREE.Vector3(c.position_mm[0] / 1000, c.position_mm[2] / 1000, -c.position_mm[1] / 1000); }

function addControlMarks(prof) {
  powerMark = buttonMark = button2Mark = null;
  // Кольца вокруг кнопок — только у прежних роботов, где кнопок нет на модели. У «БУБЫ» кнопки и кнопка питания
  // нарисованы на модели, нажатие видно в телеметрии; щелчок по модели работает и без колец (по месту кнопки).
  if (!prof.controls || prof.controls.marks_from_position) return;
  const ring = new THREE.TorusGeometry(0.009, 0.0015, 8, 32);
  powerMark = new THREE.Mesh(ring, markOff); powerMark.rotation.x = Math.PI / 2;
  // прежний робот: метки на высоте верхней плиты; у новых профилей высота берётся из position_mm
  const markY = (c) => (prof.controls.marks_from_position ? c.position_mm[2] : 42.5 + prof.model_glb.lift_mm) / 1000;
  const pp = ctrlLocal(prof.controls.power_switch); powerMark.position.set(pp.x, markY(prof.controls.power_switch), pp.z);
  buttonMark = new THREE.Mesh(ring, markIdle); buttonMark.rotation.x = Math.PI / 2;
  const bp = ctrlLocal(prof.controls.button); buttonMark.position.set(bp.x, markY(prof.controls.button), bp.z);
  robot.add(powerMark, buttonMark);
  button2Mark = null;
  if (prof.controls.button2) {     // вторая кнопка на плате (SB2)
    button2Mark = new THREE.Mesh(ring, markIdle); button2Mark.rotation.x = Math.PI / 2;
    const b2 = ctrlLocal(prof.controls.button2); button2Mark.position.set(b2.x, markY(prof.controls.button2), b2.z);
    robot.add(button2Mark);
  }
}

// Щелчок по тумблеру или кнопке на модели
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function hitControl(ev) {
  if (!robot || !state.profile || !state.profile.controls) return null;
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(robot, true)[0];
  if (!hit) return null;
  const p = robot.worldToLocal(hit.point.clone());
  const near = (c) => Math.hypot(p.x - ctrlLocal(c).x, p.z - ctrlLocal(c).z) < 0.012;
  if (near(state.profile.controls.power_switch)) return 'power';
  if (near(state.profile.controls.button)) return 'button';
  if (state.profile.controls.button2 && near(state.profile.controls.button2)) return 'button2';
  return null;
}
renderer.domElement.addEventListener('pointerdown', (ev) => {
  const c = hitControl(ev);
  if (!c) return;
  controls.enabled = false;
  if (c === 'power') setPower(!state.power); else if (c === 'button2') pressButton2(true); else pressButton(true);
});
window.addEventListener('pointerup', () => { controls.enabled = true; pressButton(false); pressButton2(false); });
// курсор показывает, что можно сделать: щёлкнуть по тумблеру, потащить робота или груз
renderer.domElement.addEventListener('pointermove', (ev) => {
  if (state.drag || state.cargoDrag) return;
  const el = renderer.domElement;
  el.classList.remove('grab', 'grabbing');
  if (hitControl(ev)) { el.style.cursor = 'pointer'; return; }
  el.style.cursor = '';
  if (hitCargo(ev) || hitRobot(ev)) el.classList.add('grab');
});

// ---------- Виды камеры ----------
const robotForward = () => new THREE.Vector3(Math.cos(robot.rotation.y), 0, -Math.sin(robot.rotation.y));
function setView(v) {
  state.view = v;
  document.querySelectorAll('.views button[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  controls.enabled = v !== 'chase';
  if (!state.field) return;
  const [W, H] = state.field.size_mm.map((x) => x / 1000);
  if (v === 'top') {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const h = Math.max(H / 2 / t, W / 2 / (t * camera.aspect)) * 1.06;
    camera.position.set(0, h, 0.0001); controls.target.set(0, 0, 0);
  } else if (v === 'overview') {
    // наклонный вид на всё поле: расстояние подбирается под ширину окна
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const d = Math.max(W / 2 / (t * camera.aspect), H / 2 / t) * 1.08, el = THREE.MathUtils.degToRad(55);
    camera.position.set(0, d * Math.sin(el), d * Math.cos(el)); controls.target.set(0, 0, 0);
  } else if (v === 'close' && robot) {
    const p = robot.position, f = robotForward();
    camera.position.set(p.x - f.x * 0.28 + f.z * 0.22, 0.30, p.z - f.z * 0.28 - f.x * 0.22); controls.target.set(p.x, 0.04, p.z);
  }
  controls.update();
}
function updateChase() {
  if (state.view !== 'chase' || !robot) return;
  const p = robot.position, f = robotForward();
  const want = new THREE.Vector3(p.x - f.x * 0.45, 0.32, p.z - f.z * 0.45);
  camera.position.lerp(want, 0.15);
  camera.lookAt(p.x + f.x * 0.35, 0.02, p.z + f.z * 0.35);
}

// ---------- Перемещение робота мышью ----------
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function floorPoint(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(floorPlane, new THREE.Vector3());
}
function hitRobot(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return robot && ray.intersectObject(robot, true).length > 0;
}
function clampToField() {
  const [hx, hz] = window.fieldImport.limits(state.field);
  robot.position.x = THREE.MathUtils.clamp(robot.position.x, -hx, hx);
  robot.position.z = THREE.MathUtils.clamp(robot.position.z, -hz, hz);
}
function rotateRobot(deg) {
  if (!robot) return;
  robot.rotation.y += THREE.MathUtils.degToRad(deg);
  const fp = (state.drag && state.drag.fp) || robotFootprint();
  robotSlideOut(fp); robotPushCargo(fp); sendPose();
}
function hitCargo(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const meshes = [...cargoMeshes.values()].map((c) => c.mesh);
  const h = ray.intersectObjects(meshes, false)[0];
  if (!h) return null;
  for (const [id, c] of cargoMeshes) if (c.mesh === h.object) return id;
  return null;
}
renderer.domElement.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 || hitControl(ev)) return;
  const cid = hitCargo(ev);
  if (cid) {
    const p = floorPoint(ev); if (!p) return;
    const m = cargoMeshes.get(cid).mesh;
    state.cargoDrag = { id: cid, dx: m.position.x - p.x, dz: m.position.z - p.z, fp: robotFootprint() }; state.selectedCargo = cid;
    controls.enabled = false; renderer.domElement.style.cursor = 'grabbing';
    return;
  }
  if (!hitRobot(ev)) return;
  const p = floorPoint(ev); if (!p) return;
  state.drag = { dx: robot.position.x - p.x, dz: robot.position.z - p.z, fp: robotFootprint() };
  controls.enabled = false; renderer.domElement.style.cursor = 'grabbing';
  if (state.power) window.sim.robot({ type: 'hold', held: true });   // робот поднят: колёса крутятся в воздухе
});
window.addEventListener('pointermove', (ev) => {
  if (state.cargoDrag) {
    const p = floorPoint(ev); if (!p) return;
    const d = state.cargoDrag;
    // груз скользит вокруг робота, других грузов и стенок, не выходит за поле
    const want = { ...cargoShape(d.id), x: p.x + d.dx, z: p.z + d.dz };
    const obst = [robotShape(d.fp), ...[...cargoMeshes.keys()].filter((k) => k !== d.id).map(cargoShape), ...objectShapes()];
    const [hx, hz] = fieldHalf();
    const t = window.overlap.slideOut(want, obst, { hx, hz });
    placeCargoMesh(d.id, t.x, t.z);
    return;
  }
  if (!state.drag) return;
  const p = floorPoint(ev); if (!p) return;
  robot.position.x = p.x + state.drag.dx; robot.position.z = p.z + state.drag.dz; clampToField();
  robotSlideOut(state.drag.fp); robotPushCargo(state.drag.fp);
  sendPose();
});
window.addEventListener('pointerup', () => {
  if (state.cargoDrag) { state.cargoDrag = null; controls.enabled = state.view !== 'chase'; return; }
  if (!state.drag) return;
  state.drag = null; controls.enabled = state.view !== 'chase';
  sendPose();
  if (state.power) window.sim.robot({ type: 'hold', held: false });  // поставлен на поле
});
renderer.domElement.addEventListener('wheel', (ev) => {
  if (!state.drag) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); rotateRobot(ev.deltaY > 0 ? -15 : 15);
}, { capture: true, passive: false });
window.addEventListener('keydown', (ev) => {
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#editor, input, dialog')) return;
  if (ev.key === 'Delete' && state.selectedCargo && cargoMeshes.has(state.selectedCargo)) {
    const id = state.selectedCargo; scene.remove(cargoMeshes.get(id).mesh); cargoMeshes.delete(id); state.selectedCargo = null;
    if (state.power) window.sim.robot({ type: 'remove-cargo', id });
  }
  if (ev.key === 'q' || ev.key === 'Q' || ev.key === 'й' || ev.key === 'Й') rotateRobot(5);
  if (ev.key === 'e' || ev.key === 'E' || ev.key === 'у' || ev.key === 'У') rotateRobot(-5);
  const v = { 1: 'top', 2: 'overview', 3: 'chase', 4: 'close' }[ev.key]; if (v) setView(v);
});

const frameTimes = [];
let lastFrame = 0;
function animate() {
  requestAnimationFrame(animate);
  const nowT = performance.now();
  const idle = !state.power && !state.drag && nowT - lastActivity > IDLE_AFTER_MS;
  if (lastFrame && nowT - lastFrame < (idle ? IDLE_FRAME_MS : FRAME_MIN_MS)) return;
  if (lastFrame) { frameTimes.push(nowT - lastFrame); if (frameTimes.length > 120) frameTimes.shift(); }
  lastFrame = nowT;
  updateChase();
  if (state.view !== 'chase') controls.update();
  renderer.render(scene, camera);
}

// ---------- Эмуляция ----------
/**
 * Вывод в монитор порта: метки времени ставятся в начале каждой строки по модельному времени,
 * поэтому они совпадают с тем, что видит программа, а не с часами компьютера.
 */
let plot = null;

function serialAppend(text) {
  // полные строки отдаём плоттеру: он сам решает, есть ли в них числа
  state.lineBuf = (state.lineBuf || '') + text;
  const lines = state.lineBuf.split('\n');
  state.lineBuf = lines.pop();
  if (plot) { let any = false; for (const l of lines) any = plot.push(l) || any; if (any) plotDraw(); }

  const pane = $('serial');
  if ($('serTime').checked) {
    state.serBuf = (state.serBuf || '') + text;
    const parts = state.serBuf.split('\n');
    state.serBuf = parts.pop();
    for (const line of parts) {
      const t = (state.simNanos / 1e9).toFixed(3).padStart(8, ' ');
      pane.textContent += `${t}  ${line}\n`;
    }
  } else {
    if (state.serBuf) { pane.textContent += state.serBuf; state.serBuf = ''; }
    pane.textContent += text;
  }
  if ($('serAuto').checked) pane.scrollTop = pane.scrollHeight;
}

function plotDraw() {
  if (!plot || !$('plot').classList.contains('active')) return;
  plot.draw();
  $('plotLegend').innerHTML = plot.legend().map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('');
}

function setStatus(text, cls = '') { const s = $('status'); s.textContent = text; s.className = 'status ' + cls; }
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === name));
}
function setLed(on) { $('led25').classList.toggle('on', on); }
function setLed1(on) {
  $('led18').classList.toggle('on', on);
  if (!led1) return;
  led1.group.traverse((o) => { if (o.isMesh && o.visible) o.material = on ? ledMatOn : ledMatOff; });
}

// Адресные светодиоды SK6812 на плате (sensors.rgb, места — board.leds_sk6812): светящаяся крышка над
// корпусом и ореол; погашенный светодиод — без крышки, виден корпус из модели.
let rgbLeds = [];
let glowTex = null;
function buildRgbLeds(prof) {
  rgbLeds = [];
  const rgb = prof.sensors && prof.sensors.rgb, at = prof.board && prof.board.leds_sk6812;
  $('rgbRow').hidden = !(rgb && Number.isInteger(rgb.pin_gpio));
  if ($('rgbRow').hidden) return;
  const n = rgb.count || 8;
  $('rgbTitle').textContent = `SK6812 GP${rgb.pin_gpio}`;
  $('rgbLeds').innerHTML = '<i></i>'.repeat(n);
  if (!at || !at.y_mm) return;
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c);
  }
  const z = (prof.board.top_z_mm + 1.4 + 0.05) / 1000;            // корпус 1,4 мм — как на модели
  for (let i = 0; i < n && i < at.y_mm.length; i++) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.0034, 0.0003, 0.0034),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 2 }));
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.012),
      new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.0003;
    const g = new THREE.Group(); g.add(cap, halo); g.visible = false;
    g.position.set(at.x_mm / 1000, z, -at.y_mm[i] / 1000);
    robot.add(g); rgbLeds.push({ group: g, cap, halo });
  }
}
function setRgb(colors) {
  const dots = $('rgbLeds').children;
  colors.forEach(([r, g, b], i) => {
    const on = r || g || b;
    // яркость на экране: слабый свет SK6812 (единицы из 255) тоже должен быть заметен
    const k = on ? 255 / Math.max(r, g, b) * Math.min(1, 0.35 + Math.max(r, g, b) / 255) : 0;
    const css = on ? `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})` : '';
    if (dots[i]) { dots[i].style.background = css; dots[i].style.boxShadow = on ? `0 0 6px ${css}` : ''; dots[i].title = `${i + 1}: R ${r} G ${g} B ${b}`; }
    const L = rgbLeds[i]; if (!L) return;
    L.group.visible = !!on;
    if (on) { const c = new THREE.Color(css); L.cap.material.emissive.copy(c); L.halo.material.color.copy(c); }
  });
}

// Цифровой вольтметр в задней стенке (controls.voltmeter): три красных семисегментных разряда. Показывает напряжение
// аккумулятора с просадкой под током моторов, пока питание включено; обновление — несколько раз в секунду, как у
// настоящего прибора. Те же цифры — в строке «Аккумулятор» телеметрии.
let voltmeter = null;
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function buildVoltmeter(prof) {
  voltmeter = null;
  const vm = prof.controls && prof.controls.voltmeter;
  $('battRow').hidden = !vm; $('voltRow').hidden = !vm;
  if (!vm) return;
  const c = document.createElement('canvas'); c.width = 228; c.height = 90;
  const tex = new THREE.CanvasTexture(c);
  const [w, h] = vm.window_mm || [19, 7.5];
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w / 1000, h / 1000), new THREE.MeshBasicMaterial({ map: tex }));
  const [fx, fy, fz] = vm.face_mm;
  mesh.position.set(fx / 1000 - 0.0004, fz / 1000, -fy / 1000);
  mesh.rotation.y = fx < 0 ? -Math.PI / 2 : Math.PI / 2;        // лицом наружу, от стенки
  robot.add(mesh);
  voltmeter = { vm, c, tex, mesh, shown: undefined, at: 0 };
  drawVoltmeter(null);
}
function drawVoltmeter(v) {
  if (!voltmeter) return;
  const text = v === null ? '' : (v >= 10 ? v.toFixed(1) : v.toFixed(2));
  if (text === voltmeter.shown) return;
  voltmeter.shown = text;
  const { c } = voltmeter, g = c.getContext('2d');
  g.fillStyle = '#140202'; g.fillRect(0, 0, c.width, c.height);
  // разряды: «88.8» — погашенные сегменты тусклые, горящие — красные
  const digits = text.replace('.', ''), dot = text.indexOf('.');
  const W = 56, H = 70, x0 = 18, y0 = 10, t = 9;
  const segRect = { a: [t, 0, W - 2 * t, t], b: [W - t, t, t, H / 2 - t], c: [W - t, H / 2, t, H / 2 - t], d: [t, H - t, W - 2 * t, t],
    e: [0, H / 2, t, H / 2 - t], f: [0, t, t, H / 2 - t], g: [t, H / 2 - t / 2, W - 2 * t, t] };
  for (let i = 0; i < 3; i++) {
    const on = digits ? SEG[digits[i]] || '' : '';
    const x = x0 + i * (W + 16);
    for (const [k, r] of Object.entries(segRect)) {
      g.fillStyle = on.includes(k) ? '#ff2a1a' : '#3a0b08';
      g.fillRect(x + r[0], y0 + r[1], r[2], r[3]);
    }
    g.fillStyle = dot === i + 1 ? '#ff2a1a' : '#3a0b08';           // точка после разряда
    g.fillRect(x + W + 3, y0 + H - t, t, t);
  }
  voltmeter.tex.needsUpdate = true;
  const hud = $('hudVolt').getContext('2d'); hud.drawImage(c, 0, 0);   // копия в окне телеметрии
  $('sensBatt').textContent = text ? `${text} В` : '—';
}
/** Напряжение на вольтметре: аккумулятор минус просадка на внутреннем сопротивлении от тока моторов. */
function batteryVolts(r) {
  const vb = state.profile.drive && state.profile.drive.supply ? state.profile.drive.supply.battery_v : 0;
  const ri = voltmeter ? voltmeter.vm.internal_resistance_ohm || 0 : 0;
  const i = r && r.current ? Math.abs(r.current.L || 0) + Math.abs(r.current.R || 0) : 0;
  return Math.max(0, vb - ri * i);
}
function updateVoltmeter(r) {
  if (!voltmeter) return;
  const now = performance.now();
  if (now - voltmeter.at < 1000 / (voltmeter.vm.update_hz || 3)) return;
  voltmeter.at = now;
  drawVoltmeter(state.power ? batteryVolts(r) : null);
}

async function compileAndRun() {
  if (state.busy) return false;
  state.busy = true; $('btnRun').disabled = true;
  await setPower(false);
  setStatus('Компиляция…'); $('build').textContent = ''; showTab('build');
  const r = await window.sim.compile(mainCode(), simBoard(), state.profileFile, Object.fromEntries(tabFiles().map((f) => [f.name, f.code])));
  $('build').textContent = r.log + (r.ok ? `\nГотово: ${r.size} байт за ${r.seconds.toFixed(1)} с` : '');
  // ошибки компилятора — метками прямо в коде
  try { showBuildMarks(r.log); } catch { /* редактор ещё не готов */ }
  state.busy = false; $('btnRun').disabled = false;
  if (!r.ok) { setStatus(r.needCli ? 'Не найден arduino-cli' : r.needCore ? 'Не установлен пакет плат Pico' : 'Ошибка компиляции', 'err'); if (r.needCli || r.needCore) openSettings(); return false; }
  state.firmware = r.firmware; state.cpuHz = r.cpuHz;
  showTab('serial');
  await setPower(true);                                 // прошивка загружена — включаем питание
  return true;
}

// ---------- Библиотеки Arduino ----------
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let libsInstalled = [];
async function libsRefresh() {
  $('libInstalled').textContent = 'загрузка…';
  const r = await window.sim.libList();
  if (!r.ok) { $('libInstalled').textContent = r.out && /не найден/.test(r.out) ? 'arduino-cli не найден — укажите его в ⚙ Настройках' : 'не удалось получить список'; return; }
  libsInstalled = r.libs;
  const box = $('libInstalled'); box.innerHTML = '';
  if (!r.libs.length) box.textContent = 'нет установленных библиотек';
  for (const l of r.libs) {
    const row = document.createElement('div'); row.className = 'libItem';
    row.innerHTML = `<span class="n">${esc(l.name)}</span><span>${esc(l.version)}</span><span></span><span class="d">${esc(l.sentence)}</span>`;
    if (!l.builtIn) {
      const b = document.createElement('button'); b.textContent = 'Удалить';
      b.onclick = async () => { if (!confirm(`Удалить библиотеку «${l.name}»? Скетчи, где она подключена, перестанут собираться.`)) return; b.disabled = true; await window.sim.libUninstall(l.name); await libsRefresh(); libsSearch(true); };
      row.children[2].replaceWith(b);
    }
    box.appendChild(row);
  }
}
let libsLast = '';
async function libsSearch(again = false) {
  const q = again ? libsLast : $('libQuery').value.trim();
  if (!q) return;
  libsLast = q;
  const box = $('libFound'); box.textContent = 'поиск…'; $('libFind').disabled = true;
  const r = await window.sim.libSearch(q);
  $('libFind').disabled = false;
  if (!r.ok) { box.textContent = 'поиск не удался: нет интернета или arduino-cli не найден'; return; }
  box.innerHTML = '';
  if (!r.libs.length) box.textContent = 'ничего не найдено';
  for (const l of r.libs) {
    const have = libsInstalled.find((x) => x.name === l.name);
    const row = document.createElement('div'); row.className = 'libItem';
    row.innerHTML = `<span class="n">${esc(l.name)}${l.author ? ` <span class="muted">— ${esc(l.author)}</span>` : ''}</span><select></select><button></button><span class="d">${esc(l.sentence)}</span>`;
    const sel = row.querySelector('select'), b = row.querySelector('button');
    for (const v of (l.versions.length ? l.versions : [l.version]).slice(0, 15)) sel.add(new Option(v, v));
    b.textContent = have ? (have.version === sel.value ? 'Установлена' : `Поставить (сейчас ${have.version})`) : 'Установить';
    b.disabled = !!have && have.version === sel.value;
    sel.onchange = () => { b.disabled = !!have && have.version === sel.value; b.textContent = have ? (b.disabled ? 'Установлена' : `Поставить (сейчас ${have.version})`) : 'Установить'; };
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'установка…';
      const res = await window.sim.libInstall(l.name, sel.value);
      b.textContent = res.ok ? 'Установлена' : 'Ошибка — см. журнал';
      await libsRefresh();
    };
    box.appendChild(row);
  }
}
function openLibs() {
  if (!$('libs').open) $('libs').showModal();
  $('libLog').textContent = '';
  libsRefresh();
}

// ---------- Настройки: arduino-cli и пакет плат ----------
async function refreshSettings() {
  $('setCli').textContent = 'поиск…'; $('setCore').textContent = '—';
  const st = await window.sim.cliStatus();
  $('setCli').textContent = st.cli || 'не найден — укажите папку Arduino IDE 2.x';
  $('setCore').textContent = !st.cli ? '—' : st.core && st.core.installed ? 'установлен, версия ' + st.core.version : 'не установлен';
  $('setInstall').disabled = !st.cli || (st.core && st.core.installed);
  return st;
}
function openSettings() { if (!$('settings').open) $('settings').showModal(); $('setGfx').value = gfxMode; refreshSettings(); }
function setGfx(mode) {
  if (mode === gfxMode || !GFX[mode]) return;
  try { localStorage.setItem('gfx', mode); } catch { return; }
  location.reload();
}
async function chooseCli(kind) {
  const r = await window.sim.chooseCli(kind);
  if (r.error) $('setLog').textContent = r.error + '\n';
  await refreshSettings();
}
window.sim.onCliLog((t) => { const l = $('libs').open ? $('libLog') : $('setLog'); l.textContent += t; l.scrollTop = l.scrollHeight; });

// ---------- Тумблер питания и кнопка на роботе ----------
function buttonPin() { return state.profile && state.profile.controls ? state.profile.controls.button.pin : 20; }
/** Уровень на выводе кнопки: у одних роботов нажатая кнопка даёт «0» (подтяжка к питанию), у других «1». */
function buttonLevel(down, c = state.profile && state.profile.controls && state.profile.controls.button) {
  return c && c.active_high ? down : !down;
}
/** Начальные уровни на входах кнопок при включении питания. */
function buttonInputs() {
  const c = state.profile && state.profile.controls;
  const list = [[buttonPin(), buttonLevel(!!state.buttonDown)]];
  if (c && c.button2) list.push([c.button2.pin, buttonLevel(!!state.button2Down, c.button2)]);
  return list;
}

async function setPower(on) {
  if (on && !state.firmware) { setStatus('Сначала скомпилируйте и загрузите скетч', 'err'); on = false; }
  state.power = on;
  $('btnPower').textContent = 'Питание: ' + (on ? 'ВКЛ' : 'ВЫКЛ');
  $('btnPower').classList.toggle('on', on);
  if (powerMark) powerMark.material = on ? markOn : markOff;
  if (on) {
    $('serial').textContent = ''; state.serBuf = ''; state.lineBuf = ''; if (plot) plot.clear(); state.serialLines = []; state.ledEdges = []; state.led1Edges = []; state.simNanos = 0; state.robotState = null; setLed(false); setLed1(false);
    state.runId = (state.runId || 0) + 1 + Math.random();
    await window.sim.run(state.firmware, state.cpuHz, buttonInputs(), state.runId,
      { profileFile: state.profileFile, fieldId: state.field.id, pose: robotPose(), held: !!state.drag, cargo: cargoList() });
    if (state.speed !== undefined && state.speed !== 1) window.sim.speed(state.speed);
    if (voltmeter) { voltmeter.at = 0; updateVoltmeter(null); }
    setStatus('Питание включено', 'ok');
  } else {
    state.runId = null;                                   // сообщения прежнего запуска больше не принимаются
    await window.sim.stop();
    setLed(false); setLed1(false); $('simPace').hidden = true; drawScreen(null); $('hudScreenText').textContent = ''; setRgb(rgbLeds.map(() => [0, 0, 0])); drawVoltmeter(null);
    if (state.firmware) setStatus('Питание выключено');
  }
}

function pressButton(down) {
  if (state.buttonDown === down) return;
  state.buttonDown = down;
  $('btnRobot').classList.toggle('pressed', down);
  if (buttonMark) buttonMark.material = down ? markPress : markIdle;
  if (state.power) window.sim.setPin(buttonPin(), buttonLevel(down));
  state.lastBtn = { down, wall: performance.now(), sim: state.simNanos };
}
/** Вторая кнопка на плате: мышью по модели или кнопкой в телеметрии. */
function pressButton2(down) {
  const c = state.profile && state.profile.controls && state.profile.controls.button2;
  if (!c || !!state.button2Down === down) return;
  state.button2Down = down;
  $('btnRobot2').classList.toggle('pressed', down);
  if (button2Mark) button2Mark.material = down ? markPress : markIdle;
  if (state.power) window.sim.setPin(c.pin, buttonLevel(down, c));
}

window.sim.onEmu(async (msg) => {
  if (msg.runId !== state.runId) return;
  if (msg.type === 'pins') {
    for (const [n, lv, t] of msg.changes) {
      if (n === 25) { setLed(lv === 1); state.ledEdges.push([lv, t]); }
      if (led1 && n === led1.pin) { setLed1(lv === 1); state.led1Edges.push([lv, t]); }
    }
  } else if (msg.type === 'serial') {
    serialAppend(msg.text);
    state.serialLines.push([msg.port, msg.text.trim()]);
    if (state.lastBtn && !state.lastBtn.got) { state.lastBtn.got = true; state.lastBtn.latWallMs = +(performance.now() - state.lastBtn.wall).toFixed(1); state.lastBtn.latSimMs = +((state.simNanos - state.lastBtn.sim) / 1e6).toFixed(1); (state.btnLat = state.btnLat || []).push({ ...state.lastBtn }); }
  } else if (msg.type === 'robot') {
    const r = msg.state;
    if (robot && !state.drag) { robot.position.x = r.x; robot.position.z = r.z; robot.rotation.y = r.yaw; }
    state.robotState = r;
    updateVoltmeter(r);
    $('sensLine').textContent = `${r.line.L.toFixed(2)} / ${r.line.R.toFixed(2)} В`;
    $('sensEnc').textContent = `${r.enc.L} / ${r.enc.R}`;
    $('sensPwm').textContent = `${Math.round(r.duty.L * 100)} / ${Math.round(r.duty.R * 100)} %`;
    $('sensSpeed').textContent = `${r.v.toFixed(2)} м/с`;
    const sv = r.servos || [];
    setServoAngles(sv.map((x) => x.angle));
    const stall = (x) => (x.stall === 'floor' ? ' упор в пол' : x.stall === 'press' ? ' упор в груз' : '');
    $('sensServo').textContent = sv.length ? sv.map((x) => `${x.angle.toFixed(1)}°${stall(x)}`).join(' / ') : '—';
    $('sensSharp').textContent = `${r.sharp.v.toFixed(2)} В` + (r.sharp.dist !== null ? ` (${Math.round(r.sharp.dist)} мм)` : ' (нет предмета)');
    $('sensUs').textContent = r.us !== null ? `${Math.round(r.us)} мм` : 'нет эха (38 мс)';
    for (const c of r.cargo) {
      const cm = cargoMeshes.get(c.id); if (!cm || (state.cargoDrag && state.cargoDrag.id === c.id)) continue;
      cm.mesh.position.fromArray(c.p); cm.mesh.quaternion.fromArray(c.q);
    }
    for (const o of r.objects || []) {
      const m = objectMeshes.get(o.id); if (!m) continue;
      m.position.fromArray(o.p); m.quaternion.fromArray(o.q);
    }
  } else if (msg.type === 'rgb') {
    setRgb(msg.colors);
  } else if (msg.type === 'display') {
    drawScreen(msg.frame);
    // что прочитает судья: строки с номерами, пустые — точкой; ничего не прочитано — поле скрыто
    const text = msg.text || [];
    $('hudScreenText').textContent = text.some((l) => l) ? text.map((l, i) => `${i + 1}│${l || '·'}`).join('\n') : '';
  } else if (msg.type === 'time') {
    state.simNanos = msg.nanos; $('simTime').textContent = (msg.nanos / 1e9).toFixed(3).replace('.', ',') + ' с';
    // компьютер не успевает за модельным временем — показать, насколько
    const slow = msg.pace !== undefined && msg.pace < 0.9;
    $('simPace').hidden = !slow;
    if (slow) $('simPace').textContent = 'эмуляция ' + Math.round(msg.pace * 100) + ' %';
  } else if (msg.type === 'tour') {
    tourMessage(msg);
  } else if (msg.type === 'error') {
    // эмуляция остановилась — питание выключается, чтобы кнопка не обманывала
    if (msg.fatal && state.power) await setPower(false);
    setStatus(msg.message, 'err');
  }
});

async function saveSketch() {
  const files = tabFiles();
  const p = await window.sim.saveSketch(mainCode(), state.sketchPath, files);
  if (p) { state.sketchPath = p; renderFileTabs(); setStatus('Сохранено: ' + p + (files.length ? ` и вкладки: ${files.map((f) => f.name).join(', ')}` : '')); }
}


// ---------- Вкладки файлов скетча ----------
// Скетч, как в Arduino IDE: основной файл (при компиляции — sketch.ino) и вкладки рядом с ним: .h, .hpp, .c, .cpp и
// другие .ino. У каждой вкладки своя модель Monaco (своя история правок и положение курсора). Вкладки хранятся
// в окне между запусками, «Открыть» подхватывает файлы из папки скетча, «Сохранить» пишет их туда же.
const TAB_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.(ino|h|hpp|c|cpp)$/;
state.files = [];                                    // [{ name, model, view }]; [0] — основной файл
state.fileIdx = 0;
const tabUri = (name) => monaco.Uri.parse('file:///sketch/' + encodeURIComponent(name));
const mainName = () => (state.sketchPath ? state.sketchPath.split(/[\\/]/).pop() : 'скетч.ino');
function initFileTabs() {
  const ed = state.editor;
  // своя модель для основного файла: модель, которую редактор создал сам, он удаляет при переключении вкладки
  const main = monaco.editor.createModel(ed.getValue(), 'cpp', tabUri('sketch.ino'));
  ed.setModel(main);
  state.files = [{ name: 'sketch.ino', model: main, view: null }];
  if (state.pinsText && !monaco.editor.getModel(monaco.Uri.parse('file:///robot/robot_pins.h'))) {
    monaco.editor.createModel(state.pinsText, 'cpp', monaco.Uri.parse('file:///robot/robot_pins.h'));
  }
  let extra = [];
  try { extra = JSON.parse(localStorage.getItem('sketch.files') || '[]'); } catch { extra = []; }
  for (const f of extra) if (TAB_NAME.test(f.name)) addTab(f.name, f.code, false);
  renderFileTabs();
}
function addTab(name, code, select = true, readonly = false) {
  const model = readonly ? monaco.editor.getModel(monaco.Uri.parse('file:///robot/' + name)) : monaco.editor.createModel(code, 'cpp', tabUri(name));
  state.files.push({ name, model, view: null, readonly });
  if (select) selectTab(state.files.length - 1);
}
function selectTab(i) {
  if (!state.files[i]) return;
  const cur = state.files[state.fileIdx];
  if (cur) cur.view = state.editor.saveViewState();
  state.fileIdx = i;
  state.editor.setModel(state.files[i].model);
  state.editor.updateOptions({ readOnly: !!state.files[i].readonly });
  if (state.files[i].view) state.editor.restoreViewState(state.files[i].view);
  state.editor.focus();
  renderFileTabs();
}
function closeTab(i) {
  const f = state.files[i];
  if (!f || i === 0) return;
  if (!f.readonly && f.model.getValue().trim() && !confirm(`Убрать вкладку «${f.name}» из скетча? Файл на диске останется.`)) return;
  if (state.fileIdx === i) selectTab(0);
  state.files.splice(i, 1); if (!f.readonly) f.model.dispose();   // модель распиновки остаётся для перехода
  if (state.fileIdx > i) state.fileIdx--;
  saveTabsLocal(); renderFileTabs();
}
/** Вкладки, кроме основной: { имя: текст } — для компиляции и сохранения. */
function tabFiles() { return state.files.slice(1).filter((f) => !f.readonly).map((f) => ({ name: f.name, code: f.model.getValue() })); }
function mainCode() { return state.files.length ? state.files[0].model.getValue() : state.editor.getValue(); }
function saveTabsLocal() {
  try { localStorage.setItem('sketch', mainCode()); localStorage.setItem('sketch.files', JSON.stringify(tabFiles())); } catch { /* не критично */ }
}
/** Заменить скетч целиком: основной текст и вкладки (при открытии файла). */
function setSketch(code, files) {
  selectTab(0);
  for (const f of state.files.splice(1)) if (!f.readonly) f.model.dispose();
  state.files[0].model.setValue(code);
  for (const f of files || []) if (TAB_NAME.test(f.name)) addTab(f.name, f.code, false);
  saveTabsLocal(); renderFileTabs();
}
function newTabPrompt() {
  const bar = $('fileTabs');
  if (bar.querySelector('input')) return;
  const inp = document.createElement('input'), hint = document.createElement('span');
  inp.placeholder = 'имя.h, имя.cpp…'; hint.className = 'hint';
  const done = (ok) => {
    const name = inp.value.trim();
    if (ok && name) {
      const reserved = /^robot_pins/i.test(name) || /^sketch\.ino$/i.test(name) || name === mainName();
      if (!TAB_NAME.test(name)) { hint.textContent = 'латиница, цифры, _ - . и расширение .h .hpp .c .cpp .ino'; return; }
      if (reserved) { hint.textContent = 'это имя занято: основной файл или распиновка робота'; return; }
      if (state.files.some((f) => f.name.toLowerCase() === name.toLowerCase())) { hint.textContent = 'такая вкладка уже есть'; return; }
      const head = /\.(h|hpp)$/.test(name) ? '#pragma once\n\n' : /\.(c|cpp)$/.test(name) ? '#include <Arduino.h>\n\n' : '';
      addTab(name, head);
    }
    renderFileTabs();
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
  inp.onblur = () => setTimeout(() => { if (document.activeElement !== inp) renderFileTabs(); }, 150);
  bar.insertBefore(hint, bar.lastChild); bar.insertBefore(inp, hint); inp.focus();
}
function renderFileTabs() {
  const bar = $('fileTabs');
  if (!bar) return;
  bar.innerHTML = '';
  state.files.forEach((f, i) => {
    const t = document.createElement('div');
    t.className = 'ft' + (i === state.fileIdx ? ' on' : '') + (f.err ? ' err' : '');
    t.setAttribute('role', 'tab'); t.title = i === 0 ? 'Основной файл скетча (setup и loop)' : f.name;
    t.textContent = (i === 0 ? mainName() : f.name) + (f.readonly ? ' 🔒' : '');
    if (f.readonly) t.title = 'Распиновка выбранного робота — только для чтения; симулятор подставляет её сам';
    t.onclick = () => selectTab(i);
    t.onauxclick = (e) => { if (e.button === 1) closeTab(i); };
    if (i > 0) {
      const x = document.createElement('span'); x.className = 'x'; x.textContent = '×'; x.title = 'Убрать вкладку';
      x.onclick = (e) => { e.stopPropagation(); closeTab(i); };
      t.appendChild(x);
    }
    bar.appendChild(t);
  });
  const add = document.createElement('button');
  add.className = 'add'; add.textContent = '+'; add.title = 'Новая вкладка: файл .h, .cpp или .ino рядом со скетчем';
  add.onclick = newTabPrompt; bar.appendChild(add);
}
// Переход по коду: F12 / Ctrl+щелчок — к объявлению (функции, переменной, #define, типа) во вкладках скетча и в
// распиновке робота; Alt+F12 — подсмотреть, не уходя; Shift+F12 — все места, где имя встречается.
function navFiles() {
  const list = state.files.filter((f) => !f.readonly).map((f) => ({ name: f.name, text: f.model.getValue(), model: f.model }));
  const pm = monaco.editor.getModel(monaco.Uri.parse('file:///robot/robot_pins.h'));
  if (pm) list.push({ name: 'robot_pins.h', text: pm.getValue(), model: pm });
  return list;
}
function registerCodeNav() {
  const nameOf = (model) => { const f = navFiles().find((q) => q.model === model); return f ? f.name : ''; };
  monaco.languages.registerDefinitionProvider('cpp', {
    provideDefinition(model, pos) {
      const w = model.getWordAtPosition(pos);
      if (!w) return [];
      const files = navFiles();
      const found = findDefinitions(files, w.word, { file: nameOf(model), line: pos.lineNumber });
      return found.slice(0, 1).map((d) => ({ uri: files.find((f) => f.name === d.file).model.uri,
        range: new monaco.Range(d.line, d.col, d.line, d.col + d.name.length) }));
    },
  });
  monaco.languages.registerReferenceProvider('cpp', {
    provideReferences(model, pos) {
      const w = model.getWordAtPosition(pos);
      if (!w) return [];
      return navFiles().flatMap((f) => occurrences(f.text, w.word).map((p) => ({ uri: f.model.uri,
        range: new monaco.Range(p.line, p.col, p.line, p.col + w.word.length) })));
    },
  });
  // переход в другую вкладку (или в распиновку — она открывается вкладкой только для чтения)
  monaco.editor.registerEditorOpener({
    openCodeEditor(_src, uri, sel) {
      let i = state.files.findIndex((f) => f.model.uri.toString() === uri.toString());
      if (i < 0 && uri.toString() === 'file:///robot/robot_pins.h') { addTab('robot_pins.h', '', false, true); i = state.files.length - 1; }
      if (i < 0) return false;
      selectTab(i);
      if (sel) {
        const r = 'startLineNumber' in sel ? sel : new monaco.Range(sel.lineNumber, sel.column, sel.lineNumber, sel.column);
        state.editor.setSelection(r); state.editor.revealRangeInCenter(r);
      }
      return true;
    },
  });
}

/** Ошибки компилятора — метками на своих вкладках; вкладка с ошибкой подсвечивается. */
function showBuildMarks(log) {
  const all = parseBuildErrors(log);
  let first = null;
  state.files.forEach((f, i) => {
    const mine = all.filter((m) => (i === 0 ? m.file === 'sketch.ino' : m.file === f.name));
    monaco.editor.setModelMarkers(f.model, 'arduino', mine.map((m) => ({ startLineNumber: m.line, endLineNumber: m.line,
      startColumn: m.col, endColumn: m.col + 1, message: m.message, severity: m.severity })));
    f.err = mine.some((m) => m.severity === 8);
    if (f.err && first === null) first = [i, mine.find((m) => m.severity === 8).line];
  });
  renderFileTabs();
  if (first) { selectTab(first[0]); state.editor.revealLineInCenter(first[1]); }
}

// ---------- Задания: жеребьёвка, отсчёт попытки, баллы ----------
// Панель привязана к выбранному полигону: задания и критерии берутся из его разметки
// (field.tasks, field.tour). Поле без разметки заданий панель не показывает.
const tourUI = { day: 0, task: 1, status: null, protocol: '' };

async function tourSend(msg) {
  const ok = await window.sim.tour(msg);
  // при настройке молчим: питание ещё может быть выключено, это нормально
  if (!ok && msg.action !== 'configure') setStatus('Задания: включите питание робота — попытку считает физика', 'warn');
  return ok;
}

/** Панель показывается только для полей с заданиями. */
function tourApplyField() {
  const f = state.field;
  const has = !!(f && f.tour && (f.tour.day || (f.tasks || []).length));
  $('tourPanel').style.display = has ? '' : 'none';
  if (!has) { tourUI.day = 0; return false; }
  tourUI.day = f.tour.day || 1; tourUI.hints = 0;
  const list = f.tasks || [];
  if (list.length && !list.some((q) => q.n === tourUI.task)) tourUI.task = list[0].n;
  $('tourTaskWrap').style.display = list.length ? '' : 'none';
  tourFillTasks();
  return true;
}

function tourFillTasks() {
  const sel = $('tourTask');
  const list = (state.field && state.field.tasks) || [];
  sel.innerHTML = '';
  for (const t of list) {
    const o = document.createElement('option'); o.value = String(t.n);
    o.textContent = `${t.lesson && lessonDone(t.n) ? '✓ ' : ''}${t.n}. ${t.title}`;
    sel.appendChild(o);
  }
  sel.value = String(tourUI.task);
  tourShowTask();
}

/** Описание выбранного задания. */
function tourShowTask() {
  const el = $('tourTaskText');
  if (!el) return;
  $('tourDraw').textContent = 'Жеребьёвка';
  const f = state.field;
  if (!f || !tourUI.day) { el.innerHTML = ''; return; }
  const list = f.tasks || [];
  if (!list.length) {
    const t = f.task;
    el.innerHTML = t ? `<b>${t.title}.</b> ${t.text}` : (f.description || '');
    return;
  }
  const t = list.find((q) => q.n === tourUI.task);
  const word = f.tour && f.tour.lessons ? 'Занятие' : 'Задание';
  el.innerHTML = t ? `<b>${word} ${t.n}. ${t.title}.</b> ${t.text}` + (t.lesson ? lessonBlock(t) : '') : '';
  if (t && t.lesson) lessonWire(t);
  // без жребия кнопка только ставит робота на старт
  $('tourDraw').textContent = f.tour && f.tour.judge === 'criteria' && t && !t.lottery ? 'На старт' : 'Жеребьёвка';
}

/** Настроить судью под выбранное поле и задание. */
async function tourConfigure() {
  if (!tourUI.day) return;
  $('tourResult').innerHTML = ''; $('tourLot').textContent = ''; tourUI.protocol = ''; tourUI.logged = false;
  await tourSend({ action: 'configure', cfg: { day: tourUI.day, task: tourUI.task } });
}

/** Поставить робота в стартовую зону задания; курс — из разметки задания (start.yaw_deg), если он задан. */
function tourPlaceRobot(pt) {
  if (!pt || !robot) return;
  const p = fieldToScene(state.field, pt[0], pt[1]);
  robot.position.set(p.x, 0, p.z);
  const t = tourTaskSpec();
  if (t && t.start && t.start.yaw_deg != null) robot.rotation.set(0, THREE.MathUtils.degToRad(t.start.yaw_deg), 0);
  sendPose();
}

// ---------- Занятия: задания с полем lesson (подсказки, заготовка скетча, отметка «пройдено») ----------
function tourTaskSpec() { return ((state.field && state.field.tasks) || []).find((q) => q.n === tourUI.task) || null; }
const lessonKey = (n) => `lesson.done.${state.field && state.field.id}.${n}`;
function lessonDone(n) { try { return localStorage.getItem(lessonKey(n)) === '1'; } catch { return false; } }
function lessonMark(n) { try { localStorage.setItem(lessonKey(n), '1'); } catch { /* не запомнится */ } }

/** Блок занятия под текстом задания: уровень, цель, подсказки по одной, заготовка скетча. */
function lessonBlock(t) {
  const L = t.lesson, shown = tourUI.hints || 0;
  const hints = L.hints.slice(0, shown).map((h, i) => `<div class="hint">Подсказка ${i + 1}. ${esc(h)}</div>`).join('');
  return `<div class="lesson">
    <div class="lessonHead"><span class="lvl">${'★'.repeat(L.level || 1)}</span> ${esc(L.goal || '')}${lessonDone(t.n) ? ' <span class="ok">✓ пройдено</span>' : ''}</div>
    ${hints}
    <div class="lessonBtns">
      <button id="lessonHint" ${shown >= L.hints.length ? 'disabled' : ''}>Подсказка (${shown}/${L.hints.length})</button>
      ${L.sketch ? '<button id="lessonSketch" title="Открыть в редакторе заготовку скетча этого занятия">Заготовка скетча</button>' : ''}
    </div>
    ${L.sketch ? '<div class="muted">Заготовка — каркас: робот готов к работе, но ехать он начнёт, только когда вы допишете строки TODO в setup().</div>' : ''}
    <div class="muted">Порядок: «Загрузить» → «${state.field && state.field.tour && state.field.tour.judge === 'criteria' && !t.lottery ? 'На старт' : 'Жеребьёвка'}» → «Старт» (нажимает SB1) → «Финиш и оценка».</div>
  </div>`;
}
function lessonWire(t) {
  const h = $('lessonHint'); if (h) h.onclick = () => { tourUI.hints = (tourUI.hints || 0) + 1; tourShowTask(); };
  const s = $('lessonSketch');
  if (s) s.onclick = async () => {
    if (!window.confirm('Заменить скетч в редакторе заготовкой занятия? Текущий текст и вкладки пропадут, если вы их не сохранили.')) return;
    try {
      const code = await window.sim.readText(`fields/${state.field.id}/${t.lesson.sketch}`);
      if (code == null) throw new Error(`нет файла fields/${state.field.id}/${t.lesson.sketch}`);
      setSketch(code, []);
      setStatus(`Заготовка ${state.field.tour && state.field.tour.lessons ? 'занятия' : 'задачи'} ${t.n} открыта: допишите строки TODO, затем «Загрузить»`, 'ok');
    } catch (e) { setStatus('Не удалось открыть заготовку: ' + e.message, 'err'); }
  };
}

/** Пресет груза по его роли в жеребьёвке («гипотеза» и «открытие» — разные грани). */
function tourPreset(role) {
  const byId = (id) => state.model3.cargo.find((c) => c.id === id);
  if (role === 'hypothesis' || role === 'discovery') return byId(role) || fieldCargoPreset();
  return fieldCargoPreset();
}

/** Расставить грузы по жребию: те же id, что у судьи. */
function tourPlaceCargo(extra) {
  clearCargo();
  for (const o of extra.objects || []) {
    const m = objectMeshes.get(o.id); if (!m) continue;
    m.position.fromArray(o.p); m.quaternion.fromArray(o.q);
  }
  for (const w of extra.scene || []) addCargo(tourPreset(w.role), w.pos.x, w.pos.z, w.yaw, w.id);
  // груз, который стартует вместе с роботом, — вплотную к передней кромке корпуса (как withRobotAhead в judge/setup.js);
  // раньше стоял в 16 см от центра — на 28 мм внутри корпуса «БУБЫ», и физика выбивала его при включении питания
  for (const id of extra.with_robot || []) {
    const preset = fieldCargoPreset(), g = (state.profile && state.profile.geometry) || {};
    const front = g.outline_mm ? g.outline_mm.x[1] : (g.length_mm || 210) / 2;
    const f = new THREE.Vector3(Math.cos(robot.rotation.y), 0, -Math.sin(robot.rotation.y));
    const p = robot.position.clone().addScaledVector(f, (front + preset.size_mm[0] / 2 + 1) / 1000);
    addCargo(preset, p.x, p.z, robot.rotation.y, id);
  }
}

function tourLotText(extra) {
  const lot = extra.lottery;
  if (!lot) return '';
  if (lot.day === 1 || lot.kind === 'markup') return `Жребий (seed ${lot.seed}): ${lot.note}`;
  return `Жребий (seed ${lot.seed}): гипотеза и открытие — города ${lot.with_discovery.join(', ')}; `
    + `только гипотеза — ${lot.hypothesis_only.join(', ')}; пусто — ${lot.empty.join(', ')}; `
    + `контрольная сумма ${lot.checksum}`;
}

function tourResultTable(r) {
  if (!r) return '';
  const row = (t, v, d) => `<tr><td>${t}${d ? `<div class="muted">${d}</div>` : ''}</td><td class="v">${v}</td></tr>`;
  let body = '';
  if (r.checks) {
    for (const c of r.checks) body += row(c.title, c.ok ? '<span class="ok">да</span>' : '<span class="err">нет</span>', c.detail);
    body += `<tr class="sum"><td>Итого</td><td class="v ${r.points === r.max_points ? 'ok' : 'err'}">${r.points} из ${r.max_points}</td></tr>`;
  } else {
    for (const i of r.items) body += row(i.title, i.points === null ? '—' : `${i.points} из ${i.max_points}`, i.detail);
    body += `<tr class="sum"><td>Итого проверяет симулятор</td><td class="v">${r.points} из ${r.max_points_auto}</td></tr>`;
  }
  return `<table>${body}</table>`;
}

function tourRender(st) {
  if (!st) return;
  tourUI.status = st;
  const NAMES = { off: 'не начато', setup: 'подготовка', ready: 'готов к старту', running: 'попытка идёт',
    finished: 'попытка завершена', scored: 'оценено' };
  const el = $('tourState');
  el.textContent = NAMES[st.state] || st.state;
  el.className = st.state === 'running' ? 'run' : '';
  // оценено — сразу видно, выполнено ли: «оценено» зелёным при 0 баллов путало (снимок пользователя 25.11)
  if (st.state === 'scored' && st.result) {
    const r = st.result, max = r.checks ? r.max_points : r.max_points_auto, full = r.points === max && max > 0;
    el.textContent = full ? `выполнено: ${r.points} из ${max}` : `не выполнено: ${r.points} из ${max}`;
    el.className = full ? 'ok' : r.points > 0 ? 'warn' : 'err';
  }
  $('tourTime').textContent = st.state === 'off' || st.state === 'setup' ? '' : `${(st.elapsed_s ?? 0).toFixed(1)} / ${st.limit_s} с`;
  $('tourMini').textContent = [el.textContent, $('tourTime').textContent].filter(Boolean).join(' · ');
  $('tourDraw').disabled = !tourUI.day || st.state === 'running';
  $('tourStart').disabled = st.state !== 'ready';
  $('tourRestart').disabled = !(st.day === 2 && st.state === 'running' && st.elapsed_s <= 30 && st.restarts === 0);
  $('tourFinish').disabled = !['running', 'finished'].includes(st.state);
  $('tourProtocol').disabled = st.state !== 'scored';
  if (st.result) $('tourResult').innerHTML = tourResultTable(st.result);
  if (st.state === 'scored' && st.result) journalLog(st); else if (st.state !== 'scored') tourUI.logged = false;
  // занятие пройдено на полный балл — отметка в списке (запоминается на этом компьютере)
  const t = tourTaskSpec();
  if (st.state === 'scored' && st.result && t && t.lesson && st.result.points === st.result.max_points && !lessonDone(t.n)) {
    lessonMark(t.n); tourFillTasks(); setStatus(`Занятие ${t.n} пройдено!`, 'ok');
  }
}

// ---------- Журнал попыток (journal/zhurnal.jsonl): каждая оценённая попытка ученика ----------
/** Записать оценённую попытку — один раз на попытку. Без имени ученика попытка не пишется. */
async function journalLog(st) {
  if (tourUI.logged) return;
  tourUI.logged = true;
  const student = $('student').value.trim();
  if (!student) { setStatus('Попытка не записана в журнал: впишите имя ученика в панели заданий', 'warn'); return; }
  const t = tourTaskSpec(), f = state.field || {}, r = st.result;
  const rec = {
    student, field: f.id || $('field').value, field_title: state.fieldTitles[$('field').value] || f.title || '',
    task: t ? t.n : (st.task ?? null), task_title: t ? t.title : (f.task && f.task.title) || '', lesson: !!(t && t.lesson),
    points: r.points, max_points: r.max_points ?? r.max_points_auto, elapsed_s: +(st.elapsed_s ?? 0).toFixed(1),
    failed: (r.checks || []).filter((c) => !c.ok).map((c) => c.title).concat((r.items || []).filter((i) => i.points !== null && i.points < i.max_points).map((i) => i.title)),
    sketch: mainCode(), files: tabFiles(),
  };
  const res = await window.sim.journalAdd(rec);
  if (!res.ok) setStatus('Журнал: ' + res.error, 'err');
}

const jr = { mode: 'sum', list: [], pick: null };
const jrFmtT = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
function jrFiltered() {
  const fld = $('jrField').value, q = $('jrFind').value.trim().toLowerCase();
  return jr.list.filter((r) => (!fld || r.field === fld) && (!q || r.student.toLowerCase().includes(q)));
}
function jrRender() {
  $('jrSum').classList.toggle('on', jr.mode === 'sum'); $('jrAll').classList.toggle('on', jr.mode === 'all');
  const list = jrFiltered();
  $('jrSketch').hidden = true; $('jrOpen').disabled = true; jr.pick = null;
  if (!list.length) {
    $('jrBody').innerHTML = `<div class="empty">${jr.list.length ? 'Ничего не найдено.' : 'Попыток пока нет. Впишите имя ученика в панели заданий — каждая оценённая попытка попадёт сюда.'}</div>`;
    $('jrMsg').textContent = ''; return;
  }
  if (jr.mode === 'sum') {
    const s = journalSummary(list);
    const head = '<tr><th>Ученик</th>' + s.tasks.map((t) => `<th title="${esc(t.field_title)}: ${esc(t.title)}">${esc(String(t.task ?? '—'))}. ${esc((t.title || '').slice(0, 18))}</th>`).join('') + '<th>Пройдено</th></tr>';
    const rows = s.rows.map((r) => {
      let done = 0;
      const cells = s.tasks.map((t) => {
        const c = r.cells[t.key];
        if (!c) return '<td class="c muted">·</td>';
        if (c.done) done++;
        const tip = `попыток: ${c.attempts}; лучшая: ${c.best ?? '—'} из ${c.max ?? '—'}${c.best_s !== null ? `, ${c.best_s} с` : ''}; последняя: ${jrFmtT(c.last_t)}`;
        return `<td class="c ${c.done ? 'done' : c.best ? 'part' : ''}" title="${esc(tip)}">${c.best ?? '—'}/${c.max ?? '—'} <span class="muted">×${c.attempts}</span></td>`;
      }).join('');
      return `<tr><td>${esc(r.student)}</td>${cells}<td class="c">${done} из ${s.tasks.length}</td></tr>`;
    }).join('');
    $('jrBody').innerHTML = `<table>${head}${rows}</table>`;
    $('jrMsg').textContent = `Учеников: ${s.rows.length}, попыток: ${list.length}. В клетке — лучший балл и число попыток (×N); зелёная — задание пройдено.`;
  } else {
    const rows = list.slice().reverse();
    $('jrBody').innerHTML = '<table><tr><th>Время</th><th>Ученик</th><th>Полигон</th><th>Задание</th><th>Баллы</th><th>Время, с</th><th>Не выполнено</th><th>Скетч</th></tr>'
      + rows.map((r, i) => `<tr class="pick" data-i="${i}"><td>${jrFmtT(r.t)}</td><td>${esc(r.student)}</td><td>${esc(r.field_title)}</td><td>${esc(String(r.task ?? ''))}. ${esc(r.task_title)}</td>`
        + `<td class="c ${r.points === r.max_points ? 'done' : r.points ? 'part' : ''}">${r.points ?? '—'}/${r.max_points ?? '—'}</td><td class="c">${r.elapsed_s ?? ''}</td>`
        + `<td>${esc((r.failed || []).join(', ').slice(0, 60))}</td><td class="muted">${esc(r.sketch_hash || '')}</td></tr>`).join('') + '</table>';
    $('jrBody').querySelectorAll('tr.pick').forEach((tr) => (tr.onclick = () => {
      $('jrBody').querySelectorAll('tr.sel').forEach((x) => x.classList.remove('sel')); tr.classList.add('sel');
      jr.pick = rows[+tr.dataset.i];
      $('jrSketch').textContent = jr.pick.sketch || '(скетч не записан)'; $('jrSketch').hidden = false; $('jrOpen').disabled = !jr.pick.sketch;
    }));
    $('jrMsg').textContent = `Попыток: ${list.length}. Щёлкните строку — внизу покажется скетч этой попытки.`;
  }
}
/** Итоги по ученикам и заданиям — из ядра (app/core/journal.js), для отфильтрованного списка. */
const journalSummary = (list) => window.journalKit.summary(list);
async function openJournal() {
  jr.list = await window.sim.journalRead();
  const fields = [...new Map(jr.list.map((r) => [r.field, r.field_title])).entries()];
  const cur = $('jrField').value || (state.field && state.field.id) || '';
  $('jrField').innerHTML = '<option value="">Все полигоны</option>' + fields.map(([id, t]) => `<option value="${esc(id)}">${esc(t || id)}</option>`).join('');
  $('jrField').value = fields.some(([id]) => id === cur) ? cur : '';
  jrRender();
  if (!$('journalDlg').open) $('journalDlg').showModal();
}
function journalInit() {
  try { $('student').value = localStorage.getItem('student') || ''; } catch { /* не критично */ }
  $('student').onchange = () => { try { localStorage.setItem('student', $('student').value.trim()); } catch { /* не критично */ } };
  $('btnJournal').onclick = openJournal;
  $('jrSum').onclick = () => { jr.mode = 'sum'; jrRender(); };
  $('jrAll').onclick = () => { jr.mode = 'all'; jrRender(); };
  $('jrField').onchange = jrRender; $('jrFind').oninput = jrRender;
  $('jrCsv').onclick = async () => { const p = await window.sim.journalCsv(); if (p) $('jrMsg').textContent = 'Сохранено: ' + p; };
  $('jrArchive').onclick = async () => { const n = await window.sim.journalArchive(); if (n) { await openJournal(); $('jrMsg').textContent = `Прежний журнал отложен: journal/${n}`; } };
  $('jrOpen').onclick = () => {
    if (!jr.pick || !jr.pick.sketch) return;
    if (!confirm(`Заменить скетч в редакторе скетчем попытки (${jr.pick.student}, ${jrFmtT(jr.pick.t)})? Несохранённые изменения пропадут.`)) return;
    setSketch(jr.pick.sketch, jr.pick.files || []); $('journalDlg').close();
    setStatus(`Открыт скетч попытки: ${jr.pick.student}, ${jr.pick.task_title || 'задание ' + jr.pick.task}`);
  };
  $('jrClose').onclick = () => $('journalDlg').close();
}

/** Телеметрия и задания: сворачивание; выбор запоминается. */
function hudInit() {
  const hud = $('hud');
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* не критично */ } };
  const setCollapsed = (v) => { hud.classList.toggle('collapsed', v); $('hudToggle').textContent = v ? '+' : '–';
    $('hudToggle').title = v ? 'Развернуть телеметрию' : 'Свернуть телеметрию'; save('hud.collapsed', v); };
  $('hudToggle').onclick = () => setCollapsed(!hud.classList.contains('collapsed'));
  setCollapsed(load('hud.collapsed', false));
  // задания и судья: сворачиваются до строки «Задания · состояние · время»
  const tour = $('tourPanel');
  const setTour = (v) => { tour.classList.toggle('collapsed', v); $('tourToggle').textContent = v ? '+' : '–';
    $('tourToggle').title = v ? 'Развернуть задания и судью' : 'Свернуть задания и судью'; save('tour.collapsed', v); };
  $('tourToggle').onclick = () => setTour(!tour.classList.contains('collapsed'));
  setTour(load('tour.collapsed', false));
}

/** Границы панелей тянутся мышью; размеры запоминаются. */
function splitInit() {
  const root = document.documentElement;
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* не критично */ } };
  root.style.setProperty('--left', get('split.left', '42%'));
  root.style.setProperty('--console', get('split.console', '34%'));

  const drag = (el, move) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const onMove = (ev) => move(ev);
      const onUp = () => { el.classList.remove('drag'); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); resize(); };
      el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp);
    });
  };
  drag($('splitV'), (ev) => {
    const pct = Math.min(75, Math.max(20, (ev.clientX / window.innerWidth) * 100));
    root.style.setProperty('--left', pct.toFixed(1) + '%'); set('split.left', pct.toFixed(1) + '%'); resize();
  });
  drag($('splitH'), (ev) => {
    const left = document.querySelector('.left').getBoundingClientRect();
    const pct = Math.min(80, Math.max(10, ((left.bottom - ev.clientY) / left.height) * 100));
    root.style.setProperty('--console', pct.toFixed(1) + '%'); set('split.console', pct.toFixed(1) + '%');
  });
}

/** Темп эмуляции и пауза. Пауза — тот же темп, равный нулю: модельное время стоит. */
function speedInit() {
  const apply = (v) => {
    state.speed = v;
    window.sim.speed(v);
    document.querySelectorAll('#speed button').forEach((b) => b.classList.toggle('active', +b.dataset.speed === v && v !== 0));
    $('btnPause').classList.toggle('on', v === 0);
    $('btnPause').textContent = v === 0 ? '▶' : '❚❚';
  };
  document.querySelectorAll('#speed button').forEach((b) => (b.onclick = () => apply(+b.dataset.speed)));
  $('btnPause').onclick = () => apply(state.speed === 0 ? (state.lastSpeed || 1) : (state.lastSpeed = state.speed, 0));
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && document.activeElement === document.body) { e.preventDefault(); $('btnPause').click(); }
  });
  state.speed = 1;
}

function tourInit() {
  $('tourTask').onchange = () => { tourUI.task = +$('tourTask').value; tourUI.hints = 0; tourShowTask(); tourConfigure(); };
  // «Жеребьёвка» — всегда новая попытка: после включения питания судья создаётся заново,
  // а после оценки прежняя попытка закрыта
  $('tourDraw').onclick = async () => {
    await tourConfigure();
    await tourSend({ action: 'draw', preset: fieldCargoPreset() });
  };
  $('tourStart').onclick = async () => {
    await tourSend({ action: 'start' });
    pressButton(true); setTimeout(() => pressButton(false), 150);   // кнопка «старт» на роботе
  };
  $('tourRestart').onclick = () => tourSend({ action: 'restart' });
  $('tourFinish').onclick = () => tourSend({ action: 'score' });
  $('tourProtocol').onclick = async () => {
    if (!tourUI.protocol) return;
    const st = tourUI.status || {};
    const name = `protokol-pole${st.day || 1}${st.task ? '-zadanie' + st.task : ''}.md`;
    const p = await window.sim.saveProtocol(tourUI.protocol, name);
    if (p) setStatus('Протокол сохранён: ' + p);
  };
}

/** Сообщение «tour» из потока эмуляции. */
function tourMessage(msg) {
  if (msg.error) setStatus('Задания: ' + msg.error, 'err');
  if (msg.extra && msg.extra.scene !== undefined) {
    tourPlaceRobot(msg.extra.start_point);
    tourPlaceCargo(msg.extra);
    $('tourLot').textContent = tourLotText(msg.extra)
      + (msg.extra.start_zone ? '' : ' · старт из произвольной точки полигона');
  }
  if (msg.extra && msg.extra.protocol) tourUI.protocol = msg.extra.protocol;
  if (msg.extra && msg.extra.ok === false) setStatus('Перезапуск: ' + msg.extra.reason, 'warn');
  tourRender(msg.status);
}

// ---------- Запуск ----------
(async () => {
  state.info = await window.sim.info();
  if (state.info.error) { setStatus(state.info.error, 'err'); return; }
  if (!state.info.arduinoCli) setStatus('Не найден arduino-cli', 'warn');
  state.fieldTitles = {};
  for (const f of state.info.fields) {
    let title = f;
    try { const j = await window.sim.readJson(`fields/${f}/field.json`); title = j.short_title || j.title || f; } catch { /* имя папки */ }
    state.fieldTitles[f] = title;
    const o = document.createElement('option'); o.value = f; o.textContent = title; $('field').appendChild(o);
  }
  $('field').onchange = async () => {
    clearCargo();
    await loadField($('field').value);
    if (state.power) window.sim.robot({ type: 'set-field', fieldId: state.field.id, pose: robotPose() });
  };
  $('btnRun').onclick = compileAndRun;
  $('btnPower').onclick = () => setPower(!state.power);
  $('btnCargo').onclick = () => addCargoAhead();
  wireCargoDlg();
  journalInit();
  $('btnSettings').onclick = openSettings;
  $('btnFieldEditor').onclick = () => window.sim.openFieldEditor();
  $('btnRobotEditor').onclick = () => window.sim.openRobotEditor();
  // профиль робота сохранили в редакторе — берём его заново; питание выключается,
  // потому что работающая попытка шла на прежних параметрах
  window.sim.onRobotsChanged(async (file) => {
    if (file !== state.profileFile) return;
    if (state.power) await setPower(false);
    await loadRobot(file);
    setStatus('Робот обновлён из редактора', 'ok');
  });
  // поле добавили или изменили в редакторе — обновляем список, не перезапуская программу
  window.sim.onFieldsChanged(async () => {
    const info = await window.sim.info();
    const cur = $('field').value;
    state.info.fields = info.fields;
    $('field').innerHTML = '';
    for (const f of info.fields) {
      let title = f;
      try { const j = await window.sim.readJson(`fields/${f}/field.json`); title = j.short_title || j.title || f; } catch { /* имя папки */ }
      const o = document.createElement('option'); o.value = f; o.textContent = title; $('field').appendChild(o);
    }
    $('field').value = info.fields.includes(cur) ? cur : info.fields[0];
  });
  document.querySelectorAll('.views button[data-view]').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  $('btnToStart').onclick = () => { placeRobotAtStart(); if (state.view === 'close') setView('close'); };
  $('setClose').onclick = () => $('settings').close();
  $('setGfx').onchange = () => setGfx($('setGfx').value);
  $('setFolder').onclick = () => chooseCli('folder');
  $('setFile').onclick = () => chooseCli('file');
  $('setInstall').onclick = async () => { $('setInstall').disabled = true; $('setLog').textContent = ''; await window.sim.installPicoCore(); refreshSettings(); };
  $('btnRobot').onpointerdown = () => pressButton(true);
  for (const ev of ['pointerup', 'pointerleave']) $('btnRobot').addEventListener(ev, () => pressButton(false));
  $('btnRobot2').onpointerdown = () => pressButton2(true);
  for (const ev of ['pointerup', 'pointerleave']) $('btnRobot2').addEventListener(ev, () => pressButton2(false));
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && document.activeElement === document.body) { e.preventDefault(); pressButton(true); } });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') pressButton(false); });
  $('btnSave').onclick = saveSketch;
  $('btnLibs').onclick = openLibs;
  $('libClose').onclick = () => $('libs').close();
  $('libFind').onclick = () => libsSearch();
  $('libQuery').onkeydown = (e) => { if (e.key === 'Enter') libsSearch(); };
  $('btnOpen').onclick = async () => { const r = await window.sim.openSketch(); if (r) { state.sketchPath = r.path; setSketch(r.code, r.files); } };
  document.querySelectorAll('.tabs button[data-tab]').forEach((b) => (b.onclick = () => { showTab(b.dataset.tab); plotDraw(); }));
  tourInit(); hudInit(); speedInit(); splitInit();
  $('serialForm').onsubmit = (e) => {
    e.preventDefault();
    const eol = ($('serEol').value || '').replace(/\\n/g, '\n').replace(/\\r/g, '\r');
    window.sim.serialIn($('serialInput').value + eol);
    $('serialInput').value = '';
  };
  $('serClear').onclick = () => { $('serial').textContent = ''; state.serBuf = ''; state.lineBuf = ''; if (plot) plot.clear(); };
  plot = new Plot($('plotCanvas'));
  new ResizeObserver(plotDraw).observe($('plot'));
  $('serSave').onclick = async () => {
    const p = await window.sim.saveText($('serial').textContent, 'monitor-porta.txt');
    if (p) setStatus('Сохранено: ' + p);
  };

  resize(); animate();
  await initEditor();
  // робот один — «БУБА»; в шапке — надпись «Робот» и кнопка редактора
  const first = state.info.robots.includes(ROBOT_FILE) ? ROBOT_FILE : state.info.robots[0];
  if (!first) {
    setStatus('Нет профиля робота: в папке robots нет robot-buba-2627.json и заводской копии robots/factory. Распакуйте проект заново целиком.', 'err');
    await loadField(state.info.fields[0]);
    return;
  }
  await loadRobot(first); await loadPins(first);
  await loadField(state.info.fields[0]);
  if (state.info.profileNote) setStatus('Профиль робота ' + state.info.profileNote, /не удалось/.test(state.info.profileNote) ? 'err' : 'ok');

  if (state.info.selftest === 'field') { window.sim.openFieldEditor(); return; }
  if (state.info.selftest === 'robot') { window.sim.openRobotEditor(); return; }
  if (state.info.selftest) {
    // Ошибку самопроверки нужно увидеть отчётом, а не зависанием окна.
    try { await (await import('./selftest.js')).run(state.info.selftest, selftestCtx()); }
    catch (e) { await window.sim.selftestDone({ selftestError: String((e && e.stack) || e) }); }
  }
})();

// Что самопроверка видит из этого файла. Изменяемые ссылки — через get, иначе они застынут.
function selftestCtx() {
  return {
    $, sleep, state, camera, renderer, controls, frameTimes, cargoMeshes, objectMeshes, markPress, loadRobot, scene, drawScreen, setRgb, drawVoltmeter, batteryVolts, tabs: { addTab, selectTab, closeTab, showBuildMarks, tabFiles, mainCode, setSketch, newTabPrompt }, DEFAULT_SKETCH, clearCargo, addCargoAhead, ctrlLocal, compileAndRun, serialAppend, setPower, setView, showTab,
    get robot() { return robot; }, get plot() { return plot; }, get wallGroup() { return wallGroup; },
    get led1() { return led1; }, get buttonMark() { return buttonMark; }, get displayMesh() { return displayMesh; }, get rgbLeds() { return rgbLeds; }, get voltmeter() { return voltmeter; },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
