// src/pointzero/lib/search/youtubeId.js
// The video id from a YouTube URL (youtu.be, watch?v=, /shorts/, /embed/, /live/), or null.

export function extractYouTubeId(url) {
  try {
    const u = new URL(url)
    if (u.hostname === 'youtu.be') {
      return u.pathname.slice(1).split('/')[0] || null
    }
    const v = u.searchParams.get('v')
    if (v) return v
    const parts = u.pathname.split('/').filter(Boolean)
    if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') return parts[1] || null
    return null
  } catch {
    return null
  }
}
