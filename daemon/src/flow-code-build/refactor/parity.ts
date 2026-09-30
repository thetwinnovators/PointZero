/**
 * R5 — proving nothing was lost (spec §5.1, run in Hardening).
 *
 * The preservation invariants are absolute: a refactor may never drop or reword
 * user-facing content, change a link target or a form field name, or remove
 * functionality, *without recording it*. The last four words are the whole
 * design. Changes are allowed; silent ones are not.
 *
 * So this does not judge. It diffs the rebuilt page against the inventory and
 * produces a list, and every entry on that list must appear in the refactor log
 * with a reason. An unexplained entry fails the phase.
 *
 * Text is compared on normalised whitespace and case, because reflowing markup
 * and re-casing a heading through CSS are not content changes. Anything more
 * forgiving than that would start excusing real losses.
 */

import type { Inventory } from './inventory.js'
import { normaliseText } from './inventory.js'

export interface ParityReport {
  /** Text in the original that is nowhere in the rebuild. */
  missingContent: string[]
  /** Link targets that no longer exist. */
  missingLinks: string[]
  /** Form field names that no longer exist — these break a backend. */
  missingFields: string[]
  /** Images whose source is gone. */
  missingImages: string[]
  /** Text in the rebuild that was not in the original. Not a fault; noted. */
  addedContent: number
  ok: boolean
}

export interface RebuiltPage {
  blocks: Array<{ tag: string; text: string }>
  links: Array<{ href: string }>
  fields: string[]
  images: string[]
}

const key = (s: string): string => normaliseText(s).toLowerCase()

/**
 * Short strings are excluded from the content diff.
 *
 * A one- or two-character block is punctuation, a bullet, or a chevron, and
 * matching those produces noise that buries the real losses. Anything of three
 * characters or more is treated as content somebody wrote.
 */
const MEANINGFUL = 3

export function checkParity(inventory: Inventory[], rebuilt: RebuiltPage): ParityReport {
  const rebuiltText = new Set(rebuilt.blocks.map((b) => key(b.text)))
  const rebuiltHrefs = new Set(rebuilt.links.map((l) => l.href))
  const rebuiltFields = new Set(rebuilt.fields)
  const rebuiltImages = new Set(rebuilt.images)

  const originalText = new Set<string>()
  const missingContent: string[] = []
  const missingLinks: string[] = []
  const missingFields: string[] = []
  const missingImages: string[] = []

  for (const inv of inventory) {
    for (const b of inv.blocks) {
      const k = key(b.text)
      if (k.length < MEANINGFUL) continue
      originalText.add(k)
      // Present as a whole block, or folded into a larger one — a heading split
      // across two elements is a structural change, not a content loss.
      const found = rebuiltText.has(k) || [...rebuiltText].some((t) => t.includes(k))
      if (!found) missingContent.push(b.text)
    }
    for (const l of inv.links) {
      if (!rebuiltHrefs.has(l.href)) missingLinks.push(`${l.href} (${l.text || 'no text'})`)
    }
    for (const f of inv.forms) {
      for (const field of f.fields) {
        if (field.name && !rebuiltFields.has(field.name)) missingFields.push(`${field.name} (${f.action || 'no action'})`)
      }
    }
    for (const img of inv.images) {
      if (img.src && !rebuiltImages.has(img.src)) missingImages.push(img.src)
    }
  }

  const addedContent = rebuilt.blocks
    .map((b) => key(b.text))
    .filter((t) => t.length >= MEANINGFUL && !originalText.has(t)).length

  return {
    missingContent, missingLinks, missingFields, missingImages, addedContent,
    ok: missingContent.length === 0 && missingLinks.length === 0
      && missingFields.length === 0 && missingImages.length === 0,
  }
}

export function renderRefactorLog(inventory: Inventory[], report: ParityReport, notes: string[]): string {
  return `# Refactor log

What changed between the original pages and the rebuild, and why.

## Parity

${report.ok
    ? 'Every text block, link target, form field name and image from the original is present in the rebuild.'
    : 'The following are in the original and not in the rebuild. Each needs a reason, or it is a loss.'}

${report.missingContent.length ? `### Content not found in the rebuild (${report.missingContent.length})\n\n${report.missingContent.map((c) => `- ${c}`).join('\n')}` : ''}
${report.missingLinks.length ? `\n### Link targets gone (${report.missingLinks.length})\n\n${report.missingLinks.map((c) => `- ${c}`).join('\n')}` : ''}
${report.missingFields.length ? `\n### Form fields gone (${report.missingFields.length})\n\nThese names are a contract with whatever receives the form.\n\n${report.missingFields.map((c) => `- \`${c}\``).join('\n')}` : ''}
${report.missingImages.length ? `\n### Images gone (${report.missingImages.length})\n\n${report.missingImages.map((c) => `- ${c}`).join('\n')}` : ''}

${report.addedContent} block(s) of text in the rebuild were not in the original. That is
expected where empty, loading and error states were added, which the original
did not have.

## Original inventory

${inventory.map((i) => `- \`${i.source}\` — ${i.counts.blocks} blocks, ${i.counts.links} links, ${i.counts.fields} fields, ${i.counts.images} images`).join('\n')}

## Notes

${notes.length ? notes.map((n) => `- ${n}`).join('\n') : '_None recorded._'}
`
}
