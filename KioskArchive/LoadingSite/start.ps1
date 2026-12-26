# Start only the dedicated loading site at login. Other receiver, archive,
# playback and Station services are intentionally untouched.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$scriptPath=Join-Path $PSScriptRoot 'server.mjs'
$existing=@(Get-NetTCPConnection -LocalPort 18785 -State Listen -ErrorAction SilentlyContinue)
if($existing.Count){return}
$node=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
Start-Process -FilePath $node -ArgumentList ('"'+$scriptPath+'"') -WorkingDirectory $root -WindowStyle Hidden
