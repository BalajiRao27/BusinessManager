@echo off
cd /d "%~dp0"
echo BusinessManager - start one Android emulator before running this check.
python -m unittest -v
if errorlevel 1 goto failed
python verify_local.py android
if errorlevel 1 goto failed
echo Debug checks passed. This is not a signed Play Store build.
pause
exit /b 0
:failed
echo Check failed. See the error above and the Android setup in README.md.
pause
exit /b 1
