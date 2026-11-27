'use strict';
// Грузы: свои типы (размер, форма, масса, цвет), запись и чтение, груз как предмет поля, физика и судья.
// Запуск: node app/test/cargo-tests.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../core/cargo.js');
const { World } = require('../core/world.js');
const B = require('../core/judge/bodies.js');
const G = require('../core/judge/geom2d.js');
const { loadFactoryBuba } = require('./buba-default.js');

const ROOT = path.resolve(__dirname, '..', '..');
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
const area = (poly) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

(async () => {
  console.log('1. Проверка груза');
  {
    const ok = C.normalize({ id: 'kub-50', title: 'Кубик', shape: 'box', size_mm: [50, 50, 50], mass_g: 40, color: '#e0a030' });
    check('кубик 50 мм принят, цвет — на все грани', ok.ok && ok.cargo.face_colors.sides === '#e0a030' && ok.cargo.face_colors.top === '#e0a030');
    const cyl = C.normalize({ id: 'banka', shape: 'cylinder', size_mm: [66, 10, 115], mass_g: 30 });
    check('цилиндр: ширина равна диаметру', cyl.ok && cyl.cargo.size_mm[1] === 66, JSON.stringify(cyl.cargo.size_mm));
    check('слишком маленький — ошибка с понятным текстом', !C.normalize({ id: 'a', size_mm: [5, 50, 50], mass_g: 10 }).ok
      && /от 10 до 400 мм/.test(C.normalize({ id: 'a', size_mm: [5, 50, 50], mass_g: 10 }).errors.join()));
    check('масса вне границ — ошибка', !C.normalize({ id: 'a', size_mm: [50, 50, 50], mass_g: 5000 }).ok);
    check('код с пробелом или кириллицей — ошибка', !C.normalize({ id: 'мой груз', size_mm: [50, 50, 50], mass_g: 10 }).ok);
    check('неизвестная форма — брусок', C.normalize({ id: 'x', shape: 'sphere', size_mm: [50, 50, 50], mass_g: 10 }).cargo.shape === 'box');
  }

  console.log('\n2. Свои грузы: запись и чтение рядом со встроенными');
  {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cargo-'));
    fs.mkdirSync(path.join(tmp, 'objects'));
    fs.copyFileSync(path.join(ROOT, 'objects', 'cargo-presets.json'), path.join(tmp, 'objects', 'cargo-presets.json'));
    const t0 = C.loadCargoTypes(tmp).cargo;
    const base = t0.length;
    check('без своих грузов: первыми «Куб» и «Цилиндр», затем грузы заданий', t0[0].title === 'Куб' && t0[0].shape === 'box' && t0[0].base
      && t0[1].title === 'Цилиндр' && t0[1].shape === 'cylinder' && t0.slice(2).every((c) => c.tour && !c.user), t0.map((c) => c.title).join(', '));
    const n = C.saveUserCargo(tmp, [
      { id: 'kub-50', title: 'Кубик 50', shape: 'box', size_mm: [50, 50, 50], mass_g: 40, face_colors: { sides: '#e0a030', top: '#ffffff' }, user: true },
      { id: 'banka', title: 'Банка', shape: 'cylinder', size_mm: [66, 66, 115], mass_g: 30, color: '#3070e0' },
    ]);
    const t = C.loadCargoTypes(tmp).cargo;
    check('записано два своих груза, в списке — основные, свои и грузы заданий', n === 2 && t.length === base + 2 && t.filter((c) => c.user).length === 4);
    C.saveUserCargo(tmp, t.filter((c) => c.user).map((c) => (c.id === 'kub' ? { ...c, size_mm: [120, 80, 40], face_colors: { sides: '#ff0000' } } : c)));
    const t2 = C.loadCargoTypes(tmp).cargo, kub = t2.find((c) => c.id === 'kub');
    check('«Куб» настраивается: размер и цвет сохраняются, остаётся первым и основным', t2[0] === kub && kub.base && kub.size_mm.join() === '120,80,40' && kub.face_colors.sides === '#ff0000');
    check('в файл не попадают служебные отметки', !/"(base|user|tour)"/.test(fs.readFileSync(path.join(tmp, 'objects', 'cargo-user.json'), 'utf8')));
    check('свой груз читается как записан', JSON.stringify(t.find((c) => c.id === 'banka').size_mm) === '[66,66,115]' && t.find((c) => c.id === 'kub-50').face_colors.top === '#ffffff');
    let err = '';
    try { C.saveUserCargo(tmp, [{ id: 'a', size_mm: [50, 50, 50], mass_g: 10 }, { id: 'a', size_mm: [60, 60, 60], mass_g: 10 }]); } catch (e) { err = e.message; }
    check('повтор кода — запись отклоняется', /повторяется/.test(err), err);
    err = '';
    try { C.saveUserCargo(tmp, [{ id: 'b', size_mm: [500, 50, 50], mass_g: 10 }]); } catch (e) { err = e.message; }
    check('неверный размер — запись отклоняется, прежний файл цел', /размер/.test(err) && C.loadCargoTypes(tmp).cargo.filter((c) => c.user).length === 4, err);
    fs.writeFileSync(path.join(tmp, 'objects', 'cargo-user.json'), '{ сломано');
    check('испорченный файл своих грузов — остаются встроенные', C.loadCargoTypes(tmp).cargo.length === base);
    fs.rmSync(tmp, { recursive: true, force: true });
    check('встроенные грузы проекта проходят проверку', C.loadCargoTypes(ROOT).cargo.every((c) => C.normalize(c).ok));
  }

  console.log('\n3. Груз как предмет поля');
  {
    const cyl = C.normalize({ id: 'banka', title: 'Банка', shape: 'cylinder', size_mm: [66, 66, 115], mass_g: 30, color: '#3070e0' }).cargo;
    const o = C.makeObject(cyl, [1000.04, 500], C.nextId([{ id: 'GR1' }], 'GR'));
    check('предмет: код GR2, форма, размер, масса, цвет, свободный', o.id === 'GR2' && o.shape === 'cylinder' && o.size_mm[2] === 115
      && o.mass_g === 30 && o.color === '#3070e0' && o.fixed === false && o.center[0] === 1000);
  }

  console.log('\n4. Физика и судья');
  {
    await World.init();
    const prof = loadFactoryBuba();
    const box = C.normalize({ id: 'kub', shape: 'box', size_mm: [80, 80, 80], mass_g: 100 }).cargo;
    const cyl = C.normalize({ id: 'banka', shape: 'cylinder', size_mm: [66, 66, 115], mass_g: 30 }).cargo;
    const w = new World(prof, [2000, 2000]);
    w.addCargo('k', box, { x: 0.5, z: 0 }, 0.3);
    w.addCargo('b', cyl, { x: -0.5, z: 0 }, 0);
    for (let i = 0; i < 500; i++) w.step();
    const st = w.cargoState();
    const k = st.find((q) => q.id === 'k'), b = st.find((q) => q.id === 'b');
    check('куб лежит на полу: центр на половине высоты', Math.abs(k.p[1] - 0.04) < 0.002, `${(k.p[1] * 1000).toFixed(1)} мм`);
    check('цилиндр стоит на торце: центр на половине высоты', Math.abs(b.p[1] - 0.0575) < 0.002, `${(b.p[1] * 1000).toFixed(1)} мм`);
    const field = { size_mm: [2000, 2000] };
    const pb = B.cargoBody(field, b, cyl), pk = B.cargoBody(field, k, box);
    check('судья видит цилиндр кругом: площадь проекции ≈ π·33²', Math.abs(area(pb.poly) - Math.PI * 33 * 33) / (Math.PI * 33 * 33) < 0.02, `${area(pb.poly).toFixed(0)} мм²`);
    check('и куб — квадратом 80 × 80', Math.abs(area(pk.poly) - 6400) < 30, `${area(pk.poly).toFixed(0)} мм²`);
    check('проекция цилиндра — в круге радиуса 34 вокруг центра', G.inside(pb.poly, { kind: 'circle', center: pb.center, r: 34 }));
  }

  console.log('\n5. Наложение на полу (пока физика стоит): груз не входит в робота и в другие грузы');
  {
    const O = require('../core/overlap.js');
    const robot = { x: 0, z: 0, yaw: 0, L: 0.24, W: 0.2, ox: 0.01, oz: 0 };
    const kub = { x: 0, z: 0, yaw: 0, L: 0.1, W: 0.1 }, cyl = { x: 0, z: 0, yaw: 0, L: 0.07, W: 0.07, cyl: true };
    check('куб в роботе — пересекаются; в стороне — нет', O.overlaps({ ...kub, x: 0.1 }, robot) && !O.overlaps({ ...kub, x: 0.3 }, robot));
    check('поворот учитывается: брусок 300×20 под 90° не задевает куб сбоку', !O.overlaps({ x: 0, z: 0, yaw: Math.PI / 2, L: 0.3, W: 0.02 }, { ...kub, x: 0.1 })
      && O.overlaps({ x: 0, z: 0, yaw: 0, L: 0.3, W: 0.02 }, { ...kub, x: 0.1 }));
    check('цилиндр — круг: по диагонали куба 100 цилиндр Ø70 не задевает угол', !O.overlaps({ ...cyl, x: 0.081, z: 0.081 }, kub)
      && O.overlaps({ ...cyl, x: 0.08, z: 0 }, kub));
    // «Груз +» дважды подряд: второй груз — не в первом и не в роботе
    const ahead = { ...kub, x: 0.13 + 0.05 + 0.03 };
    const s1 = O.freeSpot(ahead, [robot], { dir: [1, 0] });
    const s2 = O.freeSpot(ahead, [robot, { ...kub, ...s1 }], { dir: [1, 0] });
    check('первый груз — прямо перед роботом', Math.abs(s1.x - ahead.x) < 1e-9 && s1.z === 0);
    check('второй груз — дальше, не в первом и не в роботе', !O.overlaps({ ...kub, ...s2 }, { ...kub, ...s1 }) && !O.overlaps({ ...kub, ...s2 }, robot) && s2.x > s1.x);
    check('у края поля груз не выходит за поле', (() => { const p = O.freeSpot({ ...kub, x: 0.98 }, [], { hx: 1, hz: 1 }); return p && p.x <= 0.95 + 1e-9; })());
    // робот наехал мышью на два груза, один из них прижат к стенке
    const wall = { x: 0.35, z: 0, yaw: 0, L: 0.02, W: 1 };
    const r = O.pushOut({ ...robot, x: 0.05 }, [{ ...kub, x: 0.15 }, { ...cyl, x: 0.0, z: 0.16 }], [wall]);
    check('робот выталкивает грузы: ни один не в роботе, не в стенке и не друг в друге',
      r.stuck.length === 0 && r.shapes.every((c) => !O.overlaps(c, { ...robot, x: 0.05 }) && !O.overlaps(c, wall)) && !O.overlaps(r.shapes[0], r.shapes[1]), JSON.stringify(r.shapes.map((c) => [c.x.toFixed(3), c.z.toFixed(3)])));
    // груз зажат: между роботом и стенкой ему не поместиться — груз остаётся у стенки, робот отступает
    const pr = { ...robot, x: 0.15 };
    const z = O.pushOut(pr, [{ ...kub, x: 0.2 }], [wall]);
    const back = O.slideOut(pr, z.stuck.map((i) => z.shapes[i]));
    check('зажатый груз не входит в стенку, робот отступает из него', z.stuck.length === 1 && !O.overlaps(z.shapes[0], wall) && !O.overlaps(back, z.shapes[0]) && back.x < 0.15,
      `робот x = ${back.x.toFixed(3)}`);
    const far = O.pushOut(robot, [{ ...kub, x: 0.5 }], []);
    check('груз в стороне робот не трогает', far.moved.length === 0 && far.shapes[0].x === 0.5);
    const sl = O.slideOut({ ...kub, x: 0.05 }, [robot], { hx: 1, hz: 1 });
    check('перетаскиваемый груз выходит из робота', !O.overlaps(sl, robot));

    // в физике: два груза, положенные «Груз +» подряд, не разлетаются при включении питания
    const w = new World(loadFactoryBuba(), [2000, 2000]);
    const k = C.loadCargoTypes(ROOT).cargo.find((c) => c.id === 'kub');
    w.addCargo('a', k, { x: s1.x, z: s1.z }, 0); w.addCargo('b', k, { x: s2.x, z: s2.z }, 0);
    for (let i = 0; i < 240; i++) w.step();
    const st = w.cargoState();
    const moved = Math.max(Math.hypot(st[0].p[0] - s1.x, st[0].p[2] - s1.z), Math.hypot(st[1].p[0] - s2.x, st[1].p[2] - s2.z));
    check('после включения физики грузы стоят на месте (сдвиг < 2 мм)', moved < 0.002, `${(moved * 1000).toFixed(2)} мм`);
  }

  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
