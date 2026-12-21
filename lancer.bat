@echo off
rem Lance PoE2 Prix sans fenetre de console qui reste ouverte.
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Electron n'est pas installe. Lancez d'abord : npm install
  pause
  exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" .
