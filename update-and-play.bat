@echo off
setlocal EnableExtensions
set "SURVEV_OWNER_KEY=admin123"
title Survev: update and play

rem Gets the newest version of the game and starts it.
rem Close the old game window first (the black window running the game).

set "GAMEDIR=%USERPROFILE%\survev"
if not exist "%GAMEDIR%\.git" (
    echo The game is not installed yet. Run play-windows.bat first.
    pause
    exit /b 1
)

cd /d "%GAMEDIR%"

echo Downloading the newest version...
git checkout master
git pull
if errorlevel 1 goto :fail

echo Updating game packages...
call pnpm install
if errorlevel 1 goto :fail

start "" cmd /c "timeout /t 45 /nobreak >nul & start http://127.0.0.1:3000"

echo.
echo Starting the game. Your browser opens in about 45 seconds.
echo Keep this window open while you play. Press Ctrl+C to stop.
echo.
call pnpm play
pause
exit /b 0

:fail
echo.
echo Something went wrong. Scroll up to see the error, or copy it to Claude.
pause
exit /b 1
