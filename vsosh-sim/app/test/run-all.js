'use strict';
// Все проверки проекта подряд (это и запускает test.bat). Вывод идёт на экран и одновременно в файл
// test-log.txt в корне проекта — его можно прислать целиком, даже если окно закрылось.
// Запуск: node app/test/run-all.js
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const LOG = path.join(ROOT, 'test-log.txt');

// [название, скрипт] — по порядку: сначала быстрые, без прошивки; затем — с прошивкой (нужен кэш или Arduino IDE)
const SUITES = [
  ['Геометрия, профили и стартовый габарит', 'tools/geom/selftest.js'],
  ['Судья практического тура', 'app/test/judge-tests.js'],
  ['Конструктор критериев', 'app/test/criteria-tests.js'],
  ['Импорт полигона', 'app/test/editor-tests.js'],
  ['Интерфейс: связи и разметка окон', 'app/test/renderer-tests.js'],
  ['Редактор робота', 'app/test/robot-edit-tests.js'],
  ['Привод робота без прошивки', 'app/test/drive-tests.js'],
  ['Сервоприводы и хваты без прошивки', 'app/test/servo-tests.js'],
  ['Дисплей SSD1306 без прошивки', 'app/test/display-tests.js'],
  ['Занятия учебного поля без прошивки', 'app/test/lessons-tests.js'],
  ['Грузы: куб, цилиндр, свои типы, наложение, физика и судья', 'app/test/cargo-tests.js'],
  ['Журнал попыток', 'app/test/journal-tests.js'],
  ['Разбор дня 1: задачи 1, 2, 5, 6 на «Поле 1»', 'app/test/razbor-day1-tests.js'],
  ['Целостность проекта', 'app/test/project-tests.js'],
  ['Робот, часть А: моторы, энкодеры, линия', 'app/test/robot-tests.js'],
  ['Робот, часть Б: датчики, сервопривод, грузы', 'app/test/robot-tests-b.js'],
  ['Занятия и разбор дня 1 на прошивке', 'app/test/lessons-fw-tests.js'],
  ['Ядро: компиляция и эмуляция', 'app/test/run-core-tests.js'],
];

fs.writeFileSync(LOG, `Проверки Grizzly, ${new Date().toLocaleString('ru-RU')}\r\n`);
const log = (text) => { process.stdout.write(text); fs.appendFileSync(LOG, text.replace(/\r?\n/g, '\r\n')); };

const only = process.argv.slice(2);           // node run-all.js judge cargo — только наборы с этими словами в имени файла
const failed = [];
const t0 = Date.now();
// Защита от зависших наборов: лимит можно переопределить TEST_TIMEOUT_MS.
const TEST_TIMEOUT_MS = Math.max(0, Number(process.env.TEST_TIMEOUT_MS) || 15 * 60 * 1000);
/** Один набор: вывод сразу на экран и в журнал (долгие проверки с прошивкой видны по ходу). */
const runOne = (file) => new Promise((resolve) => {
  const suiteStart = Date.now();
  const ch = spawn(process.execPath, [path.join(ROOT, file)], { cwd: ROOT, env: process.env });
  let timedOut = false;
  let closed = false;
  const timer = TEST_TIMEOUT_MS ? setTimeout(() => {
    timedOut = true;
    log(`\nПРЕДУПРЕЖДЕНИЕ: набор превысил лимит ${Math.round(TEST_TIMEOUT_MS / 1000)} с; процесс остановлен.\n`);
    ch.kill('SIGTERM');
    // На случай, если процесс не завершился после SIGTERM.
    setTimeout(() => { if (!closed) ch.kill('SIGKILL'); }, 3000).unref();
  }, TEST_TIMEOUT_MS) : null;
  ch.stdout.on('data', (b) => log(b.toString('utf8')));
  ch.stderr.on('data', (b) => log(b.toString('utf8')));
  ch.on('error', (e) => { if (timer) clearTimeout(timer); log(`Не запустилось: ${e.message}\n`); resolve(1); });
  ch.on('close', (code, signal) => {
    closed = true;
    if (timer) clearTimeout(timer);
    const elapsed = ((Date.now() - suiteStart) / 1000).toFixed(1);
    log(`\nНабор завершён за ${elapsed} с${timedOut ? ' (тайм-аут)' : signal ? ` (сигнал ${signal})` : ''}.\n`);
    resolve(timedOut ? 1 : code);
  });
});
(async () => {
  for (const [title, file] of SUITES) {
    if (only.length && !only.some((w) => file.includes(w))) continue;
    log(`\n===== ${title} =====\n`);
    if ((await runOne(file)) !== 0) failed.push(title);
  }
  const min = ((Date.now() - t0) / 60000).toFixed(1);
  log(failed.length ? `\nС ОШИБКАМИ (${failed.length}): ${failed.join('; ')}\n` : `\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ\n`);
  log(`Время: ${min} мин. Весь вывод — в файле ${LOG}\n`);
  process.exit(failed.length ? 1 : 0);
})();
