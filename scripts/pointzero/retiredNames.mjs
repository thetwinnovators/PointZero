// scripts/pointzero/retiredNames.mjs
//
// The names PointZero must never show or ship (PRD §2), shared by the name
// scan (check-names.mjs) and the export tests that scan a generated PDF and
// PPTX. Patterns are built so that this file does not match itself.

/** The previous product, its subsystem, its assistant and its storage prefixes. Checked everywhere. */
export const RETIRED = [
  { name: 'Venture Flow', re: /venture[ _.-]?flow/i },
  { name: 'FlowAgent', re: /(?<![a-z])flow[ _.-]?agent/i },
  { name: 'Flow.AI', re: /(?<![a-z])flow[ _.-]?ai(?![a-z])/i },
  { name: 'FlowMap', re: /(?<![a-z])flow[ _-]?map/i },
  { name: 'Flow Code Build', re: /(?<![a-z])flow[ _-]?code[ _-]?build/i },
  { name: 'fm_ storage prefix', re: /(?<![A-Za-z0-9_])fm_[a-z]/ },
  { name: 'fm- CSS/element prefix', re: /(?<![A-Za-z0-9_-])fm-[a-z]/ },
]

/** The previous product's other apps. Checked in code and exports, not in
 *  the inherited stylesheet, which Phase 4 replaces. */
export const OTHER_APPS = [
  { name: 'FlowTask', re: /(?<![a-z])flow[ _-]?task/i },
  { name: 'Poschi', re: /poschi/i },
  { name: 'Money Flow', re: /money[ _-]?flow/i },
]

/** Files carrying this marker are the migration code and its tests: they
 *  read the previous product's data, so they must name it. */
export const ALLOW_MARKER = 'pointzero-allow-retired-names'

/** Every match in `text`, as { name, index, excerpt }. */
export function findRetired(text, patterns = RETIRED) {
  const hits = []
  for (const { name, re } of patterns) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
    for (const m of text.matchAll(g)) {
      hits.push({ name, index: m.index, excerpt: text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, ' ') })
    }
  }
  return hits
}
