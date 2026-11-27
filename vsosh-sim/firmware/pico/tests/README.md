# Скетчи проверок симулятора

Каждая папка — скетч, который компилирует и запускает проверка из `app/test/`. Текст скетча хранится
только здесь: тест читает файл (`sketch('имя')` в `app/test/fwcache.js`), поэтому скетч можно открыть,
поправить и проверить в Arduino IDE или в самом симуляторе.

| Скетч | Проверка | Что делает |
| --- | --- | --- |
| `core_blink` | `run-core-tests.js` | Blink на GP25 и счётчик в Serial — ядро эмуляции и тайминги |
| `core_knopka` | `run-core-tests.js` | кнопка SB1 (GP12, нажата — HIGH) и Serial |
| `a1_pryamo` | `robot-tests.js` | прямо, ШИМ 255, 2 с; счёт энкодеров |
| `a2_razvorot` | `robot-tests.js` | разворот на месте |
| `a3_nazad` | `robot-tests.js` | назад; энкодеры считают вниз |
| `a4_liniya` | `robot-tests.js` | езда по линии П-регулятором |
| `b1_sharp` | `robot-tests-b.js` | Sharp: analogRead каждые 100 мс |
| `b2_hcsr04` | `robot-tests-b.js` | HC-SR04: pulseIn по эху |
| `b3_servo` | `robot-tests-b.js` | сервопривод: attach по умолчанию и 500–2500 мкс |
| `b4_datchik_linii` | `robot-tests-b.js` | датчик линии: белое и чёрное |
| `b5_tolkanie` | `robot-tests-b.js` | толкание груза |
| `b6_upor` | `robot-tests-b.js` | упор проволоки в пол и в груз |

Решения занятий проверяет `lessons-fw-tests.js` — они лежат в `fields/uchebnoe-pole/resheniya/`.

## Как собрать

Проще всего — `test.bat` в корне проекта на компьютере с Arduino IDE 2.x и пакетом плат Raspberry Pi Pico:
прошивки соберутся и лягут в `app/test/fixtures`, после этого проверки идут и без компилятора.
Для занятия 1 нужны библиотеки Adafruit SSD1306 и Adafruit GFX (в симуляторе — кнопка «Библиотеки»).
После правки скетча кэш пересобирается сам (у прошивки новый ключ); пересобрать всё —
`set VSOSH_FIXTURES=write` перед `test.bat`.

Скетчи подключают `robot_pins.h` — его подкладывает симулятор (и тест) при компиляции. Чтобы открыть скетч
в Arduino IDE, скопируйте в папку скетча `firmware/pico/robot_pins_buba.h` под именем `robot_pins.h`
или откройте скетч в симуляторе кнопкой «Открыть» — там он собирается как есть.
