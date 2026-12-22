@echo off
rem Starts the map on this computer. Needs Python 3 from python.org.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 scripts\serve.py %*) || (python scripts\serve.py %*)
pause
