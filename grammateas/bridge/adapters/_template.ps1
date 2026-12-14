# =====================================================================
# Πρότυπο για δικό σας adapter (σύνδεση με συγκεκριμένο πρόγραμμα τιμολόγησης)
# =====================================================================
# 1. Αντιγράψτε αυτό το αρχείο, π.χ. σε adapters\myerp.ps1
# 2. Γράψτε μέσα στο IssueInvoice τη σύνδεση με το πρόγραμμά σας
# 3. Στο config.json βάλτε "adapter": "myerp" και τις ρυθμίσεις του στο "myerp": { ... }
#
# Τι λαμβάνετε — $job.payload, το τιμολόγιο όπως το στέλνει το κινητό (ποσά σε λεπτά του ευρώ):
#   reference         ο προσωρινός αριθμός στο κινητό (π.χ. INV-2026-0005)
#   series            σειρά παραστατικών (μπορεί να είναι κενή)
#   date, dueDate     YYYY-MM-DD
#   currency          π.χ. EUR
#   pricesIncludeVat  true αν οι τιμές μονάδας περιέχουν ΦΠΑ
#   customer          name, company, taxId (ΑΦΜ), taxOffice (ΔΟΥ), address, email, phone
#   lines[]           description, quantity, unitPriceCents, vatRate, netCents, vatCents, grossCents
#   totals            netCents, vatCents, grossCents
#   notes             σημειώσεις
#   issuer            name, taxId (τα στοιχεία της επιχείρησης όπως είναι στο κινητό)
#
# Τι επιστρέφετε από το IssueInvoice:
#   @{ status = 'done';    result = @{ number = 'ΤΠΥ 152'; mark = '400001234567890' } }
#   @{ status = 'waiting'; result = @{ ... } }    ← το πρόγραμμα θα απαντήσει αργότερα: δείτε CheckJob
#   @{ status = 'failed';  error = 'Λάθος ΑΦΜ πελάτη' }   ← ΜΟΝΟ όταν είστε σίγουροι ότι ΔΕΝ εκδόθηκε
# Αν πετάξετε εξαίρεση (throw), η γέφυρα το σημειώνει «χρειάζεται έλεγχο», γιατί δεν ξέρει
# αν το πρόγραμμα πρόλαβε να εκδώσει το παραστατικό. Έτσι δεν κόβεται ποτέ διπλό τιμολόγιο.
#
# Διαθέσιμα από τη γέφυρα: Write-Log, Read-JsonFile, Write-JsonFile, Get-Cfg, Resolve-ConfigPath,
# Test-InvoicePayload, Get-NowIso, Get-Num, Get-Cents, $DataRoot, $Inv (InvariantCulture).
#
# Τρόποι σύνδεσης, από τον πιο σίγουρο προς τον πιο εύθραυστο:
#   * REST API (πολλά cloud προγράμματα και πάροχοι ηλεκτρονικής τιμολόγησης):
#       $json = ConvertTo-Json -InputObject $body -Depth 10
#       $res = Invoke-RestMethod -Method Post -Uri "$($cfg.apiUrl)/invoices" `
#                -Headers @{ Authorization = "Bearer $($cfg.apiKey)" } `
#                -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json))
#   * Εισαγωγή αρχείου ή «φάκελος εισερχομένων»: δείτε adapters\folder.ps1
#   * SQL Server (εγκατεστημένα ERP): μόνο μέσα από τους πίνακες/διαδικασίες εισαγωγής που
#     προβλέπει ο κατασκευαστής — ποτέ απευθείας εγγραφή στους πίνακες παραστατικών.
#       $cn = New-Object System.Data.SqlClient.SqlConnection $cfg.connectionString
#   * Αυτοματοποίηση της οθόνης: μόνο αν δεν υπάρχει τίποτα από τα παραπάνω.

@{
  Name = 'template'

  # Μία φορά στην εκκίνηση: έλεγχος ρυθμίσεων, δημιουργία φακέλων κ.λπ.
  Init = { param($cfg) }

  # Τι δείχνει ο πίνακας ελέγχου και το κινητό για τη σύνδεση.
  Describe = {
    param($cfg)
    @{ label = 'Το πρόγραμμά μου'; ready = $false; test = $false; message = 'Ο adapter δεν έχει γραφτεί ακόμα.'; capabilities = @('issueInvoice') }
  }

  IssueInvoice = {
    param($job, $cfg)
    $problems = Test-InvoicePayload $job.payload
    if ($problems.Count -gt 0) { return @{ status = 'failed'; error = ($problems -join ' ') } }
    # Εδώ η σύνδεση με το πρόγραμμά σας.
    return @{ status = 'failed'; error = 'Ο adapter "template" δεν εκδίδει τιμολόγια. Γράψτε τη σύνδεση με το πρόγραμμά σας.' }
  }

  # Καλείται κάθε 2 δευτερόλεπτα για όσα είναι σε 'waiting'. Επιστρέψτε $null αν δεν άλλαξε κάτι.
  CheckJob = { param($job, $cfg) $null }

  # Προαιρετικό: πελάτες από το πρόγραμμα, για εισαγωγή στο κινητό.
  # Customers = { param($cfg) @( @{ name = '...'; taxId = '...'; taxOffice = '...'; address = '...'; email = '...'; phone = '...' } ) }
}
