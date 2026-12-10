@echo off
setlocal
cd /d "%~dp0"
echo ==============================================================
echo   DANG KHOI DONG GEMINI PROJECT STUDIO (BAN VIBE CODING)...
echo ==============================================================

if exist "%~dp0release\win-unpacked\Gemini Project Studio.exe" (
    set "AMEE_STUDIO_EXE=%~dp0release\win-unpacked\Gemini Project Studio.exe"
    powershell.exe -NoProfile -Command "$session = Get-Process -Name 'Gemini Project Studio' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:AMEE_STUDIO_EXE -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($session) { (New-Object -ComObject WScript.Shell).AppActivate($session.Id) | Out-Null; exit 0 }; exit 1"
    if not errorlevel 1 exit /b 0
    start "" "%~dp0release\win-unpacked\Gemini Project Studio.exe"
) else (
    echo Khong tim thay ban release\win-unpacked. Dang khoi dong qua npm start...
    npm start
)
