@echo off
cd /d "%~dp0"
node --env-file=konfiguracja.txt bot.cjs
pause

