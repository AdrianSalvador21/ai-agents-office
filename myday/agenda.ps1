# Mi día — reads one day of the default Outlook (classic) calendar through COM and prints JSON.
# By default only subject, start, end and whether it is all-day. -BodyOf <n> adds the invitation text of the n-th
# item only (Karen uses it when asked to prepare that meeting); attendees and location are never read.
# Skips canceled, declined and "free" items. Prints state "sin-cuenta" when Outlook classic has no account.
param(
  [Parameter(Mandatory)][ValidatePattern('^\d{4}-\d{2}-\d{2}$')][string]$Date,
  [ValidateRange(-1, 39)][int]$BodyOf = -1
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$acct = 'HKCU:\Software\Microsoft\Office\16.0\Outlook\Profiles\Outlook\9375CFF0413111d3B88A00104B2A6676'
if (-not (Test-Path $acct) -or -not (Get-ChildItem $acct -ErrorAction SilentlyContinue)) { '{"state":"sin-cuenta","items":[]}'; exit 0 }
$day = [datetime]::ParseExact($Date, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$ol = New-Object -ComObject Outlook.Application
$cal = $ol.GetNamespace('MAPI').GetDefaultFolder(9)
$items = $cal.Items; $items.IncludeRecurrences = $true; $items.Sort('[Start]')
$filter = "[Start] < '" + $day.AddDays(1).ToString('g') + "' AND [End] > '" + $day.ToString('g') + "'"
$out = @()
foreach ($it in $items.Restrict($filter)) {
  if ($it.MeetingStatus -in 5, 7) { continue }        # canceled
  if ($it.ResponseStatus -eq 4) { continue }          # declined
  if ($it.BusyStatus -eq 0) { continue }              # free
  $o = [ordered]@{ subject = [string]$it.Subject; start = $it.Start.ToString('s'); end = $it.End.ToString('s'); allDay = [bool]$it.AllDayEvent }
  if ($out.Count -eq $BodyOf) { $b = [string]$it.Body; if ($b.Length -gt 6000) { $b = $b.Substring(0, 6000) }; $o.body = $b }
  $out += [pscustomobject]$o
  if ($out.Count -ge 40) { break }
}
[pscustomobject]@{ state = 'ok'; items = @($out) } | ConvertTo-Json -Compress -Depth 4
