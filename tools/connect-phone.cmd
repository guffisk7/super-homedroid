@echo off
setlocal EnableExtensions
title Super Homedroid - phone tests
rem Lets GitHub Actions run this project's phone tests (.github/workflows/phone.yml) on the phone plugged into
rem this computer. It installs GitHub's own runner program for the repository below, nothing else, in
rem %LOCALAPPDATA%\SuperHomedroidRunner, and runs it in this window. Close the window to stop it.
rem To remove it for good: double-click remove-runner.cmd, or run "connect-phone.cmd remove".

set "REPO=guffisk7/super-homedroid"
set "VERSION=2.338.0"
set "SUM=f48e0750a21812bca5f82de5f7f5aeae71abee647fab5a582f1742d07eba455f"
set "DIR=%LOCALAPPDATA%\SuperHomedroidRunner"
set "SYS=%SystemRoot%\System32"

if /i "%~1"=="remove" goto remove

echo.
echo  1/4  Looking for adb and the phone
set "ADB="
for /f "delims=" %%A in ('where adb 2^>nul') do if not defined ADB set "ADB=%%A"
if not defined ADB if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if not defined ADB (
  echo  adb was not found. Type the full path of adb.exe:
  set /p "ADB=  > "
)
if not defined ADB goto failed
set "ADB=%ADB:"=%"
if not exist "%ADB%" (
  echo  There is no adb there.
  goto failed
)
for %%A in ("%ADB%") do set "PATH=%%~dpA;%PATH%"
"%ADB%" devices -l
"%ADB%" get-state >nul 2>&1
if errorlevel 1 (
  echo  Exactly one phone has to be listed above as "device". Unlock it, allow USB debugging, unplug any
  echo  other phone and close emulators, then start this again.
  goto failed
)

echo  2/4  Getting GitHub's runner %VERSION%
if not exist "%DIR%" mkdir "%DIR%"
cd /d "%DIR%" || goto failed
if exist config.cmd goto unpacked
"%SYS%\curl.exe" -fL --retry 3 -o runner.zip "https://github.com/actions/runner/releases/download/v%VERSION%/actions-runner-win-x64-%VERSION%.zip" || goto failed
"%SYS%\certutil.exe" -hashfile runner.zip SHA256 | "%SYS%\findstr.exe" /i "%SUM%" >nul
if errorlevel 1 (
  echo  The download is not the file GitHub published, so it was deleted.
  del runner.zip
  goto failed
)
"%SYS%\tar.exe" -xf runner.zip || goto failed
del runner.zip
:unpacked

echo  3/4  Connecting it to %REPO%
if exist .runner goto connected
set "TOKEN="
where gh >nul 2>&1
if errorlevel 1 goto ask
rem You are signed in to GitHub's own tool on this computer: it can ask for the one-hour code by itself.
call gh api -X POST repos/%REPO%/actions/runners/registration-token --jq .token >token.tmp 2>nul && set /p TOKEN=<token.tmp
if exist token.tmp del token.tmp
if defined TOKEN goto register
:ask
echo.
echo  GitHub opens in your browser. Under "Configure" there is a line with  --token  and a code after it.
echo  Copy only that code. It works for one hour, for this only.
start "" "https://github.com/%REPO%/settings/actions/runners/new?arch=x64&os=win"
set /p "TOKEN=  Paste the code here and press Enter: "
if not defined TOKEN goto failed
:register
call config.cmd --unattended --url "https://github.com/%REPO%" --token "%TOKEN%" --name "phone-%COMPUTERNAME%" --labels phone --work w --replace
if errorlevel 1 goto failed
set "TOKEN="
:connected

echo  4/4  Ready. Leave this window open while the phone should be tested.
echo.
call run.cmd
goto end

:remove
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
echo  Stopped. Nothing is running.
:end
echo.
pause
