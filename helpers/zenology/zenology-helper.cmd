@echo off
rem Starts the ZENOLOGY helper. Windows 10 or later; nothing is installed.
start "ZENOLOGY helper" /min powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0zenology-helper.ps1"
