// src/lib/vtScan.js
// Thin wrapper around checkUrl that:
// 1. Skips first-party / trusted domains
// 2. Checks the urlScans store cache (7-day TTL) before calling VT
// 3. Writes results back to the store cache

import { checkUrl } from './virustotal.js'

export const TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

// Domains we never scan — first-party, local, or trusted infra
const SKIP_PATTERNS = [
  /^localhost/,
  /^127\./,
  /^192\.168\./,
  /^10\./,
  /\.flowagent\./,
  /pollinations\.ai/,
  /anthropic\.com/,
  /openai\.com/,
]

export function shouldScanUrl(url) {
  if (!url || typeof url !== 'string') return false
  try {
    const { hostname } = new URL(url)
    return !SKIP_PATTERNS.some((re) => re.test(hostname))
  } catch {
    return false
  }
}

/**
 * urlKey: canonical URL string used as cache key
 * urlScans: current urlScans slice from store
 * setUrlScan: store action to cache a result
 *
 * Returns the cached or fresh VT result, or null on error / no key.
 */
export async function scanUrl(url, urlScans, setUrlScan) {
  if (!shouldScanUrl(url)) return null

  // Check cache
  const cached = urlScans?.[url]
  if (cached && Date.now() - cached.checkedAt < TTL_MS) {
    return cached  // { clean, malicious, suspicious, ..., checkedAt }
  }

  // Fresh scan
  const result = await checkUrl(url)
  if (result && setUrlScan) {
    setUrlScan(url, result)
  }
  return result
}
