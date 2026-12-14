<#
  Ρυθμίζει το AndroidManifest.xml της εφαρμογής, μετά το «npx cap add android».
  Μπορεί να τρέξει όσες φορές θέλεις: ό,τι υπάρχει ήδη δεν το ξαναπροσθέτει.

  Προσθέτει:
    * μικρόφωνο (RECORD_AUDIO) για τις φωνητικές εντολές
    * ειδοποιήσεις (POST_NOTIFICATIONS), ακριβή ώρα (SCHEDULE_EXACT_ALARM), επανεκκίνηση (RECEIVE_BOOT_COMPLETED)
      και δόνηση (VIBRATE) για τις «κλήσεις» του Γραμματέα
    * <queries> για την αναγνώριση φωνής και τη φωνή του κινητού (Android 11 και μετά)
    * usesCleartextTraffic: η γέφυρα στο γραφείο μιλά http στο τοπικό δίκτυο

  Χρήση:  powershell -ExecutionPolicy Bypass -File android-setup.ps1
#>
param([string]$Manifest = (Join-Path $PSScriptRoot 'android\app\src\main\AndroidManifest.xml'))

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Manifest)) { throw "Δεν βρέθηκε το $Manifest. Τρέξε πρώτα: npx cap add android" }
$Manifest = (Resolve-Path -LiteralPath $Manifest).Path

$A = 'http://schemas.android.com/apk/res/android'
$doc = New-Object System.Xml.XmlDocument
$doc.PreserveWhitespace = $true
$doc.Load($Manifest)
$root = $doc.DocumentElement
$ns = New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
$ns.AddNamespace('android', $A)
$added = New-Object System.Collections.ArrayList

function New-Element([string]$Name, [hashtable]$AndroidAttrs = @{}) {
  $el = $doc.CreateElement($Name)
  foreach ($k in $AndroidAttrs.Keys) {
    $at = $doc.CreateAttribute('android', $k, $A)
    $at.Value = $AndroidAttrs[$k]
    [void]$el.Attributes.Append($at)
  }
  return $el
}

# Βάζει το στοιχείο στο τέλος του γονέα, στη δική του γραμμή.
function Add-Child([System.Xml.XmlNode]$Parent, [System.Xml.XmlNode]$Node, [string]$Indent) {
  $last = $Parent.LastChild
  if ($last -and $last.NodeType -eq [System.Xml.XmlNodeType]::Whitespace) {
    [void]$Parent.InsertBefore($doc.CreateWhitespace("`n$Indent"), $last)
    [void]$Parent.InsertBefore($Node, $last)
  } else {
    [void]$Parent.AppendChild($doc.CreateWhitespace("`n$Indent"))
    [void]$Parent.AppendChild($Node)
    [void]$Parent.AppendChild($doc.CreateWhitespace("`n" + $Indent.Substring([Math]::Min(4, $Indent.Length))))
  }
}

foreach ($p in @('INTERNET', 'RECORD_AUDIO', 'POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM', 'RECEIVE_BOOT_COMPLETED', 'VIBRATE')) {
  $name = "android.permission.$p"
  if (-not $root.SelectSingleNode("uses-permission[@android:name='$name']", $ns)) {
    Add-Child $root (New-Element 'uses-permission' @{ name = $name }) '    '
    [void]$added.Add($p)
  }
}

$queries = $root.SelectSingleNode('queries')
if (-not $queries) {
  $queries = $doc.CreateElement('queries')
  Add-Child $root $queries '    '
}
foreach ($action in @('android.speech.RecognitionService', 'android.intent.action.TTS_SERVICE')) {
  if (-not $queries.SelectSingleNode("intent/action[@android:name='$action']", $ns)) {
    $intent = $doc.CreateElement('intent')
    Add-Child $intent (New-Element 'action' @{ name = $action }) '            '
    Add-Child $queries $intent '        '
    [void]$added.Add("queries: $action")
  }
}

$app = $root.SelectSingleNode('application')
if (-not $app) { throw 'Το AndroidManifest.xml δεν έχει <application>.' }
if ($app.GetAttribute('usesCleartextTraffic', $A) -ne 'true') {
  $at = $doc.CreateAttribute('android', 'usesCleartextTraffic', $A)
  $at.Value = 'true'
  [void]$app.Attributes.SetNamedItem($at)
  [void]$added.Add('usesCleartextTraffic')
}

if ($added.Count -eq 0) { Write-Host 'Το AndroidManifest.xml είναι ήδη έτοιμο.'; return }

$settings = New-Object System.Xml.XmlWriterSettings
$settings.Encoding = New-Object System.Text.UTF8Encoding($false)
$settings.NewLineHandling = [System.Xml.NewLineHandling]::None
$w = [System.Xml.XmlWriter]::Create($Manifest, $settings)
try { $doc.Save($w) } finally { $w.Close() }
Write-Host ('Προστέθηκαν στο AndroidManifest.xml: ' + ($added -join ', '))
