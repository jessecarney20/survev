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

rem the game opens your browser by itself once it is ready
set SURVEV_OPEN_BROWSER=1

echo.
echo Starting the game. Your browser opens by itself when it is ready.
echo The first start after an update builds the fast version, which can take a few minutes.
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
