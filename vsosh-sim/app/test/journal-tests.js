'use strict';
// Журнал попыток: запись, чтение, битые строки, итоги по ученикам, CSV для Excel.
// Запуск: node app/test/journal-tests.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const J = require('../core/journal.js');

let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-'));
const rec = (student, task, points, max, s, sketch = 'void setup(){}\nvoid loop(){}\n') => ({
  student, field: 'uchebnoe-pole', field_title: 'Учебное поле', task, task_title: `Занятие ${task}`, lesson: true,
  points, max_points: max, elapsed_s: s, failed: points < max ? ['робот в зоне финиша'] : [], sketch,
});

console.log('1. Запись и чтение');
check('пустой журнал — пустой список', J.read(tmp).length === 0);
J.append(tmp, rec('Иванов Пётр', 1, 0, 2, 4.2));
J.append(tmp, rec('Иванов Пётр', 1, 2, 2, 5.1, 'void setup(){ /* v2 */ }'));
J.append(tmp, rec('Иванов Пётр', 1, 2, 2, 3.9, 'void setup(){ /* v3 */ }'));
J.append(tmp, rec('Анна Смирнова', 2, 1, 3, 9.0));
let err = '';
try { J.append(tmp, rec('  ', 1, 1, 1, 1)); } catch (e) { err = e.message; }
check('без имени ученика попытка не пишется', /ученик/.test(err));
const list = J.read(tmp);
check('записано четыре попытки, в файле — построчно', list.length === 4 && fs.readFileSync(path.join(tmp, J.DIR, J.FILE), 'utf8').trim().split('\n').length === 4);
check('скетч и его метка сохраняются; одинаковый код — одинаковая метка', list[0].sketch.includes('loop') && list[0].sketch_hash === list[3].sketch_hash && list[0].sketch_hash !== list[1].sketch_hash);
check('вкладки скетча сохраняются', J.clean({ ...rec('A', 1, 1, 1, 1), files: [{ name: 'motors.h', code: '#pragma once' }] }).files[0].name === 'motors.h');
check('длинный скетч обрезается', J.clean({ ...rec('A', 1, 1, 1, 1), sketch: 'x'.repeat(200000) }).sketch.length < 70000);

fs.appendFileSync(path.join(tmp, J.DIR, J.FILE), '{"student":"обры');
check('недописанная последняя строка пропускается', J.read(tmp).length === 4);

console.log('\n2. Итоги для учителя');
const s = J.summary(J.read(tmp));
const iv = s.rows.find((r) => r.student === 'Иванов Пётр').cells['uchebnoe-pole#1'];
check('ученики по алфавиту, задания по порядку', s.rows[0].student === 'Анна Смирнова' && s.tasks.map((t) => t.task).join() === '1,2');
check('лучший балл, число попыток, лучшее время среди лучших', iv.best === 2 && iv.attempts === 3 && iv.best_s === 3.9 && iv.done, JSON.stringify(iv));
const an = s.rows.find((r) => r.student === 'Анна Смирнова').cells['uchebnoe-pole#2'];
check('неполный балл — не пройдено', an.best === 1 && !an.done);

console.log('\n3. CSV для Excel');
const csv = J.toCsv(J.read(tmp));
check('BOM и точка с запятой: Excel откроет кириллицу', csv.charCodeAt(0) === 0xfeff && csv.split('\r\n')[0].includes(';Ученик;'));
check('строка на каждую попытку, дробная часть — с запятой', csv.trim().split('\r\n').length === 5 && csv.includes(';4,2;'));
check('кавычки и точка с запятой в имени экранируются', J.toCsv([{ ...J.clean(rec('Ли; "Ко"', 1, 1, 1, 1)) }]).includes('"Ли; ""Ко"""'));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
