#Requires -Version 5.1
<#
  Registers (or removes) the scheduled task of Mi día (Adrian's Office, personal; not part of any spec).

    .\businesses\stratis\src\runner\myday\Register-MyDayTask.ps1               # register or update
    .\businesses\stratis\src\runner\myday\Register-MyDayTask.ps1 -Unregister   # remove

  The task "\Stratis\Mi dia" runs the TypeScript CLI of Mi día (cli.ts tick, through the repo's own tsx) every
  15 minutes from 07:45 to 18:00, Monday to Friday, and from logon. Each tick decides what is due (briefing + daily
  from 08:00, meeting prep one hour before each meeting, Tempo hours from 17:00). Runs only while you are logged on
  (it needs your Claude session, your Outlook and your DPAPI Jira token), hidden, never two at a time, and as soon as
  possible if the PC was off. Needs `npm install` at the repo root (tsx lives in its node_modules).
  Pause: the panel's Agentes section, or create %LOCALAPPDATA%\stratis-office\myday\paused.
#>
param([switch]$Unregister, [string]$StartAt = '07:45', [int]$IntervalMinutes = 15)
$ErrorActionPreference = 'Stop'
$TaskName = 'Mi dia'; $TaskPath = '\Stratis\'
$User = "$env:USERDOMAIN\$env:USERNAME"

if ($Unregister) {
    if (Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Confirm:$false
        Write-Host "[OK] Task removed: $TaskPath$TaskName" -ForegroundColor Green
    } else { Write-Host "[--] Task not found: $TaskPath$TaskName" }
    exit 0
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Host '[FAIL] node.exe not found in PATH.' -ForegroundColor Red; exit 1 }
# This file lives in businesses\stratis\src\runner\myday; the repo root is five levels up.
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..\..')).Path
# tsx's CLI straight from the repo (no npx: the task must not depend on PATH lookups or the npm cache).
$tsx = Join-Path $repo 'node_modules\tsx\dist\cli.mjs'
if (-not (Test-Path $tsx)) { Write-Host "[FAIL] tsx not found ($tsx). Run npm install at the repo root." -ForegroundColor Red; exit 1 }
$cli = Join-Path $PSScriptRoot 'cli.ts'
$conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
$action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless `"$node`" `"$tsx`" `"$cli`" tick" -WorkingDirectory $repo

$repetition = (New-ScheduledTaskTrigger -Once -At $StartAt -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
    -RepetitionDuration (New-TimeSpan -Hours 10 -Minutes 15)).Repetition
$daily = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday -At $StartAt
$daily.Repetition = $repetition
$logon = New-ScheduledTaskTrigger -AtLogOn -User $User

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 45)
$principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Action $action -Trigger @($daily, $logon) `
    -Settings $settings -Principal $principal -Force `
    -Description "Mi dia (Adrian's Office): briefing, daily de Karen, preparacion de reuniones y horas en Tempo." | Out-Null
$t = Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName
Write-Host "[OK] Task registered: $TaskPath$TaskName ($($t.State)), every $IntervalMinutes min from $StartAt, Mon-Fri, and at logon." -ForegroundColor Green
