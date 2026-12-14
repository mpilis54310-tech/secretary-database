@echo off
rem Secretary Bridge - double-click to start. Close the window or press Ctrl+C to stop.
title Secretary Bridge
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0bridge.ps1" %*
if errorlevel 1 pause
