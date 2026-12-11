@echo off
cd /d "%~dp0"
echo Checking Python...
py --version
if errorlevel 1 (
  echo Python was not found. Install Python 3 from https://www.python.org/downloads/ and enable Add Python to PATH.
  pause
  exit /b 1
)
echo Installing required Python packages...
py -m pip install -r requirements.txt
if errorlevel 1 (
  echo Dependency installation failed. Check your internet connection and Python installation.
  pause
  exit /b 1
)
echo Starting Smart Discount Studio...
py backend\app.py
pause
