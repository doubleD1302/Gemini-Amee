@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\update-installed.ps1"
if errorlevel 1 pause
