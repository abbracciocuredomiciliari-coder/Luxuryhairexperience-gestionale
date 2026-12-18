$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Ponte stampante fiscale.lnk")
$lnk.TargetPath = 'C:\Users\User\Downloads\stampante-rt (19)\stampante-rt\AVVIA-STAMPANTE.bat'
$lnk.WorkingDirectory = 'C:\Users\User\Downloads\stampante-rt (19)\stampante-rt'
$lnk.IconLocation = 'C:\Windows\System32\shell32.dll,57'
$lnk.WindowStyle = 7  # minimizzato
$lnk.Description = 'Avvia il ponte stampante RT al login'
$lnk.Save()
Write-Host "Collegamento creato: $env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Ponte stampante fiscale.lnk"
Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Ponte stampante fiscale.lnk"
