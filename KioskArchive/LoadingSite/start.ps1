# Start the dedicated loading site publisher at login, not an HTTP listener.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$scriptPath=Join-Path $PSScriptRoot 'publish.mjs'
$node=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$existing=Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*$scriptPath*" -and $_.CommandLine -like '*--watch*' }
if($existing){return}
Start-Process -FilePath $node -ArgumentList ('"'+$scriptPath+'" --watch') -WorkingDirectory $root -WindowStyle Hidden
