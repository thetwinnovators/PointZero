# daemon/scripts/start-daemon.ps1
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

# Hidden + detached, output appended to the shared daemon log (same file the
# app launcher uses). --use-system-ca trusts the Windows certificate store —
# TLS verification stays ON (never set NODE_TLS_REJECT_UNAUTHORIZED=0 here;
# this process sends brokerage credentials over HTTPS).
$cmdLine = "node --use-system-ca `"$tsx`" src\server.ts >> `"$logFile`" 2>&1"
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
