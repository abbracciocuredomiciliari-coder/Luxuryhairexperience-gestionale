# Watchdog ponte stampante - gira ogni 5 min via Utilita' di pianificazione.
# Se nessun powershell sta eseguendo stampante.ps1, rilancia il .bat nascosto.
$dst = $PSScriptRoot
$running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -match 'stampante\.ps1' }
if ($running) { exit 0 }
$log = Join-Path $dst 'ponte-watchdog.txt'
Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ponte assente - riavvio automatico"
$bat = Join-Path $dst 'AVVIA-STAMPANTE.bat'
if (Test-Path $bat) { Start-Process $bat -WorkingDirectory $dst -WindowStyle Hidden }
