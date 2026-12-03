// src/pointzero/core/pptx/ooxml.js
//
// The OOXML scaffolding a .pptx needs before a single slide can exist, plus
// the shape primitives slides are built from.
//
// A .pptx is a zip of XML parts. jszip is already a dependency, so the deck is
// assembled here rather than pulling in a presentation library — which keeps
// the slide layout under our own control instead of a library's defaults.
//
// Everything is authored in CSS pixels at 96dpi and converted to EMU on the
// way out, so slide geometry reads the same way as the HTML and SVG exports.

export const EMU = 9525            // EMU per px at 96dpi
export const SLIDE_W = 1280        // px — 13.333in, standard 16:9
export const SLIDE_H = 720
export const emu = (px) => Math.round(px * EMU)
export const pt = (n) => Math.round(n * 100)   // OOXML font size unit
export const ptToPx = (n) => n * 4 / 3

export const escXml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  // XML 1.0 forbids these outright — PowerPoint reports a corrupt file, not
  // a stray character, so they are dropped rather than escaped.
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  + ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'

// ── shape primitives ───────────────────────────────────────────────────────

const fillOf = (fill) => (fill ? `<a:solidFill><a:srgbClr val="${fill.replace('#', '')}"/></a:solidFill>` : '<a:noFill/>')
const lineOf = (stroke, w = 1) => (stroke
  ? `<a:ln w="${emu(w)}"><a:solidFill><a:srgbClr val="${stroke.replace('#', '')}"/></a:solidFill></a:ln>`
  : '<a:ln><a:noFill/></a:ln>')

/** Rectangle / rounded rectangle / line. `radius` is in px. */
export function shape(id, { x, y, w, h, fill, stroke, strokeW = 1, radius = 0, rot }) {
  const geom = radius
    ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round((radius / Math.min(w, h)) * 100000)}"/></a:avLst></a:prstGeom>`
    : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm${rot ? ` rot="${rot}"` : ''}><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`
    + `${geom}${fillOf(fill)}${lineOf(stroke, strokeW)}</p:spPr>`
    + '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>'
}

/** The deck's two typefaces (typeface correction, 2026-12-02): Public Sans for
 *  headings and the score, Hanken Grotesk for everything else. */
export const FACE = { heading: 'Public Sans', body: 'Hanken Grotesk' }

/**
 * One paragraph inside a text box.
 * `runs` is [{ t, b, i, color, size }] so a bold lead-in can share a line.
 * `heading: true` sets it in Public Sans.
 */
export function para(runs, o = {}) {
  const {
    size = 12, color = '#231F20', align = 'l', bullet, indent = 0,
    lh = 1.35, after = 4, before = 0, bold = false, italic = false, heading = false,
  } = o
  const face = heading ? FACE.heading : FACE.body
  const marL = bullet ? 200000 + indent * 200000 : indent * 200000
  const buXml = bullet === 'num'
    ? `<a:buFont typeface="${face}"/><a:buAutoNum type="arabicPeriod"/>`
    : bullet
      ? `<a:buSzPct val="85000"/><a:buFont typeface="${face}"/><a:buChar char="${bullet === 'sub' ? '–' : '•'}"/>`
      : '<a:buNone/>'
  // Exact point spacing, not spcPct: a percentage multiplies the font's own
  // line height (~1.2x the point size), so a caller asking for 1.35 would get
  // ~1.62 and every height calculated against it would come up short.
  const pPr = `<a:pPr marL="${marL}"${bullet ? ' indent="-200000"' : ''} algn="${align}">`
    + `<a:lnSpc><a:spcPts val="${Math.round(size * lh * 100)}"/></a:lnSpc>`
    + (before ? `<a:spcBef><a:spcPts val="${Math.round(before * 100)}"/></a:spcBef>` : '')
    + `<a:spcAft><a:spcPts val="${Math.round(after * 100)}"/></a:spcAft>${buXml}</a:pPr>`

  const body = (runs.length ? runs : [{ t: '' }]).map((rn) => {
    const rPr = `<a:rPr lang="en-GB" sz="${pt(rn.size ?? size)}"`
      + `${(rn.b ?? bold) ? ' b="1"' : ''}${(rn.i ?? italic) ? ' i="1"' : ''} dirty="0">`
      + `<a:solidFill><a:srgbClr val="${String(rn.color ?? color).replace('#', '')}"/></a:solidFill>`
      + `<a:latin typeface="${face}"/><a:cs typeface="${face}"/></a:rPr>`
    return `<a:r>${rPr}<a:t>${escXml(rn.t)}</a:t></a:r>`
  }).join('')
  return `<a:p>${pPr}${body}</a:p>`
}

/** Text box. `anchor` is t | ctr | b. */
export function textBox(id, { x, y, w, h, paras, anchor = 't', pad = 0, wrapText = true }) {
  const ins = emu(pad)
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`
    + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
    + `<p:txBody><a:bodyPr wrap="${wrapText ? 'square' : 'none'}" lIns="${ins}" tIns="${ins}" rIns="${ins}" bIns="${ins}"`
    + ` anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras.join('')}</p:txBody></p:sp>`
}

/** Native PowerPoint table — stays editable, unlike an image of one. */
export function table(id, { x, y, w, cols, rows, headFill = '#E8F6F7', size = 10 }) {
  const total = cols.reduce((a, b) => a + b, 0)
  const grid = cols.map((c) => `<a:gridCol w="${emu((c / total) * w)}"/>`).join('')
  const rowH = 26

  const cell = (txt, isHead, colFill) => {
    const runs = [{ t: String(txt ?? ''), color: '#231F20' }]
    return '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>'
      + para(runs, { size, lh: 1.25, after: 0, align: 'l' })
      + '</a:txBody><a:tcPr marL="68580" marR="68580" marT="45720" marB="45720" anchor="t">'
      // All four edges are set explicitly. Leaving any of them unset lets
      // PowerPoint's built-in table style draw its heavy black outer border,
      // which is nothing like the hairline grid the report uses everywhere else.
      + ['L', 'R', 'T', 'B'].map((side) =>
        `<a:ln${side} w="9525"><a:solidFill><a:srgbClr val="EBEBEB"/></a:solidFill></a:ln${side}>`).join('')
      + fillOf(isHead ? headFill : (colFill ?? '#ffffff'))
      + '</a:tcPr></a:tc>'
  }

  const trs = rows.map((cells, ri) =>
    `<a:tr h="${emu(rowH)}">${cols.map((_, ci) => cell(cells[ci], ri === 0)).join('')}</a:tr>`).join('')

  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/>`
    + '<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
    + `<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(rows.length * rowH)}"/></p:xfrm>`
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>'
    + '<a:tblPr firstRow="1"/>'
    + `<a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}

// ── package parts ──────────────────────────────────────────────────────────

export const slideXml = (shapes) => XML
  + `<p:sld ${NS_P}><p:cSld><p:spTree>`
  + '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
  + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
  + '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
  + `${shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`

const rels = (list) => XML
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + list.map((rl, i) => `<Relationship Id="rId${i + 1}" Type="${rl.type}" Target="${rl.target}"/>`).join('')
  + '</Relationships>'

const R = {
  officeDoc: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
  master: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  layout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  font: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font',
}

const THEME = XML
  + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PointZero">'
  + '<a:themeElements><a:clrScheme name="PointZero">'
  + '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>'
  + '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'
  + '<a:dk2><a:srgbClr val="111827"/></a:dk2><a:lt2><a:srgbClr val="F5F6F8"/></a:lt2>'
  + '<a:accent1><a:srgbClr val="4F46E5"/></a:accent1><a:accent2><a:srgbClr val="E11D48"/></a:accent2>'
  + '<a:accent3><a:srgbClr val="0284C7"/></a:accent3><a:accent4><a:srgbClr val="059669"/></a:accent4>'
  + '<a:accent5><a:srgbClr val="F59E0B"/></a:accent5><a:accent6><a:srgbClr val="7C3AED"/></a:accent6>'
  + '<a:hlink><a:srgbClr val="0284C7"/></a:hlink><a:folHlink><a:srgbClr val="6B7280"/></a:folHlink>'
  + '</a:clrScheme><a:fontScheme name="PointZero">'
  + '<a:majorFont><a:latin typeface="' + FACE.heading + '"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>'
  + '<a:minorFont><a:latin typeface="' + FACE.body + '"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>'
  + '</a:fontScheme><a:fmtScheme name="PointZero"><a:fillStyleLst>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)
  + '</a:fillStyleLst><a:lnStyleLst>'
  + ('<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    + '<a:prstDash val="solid"/></a:ln>').repeat(3)
  + '</a:lnStyleLst><a:effectStyleLst>'
  + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)
  + '</a:effectStyleLst><a:bgFillStyleLst>'
  + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)
  + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'

const EMPTY_TREE = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
  + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
  + '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>'

const MASTER = XML
  + `<p:sldMaster ${NS_P}><p:cSld><p:bg><p:bgPr>`
  + '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'
  + `${EMPTY_TREE}</p:cSld>`
  + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2"'
  + ' accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
  + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
  + '<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>'

const LAYOUT = XML
  + `<p:sldLayout ${NS_P} type="blank" preserve="1">`
  + `<p:cSld name="Blank">${EMPTY_TREE}</p:cSld>`
  + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'

/**
 * Zip the parts into a .pptx Blob.
 * @param {string[]} slides — slide XML documents, in order.
 * @param {{ typeface: string, bytes: Uint8Array }[]} [o.fonts] — Regular faces to embed
 *   (Embedded OpenType, the .fntdata PowerPoint writes), so the deck shows its
 *   own typefaces on a computer that does not have them (typeface correction,
 *   2026-12-02).
 */
export async function packPptx(slides, { title = 'Presentation', author = 'PointZero', fonts = [] } = {}) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const n = slides.length

  zip.file('[Content_Types].xml', XML
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
    + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
    + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
    + (fonts.length ? '<Default Extension="fntdata" ContentType="application/x-fontdata"/>' : '')
    + '</Types>')

  zip.file('_rels/.rels', rels([
    { type: R.officeDoc, target: 'ppt/presentation.xml' },
    { type: R.core, target: 'docProps/core.xml' },
    { type: R.app, target: 'docProps/app.xml' },
  ]))

  zip.file('docProps/core.xml', XML
    + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
    + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${escXml(title)}</dc:title><dc:creator>${escXml(author)}</dc:creator>`
    + `<cp:lastModifiedBy>${escXml(author)}</cp:lastModifiedBy></cp:coreProperties>`)

  zip.file('docProps/app.xml', XML
    + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
    + `<Application>PointZero</Application><Slides>${n}</Slides></Properties>`)

  zip.file('ppt/presentation.xml', XML
    + `<p:presentation ${NS_P} saveSubsetFonts="1"${fonts.length ? ' embedTrueTypeFonts="1"' : ''}>`
    + '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
    + `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst>`
    + `<p:sldSz cx="${emu(SLIDE_W)}" cy="${emu(SLIDE_H)}"/>`
    + '<p:notesSz cx="6858000" cy="9144000"/>'
    // After the master, the slides and the theme, so the font relationships are rId n+3 on.
    + (fonts.length ? `<p:embeddedFontLst>${fonts.map((f, i) => `<p:embeddedFont><p:font typeface="${escXml(f.typeface)}" pitchFamily="2" charset="0"/><p:regular r:id="rId${n + 3 + i}"/></p:embeddedFont>`).join('')}</p:embeddedFontLst>` : '')
    + '</p:presentation>')

  zip.file('ppt/_rels/presentation.xml.rels', rels([
    { type: R.master, target: 'slideMasters/slideMaster1.xml' },
    ...slides.map((_, i) => ({ type: R.slide, target: `slides/slide${i + 1}.xml` })),
    { type: R.theme, target: 'theme/theme1.xml' },
    ...fonts.map((_, i) => ({ type: R.font, target: `fonts/font${i + 1}.fntdata` })),
  ]))
  fonts.forEach((f, i) => zip.file(`ppt/fonts/font${i + 1}.fntdata`, f.bytes))

  zip.file('ppt/theme/theme1.xml', THEME)
  zip.file('ppt/slideMasters/slideMaster1.xml', MASTER)
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([
    { type: R.layout, target: '../slideLayouts/slideLayout1.xml' },
    { type: R.theme, target: '../theme/theme1.xml' },
  ]))
  zip.file('ppt/slideLayouts/slideLayout1.xml', LAYOUT)
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([
    { type: R.master, target: '../slideMasters/slideMaster1.xml' },
  ]))

  slides.forEach((xml, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, xml)
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([
      { type: R.layout, target: '../slideLayouts/slideLayout1.xml' },
    ]))
  })

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
}
