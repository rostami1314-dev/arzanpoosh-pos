@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js پيدا نشد. ابتدا نسخه سازگار Node.js را نصب کنيد.
  pause
  exit /b 1
)
node desktop\web-host.cjs
if errorlevel 1 pause
