# FlowAgent Shared KB — one-shot deploy script (Windows PowerShell)
# Run from cloudflare/shared-kb/:  .\scripts\bootstrap.ps1

$ErrorActionPreference = 'Continue'  # don't abort on non-terminating errors from native exes

Write-Host ""
Write-Host "🚀 FlowAgent Shared KB — deploying..." -ForegroundColor Cyan
Write-Host ""

# ── 1. Login ──────────────────────────────────────────────────────────────────
Write-Host "Step 1/6: Cloudflare login" -ForegroundColor Cyan
npx wrangler login
if ($LASTEXITCODE -ne 0) { Write-Host "Login failed." -ForegroundColor Red; exit 1 }

# ── 2. Create D1 database ─────────────────────────────────────────────────────
Write-Host ""
Write-Host "Step 2/6: Create D1 database" -ForegroundColor Cyan
$createOut = npx wrangler d1 create flowagent-shared-kb | Out-String
$match = [regex]::Match($createOut, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
$DB_ID = if ($match.Success) { $match.Value } else { $null }

if (-not $DB_ID) {
    Write-Host "  Database may already exist — looking up existing ID..."
    $listOut = npx wrangler d1 list | Out-String
    $match2 = [regex]::Match($listOut, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
    $DB_ID = if ($match2.Success) { $match2.Value } else { $null }
}

if (-not $DB_ID) {
    Write-Host "❌ Could not determine D1 database ID." -ForegroundColor Red
    Write-Host "   Create it manually in the Cloudflare dashboard, then paste the UUID"
    Write-Host "   into wrangler.toml → database_id, and re-run from Step 5."
    exit 1
}

Write-Host "  database_id = $DB_ID" -ForegroundColor Green

# ── 3. Patch wrangler.toml ────────────────────────────────────────────────────
Write-Host ""
Write-Host "Step 3/6: Patching wrangler.toml" -ForegroundColor Cyan
$toml = Get-Content wrangler.toml -Raw
$toml = $toml -replace 'REPLACE_WITH_YOUR_D1_DATABASE_ID', $DB_ID
Set-Content wrangler.toml $toml -Encoding utf8
Write-Host "  wrangler.toml updated." -ForegroundColor Green

# ── 4. Generate + store shared secret ────────────────────────────────────────
Write-Host ""
Write-Host "Step 4/6: Generating SHARE_SECRET" -ForegroundColor Cyan
$SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$SECRET | npx wrangler secret put SHARE_SECRET
if ($LASTEXITCODE -ne 0) { Write-Host "Failed to store secret." -ForegroundColor Red; exit 1 }
Write-Host "  Secret stored in Cloudflare (encrypted at rest)." -ForegroundColor Green

# ── 5. Run migrations ─────────────────────────────────────────────────────────
Write-Host ""
Write-Host "Step 5/6: Running D1 migrations" -ForegroundColor Cyan
npm run migrate
if ($LASTEXITCODE -ne 0) { Write-Host "Migrations failed." -ForegroundColor Red; exit 1 }

# ── 6. Deploy ─────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "Step 6/6: Deploying worker" -ForegroundColor Cyan
$deployOut = npm run deploy | Out-String
Write-Host $deployOut
$urlMatch = [regex]::Match($deployOut, 'https://[a-z0-9-]+\.workers\.dev')
$WORKER_URL = if ($urlMatch.Success) { $urlMatch.Value } else { "https://flowagent-shared-kb.YOUR-SUBDOMAIN.workers.dev" }

# ── Done ──────────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "✅ Done." -ForegroundColor Green
Write-Host ""
Write-Host "Paste these into BOTH machines' .env.local:" -ForegroundColor Yellow
Write-Host ""
Write-Host "  VITE_SHARE_WORKER_URL=$WORKER_URL"
Write-Host "  VITE_SHARE_SECRET=$SECRET"
Write-Host "  VITE_INSTANCE_ID=jeno    # use 'brother' on his machine"
Write-Host ""
Write-Host "Sanity check:" -ForegroundColor Yellow
Write-Host "  curl $WORKER_URL/health"
Write-Host ""
Write-Host "Then restart FlowAgent on both machines."
