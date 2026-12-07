# Ponte stampante fiscale — Luxury Hair Experience
# Preleva gli scontrini dalla coda del gestionale e li manda alla Epson FP-81 II RT via rete.
# Uso: doppio click su AVVIA-STAMPANTE.bat — lasciarlo aperto durante il lavoro.

$cfg = @{}
Get-Content "$PSScriptRoot\config.txt" | Where-Object { $_ -match '=' -and $_ -notmatch '^\s*#' } | ForEach-Object {
  $k, $v = $_ -split '=', 2; $cfg[$k.Trim()] = $v.Trim()
}
$SERVER  = $cfg['SERVER'];  if (!$SERVER)  { $SERVER = 'https://www.luxuryhairexperience.it' }
$PRINTER = $cfg['PRINTER']; $TOKEN = $cfg['TOKEN']
if (!$PRINTER) { Write-Host 'ERRORE: manca PRINTER in config.txt' -ForegroundColor Red; pause; exit 1 }
$headers = @{ 'x-printer-token' = $TOKEN }

# -Test: verifica solo la connessione alla stampante (nessun documento fiscale)
if ($args -contains '-Test') {
  Write-Host "Test connessione a $PRINTER ..."
  try {
    $q = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerCommand><resetPrinter/></printerCommand></s:Body></s:Envelope>'
    $r = Invoke-WebRequest -Uri "$PRINTER/cgi-bin/fpservice.cgi" -Method Post -Body $q -ContentType 'text/xml' -TimeoutSec 10
    Write-Host "STAMPANTE RAGGIUNTA (HTTP $($r.StatusCode))" -ForegroundColor Green
  } catch { Write-Host "NON raggiunta: $($_.Exception.Message)" -ForegroundColor Red }
  pause; exit 0
}

Write-Host "Ponte stampante attivo -> $PRINTER"
Write-Host "Lascia questa finestra aperta mentre lavori. Ctrl+C per chiudere."

while ($true) {
  try {
    $r = Invoke-RestMethod -Uri "$SERVER/api/printer/next" -Headers $headers -TimeoutSec 15
    if ($r.job) {
      $j = $r.job
      $rows = ''
      foreach ($x in $j.righe) {
        $desc = ([string]$x.descrizione -replace '[<>&"'']', ' ')
        if ($desc.Length -gt 30) { $desc = $desc.Substring(0, 30) }
        $price = '{0:F2}' -f ($x.prezzoCent / 100)
        $rows += '<printRecItem description="' + $desc + '" quantity="' + $x.quantita + '" unitPrice="' + $price + '" department="1" operator="1"/>'
      }
      $tot = '{0:F2}' -f ($j.totaleCent / 100)
      if ($j.metodo -eq 'contanti') {
        $pay = '<printRecTotal description="CONTANTI" payment="' + $tot + '" paymentType="0" index="1" operator="1"/>'
      } else {
        $pay = '<printRecTotal description="PAG.ELETTRONICO" payment="' + $tot + '" paymentType="0" index="2" operator="1"/>'
      }
      $xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerFiscalReceipt><beginFiscalReceipt operator="1"/>' + $rows + $pay + '<endFiscalReceipt operator="1"/></printerFiscalReceipt></s:Body></s:Envelope>'
      try {
        $resp = Invoke-WebRequest -Uri "$PRINTER/cgi-bin/fpservice.cgi" -Method Post -Body $xml -ContentType 'text/xml' -TimeoutSec 20
        $num = ''
        if ($resp.Content -match '(?:zReportNumber|receiptNumber)="(\d+)"') { $num = $Matches[1] }
        Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
          -ContentType 'application/json' -Body (@{ ok = $true; numero = $num } | ConvertTo-Json) | Out-Null
        Write-Host "$(Get-Date -Format 'HH:mm:ss')  Scontrino vendita n.$($j.numeroVendita) STAMPATO (EUR $('{0:F2}' -f ($j.totaleCent/100)))" -ForegroundColor Green
      } catch {
        $err = $_.Exception.Message
        Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
          -ContentType 'application/json' -Body (@{ ok = $false; errore = $err } | ConvertTo-Json) | Out-Null
        Write-Host "$(Get-Date -Format 'HH:mm:ss')  Errore stampa vendita n.$($j.numeroVendita): $err" -ForegroundColor Red
      }
    }
  } catch {
    Write-Host "$(Get-Date -Format 'HH:mm:ss')  Server non raggiungibile: $($_.Exception.Message)" -ForegroundColor Yellow
  }
  Start-Sleep -Seconds 4
}
