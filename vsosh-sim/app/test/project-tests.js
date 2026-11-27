'use strict';
// Целостность проекта: одно место правды там, где файл существует в двух копиях.
// Запуск: node app/test/project-tests.js
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
const files = (dir, skip = []) => {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip.includes(r)) continue;
      if (e.isDirectory()) walk(path.join(d, e.name), r); else out.push(r);
    }
  };
  walk(dir, '');
  return out.sort();
};

console.log('1. Приложение app-win в ногу с исходниками app');
{
  const src = path.join(ROOT, 'app');
  const built = path.join(ROOT, 'app-win', 'resources', 'app');
  if (!fs.existsSync(built)) {
    console.log('     пропуск: собранного приложения нет (app-win)');
  } else {
    // package-lock и тесты в сборку не входят
    const want = files(src, ['node_modules', 'test']).filter((f) => f !== 'package-lock.json');
    const stale = want.filter((f) => {
      const b = path.join(built, f);
      return !fs.existsSync(b) || !fs.readFileSync(b).equals(fs.readFileSync(path.join(src, f)));
    });
    check('все исходники перенесены в app-win', stale.length === 0,
      stale.length ? `отстали: ${stale.join(', ')} — запустите sborka.bat` : `${want.length} файлов`);
    const deps = Object.keys(JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')).dependencies || {});
    const missing = deps.filter((d) => !fs.existsSync(path.join(built, 'node_modules', d)));
    check('зависимости приложения на месте', missing.length === 0,
      missing.length ? `нет в сборке: ${missing.join(', ')} — нужна полная пересборка` : deps.join(', '));
  }
}

console.log('\n2. Распиновка «БУБЫ» и примеры скетчей');
{
  const prof = JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', 'factory', 'robot-buba-2627.json'), 'utf8'));
  check('заводской профиль робота на месте — robots/factory/robot-buba-2627.json', !!prof);
  const hdr = path.resolve(ROOT, 'robots', prof.controller.pinout);
  check('файл распиновки из профиля лежит на месте', fs.existsSync(hdr), path.relative(ROOT, hdr));
  // примеры берут выводы из robot_pins.h (его подкладывает симулятор) — без своих копий распиновки
  const ex = path.join(ROOT, 'firmware', 'pico', 'examples');
  const bad = [];
  for (const d of fs.readdirSync(ex)) {
    const ino = path.join(ex, d, d + '.ino');
    if (!fs.existsSync(ino)) { bad.push(d + ': нет ' + d + '.ino'); continue; }
    const t = fs.readFileSync(ino, 'utf8');
    if (!/#include\s+"robot_pins(_buba)?\.h"/.test(t)) bad.push(d + ': нет #include "robot_pins.h"');
    if (fs.readdirSync(path.join(ex, d)).some((f) => /^robot_pins/.test(f))) bad.push(d + ': своя копия распиновки');
  }
  check('примеры подключают robot_pins.h', bad.length === 0, bad.join('; '));
}

console.log('\n3. Полигоны: ровно одно поле открывается при запуске');
{
  const shown = [];
  for (const id of fs.readdirSync(path.join(ROOT, 'fields'))) {
    const fj = path.join(ROOT, 'fields', id, 'field.json');
    if (!fs.existsSync(fj)) continue;
    const f = JSON.parse(fs.readFileSync(fj, 'utf8'));
    if (!f.hidden) shown.push({ id, def: !!f.default });
  }
  const def = shown.filter((x) => x.def);
  check('ровно одно поле помечено основным (default)', def.length === 1,
    def.length ? def.map((x) => x.id).join(', ') : `в списке ${shown.map((x) => x.id).join(', ')}`);
}

console.log('\n4. Скрипты для Windows');
{
  const bats = ['sborka.bat', 'test.bat'].map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);
  // в cmd «никуда» — это nul; путь из Linux там не существует, и строка скрипта падает
  const bad = bats.filter(([, t]) => t.includes('/dev/' + 'null')).map(([f]) => f);
  check('в скриптах нет путей из Linux', bad.length === 0, bad.join(', '));
  const sb = bats[0][1];
  const dirs = fs.readdirSync(path.join(ROOT, 'app'), { withFileTypes: true })
    .filter((e) => e.isDirectory() && !['node_modules', 'test'].includes(e.name)).map((e) => e.name);
  const missing = dirs.filter((d) => !sb.includes(`"app\\${d}"`));
  check('sborka.bat переносит все папки приложения', missing.length === 0, missing.length ? 'нет: ' + missing.join(', ') : dirs.join(', '));
  const tests = fs.readdirSync(path.join(ROOT, 'app', 'test')).filter((f) => /-tests(-b)?\.js$/.test(f));
  const tb = bats[1][1], all = fs.readFileSync(path.join(ROOT, 'app', 'test', 'run-all.js'), 'utf8');
  const unlisted = tests.filter((f) => !all.includes(f));
  check('run-all.js (его запускает test.bat) запускает все наборы тестов', unlisted.length === 0, unlisted.join(', '));
  check('test.bat запускает run-all.js и не закрывает окно до нажатия клавиши', /run-all\.js/.test(tb) && /^pause\r?$/m.test(tb));
  check('скрипты .bat — с переводами строк Windows (CRLF)', bats.every(([, t]) => !/[^\r]\n/.test(t)), bats.filter(([, t]) => /[^\r]\n/.test(t)).map(([f]) => f).join(', '));
}

console.log('\n5. Руководство учителя');
{
  const R = require('../../tools/docs/rukovodstvo.js');
  const now = fs.existsSync(R.OUT) ? fs.readFileSync(R.OUT, 'utf8') : '';
  check('docs/rukovodstvo-uchitelya.md совпадает с решениями (иначе: node tools/docs/rukovodstvo.js)', now === R.build());
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
