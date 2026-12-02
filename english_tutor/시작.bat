@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%ANTHROPIC_API_KEY%"=="" set /p ANTHROPIC_API_KEY=Anthropic API key:
pip install -q flask anthropic
start "" http://localhost:5050
python server.py
pause
