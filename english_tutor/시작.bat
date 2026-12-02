@echo off
chcp 65001 >nul
cd /d "%~dp0"
where ollama >nul 2>nul
if errorlevel 1 (
  echo [!] Ollama가 설치되어 있지 않습니다. https://ollama.com 에서 설치한 뒤 다시 실행하세요.
  start "" https://ollama.com/download
  pause
  exit /b
)
if "%TUTOR_MODEL%"=="" set TUTOR_MODEL=gemma3:4b
echo AI 모델 준비 중 (처음 한 번은 몇 GB를 내려받아 오래 걸립니다)...
ollama pull %TUTOR_MODEL%
pip install -q flask
start "" http://localhost:5050
python server.py
pause
