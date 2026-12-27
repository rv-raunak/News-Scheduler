@echo off
setlocal
cd /d "%~dp0\.."
if not exist logs mkdir logs
call npm.cmd run digest >> logs\scheduled-digest.log 2>&1
exit /b %ERRORLEVEL%
