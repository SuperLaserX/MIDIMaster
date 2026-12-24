@echo off
rem Opens the practice window: a window of our own to try the helper on, before it is used on ZENOLOGY.
start "Practice window" /min powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0zenology-helper.ps1" practice %*
