#!/usr/bin/env bash
# FlowAgent Shared KB — one-shot deploy script
# Run from cloudflare/shared-kb/: ./scripts/bootstrap.sh
set -euo pipefail

BLUE='\033[0;34m'; GREEN='\033[0;32m'; RED='\033[0;31m'; NC='\033[0m'

echo -e "${BLUE}🚀 FlowAgent Shared KB — deploying...${NC}"
echo ""

# ── 1. Login ──────────────────────────────────────────────────────────────────
echo -e "${BLUE}Step 1/6: Cloudflare login${NC}"
npx wrangler login

# ── 2. Create D1 database ─────────────────────────────────────────────────────
echo ""
echo -e "${BLUE}Step 2/6: Create D1 database${NC}"
CREATE_OUT=$(npx wrangler d1 create flowagent-shared-kb 2>&1 || true)
DB_ID=$(echo "$CREATE_OUT" | grep -oE '"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"' | tr -d '"' | head -1)

if [ -z "$DB_ID" ]; then
  echo "  Database may already exist — looking up existing ID..."
  DB_ID=$(npx wrangler d1 list 2>/dev/null \
    | grep "flowagent-shared-kb" \
    | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' \
    | head -1 || true)
fi

if [ -z "$DB_ID" ]; then
  echo -e "${RED}❌ Could not determine D1 database ID.${NC}"
  echo "   Create it manually in the Cloudflare dashboard and paste the UUID"
  echo "   into wrangler.toml → database_id."
  exit 1
fi

echo "  database_id = $DB_ID"

# ── 3. Patch wrangler.toml ────────────────────────────────────────────────────
echo ""
echo -e "${BLUE}Step 3/6: Patching wrangler.toml${NC}"
sed -i.bak "s/REPLACE_WITH_YOUR_D1_DATABASE_ID/$DB_ID/" wrangler.toml
rm -f wrangler.toml.bak
echo "  wrangler.toml updated."

# ── 4. Generate + store shared secret ────────────────────────────────────────
echo ""
echo -e "${BLUE}Step 4/6: Generating SHARE_SECRET${NC}"
SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
echo "$SECRET" | npx wrangler secret put SHARE_SECRET
echo "  Secret stored in Cloudflare (encrypted at rest)."

# ── 5. Run migrations ────────────────────────────────────────────────────────
echo ""
echo -e "${BLUE}Step 5/6: Running D1 migrations${NC}"
npm run migrate

# ── 6. Deploy ────────────────────────────────────────────────────────────────
echo ""
echo -e "${BLUE}Step 6/6: Deploying worker${NC}"
DEPLOY_OUT=$(npm run deploy 2>&1)
echo "$DEPLOY_OUT"
WORKER_URL=$(echo "$DEPLOY_OUT" | grep -oE 'https://[a-z0-9-]+\.workers\.dev' | head -1 || echo "https://flowagent-shared-kb.YOUR-SUBDOMAIN.workers.dev")

# ── Done ─────────────────────────────────────────────────────────────────────
echo ""
echo -e "${GREEN}✅ Done.${NC}"
echo ""
echo "Paste these into BOTH machines' .env.local:"
echo ""
echo "  VITE_SHARE_WORKER_URL=$WORKER_URL"
echo "  VITE_SHARE_SECRET=$SECRET"
echo "  VITE_INSTANCE_ID=jeno    # change to 'brother' on his machine"
echo ""
echo "Sanity check:"
echo "  curl $WORKER_URL/health"
echo ""
echo "Then restart FlowAgent on both machines."
