# 在背景啟動遊戲伺服器。重複執行會先關掉舊的。
param([int]$Port = 8766)
$root = $PSScriptRoot
$env:PORT = "$Port"
$old = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique
foreach ($procId in $old) {
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $procId -Force -Confirm:$false }
  elseif ($p) { Write-Warning "Port $Port is used by $($p.ProcessName) (pid $procId); not stopping it."; exit 1 }
}
Start-Process node -ArgumentList "`"$root\server.js`"" -WorkingDirectory $root -WindowStyle Hidden `
  -RedirectStandardOutput "$root\server.log" -RedirectStandardError "$root\server.err.log"
$up = $false
for ($i = 0; $i -lt 25 -and -not $up; $i++) {
  Start-Sleep -Milliseconds 200
  $up = [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}
if (-not $up) { Write-Warning "Server did not start listening on port $Port within 5 s." }
Get-Content "$root\server.log"
if ((Test-Path "$root\server.err.log") -and (Get-Item "$root\server.err.log").Length -gt 0) {
  Write-Warning "server.err.log:"
  Get-Content "$root\server.err.log"
}
