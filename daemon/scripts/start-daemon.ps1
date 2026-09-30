# daemon/scripts/start-daemon.ps1
#
# ── This file has been lost once; do not let it go again ────────────────────
#
# It was deleted by accident in d3540380, a commit about 3D agent bots, and
# nobody noticed because the scheduled task was pointing at a hand-placed copy
# in ~/.flowagent that kept working. The two hard-won fixes below — carrying TLS
# trust across the tsx re-spawn, and Playwright's browser path — lived only in
# that untracked copy for months, and install-startup-task.ps1 could not run at
# all, because it looks for this file next to itself.
#
# Starts the FlowAgent daemon detached if it isn't already running.
# Idempotent: safe to run at logon and on a repeating watchdog schedule
# (registered by install-startup-task.ps1). The app's Vite launcher uses the
# same adoption rule, so the two starters never race a second instance up.
# Reads ONLY the port from ~/.flowagent/daemon.json — never prints the token.

$ErrorActionPreference = 'Stop'

$daemonDir = Split-Path -Parent $PSScriptRoot   # scripts/ -> daemon/
$flowDir   = Join-Path $env:USERPROFILE '.flowagent'
$logFile   = Join-Path $flowDir 'daemon.log'
$cfgFile   = Join-Path $flowDir 'daemon.json'

function Test-DaemonHealthy {
  if (-not (Test-Path $cfgFile)) { return $false }
  try {
    $port = (Get-Content $cfgFile -Raw | ConvertFrom-Json).port
    if (-not $port) { return $false }
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 2
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

if (Test-DaemonHealthy) {
  Write-Output 'FlowAgent daemon already running - nothing to do.'
  exit 0
}

$tsx = Join-Path $daemonDir 'node_modules\tsx\dist\cli.mjs'
if (-not (Test-Path $tsx)) {
  Write-Output "tsx not found at $tsx - run npm install in $daemonDir"
  exit 1
}

if (-not (Test-Path $flowDir)) { New-Item -ItemType Directory -Force $flowDir | Out-Null }
if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 5MB)) {
  Move-Item -Force $logFile "$logFile.old"
}

# ── Trust has to travel to the CHILD process ────────────────────────────────
#
# tsx does not run the server. It re-spawns a second node process for it, and
# a command-line flag does not cross that boundary: the parent had
# --use-system-ca and the child, which is the process that actually opens
# sockets, ran on Node's bundled CA list alone.
#
# On this machine Avast's Web/Mail Shield terminates TLS and presents its own
# certificate, signed by a root that Windows trusts and Node's bundled list
# does not. So every outbound HTTPS call from the daemon failed with "unable
# to verify the first certificate" — Google token refresh, Drive, Polygon —
# while the same code in any other process worked. The UI reported those as
# disconnected, and reconnecting could never fix it.
#
# Environment variables DO cross the spawn, so the trust is set that way:
#   NODE_OPTIONS        carries --use-system-ca into the child.
#   NODE_EXTRA_CA_CERTS names Avast's own root bundle, which Avast keeps
#                       current as it regenerates — a static copy would go
#                       stale the next time it rotates.
#
# TLS verification stays ON. Never set NODE_TLS_REJECT_UNAUTHORIZED=0 here:
# this process sends brokerage and mail credentials over HTTPS, and disabling
# verification would make an interception indistinguishable from the real
# endpoint.
$env:NODE_OPTIONS = '--use-system-ca'
foreach ($ca in @(
  'C:\ProgramData\Avast Software\Avast\wscert.pem',
  (Join-Path $flowDir 'extra-ca-certs.pem')
)) {
  if (Test-Path $ca) { $env:NODE_EXTRA_CA_CERTS = $ca; break }
}

# Playwright's browsers, from inside the project rather than from the user
# cache under AppData.
#
# The daemon could not launch Chromium while the same binary ran fine from a
# terminal, and the error was "Executable doesn't exist" at a path where the
# file demonstrably does exist — a visibility failure rather than an execution
# one, which is what Avast's virtualisation of a freshly downloaded 200MB binary
# looks like from inside a background process.
#
# Installing it under daemon/.playwright puts it somewhere the daemon can see.
# Re-install after a Playwright upgrade with:
#   PLAYWRIGHT_BROWSERS_PATH=<repo>/daemon/.playwright npx playwright install chromium-headless-shell
$pwBrowsers = Join-Path $daemonDir '.playwright'
if (Test-Path $pwBrowsers) { $env:PLAYWRIGHT_BROWSERS_PATH = $pwBrowsers }

# Hidden + detached, output appended to the shared daemon log (same file the
# app launcher uses).
$cmdLine = "node `"$tsx`" src\server.ts >> `"$logFile`" 2>&1"
Start-Process -FilePath $env:ComSpec -ArgumentList '/d', '/c', $cmdLine -WorkingDirectory $daemonDir -WindowStyle Hidden

# daemon.json is rewritten on boot; poll /health for up to 30 s.
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  if (Test-DaemonHealthy) {
    Write-Output 'FlowAgent daemon started.'
    exit 0
  }
}
Write-Output "Daemon did not become healthy within 30 s - check $logFile"
exit 1
