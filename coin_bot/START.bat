@echo off
cd /d "%~dp0"

rem Close any window left over from a previous run first (it may still hold
rem port 5052, which would stop this run from working). /T also kills the
rem python.exe child process, not just the cmd window itself. This window's
rem title is not set yet (set just below), so only an "old" window matches.
rem NOTE: keep this file plain ASCII only - Korean text here breaks on some
rem Windows codepages and was seen to corrupt/garble commands in testing.
rem Printed on purpose (not >nul) so a failure is visible instead of silent.
echo Checking for a previous window/server...
taskkill /F /T /FI "WINDOWTITLE eq COIN BOT"
set FOUND_OLD_PORT=0
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5052 ^| findstr LISTENING') do (
    echo Found old server on port 5052, PID %%a - stopping it.
    set FOUND_OLD_PORT=1
    for /f usebackq %%p in (`powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=%%a').ParentProcessId" 2^>nul`) do (
        taskkill /F /T /PID %%p >nul 2>nul
    )
    taskkill /F /T /PID %%a >nul 2>nul
)
if "%FOUND_OLD_PORT%"=="0" echo No old server was using port 5052.

rem Only skip auto-opening a browser tab when THIS SAME script restarted
rem itself in the background (see the bottom of this file) - a person is
rem presumably still looking at a tab from before in that case. Any time a
rem person actually clicks this file themselves, always open a tab, even
rem if an old server was found and closed first - guessing "they probably
rem still have a tab open" there instead was wrong often enough that
rem clicking START.bat could open nothing at all with no obvious sign why.
if "%CBT_AUTO_RESTART%"=="1" (
    set CBT_WAS_RUNNING=1
) else (
    set CBT_WAS_RUNNING=0
)
set CBT_AUTO_RESTART=0

title COIN BOT

where python >nul 2>nul
if errorlevel 1 (
    echo.
    echo [ERROR] "python" command not found.
    echo.
    echo Please install Python from https://www.python.org/downloads/
    echo IMPORTANT: check "Add python.exe to PATH" during install.
    echo Then run this file again.
    echo.
    pause
    exit /b 1
)

python launcher.py

rem Exit code 42 means launcher.py found a new version on github and shut
rem itself down on purpose so it can come back up with it (no one needs to
rem touch this window). Re-running this same file from scratch (not just
rem looping back to "python launcher.py") also picks up a new START.bat if
rem that changed too, and is safer than a goto-based loop since this file
rem could get overwritten by the update while it is still running.
if %ERRORLEVEL% EQU 42 (
    echo.
    echo Restarting with the updated version...
    set CBT_AUTO_RESTART=1
    "%~f0"
    exit /b 0
)

pause
