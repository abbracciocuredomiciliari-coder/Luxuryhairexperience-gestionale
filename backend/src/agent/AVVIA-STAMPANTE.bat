@echo off
title Ponte stampante fiscale - Luxury Hair Experience
:loop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stampante.ps1"
echo.
echo %date% %time% - Il ponte si e' chiuso, riavvio automatico tra 5 secondi...
timeout /t 5 /nobreak >nul
goto loop
