// daemon/src/pointzero/report/htmlPdf.ts
//
// HTML to PDF, through the browser the daemon already carries.
//
// ── Determinism is the requirement, not a nicety ─────────────────────────────
//
// The approval binds to a sha256 of these bytes, so the same report version has
// to render to the same file every time. Two things would break that and both
// are defaults:
//
//   `displayHeaderFooter` stamps a date. Off.
//   PDF metadata carries a creation time. Chromium writes one, so the bytes are
//   post-processed to stamp the report's own `updatedAt` instead — the same
//   value the old renderer used, chosen because it is stable for a version
//   while a clock is not.
//
// Without that, a document could never be shown to be the one that was
// approved, and the whole approval chain would be decorative.

import { chromium, type Browser } from 'playwright'
import { PDFDocument, PDFDict, PDFName, PDFHexString } from 'pdf-lib'

let shared: Browser | null = null

/**
 * The first render of a process produced a different document.
 *
 * Measured: byte-identical HTML gave 77,240 bytes once and 85,624 every time
 * after. The smaller first file is the tell — the embedded face is not in it,
 * so that render was laid out and paginated in a fallback, and `repaginate`
 * decided what fits against metrics the later renders do not use.
 *
 * Every approval in this integration binds to a sha256, so a report exported
 * just after a restart was a different file from the same report exported a
 * minute later, and could fail its own integrity check.
 *
 * Awaiting `document.fonts.ready` did not fix it — `ready` settles loads
 * already pending, and a face nothing has laid out yet is not pending. Nor did
 * laying the content out twice on the same page. What works is a throwaway
 * render on a page of its OWN, closed before the real one opens: the face ends
 * up parsed and cached on the browser, and every page after it is warm.
 *
 * Held as a promise rather than a flag, so two exports starting at once wait
 * for the same warm-up instead of racing it.
 */
/**
 * Abort every request the page makes. Everything a document needs (fonts,
 * marks, charts) is inlined, so the only requests a page could make are ones
 * its content asked for, and sprint content is not trusted to make any.
 */
async function isolate(page: import('playwright').Page): Promise<void> {
  await page.route('**/*', (route) => route.abort())
}

let warming: Promise<void> | null = null

async function warmUp(b: Browser, html: string): Promise<void> {
  if (warming) return warming
  warming = (async () => {
    const page = await b.newPage({
      viewport: { width: Math.round(297 * (96 / 25.4)), height: Math.round(210 * (96 / 25.4)) },
      // Sprint text comes from the model and the user: the page runs no script
      // of its own (our page.evaluate calls still work) and reaches no network.
      javaScriptEnabled: false,
    })
    try {
      await isolate(page)
      await page.setContent(html, { waitUntil: 'load' })
      await page.evaluate(async () => {
        const f = (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts
        if (f?.ready) await f.ready
      })
    } catch {
      // A warm-up that fails must not fail the export. The worst case is the
      // behaviour this replaced.
    } finally {
      await page.close().catch(() => {})
    }
  })()
  return warming
}

/** One browser for the process. Launching Chromium costs about a second, and a
 *  weekly report that takes a second longer is fine — a batch of twelve that
 *  launches twelve browsers is not. */
async function browser(): Promise<Browser> {
  if (shared && shared.isConnected()) return shared
  shared = await chromium.launch({ args: ['--font-render-hinting=none'] })
  return shared
}

export async function closeHtmlPdfBrowser(): Promise<void> {
  if (shared) { await shared.close().catch(() => {}); shared = null }
  // A new browser is cold. Forgetting this is how the bug comes back.
  warming = null
}

export interface HtmlPdfOptions {
  /** Stamped as the creation and modification date, so the bytes are stable for
   *  a given report version. Never the clock. */
  stamp: Date
  title: string
  subject?: string
  /**
   * A running header and footer, for documents that FLOW rather than being
   * authored one sheet per page.
   *
   * ── Why this is opt-in ───────────────────────────────────────────────────
   *
   * The sheet-based reports draw their own header and footer inside each
   * sheet, so they must not have a second one imposed on top. They also must
   * not have Chromium's DEFAULT templates, which stamp a clock — the note at
   * the top of this file is about exactly that, and it stays true: what is
   * refused is the default, not the feature.
   *
   * Supply both templates or neither. Chromium reserves `margin` for them, so
   * a caller that turns these on has to state the margins it wants; the CSS
   * `@page` margin no longer applies once this is set.
   */
  running?: {
    /** HTML. Chromium's `.pageNumber` and `.totalPages` classes work inside. */
    header: string
    footer: string
    /** CSS lengths, e.g. '22mm'. The header and footer are drawn INSIDE these. */
    margin: { top: string; right: string; bottom: string; left: string }
  }
  /** The page size in millimetres; A4 landscape when not given. A slide deck
   *  prints at 16:9 (338.67 × 190.5 mm) and is measured at that size too. */
  page?: { widthMm: number; heightMm: number }
  /** Who the document is from (the PDF's Author). */
  author?: string
  /**
   * The bookmark titles, top level, in page order. Chromium builds bookmarks
   * from the headings but drops the space where a heading wraps
   * ("no-showrates"); when the count matches, these replace its titles.
   */
  outlineTitles?: string[]
  /** Bookmarks from the document's headings, and a tagged (accessible) PDF. */
  outline?: boolean
}

/**
 * Move content out of any sheet that does not fit, into a copy of it.
 *
 * ── Measured, because estimating it kept being wrong ─────────────────────────
 *
 * The generator packs the record section against a height budget, and two
 * successive attempts at that arithmetic were out by nearly a factor of two:
 * the space BETWEEN items dominates when the items are short, and two-column
 * wrapping is not predictable from string length. A report with 120 limitations
 * produced eleven sheets that printed as nineteen pages.
 *
 * That matters beyond tidiness. A sheet carries the classification, the report
 * id and the version in its footer; when one sheet becomes two printed pages,
 * the second page carries none of them, and a page separated from the others
 * then says nothing about what it is or how it may be handled.
 *
 * So the browser is asked. It already has the laid-out document, and the only
 * honest measurement of whether something fits is the one the renderer makes.
 * Overflowing items move into a clone of their own sheet — same header, same
 * footer, marked "(continued)" — until every sheet is one page.
 */
export async function repaginate(page: import('playwright').Page): Promise<void> {
  // ── The helper esbuild adds, which the browser has never heard of ──
  //
  // The daemon runs this file through tsx, and esbuild preserves function names
  // by wrapping every named function in a `__name(fn, "name")` call and
  // defining `__name` once at the top of the MODULE. A function passed to
  // `page.evaluate` is serialized and executed in the BROWSER, where that
  // module scope does not exist — so the callback below threw
  // "__name is not defined" on its first line, every time, in production.
  //
  // It never failed a test: vitest transforms this file differently and injects
  // no such helper, so the whole repagination path passed under test and was
  // dead the moment it ran for real. The live export returned a 500 and the
  // report it was asked for never rendered.
  //
  // Defined from a STRING, because a string is not compiled and so cannot
  // acquire the same problem it is here to fix.
  await page.evaluate('globalThis.__name = globalThis.__name || function (f) { return f }')

  await page.evaluate(() => {
    const PX_PER_MM = 96 / 25.4
    const PAGE_H = 210 * PX_PER_MM
    // ── Exactly one rounded pixel of slack, and not two ──
    //
    // A page is 793.7px. Every sheet has `min-height: 210mm`, so one that fits
    // perfectly measures 794 — and a limit below that made all of them read as
    // overflowing, which split sheets that were already correct and made the
    // document longer on every pass.
    //
    // But the slack has to stop at the rounding. A limit of "page plus two"
    // accepted a sheet of 795, and the print engine put that single pixel on a
    // page of its own: a page with no header and no classification footer,
    // carrying 241 characters of a prompt. `Math.ceil` accepts the artefact and
    // nothing beyond it.
    const LIMIT = Math.ceil(PAGE_H)

    const fits = (el: HTMLElement) => el.getBoundingClientRect().height <= LIMIT

    // Walk the sheets rather than repeatedly taking the first that overflows.
    // Taking the first and bailing when it cannot be split meant a single
    // unsplittable sheet stopped the pass before it reached the ones that
    // needed it — the record stayed overflowing and nothing said so.
    const done = new WeakSet<HTMLElement>()
    for (let guard = 0; guard < 400; guard++) {
      const over = [...document.querySelectorAll<HTMLElement>('.sheet')]
        .find((s) => !fits(s) && !done.has(s))
      if (!over) break

      // Only the record flows. Every other section is authored to fit, and
      // moving part of a chart or a scorecard would separate a figure from the
      // sentence that qualifies it.
      const record = over.querySelector<HTMLElement>('.record')
      if (!record) { done.add(over); continue }
      const itemsIn = (r: HTMLElement) => [...r.querySelectorAll<HTMLElement>(':scope > .rec-item')]
      const linesIn = (it: HTMLElement) => [...it.querySelectorAll<HTMLElement>(':scope > .b > p')]
      if (itemsIn(record).length === 0) { done.add(over); continue }

      const next = over.cloneNode(true) as HTMLElement
      const nextRecord = next.querySelector<HTMLElement>('.record')!
      nextRecord.replaceChildren()
      const h2 = next.querySelector('h2')
      if (h2 && !/continued/i.test(h2.textContent ?? '')) h2.textContent = 'The record, continued.'
      const deck = next.querySelector('.deck')
      if (deck) deck.remove()
      over.after(next)

      // Move whole blocks from the end until the original fits, keeping order.
      while (!fits(over) && itemsIn(record).length >= 2) {
        nextRecord.prepend(itemsIn(record).at(-1)!)
      }

      // One block taller than a page. Moving it again cannot help — it has to
      // be opened up. A block is a heading and its lines, and the lines are
      // what flows: the tail of them moves into a copy of the block that keeps
      // the same heading marked "(continued)", so no line lands under a heading
      // that is not its own, and none is lost between the two.
      //
      // This is the case that produced the defect: 120 limitations arrived as a
      // single block, four sheets each held exactly one of them, and each of
      // those sheets printed as two pages with the classification on only the
      // first.
      const last = itemsIn(record).at(-1)
      if (!fits(over) && last && linesIn(last).length >= 2) {
        const tail = last.cloneNode(false) as HTMLElement
        const head = last.querySelector<HTMLElement>(':scope > .k')
        if (head) {
          const h = head.cloneNode(true) as HTMLElement
          if (!/continued/i.test(h.textContent ?? '')) h.textContent = `${h.textContent ?? ''} (continued)`
          tail.append(h)
        }
        const body = document.createElement('div')
        body.className = 'b'
        tail.append(body)
        nextRecord.prepend(tail)
        while (!fits(over)) {
          const rest = linesIn(last)
          if (rest.length < 2) break
          body.prepend(rest.at(-1)!)
        }
      }

      // Nothing moved: an unsplittable block on its own sheet. Mark it so the
      // pass moves on to the sheets it can still help instead of looping, and
      // drop the empty clone rather than printing a blank page.
      if (nextRecord.childElementCount === 0) next.remove()
      if (!fits(over)) done.add(over)
    }

    // ── Everything that is not the record ────────────────────────────────────
    //
    // The pass above flows the record and nothing else, on the grounds that
    // every other sheet is authored to fit. Against the sample report that was
    // true. Against a real one — five metrics, four funnels, eleven
    // recommendations — nineteen of fifty sheets ran past the band pinned to
    // their foot, and the tail of each ran UNDER it: present in the file,
    // invisible on the page.
    //
    // Those sheets cannot flow. A chart and the paragraph qualifying it must
    // stay together, and there is no honest place to cut a scorecard. So they
    // are scaled instead: the body is set fractionally smaller until it fits,
    // which keeps every word on the page it belongs to and costs a little type
    // size on the few sheets that need it.
    //
    // The floor is where the type stops being comfortable. A sheet still over
    // at the floor keeps the floor and stays over — the layout test is what
    // reports that, rather than this quietly cropping it.
    // In whole percent. Counting down in 0.03 steps from 0.96 lands on
    // 0.7799999999999999 at the last iteration, which is below 0.78 — so the
    // loop exited one step early and every sheet that needed the floor stopped
    // at 81%. Integers cannot do that.
    const FLOOR_PCT = 72
    for (const sheet of document.querySelectorAll<HTMLElement>('.sheet')) {
      // Against the band and the footer, not against the page: those are pinned
      // to the foot of the sheet, so content reaching them is already hidden
      // even while the sheet itself measures exactly one page.
      const ceilingOf = (el: HTMLElement) => {
        const pinned = ['.band', '.foot']
          .map((q) => el.querySelector<HTMLElement>(q)?.getBoundingClientRect().top)
          .filter((v): v is number => typeof v === 'number')
        return pinned.length ? Math.min(...pinned) : el.getBoundingClientRect().bottom
      }
      const spill = (el: HTMLElement) => {
        const ceiling = ceilingOf(el)
        let worst = 0
        // `pre` is on this list because a prompt is a `pre`, and leaving it off
        // meant a prompt sheet measured as fitting and printed as two pages —
        // the second carrying no header and no classification footer, which is
        // the one thing a page separated from its document must never do.
        //
        // `.brief` is on it for the same reason one level up. A finding is a
        // bordered box around those children, and its padding and border sit
        // BELOW the last of them — so measuring only the children stopped the
        // scaling while the box itself still hung under the footer. Measured:
        // the engineering review settled at 90% with 9px of a finding hidden,
        // and the monetization inventory at 96% with 65px hidden.
        for (const child of el.querySelectorAll<HTMLElement>(
          'h2, p, li, pre, .blk, .chart, .rows, .record, .brief, .prios, .phase, svg, table')) {
          if (child.closest('.band') || child.closest('.foot')) continue
          const r = child.getBoundingClientRect()
          if (r.height === 0) continue
          worst = Math.max(worst, r.bottom - ceiling)
        }
        return Math.max(worst, el.getBoundingClientRect().height - LIMIT)
      }

      if (spill(sheet) <= 1) continue

      // ── Scaled with `zoom`, not with `font-size` ──
      //
      // This stylesheet is written in points and millimetres. Those are
      // absolute, so a percentage font-size on the sheet changes nothing at
      // all — the first attempt at this reported exactly the same nineteen
      // overflowing sheets afterwards. `zoom` is the one thing that scales a
      // layout in absolute units and re-flows it.
      //
      // It is applied to a box holding the content, never to the sheet: the
      // band and the footer are pinned to the foot of the sheet, and zooming
      // the sheet would shrink the page itself along with them.
      const chrome = ['head', 'head-rule', 'band', 'foot']
      const content = [...sheet.children]
        .filter((c) => !chrome.some((k) => c.classList.contains(k))) as HTMLElement[]
      if (content.length === 0) continue
      const box = document.createElement('div')
      box.className = 'fitbox'
      sheet.insertBefore(box, content[0]!)
      for (const c of content) box.append(c)

      for (let pct = 96; pct >= FLOOR_PCT; pct -= 3) {
        box.style.zoom = String(pct / 100)
        if (spill(sheet) <= 1) break
      }
    }
  })
}

export async function htmlToPdf(html: string, o: HtmlPdfOptions): Promise<Buffer> {
  const b = await browser()
  // Once per process, on a page of its own, before the real one opens.
  await warmUp(b, html)
  // ── Measure at the size it prints at ──
  //
  // `page.pdf()` lays the document out against the CSS page box, not against
  // the browser viewport. Measuring at the default 1280px and printing at
  // 297mm (1122px) meant text wrapped onto more lines in the PDF than in the
  // measurement — so repagination declared a sheet fitted and the print engine
  // pushed its tail onto a second page, which carried no header and no
  // classification footer.
  //
  // One viewport, the same one, for both.
  const wMm = o.page?.widthMm ?? 297
  const hMm = o.page?.heightMm ?? 210
  const page = await b.newPage({
    viewport: { width: Math.round(wMm * (96 / 25.4)), height: Math.round(hMm * (96 / 25.4)) },
      // Sprint text comes from the model and the user: the page runs no script
      // of its own (our page.evaluate calls still work) and reaches no network.
      javaScriptEnabled: false,
  })
  try {
    // `setContent` with no network: everything — font, marks, charts — is
    // inlined, so nothing can be missing because a fetch failed silently and
    // left a fallback face on a client's desk.
    await isolate(page)
      await page.setContent(html, { waitUntil: 'load' })
    await page.emulateMedia({ media: 'print' })

    await repaginate(page)
    const raw = await page.pdf({
      width: `${wMm}mm`,
      height: `${hMm}mm`,
      printBackground: true,
      preferCSSPageSize: true,
      ...(o.outline ? { outline: true, tagged: true } : {}),
      ...(o.running
        ? {
          displayHeaderFooter: true,
          headerTemplate: o.running.header,
          footerTemplate: o.running.footer,
          margin: o.running.margin,
        }
        : {
          displayHeaderFooter: false,
          margin: { top: '0', right: '0', bottom: '0', left: '0' },
        }),
    })

    // Restamp so the bytes do not change between two renders of one version.
    const doc = await PDFDocument.load(raw)
    doc.setTitle(o.title)
    if (o.subject) doc.setSubject(o.subject)
    if (o.author) doc.setAuthor(o.author)
    if (o.outlineTitles?.length) retitleOutline(doc, o.outlineTitles)
    doc.setProducer('PointZero')
    doc.setCreator('PointZero project export')
    doc.setCreationDate(o.stamp)
    doc.setModificationDate(o.stamp)
    return Buffer.from(await doc.save())
  } finally {
    await page.close().catch(() => {})
  }
}

/** Replace the top-level bookmark titles in order, only when the count matches. */
export function retitleOutline(doc: PDFDocument, titles: string[]): boolean {
  const outlines = doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
  if (!outlines) return false
  const items: PDFDict[] = []
  let item = outlines.lookupMaybe(PDFName.of('First'), PDFDict)
  while (item && items.length <= titles.length) {
    items.push(item)
    item = item.lookupMaybe(PDFName.of('Next'), PDFDict)
  }
  if (items.length !== titles.length) return false
  items.forEach((it, i) => it.set(PDFName.of('Title'), PDFHexString.fromText(titles[i] ?? "")))
  return true
}
