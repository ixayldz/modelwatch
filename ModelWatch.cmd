@echo off
cd /d "%~dp0"
where node.exe >nul 2>&1 || (echo Node.js 24 gerekli & pause & exit /b 1)
start "" powershell.exe -NoProfile -STA -WindowStyle Hidden -File "%~dp0widget.ps1"
