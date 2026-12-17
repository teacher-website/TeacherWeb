@echo off
rem ------------------------------------------------------------
rem  update_others.bat
rem  Put your own web pages (.html) into the "others" folder,
rem  then double-click this file. It rebuilds others\others.js,
rem  and index.html will show them under "Other apps".
rem ------------------------------------------------------------
setlocal
cd /d "%~dp0"
if not exist "others" mkdir "others"
if not exist "assets\make_others_index.ps1" (
  echo [ERROR] assets\make_others_index.ps1 is missing.
  pause
  exit /b 1
)
echo Scanning the others folder ...
powershell -NoProfile -ExecutionPolicy Bypass -File "assets\make_others_index.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] Failed to build the list. Please check the message above.
  pause
  exit /b 1
)
echo.
pause
