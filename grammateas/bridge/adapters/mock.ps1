# =====================================================================
# Adapter «mock»: δοκιμαστικό πρόγραμμα τιμολόγησης
# =====================================================================
# Κάνει πως είναι το πρόγραμμα τιμολόγησης: δίνει αύξοντα αριθμό ανά σειρά (π.χ. «ΤΠΥ 15»)
# και ψεύτικο ΜΑΡΚ (TEST-...), ώστε να δοκιμάσετε όλη τη ροή κινητό → γέφυρα → πρόγραμμα
# χωρίς να εκδοθεί πραγματικό παραστατικό. Τα «τιμολόγια» γράφονται στο data\mock-ledger.json.
#
# Ρυθμίσεις (config.json → "mock"):
#   series   η σειρά παραστατικών αν το κινητό δεν στείλει δική του (προεπιλογή «ΤΠΥ»)

function Read-MockLedger {
  $p = Join-Path $DataRoot 'mock-ledger.json'
  $l = $null
  if (Test-Path -LiteralPath $p) { $l = Read-JsonFile $p }
  if (-not ($l -is [System.Collections.IDictionary])) { $l = [ordered]@{} }
  if (-not ($l['counters'] -is [System.Collections.IDictionary])) { $l['counters'] = [ordered]@{} }
  if ($null -eq $l['invoices']) { $l['invoices'] = @() }
  return $l
}

function Get-MockCustomers {
  $p = Join-Path $DataRoot 'mock-customers.json'
  if (-not (Test-Path -LiteralPath $p)) {
    # Φανταστικοί πελάτες για δοκιμές (τα ΑΦΜ είναι ψεύτικα).
    Write-JsonFile $p ([ordered]@{ customers = @(
      [ordered]@{ code = 'Π001'; name = 'Γιάννης Παπαδόπουλος'; company = 'Παπαδόπουλος Κατασκευές'; taxId = '123456789'; taxOffice = 'Α΄ Αθηνών'; address = 'Ερμού 10, Αθήνα'; email = 'giannis@example.com'; phone = '6900000001' },
      [ordered]@{ code = 'Π002'; name = 'Μαρία Κωνσταντίνου'; company = 'Καφέ Λωτός'; taxId = '987654321'; taxOffice = 'Δ΄ Θεσσαλονίκης'; address = 'Τσιμισκή 40, Θεσσαλονίκη'; email = 'maria@example.com'; phone = '6900000002' },
      [ordered]@{ code = 'Π003'; name = 'Νίκος Αλεξίου'; company = ''; taxId = '111111111'; taxOffice = 'Πατρών'; address = 'Κορίνθου 5, Πάτρα'; email = ''; phone = '6900000003' }
    ) })
  }
  $data = Read-JsonFile $p
  if (-not $data -or -not $data.customers) { return , @() }
  return , @($data.customers)
}

@{
  Name = 'mock'

  Describe = {
    param($cfg)
    @{
      label = 'Δοκιμαστικό πρόγραμμα (mock)'
      ready = $true
      test = $true
      message = 'Δοκιμαστική λειτουργία: δεν εκδίδονται πραγματικά παραστατικά. Για το πραγματικό πρόγραμμα αλλάξτε το "adapter" στο config.json.'
      capabilities = @('issueInvoice', 'customers')
    }
  }

  IssueInvoice = {
    param($job, $cfg)
    $problems = Test-InvoicePayload $job.payload
    if ($problems.Count -gt 0) { return @{ status = 'failed'; error = ($problems -join ' ') } }

    $series = ([string]$job.payload.series).Trim()
    if (-not $series) { $series = [string](Get-Cfg $cfg 'series' 'ΤΠΥ') }
    $ledger = Read-MockLedger
    $n = [int]$ledger.counters[$series] + 1
    $ledger.counters[$series] = $n
    $number = "$series $n"
    $mark = 'TEST-' + (Get-Random -Minimum 100000000 -Maximum 999999999)
    $issuedAt = Get-NowIso
    $record = [ordered]@{
      number = $number; mark = $mark; issuedAt = $issuedAt; jobId = $job.id
      customer = [string]$job.payload.customer.name; taxId = [string]$job.payload.customer.taxId
      grossCents = (Get-Cents $job.payload.totals.grossCents)
    }
    $ledger['invoices'] = @($ledger.invoices) + @($record)
    Write-JsonFile (Join-Path $DataRoot 'mock-ledger.json') $ledger
    return @{ status = 'done'; result = [ordered]@{ number = $number; series = $series; mark = $mark; issuedAt = $issuedAt; test = $true } }
  }

  CheckJob = { param($job, $cfg) $null }

  Customers = { param($cfg) Get-MockCustomers }
}
