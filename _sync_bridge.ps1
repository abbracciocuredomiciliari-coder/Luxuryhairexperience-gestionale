$src = 'C:\Users\User\Documents\GitHub\Luxuryhairexperience-gestionale\backend\src\agent\stampante.ps1'
$dst = @(
  'C:\Users\User\Documents\GitHub\Luxuryhairexperience-gestionale\stampante-rt\stampante.ps1',
  'C:\Users\User\Downloads\stampante-rt (19)\stampante-rt\stampante.ps1'
)
$errs = $null
[void][System.Management.Automation.Language.Parser]::ParseFile($src, [ref]$null, [ref]$errs)
if ($errs -and $errs.Count) { $errs | ForEach-Object { Write-Host "ERRORE: $($_.Message) riga $($_.Extent.StartLineNumber)" }; exit 1 }
Write-Host 'Parse OK'
foreach ($d in $dst) { Copy-Item $src $d -Force; Write-Host "Copiato -> $d" }
# riavvio ponte: uccido istanze vecchie, apro finestra interattiva
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -match 'stampante\.ps1' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host "Fermato pid $($_.ProcessId)" }
Start-Sleep -Seconds 1
Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"C:\Users\User\Downloads\stampante-rt (19)\stampante-rt\stampante.ps1`""
Write-Host 'Ponte riavviato in finestra interattiva'
