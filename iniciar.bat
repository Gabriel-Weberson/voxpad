@echo off
chcp 65001 >nul
title VoxPad 8D - Soundpad Virtual e Voz IA
cd /d "%~dp0"

echo ==================================================
echo    VOXPAD 8D - Inicializando Studio de Audio
echo ==================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERRO] Node.js nao encontrado neste PC.
    echo Baixe e instale a versao LTS gratuita em: https://nodejs.org/
    echo Depois execute este arquivo novamente.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [1/2] Primeira execucao detectada. Instalando dependencias...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERRO] Falha ao instalar dependencias.
        pause
        exit /b 1
    )
)

echo [2/2] Abrindo VoxPad 8D no navegador (http://localhost:3480)...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3480"

node server/index.js
pause
