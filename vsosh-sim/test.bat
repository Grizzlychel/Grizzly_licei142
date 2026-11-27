@echo off
rem Прогон всех проверок симулятора на компьютере пользователя.
rem Node.js не нужен: если его нет, скрипты запускаются встроенным в app-win Electron
rem (ELECTRON_RUN_AS_NODE=1 — тот же Node внутри Electron).
rem Проверки робота и ядра компилируют прошивку, поэтому им нужен arduino-cli
rem из Arduino IDE 2.x; проверки геометрии и судьи работают без него.
rem Собранные прошивки складываются в app\test\fixtures — с этим кэшем те же проверки
rem проходят и там, где arduino-cli нет. После правки скетчей в тестах запустите
rem с VSOSH_FIXTURES=write, чтобы кэш пересобрался.
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

set "RUN="
where node >nul 2>nul && set "RUN=node"
if not defined RUN (
  if exist "app-win\vsosh-sim.exe" (
    set "ELECTRON_RUN_AS_NODE=1"
    set "RUN=app-win\vsosh-sim.exe"
    rem пакеты берутся из собранного приложения: в app\node_modules их может не быть
    set "NODE_PATH=%~dp0app-win\resources\app\node_modules"
    echo Node.js не найден — запускаю встроенным Electron из app-win.
  )
)
if not defined RUN (
  echo Не найден ни node, ни app-win\vsosh-sim.exe. Соберите приложение или установите Node.js.
  exit /b 1
)

rem Список проверок — в app\test\run-all.js; весь вывод дублируется в test-log.txt в корне проекта.
"%RUN%" app\test\run-all.js %*
set "CODE=%ERRORLEVEL%"
echo.
echo Весь вывод сохранён в файле test-log.txt — его можно прислать целиком.
rem окно не закрывается само: иначе при запуске двойным щелчком результат не успеть прочитать
pause
exit /b %CODE%
