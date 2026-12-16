@echo off
rem NoteEX launcher: update -> build -> run
cd /d "%~dp0"
set NOTEEX_HOME=%~dp0
where git >nul 2>nul && (
  echo [NoteEX] Checking for updates...
  git pull --ff-only
)
echo [NoteEX] Building... (first run takes a few minutes)
cargo build --release
if errorlevel 1 (
  echo [NoteEX] Build failed.
  pause
  exit /b 1
)
start "" "target\release\noteex.exe"
