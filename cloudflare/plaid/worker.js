// cloudflare/plaid/worker.js
// FlowAgent Plaid Worker — bank linking (balances + transactions, READ-ONLY).
//
// Hard rule (mirrors the connection provider's promise): this worker NEVER moves
// money. It only reads balances + transactions. There are no transfer/payment
// endpoints and there never will be.
//
// Plaid access_tokens live ONLY here (in KV), never in the browser. The client
// talks to this worker; the worker talks to Plaid using the server-side secret.
//
// Endpoints (all except /health require HMAC auth via x-sig + x-ts headers):
//   GET  /health                       -> { ok, version, env }
//   POST /link_token  { country_codes?, user_id? } -> { link_token, expiration }
//   POST /exchange    { public_token }  -> { item_id, institution, accounts }
//   GET  /items                         -> { items: [{ item_id, institution }] }
//   POST /sync        { item_id? }      -> { items: [{ item_id, institution, accounts, added(=full set), modified, removed }] }
//   POST /remove      { item_id }       -> { ok }
//
// CF secrets : PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV (sandbox|production), AUTH_SECRET
// KV binding : ITEMS    (key "item:<item_id>" -> { access_token, institution, cursor })

const VERSION = '1.0.0'

// ─── CORS ────────────────────────────────────────────────────────────────────
// APP_ORIGINS Worker secret: comma-separated allowed origins, e.g.
//   http://localhost:5173,app://flowagent,null
// Falls back to localhost:5173 dev default when the secret is absent.
function buildCors(req, env) {
  const raw     = env.APP_ORIGINS || 'http://localhost:5173'
  const allowed = new Set(raw.split(',').map(s => s.trim()).filter(Boolean))
  const origin  = req.headers.get('Origin') || 'null'
  const allowedOrigin = allowed.has(origin) ? origin : allowed.values().next().value
  return {
    'Access-Control-Allow-Origin':  allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-sig, x-ts',
    'Access-Control-Max-Age':       '86400',
    'Vary':                         'Origin',
  }
}
const json = (data, status, corsH) =>
  new Response(JSON.stringify(data), { status: status ?? 200, headers: { 'Content-Type': 'application/json', ...corsH } })

// ─── HMAC auth (same scheme as the shared-kb worker) ────────────────────────────
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const buf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex) {
  const arr = new Uint8Array(hex.length / 2)
  for (let i = 0; i < arr.length; i++) arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return arr
}
function timingSafeEqual(a, b) {
  const ba = hexToBytes(a), bb = hexToBytes(b)
  if (ba.length !== bb.length) return false
  let diff = 0
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i]
  return diff === 0
}

async function verify(req, body, secret) {
  const sig = req.headers.get('x-sig'), ts = req.headers.get('x-ts')
  if (!sig || !ts) return false
  if (Math.abs(Date.now() - Number(ts)) > 5 * 60_000) return false  // ±5 min replay window
  return timingSafeEqual(sig, await hmacHex(secret, body + ts))
}

// ─── Plaid REST helper ──────────────────────────────────────────────────────────
async function plaid(env, path, payload) {
  const base = `https://${env.PLAID_ENV || 'sandbox'}.plaid.com`
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET, ...payload }),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(data.error_code ? `${data.error_code}: ${data.error_message}` : `plaid_http_${r.status}`)
  return data
}

// ─── Compact shapes the app stores ──────────────────────────────────────────────
const mapAccount = (a) => ({
  account_id:    a.account_id,
  name:          a.name,
  official_name: a.official_name || null,
  type:          a.type,
  subtype:       a.subtype,
  mask:          a.mask || null,
  current:       a.balances?.current ?? null,
  available:     a.balances?.available ?? null,
  currency:      a.balances?.iso_currency_code || a.balances?.unofficial_currency_code || null,
})
const mapTxn = (t) => ({
  id:         t.transaction_id,
  account_id: t.account_id,
  date:       t.date,
  amount:     t.amount,
  name:       t.merchant_name || t.name,
  category:   t.personal_finance_category?.primary || (Array.isArray(t.category) ? t.category[0] : null),
  pending:    !!t.pending,
  currency:   t.iso_currency_code || t.unofficial_currency_code || null,
})

export default {
  async fetch(req, env) {
    const url  = new URL(req.url)
    const corsH = buildCors(req, env)

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsH })
    if (url.pathname === '/health') return json({ ok: true, version: VERSION, env: env.PLAID_ENV || 'sandbox' }, 200, corsH)

    if (!env.PLAID_CLIENT_ID || !env.PLAID_SECRET) return json({ error: 'misconfigured: Plaid creds not set' }, 500, corsH)
    if (!env.AUTH_SECRET)                           return json({ error: 'misconfigured: AUTH_SECRET not set' }, 500, corsH)

    const body = req.method === 'POST' ? await req.text() : ''
    if (!await verify(req, body, env.AUTH_SECRET)) return json({ error: 'bad auth' }, 401, corsH)

    let input = {}
    if (body) { try { input = JSON.parse(body) } catch { return json({ error: 'bad json' }, 400, corsH) } }

    const countries = input.country_codes || ['US']

    try {
      // POST /link_token — open the Plaid Link UI on the client
      if (url.pathname === '/link_token' && req.method === 'POST') {
        const r = await plaid(env, '/link/token/create', {
          client_name:   'FlowMap',
          language:      'en',
          country_codes: countries,
          user:          { client_user_id: input.user_id || 'flowmap-user' },
          products:      ['transactions'],
        })
        return json({ link_token: r.link_token, expiration: r.expiration }, 200, corsH)
      }

      // POST /exchange { public_token } — swap for an access_token, store it server-side
      if (url.pathname === '/exchange' && req.method === 'POST') {
        if (!input.public_token) return json({ error: 'public_token required' }, 400, corsH)
        const ex = await plaid(env, '/item/public_token/exchange', { public_token: input.public_token })
        const itemId = ex.item_id, accessToken = ex.access_token

        let institution = null
        try {
          const it = await plaid(env, '/item/get', { access_token: accessToken })
          const instId = it.item?.institution_id
          if (instId) {
            const inst = await plaid(env, '/institutions/get_by_id', { institution_id: instId, country_codes: countries })
            institution = inst.institution?.name || null
          }
        } catch { /* institution name is optional */ }

        const bal = await plaid(env, '/accounts/balance/get', { access_token: accessToken })
        await env.ITEMS.put(`item:${itemId}`, JSON.stringify({ access_token: accessToken, institution, cursor: null }))
        return json({ item_id: itemId, institution, accounts: (bal.accounts || []).map(mapAccount) }, 200, corsH)
      }

      // GET /items — list linked banks (never returns access_tokens)
      if (url.pathname === '/items' && req.method === 'GET') {
        const list = await env.ITEMS.list({ prefix: 'item:' })
        const items = []
        for (const k of list.keys) {
          const rec = JSON.parse(await env.ITEMS.get(k.name) || '{}')
          items.push({ item_id: k.name.slice(5), institution: rec.institution || null })
        }
        return json({ items }, 200, corsH)
      }

      // POST /sync { item_id? } — pull balances + incremental transactions for one/all items
      if (url.pathname === '/sync' && req.method === 'POST') {
        const keys = input.item_id
          ? [`item:${input.item_id}`]
          : (await env.ITEMS.list({ prefix: 'item:' })).keys.map(k => k.name)

        const out = []
        for (const key of keys) {
          const rec = JSON.parse(await env.ITEMS.get(key) || 'null')
          if (!rec) continue
          const itemId = key.slice(5)

          const bal = await plaid(env, '/accounts/balance/get', { access_token: rec.access_token })

          let cursor = rec.cursor || null
          const added = [], modified = [], removed = []
          let hasMore = true, pages = 0
          while (hasMore && pages++ < 50) {
            const p = { access_token: rec.access_token }
            if (cursor) p.cursor = cursor
            const s = await plaid(env, '/transactions/sync', p)
            added.push(...(s.added || []))
            modified.push(...(s.modified || []))
            removed.push(...(s.removed || []))
            cursor  = s.next_cursor
            hasMore = s.has_more
          }

          // Persist transactions in KV so the worker — not whoever-synced-last — is
          // the source of truth. Plaid's cursor only ever returns the *delta*, so we
          // accumulate it here. This means an interrupted client sync can't lose
          // transactions, and every client gets the full set on each sync.
          const txKey = `txns:${itemId}`
          const stored = JSON.parse(await env.ITEMS.get(txKey) || '{}')
          for (const t of added)    stored[t.transaction_id] = mapTxn(t)
          for (const t of modified) stored[t.transaction_id] = mapTxn(t)
          for (const r of removed)  delete stored[r.transaction_id]
          await env.ITEMS.put(txKey, JSON.stringify(stored))

          rec.cursor = cursor
          await env.ITEMS.put(key, JSON.stringify(rec))

          out.push({
            item_id:     itemId,
            institution: rec.institution || null,
            accounts:    (bal.accounts || []).map(mapAccount),
            added:       Object.values(stored),  // full set; client mirrors this per item
            modified:    [],
            removed:     [],
          })
        }
        return json({ items: out, serverTime: Date.now() }, 200, corsH)
      }

      // POST /remove { item_id } — unlink a bank
      if (url.pathname === '/remove' && req.method === 'POST') {
        if (!input.item_id) return json({ error: 'item_id required' }, 400, corsH)
        const rec = JSON.parse(await env.ITEMS.get(`item:${input.item_id}`) || 'null')
        if (rec) {
          try { await plaid(env, '/item/remove', { access_token: rec.access_token }) } catch { /* best effort */ }
          await env.ITEMS.delete(`item:${input.item_id}`)
        }
        await env.ITEMS.delete(`txns:${input.item_id}`)
        return json({ ok: true }, 200, corsH)
      }

      return json({ error: 'not found' }, 404, corsH)
    } catch (e) {
      return json({ error: String(e?.message || e) }, 502, corsH)
    }
  },
}
