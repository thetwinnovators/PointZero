// src/pointzero/core/whereToLook.js — Research sources when web search is not
// there to do it (user, 2026-12-08): where to look, and searches to run
// yourself.
//
// Where to look comes from a fixed list kept here: public bodies, academic
// indexes and recognised research groups. Never chosen or written by a model,
// so no address is made up, and no blogs or forums. Each link is the site's
// home or search page: no project text goes into an address.
//
// The searches are built by code from the project: its industry (or its
// problem) and its highest-priority open hypotheses. The client's name is
// left out always; the rest is masked when Anonymize is on. Pure.

import { isClientProject, maskClient } from './clientDiscovery.js'
import { register, isPending, priorityOf, OPEN_STATUSES, hypothesisRefs, disputedIds } from './hypotheses.js'

/**
 * The fixed list. `topics` are words that match a project's industry or
 * problem; `regions` limit a statistics office to projects that name its
 * country. `always` entries suit any project.
 */
export const SOURCE_DIRECTORY = [
  // Academic indexes
  { key: 'scholar', name: 'Google Scholar', url: 'https://scholar.google.com', kind: 'Academic index', why: 'Peer-reviewed papers, theses and books across every field.', always: true },
  { key: 'semantic', name: 'Semantic Scholar', url: 'https://www.semanticscholar.org', kind: 'Academic index', why: 'Research papers with their citations, free to search.', always: true },
  { key: 'pubmed', name: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov', kind: 'Academic index', why: 'Medical and health research from the US National Library of Medicine.', topics: ['health', 'medical', 'medicine', 'clinic', 'hospital', 'patient', 'pharmacy', 'dental', 'care', 'fitness', 'gym', 'wellbeing', 'nutrition', 'physio', 'therapy', 'mental'] },
  { key: 'ssrn', name: 'SSRN', url: 'https://www.ssrn.com', kind: 'Academic index', why: 'Working papers in economics, finance, law and management.', topics: ['finance', 'financial', 'bank', 'insurance', 'reinsurance', 'law', 'legal', 'economics', 'accounting', 'investment', 'management', 'pricing'] },
  // Research groups and recognised industry bodies
  { key: 'nngroup', name: 'Nielsen Norman Group', url: 'https://www.nngroup.com', kind: 'Research group', why: 'Usability research and guidance from user studies.', always: true },
  { key: 'baymard', name: 'Baymard Institute', url: 'https://baymard.com', kind: 'Research group', why: 'Large-scale usability research on online shopping and checkout.', topics: ['retail', 'shop', 'ecommerce', 'e-commerce', 'checkout', 'store', 'online', 'booking', 'subscription', 'membership'] },
  { key: 'wai', name: 'W3C Web Accessibility Initiative', url: 'https://www.w3.org/WAI/', kind: 'Standards body', why: 'The web accessibility standards and how to meet them.', topics: ['accessibility', 'accessible', 'disability', 'screen', 'website', 'app', 'digital', 'public'] },
  { key: 'pew', name: 'Pew Research Center', url: 'https://www.pewresearch.org', kind: 'Research group', why: 'Surveys on how people use technology, media and services.', topics: ['technology', 'digital', 'social', 'media', 'online', 'internet', 'mobile', 'app', 'consumer'] },
  { key: 'swissre', name: 'Swiss Re Institute', url: 'https://www.swissre.com/institute/', kind: 'Research group', why: 'Research on insurance and reinsurance markets.', topics: ['insurance', 'reinsurance', 'insurer', 'underwriting', 'claims', 'risk'] },
  { key: 'iii', name: 'Insurance Information Institute', url: 'https://www.iii.org', kind: 'Research group', why: 'Facts and statistics on the insurance industry.', topics: ['insurance', 'reinsurance', 'insurer', 'claims', 'policy'] },
  { key: 'naic', name: 'NAIC', url: 'https://content.naic.org', kind: 'Regulator', why: 'US insurance regulators: market data and consumer research.', topics: ['insurance', 'reinsurance', 'insurer'], regions: ['us'] },
  { key: 'bis', name: 'Bank for International Settlements', url: 'https://www.bis.org', kind: 'International body', why: 'Research and statistics on banking and financial markets.', topics: ['bank', 'banking', 'finance', 'financial', 'payments', 'fintech', 'lending'] },
  { key: 'fca', name: 'Financial Conduct Authority', url: 'https://www.fca.org.uk', kind: 'Regulator', why: 'UK financial services rules and consumer research.', topics: ['bank', 'finance', 'financial', 'insurance', 'lending', 'payments', 'investment'], regions: ['uk'] },
  { key: 'sec', name: 'US Securities and Exchange Commission', url: 'https://www.sec.gov', kind: 'Regulator', why: 'Company filings and market rules in the US.', topics: ['finance', 'financial', 'investment', 'listed', 'company', 'reinsurance', 'insurance'], regions: ['us'] },
  { key: 'who', name: 'World Health Organization: data', url: 'https://www.who.int/data', kind: 'International body', why: 'Global health statistics.', topics: ['health', 'medical', 'patient', 'hospital', 'care', 'disease'] },
  { key: 'cdc', name: 'CDC', url: 'https://www.cdc.gov', kind: 'Government', why: 'US public health data, including physical activity.', topics: ['health', 'fitness', 'gym', 'exercise', 'patient', 'care'], regions: ['us'] },
  { key: 'nhs', name: 'NHS England: statistics', url: 'https://www.england.nhs.uk/statistics/', kind: 'Government', why: 'Official statistics on NHS services in England.', topics: ['health', 'patient', 'hospital', 'clinic', 'pharmacy', 'dental', 'care', 'physio'], regions: ['uk'] },
  { key: 'sportengland', name: 'Sport England', url: 'https://www.sportengland.org', kind: 'Government', why: 'How often adults in England exercise, and where.', topics: ['fitness', 'gym', 'sport', 'exercise', 'leisure', 'membership'], regions: ['uk'] },
  { key: 'nces', name: 'National Center for Education Statistics', url: 'https://nces.ed.gov', kind: 'Government', why: 'US education statistics.', topics: ['education', 'school', 'student', 'university', 'learning', 'teacher', 'training'], regions: ['us'] },
  { key: 'iea', name: 'International Energy Agency', url: 'https://www.iea.org', kind: 'International body', why: 'Energy markets and policy data.', topics: ['energy', 'electricity', 'utility', 'solar', 'oil', 'gas', 'power'] },
  { key: 'fao', name: 'FAO', url: 'https://www.fao.org', kind: 'International body', why: 'Food and agriculture statistics from the United Nations.', topics: ['food', 'farm', 'agriculture', 'restaurant', 'grocery', 'hospitality'] },
  { key: 'nist', name: 'NIST', url: 'https://www.nist.gov', kind: 'Government', why: 'US standards for technology, security and measurement.', topics: ['security', 'cyber', 'software', 'data', 'technology', 'privacy'] },
  // Statistics offices by country, then international
  { key: 'census', name: 'US Census Bureau', url: 'https://www.census.gov', kind: 'Government', why: 'Official US statistics on people, business and the economy.', regions: ['us'], stats: true },
  { key: 'bls', name: 'US Bureau of Labor Statistics', url: 'https://www.bls.gov', kind: 'Government', why: 'US jobs, wages, prices and spending.', regions: ['us'], stats: true },
  { key: 'ons', name: 'Office for National Statistics', url: 'https://www.ons.gov.uk', kind: 'Government', why: 'Official UK statistics on people, business and the economy.', regions: ['uk'], stats: true },
  { key: 'eurostat', name: 'Eurostat', url: 'https://ec.europa.eu/eurostat', kind: 'Government', why: 'Official statistics for the European Union.', regions: ['eu'], stats: true },
  { key: 'statcan', name: 'Statistics Canada', url: 'https://www.statcan.gc.ca', kind: 'Government', why: 'Official statistics for Canada.', regions: ['ca'], stats: true },
  { key: 'abs', name: 'Australian Bureau of Statistics', url: 'https://www.abs.gov.au', kind: 'Government', why: 'Official statistics for Australia.', regions: ['au'], stats: true },
  { key: 'oecd', name: 'OECD', url: 'https://www.oecd.org', kind: 'International body', why: 'Comparable statistics and research across 38 countries.', stats: true, regions: ['any'] },
  { key: 'worldbank', name: 'World Bank Open Data', url: 'https://data.worldbank.org', kind: 'International body', why: 'Free statistics on every country.', stats: true, regions: ['any'] },
]

const REGION_RE = [
  ['us', /\b(united states|u\.?s\.?a?|america|american)\b/i],
  ['uk', /\b(united kingdom|u\.?k\.?|england|scotland|wales|britain|british|northern ireland)\b/i],
  ['eu', /\b(europe|european|eu|germany|france|spain|italy|netherlands|ireland|belgium|sweden|denmark|poland|austria|portugal)\b/i],
  ['ca', /\b(canada|canadian)\b/i],
  ['au', /\b(australia|australian)\b/i],
]

const STOP = new Set(('a an and are as at be been being but by can could do does for from had has have how if in into is it its '
  + 'may might more most not of on or our over so such than that the their them then there these they this those to under up was '
  + 'we were what when where which who will with would you your believe believes because if lead leads leading improve improved '
  + 'improving better increase reduce reduced reducing make makes making help helps get gets users user client clients customer '
  + 'customers will want need needs also each every very much many some any all one two first new use using used able via per '
  // Hedges and generic nouns make weak search terms.
  + 'primary main key major explicitly likely currently current significant significantly challenge challenges issue issues '
  + 'problem problems related stated mentioned existing often really especially mainly mostly already lack lacks due based '
  + 'top causing cause causes well generate follow etc').split(' '))

// "performance-related" counts as "performance".
const words = (text) => (String(text ?? '').toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? [])
  .map((w) => w.replace(/-(related|based|driven|focused|heavy|led)$/, '').replace(/^-+|-+$/g, ''))
  .filter((w) => w.length > 2)

/** The words a project is about, for matching the list: industry first, then its problem. */
function topicText(item) {
  const p = item?.clientProfile ?? {}
  return [p.industry, p.problemYours, item?.problemStatement, item?.title, p.channels].filter(Boolean).join(' ')
}

/** Which country's statistics fit: from the client's geography, else 'any'. */
export function regionOf(item) {
  const where = [item?.clientProfile?.geography, item?.clientProfile?.industry].filter(Boolean).join(' ')
  for (const [key, re] of REGION_RE) if (re.test(where)) return key
  return 'any'
}

/**
 * Up to `max` places to look, from the fixed list: one or two statistics
 * offices for the region, the sources matching the project's topic (most
 * matched words first), then the general ones.
 * @returns {Array<{ key, name, url, kind, why }>}
 */
export function whereToLook(item, { max = 6 } = {}) {
  const region = regionOf(item)
  const topic = new Set(words(topicText(item)))
  // A match on the industry in Define always ranks above matches on words in the problem.
  const industry = new Set(words(item?.clientProfile?.industry))
  const fits = (s) => !s.regions || s.regions.includes(region) || (region === 'any' && s.regions.includes('any'))
  const hits = (set, t) => set.has(t) || [...set].some((w) => w.startsWith(t))
  const inIndustry = (s) => (s.topics ?? []).some((t) => hits(industry, t))
  const score = (s) => (s.topics ?? []).filter((t) => hits(topic, t)).length

  const stats = SOURCE_DIRECTORY.filter((s) => s.stats && fits(s) && (region === 'any' ? s.regions.includes('any') : s.regions.includes(region))).slice(0, 2)
  const matched = SOURCE_DIRECTORY.filter((s) => !s.stats && s.topics && fits(s) && score(s) > 0)
  const byIndustry = matched.filter(inIndustry).sort((a, b) => score(b) - score(a))
  const byProblem = matched.filter((s) => !inIndustry(s)).sort((a, b) => score(b) - score(a))
  const general = SOURCE_DIRECTORY.filter((s) => s.always)
  const out = []
  // Scholar, up to three industry sources, one statistics office, then the rest.
  for (const s of [general[0], ...byIndustry.slice(0, 3), stats[0], ...byIndustry.slice(3), stats[1], ...byProblem, ...general.slice(1)]) {
    if (s && !out.includes(s) && out.length < max) out.push(s)
  }
  return out.map(({ key, name, url, kind, why }) => ({ key, name, url, kind, why }))
}

// ── Sources you add yourself (user, 2026-12-10: "add a source") ─────────────
// Kept in their own list on the project, as you wrote them, with your name and
// the date. PointZero's own list never replaces or edits them.

/** The sources you added to Where to look, oldest first. */
export function addedPlaces(item) {
  return Array.isArray(item?.lookPlaces) ? item.lookPlaces : []
}

/** A copy of the project with one source added. Throws with a message to show. */
export function addPlace(item, { name, url, why = '', kind = '' }, now = new Date(), by = null) {
  const n = String(name ?? '').trim()
  if (!n) throw new Error('Give the source a name.')
  let link = null
  try { const p = new URL(String(url ?? '').trim()); if (p.protocol === 'http:' || p.protocol === 'https:') link = p.href } catch { /* below */ }
  if (!link) throw new Error('The link must start with http:// or https://')
  if (addedPlaces(item).some((p) => p.url === link)) throw new Error('That link is already in the list.')
  const place = {
    id: `lp_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: n.slice(0, 120),
    url: link,
    why: String(why ?? '').trim().slice(0, 300),
    kind: String(kind ?? '').trim().slice(0, 60),
    at: now.toISOString(),
    by: by ? { id: by.id ?? null, name: by.name ?? null } : null,
  }
  return { ...item, lookPlaces: [...addedPlaces(item), place], updatedAt: now.toISOString() }
}

/** A copy of the project without that source. */
export function removePlace(item, id) {
  return { ...item, lookPlaces: addedPlaces(item).filter((p) => p.id !== id), updatedAt: new Date().toISOString() }
}

/** The project's subject in a few words, safe to search with: no client name. */
function subjectOf(item) {
  const industry = String(item?.clientProfile?.industry ?? '').trim()
  if (industry) return industry.replace(/["()]/g, '').slice(0, 60)
  const kw = keywords(item, `${item?.title ?? ''} ${item?.problemStatement ?? ''}`, 3)
  return kw.join(' ')
}

/** Up to `n` content words from a text, in order, the client's name and alias left out. */
function keywords(item, text, n) {
  const name = String(item?.clientProfile?.clientName ?? '').toLowerCase()
  const alias = String(item?.anonymize?.alias ?? '').toLowerCase()
  const nameWords = new Set([...words(name), ...words(alias)])
  const out = []
  for (const w of words(maskClient(text, item))) {
    if (STOP.has(w) || nameWords.has(w) || out.includes(w)) continue
    out.push(w)
    if (out.length >= n) break
  }
  return out
}

/** Text cut at a word, with an ellipsis when cut. */
function clipWords(text, n) {
  const t = String(text ?? '').trim()
  if (t.length <= n) return t
  return `${t.slice(0, n).replace(/\s+\S*$/, '').replace(/[,;:]$/, '')}\u2026`
}

const SITES = {
  us: 'site:.gov OR site:.edu',
  uk: 'site:gov.uk OR site:ac.uk',
  eu: 'site:europa.eu',
  ca: 'site:gc.ca',
  au: 'site:gov.au OR site:edu.au',
  any: 'site:.gov OR site:.edu OR site:.org',
}

/**
 * Three to five searches to run yourself. One per high-priority open
 * hypothesis (up to three), then one for official statistics and one for
 * studies. Each says which hypothesis it checks, when it checks one.
 * @returns {Array<{ query: string, checks: string|null, about: string }>}
 */
export function searchesToRun(item, { now = new Date() } = {}) {
  const subject = subjectOf(item)
  const quoted = subject ? `"${subject}"` : ''
  const refs = hypothesisRefs(item)
  const disputed = disputedIds(item)
  const open = register(item)
    .filter((h) => !isPending(h) && OPEN_STATUSES.includes(h.status))
    .map((h) => ({ h, p: priorityOf(h, now, disputed.has(h.id)) }))
    .sort((a, b) => b.p.score - a.p.score)
    .slice(0, 3)
  const out = []
  for (const { h } of open) {
    const kw = keywords(item, String(h.statement ?? '').replace(/^we believe( that)?/i, ''), 4)
    if (kw.length < 2) continue
    out.push({
      query: [quoted, `(${kw.slice(0, 2).join(' AND ')})`, kw.slice(2).join(' '), '(study OR survey OR report)'].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
      checks: refs.get(h.id) ?? null,
      about: clipWords(maskClient(String(h.statement ?? ''), item).replace(/^we believe( that)?\s*/i, ''), 110),
    })
  }
  if (subject) {
    const region = regionOf(item)
    out.push({ query: `${quoted} (statistics OR "market size" OR survey) ${SITES[region]}`, checks: null, about: 'Official figures for the field.' })
    const problem = keywords(item, isClientProject(item) ? item?.clientProfile?.problemYours : item?.problemStatement, 3)
    // Only to make up three or more: a problem's first words make a weaker search than a hypothesis.
    if (problem.length >= 2 && out.length < 3) out.push({ query: `${quoted} ${problem.join(' ')} (research OR "case study") filetype:pdf`, checks: null, about: 'Studies on the problem itself.' })
    // Always at least three (user, 2026-12-08: 3 to 5 searches).
    if (out.length < 3) out.push({ query: `${quoted} (competitors OR alternatives OR "market leaders") (report OR review OR comparison)`, checks: null, about: 'Who else serves this, and how.' })
  }
  return out.slice(0, 5)
}
