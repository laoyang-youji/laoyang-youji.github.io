@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0.tools\node\node.exe" (
  set "PATH=%~dp0.tools\node;%PATH%"
  set "NPM_CONFIG_PREFIX=%~dp0.tools\node"
)
if not exist node_modules (
  echo 还没有安装依赖，请先双击 install.bat
  pause
  exit /b 1
)
echo ==== 正在构建 老杨游记 ====
"%~dp0.tools\node\node.exe" quartz\bootstrap-cli.mjs build
if errorlevel 1 (
  echo.
  echo [失败] 构建出错，请检查上面的报错信息。
  pause
  exit /b 1
)
echo.
start "" http://localhost:8080
"%~dp0.tools\node\node.exe" scripts\serve.mjs
pause
