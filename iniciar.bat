@echo off
chcp 65001 >nul
title VoxPad 3.0 - Soundpad 8D e Voz IA
cd /d "%~dp0"

echo ==================================================
echo    VOXPAD 3.0 - Abrindo Aplicativo Desktop
echo ==================================================
echo.

if exist "node_modules\electron\dist\electron.exe" (
    set "ELECTRON_RUN_AS_NODE="
    start "" /D "%~dp0" "node_modules\electron\dist\electron.exe" .
    exit /b 0
)

if exist "dist\VoxPad-3.0.0-Portable.exe" (
    start "" "dist\VoxPad-3.0.0-Portable.exe"
    exit /b 0
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERRO] Node.js nao encontrado neste PC.
    echo Baixe a versao LTS gratuita em https://nodejs.org/ ou use o executavel VoxPad-Portable.exe nas Releases do GitHub.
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

if not exist "node_modules\electron\dist\electron.exe" (
    echo [1/2] Baixando runtime do aplicativo desktop Electron...
    node node_modules\electron\install.js
)

if exist "node_modules\electron\dist\electron.exe" (
    set "ELECTRON_RUN_AS_NODE="
    start "" /D "%~dp0" "node_modules\electron\dist\electron.exe" .
    exit /b 0
)

echo [2/2] Iniciando janela do VoxPad...
call npm start
if %errorlevel% neq 0 (
    echo.
    echo [AVISO] Falha ao abrir via Electron. Abrindo em modo navegador local...
    start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3480"
    node server/index.js
    pause
)
