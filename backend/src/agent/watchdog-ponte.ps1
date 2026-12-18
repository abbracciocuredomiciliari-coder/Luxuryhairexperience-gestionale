# Watchdog ponte stampante - gira ogni 5 min via Utilita' di pianificazione.
# Se il ponte manca o il processo e' vivo ma non scrive heartbeat da 10 min
# (appeso), lo uccide e rilancia il .bat nascosto.
$dst = $PSScriptRoot
$bat = Join-Path $dst 'AVVIA-STAMPANTE.bat'
$log = Join-Path $dst 'ponte-watchdog.txt'
$hb  = Join-Path $dst '.heartbeat'

$procs = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -match 'stampante\.ps1' }

$stale = $false
if ($procs) {
  $ts = $null
  try { $ts = [DateTime]::Parse((Get-Content $hb -Raw -ErrorAction Stop).Trim()) } catch {}
  if ($ts -and ((Get-Date) - $ts) -lt [TimeSpan]::FromMinutes(10)) { exit 0 }  # vivo e sano
  $stale = $true
}

if ($stale) {
  Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ponte APPESO (heartbeat vecchio) - kill e riavvio"
  $procs | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
} else {
  Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ponte assente - riavvio automatico"
}
if (Test-Path $bat) { Start-Process $bat -WorkingDirectory $dst -WindowStyle Hidden }
