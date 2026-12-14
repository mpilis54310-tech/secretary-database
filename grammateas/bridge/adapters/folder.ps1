# =====================================================================
# Adapter «folder»: ανταλλαγή αρχείων με το πρόγραμμα τιμολόγησης
# =====================================================================
# Τα περισσότερα εμπορικά/λογιστικά προγράμματα μπορούν να εισάγουν παραστατικά από αρχείο
# (XML ή CSV) ή να «παρακολουθούν» έναν φάκελο. Η γέφυρα γράφει κάθε τιμολόγιο ως αρχείο
# στο exportDir, με όνομα invoice-<jobId>.xml (ή .json / .csv).
#
# Αν ορίσετε resultDir, η γέφυρα περιμένει από το πρόγραμμα (ή από ένα μικρό script του
# τεχνικού σας) ένα αρχείο απάντησης με τον επίσημο αριθμό και το ΜΑΡΚ:
#     <resultDir>\<jobId>.json   {"number": "ΤΠΥ 152", "mark": "400001234567890"}
#                                 ή {"error": "Λάθος ΑΦΜ πελάτη"}
#     <resultDir>\<jobId>.txt    1η γραμμή: αριθμός, 2η γραμμή: ΜΑΡΚ
# Χωρίς resultDir, το τιμολόγιο θεωρείται «παραδόθηκε» μόλις γραφτεί το αρχείο.
#
# Ρυθμίσεις (config.json → "folder"):
#   exportDir             φάκελος όπου γράφονται τα τιμολόγια (υποχρεωτικό)
#   format                xml | json | csv
#   encoding              utf-8 | utf-8-bom | windows-1253
#   csvSeparator          ;   (ελληνικό Excel)
#   csvDecimal            ,   (υποδιαστολή στα ποσά του CSV· το XML έχει πάντα τελεία)
#   resultDir             φάκελος απαντήσεων (προαιρετικό)
#   resultTimeoutMinutes  μετά από πόσα λεπτά χωρίς απάντηση θεωρείται αποτυχία (προεπιλογή 60)

function Get-FolderEncoding([string]$Name) {
  switch -Regex ($Name.ToLowerInvariant()) {
    '^utf-?8-?bom$' { return (New-Object System.Text.UTF8Encoding $true) }
    '^(windows-?1253|cp1253|greek)$' { return [System.Text.Encoding]::GetEncoding(1253) }
    default { return (New-Object System.Text.UTF8Encoding $false) }
  }
}

function Format-FolderAmount($Cents, [string]$Decimal = '.') {
  $s = ([decimal](Get-Cents $Cents) / 100).ToString('0.00', $Inv)
  if ($Decimal -and $Decimal -ne '.') { $s = $s.Replace('.', $Decimal) }
  return $s
}

function Format-FolderNumber($Value, [string]$Decimal = '.') {
  $d = Get-Num $Value
  if ([double]::IsNaN($d)) { $d = 0 }
  $s = ([decimal]$d).ToString('0.####', $Inv)
  if ($Decimal -and $Decimal -ne '.') { $s = $s.Replace('.', $Decimal) }
  return $s
}

function ConvertTo-FolderXml($Job, $Encoding) {
  $p = $Job.payload
  $settings = New-Object System.Xml.XmlWriterSettings
  $settings.Indent = $true
  $settings.Encoding = $Encoding
  $ms = New-Object System.IO.MemoryStream
  $w = [System.Xml.XmlWriter]::Create($ms, $settings)
  $w.WriteStartDocument()
  $w.WriteStartElement('invoice')
  $w.WriteAttributeString('jobId', [string]$Job.id)
  $w.WriteAttributeString('createdAt', [string]$Job.createdAt)
  foreach ($k in @('reference', 'series', 'date', 'dueDate', 'currency')) { $w.WriteElementString($k, [string]$p[$k]) }
  $w.WriteElementString('pricesIncludeVat', ([string][bool]$p.pricesIncludeVat).ToLowerInvariant())
  $w.WriteStartElement('customer')
  foreach ($k in @('name', 'company', 'taxId', 'taxOffice', 'address', 'email', 'phone')) { $w.WriteElementString($k, [string]$p.customer[$k]) }
  $w.WriteEndElement()
  $w.WriteStartElement('lines')
  $i = 0
  foreach ($l in $p.lines) {
    $i++
    $w.WriteStartElement('line')
    $w.WriteAttributeString('no', [string]$i)
    $w.WriteElementString('description', [string]$l.description)
    $w.WriteElementString('quantity', (Format-FolderNumber $l.quantity))
    $w.WriteElementString('unitPrice', (Format-FolderAmount $l.unitPriceCents))
    $w.WriteElementString('vatRate', (Format-FolderNumber $l.vatRate))
    $w.WriteElementString('net', (Format-FolderAmount $l.netCents))
    $w.WriteElementString('vat', (Format-FolderAmount $l.vatCents))
    $w.WriteElementString('gross', (Format-FolderAmount $l.grossCents))
    $w.WriteEndElement()
  }
  $w.WriteEndElement()
  $w.WriteStartElement('totals')
  $w.WriteElementString('net', (Format-FolderAmount $p.totals.netCents))
  $w.WriteElementString('vat', (Format-FolderAmount $p.totals.vatCents))
  $w.WriteElementString('gross', (Format-FolderAmount $p.totals.grossCents))
  $w.WriteEndElement()
  $w.WriteElementString('notes', [string]$p.notes)
  $w.WriteEndElement()
  $w.WriteEndDocument()
  $w.Flush()
  $w.Close()
  return , $ms.ToArray()
}

function Format-CsvCell($Value, [string]$Sep) {
  $s = [string]$Value
  if ($s.Contains($Sep) -or $s.Contains('"') -or $s.Contains("`n") -or $s.Contains("`r")) { return '"' + $s.Replace('"', '""') + '"' }
  return $s
}

# Μία γραμμή CSV ανά γραμμή τιμολογίου· τα στοιχεία του τιμολογίου επαναλαμβάνονται σε κάθε γραμμή.
function ConvertTo-FolderCsv($Job, [string]$Sep, [string]$Dec) {
  $p = $Job.payload
  $c = $p.customer
  $t = $p.totals
  $cols = @('jobId', 'reference', 'series', 'date', 'dueDate', 'currency', 'customerName', 'customerCompany', 'customerTaxId',
    'customerTaxOffice', 'customerAddress', 'customerEmail', 'customerPhone', 'lineNo', 'description', 'quantity', 'unitPrice',
    'vatRate', 'net', 'vat', 'gross', 'totalNet', 'totalVat', 'totalGross', 'notes')
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append(($cols -join $Sep) + "`r`n")
  $i = 0
  foreach ($l in $p.lines) {
    $i++
    $vals = @($Job.id, $p.reference, $p.series, $p.date, $p.dueDate, $p.currency,
      $c.name, $c.company, $c.taxId, $c.taxOffice, $c.address, $c.email, $c.phone,
      $i, $l.description, (Format-FolderNumber $l.quantity $Dec), (Format-FolderAmount $l.unitPriceCents $Dec),
      (Format-FolderNumber $l.vatRate $Dec), (Format-FolderAmount $l.netCents $Dec), (Format-FolderAmount $l.vatCents $Dec),
      (Format-FolderAmount $l.grossCents $Dec), (Format-FolderAmount $t.netCents $Dec), (Format-FolderAmount $t.vatCents $Dec),
      (Format-FolderAmount $t.grossCents $Dec), $p.notes)
    $cells = New-Object System.Collections.ArrayList
    foreach ($v in $vals) { [void]$cells.Add((Format-CsvCell $v $Sep)) }
    [void]$sb.Append(($cells -join $Sep) + "`r`n")
  }
  return $sb.ToString()
}

function Get-FolderDir($Cfg, [string]$Key) { return (Resolve-ConfigPath ([string](Get-Cfg $Cfg $Key ''))) }

function Move-FolderResult([string]$Dir, [string]$File) {
  $done = Join-Path $Dir 'processed'
  if (-not (Test-Path -LiteralPath $done)) { New-Item -ItemType Directory -Path $done -Force | Out-Null }
  Move-Item -LiteralPath $File -Destination (Join-Path $done (Split-Path -Leaf $File)) -Force
}

@{
  Name = 'folder'

  Init = {
    param($cfg)
    $export = Get-FolderDir $cfg 'exportDir'
    if (-not $export) { throw 'Για τον adapter "folder" ορίστε το "exportDir" στο config.json.' }
    foreach ($d in @($export, (Get-FolderDir $cfg 'resultDir'))) {
      if ($d -and -not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
    }
  }

  Describe = {
    param($cfg)
    $export = Get-FolderDir $cfg 'exportDir'
    $format = ([string](Get-Cfg $cfg 'format' 'xml')).ToUpperInvariant()
    $result = Get-FolderDir $cfg 'resultDir'
    $msg = "Τα τιμολόγια γράφονται ως $format στο $export."
    if ($result) { $msg += " Οι απαντήσεις του προγράμματος διαβάζονται από το $result." }
    @{ label = "Ανταλλαγή αρχείων ($format)"; ready = [bool]($export -and (Test-Path -LiteralPath $export)); test = $false; message = $msg; capabilities = @('issueInvoice') }
  }

  IssueInvoice = {
    param($job, $cfg)
    $problems = Test-InvoicePayload $job.payload
    if ($problems.Count -gt 0) { return @{ status = 'failed'; error = ($problems -join ' ') } }

    $dir = Get-FolderDir $cfg 'exportDir'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $format = ([string](Get-Cfg $cfg 'format' 'xml')).ToLowerInvariant()
    $enc = Get-FolderEncoding ([string](Get-Cfg $cfg 'encoding' 'utf-8'))
    switch ($format) {
      'json' {
        $ext = 'json'
        $text = ConvertTo-Json -InputObject ([ordered]@{ jobId = $job.id; createdAt = $job.createdAt; invoice = $job.payload }) -Depth 30
        $bytes = [byte[]]($enc.GetPreamble() + $enc.GetBytes($text))
      }
      'csv' {
        $ext = 'csv'
        $text = ConvertTo-FolderCsv $job ([string](Get-Cfg $cfg 'csvSeparator' ';')) ([string](Get-Cfg $cfg 'csvDecimal' ','))
        $bytes = [byte[]]($enc.GetPreamble() + $enc.GetBytes($text))
      }
      default {
        $ext = 'xml'
        $bytes = ConvertTo-FolderXml $job $enc
      }
    }
    $name = "invoice-$($job.id).$ext"
    $final = Join-Path $dir $name
    $tmp = Join-Path $dir "~$name.tmp"
    [System.IO.File]::WriteAllBytes($tmp, $bytes)
    if (Test-Path -LiteralPath $final) { Remove-Item -LiteralPath $final -Force }
    [System.IO.File]::Move($tmp, $final)

    if (Get-FolderDir $cfg 'resultDir') { return @{ status = 'waiting'; result = [ordered]@{ file = $name } } }
    return @{ status = 'done'; result = [ordered]@{ file = $name; delivered = $true; number = ''; mark = '' } }
  }

  CheckJob = {
    param($job, $cfg)
    $resultDir = Get-FolderDir $cfg 'resultDir'
    if (-not $resultDir) { return $null }
    $file = ''
    if ($job.result) { $file = [string]$job.result.file }
    $jsonFile = Join-Path $resultDir "$($job.id).json"
    $txtFile = Join-Path $resultDir "$($job.id).txt"
    if (Test-Path -LiteralPath $jsonFile) {
      $r = Read-JsonFile $jsonFile
      Move-FolderResult $resultDir $jsonFile
      if ($r -and $r.error) { return @{ status = 'failed'; error = [string]$r.error; needsCheck = $false } }
      return @{ status = 'done'; result = [ordered]@{ number = [string]$r.number; series = [string]$r.series; mark = [string]$r.mark; issuedAt = (Get-NowIso); file = $file } }
    }
    if (Test-Path -LiteralPath $txtFile) {
      $lines = @([System.IO.File]::ReadAllLines($txtFile) | ForEach-Object { $_.Trim() } | Where-Object { $_ })
      Move-FolderResult $resultDir $txtFile
      $number = ''; $mark = ''
      if ($lines.Count -gt 0) { $number = $lines[0] }
      if ($lines.Count -gt 1) { $mark = $lines[1] }
      return @{ status = 'done'; result = [ordered]@{ number = $number; mark = $mark; issuedAt = (Get-NowIso); file = $file } }
    }
    $timeout = Get-Num (Get-Cfg $cfg 'resultTimeoutMinutes' 60)
    if ([double]::IsNaN($timeout)) { $timeout = 60 }
    if (([DateTime]::UtcNow - (ConvertFrom-IsoDate $job.createdAt)).TotalMinutes -gt $timeout) {
      return @{ status = 'failed'; needsCheck = $true; error = "Δεν ήρθε απάντηση από το πρόγραμμα τιμολόγησης μέσα σε $timeout λεπτά. Ελέγξτε αν εκδόθηκε." }
    }
    return $null
  }
}
