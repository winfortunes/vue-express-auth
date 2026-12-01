@echo off
setlocal
cd /d "%~dp0"
if not exist ".local\tmp" mkdir ".local\tmp"
set "TEMP=%CD%\.local\tmp"
set "TMP=%TEMP%"
set "COREPACK_HOME=%CD%\.local\corepack"
set "YARN_GLOBAL_FOLDER=%CD%\.local\yarn"
if not exist ".local\package.json" echo {"type":"commonjs","private":true}>".local\package.json"
for /d %%D in (".local\node-v24.*") do set "PATH=%CD%\%%~D;%PATH%"
if not exist "node_modules\nodemailer\package.json" (
  call corepack yarn install --immutable
  if errorlevel 1 goto failed
)
call corepack yarn build
if errorlevel 1 goto failed
echo App: http://127.0.0.1:3000
echo Close this window or press Ctrl+C to stop.
node --env-file-if-exists=.env scripts/start-local.mjs
if not errorlevel 1 exit /b 0
:failed
echo Start failed. See the error above and README.md.
pause
exit /b 1
