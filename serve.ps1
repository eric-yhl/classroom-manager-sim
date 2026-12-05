# 在背景啟動遊戲伺服器。重複執行會先關掉舊的。
param([int]$Port = 8766)
$root = $PSScriptRoot
$env:PORT = "$Port"
$old = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($old) { Stop-Process -Id $old.OwningProcess -Force -Confirm:$false }
Start-Process node -ArgumentList "`"$root\server.js`"" -WorkingDirectory $root -WindowStyle Hidden `
  -RedirectStandardOutput "$root\server.log" -RedirectStandardError "$root\server.err.log"
Start-Sleep -Seconds 1
Get-Content "$root\server.log"
if ((Test-Path "$root\server.err.log") -and (Get-Item "$root\server.err.log").Length -gt 0) {
  Write-Warning "server.err.log:"
  Get-Content "$root\server.err.log"
}
