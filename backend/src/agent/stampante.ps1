# Ponte stampante fiscale — Luxury Hair Experience
# Preleva gli scontrini dalla coda del gestionale e li manda alla Epson FP-81 II RT via rete.
# Uso: doppio click su AVVIA-STAMPANTE.bat — lasciarlo aperto durante il lavoro.

$ErrorActionPreference = 'Stop'
try { Start-Transcript -Path (Join-Path $PSScriptRoot 'ponte-log.txt') -Append | Out-Null } catch {}
trap {
  $msg = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ERRORE FATALE: $($_.Exception.Message) — $($_.InvocationInfo.PositionMessage)"
  Write-Host $msg -ForegroundColor Red
  try { $msg | Out-File (Join-Path $PSScriptRoot 'ponte-errore.txt') -Append } catch {}
  break
}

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
# AUTO=1 in config.txt: stampa subito senza chiedere autorizzazione.
$AUTO = ($cfg['AUTO'] -eq '1')

function Write-Log([string]$msg, [string]$color = 'Gray') {
  Write-Host "$(Get-Date -Format 'HH:mm:ss')  $msg" -ForegroundColor $color
}

# Autorizzazione via popup Windows (sempre in primo piano, Sì/No) con fallback console.
try { Add-Type -AssemblyName PresentationFramework } catch {}
function Conferma-Stampa([string]$titolo, [string]$testo) {
  try {
    return ([System.Windows.MessageBox]::Show($testo, $titolo, 'YesNo', 'Question') -eq 'Yes')
  } catch {
    return ((Read-Host "$testo (s = SI, qualunque altro tasto = NO)") -match '^\s*[sS]')
  }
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

# TEST_AVVIO=1 in config.txt: ad ogni avvio stampa un tagliandino di prova
# (saltato se il ponte e' ripartito da meno di 2 minuti — evita duplicati a raffica).
if ($cfg['TEST_AVVIO'] -eq '1') {
  $flagTest = Join-Path $PSScriptRoot '.ultimo-test'
  $faiTest = -not (Test-Path $flagTest) -or ((Get-Date) - (Get-Item $flagTest).LastWriteTime) -gt [TimeSpan]::FromMinutes(2)
  if ($faiTest) {
    try {
      $t = Get-Date -Format 'dd/MM/yyyy HH:mm:ss'
      $xt = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerNonFiscal><beginNonFiscal operator="1"/>' +
        '<printNormal operator="1" font="1" data="------------------------------"/>' +
        '<printNormal operator="1" font="1" data="   PONTE STAMPANTE ATTIVO"/>' +
        '<printNormal operator="1" font="1" data="   test avvio ' + $t + '"/>' +
        '<printNormal operator="1" font="1" data="   documento NON fiscale"/>' +
        '<printNormal operator="1" font="1" data="------------------------------"/>' +
        '<endNonFiscal operator="1"/></printerNonFiscal></s:Body></s:Envelope>'
      Invoke-Printer $xt 'test avvio' | Out-Null
      Write-Log 'Test di avvio stampato sulla RT' 'Green'
    } catch { Write-Log "Test avvio fallito: $($_.Exception.Message)" 'Red' }
    New-Item -Path $flagTest -ItemType File -Force | Out-Null
  }
}

$rifiutati = @{}
while ($true) {
  try { Set-Content -Path (Join-Path $PSScriptRoot '.heartbeat') -Value (Get-Date -Format o) -Encoding ASCII } catch {}
  try {
    $r = Invoke-RestMethod -Uri "$SERVER/api/printer/next" -Headers $headers -TimeoutSec 15
    if ($r.job) {
      $j = $r.job
      $jobKey = [string]$j._id
      if ($rifiutati.ContainsKey($jobKey)) {
        if ((Get-Date) - $rifiutati[$jobKey] -lt [TimeSpan]::FromMinutes(5)) { Start-Sleep -Seconds 30; continue }
        $rifiutati.Remove($jobKey)  # dopo 5 minuti lo ripropone
      }
      Write-Host "`n>>> JOB: $($j.tipo) vendita n.$($j.numeroVendita) — EUR $('{0:F2}' -f ($j.totaleCent/100))" -ForegroundColor Cyan
      if (-not $AUTO -and -not (Conferma-Stampa 'Autorizzazione stampa RT' "Stampare questo documento?`n`nTipo: $($j.tipo)`nVendita n.$($j.numeroVendita)`nImporto: EUR $('{0:F2}' -f ($j.totaleCent/100))")) {
        $rifiutati[$jobKey] = Get-Date
        Write-Log "Job $($j.tipo) vendita n.$($j.numeroVendita) NON autorizzato — lo richiedo tra 5 minuti (toglilo dal gestionale se non serve)" 'Yellow'
        continue
      }
      if ($j.tipo -eq 'cortesia' -or $j.tipo -eq 'buono') {
        # Documento NON fiscale: cortesia = elenco capi + LHX-<n>; buono = righe
        # libere dal server + barcode del codice buono (CODE128).
        $code = if ($j.codice) { $j.codice } else { 'LHX-' + $j.numeroVendita }
        Write-Log "Documento non fiscale $($j.tipo) ($code)"
        $rows = ''
        if ($j.linee -and $j.linee.Count -gt 0) {
          foreach ($ln in $j.linee) {
            $t = ([string]$ln -replace '[<>&"'']', ' ' -replace '[^\x20-\x7E]', '?')
            if ($t.Length -gt 40) { $t = $t.Substring(0, 40) }
            $rows += '<printNormal operator="1" font="1" data="' + $t + '"/>'
          }
        } else {
          $rows = '<printNormal operator="1" font="1" data="SCONTRINO DI CORTESIA"/>' +
            '<printNormal operator="1" font="1" data="documento NON fiscale"/>' +
            '<printNormal operator="1" font="1" data="LUXURY HAIR EXPERIENCE"/>' +
            '<printNormal operator="1" font="1" data="------------------------------"/>'
          foreach ($x in $j.righe) {
            $desc = ([string]$x.descrizione -replace '[<>&"'']', ' ' -replace '[^\x20-\x7E]', '?')
            if ($desc.Length -gt 34) { $desc = $desc.Substring(0, 34) }
            $rows += '<printNormal operator="1" font="1" data="' + $x.quantita + 'x ' + $desc + '"/>'
          }
          $rows += '<printNormal operator="1" font="1" data="------------------------------"/>' +
            '<printNormal operator="1" font="1" data="Per resi e cambi porta questo"/>' +
            '<printNormal operator="1" font="1" data="scontrino - codice ' + $code + '"/>'
        }
        $xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerNonFiscal><beginNonFiscal operator="1"/>' +
          $rows +
          '<printBarCode operator="1" position="901" width="2" height="64" hRIPosition="1" hRIFont="A" codeType="CODE128" code="{B' + $code + '"/>' +
          '<endNonFiscal operator="1"/></printerNonFiscal></s:Body></s:Envelope>'
        try {
          $body = Invoke-Printer $xml "documento $($j.tipo) $code"
          Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
            -ContentType 'application/json' -Body (@{ ok = $true } | ConvertTo-Json) | Out-Null
          Write-Log "Cortesia $code stampato" 'Green'
        } catch {
          $err = $_.Exception.Message
          try {
            Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
              -ContentType 'application/json' -Body (@{ ok = $false; errore = $err } | ConvertTo-Json) | Out-Null
          } catch { Write-Log "Impossibile segnalare l'errore al server: $($_.Exception.Message)" 'Yellow' }
          Write-Log "Errore cortesia ${code}: $err" 'Red'
        }
        Start-Sleep -Seconds 4
        continue
      }
      if ($j.tipo -eq 'chiusura' -or $j.tipo -eq 'lettura') {
        # Comando fiscale: printZReport = chiusura giornata / printXReport = lettura
        $cmd = if ($j.tipo -eq 'chiusura') { 'printZReport' } else { 'printXReport' }
        Write-Log "Rapporto fiscale $cmd in coda: lo mando alla RT"
        $xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerFiscalReport><' + $cmd + ' operator="1"/></printerFiscalReport></s:Body></s:Envelope>'
        try {
          $body = Invoke-Printer $xml "rapporto $cmd"
          $num = ''
          # Epson: contatori come ELEMENTI dentro addInfo (<zRepNumber>/<xRepNumber>)
          if ($body -match '<zRepNumber>\s*(\d+)\s*</zRepNumber>') { $num = $Matches[1] }
          elseif ($body -match '<xRepNumber>\s*(\d+)\s*</xRepNumber>') { $num = $Matches[1] }
          elseif ($body -match '(?:zReportNumber|xReportNumber|reportNumber)="(\d+)"') { $num = $Matches[1] }
          Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
            -ContentType 'application/json' -Body (@{ ok = $true; numero = $num } | ConvertTo-Json) | Out-Null
          Write-Log "Rapporto $cmd ESEGUITO sulla RT" 'Green'
        } catch {
          $err = $_.Exception.Message
          try {
            Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
              -ContentType 'application/json' -Body (@{ ok = $false; errore = $err } | ConvertTo-Json) | Out-Null
          } catch { Write-Log "Impossibile segnalare l'errore al server: $($_.Exception.Message)" 'Yellow' }
          Write-Log "Errore rapporto ${cmd}: $err" 'Red'
        }
        Start-Sleep -Seconds 4
        continue
      }
      if ($j.tipo -eq 'annullo') {
        # VOID fiscale: annulla uno scontrino emesso per errore. Epson FP-81 II RT:
        # printRecMessage messageType="4" con "VOID <z> <doc> <ggmmaaaa> <matricola>".
        $v = $j.void
        $vm = 'VOID ' + $v.zNum + ' ' + $v.docNum + ' ' + $v.docDate + ' ' + $v.matricola
        Write-Log "VOID fiscale scontrino n.$($v.docNum) (chiusura Z $($v.zNum) del $($v.docDate))"
        $xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerFiscalReceipt><beginFiscalReceipt operator="1"/>' +
          '<printRecMessage messageType="4" index="1" operator="1" message="' + $vm + '"/>' +
          '<endFiscalReceipt operator="1"/></printerFiscalReceipt></s:Body></s:Envelope>'
        try {
          Invoke-Printer $xml "VOID scontrino n.$($v.docNum)" | Out-Null
          Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
            -ContentType 'application/json' -Body (@{ ok = $true; numero = $v.docNum } | ConvertTo-Json) | Out-Null
          Write-Log "VOID scontrino n.$($v.docNum) ESEGUITO" 'Green'
        } catch {
          $err = $_.Exception.Message
          try {
            Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
              -ContentType 'application/json' -Body (@{ ok = $false; errore = $err } | ConvertTo-Json) | Out-Null
          } catch { Write-Log "Impossibile segnalare l'errore al server: $($_.Exception.Message)" 'Yellow' }
          Write-Log "Errore VOID n.$($v.docNum): $err" 'Red'
        }
        Start-Sleep -Seconds 4
        continue
      }
      Write-Log "Vendita n.$($j.numeroVendita): preparo XML ($($j.righe.Count) righe, EUR $('{0:F2}' -f ($j.totaleCent/100)))"
      $rows = ''
      foreach ($x in $j.righe) {
        $desc = (([string]$x.descrizione) -replace '[^\x20-\x7E]', ' ' -replace '[<>&"'']', ' ')
        if ($desc.Length -gt 30) { $desc = $desc.Substring(0, 30) }
        $qty   = '{0:F3}' -f [double]$x.quantita          # formato Epson: 3 decimali
        $price = '{0:F2}' -f ($x.prezzoCent / 100)
        $rows += '<printRecItem operator="1" description="' + $desc + '" quantity="' + $qty + '" unitPrice="' + $price + '" department="1" justification="1"/>'
      }
      $tot = '{0:F2}' -f ($j.totaleCent / 100)
      if ($j.metodo -eq 'contanti') {
        # Contanti: paymentType=0 con index=0 — index=1 non esiste sulla RT → PARSER_ERROR e scontrino aperto
        $pay = '<printRecTotal operator="1" description="CONTANTI" payment="' + $tot + '" paymentType="0" index="0" justification="1"/>'
      } else {
        # Pagamento elettronico: paymentType=2 (carta), index=1
        $pay = '<printRecTotal operator="1" description="PAG.ELETTRONICO" payment="' + $tot + '" paymentType="2" index="1" justification="1"/>'
      }
      $xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><printerFiscalReceipt><beginFiscalReceipt operator="1"/>' + $rows + $pay + '<endFiscalReceipt operator="1"/></printerFiscalReceipt></s:Body></s:Envelope>'
      try {
        $body = Invoke-Printer $xml "stampa scontrino vendita n.$($j.numeroVendita)"
        $num = ''; $zn = ''
        # Epson FP-81 II RT: i riferimenti tornano come ELEMENTI dentro addInfo
        # (<fiscalReceiptNumber>nnnn</fiscalReceiptNumber>, <zRepNumber>zz</zRepNumber>).
        # zRepNumber = chiusura Z del giorno: serve per il VOID, NON e' il doc.
        if ($body -match '<fiscalReceiptNumber>\s*(\d+)\s*</fiscalReceiptNumber>') { $num = $Matches[1] }
        elseif ($body -match '(?:fiscalReceiptNumber|receiptNumber)="(\d+)"') { $num = $Matches[1] }
        if ($body -match '<zRepNumber>\s*(\d+)\s*</zRepNumber>') { $zn = $Matches[1] }
        elseif ($body -match 'zRep(?:ort)?Number="(\d+)"') { $zn = $Matches[1] }
        Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
          -ContentType 'application/json' -Body (@{ ok = $true; numero = $num; z = $zn } | ConvertTo-Json) | Out-Null
        Write-Log "Scontrino vendita n.$($j.numeroVendita) STAMPATO (EUR $('{0:F2}' -f ($j.totaleCent/100))) doc #$num Z#$zn" 'Green'
      } catch {
        $err = $_.Exception.Message
        try {
          Invoke-RestMethod -Uri "$SERVER/api/printer/$($j._id)/report" -Method Post -Headers $headers `
            -ContentType 'application/json' -Body (@{ ok = $false; errore = $err } | ConvertTo-Json) | Out-Null
        } catch { Write-Log "Impossibile segnalare l'errore al server: $($_.Exception.Message)" 'Yellow' }
        Write-Log "Errore stampa vendita n.$($j.numeroVendita): $err" 'Red'
        if ($err -match 'PARSER_ERROR') {
          Write-Log 'PARSER_ERROR — XML non accettato dalla RT: fermo il ponte per non emettere altri scontrini. Segnalare a chi sviluppa il gestionale.' 'Red'
          exit 1
        }
      }
    }
  } catch {
    Write-Log "Coda non raggiungibile: GET $SERVER/api/printer/next — $($_.Exception.Message)" 'Yellow'
  }
  Start-Sleep -Seconds 4
}
