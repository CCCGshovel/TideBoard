@echo off
setlocal
cd /d "%~dp0"
if /I "%~nx1"=="python.exe" (
  "%~f1" -B server.py
  goto end
)
if exist "..\python_embeded\python.exe" (
  "..\python_embeded\python.exe" -B server.py
  goto end
)
if exist "python_embeded\python.exe" (
  "python_embeded\python.exe" -B server.py
  goto end
)
py -3 -V >nul 2>&1
if not errorlevel 1 (
  py -3 -B server.py
  goto end
)
python -V >nul 2>&1
if not errorlevel 1 (
  python -B server.py
  goto end
)
echo Python 3.9+ required. Install Python with PATH enabled, or use your ComfyUI python_embeded\python.exe to run server.py
:end
pause
