// src/pointzero/core/claudeView.js: What the simulated Claude connector may
// read in an anonymized client project. One masker serves the preview dialog
// and the simulated Claude's own records, so both show the same thing: No
// client name, no person's name, no email, no phone number, no web address,
// no file name, no word-for-word quote from a file and none of .0's notes on
// a file. Pure: No React, no storage.

import { maskClient, aliasOf, DEFAULT_ALIAS, INTAKE_FIELDS } from './clientDiscovery.js'
import { register } from './hypotheses.js'
import { conflictsOf } from './conflicts.js'
import { threadsOf } from './comments.js'
import { SECTIONS } from './discovery.js'
import { OWNER } from './team.js'

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const atSentenceStart = (whole, offset) => offset === 0 || /[.!?]\s+$/.test(whole.slice(0, offset))

// ── People ───────────────────────────────────────────────────────────────────

const ROLE_WORDS = new Set(['director', 'manager', 'officer', 'head', 'lead', 'chief', 'vp', 'president', 'operations', 'team', 'board', 'owner', 'sponsor', 'planner', 'supervisor'])
// One word of a name in any alphabet: A capital, then lower-case letters,
// with an inner capital after Mc, O' or a hyphen ("McDonald", "O'Brien",
// "Smith-Jones"). Each inner part starts with a capital or a mark, so the
// pattern never backtracks without end. The first word needs a lower-case
// letter, so "IT" or "COO" is never a name.
const WORD = String.raw`\p{Lu}\p{Ll}*(?:(?:['’-]\p{Lu}?|\p{Lu})\p{Ll}+)*`
const NAME_SHAPE = new RegExp(String.raw`^(?=\S*\p{Ll})${WORD}(?:\s+${WORD}\.?){1,2}$`, 'u')
// Word edges for names, Unicode aware, so "Ana" never catches "Anaïs".
const BEFORE = String.raw`(?<![\p{L}\p{N}_])`
const AFTER = String.raw`(?![\p{L}\p{N}_])`
const BRACKET = /^(.*?)\s*\(([^)]*)\)\s*$/

// A plural role word ("Store Managers") is a group, not a person.
const isRoleWord = (w) => {
  const x = w.replace(/[.,]$/, '').toLowerCase()
  return ROLE_WORDS.has(x) || ROLE_WORDS.has(x.replace(/s$/, ''))
}
const isName = (s) => NAME_SHAPE.test(s) && !s.split(/\s+/).some(isRoleWord)

/** A part as a person, `{ name, role }`, or null when it is a role or group. */
function personPart(raw) {
  const part = raw.replace(/\s+/g, ' ')
  const b = BRACKET.exec(part)
  if (b && isName(b[1].trim())) return { name: b[1].trim(), role: b[2].trim() || null }
  return isName(part) ? { name: part, role: null } : null
}

/** The people named in a free-text line such as the intake's stakeholders. */
function peopleInLine(line) {
  const out = []
  for (const group of String(line ?? '').split(/[;\n]/)) {
    const parts = group.split(',').map((s) => s.trim()).filter(Boolean)
    for (let i = 0; i < parts.length; i += 1) {
      const p = personPart(parts[i])
      if (!p) continue
      // "Jane Doe, Operations director": The next part is her role.
      if (!p.role && i + 1 < parts.length && !personPart(parts[i + 1])) {
        p.role = parts[i + 1]
        i += 1
      }
      out.push(p)
    }
  }
  return out
}

/**
 * Everyone whose name may appear in the project, deduplicated by name: The
 * intake's stakeholders line, the stakeholder entries, the owner, then the
 * team. Interview answers hold no names (core/interviewAnswers.js keeps only
 * questions and answers), so they add no one.
 */
export function peopleOf(item, members = []) {
  const found = [...peopleInLine(item?.clientProfile?.stakeholders)]
  const entries = item?.[SECTIONS.stakeholders.store]
  for (const e of Array.isArray(entries) ? entries : []) found.push(...peopleInLine(e?.name ?? e?.text))
  for (const m of [OWNER, ...(Array.isArray(members) ? members : [])]) {
    const name = String(m?.name ?? '').trim()
    if (name) found.push({ name, role: null })
  }
  const seen = new Set()
  const list = found.filter((p) => {
    const k = p.name.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  // A role goes into the label as written, so a role that holds an email, a
  // phone number, the client's name or anyone's name counts as no role.
  const client = String(item?.clientProfile?.clientName ?? '').trim()
  return list.map((p) => (p.role && unsafeRole(p.role, client, list) ? { ...p, role: null } : p))
}

const nameWords = (name) => name.split(/\s+/).filter((w) => !/\.$/.test(w) && /^[\p{L}'’-]{3,}$/u.test(w))
const holds = (text, word) => new RegExp(`${BEFORE}${escapeRe(word).replace(/\s+/g, '\\s+')}${AFTER}`, 'iu').test(text)

function unsafeRole(role, client, people) {
  if (/@/.test(role) || role.replace(/\D/g, '').length >= 7) return true
  if (client.length >= 2 && holds(role, client)) return true
  return people.some((o) => holds(role, o.name.replace(/\.$/, '')) || nameWords(o.name).some((w) => holds(role, w)))
}

// ── The masker ───────────────────────────────────────────────────────────────

// Replacements become tokens while the text is worked on, so a later rule
// never reads into an earlier label. A token is a kind mark and two
// private-use characters that index the token table.
const MARK = { plain: '\uE000', client: '\uE001', file: '\uE002', quote: '\uE003' }
const SENTINEL = '\uE00F'
const TOKEN = /[\uE000-\uE003][\uE100-\uF0FF]{2}/g
const PRIVATE_USE = /[\uE000-\uF8FF]/g
const FILE_TOK = '(\\uE002[\\uE100-\\uF0FF]{2})'
const QUOTE_TOK = '(\\uE003[\\uE100-\\uF0FF]{2})'

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const PHONE = /(?<![\w+])(?:\+ ?)?\(?\d[\d ().-]*\d/g
// Web addresses: Anything after http(s):// or www., and a bare domain that
// ends in a common top-level domain written in lower case ("harlancole.com",
// "harlancole.co.uk/about"). Lower case only, and no word-like endings such
// as "is", "it" or "js", and a letter in its first part, so "ASP.NET",
// "Node.js", "e.g.", "3.5" and "2.co" stay.
const TLD = 'com|org|net|edu|gov|io|co|ai|app|dev|info|biz|uk|ca|au|nz|ie|de|fr|nl|es|eu|ch|se|dk|fi|pl|pt|jp|sg|hk|za|tech|online|site|store|shop|cloud|agency|group|global|health|xyz|ly|tv|fm'
const PATH = String.raw`(?:/[^\s<>"'“”()[\]{}]*)?`
const LINK = new RegExp([
  String.raw`(?<![\w@./-])(?:[Hh][Tt][Tt][Pp][Ss]?://|[Ww][Ww][Ww]\.)[^\s<>"'“”()[\]{}]+`,
  String.raw`(?<![\w@./-])(?=[A-Za-z0-9-]*[A-Za-z])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+(?:${TLD})(?![\w-]|\.[\w-])(?::\d+)?${PATH}`,
].join('|'), 'g')
// A link's own end never takes the sentence's last mark ("…harlancole.com.").
const LINK_TAIL = /[.,;:!?]+$/

// Document types a quoted file name ends in, so a name in quotes anywhere in
// the project ("Q3 pricing.pptx") is masked even when the file list is empty.
const DOC_EXT = /\.(?:pdf|docx?|pptx?|xlsx?|csv|txt|md|markdown|rtf|odt|ods|odp|key|pages|numbers|eml|msg|json|html?|xml|zip|png|jpe?g|gif|webp|heic|tiff?)$/i
const QUOTED = /["“]([^"“”\n]{1,200})["”]/g
// A quote and its file, either way round: "…" (File N), and File N: "…".
const QUOTES = [
  new RegExp(`“[^“”]{0,600}”\\s*\\(${FILE_TOK}\\)`, 'g'),
  new RegExp(`"[^"]{0,600}"\\s*\\(${FILE_TOK}\\)`, 'g'),
  new RegExp(`${FILE_TOK}:\\s*“[^“”]{0,600}”`, 'g'),
  new RegExp(`${FILE_TOK}:\\s*"[^"]{0,600}"`, 'g'),
]
// A known quote already masked, next to its file label: Keep one label.
const QUOTE_BY_FILE = [new RegExp(`${QUOTE_TOK}\\s*\\(${FILE_TOK}\\)`, 'g'), new RegExp(`${FILE_TOK}:\\s*${QUOTE_TOK}`, 'g')]

export const QUOTE_FROM_UNKNOWN = 'a client file'
// Shorter quotes would catch ordinary phrases (the same floor as quoteIn).
const QUOTE_MIN = 12
// askAboutConflict shortens a quote to 109 characters and "…".
const QUOTE_CUT = 109

/** The label of a file named by a conflict side: "File N" when it is in the list, else "a client file". */
function fileLabelOf(files, ref, fileId = null) {
  const key = String(ref ?? '').trim().toLowerCase()
  const i = (Array.isArray(files) ? files : []).findIndex((f) => (key && (String(f?.name ?? '').trim().toLowerCase() === key || String(f?.id ?? '') === String(ref)))
    || (fileId != null && String(f?.id ?? '') === String(fileId)))
  return i === -1 ? QUOTE_FROM_UNKNOWN : `File ${i + 1}`
}

const extOf = (name) => /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1] ?? null
// A stem that is one ordinary word ("plants") would mask that word all
// through the text, so only a stem with a digit, a symbol or two words counts.
const distinctive = (s) => s.length >= 3 && (/[^A-Za-z]/.test(s.replace(/^\s+|\s+$/g, '')))

/**
 * File names the project itself holds, so a name is masked even when the
 * file list is empty (still loading, an error) or stale (a file uploaded or
 * deleted since): The value of any `file` or `sourceFile` key, the `name` of
 * each entry in a `files` list, the quoted names in a "From …" source of a
 * known fact (briefFill, conflicts), and any quoted name that ends in a
 * document type. Conflict sides are read the same way, by their `file` key.
 */
function fileNamesIn(item) {
  const out = new Set()
  const add = (n) => { const s = String(n ?? '').trim(); if (s && s.length <= 200) out.add(s) }
  const quoted = (text, anyExt) => {
    for (const m of String(text).matchAll(QUOTED)) {
      const n = m[1].trim()
      if (anyExt ? extOf(n) : DOC_EXT.test(n)) add(n)
    }
  }
  const ku = item?.knownUnknown
  for (const v of Object.values(ku && typeof ku === 'object' ? ku : {})) {
    if (typeof v?.source === 'string' && /^\s*From\s/.test(v.source)) quoted(v.source, true)
  }
  const seen = new Set()
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (key === 'file' || key === 'sourceFile') add(v)
      quoted(v, false)
      return
    }
    if (!v || typeof v !== 'object' || seen.has(v)) return
    seen.add(v)
    if (Array.isArray(v)) { for (const x of v) walk(x, key === 'files' ? FILE_ENTRY : null); return }
    if (key === FILE_ENTRY && typeof v.name === 'string') add(v.name)
    for (const [k, x] of Object.entries(v)) walk(x, k)
  }
  walk(item, null)
  return [...out]
}
const FILE_ENTRY = Symbol('file entry')

/** A review item that holds .0's notes on a file (AttachmentsPanel saves them as attachment-summary items). */
export const holdsFileNotes = (r) => r?.kind === 'attachment-summary' || /^file:/.test(String(r?.target ?? ''))

/**
 * The masker for one project. `mask` gives the text Claude may read;
 * `segments` gives the same text in parts, each marked as masked or not, for
 * the preview. Counts of emails, phones and links add up across every call.
 */
export function maskerFor(item, { files = [], members = [] } = {}) {
  const alias = aliasOf(item) ?? (String(item?.anonymize?.alias ?? '').trim() || DEFAULT_ALIAS)
  const clientName = String(item?.clientProfile?.clientName ?? '').trim()
  const sentinelItem = { clientProfile: { clientName }, anonymize: { enabled: true, alias: SENTINEL } }
  const tally = { client: false, emails: 0, phones: 0, links: 0 }

  const fileList = (Array.isArray(files) ? files : []).map((f, i) => {
    const name = String(f?.name ?? '').trim()
    const ext = extOf(name)
    return { id: f?.id, name, label: `File ${i + 1}`, type: ext ? ext.toUpperCase() : 'FILE' }
  })
  // Each file name with and without its extension, longest first. A client
  // name inside a file name is already a client token when files are
  // matched, so the pattern takes either.
  const clientIn = clientName.length >= 2 ? new RegExp(escapeRe(clientName), 'gi') : null
  const filePattern = (s) => (clientIn
    ? s.split(clientIn).map(escapeRe).join(`(?:${escapeRe(clientName)}|\\uE001[\\uE100-\\uF0FF]{2})`)
    : escapeRe(s))
  const formsOf = (name, label) => {
    const forms = []
    if (name && (extOf(name) || distinctive(name))) forms.push(name)
    const stem = extOf(name) ? name.slice(0, -(extOf(name).length + 1)).trim() : ''
    if (stem && distinctive(stem)) forms.push(stem)
    return forms.map((form) => ({ form, label }))
  }
  // Files a conflict names, or the project quotes, that are not in the list
  // (deleted, uploaded since, or a list that failed to load) are masked too,
  // as "a client file".
  const sides = conflictsOf(item).flatMap((c) => (Array.isArray(c?.sides) ? c.sides : [])).filter((s) => s?.file)
  const known = new Set(fileList.flatMap((f) => [f.name.toLowerCase(), String(f.id ?? '')]))
  const named = [...sides.map((s) => String(s.file).trim()), ...fileNamesIn(item)]
  const missing = [...new Set(named.filter((n) => n && !known.has(n.toLowerCase())))]
  const fileForms = [
    ...fileList.flatMap((f) => formsOf(f.name, f.label)),
    ...missing.flatMap((n) => formsOf(n, QUOTE_FROM_UNKNOWN)),
  ].sort((a, b) => b.form.length - a.form.length)

  // Every quote a conflict holds from a file, and its 109-character cut, is
  // masked wherever a copy of it appears, with or without quote marks. Only
  // `quote` counts: A side's `value` is often an intake fact (fact and source
  // conflicts), which is the project's own text and stays readable. When a
  // value is the quote itself (a hypothesis's document side), the quote
  // covers it. claudeView still replaces each side's value in the conflict.
  const quoteForms = []
  for (const s of sides) {
    const label = fileLabelOf(files, s.file, s.fileId)
    for (const q of [s.quote].map((x) => String(x ?? '').trim().replace(/^["'“]+|["'”]+$/g, '').trim())) {
      if (q.length < QUOTE_MIN) continue
      const flex = (t) => t.trim().split(/\s+/).map(escapeRe).join('\\s+')
      quoteForms.push({ len: q.length, re: new RegExp(`(?:[“"]\\s*)?${flex(q)}(?:\\s*[”"])?`, 'g'), label })
      if (q.length > QUOTE_CUT + 1) quoteForms.push({ len: QUOTE_CUT, re: new RegExp(`(?:[“"]\\s*)?${flex(q.slice(0, QUOTE_CUT))}\\s*(?:…|\\.\\.\\.)(?:\\s*[”"])?`, 'g'), label })
    }
  }
  quoteForms.sort((a, b) => b.len - a.len)

  let roleless = 0
  const people = peopleOf(item, members).map((p) => ({
    name: p.name,
    label: p.role ? `the ${p.role}` : `Person ${(roleless += 1)}`,
  }))
  const fullNames = [...people].sort((a, b) => b.name.length - a.name.length)
  // First names and surnames of known full names, whole words of 3 or more
  // letters, never an initial. The first person to use a word keeps it.
  const partNames = []
  for (const p of people) {
    if (p.name.split(/\s+/).length < 2) continue
    for (const w of nameWords(p.name)) {
      if (!partNames.some((x) => x.word === w)) partNames.push({ word: w, label: p.label })
    }
  }

  function run(input) {
    const table = []
    const token = (text, kind = 'plain') => {
      const i = table.push(text) - 1
      return MARK[kind] + String.fromCharCode(0xE100 + (i >> 12), 0xE100 + (i & 0xFFF))
    }
    const label = (text, whole, offset) => (atSentenceStart(whole, offset) ? capital(text) : text)
    let s = String(input).replace(PRIVATE_USE, '')

    // Known quotes from client files go first, while their words are still
    // as written: A name or figure inside them would otherwise change them.
    for (const { re, label: ql } of quoteForms) {
      s = s.replace(re, (_m, offset, whole) => token(label(`a quote from ${ql}`, whole, offset), 'quote'))
    }

    // Emails are set aside first, so a name inside an address cannot break
    // it apart before it is masked as a whole.
    s = s.replace(EMAIL, () => { tally.emails += 1; return token('[email]') })
    // Web addresses next, whole, before a name inside one can break it apart.
    s = s.replace(LINK, (m) => {
      const tail = LINK_TAIL.exec(m)?.[0] ?? ''
      tally.links += 1
      return token('[link]') + tail
    })

    // 1. The client's name, by maskClient's own rule (case, whole words, possessives).
    if (clientName.length >= 2) {
      const marked = maskClient(s, sentinelItem)
      if (marked.includes(SENTINEL)) {
        tally.client = true
        let out = ''
        let last = 0
        for (let i = marked.indexOf(SENTINEL); i !== -1; i = marked.indexOf(SENTINEL, i + 1)) {
          out += marked.slice(last, i) + token(label(alias, marked, i), 'client')
          last = i + 1
        }
        s = out + marked.slice(last)
      }
    }

    // 2. File names.
    for (const { form, label: fl } of fileForms) {
      s = s.replace(new RegExp(`(?<![\\w])${filePattern(form)}(?![\\w])`, 'gi'), () => token(fl, 'file'))
    }

    // 3. Full names. A multi-word name in any case; a one-word name as
    // written or in capitals, so "Will" does not catch "will".
    for (const p of fullNames) {
      const bare = p.name.replace(/\.$/, '')
      const dotted = bare !== p.name
      const multi = /\s/.test(bare)
      const body = multi ? bare.split(/\s+/).map(escapeRe).join('\\s+') : `(?:${escapeRe(bare)}|${escapeRe(bare.toUpperCase())})`
      const re = new RegExp(`${BEFORE}${body}${dotted ? '\\.?' : ''}${AFTER}`, multi ? 'giu' : 'gu')
      s = s.replace(re, (m, offset, whole) => {
        const t = token(label(p.label, whole, offset))
        // "Ask Kel A. Then…": The name's full stop also ends the sentence.
        const rest = whole.slice(offset + m.length)
        return m.endsWith('.') && /^(?:\s+\p{Lu}|[^\S\n]*\n)/u.test(rest) ? `${t}.` : t
      })
    }

    // 4. First names and surnames on their own, as written or in capitals.
    for (const { word, label: pl } of partNames) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}_'’-])(?:${escapeRe(word)}|${escapeRe(word.toUpperCase())})${AFTER}`, 'gu')
      s = s.replace(re, (_m, offset, whole) => token(label(pl, whole, offset)))
    }

    // 5. Emails were set aside above. 6. Phones: A leading + with at least
    // 7 digits, or 10 or more digits; commas end a run, so money stays.
    s = s.replace(PHONE, (m) => {
      const digits = m.replace(/\D/g, '').length
      if (!((m.startsWith('+') && digits >= 7) || digits >= 10)) return m
      tally.phones += 1
      return token('[phone]')
    })

    // 7. A quote next to a file label, before or after it, becomes one label.
    for (const re of QUOTES) {
      s = s.replace(re, (_m, fileTok, offset, whole) => token(label(`a quote from ${table[tokenIndex(fileTok)]}`, whole, offset), 'quote'))
    }
    for (const re of QUOTE_BY_FILE) {
      s = s.replace(re, (_m, a, b, offset, whole) => {
        const quoteTok = a.startsWith(MARK.quote) ? a : b
        return token(label(table[tokenIndex(quoteTok)].replace(/^A quote/, 'a quote'), whole, offset), 'quote')
      })
    }
    return { s, table }
  }

  const tokenIndex = (t) => ((t.charCodeAt(1) - 0xE100) << 12) + (t.charCodeAt(2) - 0xE100)

  function segments(text) {
    if (text == null) return []
    const { s, table } = run(text)
    const out = []
    let last = 0
    for (const m of s.matchAll(TOKEN)) {
      if (m.index > last) out.push({ text: s.slice(last, m.index), masked: false })
      out.push({ text: table[tokenIndex(m[0])], masked: true })
      last = m.index + m[0].length
    }
    if (last < s.length) out.push({ text: s.slice(last), masked: false })
    return out
  }

  return {
    mask: (text) => (text == null ? text : segments(text).map((x) => x.text).join('')),
    segments,
    files: fileList.map(({ id, label, type }) => ({ id, label, type })),
    people,
    counts: () => ({ client: tally.client ? 1 : 0, people: people.length, emails: tally.emails, phones: tally.phones, links: tally.links, files: fileList.length }),
  }
}

// ── The masked view ──────────────────────────────────────────────────────────

/**
 * Everything Claude may read in the project: A deep copy with every string
 * masked, conflict sides that quote a file reduced to "a quote from File N",
 * file labels and types only, comments and activities masked. .0's notes on
 * each file (review items of kind attachment-summary, or aimed at a file) are
 * left out whole: They hold names, roles and quotes from the file.
 */
export function claudeView(item, { files = [], members = [], activities = [] } = {}) {
  const m = maskerFor(item, { files, members })
  const walk = (v) => (typeof v === 'string' ? m.mask(v)
    : Array.isArray(v) ? v.map(walk)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
        : v)
  const readable = item && Array.isArray(item.reviewItems) ? { ...item, reviewItems: item.reviewItems.filter((r) => !holdsFileNotes(r)) } : item
  const project = walk(readable ?? {})

  if (Array.isArray(project.conflicts)) {
    project.conflicts = conflictsOf(item).map((c, ci) => {
      const masked = project.conflicts[ci]
      if (!Array.isArray(c?.sides)) return masked
      return {
        ...masked,
        sides: c.sides.map((side, si) => {
          const out = { ...masked.sides[si] }
          if (!side?.file) return out
          // The side's label is often the file name itself (briefFill, conflictCheck).
          const fileLabel = fileLabelOf(files, side.file, side.fileId)
          delete out.quote
          out.value = `a quote from ${fileLabel}`
          out.file = fileLabel
          out.label = fileLabel
          return out
        }),
      }
    })
  }

  return {
    project,
    files: m.files.map(({ label, type }) => ({ label, type })),
    // The project copy already holds the masked threads; reading them from it
    // keeps each email and phone counted once.
    comments: threadsOf(project),
    activities: (Array.isArray(activities) ? activities : []).map(walk),
    counts: m.counts(),
  }
}

// ── The preview ──────────────────────────────────────────────────────────────

const has = (v) => typeof v === 'string' && v.trim() !== ''
const firstText = (e) => ['text', 'title', 'name', 'label'].map((k) => e?.[k]).find(has) ?? null

/** The view as the preview dialog lists it, in sections, leaving out empty ones. */
export function previewSections(view) {
  const p = view?.project ?? {}
  const out = []
  const add = (key, label, lines) => { if (lines.length) out.push({ key, label, lines }) }

  const profile = p.clientProfile ?? {}
  add('define', 'Define', INTAKE_FIELDS.filter((f) => f.key !== 'clientName' && has(profile[f.key])).map((f) => `${f.label}: ${profile[f.key].trim()}`))

  for (const sec of Object.values(SECTIONS)) {
    const list = Array.isArray(p[sec.store]) ? p[sec.store] : []
    add(sec.key, sec.title, list.map(firstText).filter(Boolean))
  }

  add('hypotheses', 'Hypotheses & validation plan', register(p).map((h) => h?.text).filter(has))

  add('conflicts', 'Conflicts', conflictsOf(p).flatMap((c) => [
    ...(has(c?.about) ? [c.about] : []),
    ...(Array.isArray(c?.sides) ? c.sides.map((s) => s?.value).filter(has) : []),
  ]))

  const comments = (Array.isArray(view?.comments) ? view.comments : []).flatMap((t) => (Array.isArray(t?.messages) ? t.messages : []).map((msg) => msg?.text).filter(has))
  const acts = (Array.isArray(view?.activities) ? view.activities : []).map((a) => [a?.title, a?.body].filter(has).join(': ')).filter(has)
  add('comments', 'Comments and activities', [...comments, ...acts])
  return out
}
