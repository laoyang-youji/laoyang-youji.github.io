@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0.tools\node\node.exe" (
  set "PATH=%~dp0.tools\node;%PATH%"
  set "NPM_CONFIG_PREFIX=%~dp0.tools\node"
)
echo ==== 老杨游记：安装网站依赖 ====
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo [缺少] 没找到 Node.js。请先到 https://nodejs.org/ 下载安装 22.22 或更新的版本（选 LTS），装完重新打开本脚本。
  pause
  exit /b 1
)
where git >nul 2>nul
if errorlevel 1 (
  echo [缺少] 没找到 Git。请先到 https://git-scm.com/ 下载安装，安装时保持默认选项即可。
  pause
  exit /b 1
)
echo Node 版本：
node -v
echo npm 版本：
call npm -v
echo.
echo 正在安装依赖（第一次大约需要 1~3 分钟）...
call npm ci --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo [失败] 依赖安装没有成功，请把上面的报错截图发给我。
  pause
  exit /b 1
)
echo.
echo [完成] 依赖安装好了。双击 preview.bat 就可以在本机预览网站。
pause
