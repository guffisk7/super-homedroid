@echo off
setlocal EnableExtensions
title Super Homedroid - remove the phone test runner
rem Undoes connect-phone.cmd: signs this computer off at GitHub and deletes the runner's folder.

set "REPO=guffisk7/super-homedroid"
set "DIR=%LOCALAPPDATA%\SuperHomedroidRunner"
set "SYS=%SystemRoot%\System32"

cd /d "%DIR%" 2>nul || (echo  It is not installed. & goto end)
if not exist .runner goto delete
echo.
echo  Close the other window, the one that runs the phone tests, before you go on.
pause
set "TOKEN="
where gh >nul 2>&1
if errorlevel 1 goto askremove
call gh api -X POST repos/%REPO%/actions/runners/remove-token --jq .token >token.tmp 2>nul && set /p TOKEN=<token.tmp
if exist token.tmp del token.tmp
if defined TOKEN goto unregister
:askremove
start "" "https://github.com/%REPO%/settings/actions/runners"
echo  On the page that opens: click the runner, then "Remove runner", and copy the code after  --token
set /p "TOKEN=  Paste it here and press Enter: "
if not defined TOKEN goto failed
:unregister
call config.cmd remove --token "%TOKEN%"
if errorlevel 1 goto failed
set "TOKEN="
:delete
rem Only the folder this script made.
cd /d "%SYS%"
rmdir /s /q "%DIR%"
if exist "%DIR%" (
  echo  GitHub no longer knows this computer, but a program still uses %DIR%. Delete that folder after a restart.
) else echo  Done. The runner and its folder are gone.
goto end

:failed
echo.
echo  Stopped. The runner is still there; you can start this again.
:end
echo.
pause
