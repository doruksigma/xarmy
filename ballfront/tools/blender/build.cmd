@echo off
setlocal
if not defined BLENDER_EXE set "BLENDER_EXE=C:\Program Files\Blender Foundation\Blender 3.6\blender.exe"
if not exist "%BLENDER_EXE%" (
  echo Blender 3.6 not found at "%BLENDER_EXE%". Set BLENDER_EXE to its full path.
  exit /b 1
)
"%BLENDER_EXE%" --version
if errorlevel 1 exit /b 1
"%BLENDER_EXE%" --background -noaudio --factory-startup --disable-autoexec --python-exit-code 1 --python "%~dp0generate.py" -- %*
exit /b %errorlevel%
