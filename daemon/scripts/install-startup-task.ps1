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

# ── The battery conditions are load-bearing ────────────────────────────────
#
# Windows' defaults for a scheduled task are "do not start on battery" and
# "stop if the machine goes on battery". On a laptop that means the daemon
# simply does not run unplugged — and it fails *silently*: Start-ScheduledTask
# returns success, LastTaskResult stays 0, and the task sits in state `Queued`
# for ever while nothing starts and daemon.log does not grow. It looks exactly
# like a daemon that is starting.
#
# This bit them on 2026-09-30, on a task that had been registered with the
# defaults rather than by this script. Both switches are cleared here, and both
# matter: -AllowStartIfOnBatteries alone would let it start and then be killed
# the next time the machine was unplugged.
#
# ExecutionTimeLimit zero = no limit, so the Scheduler never tree-kills the
# detached daemon; the powershell action itself exits within ~30 s regardless.
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName 'FlowAgentDaemon' -Action $action `
  -Trigger @($logonTrigger, $watchdogTrigger) -Settings $settings -Force | Out-Null

# ── Read back what Windows actually recorded ───────────────────────────────
#
# Asked for is not the same as stored. Group policy, an older task definition
# left in place, or a future change to these cmdlets can all leave a setting at
# its default, and the failure that follows is the silent one described above.
# So this asserts rather than assumes: it is the difference between a script
# that configured the task and a script that believes it did.
$live = (Get-ScheduledTask -TaskName 'FlowAgentDaemon').Settings
$wrong = @()
if ($live.DisallowStartIfOnBatteries) { $wrong += 'DisallowStartIfOnBatteries is True - the daemon will not start on battery' }
if ($live.StopIfGoingOnBatteries)     { $wrong += 'StopIfGoingOnBatteries is True - the daemon will be killed when unplugged' }
if ($live.MultipleInstances -ne 'IgnoreNew') { $wrong += "MultipleInstances is $($live.MultipleInstances), expected IgnoreNew" }

if ($wrong.Count -gt 0) {
  Write-Output "Scheduled task 'FlowAgentDaemon' was registered, but Windows did not take every setting:"
  foreach ($w in $wrong) { Write-Output "  ! $w" }
  Write-Output ''
  Write-Output 'Fix the two battery conditions with:'
  Write-Output '  $t = Get-ScheduledTask -TaskName FlowAgentDaemon'
  Write-Output '  $t.Settings.DisallowStartIfOnBatteries = $false'
  Write-Output '  $t.Settings.StopIfGoingOnBatteries = $false'
  Write-Output '  Set-ScheduledTask -TaskName FlowAgentDaemon -Settings $t.Settings'
  exit 1
}

Write-Output "Scheduled task 'FlowAgentDaemon' registered:"
Write-Output "  - runs at logon of $env:USERNAME"
Write-Output "  - watchdog re-check every 30 minutes"
Write-Output "  - runs on battery, and is not stopped when unplugged (verified)"
Write-Output "  - starter: $starter"
