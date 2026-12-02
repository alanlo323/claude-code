@echo off
setlocal
set "APP=%~dp0Claude Code.exe"
if not exist "%APP%" set "APP=D:\Git\claude-code\Claude Code.exe"
if not exist "%APP%" (
  echo Claude Code was not found.
  echo Keep "Claude Code.exe" in the repository root.
  pause
  exit /b 1
)
"%APP%" %*
exit /b %ERRORLEVEL%
