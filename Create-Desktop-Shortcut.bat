@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $sc = $ws.CreateShortcut((Join-Path $desk 'PCxMobile.lnk')); $sc.TargetPath = (Join-Path '%~dp0' 'PCxMobile-Silent.vbs'); $sc.WorkingDirectory = '%~dp0'; $sc.Description = 'PCxMobile - Fast Offline File Bridge'; $sc.Save()"
echo.
echo Desktop shortcut "PCxMobile" created!
pause
