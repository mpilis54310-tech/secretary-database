<#
  Γέφυρα Γραμματέα (Secretary Bridge)
  ===================================
  Συνδέει την εφαρμογή του κινητού με το πρόγραμμα τιμολόγησης αυτού του υπολογιστή.
  Δεν χρειάζεται εγκατάσταση: τρέχει με το PowerShell που έχουν όλα τα Windows 10/11.

  Εκκίνηση:  διπλό κλικ στο start-bridge.cmd
        ή:   powershell -NoProfile -ExecutionPolicy Bypass -File bridge.ps1

  Τι κάνει:
    * σερβίρει την εφαρμογή (app/www) στο τοπικό δίκτυο, ώστε να την ανοίγει το κινητό
    * δέχεται από το κινητό αιτήματα «έκδωσε τιμολόγιο» και τα περνά στο πρόγραμμα
      τιμολόγησης μέσω ενός adapter (φάκελος adapters\)
    * κρατά αντίγραφα ασφαλείας των δεδομένων του κινητού (data\backups)
    * πίνακας ελέγχου, μόνο από αυτόν τον υπολογιστή: http://localhost:8787/bridge/

  Ασφάλεια:
    * κάθε κινητό συνδέεται μία φορά με εξαψήφιο κωδικό που φαίνεται μόνο σε αυτόν τον υπολογιστή
    * μετά χρησιμοποιεί ένα μυστικό κλειδί· η γέφυρα κρατά μόνο το SHA-256 του κλειδιού
    * κάθε αίτημα έκδοσης έχει μοναδικό αριθμό: αν το κινητό το στείλει ξανά, δεν κόβεται δεύτερο τιμολόγιο
#>
[CmdletBinding()]
param(
  [string]$ConfigPath = '',
  [int]$Port = 0,
  [string]$Listen = '',
  [string]$DataDir = '',
  [string]$Adapter = '',
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$BridgeVersion = '0.1.0'
$BridgeDir = $PSScriptRoot
$Inv = [System.Globalization.CultureInfo]::InvariantCulture
$Utf8 = New-Object System.Text.UTF8Encoding $false
$Latin1 = [System.Text.Encoding]::GetEncoding(28591)
$MaxBodyBytes = 30MB
try { [Console]::OutputEncoding = $Utf8 } catch {}

# =====================================================================
# Βοηθητικά
# =====================================================================

function Get-NowIso { [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", $Inv) }

function ConvertFrom-IsoDate([string]$Text) {
  try { return [DateTime]::Parse($Text, $Inv, [System.Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() }
  catch { return [DateTime]::MinValue }
}

$script:LogPath = $null
function Write-Log {
  param([string]$Message, [string]$Level = 'info')
  $line = '{0} [{1}] {2}' -f [DateTime]::Now.ToString('yyyy-MM-dd HH:mm:ss', $Inv), $Level.ToUpperInvariant(), $Message
  $color = switch ($Level) { 'error' { 'Red' } 'warn' { 'Yellow' } 'ok' { 'Green' } default { 'Gray' } }
  Write-Host $line -ForegroundColor $color
  if ($script:LogPath) {
    try {
      if ((Test-Path -LiteralPath $script:LogPath) -and (Get-Item -LiteralPath $script:LogPath).Length -gt 5MB) {
        Move-Item -LiteralPath $script:LogPath -Destination "$($script:LogPath).1" -Force
      }
      [System.IO.File]::AppendAllText($script:LogPath, $line + "`r`n", $Utf8)
    } catch {}
  }
}

# ConvertFrom-Json (PowerShell 5.1) δίνει PSCustomObject· εδώ τα κάνουμε hashtables για εύκολες αλλαγές.
function ConvertTo-Plain($Value) {
  if ($null -eq $Value) { return $null }
  if ($Value -is [System.Management.Automation.PSCustomObject]) {
    $h = [ordered]@{}
    foreach ($p in $Value.PSObject.Properties) { $h[$p.Name] = ConvertTo-Plain $p.Value }
    return $h
  }
  if (($Value -is [System.Collections.IEnumerable]) -and -not ($Value -is [string]) -and -not ($Value -is [System.Collections.IDictionary])) {
    $list = New-Object System.Collections.ArrayList
    foreach ($x in $Value) { [void]$list.Add((ConvertTo-Plain $x)) }
    return , $list.ToArray()
  }
  return $Value
}

function Read-JsonFile([string]$Path) {
  $text = [System.IO.File]::ReadAllText($Path, $Utf8)
  if ($text.Length -gt 0 -and $text[0] -eq [char]0xFEFF) { $text = $text.Substring(1) }
  if (-not $text.Trim()) { return $null }
  $value = ConvertTo-Plain ($text | ConvertFrom-Json)
  if ($value -is [array]) { return , $value }
  return $value
}

# Γράφει πρώτα σε προσωρινό αρχείο και μετά το αντικαθιστά, ώστε να μη μείνει ποτέ μισό αρχείο.
function Write-JsonFile([string]$Path, $Object) {
  $json = ConvertTo-Json -InputObject $Object -Depth 40
  $tmp = "$Path.tmp"
  [System.IO.File]::WriteAllText($tmp, $json, $Utf8)
  if (Test-Path -LiteralPath $Path) { [System.IO.File]::Replace($tmp, $Path, [NullString]::Value) }
  else { [System.IO.File]::Move($tmp, $Path) }
}

function Get-Cfg($Obj, [string]$Key, $Default) {
  if ($null -ne $Obj -and $Obj -is [System.Collections.IDictionary] -and $Obj.Contains($Key)) {
    $v = $Obj[$Key]
    if ($null -ne $v -and -not ($v -is [string] -and $v -eq '')) { return $v }
  }
  return $Default
}

function Resolve-UserPath([string]$P) {
  if (-not $P) { return '' }
  return $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($P)
}

function ConvertTo-Hex([byte[]]$Bytes) { return [BitConverter]::ToString($Bytes).Replace('-', '').ToLowerInvariant() }

function Get-Sha256Hex([string]$Text) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { return (ConvertTo-Hex $sha.ComputeHash($Utf8.GetBytes($Text))) }
  finally { $sha.Dispose() }
}

function Get-RandomBytes([int]$Count) {
  $b = New-Object byte[] $Count
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($b) } finally { $rng.Dispose() }
  return , $b
}

function New-RandomHex([int]$Bytes = 32) {
  $b = Get-RandomBytes $Bytes
  return (ConvertTo-Hex $b)
}

function New-PairingCode {
  $b = Get-RandomBytes 4
  return ([BitConverter]::ToUInt32($b, 0) % 1000000).ToString('000000', $Inv)
}

# Αριθμός από ό,τι έστειλε το κινητό· NaN αν δεν είναι αριθμός (χωρίς εξαιρέσεις).
function Get-Num($Value) {
  $d = [double]::NaN
  if ($null -ne $Value -and -not ($Value -is [bool])) {
    [void][double]::TryParse([string]::Format($Inv, '{0}', $Value), [System.Globalization.NumberStyles]::Float, $Inv, [ref]$d)
  }
  return $d
}

function Get-Cents($Value) {
  $d = Get-Num $Value
  if ([double]::IsNaN($d)) { return [int64]0 }
  return [int64][Math]::Round($d)
}

function Format-Money($Cents, [string]$Currency) {
  return ('{0} {1}' -f ([decimal](Get-Cents $Cents) / 100).ToString('0.00', $Inv), $Currency).Trim()
}

# =====================================================================
# Ρυθμίσεις
# =====================================================================

if (-not $ConfigPath) {
  $ConfigPath = Join-Path $BridgeDir 'config.json'
  if (-not (Test-Path -LiteralPath $ConfigPath)) {
    Copy-Item -LiteralPath (Join-Path $BridgeDir 'config.example.json') -Destination $ConfigPath
    Write-Host 'Δημιουργήθηκε το config.json από το config.example.json.'
  }
}
$ConfigPath = Resolve-UserPath $ConfigPath
if (-not (Test-Path -LiteralPath $ConfigPath)) { throw "Δεν βρέθηκε το αρχείο ρυθμίσεων: $ConfigPath" }
$Config = Read-JsonFile $ConfigPath
if (-not ($Config -is [System.Collections.IDictionary])) { throw "Το $ConfigPath δεν είναι σωστό JSON αντικείμενο." }
if ($Port) { $Config['port'] = $Port }
if ($Listen) { $Config['listen'] = $Listen }
if ($DataDir) { $Config['dataDir'] = (Resolve-UserPath $DataDir) }
if ($Adapter) { $Config['adapter'] = $Adapter }

$ConfigDir = Split-Path -Parent $ConfigPath
function Resolve-ConfigPath([string]$P) {
  if (-not $P) { return '' }
  if ([System.IO.Path]::IsPathRooted($P)) { return [System.IO.Path]::GetFullPath($P) }
  return [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($ConfigDir, $P))
}

$Port = [int](Get-Cfg $Config 'port' 8787)
$LoopbackOnly = @('127.0.0.1', 'localhost', 'loopback') -contains [string](Get-Cfg $Config 'listen' '0.0.0.0')
$DataRoot = Resolve-ConfigPath ([string](Get-Cfg $Config 'dataDir' 'data'))
$AppRoot = Resolve-ConfigPath ([string](Get-Cfg $Config 'appDir' '../app/www'))
if ($AppRoot -and -not (Test-Path -LiteralPath $AppRoot -PathType Container)) { $AppRoot = '' }
$BridgeName = [string](Get-Cfg $Config 'name' $env:COMPUTERNAME)

$JobsDir = Join-Path $DataRoot 'jobs'
$BackupsDir = Join-Path $DataRoot 'backups'
foreach ($d in @($DataRoot, $JobsDir, $BackupsDir)) {
  if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}
$script:LogPath = Join-Path $DataRoot 'bridge.log'
$DevicesPath = Join-Path $DataRoot 'devices.json'

# =====================================================================
# Συσκευές (κινητά) και σύνδεση με κωδικό
# =====================================================================

$script:Devices = New-Object System.Collections.ArrayList
if (Test-Path -LiteralPath $DevicesPath) {
  $dv = Read-JsonFile $DevicesPath
  if ($dv -and $dv.devices) { foreach ($d in $dv.devices) { if ($d) { [void]$script:Devices.Add($d) } } }
}
function Save-Devices { Write-JsonFile $DevicesPath ([ordered]@{ devices = $script:Devices.ToArray() }) }

$script:Pairing = $null
function Open-Pairing {
  $script:Pairing = @{ code = (New-PairingCode); expires = [DateTime]::UtcNow.AddMinutes(10); failures = 0 }
  Write-Log 'Άνοιξε η σύνδεση νέου κινητού για 10 λεπτά.' 'ok'
  Show-PairingCode
}
function Close-Pairing { $script:Pairing = $null }
function Test-PairingOpen {
  if ($script:Pairing -and [DateTime]::UtcNow -lt $script:Pairing.expires) { return $true }
  $script:Pairing = $null
  return $false
}
function Show-PairingCode {
  if (-not (Test-PairingOpen)) { return }
  $c = $script:Pairing.code
  Write-Host ''
  Write-Host ('   Κωδικός σύνδεσης κινητού:  {0} {1}   (ισχύει 10 λεπτά)' -f $c.Substring(0, 3), $c.Substring(3)) -ForegroundColor Cyan
  Write-Host ''
}

function Get-AuthDevice($Req) {
  $auth = [string]$Req.Headers['authorization']
  if (-not ($auth -like 'Bearer *')) { return $null }
  $hash = Get-Sha256Hex ($auth.Substring(7).Trim())
  foreach ($d in $script:Devices) { if ($d.tokenHash -eq $hash) { return $d } }
  return $null
}

function Update-DeviceSeen($Device) {
  if (([DateTime]::UtcNow - (ConvertFrom-IsoDate $Device.lastSeen)).TotalMinutes -ge 1) {
    $Device['lastSeen'] = Get-NowIso
    Save-Devices
  }
}

# =====================================================================
# Αιτήματα έκδοσης (jobs)
# =====================================================================
# Κάθε αίτημα αποθηκεύεται στο data\jobs\<id>.json.
# Καταστάσεις: working → done | waiting | failed.   waiting = περιμένουμε απάντηση από το πρόγραμμα.
# needsCheck = δεν ξέρουμε αν το πρόγραμμα πρόλαβε να το εκδώσει (π.χ. διακοπή ρεύματος):
#              ο χρήστης το ελέγχει στον πίνακα ελέγχου πριν ξαναδοκιμάσει.

$script:Waiting = New-Object 'System.Collections.Generic.HashSet[string]'

function Test-JobId([string]$Id) { return ($Id -match '^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$') }
function Get-JobPath([string]$Id) { return (Join-Path $JobsDir "$Id.json") }
function Read-Job([string]$Id) {
  if (-not (Test-JobId $Id)) { return $null }
  $p = Get-JobPath $Id
  if (Test-Path -LiteralPath $p) { return (Read-JsonFile $p) }
  return $null
}
function Save-Job($Job) {
  $Job['updatedAt'] = Get-NowIso
  Write-JsonFile (Get-JobPath $Job.id) $Job
}

function Get-PublicJob($Job) {
  return [ordered]@{
    id = $Job.id; type = $Job.type; status = $Job.status
    createdAt = $Job.createdAt; updatedAt = $Job.updatedAt
    result = $Job.result; error = $Job.error; needsCheck = [bool]$Job.needsCheck
  }
}

function Get-JobSummary($Job) {
  $p = $Job.payload
  if (-not $p) { return $Job.id }
  $who = ''; if ($p.customer) { $who = [string]$p.customer.name }
  $total = 0; if ($p.totals) { $total = Get-Cents $p.totals.grossCents }
  return ('{0}, {1}' -f $who, (Format-Money $total ([string]$p.currency)))
}

function Get-RecentJobs([int]$Max) {
  $out = New-Object System.Collections.ArrayList
  $files = Get-ChildItem -LiteralPath $JobsDir -Filter '*.json' -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First $Max
  foreach ($f in $files) { try { [void]$out.Add((Read-JsonFile $f.FullName)) } catch {} }
  return , $out.ToArray()
}

# Κοινός έλεγχος του τιμολογίου που έστειλε το κινητό. Επιστρέφει λίστα προβλημάτων (κενή = εντάξει).
function Test-InvoicePayload($P) {
  $problems = New-Object System.Collections.ArrayList
  if (-not $P) { [void]$problems.Add('Δεν στάλθηκαν στοιχεία τιμολογίου.'); return , $problems.ToArray() }
  if (-not $P.customer -or -not ([string]$P.customer.name).Trim()) { [void]$problems.Add('Λείπει το όνομα του πελάτη.') }
  $count = 0
  $net = 0.0; $vat = 0.0; $gross = 0.0
  foreach ($l in $P.lines) {
    if (-not ($l -is [System.Collections.IDictionary])) { continue }
    $count++
    $desc = [string]$l.description
    $qty = Get-Num $l.quantity
    if ([double]::IsNaN($qty) -or $qty -le 0) { [void]$problems.Add("Μη έγκυρη ποσότητα στη γραμμή «$desc».") }
    $rate = Get-Num $l.vatRate
    if ([double]::IsNaN($rate) -or $rate -lt 0 -or $rate -gt 100) { [void]$problems.Add("Μη έγκυρος συντελεστής ΦΠΑ στη γραμμή «$desc».") }
    $ln = Get-Num $l.netCents; $lv = Get-Num $l.vatCents; $lg = Get-Num $l.grossCents
    if ([double]::IsNaN($ln) -or [double]::IsNaN($lv) -or [double]::IsNaN($lg) -or ($ln + $lv) -ne $lg) {
      [void]$problems.Add("Λάθος ποσά στη γραμμή «$desc».")
    } else { $net += $ln; $vat += $lv; $gross += $lg }
  }
  if ($count -eq 0) { [void]$problems.Add('Το τιμολόγιο δεν έχει γραμμές.') }
  if (-not ($P.totals -is [System.Collections.IDictionary])) { [void]$problems.Add('Λείπουν τα σύνολα του τιμολογίου.') }
  elseif ((Get-Num $P.totals.netCents) -ne $net -or (Get-Num $P.totals.vatCents) -ne $vat -or (Get-Num $P.totals.grossCents) -ne $gross) {
    [void]$problems.Add('Τα σύνολα δεν συμφωνούν με τις γραμμές.')
  }
  if ($count -gt 0 -and $gross -le 0) { [void]$problems.Add('Το σύνολο πρέπει να είναι πάνω από μηδέν.') }
  return , $problems.ToArray()
}

# =====================================================================
# Adapter: η σύνδεση με το πρόγραμμα τιμολόγησης
# =====================================================================

$AdapterName = [string](Get-Cfg $Config 'adapter' 'mock')
if ($AdapterName -notmatch '^[A-Za-z0-9_-]+$') { throw "Μη έγκυρο όνομα adapter: $AdapterName" }
$AdapterFile = Join-Path $BridgeDir "adapters\$AdapterName.ps1"
if (-not (Test-Path -LiteralPath $AdapterFile)) { throw "Δεν βρέθηκε ο adapter '$AdapterName' ($AdapterFile)." }
$AdapterConfig = Get-Cfg $Config $AdapterName $null
if (-not ($AdapterConfig -is [System.Collections.IDictionary])) { $AdapterConfig = [ordered]@{} }
# Dot-source: οι βοηθητικές συναρτήσεις του adapter μένουν διαθέσιμες στη γέφυρα.
$AdapterImpl = . $AdapterFile
if ($AdapterImpl -is [array]) { $AdapterImpl = $AdapterImpl[-1] }
if (-not ($AdapterImpl -is [System.Collections.IDictionary]) -or -not $AdapterImpl.IssueInvoice) {
  throw "Ο adapter '$AdapterName' πρέπει να επιστρέφει hashtable με IssueInvoice."
}
if ($AdapterImpl.Init) { & $AdapterImpl.Init $AdapterConfig }

function Get-AdapterInfo {
  $info = [ordered]@{ name = $AdapterName; label = $AdapterName; ready = $true; test = $false; message = ''; capabilities = @('issueInvoice') }
  if ($AdapterImpl.Describe) {
    try {
      $d = & $AdapterImpl.Describe $AdapterConfig
      if ($d -is [array]) { $d = $d[-1] }
      if ($d -is [System.Collections.IDictionary]) { foreach ($k in @($d.Keys)) { $info[$k] = $d[$k] } }
    } catch { $info['ready'] = $false; $info['message'] = $_.Exception.Message }
  }
  return $info
}

function Set-JobOutcome($Job, $Out) {
  if ($Out -is [array]) { $Out = $Out[-1] }
  if ($null -eq $Out) { return }
  if (-not ($Out -is [System.Collections.IDictionary])) { throw 'Ο adapter επέστρεψε κάτι που δεν είναι hashtable.' }
  $st = [string]$Out.status
  if (@('done', 'waiting', 'failed') -notcontains $st) { throw "Ο adapter επέστρεψε άγνωστη κατάσταση '$st'." }
  $Job['status'] = $st
  if ($Out.Contains('result')) { $Job['result'] = $Out.result }
  if ($Out.Contains('error')) { $Job['error'] = $Out.error }
  if ($Out.Contains('needsCheck')) { $Job['needsCheck'] = [bool]$Out.needsCheck }
}

function Write-JobOutcomeLog($Job) {
  switch ($Job.status) {
    'done' {
      $num = ''; if ($Job.result) { $num = [string]$Job.result.number }
      if ($num) { Write-Log ("Εκδόθηκε {0} — {1}" -f $num, (Get-JobSummary $Job)) 'ok' }
      else { Write-Log ("Παραδόθηκε στο πρόγραμμα — {0}" -f (Get-JobSummary $Job)) 'ok' }
    }
    'waiting' { Write-Log ("Στάλθηκε στο πρόγραμμα, περιμένω απάντηση — {0}" -f (Get-JobSummary $Job)) }
    'failed' { Write-Log ("Δεν εκδόθηκε ({0}): {1}" -f (Get-JobSummary $Job), $Job.error) 'error' }
  }
}

function Invoke-JobProcess($Job) {
  $Job['attempts'] = [int]$Job.attempts + 1
  $Job['status'] = 'working'
  $Job['error'] = $null
  Save-Job $Job
  try {
    $out = & $AdapterImpl.IssueInvoice $Job $AdapterConfig
    Set-JobOutcome $Job $out
    if ($Job.status -eq 'working') { throw 'Ο adapter δεν είπε αν εκδόθηκε το τιμολόγιο.' }
  } catch {
    $Job['status'] = 'failed'
    $Job['error'] = "Σφάλμα στη σύνδεση με το πρόγραμμα: $($_.Exception.Message)"
    $Job['needsCheck'] = $true
  }
  Save-Job $Job
  if ($Job.status -eq 'waiting') { [void]$script:Waiting.Add([string]$Job.id) }
  Write-JobOutcomeLog $Job
}

# Κάθε λίγα δευτερόλεπτα: λήξη κωδικού σύνδεσης και έλεγχος για απαντήσεις του προγράμματος.
function Invoke-Tick {
  [void](Test-PairingOpen)
  if ($script:Waiting.Count -eq 0 -or -not $AdapterImpl.CheckJob) { return }
  foreach ($id in @($script:Waiting)) {
    $job = Read-Job $id
    if (-not $job -or $job.status -ne 'waiting') { [void]$script:Waiting.Remove($id); continue }
    try {
      $out = & $AdapterImpl.CheckJob $job $AdapterConfig
      if ($out -is [array]) { $out = $out[-1] }
      if ($out) {
        Set-JobOutcome $job $out
        Save-Job $job
        if ($job.status -ne 'waiting') { [void]$script:Waiting.Remove($id); Write-JobOutcomeLog $job }
      }
    } catch { Write-Log "Έλεγχος απάντησης για $id απέτυχε: $($_.Exception.Message)" 'error' }
  }
}

# Μετά από επανεκκίνηση: όσα έμειναν «στη μέση» χρειάζονται έλεγχο από τον άνθρωπο.
foreach ($f in (Get-ChildItem -LiteralPath $JobsDir -Filter '*.json' -File)) {
  try {
    $job = Read-JsonFile $f.FullName
    if (-not $job) { continue }
    if ($job.status -eq 'waiting') { [void]$script:Waiting.Add([string]$job.id) }
    elseif (@('working', 'received') -contains $job.status) {
      $job['status'] = 'failed'
      $job['needsCheck'] = $true
      $job['error'] = 'Η γέφυρα σταμάτησε στη μέση της έκδοσης. Ελέγξτε στο πρόγραμμα τιμολόγησης αν εκδόθηκε.'
      Save-Job $job
    }
  } catch { Write-Log "Δεν διαβάστηκε το $($f.Name): $($_.Exception.Message)" 'warn' }
}

# =====================================================================
# HTTP
# =====================================================================

$StatusText = @{
  200 = 'OK'; 201 = 'Created'; 204 = 'No Content'; 301 = 'Moved Permanently'; 400 = 'Bad Request'; 401 = 'Unauthorized'
  403 = 'Forbidden'; 404 = 'Not Found'; 405 = 'Method Not Allowed'; 409 = 'Conflict'; 411 = 'Length Required'
  413 = 'Payload Too Large'; 431 = 'Request Header Fields Too Large'; 500 = 'Internal Server Error'; 501 = 'Not Implemented'
}
$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.ico' = 'image/x-icon'
  '.txt' = 'text/plain; charset=utf-8'; '.md' = 'text/plain; charset=utf-8'; '.woff2' = 'font/woff2'
}

function New-Response([int]$Status, $Body, [string]$Type = 'text/plain; charset=utf-8', $Headers = $null) {
  if ($Body -is [byte[]]) { $bytes = $Body }
  elseif ($null -eq $Body) { $bytes = New-Object byte[] 0 }
  else { $bytes = $Utf8.GetBytes([string]$Body) }
  $h = @{}
  if ($Headers) { foreach ($k in $Headers.Keys) { $h[$k] = $Headers[$k] } }
  return @{ Status = $Status; Bytes = $bytes; Type = $Type; Headers = $h }
}

function New-JsonResponse([int]$Status, $Object, $Headers = $null) {
  $json = ConvertTo-Json -InputObject $Object -Depth 40 -Compress
  return (New-Response $Status $Utf8.GetBytes($json) 'application/json; charset=utf-8' $Headers)
}

function Get-CorsHeaders {
  return @{
    'Access-Control-Allow-Origin' = '*'
    'Access-Control-Allow-Headers' = 'Authorization, Content-Type'
    'Access-Control-Allow-Methods' = 'GET, POST, OPTIONS'
    'Access-Control-Allow-Private-Network' = 'true'
    'Access-Control-Max-Age' = '600'
  }
}

function Read-HttpRequest([System.Net.Sockets.TcpClient]$Client) {
  $Client.ReceiveTimeout = 8000
  $Client.SendTimeout = 15000
  $stream = $Client.GetStream()
  $remote = $Client.Client.RemoteEndPoint.Address
  $req = @{ Stream = $stream; Remote = $remote; RemoteText = $remote.ToString(); Error = 0; Headers = @{}; Body = ''; Method = 'GET'; Path = '/'; Query = '' }
  $buf = New-Object byte[] 16384
  $acc = New-Object System.IO.MemoryStream
  $headEnd = -1
  $text = ''
  while ($headEnd -lt 0) {
    $n = $stream.Read($buf, 0, $buf.Length)
    if ($n -le 0) { return $null }
    $acc.Write($buf, 0, $n)
    $text = $Latin1.GetString($acc.GetBuffer(), 0, [int]$acc.Length)
    $headEnd = $text.IndexOf("`r`n`r`n", [StringComparison]::Ordinal)
    if ($headEnd -lt 0 -and $acc.Length -gt 65536) { $req.Error = 431; return $req }
  }
  $lines = $text.Substring(0, $headEnd).Split([string[]]@("`r`n"), [StringSplitOptions]::None)
  $first = $lines[0].Split(' ')
  if ($first.Length -lt 3) { $req.Error = 400; return $req }
  $req.Method = $first[0].ToUpperInvariant()
  $target = $first[1]
  for ($i = 1; $i -lt $lines.Length; $i++) {
    $c = $lines[$i].IndexOf(':')
    if ($c -gt 0) { $req.Headers[$lines[$i].Substring(0, $c).Trim().ToLowerInvariant()] = $lines[$i].Substring($c + 1).Trim() }
  }
  $q = $target.IndexOf('?')
  if ($q -ge 0) { $req.Query = $target.Substring($q + 1); $target = $target.Substring(0, $q) }
  try { $req.Path = [Uri]::UnescapeDataString($target) } catch { $req.Error = 400; return $req }
  if (-not $req.Path.StartsWith('/')) { $req.Error = 400; return $req }
  if ($req.Headers.ContainsKey('transfer-encoding')) { $req.Error = 411; return $req }
  [int64]$len = 0
  if ($req.Headers.ContainsKey('content-length')) {
    if (-not [int64]::TryParse($req.Headers['content-length'], [ref]$len) -or $len -lt 0) { $req.Error = 400; return $req }
  }
  if ($len -gt $MaxBodyBytes) { $req.Error = 413; return $req }
  if ($len -gt 0) {
    $start = $headEnd + 4
    $body = New-Object System.IO.MemoryStream
    $have = [int64]$acc.Length - $start
    if ($have -gt 0) { $body.Write($acc.GetBuffer(), $start, [int][Math]::Min($have, $len)) }
    while ($body.Length -lt $len) {
      $want = [int][Math]::Min([int64]$buf.Length, $len - $body.Length)
      $n = $stream.Read($buf, 0, $want)
      if ($n -le 0) { break }
      $body.Write($buf, 0, $n)
    }
    if ($body.Length -lt $len) { $req.Error = 400; return $req }
    $req.Body = $Utf8.GetString($body.ToArray())
  }
  return $req
}

function Send-HttpResponse($Stream, $Resp, [bool]$HeadOnly) {
  $reason = $StatusText[[int]$Resp.Status]
  if (-not $reason) { $reason = 'OK' }
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("HTTP/1.1 $($Resp.Status) $reason`r`n")
  if ($Resp.Status -ne 204) {
    [void]$sb.Append("Content-Type: $($Resp.Type)`r`n")
    [void]$sb.Append("Content-Length: $($Resp.Bytes.Length)`r`n")
  }
  [void]$sb.Append("Cache-Control: no-store`r`nConnection: close`r`nX-Content-Type-Options: nosniff`r`nReferrer-Policy: no-referrer`r`n")
  foreach ($k in $Resp.Headers.Keys) { [void]$sb.Append("${k}: $($Resp.Headers[$k])`r`n") }
  [void]$sb.Append("`r`n")
  $head = [System.Text.Encoding]::ASCII.GetBytes($sb.ToString())
  $Stream.Write($head, 0, $head.Length)
  if (-not $HeadOnly -and $Resp.Status -ne 204 -and $Resp.Bytes.Length -gt 0) { $Stream.Write($Resp.Bytes, 0, $Resp.Bytes.Length) }
  $Stream.Flush()
}

function Get-JsonBody($Req) {
  if (-not $Req.Body) { return $null }
  try { return (ConvertTo-Plain ($Req.Body | ConvertFrom-Json)) } catch { return $null }
}

# Ο πίνακας ελέγχου και το /api/local/ απαντούν μόνο σε αυτόν τον υπολογιστή, και όχι σε
# ξένες ιστοσελίδες που ανοίγουν στον browser του (έλεγχος Host, Origin και Sec-Fetch-Site).
function Test-LocalRequest($Req) {
  if (-not [System.Net.IPAddress]::IsLoopback($Req.Remote)) { return $false }
  # Ένας reverse proxy στον ίδιο υπολογιστή (π.χ. "tailscale serve") συνδέεται από το 127.0.0.1
  # για λογαριασμό άλλων συσκευών: αυτά τα αιτήματα δεν είναι τοπικά.
  foreach ($hn in @('x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'x-real-ip', 'tailscale-user-login', 'via')) {
    if ($Req.Headers.ContainsKey($hn)) { return $false }
  }
  $hostHeader = [string]$Req.Headers['host']
  if (@("localhost:$Port", "127.0.0.1:$Port", "[::1]:$Port") -notcontains $hostHeader) { return $false }
  $origin = [string]$Req.Headers['origin']
  if ($origin -and (@("http://localhost:$Port", "http://127.0.0.1:$Port") -notcontains $origin)) { return $false }
  $site = [string]$Req.Headers['sec-fetch-site']
  if ($site -and (@('same-origin', 'none') -notcontains $site)) { return $false }
  return $true
}

function Get-StaticResponse([string]$Root, [string]$RelPath) {
  if (-not $Root -or -not (Test-Path -LiteralPath $Root -PathType Container)) { return $null }
  $rel = $RelPath.TrimStart('/').Replace('/', '\')
  if ($rel.Contains(':') -or $rel.StartsWith('\')) { return $null }
  $rootFull = [System.IO.Path]::GetFullPath($Root).TrimEnd('\')
  try { $full = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($rootFull, $rel)) } catch { return $null }
  if (-not ($full.Equals($rootFull, [StringComparison]::OrdinalIgnoreCase) -or $full.StartsWith($rootFull + '\', [StringComparison]::OrdinalIgnoreCase))) { return $null }
  if (Test-Path -LiteralPath $full -PathType Container) {
    if ($RelPath -ne '' -and -not $RelPath.EndsWith('/')) { return 'redirect' }
    $full = Join-Path $full 'index.html'
  }
  if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { return $null }
  $type = $MimeTypes[[System.IO.Path]::GetExtension($full).ToLowerInvariant()]
  if (-not $type) { $type = 'application/octet-stream' }
  return (New-Response 200 ([System.IO.File]::ReadAllBytes($full)) $type)
}

function Get-StaticOrRedirect([string]$Root, [string]$RelPath, [string]$UrlPath) {
  $r = Get-StaticResponse $Root $RelPath
  if ($r -is [string] -and $r -eq 'redirect') { return (New-Response 301 $null 'text/plain' @{ Location = $UrlPath + '/' }) }
  return $r
}

function Get-LanUrls {
  $urls = New-Object System.Collections.ArrayList
  if ($LoopbackOnly) { [void]$urls.Add("http://localhost:$Port/"); return , $urls.ToArray() }
  try {
    foreach ($ni in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
      if ($ni.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
      if ($ni.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
      foreach ($ua in $ni.GetIPProperties().UnicastAddresses) {
        $a = $ua.Address
        if ($a.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and -not $a.ToString().StartsWith('169.254.')) {
          [void]$urls.Add("http://$($a.ToString()):$Port/")
        }
      }
    }
  } catch {}
  return , $urls.ToArray()
}

# ---------- API για τα κινητά ----------

function Invoke-Pair($Req) {
  $b = Get-JsonBody $Req
  if (-not (Test-PairingOpen)) { return (New-JsonResponse 403 @{ ok = $false; error = 'pairing-closed' }) }
  $code = ([string]$b.code) -replace '\D', ''
  if ($code -ne $script:Pairing.code) {
    $script:Pairing.failures++
    Write-Log "Λάθος κωδικός σύνδεσης από $($Req.RemoteText)." 'warn'
    if ($script:Pairing.failures -ge 5) {
      Close-Pairing
      Write-Log 'Πολλές λάθος προσπάθειες: η σύνδεση νέου κινητού έκλεισε. Ζητήστε νέο κωδικό.' 'warn'
      return (New-JsonResponse 403 @{ ok = $false; error = 'pairing-closed' })
    }
    return (New-JsonResponse 403 @{ ok = $false; error = 'bad-code' })
  }
  $token = New-RandomHex 32
  $name = ([string]$b.deviceName).Trim()
  if (-not $name) { $name = 'Κινητό' }
  if ($name.Length -gt 60) { $name = $name.Substring(0, 60) }
  $dev = [ordered]@{ id = (New-RandomHex 8); name = $name; tokenHash = (Get-Sha256Hex $token); pairedAt = (Get-NowIso); lastSeen = (Get-NowIso) }
  [void]$script:Devices.Add($dev)
  Save-Devices
  Close-Pairing
  Write-Log "Συνδέθηκε νέα συσκευή: $name ($($Req.RemoteText))." 'ok'
  return (New-JsonResponse 200 ([ordered]@{ ok = $true; token = $token; deviceId = $dev.id; name = $BridgeName; version = $BridgeVersion }))
}

function Invoke-CreateJob($Req, $Device) {
  $b = Get-JsonBody $Req
  if (-not ($b -is [System.Collections.IDictionary])) { return (New-JsonResponse 400 @{ ok = $false; error = 'bad-json' }) }
  $id = [string]$b.id
  if (-not (Test-JobId $id)) { return (New-JsonResponse 400 @{ ok = $false; error = 'bad-id' }) }
  if ($b.type -ne 'issueInvoice') { return (New-JsonResponse 400 @{ ok = $false; error = 'unknown-type' }) }
  # Ίδιος αριθμός αιτήματος = το ίδιο τιμολόγιο. Δεν το ξαναστέλνουμε στο πρόγραμμα.
  $existing = Read-Job $id
  if ($existing) { return (New-JsonResponse 200 ([ordered]@{ ok = $true; job = (Get-PublicJob $existing) })) }
  # Νέα προσπάθεια για τιμολόγιο που απορρίφθηκε: το παλιό αίτημα ακυρώνεται, ώστε να μην μπορεί
  # να ξανασταλεί από τον πίνακα ελέγχου και να βγει διπλό παραστατικό.
  $prevId = [string]$b.supersedes
  if ($prevId) {
    $prev = Read-Job $prevId
    if ($prev -and $prev.status -ne 'cancelled') {
      if ($prev.status -ne 'failed') { return (New-JsonResponse 409 ([ordered]@{ ok = $false; error = 'previous-active'; job = (Get-PublicJob $prev) })) }
      if ($prev.needsCheck) { return (New-JsonResponse 409 ([ordered]@{ ok = $false; error = 'previous-needs-check'; job = (Get-PublicJob $prev) })) }
      $prev['status'] = 'cancelled'
      $prev['error'] = 'Αντικαταστάθηκε από νεότερο αίτημα του κινητού.'
      [void]$script:Waiting.Remove($prevId)
      Save-Job $prev
    }
  }
  $job = [ordered]@{
    id = $id; type = 'issueInvoice'; deviceId = $Device.id; deviceName = $Device.name
    status = 'received'; createdAt = (Get-NowIso); updatedAt = (Get-NowIso); attempts = 0
    payload = $b.payload; result = $null; error = $null; needsCheck = $false
  }
  Save-Job $job
  Write-Log ("Αίτημα έκδοσης από {0}: {1}" -f $Device.name, (Get-JobSummary $job))
  Invoke-JobProcess $job
  return (New-JsonResponse 201 ([ordered]@{ ok = $true; job = (Get-PublicJob $job) }))
}

function Invoke-Backup($Req, $Device) {
  $text = [string]$Req.Body
  $head = $text.Substring(0, [Math]::Min(200, $text.Length))
  if ($head -notmatch '^\s*\{\s*"app"\s*:\s*"secretary"') { return (New-JsonResponse 400 @{ ok = $false; error = 'not-a-backup' }) }
  $file = 'backup-{0}-{1}.json' -f $Device.id, [DateTime]::Now.ToString('yyyyMMdd-HHmmss-fff', $Inv)
  [System.IO.File]::WriteAllText((Join-Path $BackupsDir $file), $text, $Utf8)
  $keep = [int](Get-Cfg $Config 'keepBackups' 30)
  $all = @(Get-ChildItem -LiteralPath $BackupsDir -Filter "backup-$($Device.id)-*.json" -File | Sort-Object Name -Descending)
  for ($i = $keep; $i -lt $all.Count; $i++) { Remove-Item -LiteralPath $all[$i].FullName -Force }
  Write-Log ("Αντίγραφο ασφαλείας από {0}: {1} ({2} KB)" -f $Device.name, $file, [Math]::Ceiling($text.Length / 1024)) 'ok'
  return (New-JsonResponse 200 ([ordered]@{ ok = $true; file = $file; savedAt = (Get-NowIso) }))
}

function Invoke-Api($Req) {
  $path = $Req.Path
  $method = $Req.Method
  if ($path -eq '/api/ping' -and $method -eq 'GET') {
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; app = 'secretary-bridge'; version = $BridgeVersion; name = $BridgeName; pairing = (Test-PairingOpen) }))
  }
  if ($path -eq '/api/pair' -and $method -eq 'POST') { return (Invoke-Pair $Req) }

  $device = Get-AuthDevice $Req
  if (-not $device) { return (New-JsonResponse 401 @{ ok = $false; error = 'unauthorized' }) }
  Update-DeviceSeen $device

  if ($path -eq '/api/status' -and $method -eq 'GET') {
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; name = $BridgeName; version = $BridgeVersion; adapter = (Get-AdapterInfo); device = [ordered]@{ id = $device.id; name = $device.name } }))
  }
  if ($path -eq '/api/jobs' -and $method -eq 'POST') { return (Invoke-CreateJob $Req $device) }
  if ($path -eq '/api/jobs' -and $method -eq 'GET') {
    $list = New-Object System.Collections.ArrayList
    $recent = Get-RecentJobs 100
    foreach ($j in $recent) { if ($j -and $j.deviceId -eq $device.id) { [void]$list.Add((Get-PublicJob $j)) } }
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; jobs = $list.ToArray() }))
  }
  if ($path -match '^/api/jobs/([^/]+)$' -and $method -eq 'GET') {
    $job = Read-Job $Matches[1]
    if (-not $job) { return (New-JsonResponse 404 @{ ok = $false; error = 'not-found' }) }
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; job = (Get-PublicJob $job) }))
  }
  if ($path -eq '/api/backup' -and $method -eq 'POST') { return (Invoke-Backup $Req $device) }
  if ($path -eq '/api/customers' -and $method -eq 'GET') {
    if (-not $AdapterImpl.Customers) { return (New-JsonResponse 501 @{ ok = $false; error = 'not-supported' }) }
    $list = New-Object System.Collections.ArrayList
    foreach ($c in (& $AdapterImpl.Customers $AdapterConfig)) { if ($c) { [void]$list.Add($c) } }
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; customers = $list.ToArray() }))
  }
  return (New-JsonResponse 404 @{ ok = $false; error = 'not-found' })
}

# ---------- API του πίνακα ελέγχου (μόνο από αυτόν τον υπολογιστή) ----------

function Get-LocalJobView($Job) {
  $v = Get-PublicJob $Job
  $p = $Job.payload
  $v['deviceName'] = $Job.deviceName
  $v['attempts'] = $Job.attempts
  $v['customer'] = ''; $v['totalCents'] = 0; $v['currency'] = ''; $v['reference'] = ''
  if ($p) {
    if ($p.customer) { $v['customer'] = [string]$p.customer.name }
    if ($p.totals) { $v['totalCents'] = Get-Cents $p.totals.grossCents }
    $v['currency'] = [string]$p.currency
    $v['reference'] = [string]$p.reference
  }
  return $v
}

function Invoke-LocalApi($Req) {
  $path = $Req.Path
  $method = $Req.Method
  if ($path -eq '/api/local/status' -and $method -eq 'GET') {
    $pair = $null
    if (Test-PairingOpen) {
      $pair = [ordered]@{ code = $script:Pairing.code; secondsLeft = [int](($script:Pairing.expires - [DateTime]::UtcNow).TotalSeconds) }
    }
    $devs = New-Object System.Collections.ArrayList
    foreach ($d in $script:Devices) { [void]$devs.Add([ordered]@{ id = $d.id; name = $d.name; pairedAt = $d.pairedAt; lastSeen = $d.lastSeen }) }
    $jobs = New-Object System.Collections.ArrayList
    $recent = Get-RecentJobs 40
    foreach ($j in $recent) { if ($j) { [void]$jobs.Add((Get-LocalJobView $j)) } }
    return (New-JsonResponse 200 ([ordered]@{
      ok = $true; name = $BridgeName; version = $BridgeVersion; adapter = (Get-AdapterInfo)
      urls = (Get-LanUrls); appServed = [bool]$AppRoot; loopbackOnly = $LoopbackOnly
      pairing = $pair; devices = $devs.ToArray(); jobs = $jobs.ToArray(); dataDir = $DataRoot
    }))
  }
  if ($path -eq '/api/local/pairing' -and $method -eq 'POST') {
    Open-Pairing
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; code = $script:Pairing.code }))
  }
  if ($path -match '^/api/local/devices/([A-Za-z0-9]+)/revoke$' -and $method -eq 'POST') {
    $id = $Matches[1]
    $dev = $null
    foreach ($d in $script:Devices) { if ($d.id -eq $id) { $dev = $d } }
    if (-not $dev) { return (New-JsonResponse 404 @{ ok = $false; error = 'not-found' }) }
    $script:Devices.Remove($dev)
    Save-Devices
    Write-Log "Αφαιρέθηκε η συσκευή $($dev.name)." 'warn'
    return (New-JsonResponse 200 @{ ok = $true })
  }
  if ($path -match '^/api/local/jobs/([A-Za-z0-9_-]+)/(retry|resolve)$' -and $method -eq 'POST') {
    $id = $Matches[1]
    $action = $Matches[2]
    $job = Read-Job $id
    if (-not $job) { return (New-JsonResponse 404 @{ ok = $false; error = 'not-found' }) }
    if ($job.status -ne 'failed' -and $job.status -ne 'waiting') { return (New-JsonResponse 409 @{ ok = $false; error = 'not-pending' }) }
    [void]$script:Waiting.Remove($id)
    if ($action -eq 'retry') {
      Write-Log "Νέα προσπάθεια έκδοσης από τον πίνακα ελέγχου: $(Get-JobSummary $job)"
      $job['needsCheck'] = $false
      Invoke-JobProcess $job
    } else {
      $b = Get-JsonBody $Req
      $job['status'] = 'done'; $job['needsCheck'] = $false; $job['error'] = $null
      $job['result'] = [ordered]@{ number = ([string]$b.number).Trim(); mark = ([string]$b.mark).Trim(); issuedAt = (Get-NowIso); manual = $true }
      Save-Job $job
      Write-Log "Σημειώθηκε χειροκίνητα ως εκδοθέν: $(Get-JobSummary $job) → $($job.result.number)" 'ok'
    }
    return (New-JsonResponse 200 ([ordered]@{ ok = $true; job = (Get-LocalJobView $job) }))
  }
  return (New-JsonResponse 404 @{ ok = $false; error = 'not-found' })
}

function Invoke-Request($Req) {
  $path = $Req.Path
  $method = $Req.Method
  if ($path -eq '/bridge' -or $path.StartsWith('/bridge/') -or $path.StartsWith('/api/local/')) {
    if (-not (Test-LocalRequest $Req)) { return (New-JsonResponse 403 @{ ok = $false; error = 'local-only' }) }
    if ($path.StartsWith('/api/local/')) { return (Invoke-LocalApi $Req) }
    if ($path -eq '/bridge') { return (New-Response 301 $null 'text/plain' @{ Location = '/bridge/' }) }
    $r = Get-StaticOrRedirect (Join-Path $BridgeDir 'ui') $path.Substring(8) $path
    if ($r) { return $r }
    return (New-Response 404 'Not found')
  }
  if ($path.StartsWith('/api/')) {
    $cors = Get-CorsHeaders
    if ($method -eq 'OPTIONS') { return (New-Response 204 $null 'text/plain' $cors) }
    $resp = Invoke-Api $Req
    if ($resp -is [array]) { $resp = $resp[-1] }
    foreach ($k in $cors.Keys) { $resp.Headers[$k] = $cors[$k] }
    return $resp
  }
  if ($method -ne 'GET' -and $method -ne 'HEAD') { return (New-Response 405 'Method not allowed') }
  $r = Get-StaticOrRedirect $AppRoot $path $path
  if ($r) { return $r }
  if ($path -eq '/') { return (New-Response 200 "Secretary Bridge $BridgeVersion is running.") }
  return (New-Response 404 'Not found')
}

function Invoke-Client([System.Net.Sockets.TcpClient]$Client) {
  $req = $null
  try { $req = Read-HttpRequest $Client } catch { return }
  if (-not $req) { return }
  try {
    if ($req.Error) { $resp = New-JsonResponse $req.Error @{ ok = $false; error = 'bad-request' } }
    else {
      try { $resp = Invoke-Request $req }
      catch {
        Write-Log "Σφάλμα στο $($req.Method) $($req.Path): $($_.Exception.Message)" 'error'
        $resp = New-JsonResponse 500 @{ ok = $false; error = 'server-error' }
      }
    }
    if ($resp -is [array]) { $resp = $resp[-1] }
    Send-HttpResponse $req.Stream $resp ($req.Method -eq 'HEAD')
  } catch {}
}

function Test-ClientAlive([System.Net.Sockets.TcpClient]$Client) {
  try {
    $s = $Client.Client
    return -not ($s.Poll(0, [System.Net.Sockets.SelectMode]::SelectRead) -and $s.Available -eq 0)
  } catch { return $false }
}

# =====================================================================
# Εκκίνηση
# =====================================================================

$address = if ($LoopbackOnly) { [System.Net.IPAddress]::Loopback } else { [System.Net.IPAddress]::Any }
$listener = New-Object System.Net.Sockets.TcpListener($address, $Port)
try { $listener.Start() }
catch { throw "Η θύρα $Port χρησιμοποιείται ήδη (μήπως τρέχει ήδη η γέφυρα;). Λεπτομέρειες: $($_.Exception.Message)" }

$info = Get-AdapterInfo
Write-Host ''
Write-Host '  ==================================================' -ForegroundColor DarkGreen
Write-Host "   Γέφυρα Γραμματέα  v$BridgeVersion   ($BridgeName)" -ForegroundColor Green
Write-Host '  ==================================================' -ForegroundColor DarkGreen
Write-Host "   Πρόγραμμα τιμολόγησης:  $($info.label)"
if ($info.message) { Write-Host "   $($info.message)" -ForegroundColor $(if ($info.test -or -not $info.ready) { 'Yellow' } else { 'Gray' }) }
if ($AppRoot) {
  Write-Host '   Άνοιξε στο κινητό (ίδιο Wi-Fi):'
  foreach ($u in (Get-LanUrls)) { Write-Host "      $u" -ForegroundColor Cyan }
} else { Write-Host '   (Η εφαρμογή δεν σερβίρεται από εδώ: appDir κενό.)' }
Write-Host "   Πίνακας ελέγχου (μόνο από αυτόν τον υπολογιστή): http://localhost:$Port/bridge/"
Write-Host "   Δεδομένα: $DataRoot"
Write-Host '   Πάτα P για νέο κωδικό σύνδεσης κινητού · Ctrl+C για τερματισμό'
Write-Host ''
Write-Log "Η γέφυρα ξεκίνησε (θύρα $Port, adapter $AdapterName)." 'ok'

if ($script:Devices.Count -eq 0) {
  Open-Pairing
  $openDash = [bool](Get-Cfg $Config 'openDashboardOnStart' $true)
  if ($openDash -and -not $NoBrowser) { try { Start-Process "http://localhost:$Port/bridge/" } catch {} }
}

$canReadKeys = $true
try { [void][Console]::KeyAvailable } catch { $canReadKeys = $false }

$clients = New-Object System.Collections.ArrayList
$lastTick = [DateTime]::UtcNow
try {
  while ($true) {
    while ($listener.Pending()) { [void]$clients.Add(@{ Client = $listener.AcceptTcpClient(); Since = [DateTime]::UtcNow }) }
    $busy = $false
    foreach ($c in @($clients)) {
      $tc = $c.Client
      $ready = $false
      try { $ready = $tc.Available -gt 0 } catch { $ready = $false }
      if ($ready) {
        $busy = $true
        $clients.Remove($c)
        try { Invoke-Client $tc } finally { try { $tc.Close() } catch {} }
      } elseif (([DateTime]::UtcNow - $c.Since).TotalSeconds -gt 15 -or -not (Test-ClientAlive $tc)) {
        $clients.Remove($c)
        try { $tc.Close() } catch {}
      }
    }
    if ($canReadKeys) {
      try {
        while ([Console]::KeyAvailable) {
          $k = [Console]::ReadKey($true)
          if (@('p', 'P', 'π', 'Π') -ccontains [string]$k.KeyChar) { Open-Pairing }
        }
      } catch { $canReadKeys = $false }
    }
    if (([DateTime]::UtcNow - $lastTick).TotalSeconds -ge 2) {
      $lastTick = [DateTime]::UtcNow
      try { Invoke-Tick } catch { Write-Log "Σφάλμα: $($_.Exception.Message)" 'error' }
    }
    if (-not $busy) { Start-Sleep -Milliseconds 20 }
  }
} finally {
  $listener.Stop()
  foreach ($c in $clients) { try { $c.Client.Close() } catch {} }
  Write-Log 'Η γέφυρα σταμάτησε.'
}
