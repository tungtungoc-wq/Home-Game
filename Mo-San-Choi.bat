@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ================================================
echo   San Choi Nha Minh  -  http://localhost:8080
echo   Giu cua so nay mo trong luc choi.
echo   Dong cua so nay de tat game.
echo ================================================
start "" cmd /c "timeout /t 2 >nul & start http://localhost:8080/"
where python >nul 2>nul && (python -m http.server 8080 --bind 127.0.0.1 & goto :eof)
where py >nul 2>nul && (py -m http.server 8080 --bind 127.0.0.1 & goto :eof)
where node >nul 2>nul && (npx --yes http-server -p 8080 -a 127.0.0.1 -c-1 . & goto :eof)
echo.
echo Khong tim thay Python hoac Node.js tren may.
echo Cai Python tai https://www.python.org/downloads/ roi chay lai file nay.
pause
