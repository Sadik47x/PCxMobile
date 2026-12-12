@echo off
title PCxMobile - Offline File Bridge
cd /d "%~dp0"
echo Starting PCxMobile server...
echo Keep this window open while transferring files. Press Ctrl+C to stop.
echo.
node "%~dp0server.js" --open
pause
