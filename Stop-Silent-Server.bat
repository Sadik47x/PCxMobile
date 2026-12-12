@echo off
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*PCXMOBILE*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo PCxMobile background server stopped.
timeout /t 2 >nul
