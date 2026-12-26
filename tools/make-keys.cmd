@echo off
setlocal EnableExtensions
title Super Homedroid - keys
rem Runs make-keys.sh, which lies beside this file, with the shell that comes with Git for Windows.
set "BASH="
for %%A in ("%ProgramFiles%\Git\bin\bash.exe" "%LOCALAPPDATA%\Programs\Git\bin\bash.exe" "%ProgramFiles(x86)%\Git\bin\bash.exe") do if not defined BASH if exist %%A set "BASH=%%~A"
if not defined BASH (
  echo  Git for Windows was not found. Install it from https://git-scm.com and start this again.
  goto end
)
if not exist "%~dp0make-keys.sh" (
  echo  make-keys.sh has to be in the same folder as this file.
  goto end
)
"%BASH%" --login "%~dp0make-keys.sh" %*
if errorlevel 1 echo  Stopped: something went wrong above. No existing key was changed.
:end
echo.
if not defined SH_NO_PAUSE pause
