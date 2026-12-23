@echo off
rem Builds the MIDIMaster desktop app (Electron) for Windows into dist\<version>\:
rem an installer (x64 and arm64) and a portable .exe (x64).
rem Usage: build.bat [targets] [options], e.g. "build.bat nsis --x64" builds the x64 installer only,
rem "build.bat --dir" only the unpacked app. Needs Node.js 20 or later (npm comes with it).
rem Linux and macOS: build.sh.
setlocal
cd /d "%~dp0"
rem Started by double-clicking: keep the window open at the end.
set "INTERACTIVE="
echo %cmdcmdline% | find /i "%~f0" >nul && set "INTERACTIVE=1"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js 20 or later from https://nodejs.org/ and run this again.
  goto fail
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 20 or later is needed.
  goto fail
)
rem VS Code terminals set this, and Electron then runs as plain Node.
set ELECTRON_RUN_AS_NODE=

set "MISSING="
if not exist "node_modules\electron-builder\" set "MISSING=1"
if not exist "node_modules\@julusian\midi\" set "MISSING=1"
if defined MISSING (
  echo Installing the build tools and the MIDI module...
  call npm ci
  if errorlevel 1 call npm install
  if errorlevel 1 goto fail
)

for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "VERSION=%%v"
set "OUT=dist\%VERSION%"
echo Building MIDIMaster %VERSION% for Windows into %OUT%\ ...
call npx electron-builder --win %* --publish never "-c.directories.output=%OUT%"
if errorlevel 1 (
  echo Build failed. If a file is in use, close MIDIMaster started from %OUT% and run this again.
  goto fail
)
echo Done: the packages are in %~dp0%OUT%
if defined INTERACTIVE pause
exit /b 0

:fail
if defined INTERACTIVE pause
exit /b 1
