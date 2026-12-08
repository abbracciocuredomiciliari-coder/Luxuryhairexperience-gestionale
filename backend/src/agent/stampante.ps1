# Ponte stampante fiscale — Luxury Hair Experience
# Preleva gli scontrini dalla coda del gestionale e li manda alla Epson FP-81 II RT via rete.
# Uso: doppio click su AVVIA-STAMPANTE.bat — lasciarlo aperto durante il lavoro.

$ErrorActionPreference = 'Stop'

$cfg = @{}
Get-Content "$PSScriptRoot\config.txt" | Where-Object { $_ -match '=' -and $_ -notmatch '^\s*#' } | ForEach-Object {
  $k, $v = $_ -split '=', 2; $cfg[$k.Trim()] = $v.Trim()
}
$SERVER  = $cfg['SERVER'];  if (!$SERVER)  { $SERVER = 'https://www.luxuryhairexperience.it' }
$PRINTER = $cfg['PRINTER']; $TOKEN = $cfg['TOKEN']
if (!$PRINTER) { Write-Host 'ERRORE: manca PRINTER in config.txt' -ForegroundColor Red; pause; exit 1 }
$PRINTER = $PRINTER.TrimEnd('/')
$SERVER  = $SERVER.TrimEnd('/')
# FP-81 II RT (telematica): i comandi fiscali XML SOAP vanno su fpmate.cgi
$PRINT_URL = "$PRINTER/cgi-bin/fpmate.cgi"
$headers = @{ 'x-printer-token' = $TOKEN }

function Write-Log([string]$msg, [string]$color = 'Gray') {
  Write-Host "$(Get-Date -Format 'HH:mm:ss')  $msg" -ForegroundColor $color
}

# POST XML alla stampante con log dettagliato della fase che fallisce.
# Restituisce la risposta XML, oppure lancia errore descrittivo.
function Invoke-Printer([string]$xml, [string]$fase) {
  Write-Log "POST $PRINT_URL ($fase)"
  try {
    $r = Invoke-WebRequest -Uri $PRINT_URL -Method Post -Body $xml -ContentType 'text/xml' -TimeoutSec 20 -UseBasicParsing
    $body = [string]$r.Content
    if ($body -match 'success="false"') {
      $code = if ($body -match 'code="([^"]*)"') { $Matches[1] } else { '?' }
      throw "HTTP $($r.StatusCode) ma success=false code=$code — risposta stampante: $($body.Substring(0, [Math]::Min(400, $body.Length)))"
    }
    return $body
  } catch {
    $st = ''; $rsp = ''
    try { $st = "HTTP $([int]$_.Exception.Response.StatusCode)" } catch {}
    try {
      $sr = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())
      $rsp = $sr.ReadToEnd(); $sr.Close()
    } catch {}
    $msg = "$fase — POST $PRINT_URL fallita: $st $($_.Exception.Message)"
    if ($rsp) { $msg += " — risposta: $($rsp.Substring(0, [Math]::Min(300, $rsp.Length)))" }
    throw $msg
  }
}

# -Test: verifica solo la connessione alla stampante (nessun documento fiscale)
if ($args -contains '-Test') {
  Write-Host "Test connessione a $PRINT_URL ..."
  try {
    $q = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerCommand><resetPrinter/></printerCommand></s:Body></s:Envelope>'
    Invoke-Printer $q 'test connessione' | Out-Null
    Write-Host 'STAMPANTE RAGGIUNTA E RISPONDE' -ForegroundColor Green
  } catch { Write-Host "NON raggiunta: $($_.Exception.Message)" -ForegroundColor Red }
  pause; exit 0
}

Write-Host "Ponte stampante attivo -> $PRINT_URL"
Write-Host "Lascia questa finestra aperta mentre lavori. Ctrl+C per chiudere."

while ($true) {
  try {
    $r = Invoke-RestMethod -Uri "$SERVER/api/printer/next" -Headers $headers -TimeoutSec 15
    if ($r.job) {
      $j = $r.job
      Write-Log "Vendita n.$($j.numeroVendita): preparo XML ($($j.righe.Count) righe, EUR $('{0:F2}' -f ($j.totaleCent/100)))"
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
        $body = Invoke-Printer $xml "stampa scontrino vendita n.$($j.numeroVendita)"
        $num = ''
        if ($body -match '(?:zReportNumber|receiptNumber|fiscalReceiptNumber)="(\d+)"') { $num = $Matches[1] }
        Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
          -ContentType 'application/json' -Body (@{ ok = $true; numero = $num } | ConvertTo-Json) | Out-Null
        Write-Log "Scontrino vendita n.$($j.numeroVendita) STAMPATO (EUR $('{0:F2}' -f ($j.totaleCent/100)))" 'Green'
      } catch {
        $err = $_.Exception.Message
        try {
          Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
            -ContentType 'application/json' -Body (@{ ok = $false; errore = $err } | ConvertTo-Json) | Out-Null
        } catch { Write-Log "Impossibile segnalare l'errore al server: $($_.Exception.Message)" 'Yellow' }
        Write-Log "Errore stampa vendita n.$($j.numeroVendita): $err" 'Red'
      }
    }
  } catch {
    Write-Log "Coda non raggiungibile: GET $SERVER/api/printer/next — $($_.Exception.Message)" 'Yellow'
  }
  Start-Sleep -Seconds 4
}
