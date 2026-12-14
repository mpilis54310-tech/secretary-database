# Δοκιμές της γέφυρας: ξεκινά τη γέφυρα σε δοκιμαστικές θύρες, με προσωρινό φάκελο δεδομένων,
# και ελέγχει σύνδεση κινητού, έκδοση τιμολογίων, ασφάλεια και τους adapters mock / folder.
# Εκτέλεση:  powershell -NoProfile -ExecutionPolicy Bypass -File bridge\tests\run-tests.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$BridgeDir = Split-Path -Parent $PSScriptRoot
$Utf8 = New-Object System.Text.UTF8Encoding $false
$TmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('secretary-bridge-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $TmpRoot -Force | Out-Null

$script:Pass = 0
$script:Fail = 0
function Assert-True($Condition, [string]$Name) {
  if ($Condition) { $script:Pass++; Write-Host "  ok    $Name" -ForegroundColor Green }
  else { $script:Fail++; Write-Host "  FAIL  $Name" -ForegroundColor Red }
}
function Assert-Equal($Actual, $Expected, [string]$Name) {
  $ok = ([string]$Actual) -ceq ([string]$Expected)
  if (-not $ok) { $Name = "$Name  (περίμενα '$Expected', ήρθε '$Actual')" }
  Assert-True $ok $Name
}

$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(30)
function Invoke-Http([string]$Method, [string]$Url, $Body = $null, [hashtable]$Headers = @{}) {
  $msg = New-Object System.Net.Http.HttpRequestMessage -ArgumentList ([System.Net.Http.HttpMethod]::new($Method)), $Url
  foreach ($k in $Headers.Keys) {
    if ($k -eq 'Host') { $msg.Headers.Host = $Headers[$k] } else { [void]$msg.Headers.TryAddWithoutValidation($k, [string]$Headers[$k]) }
  }
  if ($null -ne $Body) {
    $text = if ($Body -is [string]) { $Body } else { ConvertTo-Json -InputObject $Body -Depth 20 -Compress }
    $msg.Content = New-Object System.Net.Http.StringContent -ArgumentList $text, $Utf8, 'application/json'
  }
  $resp = $http.SendAsync($msg).GetAwaiter().GetResult()
  $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
  $text = $Utf8.GetString($bytes)
  $json = $null
  try { $json = $text | ConvertFrom-Json } catch {}
  $hdrs = @{}
  foreach ($h in $resp.Headers) { $hdrs[$h.Key] = ($h.Value -join ',') }
  foreach ($h in $resp.Content.Headers) { $hdrs[$h.Key] = ($h.Value -join ',') }
  return @{ Status = [int]$resp.StatusCode; Text = $text; Json = $json; Headers = $hdrs }
}

# Ακατέργαστο αίτημα HTTP, για να μη «διορθώσει» ο client διαδρομές με ../
function Invoke-RawHttp([int]$Port, [string]$Request) {
  $tcp = New-Object System.Net.Sockets.TcpClient('127.0.0.1', $Port)
  try {
    $s = $tcp.GetStream()
    $b = [System.Text.Encoding]::ASCII.GetBytes($Request)
    $s.Write($b, 0, $b.Length)
    $reader = New-Object System.IO.StreamReader($s)
    return $reader.ReadLine()
  } finally { $tcp.Close() }
}

$procs = New-Object System.Collections.ArrayList
function Start-TestBridge([string]$Name, [int]$Port, [hashtable]$Config) {
  $dir = Join-Path $TmpRoot $Name
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  $Config['dataDir'] = (Join-Path $dir 'data')
  $Config['appDir'] = (Join-Path (Split-Path -Parent $BridgeDir) 'app\www')
  $cfgFile = Join-Path $dir 'config.json'
  [System.IO.File]::WriteAllText($cfgFile, (ConvertTo-Json -InputObject $Config -Depth 10), $Utf8)
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + (Join-Path $BridgeDir 'bridge.ps1') + '"'),
    '-ConfigPath', ('"' + $cfgFile + '"'), '-Port', $Port, '-Listen', '127.0.0.1', '-NoBrowser')
  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $dir 'stdout.txt') -RedirectStandardError (Join-Path $dir 'stderr.txt')
  [void]$procs.Add($p)
  $deadline = (Get-Date).AddSeconds(25)
  while ((Get-Date) -lt $deadline) {
    if ($p.HasExited) { break }
    try { $r = Invoke-Http GET "http://127.0.0.1:$Port/api/ping"; if ($r.Status -eq 200) { return $dir } } catch {}
    Start-Sleep -Milliseconds 300
  }
  $err = ''
  foreach ($f in @('stderr.txt', 'stdout.txt')) { $fp = Join-Path $dir $f; if (Test-Path $fp) { $err += [System.IO.File]::ReadAllText($fp) } }
  throw "Η γέφυρα '$Name' δεν ξεκίνησε στη θύρα $Port.`n$err"
}

function Get-PairToken([int]$Port, [string]$DeviceName) {
  $base = "http://127.0.0.1:$Port"
  $st = Invoke-Http GET "$base/api/local/status"
  if (-not $st.Json.pairing) { [void](Invoke-Http POST "$base/api/local/pairing" @{} @{ Origin = $base }); $st = Invoke-Http GET "$base/api/local/status" }
  $r = Invoke-Http POST "$base/api/pair" @{ code = $st.Json.pairing.code; deviceName = $DeviceName }
  return $r.Json
}

# Ένα τιμολόγιο όπως το φτιάχνει το κινητό (2 γραμμές, ΦΠΑ 24%, τιμές χωρίς ΦΠΑ).
function New-TestInvoice([string]$Name = 'Γιάννης Παπαδόπουλος') {
  return [ordered]@{
    reference = 'INV-2026-0007'; series = ''; date = '2026-12-14'; dueDate = '2026-12-28'; currency = 'EUR'; pricesIncludeVat = $false
    customer = [ordered]@{ name = $Name; company = 'Παπαδόπουλος Κατασκευές'; taxId = '123456789'; taxOffice = 'Α΄ Αθηνών'; address = "Ερμού 10`nΑθήνα"; email = ''; phone = '6900000001' }
    lines = @(
      [ordered]@{ description = 'Σχεδιασμός ιστοσελίδας'; quantity = 1; unitPriceCents = 40000; vatRate = 24; netCents = 40000; vatCents = 9600; grossCents = 49600 },
      [ordered]@{ description = 'Φιλοξενία; 1 έτος'; quantity = 2; unitPriceCents = 5000; vatRate = 24; netCents = 10000; vatCents = 2400; grossCents = 12400 }
    )
    totals = [ordered]@{ netCents = 50000; vatCents = 12000; grossCents = 62000 }
    notes = 'Ευχαριστούμε!'; issuer = [ordered]@{ name = 'Δοκιμή'; taxId = '' }
  }
}

function New-JobId { return [guid]::NewGuid().ToString() }

try {
  # ------------------------------------------------------------------
  Write-Host "`nΑρχεία PowerShell με ελληνικά έχουν BOM (αλλιώς το PowerShell 5.1 τα διαβάζει λάθος)" -ForegroundColor Cyan
  foreach ($f in Get-ChildItem -LiteralPath $BridgeDir -Filter '*.ps1' -Recurse -File) {
    $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
    $nonAscii = $false
    foreach ($b in $bytes) { if ($b -gt 127) { $nonAscii = $true; break } }
    $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
    Assert-True ((-not $nonAscii) -or $bom) "BOM: $($f.Name)"
  }

  # ------------------------------------------------------------------
  Write-Host "`nΓέφυρα με τον δοκιμαστικό adapter (mock)" -ForegroundColor Cyan
  $P = 18787
  $base = "http://127.0.0.1:$P"
  [void](Start-TestBridge 'mock' $P @{ adapter = 'mock'; mock = @{ series = 'ΤΠΥ' } })

  $r = Invoke-Http GET "$base/api/ping"
  Assert-Equal $r.Json.app 'secretary-bridge' 'ping απαντά'
  Assert-True ($r.Json.pairing -eq $true) 'χωρίς κινητά, η σύνδεση ανοίγει μόνη της'
  Assert-Equal $r.Headers['Access-Control-Allow-Origin'] '*' 'CORS για το API'

  $r = Invoke-Http OPTIONS "$base/api/jobs" $null @{ Origin = 'https://example.github.io'; 'Access-Control-Request-Method' = 'POST' }
  Assert-Equal $r.Status 204 'preflight OPTIONS'

  $st = Invoke-Http GET "$base/api/local/status"
  Assert-Equal $st.Status 200 'πίνακας ελέγχου από τον ίδιο υπολογιστή'
  Assert-True ($st.Json.pairing.code -match '^\d{6}$') 'εξαψήφιος κωδικός σύνδεσης'
  $code = $st.Json.pairing.code

  Assert-Equal (Invoke-Http GET "$base/api/local/status" $null @{ Host = 'evil.example' }).Status 403 'ξένο Host (DNS rebinding) απορρίπτεται'
  Assert-Equal (Invoke-Http GET "$base/api/local/status" $null @{ Origin = 'https://evil.example' }).Status 403 'ξένη ιστοσελίδα δεν διαβάζει τον κωδικό'
  Assert-Equal (Invoke-Http GET "$base/api/local/status" $null @{ 'Sec-Fetch-Site' = 'cross-site' }).Status 403 'cross-site αίτημα απορρίπτεται'
  Assert-Equal (Invoke-Http GET "$base/api/local/status" $null @{ 'X-Forwarded-For' = '100.64.0.7' }).Status 403 'αίτημα μέσω proxy (π.χ. tailscale serve) δεν είναι τοπικό'
  Assert-Equal (Invoke-Http GET "$base/bridge/" $null @{ 'Tailscale-User-Login' = 'someone@example.com' }).Status 403 'ο πίνακας δεν ανοίγει μέσω Tailscale'
  Assert-Equal (Invoke-Http GET "$base/bridge/").Status 200 'σελίδα πίνακα ελέγχου'

  $wrong = if ($code -eq '000000') { '111111' } else { '000000' }
  $r = Invoke-Http POST "$base/api/pair" @{ code = $wrong; deviceName = 'Κλέφτης' }
  Assert-Equal $r.Json.error 'bad-code' 'λάθος κωδικός απορρίπτεται'
  $r = Invoke-Http POST "$base/api/pair" @{ code = "$($code.Substring(0,3)) $($code.Substring(3))"; deviceName = 'Κινητό Γιάννη' }
  Assert-Equal $r.Status 200 'σωστός κωδικός (και με κενό στη μέση)'
  $token = $r.Json.token
  $deviceId = $r.Json.deviceId
  Assert-True ($token.Length -eq 64) 'κλειδί 256 bit'
  Assert-True ((Invoke-Http GET "$base/api/ping").Json.pairing -eq $false) 'μετά τη σύνδεση ο κωδικός κλείνει'
  $r = Invoke-Http POST "$base/api/pair" @{ code = $code; deviceName = 'Δεύτερη φορά' }
  Assert-Equal $r.Json.error 'pairing-closed' 'ο ίδιος κωδικός δεν ξαναπιάνει'

  $auth = @{ Authorization = "Bearer $token" }
  Assert-Equal (Invoke-Http GET "$base/api/status").Status 401 'χωρίς κλειδί: 401'
  Assert-Equal (Invoke-Http GET "$base/api/status" $null @{ Authorization = 'Bearer 1234' }).Status 401 'λάθος κλειδί: 401'
  $r = Invoke-Http GET "$base/api/status" $null $auth
  Assert-Equal $r.Json.adapter.name 'mock' 'status με κλειδί'
  Assert-True ($r.Json.adapter.test -eq $true) 'ο mock δηλώνει ότι είναι δοκιμή'

  $id1 = New-JobId
  $r = Invoke-Http POST "$base/api/jobs" @{ id = $id1; type = 'issueInvoice'; payload = (New-TestInvoice) } $auth
  Assert-Equal $r.Status 201 'νέο αίτημα έκδοσης'
  Assert-Equal $r.Json.job.status 'done' 'ο mock το εκδίδει αμέσως'
  Assert-Equal $r.Json.job.result.number 'ΤΠΥ 1' 'πρώτος αριθμός ΤΠΥ 1'
  Assert-True ($r.Json.job.result.mark -like 'TEST-*') 'ψεύτικο ΜΑΡΚ με TEST-'
  $r = Invoke-Http POST "$base/api/jobs" @{ id = $id1; type = 'issueInvoice'; payload = (New-TestInvoice) } $auth
  Assert-Equal $r.Status 200 'ίδιο αίτημα ξανά: 200, όχι νέο'
  Assert-Equal $r.Json.job.result.number 'ΤΠΥ 1' 'ίδιο αίτημα ξανά: ίδιος αριθμός (όχι διπλό τιμολόγιο)'
  $r = Invoke-Http POST "$base/api/jobs" @{ id = (New-JobId); type = 'issueInvoice'; payload = (New-TestInvoice 'Μαρία') } $auth
  Assert-Equal $r.Json.job.result.number 'ΤΠΥ 2' 'δεύτερο τιμολόγιο ΤΠΥ 2'
  $r = Invoke-Http GET "$base/api/jobs/$id1" $null $auth
  Assert-Equal $r.Json.job.status 'done' 'ανάκτηση κατάστασης αιτήματος'

  $bad = New-TestInvoice; $bad.lines = @()
  $r = Invoke-Http POST "$base/api/jobs" @{ id = (New-JobId); type = 'issueInvoice'; payload = $bad } $auth
  Assert-Equal $r.Json.job.status 'failed' 'τιμολόγιο χωρίς γραμμές απορρίπτεται'
  Assert-True ($r.Json.job.needsCheck -eq $false) 'απόρριψη ελέγχου ≠ «χρειάζεται έλεγχο»'
  $bad = New-TestInvoice; $bad.totals.grossCents = 1
  Assert-Equal (Invoke-Http POST "$base/api/jobs" @{ id = (New-JobId); type = 'issueInvoice'; payload = $bad } $auth).Json.job.status 'failed' 'λάθος σύνολα απορρίπτονται'
  $bad = New-TestInvoice; $bad.lines[0].quantity = 'πολλά'
  Assert-Equal (Invoke-Http POST "$base/api/jobs" @{ id = (New-JobId); type = 'issueInvoice'; payload = $bad } $auth).Json.job.status 'failed' 'μη αριθμητική ποσότητα απορρίπτεται'
  # Διόρθωση και νέα αποστολή από το κινητό: το παλιό αίτημα ακυρώνεται, δεν βγαίνει διπλό.
  $bad = New-TestInvoice; $bad.customer.name = ''
  $idA = New-JobId
  Assert-Equal (Invoke-Http POST "$base/api/jobs" @{ id = $idA; type = 'issueInvoice'; payload = $bad } $auth).Json.job.status 'failed' 'τιμολόγιο χωρίς πελάτη απορρίπτεται'
  $idB = New-JobId
  $r = Invoke-Http POST "$base/api/jobs" @{ id = $idB; type = 'issueInvoice'; payload = (New-TestInvoice); supersedes = $idA } $auth
  Assert-Equal $r.Json.job.result.number 'ΤΠΥ 3' 'διορθωμένο τιμολόγιο εκδίδεται (ΤΠΥ 3)'
  Assert-Equal (Invoke-Http GET "$base/api/jobs/$idA" $null $auth).Json.job.status 'cancelled' 'το παλιό αίτημα ακυρώθηκε'
  Assert-Equal (Invoke-Http POST "$base/api/local/jobs/$idA/retry" @{} @{ Origin = $base }).Status 409 'ακυρωμένο αίτημα δεν ξαναστέλνεται από τον πίνακα'
  $r = Invoke-Http POST "$base/api/jobs" @{ id = (New-JobId); type = 'issueInvoice'; payload = (New-TestInvoice); supersedes = $idB } $auth
  Assert-Equal $r.Status 409 'δεν αντικαθίσταται τιμολόγιο που ήδη εκδόθηκε'
  Assert-Equal $r.Json.job.result.number 'ΤΠΥ 3' '…και το κινητό μαθαίνει τον αριθμό του'
  $idC = New-JobId
  $jobFile = Join-Path $TmpRoot "mock\data\jobs\$idC.json"
  [System.IO.File]::WriteAllText($jobFile, (ConvertTo-Json -InputObject ([ordered]@{ id = $idC; type = 'issueInvoice'; status = 'failed'; needsCheck = $true; error = 'άγνωστο'; createdAt = '2026-12-14T08:00:00Z'; updatedAt = '2026-12-14T08:00:00Z'; payload = (New-TestInvoice) }) -Depth 10), $Utf8)
  $r = Invoke-Http POST "$base/api/jobs" @{ id = (New-JobId); type = 'issueInvoice'; payload = (New-TestInvoice); supersedes = $idC } $auth
  Assert-Equal $r.Json.error 'previous-needs-check' 'άγνωστη κατάσταση: πρώτα έλεγχος στο πρόγραμμα, όχι νέα έκδοση'
  Assert-Equal (Invoke-Http POST "$base/api/jobs" @{ id = '../../x'; type = 'issueInvoice'; payload = (New-TestInvoice) } $auth).Status 400 'μη έγκυρος αριθμός αιτήματος'
  Assert-Equal (Invoke-Http POST "$base/api/jobs" 'όχι json' $auth).Status 400 'χαλασμένο JSON'

  $r = Invoke-Http GET "$base/api/customers" $null $auth
  Assert-True ($r.Json.customers.Count -ge 3) 'πελάτες από το πρόγραμμα'
  Assert-Equal $r.Json.customers[0].taxId '123456789' 'πελάτης με ΑΦΜ'

  Assert-Equal (Invoke-Http POST "$base/api/backup" '{"hello":1}' $auth).Status 400 'μόνο αντίγραφα του Γραμματέα'
  $r = Invoke-Http POST "$base/api/backup" '{"app":"secretary","version":1,"data":{"contacts":[{"id":"c1","name":"Γιάννης"}]}}' $auth
  Assert-Equal $r.Status 200 'αντίγραφο ασφαλείας'
  $saved = Join-Path $TmpRoot "mock\data\backups\$($r.Json.file)"
  Assert-True ((Test-Path $saved) -and ([System.IO.File]::ReadAllText($saved, $Utf8) -like '*Γιάννης*')) 'το αντίγραφο γράφτηκε σωστά (UTF-8)'

  $r = Invoke-Http GET "$base/"
  Assert-True ($r.Status -eq 200 -and $r.Text -like '*<title>*') 'σερβίρει την εφαρμογή'
  Assert-Equal (Invoke-Http GET "$base/js/app.js").Headers['Content-Type'] 'text/javascript; charset=utf-8' 'σωστός τύπος για JS modules'
  $line = Invoke-RawHttp $P "GET /..%5c..%5cbridge%5cbridge.ps1 HTTP/1.1`r`nHost: 127.0.0.1:$P`r`n`r`n"
  Assert-True ($line -like '* 404 *') "δεν βγαίνει έξω από τον φάκελο της εφαρμογής ($line)"
  $line = Invoke-RawHttp $P "GET /../data/devices.json HTTP/1.1`r`nHost: 127.0.0.1:$P`r`n`r`n"
  Assert-True ($line -like '* 404 *') "δεν δίνει τα κλειδιά των συσκευών ($line)"
  $line = Invoke-RawHttp $P "GET /tests HTTP/1.1`r`nHost: 127.0.0.1:$P`r`n`r`n"
  Assert-True ($line -like '* 301 *') 'φάκελος χωρίς / → ανακατεύθυνση'

  # 5 λάθος προσπάθειες κλείνουν τη σύνδεση νέου κινητού
  [void](Invoke-Http POST "$base/api/local/pairing" @{} @{ Origin = $base })
  $newCode = (Invoke-Http GET "$base/api/local/status").Json.pairing.code
  Assert-Equal (Invoke-Http POST "$base/api/local/pairing" @{} @{ Origin = 'https://evil.example' }).Status 403 'ξένη σελίδα δεν ανοίγει σύνδεση'
  $wrong = if ($newCode -eq '000000') { '111111' } else { '000000' }
  $last = $null
  for ($i = 0; $i -lt 5; $i++) { $last = Invoke-Http POST "$base/api/pair" @{ code = $wrong } }
  Assert-Equal $last.Json.error 'pairing-closed' '5 λάθη κλείνουν τη σύνδεση'
  Assert-Equal (Invoke-Http POST "$base/api/pair" @{ code = $newCode }).Json.error 'pairing-closed' 'μετά από 5 λάθη ούτε ο σωστός κωδικός περνά'

  $r = Invoke-Http POST "$base/api/local/devices/$deviceId/revoke" @{} @{ Origin = $base }
  Assert-Equal $r.Status 200 'αποσύνδεση κινητού από τον πίνακα'
  Assert-Equal (Invoke-Http GET "$base/api/status" $null $auth).Status 401 'το παλιό κλειδί δεν δουλεύει πια'

  # ------------------------------------------------------------------
  Write-Host "`nΓέφυρα με τον adapter φακέλου (XML + αρχείο απάντησης)" -ForegroundColor Cyan
  $P2 = 18788
  $base2 = "http://127.0.0.1:$P2"
  $export = Join-Path $TmpRoot 'exchange\out'
  $results = Join-Path $TmpRoot 'exchange\results'
  [void](Start-TestBridge 'folder' $P2 @{ adapter = 'folder'; folder = @{ exportDir = $export; resultDir = $results; format = 'xml' } })
  $pair = Get-PairToken $P2 'Κινητό'
  $auth2 = @{ Authorization = "Bearer $($pair.token)" }
  $id = New-JobId
  $r = Invoke-Http POST "$base2/api/jobs" @{ id = $id; type = 'issueInvoice'; payload = (New-TestInvoice) } $auth2
  Assert-Equal $r.Json.job.status 'waiting' 'περιμένει απάντηση από το πρόγραμμα'
  $xmlFile = Join-Path $export "invoice-$id.xml"
  Assert-True (Test-Path $xmlFile) 'γράφτηκε το XML στο exportDir'
  [xml]$x = [System.IO.File]::ReadAllText($xmlFile, $Utf8)
  Assert-Equal $x.invoice.customer.name 'Γιάννης Παπαδόπουλος' 'XML: όνομα πελάτη'
  Assert-Equal $x.invoice.customer.taxId '123456789' 'XML: ΑΦΜ'
  Assert-Equal $x.invoice.totals.gross '620.00' 'XML: σύνολο με τελεία'
  Assert-Equal $x.invoice.lines.line[1].quantity '2' 'XML: ποσότητα'
  [System.IO.File]::WriteAllText((Join-Path $results "$id.json"), '{"number":"Α 77","mark":"400001234567890"}', $Utf8)
  $done = $null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    $done = (Invoke-Http GET "$base2/api/jobs/$id" $null $auth2).Json.job
    if ($done.status -ne 'waiting') { break }
  }
  Assert-Equal $done.status 'done' 'διάβασε την απάντηση του προγράμματος'
  Assert-Equal $done.result.number 'Α 77' 'επίσημος αριθμός από το πρόγραμμα'
  Assert-Equal $done.result.mark '400001234567890' 'ΜΑΡΚ από το πρόγραμμα'
  Assert-True (Test-Path (Join-Path $results "processed\$id.json")) 'η απάντηση μεταφέρθηκε στο processed'

  $id = New-JobId
  [void](Invoke-Http POST "$base2/api/jobs" @{ id = $id; type = 'issueInvoice'; payload = (New-TestInvoice) } $auth2)
  [System.IO.File]::WriteAllText((Join-Path $results "$id.json"), '{"error":"Λάθος ΑΦΜ πελάτη"}', $Utf8)
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    $done = (Invoke-Http GET "$base2/api/jobs/$id" $null $auth2).Json.job
    if ($done.status -ne 'waiting') { break }
  }
  Assert-Equal $done.status 'failed' 'απόρριψη από το πρόγραμμα'
  Assert-Equal $done.error 'Λάθος ΑΦΜ πελάτη' 'το μήνυμα του προγράμματος φτάνει στο κινητό'

  # ------------------------------------------------------------------
  Write-Host "`nΓέφυρα με τον adapter φακέλου (CSV για ελληνικό Excel, χωρίς απάντηση)" -ForegroundColor Cyan
  $P3 = 18789
  $base3 = "http://127.0.0.1:$P3"
  $export3 = Join-Path $TmpRoot 'exchange\csv'
  [void](Start-TestBridge 'csv' $P3 @{ adapter = 'folder'; folder = @{ exportDir = $export3; format = 'csv'; encoding = 'utf-8-bom'; csvSeparator = ';'; csvDecimal = ',' } })
  $pair = Get-PairToken $P3 'Κινητό'
  $id = New-JobId
  $r = Invoke-Http POST "$base3/api/jobs" @{ id = $id; type = 'issueInvoice'; payload = (New-TestInvoice) } @{ Authorization = "Bearer $($pair.token)" }
  Assert-Equal $r.Json.job.status 'done' 'χωρίς resultDir: παραδόθηκε'
  $csvBytes = [System.IO.File]::ReadAllBytes((Join-Path $export3 "invoice-$id.csv"))
  Assert-True ($csvBytes[0] -eq 0xEF -and $csvBytes[1] -eq 0xBB) 'CSV με BOM για το Excel'
  $csvLines = $Utf8.GetString($csvBytes, 3, $csvBytes.Length - 3).Split([string[]]@("`r`n"), [StringSplitOptions]::None)
  Assert-True ($csvLines[0] -like 'jobId;reference;*') 'CSV: επικεφαλίδες με ;'
  Assert-True ($csvLines[1] -like '*;400,00;24;400,00;96,00;496,00;*') 'CSV: ποσά με κόμμα'
  Assert-True ($csvLines[2] -like '*;"Φιλοξενία; 1 έτος";*') 'CSV: κείμενο με ; μέσα σε εισαγωγικά'
  Assert-True ($csvLines[1] -like "*;`"Ερμού 10*") 'CSV: διεύθυνση με αλλαγή γραμμής σε εισαγωγικά'
}
catch {
  $script:Fail++
  Write-Host "  ΣΦΑΛΜΑ: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host $_.ScriptStackTrace -ForegroundColor DarkRed
}
finally {
  foreach ($p in $procs) { try { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } } catch {} }
  Start-Sleep -Milliseconds 300
  try { Remove-Item -LiteralPath $TmpRoot -Recurse -Force } catch {}
  $http.Dispose()
}

Write-Host ''
$color = if ($script:Fail) { 'Red' } else { 'Green' }
Write-Host ("{0} πέτυχαν, {1} απέτυχαν" -f $script:Pass, $script:Fail) -ForegroundColor $color
if ($script:Fail) { exit 1 }
