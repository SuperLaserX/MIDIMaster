@echo off
rem Builds re\roland\mc303\bin\f2dis.exe from f2dis.cpp + MAME's f2mc16d.cpp (fetched into
rem re\roland\mc303\mame\ from github.com/mamedev/mame src/devices/cpu/f2mc16, BSD-3-Clause).
rem Needs Visual Studio's C++ tools (vcvars64.bat).
setlocal
set HERE=%~dp0
set ROOT=%HERE%..\..\..\..
set MAME=%ROOT%\re\roland\mc303\mame
set OUT=%ROOT%\re\roland\mc303\bin
if not exist "%OUT%" mkdir "%OUT%"
call "C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
cl /nologo /std:c++17 /O2 /EHsc /I"%HERE%." /I"%MAME%" "%HERE%f2dis.cpp" "%MAME%\f2mc16d.cpp" /Fo"%OUT%\\" /Fe"%OUT%\f2dis.exe"
