'use strict';
// Проверка связей между app.js и selftest.js без запуска окна.
// Самопроверка лежит отдельным модулем и видит только то, что ей передали в selftestCtx();
// если в ней появится имя из app.js, которое не передано, окно упадёт на самопроверке.
// Запуск: node app/test/renderer-tests.js
const fs = require('fs');
const path = require('path');

const DIR = path.resolve(__dirname, '..', 'renderer');
const app = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
const st = fs.readFileSync(path.join(DIR, 'selftest.js'), 'utf8');

let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

// Имена верхнего уровня app.js, включая объявления через запятую: let a = 1, b = 2;
const names = (src, topOnly) => {
  const out = new Set();
  const re = topOnly ? /^(?:const|let|var)\s+(.+)$/gm : /(?:const|let|var)\s+(.+)$/gm;
  for (const m of src.matchAll(re)) for (const n of m[1].matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*(?==|,|;|$)/g)) out.add(n[1]);
  const fn = topOnly ? /^(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/gm : /(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/gm;
  for (const m of src.matchAll(fn)) out.add(m[1]);
  for (const m of src.matchAll(/^import\s+(?:\*\s+as\s+)?([A-Za-z_$][\w$]*)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^import\s+\{([^}]*)\}/gm)) for (const n of m[1].split(',')) out.add(n.trim());
  return out;
};

// что app.js кладёт в контекст: обычные имена и get-свойства для изменяемых ссылок
const ctxBody = app.slice(app.indexOf('function selftestCtx()'));
const passed = new Set();
for (const m of ctxBody.matchAll(/get\s+([A-Za-z_$][\w$]*)\(\)\s*\{\s*return/g)) passed.add(m[1]);
for (const line of ctxBody.split('\n').slice(0, 8)) {
  if (!line.includes(',') || line.includes('get ')) continue;
  for (const n of line.split(',')) { const v = n.trim(); if (/^[A-Za-z_$][\w$]*$/.test(v)) passed.add(v); }
}
check('контекст непустой', passed.size > 5, `передано ${passed.size} имён`);
const ctxLine = st.match(/\(\{([^}]*)\} = ctx\)/);
check('selftest.js разбирает контекст одной строкой', !!ctxLine);
const taken = new Set((ctxLine ? ctxLine[1] : '').split(',').map((s) => s.trim()).filter(Boolean));
check('самопроверка разбирает только то, что ей передали',
  [...taken].every((n) => passed.has(n)), [...taken].filter((n) => !passed.has(n)).join(', '));

// Код самопроверки без комментариев и строк: что в нём упомянуто «голым» именем
const code = st
  .replace(/`[\s\S]*?`/g, '``').replace(/'[^'\n]*'/g, "''").replace(/"[^"\n]*"/g, '""')
  .split('\n').map((l) => l.split('//')[0]).join('\n');
const used = new Set([...code.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
for (const m of code.matchAll(/\bapp\.([A-Za-z_$][\w$]*)/g)) used.add(m[1]);   // изменяемые ссылки читаются как app.robot
const own = names(st, false);
const missing = [...names(app, true)].filter((n) => used.has(n) && !own.has(n) && !passed.has(n));
check('самопроверка не берёт из app.js ничего мимо контекста', missing.length === 0, missing.join(', '));

// Лишнее в контексте — не ошибка, но лучше знать
const extra = [...passed].filter((n) => !used.has(n));
if (extra.length) console.log(`     справка: в контексте не используется: ${extra.join(', ')}`);

// Каждый элемент, который app.js ищет по id, есть в index.html (опечатка или удалённое поле — окно падает при запуске)
{
  const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const made = new Set([...app.matchAll(/\.id\s*=\s*'([^']+)'/g), ...app.matchAll(/<\w+[^>`]*\sid="([^"$]+)"/g)].map((m) => m[1]));   // создаются в коде
  const want = [...new Set([...app.matchAll(/\$\('([A-Za-z][\w-]*)'\)/g)].map((m) => m[1]))];
  const lost = want.filter((n) => !ids.has(n) && !made.has(n));
  check('все элементы, которые ищет app.js, есть в index.html', lost.length === 0, lost.join(', '));
  check('окна «Грузы» и «Журнал попыток» на месте', ['cargoDlg', 'cargoType', 'journalDlg', 'student', 'btnJournal'].every((n) => ids.has(n)));
  check('заголовок окна — «Grizzly»', /<title>Grizzly<\/title>/.test(html));
  // то же для редакторов поля и робота
  for (const ed of ['editor-field', 'editor-robot']) {
    const d = path.resolve(DIR, '..', ed);
    const h = fs.readFileSync(path.join(d, 'index.html'), 'utf8'), js = fs.readFileSync(path.join(d, 'editor.js'), 'utf8');
    const have = new Set([...h.matchAll(/\sid="([^"]+)"/g), ...js.matchAll(/\.id\s*=\s*'([^']+)'/g), ...js.matchAll(/\sid="([^"$]+)"/g)].map((m) => m[1]));
    const miss = [...new Set([...js.matchAll(/\$\('([A-Za-z][\w-]*)'\)/g)].map((m) => m[1]))].filter((n) => !have.has(n));
    check(`${ed}: все элементы, которые ищет editor.js, есть`, miss.length === 0, miss.join(', '));
  }
}

check('самопроверка не загружается в обычной работе', /if \(state\.info\.selftest\) \{/.test(app) && /import\('\.\/selftest\.js'\)/.test(app));
check('ошибка самопроверки уходит отчётом, а не зависанием', /catch \(e\) \{ await window\.sim\.selftestDone/.test(app));


// --- Скетч из нескольких файлов: компилятор кладёт вкладки рядом с основным файлом; автоформат
(async () => {
  const C = require('../core/compiler.js');
  const ok = ['util.h', 'motors.cpp', 'helpers.ino', 'a-b_1.hpp'].every((n) => C.SKETCH_FILE.test(n));
  const bad = ['bad name.h', '../x.h', 'x.txt', 'robot.exe', '.h'].every((n) => !C.SKETCH_FILE.test(n));
  check('имена вкладок: .h .hpp .c .cpp .ino, без пробелов и путей', ok && bad);
  const { formatCode } = require('../core/formatter.js');
  const src = '// Пояснение по-русски, длинное, переносить его нельзя ни в коем случае, пусть остаётся одной строкой\n'
    + '#include "robot_pins.h"\n#include <Servo.h>\nvoid setup(){pinMode(BTN_1,INPUT);}\nvoid loop(){if(digitalRead(BTN_1)==HIGH){delay(10);}}\n';
  const r = await formatCode(src, 'sketch.ino');
  check('автоформат: отступ 2, скобки на строке, комментарии и порядок #include не меняются', r.ok
    && r.code.includes('void setup() {\n  pinMode(BTN_1, INPUT);\n}') && r.code.includes('  if (digitalRead(BTN_1) == HIGH) {\n    delay(10);\n  }')
    && r.code.split('\n')[0] === src.split('\n')[0] && r.code.indexOf('robot_pins.h') < r.code.indexOf('Servo.h'), r.ok ? '' : r.error);
  const again = await formatCode(r.code, 'sketch.ino');
  check('автоформат повторно ничего не меняет', again.ok && again.code === r.code);
  const broken = await formatCode('void loop() { if (x {\n', 'sketch.ino');
  check('незакрытая скобка — автоформат не падает', broken.ok);
  // переход к объявлению: поиск по тексту вкладок
  const nav = await import(require('url').pathToFileURL(path.join(DIR, 'code-nav.js')).href);
  const mainT = '#include "util.h"\n// int fake = 1;\nvolatile long encL = 0, encR = 0;\nAdafruit_SSD1306 oled(128, 64, &Wire, -1);\n'
    + 'enum Mode { IDLE, RUN = 2 };\nvoid motor(int in1, int v) {\n  for (int i = 0; i < 3; i++) analogWrite(in1, v);\n}\n'
    + 'void loop() { drive(dir * pwm, 1); motor(1, twice(2)); Serial.println("motor"); }\n';
  const utilT = '#pragma once\nint twice(int x);\nint twice(int x) { return 2 * x; }\n';
  const names = nav.declarations(mainT).map((d) => d.kind[0] + ':' + d.name).join(' ');
  check('объявления: переменные через запятую, объект с аргументами, перечисление, функция и её параметры',
    ['v:encL', 'v:encR', 'v:oled', 't:Mode', 'e:IDLE', 'e:RUN', 'f:motor', 'p:in1', 'p:v', 'v:i'].every((k) => names.split(' ').includes(k))
    && !/:fake|:pwm|:dir\b/.test(names), names);
  const files = [{ name: 'sketch.ino', text: mainT }, { name: 'util.h', text: utilT }];
  const d1 = nav.findDefinitions(files, 'twice', { file: 'sketch.ino', line: 9 })[0];
  check('F12 по функции из другой вкладки — к определению с телом, а не к прототипу', d1 && d1.file === 'util.h' && d1.line === 3);
  check('вхождения имени — без комментариев и строк', nav.occurrences(mainT, 'motor').length === 2);
  // библиотеки: разбор ответа arduino-cli 0.3x и 1.x
  const L1 = C.parseLibList(JSON.stringify({ installed_libraries: [{ library: { name: 'Servo', version: '1.2.1', location: 'platform', sentence: 's' } },
    { library: { name: 'Adafruit SSD1306', version: '2.5.17', location: 'user' } }] }));
  const L0 = C.parseLibList(JSON.stringify([{ library: { name: 'X', version: '1.0', location: 'user' } }]));
  check('установленные библиотеки: оба формата, встроенные не удаляются', L1.length === 2 && L1[0].name === 'Adafruit SSD1306' && L1[1].builtIn && !L1[0].builtIn && L0[0].name === 'X');
  const S1 = C.parseLibSearch(JSON.stringify({ libraries: [{ name: 'Adafruit NeoPixel', latest: { version: '1.15.5', sentence: 'NeoPixel', author: 'Adafruit' },
    releases: { '1.2.0': {}, '1.15.5': {}, '1.10.0': {} } }, { name: 'Old', releases: [{ version: '0.9' }, { version: '1.1' }] }, { name: 'New', available_versions: ['2.0.1', '2.10.0'] }] }));
  check('поиск библиотек: последняя версия и список версий от новой к старой', S1[0].version === '1.15.5' && S1[0].versions.join() === '1.15.5,1.10.0,1.2.0'
    && S1[1].versions[0] === '1.1' && S1[2].version === '2.10.0', JSON.stringify(S1.map((l) => [l.name, l.version, l.versions])));
  const badLib = await C.libInstall({ cli: '/нет' }, 'x"; rm -rf /', '1.0');
  check('имя библиотеки с кавычками и командами не передаётся в командную строку', !badLib.ok && /недопустим/.test(badLib.out));
  const lang = fs.readFileSync(path.join(DIR, 'arduino-lang.js'), 'utf8');
  check('ошибка компилятора помнит файл — метка встаёт на свою вкладку', /file: m\[1\]\.split/.test(lang));
  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})();
