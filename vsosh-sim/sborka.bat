@echo off
rem Обновление приложения app-win из исходников app.
rem Без Node.js — копирует исходники в app-win\resources\app (этого хватает,
rem пока не менялись зависимости в app\package.json).
rem С Node.js — полная пересборка: нужна при смене зависимостей или версии Electron.
rem Руками в app-win не правят: всё приходит отсюда.
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul || goto :copyonly

cd app
if not exist node_modules\@electron\packager (
  echo Ставлю зависимости сборки…
  call npm install || exit /b 1
)

echo Собираю заново…
call npx @electron/packager . vsosh-sim --platform=win32 --arch=x64 --out=..\_build --overwrite --icon=assets\grizzly.ico ^
  --app-version=0.1.0 --ignore="^/test" --ignore="^/node_modules/@electron" --ignore="^/node_modules/\\.bin" || exit /b 1

if exist "..\app-win" rmdir /s /q "..\app-win" 2>nul
move "..\_build\vsosh-sim-win32-x64" "..\app-win" >nul || (echo Не удалось заменить app-win: закройте приложение и повторите & exit /b 1)
rmdir /s /q "..\_build" 2>nul
echo.
echo Готово, собрано заново: app-win\vsosh-sim.exe
exit /b 0

:copyonly
if not exist "app-win\resources\app\main.js" (
  echo Node.js не найден, и собранного приложения нет. Нужен app-win или Node.js: https://nodejs.org
  exit /b 1
)
echo Node.js не найден — обновляю исходники в app-win без пересборки.
set "D=app-win\resources\app"
xcopy "app\main.js"        "%D%\" /Y /Q >nul || exit /b 1
xcopy "app\preload.js"     "%D%\" /Y /Q >nul || exit /b 1
xcopy "app\package.json"   "%D%\" /Y /Q >nul || exit /b 1
xcopy "app\core"           "%D%\core\"         /E /I /Y /Q >nul || exit /b 1
xcopy "app\renderer"       "%D%\renderer\"     /E /I /Y /Q >nul || exit /b 1
xcopy "app\editor-field"   "%D%\editor-field\" /E /I /Y /Q >nul || exit /b 1
xcopy "app\editor-robot"   "%D%\editor-robot\" /E /I /Y /Q >nul || exit /b 1
xcopy "app\assets"         "%D%\assets\"       /E /I /Y /Q >nul || exit /b 1
echo.
echo Готово, исходники обновлены: app-win\vsosh-sim.exe
echo Если в app\package.json появились новые зависимости — нужен Node.js и полная пересборка.
exit /b 0
