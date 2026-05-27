import { useEffect } from 'react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { fetchAiNews } from '../../lib/briefs/fetchAiNews.js'
import { generateNewsDigest } from '../../lib/briefs/generateNewsDigest.js'
import { shouldGenerateTopicBrief } from '../../lib/briefs/briefTrigger.js'
import { generateTopicBrief } from '../../lib/briefs/generateTopicBrief.js'
import { sendTelegramMessage, formatBriefForTelegram } from '../../lib/telegram.js'
import {
  claimTelegramDelivery,
  pruneDeliveryLedger,
} from '../../lib/briefs/telegramDeliveryLedger.js'
import { getBriefDeliveryPrefs } from '../../lib/briefs/briefDeliveryPrefs.js'

// Module-scoped in-flight guard — survives effect double-fire (React Strict
// Mode in dev, route-remount of TopBar in prod). Reset only by page reload.
const inflight = { newsDigest: false, topicBriefs: new Set() }

/**
 * Push a brief to Telegram exactly once across:
 *   - effect double-fires (Strict Mode dev)
 *   - TopBar remounts (route changes)
 *   - tab reloads (persistent ledger)
 *   - parallel tabs (atomic localStorage claim)
 *
 * Respects user preference: Settings → Notifications → "Send briefs to Telegram".
 */
async function deliverToTelegramOnce(brief) {
  if (!brief?.id) return
  const prefs = getBriefDeliveryPrefs()
  if (!prefs.telegramEnabled) return
  if (brief.type === 'news_digest' && !prefs.newsDigest) return
  if (brief.type === 'topic_brief' && !prefs.topicBriefs)  return
  if (!claimTelegramDelivery(brief.id)) return
  try {
    const text = formatBriefForTelegram(brief)
    await sendTelegramMessage(text)
  } catch {
    // Failure is acceptable — ledger already claimed. The user can re-send
    // manually from the brief detail modal if needed.
  }
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000

export function useDailyDigestCheck() {
  const briefs        = useStoreSelector(s => s.briefs)
  const manualContent = useStoreSelector(s => s.manualContent)
  const userTopics    = useStoreSelector(s => s.userTopics)
  const { addBrief }  = useStoreActions()

  useEffect(() => {
    pruneDeliveryLedger()

    // ── 1. Daily news digest ─────────────────────────────────────────────
    if (!inflight.newsDigest) {
      const lastDigest = Object.values(briefs)
        .filter((b) => b.type === 'news_digest')
        .sort((a, b) => b.generatedAt - a.generatedAt)[0]

      const isStale = !lastDigest || Date.now() - lastDigest.generatedAt > ONE_DAY_MS
      if (isStale) {
        inflight.newsDigest = true
        ;(async () => {
          try {
            const stories = await fetchAiNews().catch(() => [])
            if (!stories.length) return
            const digest = await generateNewsDigest(stories)
            if (!digest) return
            addBrief(digest)
            await deliverToTelegramOnce(digest)
          } finally {
            inflight.newsDigest = false
          }
        })()
      }
    }

    // ── 2. Retroactive topic brief scan ─────────────────────────────────
    const allItems = Object.values(manualContent || {})
    const topics   = Object.values(userTopics    || {})

    topics.forEach((topic) => {
      if (!topic?.id) return
      if (inflight.topicBriefs.has(topic.id)) return
      if (!shouldGenerateTopicBrief(topic.id, allItems, briefs)) return

      const topicTitle = topic.label ?? topic.name ?? topic.id
      const itemsForTopic = allItems.filter(
        (i) => i.topicId === topic.id || (i.topicIds ?? []).includes(topic.id),
      )

      inflight.topicBriefs.add(topic.id)
      ;(async () => {
        try {
          const brief = await generateTopicBrief(topicTitle, topic.id, itemsForTopic)
          if (!brief) return
          addBrief(brief)
          await deliverToTelegramOnce(brief)
        } finally {
          inflight.topicBriefs.delete(topic.id)
        }
      })()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
