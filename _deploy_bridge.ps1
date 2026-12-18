$repo = 'C:\Users\User\Documents\GitHub\Luxuryhairexperience-gestionale'
$dst  = 'C:\Users\User\Downloads\stampante-rt (19)\stampante-rt'

$errs = $null
[void][System.Management.Automation.Language.Parser]::ParseFile("$repo\backend\src\agent\stampante.ps1", [ref]$null, [ref]$errs)
if ($errs -and $errs.Count) { $errs | ForEach-Object { Write-Host "ERRORE riga $($_.Extent.StartLineNumber): $($_.Message)" }; exit 1 }
Write-Host 'Parse OK'

Copy-Item "$repo\backend\src\agent\stampante.ps1"       "$dst\stampante.ps1" -Force
Copy-Item "$repo\backend\src\agent\AVVIA-STAMPANTE.bat" "$dst\AVVIA-STAMPANTE.bat" -Force
Copy-Item "$repo\backend\src\agent\stampante.ps1"       "$repo\stampante-rt\stampante.ps1" -Force
Copy-Item "$repo\backend\src\agent\AVVIA-STAMPANTE.bat" "$repo\stampante-rt\AVVIA-STAMPANTE.bat" -Force
Write-Host 'Copie sincronizzate'

# il watchdog riavvia da solo: basta uccidere lo script
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -match 'stampante\.ps1' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host "Ponte fermato pid $($_.ProcessId) - il watchdog lo riavvia" }
