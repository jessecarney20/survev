@echo off
setlocal EnableExtensions
title Survev holiday + bots

echo ============================================
echo   Survev: holiday map with bot lobbies
echo ============================================
echo.

where winget >nul 2>nul
if errorlevel 1 (
    echo winget was not found. Install "App Installer" from the Microsoft Store,
    echo then run this file again.
    pause
    exit /b 1
)

rem ---- Node.js ----
where node >nul 2>nul
if errorlevel 1 (
    echo Installing Node.js...
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
) else (
    echo Node.js is already installed.
)

rem ---- Git ----
where git >nul 2>nul
if errorlevel 1 (
    echo Installing Git...
    winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
) else (
    echo Git is already installed.
)

call :refreshpath

where node >nul 2>nul || goto :needrestart
where git >nul 2>nul || goto :needrestart

rem ---- pnpm ----
echo Installing pnpm...
call npm install -g pnpm@12.23.0
if errorlevel 1 goto :fail
call :refreshpath
where pnpm >nul 2>nul || goto :needrestart

rem ---- game code ----
set "GAMEDIR=%USERPROFILE%\survev"
if exist "%GAMEDIR%\.git" (
    echo Updating the game in %GAMEDIR%...
    cd /d "%GAMEDIR%"
    git checkout master
    git pull
) else (
    echo Downloading the game to %GAMEDIR%...
    git clone https://github.com/jessecarney20/survev "%GAMEDIR%"
    if errorlevel 1 goto :fail
    cd /d "%GAMEDIR%"
)
if errorlevel 1 goto :fail

echo Installing game packages (the first time takes a few minutes)...
call pnpm install
if errorlevel 1 goto :fail

rem open the browser once the servers have had time to start
start "" cmd /c "timeout /t 60 /nobreak >nul & start http://127.0.0.1:3000"

echo.
echo Starting the game. Your browser opens in about a minute.
echo If the page does not load yet, wait a little and refresh.
echo Keep this window open while you play. Press Ctrl+C to stop.
echo.
call pnpm play
pause
exit /b 0

:refreshpath
rem pick up programs installed a moment ago without reopening the window
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%%p"
exit /b 0

:needrestart
echo.
echo Something was just installed but Windows has not picked it up yet.
echo Close this window and double-click this file again.
pause
exit /b 1

:fail
echo.
echo Something went wrong. Scroll up to see the error, or copy it to Claude.
pause
exit /b 1
