// src/lib/topics/topicCover.js
// Resolves a real cover image for a topic by pulling it from the topic's OWN
// content cards — the same source the topic detail page surfaces. Shared by the
// Topics grid and the Topic detail banner so they stay consistent.

import { fetchAll } from '../search/aggregate.js'
import { getOgImage } from '../search/ogImage.js'
import { getCached, setCached } from '../search/cache.js'

const COVER_TTL = 7 * 24 * 60 * 60 * 1000 // cache a resolved cover for 7 days
const MISS_TTL  = 60 * 60 * 1000          // retry "no image" topics after 1 hour

// Cached Reddit thumbnails arrive with literal "&amp;" sequences instead of "&",
// which breaks the signed `s=` query param and 403s on load. Decode before use.
function decodeAmp(url) {
  return url ? url.replace(/&amp;/g, '&') : url
}

// 70x70 b.thumbs.redditmedia.com avatars render poorly at banner size, and
// preview.redd.it URLs are referer-locked (fail to load off-site). Treat both
// as unusable cover candidates.
function isUnusableThumb(url) {
  if (!url) return false
  if (url.includes('b.thumbs.redditmedia.com')) return true
  if (/preview\.redd\.it/.test(url) || /external-preview\.redd\.it/.test(url)) return true
  return false
}

// Pick the best cover thumbnail from a list of content items. Videos first
// (YouTube maxresdefault is reliably 1280x720), then any usable thumbnail.
// `used` lets the caller de-dup cover art across topics.
export function pickCover(items, used = new Set()) {
  for (const it of items || []) {
    if (it?.type === 'video' && it.thumbnail && !used.has(it.thumbnail)) return decodeAmp(it.thumbnail)
  }
  for (const it of items || []) {
    if (it?.thumbnail && !used.has(it.thumbnail) && !isUnusableThumb(it.thumbnail)) return decodeAmp(it.thumbnail)
  }
  return null
}

// Resolve a topic's banner image from its own content cards — a real web image,
// the same one its detail page shows. User topics fetch fresh content via the
// search aggregator; seed topics read their already-loaded content. Falls back to
// the og:image of the first article when no card has a usable thumbnail. Result
// is cached (7 days; misses retried after 1 hour). Returns a URL or null — the
// caller renders the procedural gradient when this is null.
export async function resolveTopicCover(topic, { contentByTopic, signal } = {}) {
  if (!topic) return null
  const cacheKey = `topic-cover:${topic.slug || topic.id || topic.name || ''}`

  const cached = getCached(cacheKey, COVER_TTL)
  if (cached !== null) {
    if (cached) return cached                              // valid image (7-day window)
    if (getCached(cacheKey, MISS_TTL) !== null) return null // recent miss — don't refetch
    // miss older than 1 hour → fall through and retry
  }

  let items = []
  try {
    if (topic.isUserAdded && topic.query) {
      const res = await fetchAll(topic.query, signal)
      items = res?.items || []
    } else if (contentByTopic && topic.id != null) {
      items = contentByTopic(topic.id) || []
    }
  } catch { items = [] }

  // 1) a real content-card thumbnail
  let cover = pickCover(items)

  // 2) else the og:image of the first article/web card
  if (!cover) {
    const firstArticle = (items || []).find((i) => i?.url && (i.type === 'article' || i.type === 'web'))
    if (firstArticle) {
      try { cover = await getOgImage(firstArticle.url) } catch { cover = null }
    }
  }

  setCached(cacheKey, cover || '')
  return cover || null
}
