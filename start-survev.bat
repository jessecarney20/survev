@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Survev: start game

rem Updates the game, starts it, and makes a link friends (phones too) can join.
rem Run play-windows.bat once first so the game is installed.

rem admin menu key (F8, or the Owner button on phones)
set "SURVEV_OWNER_KEY=admin123"

set "GAMEDIR=%USERPROFILE%\survev"
set "TUNNELLOG=%TEMP%\survev-tunnel.log"

if not exist "%GAMEDIR%\.git" (
    echo The game is not installed yet. Run play-windows.bat first.
    pause
    exit /b 1
)

rem ---- cloudflared ----
where cloudflared >nul 2>nul
if errorlevel 1 (
    echo Installing Cloudflare's tunnel tool...
    winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
    call :refreshpath
)
where cloudflared >nul 2>nul
if errorlevel 1 (
    echo.
    echo cloudflared was installed but Windows has not picked it up yet.
    echo Close this window and double-click this file again.
    pause
    exit /b 1
)

rem ---- update the game ----
cd /d "%GAMEDIR%"
echo Downloading the newest version...
git checkout master
git pull
call pnpm install
if errorlevel 1 goto :fail

rem ---- start the game in its own window ----
echo Starting the game in a new window...
start "Survev game (close to stop)" /D "%GAMEDIR%" cmd /k pnpm play

echo Waiting for the game to start. The first start after an update builds the fast version of the game, which can take a few minutes on a slow computer...
set /a WAITED=0
:waitgame
timeout /t 3 /nobreak >nul
set /a WAITED+=3
powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:3000/).StatusCode } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
    if !WAITED! GEQ 1500 goto :fail
    goto :waitgame
)
echo The game is running.

rem ---- start the link ----
if exist "%TUNNELLOG%" del "%TUNNELLOG%"
start "Survev link (close to stop sharing)" cloudflared tunnel --url http://127.0.0.1:3000 --metrics 127.0.0.1:20777 --logfile "%TUNNELLOG%"

echo Creating your link (can take up to 2 minutes)...
echo If Windows asks to allow cloudflared through the firewall, click Allow.
set "LINK="
set /a WAITED=0
:waitlink
timeout /t 2 /nobreak >nul
set /a WAITED+=2
for /f "usebackq delims=" %%u in (`powershell -NoProfile -Command "try { $h = (Invoke-RestMethod -TimeoutSec 2 http://127.0.0.1:20777/quicktunnel).hostname; if ($h) { 'https://' + $h } } catch { }"`) do set "LINK=%%u"
if not defined LINK (
    if !WAITED! GEQ 150 goto :nolink
    goto :waitlink
)

echo Got the link. Waiting for it to go live on the internet...
set /a WAITED=0
:waitlive
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 '!LINK!'; exit 0 } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
    timeout /t 3 /nobreak >nul
    set /a WAITED+=3
    if !WAITED! LSS 90 goto :waitlive
    echo The link may need another minute before it opens.
)
echo !LINK!| clip
start "" "!LINK!"

echo.
echo ============================================================
echo   Send this link to your friends (it is already copied):
echo.
echo   !LINK!
echo ============================================================
echo.
echo Admin menu: press the crown on the start screen, or F8. Its key: admin123
echo Keep both new windows open while you play.
echo To stop: close the "Survev game" and "Survev link" windows.
echo The link changes every time you run this.
echo.
pause
exit /b 0

:nolink
echo.
echo Cloudflare is taking longer than usual. The game is still running.
echo Look at the "Survev link" window: when a line like
echo     https://something.trycloudflare.com
echo shows up there, that is your link to send to friends.
echo If it never shows up, copy what that window says to Claude.
echo.
echo Admin menu: press the crown on the start screen, or F8. Its key: admin123
pause
exit /b 0

:refreshpath
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%%p"
exit /b 0

:fail
echo.
echo Something went wrong. Scroll up to see the error, or copy it to Claude.
pause
exit /b 1
