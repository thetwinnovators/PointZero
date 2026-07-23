# daemon/scripts/install-startup-task.ps1
# Registers (or refreshes) the "FlowAgentDaemon" scheduled task:
#   - starts the daemon at logon (market coverage before the app is opened)
#   - re-runs every 30 minutes as a crash watchdog (exits fast when healthy)
# Per-user task, no admin required. Re-run this after moving the repo so the
# task points at the new start-daemon.ps1 location.

$ErrorActionPreference = 'Stop'

$starter = Join-Path $PSScriptRoot 'start-daemon.ps1'
if (-not (Test-Path $starter)) { throw "start-daemon.ps1 not found next to this script" }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$starter`""

# Two triggers: logon, plus a long-lived repeating watchdog tick.
$logonTrigger    = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$watchdogTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) `
  -RepetitionInterval (New-TimeSpan -Minutes 30) -RepetitionDuration (New-TimeSpan -Days 3650)

# ExecutionTimeLimit zero = no limit, so the Scheduler never tree-kills the
# detached daemon; the powershell action itself exits within ~30 s regardless.
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName 'FlowAgentDaemon' -Action $action `
  -Trigger @($logonTrigger, $watchdogTrigger) -Settings $settings -Force | Out-Null

Write-Output "Scheduled task 'FlowAgentDaemon' registered:"
Write-Output "  - runs at logon of $env:USERNAME"
Write-Output "  - watchdog re-check every 30 minutes"
Write-Output "  - starter: $starter"
