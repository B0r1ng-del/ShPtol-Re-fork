@echo off
rem 卫戍协议：盟约 - 现代化启动器入口（Windows 双击运行）
chcp 65001 >nul
setlocal EnableExtensions
title 卫戍协议：盟约 - 现代化启动器

if not exist "%~dp0scripts\launch.mjs" goto :nogame
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :nonode
node -e "process.exit(Math.max(0, Math.sign(22 - parseInt(process.versions.node))))"
if errorlevel 1 goto :oldnode

if not exist "node_modules\ws\package.json" (
  for /f "usebackq delims=" %%R in (`node "tools\assets\mirror.mjs" --npm-registry`) do set "npm_config_registry=%%R"
  if defined npm_config_registry set "npm_config_replace_registry_host=npmjs"
  echo [首次运行] 正在安装依赖 npm ci ...
  call npm ci --no-audit --no-fund || call npm install --no-audit --no-fund
  if errorlevel 1 goto :fail
)

if exist "tools\quick-verify-assets.mjs" (
  echo [启动前] 正在快速校验本地资源...
  node "tools\quick-verify-assets.mjs"
  echo.
)

node scripts\launch.mjs --ui %*
if errorlevel 1 goto :fail
exit /b 0

:nogame
echo.
echo 未找到 scripts\launch.mjs，请确认本文件位于 game 根目录。
echo.
pause
exit /b 1

:nonode
echo.
echo 未找到 Node.js（需要 22 或更高，22 / 24 LTS）。
echo.
echo   方法一：在 PowerShell 或命令提示符中运行
echo       winget install OpenJS.NodeJS.LTS
echo   方法二：从官网下载安装包  https://nodejs.org/zh-cn/download
echo.
echo 安装完成后请关闭本窗口，再重新双击本文件。
echo.
pause
exit /b 1

:oldnode
echo.
for /f "delims=" %%v in ('node -v') do echo 当前 Node.js 版本 %%v 太旧，需要 22 或更高（22 / 24 LTS）。
echo   升级：winget upgrade OpenJS.NodeJS.LTS   或   https://nodejs.org/zh-cn/download
echo.
pause
exit /b 1

:fail
echo.
echo 启动器运行失败，请查看上面的错误信息。诊断：cd /d "%~dp0" ^&^& node tools\doctor.mjs
echo.
pause
exit /b 1
