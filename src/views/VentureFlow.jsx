// src/views/VentureFlow.jsx
import { useState, useCallback, useRef, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Telescope, Plus, RefreshCw, Trash2, PenLine, Search, Sparkles, FileText, ExternalLink, RotateCcw, Copy, HelpCircle, Layers, LayoutGrid, List, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import { ContextMenu } from '../components/ui/ContextMenu.jsx'
import { useContextMenu } from '../hooks/useContextMenu.js'
import { usePaged } from '../hooks/usePaged.js'
import { loadItems, saveItem, deleteItem, createItem } from '../venture-flow/ventureFlowStorage.js'
import ScoutProposals from '../venture-flow/ScoutProposals.jsx'
import { scoutIdeas } from '../venture-flow/ventureFlowApi.js'
import { loadSignals, loadClusters } from '../opportunity-radar/storage/radarStorage.js'
import IntelligenceTab from '../venture-intel/IntelligenceTab.jsx'
import { showToast } from '../notifications/toastStore.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import ScoreRing, { scoreColor } from './components/ScoreRing.jsx'
import FlowRing from '../components/moneyFlow/v2/FlowRing.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, Textarea } from '../components/ui/Form.jsx'
import {
  wedgeLabel, timeAgo, STATUS_BADGE,
  pillarColor, computeVerdict, computeCompositeScore, VERDICT_BADGE,
} from '../venture-flow/ventureFlowShared.js'
import { buildExplainPrompt } from '../lib/flowAI/buildExplainPrompt.js'
import { openChatWithMessage } from '../lib/chatPanelState.js'
import { POINTZERO } from '../venture-flow/edition.js'

// ── Pillar radial chart ────────────────────────────────────────────────────────

const PILLAR_ABBR = {
  Desirability:   'Des',
  Feasibility:    'Feas',
  Viability:      'Via',
  Defensibility:  'Def',
  Responsibility: 'Resp',
}

// ── Isometric cylinder bar chart ───────────────────────────────────────────────
// (pillarColor — the shared 0–10 colour scale — comes from ventureFlowShared.js)

const CYL_W  = 22   // cylinder face width
const CYL_RY = 6    // ellipse y-radius → 3-D depth
const CYL_G  = 10   // gap between cylinders
const CYL_MH = 52   // max body height (score = 10)
const CYL_B  = CYL_MH + CYL_RY + 4   // baseline y (62)

function PillarCylindersChart({ pillars }) {
  const entries = pillars ? Object.entries(pillars) : []
  if (entries.length === 0) return null

  const totalW = entries.length * (CYL_W + CYL_G) - CYL_G   // 150 for 5 pillars
  const svgH   = CYL_B + CYL_RY + 16                        // 84

  return (
    <div className="pt-2 border-t border-white/[0.05]">
      <div className="flex justify-center">
        <svg width={totalW} height={svgH} viewBox={`0 0 ${totalW} ${svgH}`}>
          {entries.map(([name, val], i) => {
            const score = typeof val?.score === 'number' ? val.score : 0
            const col   = pillarColor(score)
            const h     = Math.max(3, Math.round(CYL_MH * score / 10))
            const xOff  = i * (CYL_W + CYL_G)
            const cx    = xOff + CYL_W / 2
            const abbr  = PILLAR_ABBR[name] ?? name.slice(0, 4)

            return (
              <g key={name}>
                {/* Background track cylinder */}
                <rect x={xOff} y={CYL_B - CYL_MH} width={CYL_W} height={CYL_MH}
                  fill={col} fillOpacity={0.08} />
                <ellipse cx={cx} cy={CYL_B - CYL_MH} rx={CYL_W / 2} ry={CYL_RY}
                  fill={col} fillOpacity={0.10} />
                <ellipse cx={cx} cy={CYL_B} rx={CYL_W / 2} ry={CYL_RY}
                  fill={col} fillOpacity={0.08} />

                {/* Filled cylinder */}
                <rect x={xOff} y={CYL_B - h} width={CYL_W} height={h}
                  fill={col} fillOpacity={0.72} />
                <ellipse cx={cx} cy={CYL_B - h} rx={CYL_W / 2} ry={CYL_RY}
                  fill={col} fillOpacity={0.95} />

                {/* Score above top cap */}
                <text
                  x={cx} y={CYL_B - h - CYL_RY - 2}
                  textAnchor="middle" fontSize={8}
                  fill={col} fillOpacity={0.9} fontWeight="600" fontFamily="inherit"
                >
                  {score}
                </text>

                {/* Abbreviated label below base */}
                <text
                  x={cx} y={CYL_B + CYL_RY + 11}
                  textAnchor="middle" fontSize={8}
                  fill="rgba(255,255,255,0.4)" fontFamily="inherit"
                >
                  {abbr}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

// ── Status badge ───────────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const s = STATUS_BADGE[status] ?? STATUS_BADGE.draft
  return (
    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
      {s.label}
    </span>
  )
}

// ── Verdict badge (spec §3.2) ──────────────────────────────────────────────────
// Stored verdict wins; older sprints without one get it computed on the fly.

function itemVerdict(item) {
  if (item?.verdict) return { verdict: item.verdict, rationale: item.verdictRationale ?? '' }
  return computeVerdict(item)
}

/**
 * What the two kinds of badge mean.
 *
 * ── Why a card carries two of them ───────────────────────────────────────────
 *
 * They answer different questions and are easy to read as one: the pill says
 * how far the SPRINT got, the block says what its SCORECARD concluded. A run
 * can be Complete and still say Drop, and nothing on the card explained that.
 *
 * ── Driven by the same tables the badges are ─────────────────────────────────
 *
 * The labels and colours below come from STATUS_BADGE and VERDICT_BADGE rather
 * than being written out again, so a legend that disagrees with the thing it
 * explains is not a state this file can reach. The thresholds are quoted from
 * `computeVerdict`, which is where they are actually decided.
 */
const VERDICT_RULE = {
  BUILD:    'composite 70+, no pillar under 4, and most pillars carry evidence that is not the model\'s own',
  VALIDATE: 'composite 55+ with no pillar at or below 2 — also where Build\'s numbers are met but the evidence is the model\'s own',
  PARK:     'composite between 45 and 55',
  DROP:     'composite under 45, or any pillar at or below 2',
}

const STATUS_RULE = {
  draft:    'submitted, not yet run',
  running:  'the sprint is generating now',
  complete: 'every stage produced output',
  partial:  'some stages produced nothing',
  failed:   'the run stopped on an error',
  legacy:   'created before the staged sprint existed',
}

function BadgeLegend({ children }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      {/* The toggle shares a line with whatever the caller puts on the right;
          the panel below spans the full width. Nesting the whole thing inside
          the toolbar row left the view toggle floating against a tall panel. */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[11px] text-white/35 hover:text-white/60 transition-colors"
        >
          <HelpCircle size={11} />
          What the badges mean
          <ChevronDown size={11} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
        {children}
      </div>

      {open && (
        <div
          className="mt-3 grid gap-x-8 gap-y-4 [grid-template-columns:repeat(auto-fit,minmax(300px,1fr))] rounded-lg p-4"
          style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--color-border)' }}
        >
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] text-white/30 font-semibold mb-2">
              How far the sprint got
            </div>
            <ul className="flex flex-col gap-1.5">
              {Object.entries(STATUS_RULE).map(([k, rule]) => (
                <li key={k} className="flex items-baseline gap-2">
                  <StatusBadge status={k} />
                  <span className="text-[11.5px] text-white/50 leading-relaxed">{rule}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] text-white/30 font-semibold mb-2">
              What the scorecard concluded
            </div>
            <ul className="flex flex-col gap-1.5">
              {Object.keys(VERDICT_BADGE).map((k) => (
                <li key={k} className="flex items-baseline gap-2">
                  <VerdictBadge verdictInfo={{ verdict: k, rationale: '' }} />
                  <span className="text-[11.5px] text-white/50 leading-relaxed">{VERDICT_RULE[k]}</span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-white/30 mt-2.5 leading-relaxed">
              A sprint can be Complete and still say Drop. The pill is about the run;
              the block is about the idea.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

function VerdictBadge({ verdictInfo }) {
  if (!verdictInfo) return null
  const v = VERDICT_BADGE[verdictInfo.verdict]
  if (!v) return null
  return (
    <span
      className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-md flex-shrink-0"
      style={{ background: v.bg, color: v.color, border: `1px solid ${v.border}` }}
      title={verdictInfo.rationale || undefined}
    >
      {verdictInfo.verdict}
    </span>
  )
}

// ── SubmitCard ─────────────────────────────────────────────────────────────────

/** No min-height of its own: the grid stretches every cell to the tallest in
 *  the row, and a 160px floor made this the one card that did not match the
 *  others when a row happened to be shorter than that. */
function SubmitCard({ onSubmit }) {
  return (
    <div
      onClick={onSubmit}
      className="rounded-[9px] p-5 flex flex-col items-center justify-center gap-4 cursor-pointer transition-colors hover:border-indigo-400/40"
      style={{ background: 'transparent', border: '1px dashed rgba(99,102,241,0.25)' }}
    >
      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center"
        style={{ border: '1px solid rgba(99,102,241,0.25)' }}
      >
        <Plus size={22} className="text-indigo-400" />
      </div>
      <div className="text-center">
        <div className="text-[15px] font-semibold text-white/75">Submit a Problem</div>
        <div className="text-[12px] text-white/35 mt-1 leading-relaxed max-w-[180px]">
          Describe a market gap — Flow AI returns a scored venture concept
        </div>
      </div>
    </div>
  )
}

function scoreLabel(n) {
  if (n >= 75) return 'Strong concept'
  if (n >= 60) return 'Promising'
  if (n >= 45) return 'Early stage'
  return 'Needs rethinking'
}


// ── List view ─────────────────────────────────────────────────────────────────
// The same idea as a row rather than a tile. A card is good for browsing; a row
// is good for comparing, because the scores line up in a column and the eye can
// run down them. Both read the same item — no second source of truth.
function VentureRow({ item, onOpen, onDelete }) {
  const s = item.compositeScore
  return (
    <div
      onClick={() => onOpen(item)}
      className="glass-panel group flex items-center gap-4 px-4 py-3 cursor-pointer transition-shadow hover:[box-shadow:0_4px_24px_rgba(0,0,0,0.4)]"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
      data-fm-entity="venture"
      data-fm-entity-id={item.id}
      data-fm-entity-label={item.conceptTitle || item.title}
    >
      {/* Score first: in a list the number is the column being scanned. */}
      <div className="w-12 flex-shrink-0 text-center">
        {s != null ? (
          <>
            <div className="text-[19px] font-bold leading-none" style={{ color: scoreColor(s) }}>{s}</div>
            <div className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">score</div>
          </>
        ) : (
          <div className="text-[11px] text-white/25">—</div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="font-semibold text-[14px] text-white/90 truncate">
          {item.conceptTitle || item.title}
        </div>
        {item.shortSummary && (
          <p className="text-[11.5px] text-white/50 truncate mt-0.5">{item.shortSummary}</p>
        )}
      </div>

      <div className="hidden sm:flex items-center gap-1.5 flex-shrink-0">
        <StatusBadge status={item.status} />
        <VerdictBadge verdictInfo={itemVerdict(item)} />
      </div>

      <Button
        variant="ghost"
        size="sm"
        icon={Trash2}
        onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
        className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
        title="Delete"
      />
    </div>
  )
}

// ── View toggle ───────────────────────────────────────────────────────────────
function ViewToggle({ view, onChange }) {
  const opt = (key, Icon, label) => (
    <button
      key={key}
      type="button"
      onClick={() => onChange(key)}
      aria-pressed={view === key}
      title={`${label} view`}
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] transition-colors ${
        view === key ? 'bg-white/[0.10] text-white/85' : 'text-white/40 hover:text-white/70'
      }`}
    >
      <Icon size={13} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
  return (
    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/25 border border-white/[0.06]">
      {opt('card', LayoutGrid, 'Cards')}
      {opt('list', List, 'List')}
    </div>
  )
}

// ── Pagination ────────────────────────────────────────────────────────────────
// Rendered only when there is more than one page: a control that can never do
// anything is furniture.
function Pager({ page, pageCount, total, onPage }) {
  if (pageCount <= 1) return null
  return (
    <div className="flex items-center justify-between gap-3 mt-5">
      <span className="text-[11px] text-white/35">
        Page {page} of {pageCount} · {total} idea{total === 1 ? '' : 's'}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost" size="sm" icon={ChevronLeft}
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          title="Previous page"
        />
        <Button
          variant="ghost" size="sm" icon={ChevronRight}
          onClick={() => onPage(page + 1)}
          disabled={page >= pageCount}
          title="Next page"
        />
      </div>
    </div>
  )
}

// ── IsometricDiscScore ────────────────────────────────────────────────────────

function IsometricDiscScore({ score, size = 80 }) {
  // Renders the Flow Ring (full variant) with the score overlaid. Larger sizes
  // get the large ring (idea card); smaller sizes get the small ring (overview).
  const s = Math.round(Math.max(0, Math.min(100, score ?? 0)))
  // Three tiers, not two. The card used the 140px ring; a middle tier lets it
  // drop to 96px — about 30% smaller — without falling all the way to the 64px
  // ring the overview uses, which would have been a 55% cut.
  const ringSize = size >= 130 ? 'lg' : size >= 90 ? 'md' : 'sm'
  const ringColor = s >= 75 ? 'teal' : s >= 60 ? 'lavender' : s >= 45 ? 'magenta' : 'rose'
  const font = ringSize === 'lg' ? 'text-[34px]' : ringSize === 'md' ? 'text-[24px]' : 'text-xl'
  return (
    <div className="relative grid place-items-center" style={{ flexShrink: 0 }}>
      <FlowRing variant="full" value={s} size={ringSize} color={ringColor} ariaLabel={`Score ${s} of 100`} />
      <span className={`pointer-events-none absolute font-bold text-white/90 ${font}`}>{s}</span>
    </div>
  )
}

// ── VentureCard ────────────────────────────────────────────────────────────────

function VentureCard({ item, onOpen, onDelete, onRetry }) {
  const hasPillars = item.stage5?.pillars && Object.keys(item.stage5.pillars).length > 0
  const vcMenu = useContextMenu()

  function buildVcItems() {
    const items = [
      { label: 'Open', icon: ExternalLink, onClick: () => onOpen?.(item) },
    ]
    if (item.status === 'failed' && onRetry) {
      items.push({ label: 'Retry analysis', icon: RotateCcw, onClick: () => onRetry?.(item) })
    }
    items.push({ divider: true })
    items.push({ label: 'Copy title', icon: Copy, onClick: () => navigator.clipboard.writeText(item.conceptTitle || item.title || '') })
    items.push({ divider: true })
    items.push({ label: 'Delete', icon: Trash2, danger: true, onClick: () => onDelete?.(item.id) })
    // "Explain" opens the Flow.AI chat, which PointZero does not include.
    if (POINTZERO) return items
    items.push({ divider: true })
    items.push({
      label: `Explain this venture`,
      icon: HelpCircle,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'entity', target: { viewId: 'venture-flow', entity: { type: 'venture', id: item.id, label: item.conceptTitle || item.title } }, routeContext: null })
      ),
    })
    items.push({
      label: 'Explain Venture Flow',
      icon: Layers,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'feature', target: { viewId: 'venture-flow', feature: { id: 'venture-flow' } }, routeContext: null })
      ),
    })
    return items
  }

  return (
    <div
      onClick={() => onOpen(item)}
      onContextMenu={(e) => vcMenu.open(e, buildVcItems())}
      className="glass-panel p-5 flex flex-col gap-3 cursor-pointer transition-shadow hover:[box-shadow:0_8px_40px_rgba(0,0,0,0.45),inset_0_1px_0_var(--color-bg-glass-strong)] group"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
      data-fm-entity="venture"
      data-fm-entity-id={item.id}
      data-fm-entity-label={item.conceptTitle || item.title}
    >
      {/* ── One skeleton for every card ──────────────────────────────────────
          Badges, then title, then the body. A scored idea and a draft used to
          be built differently — the draft had no disc, so its summary ran the
          full width and its card came out half the height of the one beside
          it. Nothing lined up across a row, and the eye had to find the title
          again on every card. Same three bands now, whatever the card holds. */}

      {/* Band 1 — the score and the state, together on the top line.
          The disc used to sit in a left column beside the summary, which meant
          a scored card and a draft were different shapes: the draft's text ran
          the full width and the scored card's had whatever the 110px disc left
          it. Up here it costs the text nothing, and every card below this line
          is built the same way. */}
      <div className="flex items-center gap-2.5 min-h-[44px]">
        {/* Reading order, left to right: the number, then what it means, then
            where the run got to. Pushed to the right of the card it floated
            over the title with its label crossing the title's first line, and
            the gap between it and the badges read as two unrelated corners
            rather than one header. */}
        {item.compositeScore != null && (
          <IsometricDiscScore score={item.compositeScore} size={44} />
        )}

        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <StatusBadge status={item.status} />
            <VerdictBadge verdictInfo={itemVerdict(item)} />
          </div>
          {item.compositeScore != null && (
            <span
              className="text-[9.5px] font-semibold uppercase tracking-[0.14em] leading-none"
              style={{ color: scoreColor(item.compositeScore) }}
            >
              {scoreLabel(item.compositeScore)}
            </span>
          )}
        </div>

        <Button
          variant="ghost"
          size="sm"
          icon={Trash2}
          onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
          className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 ml-auto"
          title="Delete"
        />
      </div>

      {/* Band 2 — the name. Clamped to two lines and reserving both, because a
          three-line title pushed everything under it down and a one-line title
          left a hole where the next card had text. */}
      <div
        className="font-semibold text-[16px] text-white/90 leading-snug line-clamp-2 min-h-[42px]"
        title={item.conceptTitle || item.title}
      >
        {item.conceptTitle || item.title}
      </div>

      {/* Band 3 — what it is, at the full width of the card on every card. */}
      {item.shortSummary && (
        <p className="text-[12.5px] text-white/60 leading-relaxed line-clamp-4">
          {item.shortSummary}
        </p>
      )}

      {item.status === 'running' && item.runLogs?.length > 0 && (
        <p className="text-[11px] text-indigo-400/70 italic flex items-center gap-1.5">
          <RefreshCw size={9} className="animate-spin flex-shrink-0" />
          {item.runLogs[item.runLogs.length - 1]}
        </p>
      )}

      {item.status === 'failed' && item.error && (
        <div className="flex items-center gap-2">
          <p className="text-[11px] text-red-400/70 truncate flex-1">{item.error}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={(e) => { e.stopPropagation(); onRetry(item) }}
            className="flex-shrink-0"
            style={{ background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)', color: 'var(--color-info)' }}
          >
            Retry
          </Button>
        </div>
      )}

      <ContextMenu {...vcMenu} open={vcMenu.isOpen} onClose={vcMenu.close} />
    </div>
  )
}

// ── Compare view ───────────────────────────────────────────────────────────────
// Portfolio table across complete/partial ideas: normalized composite, the five
// pillar scores, verdict, and age — sortable, composite-desc by default.
// Answers "which of my ideas deserves the next 30 days."

const PILLAR_ORDER = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']

function compareRows(items) {
  return items
    .filter((it) =>
      (it.status === 'complete' || it.status === 'partial')
      && (it.stage5?.pillars || it.compositeScore != null)
    )
    .map((it) => {
      const pillars = it.stage5?.pillars ?? {}
      // Normalized composite: recompute from pillars so old LLM-arithmetic
      // scores (capped at 88) compare on the same 0–100 footing as new runs.
      const composite = computeCompositeScore(pillars)
        ?? (Number.isFinite(Number(it.compositeScore)) ? Number(it.compositeScore) : null)
      const pillarScores = Object.fromEntries(PILLAR_ORDER.map((p) => {
        const s = Number(pillars[p]?.score)
        return [p, Number.isFinite(s) ? s : null]
      }))
      const verdictInfo = it.verdict
        ? { verdict: it.verdict, rationale: it.verdictRationale ?? '' }
        : computeVerdict({ ...it, compositeScore: composite })
      return { item: it, composite, pillarScores, verdictInfo }
    })
}

function CompareSortHeader({ colKey, sortKey, sortDir, onSort, children, align = 'right', className = '' }) {
  const active = sortKey === colKey
  return (
    <th className={`pb-2 px-3 ${align === 'left' ? 'text-left' : 'text-right'} ${className}`}>
      <button
        onClick={() => onSort(colKey)}
        className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-wider transition-colors ${
          active ? 'text-white/70' : 'text-white/30 hover:text-white/55'
        } ${align === 'left' ? '' : 'flex-row-reverse'}`}
        title="Sort by this column"
      >
        {children}
        <span className="text-[8px]" aria-hidden="true">{active ? (sortDir === 'desc' ? '▼' : '▲') : ''}</span>
      </button>
    </th>
  )
}

function CompareTable({ items, onOpen }) {
  const [sortKey, setSortKey] = useState('composite')
  const [sortDir, setSortDir] = useState('desc')

  const rows = compareRows(items)

  function sortValue(row, key) {
    if (key === 'title')     return (row.item.conceptTitle || row.item.title || '').toLowerCase()
    if (key === 'composite') return row.composite ?? -1
    if (key === 'createdAt') return new Date(row.item.createdAt ?? 0).getTime()
    return row.pillarScores[key] ?? -1
  }

  const sorted = [...rows].sort((a, b) => {
    const va = sortValue(a, sortKey)
    const vb = sortValue(b, sortKey)
    const cmp = typeof va === 'string' ? va.localeCompare(vb) : va - vb
    return sortDir === 'desc' ? -cmp : cmp
  })

  function handleSort(key) {
    if (key === sortKey) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'title' ? 'asc' : 'desc')
    }
  }

  const sortProps = { sortKey, sortDir, onSort: handleSort }

  if (rows.length === 0) {
    return (
      <div className="py-14 text-center">
        <Telescope size={28} className="mx-auto mb-3 text-white/10" />
        <p className="text-[13px] text-white/25">Nothing to compare yet.</p>
        <p className="text-[12px] text-white/15 mt-1">Run at least one Innovation Sprint to completion — scored ideas land here.</p>
      </div>
    )
  }

  return (
    <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
      <div className="text-[11px] text-white/30 uppercase tracking-wider mb-3">
        Idea Comparison <span className="normal-case text-white/20">— normalized composite, click headers to sort</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-white/10 text-left">
              <CompareSortHeader {...sortProps} colKey="title" align="left" className="min-w-[180px] !pl-0">Idea</CompareSortHeader>
              <CompareSortHeader {...sortProps} colKey="composite" className="w-24">Composite</CompareSortHeader>
              {PILLAR_ORDER.map((p) => (
                <CompareSortHeader key={p} {...sortProps} colKey={p} className="w-14">{PILLAR_ABBR[p] ?? p}</CompareSortHeader>
              ))}
              <th className="pb-2 px-3 text-[10px] uppercase tracking-wider text-white/30 text-left">Verdict</th>
              <CompareSortHeader {...sortProps} colKey="createdAt" className="w-24">Created</CompareSortHeader>
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ item, composite, pillarScores, verdictInfo }) => (
              <tr
                key={item.id}
                onClick={() => onOpen(item)}
                className="border-b border-white/5 hover:bg-white/[0.03] cursor-pointer transition-colors"
              >
                <td className="py-2.5 pr-3">
                  <div className="text-white/80 font-medium leading-snug">{item.conceptTitle || item.title}</div>
                  {item.status === 'partial' && (
                    <span className="text-[10px] text-amber-400/60">partial run</span>
                  )}
                </td>
                <td className="py-2.5 px-3 text-right">
                  <span
                    className="text-[14px] font-bold tabular-nums"
                    style={{ color: composite != null ? scoreColor(composite) : 'rgba(255,255,255,0.25)' }}
                  >
                    {composite ?? '—'}
                  </span>
                  <span className="text-[10px] text-white/20"> /100</span>
                </td>
                {PILLAR_ORDER.map((p) => {
                  const s = pillarScores[p]
                  return (
                    <td key={p} className="py-2.5 px-3 text-right">
                      <span
                        className="font-semibold tabular-nums"
                        style={{ color: s != null ? pillarColor(s) : 'rgba(255,255,255,0.18)' }}
                      >
                        {s ?? '—'}
                      </span>
                    </td>
                  )
                })}
                <td className="py-2.5 px-3">
                  <VerdictBadge verdictInfo={verdictInfo} />
                </td>
                <td className="py-2.5 px-3 text-right text-white/35 whitespace-nowrap">
                  {timeAgo(item.createdAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Main view ──────────────────────────────────────────────────────────────────

export default function VentureFlow() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') || 'ideas'
  function setTab(value) {
    setSearchParams({ tab: value }, { replace: true })
  }

  const [items,        setItems      ] = useState([])
  const [title,        setTitle      ] = useState('')
  const [problem,      setProblem    ] = useState('')
  const [deepResearch, setDeepResearch] = useState(false)
  const [running,      setRunning    ] = useState(false)
  const [progressMsg,  setProgressMsg] = useState('')
  const abortRef = useRef(null)

  const refresh = useCallback(async () => {
    const all = await loadItems()
    setItems(all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)))
  }, [])

  // ── Idea Scout — daemon agent proposing cited drafts from your research ──
  const [scouting, setScouting] = useState(false)
  const [scoutMsg, setScoutMsg] = useState('')
  const [proposalBusy, setProposalBusy] = useState(false)
  // Deferred proposals stay out of the way for this session without being
  // discarded — "not now" is not "no".
  const [deferred, setDeferred] = useState(() => new Set())

  // A proposal is a scouted idea awaiting approval; it is never part of the
  // list the rest of the page treats as the user's ideas.
  const proposals = items.filter((i) => i.status === 'proposed' && !deferred.has(i.id))
  const approvedItems = items.filter((i) => i.status !== 'proposed')

  // 4 columns x 3 rows = 12 tiles at xl. The Submit tile is one of them and
  // stays put on every page, so 11 ideas fill the rest and the grid is always
  // exactly three rows rather than a ragged fourth.
  const CARD_PAGE_SIZE = 11
  const LIST_PAGE_SIZE = 12
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('flowagent.venture.view') === 'list' ? 'list' : 'card' }
    catch { return 'card' }
  })
  const changeView = useCallback((v) => {
    setView(v)
    try { localStorage.setItem('flowagent.venture.view', v) } catch { /* preference is per-session then */ }
  }, [])
  const paged = usePaged(approvedItems, view === 'list' ? LIST_PAGE_SIZE : CARD_PAGE_SIZE)

  const approveProposal = useCallback(async (item, edits) => {
    setProposalBusy(true)
    try {
      await saveItem({ ...item, ...edits, status: 'draft', updatedAt: new Date().toISOString() })
      showToast({ severity: 'success', title: 'Added to Venture Flow', body: edits?.title ?? item.title, durationMs: 4_000 })
      await refresh()
    } catch (e) {
      showToast({ severity: 'warning', title: 'Could not add it', body: e?.message ?? String(e) })
    } finally { setProposalBusy(false) }
  }, [refresh])

  const rejectProposal = useCallback(async (item) => {
    setProposalBusy(true)
    try {
      await deleteItem(item.id)
      showToast({ severity: 'info', title: 'Discarded', body: item.title, durationMs: 3_000 })
      await refresh()
    } catch (e) {
      showToast({ severity: 'warning', title: 'Could not discard it', body: e?.message ?? String(e) })
    } finally { setProposalBusy(false) }
  }, [refresh])

  const deferProposal = useCallback((item) => {
    setDeferred((prev) => new Set([...prev, item.id]))
  }, [])

  const runScout = useCallback(async () => {
    setScouting(true)
    setScoutMsg('')
    try {
      // Radar signals live only in this browser's localStorage — pass them along.
      let signals = [], clusters = []
      try {
        signals  = (loadSignals()  ?? []).slice(0, 30).map(s => ({ painText: s.painText, source: s.source, intensityScore: s.intensityScore }))
        clusters = (loadClusters() ?? []).slice(0, 10).map(c => ({ clusterName: c.clusterName, signalCount: c.signalCount, opportunityScore: c.opportunityScore }))
      } catch { /* radar storage unavailable — scout runs on knowledge evidence alone */ }
      const res = await scoutIdeas({ signals, clusters })
      // The Scout button sits in the page header and is clickable from every
      // tab, but its result — new drafts — only appears on the Ideas tab. Run
      // it from anywhere else and the screen does not change, which reads as
      // "nothing happened". So every outcome now raises a toast, and a
      // successful run moves you to where the drafts actually are.
      if (res.state === 'saved') {
        const msg = `${res.saved} idea${res.saved === 1 ? '' : 's'} to review: ${res.titles.join(' · ')}`
        setScoutMsg(msg)
        showToast({ severity: 'success', title: `Scout found ${res.saved} idea${res.saved === 1 ? '' : 's'} — approve to keep`, body: res.titles.join(' · '), durationMs: 8_000 })
        await refresh()
        setTab('ideas')
      } else if (res.state === 'insufficient-evidence') {
        const msg = res.message ?? 'Not enough research to scout from yet.'
        setScoutMsg(msg)
        showToast({ severity: 'info', title: 'Nothing to scout from', body: msg })
      } else if (res.state === 'llm-failed') {
        const msg = `Flow.AI failed: ${res.message ?? 'unknown error'} — is Ollama running?`
        setScoutMsg(msg)
        showToast({ severity: 'warning', title: 'Scout could not run', body: msg })
      } else if (res.skippedDuplicates > 0) {
        const msg = `No new ideas — ${res.skippedDuplicates} candidate${res.skippedDuplicates === 1 ? '' : 's'} duplicated existing ones.`
        setScoutMsg(msg)
        showToast({ severity: 'info', title: 'No new ideas', body: msg })
      } else {
        const msg = 'No grounded candidates this run — scout again after more research or a Radar scan.'
        setScoutMsg(msg)
        showToast({ severity: 'info', title: 'No new ideas', body: msg })
      }
    } catch (e) {
      const msg = String(e?.message ?? e).includes('404')
        ? 'Scout needs the updated daemon — restart the daemon first.'
        : `Scout failed: ${e?.message ?? e}`
      setScoutMsg(msg)
      showToast({ severity: 'warning', title: 'Scout failed', body: msg })
    } finally {
      setScouting(false)
    }
  }, [refresh, setTab])

  // Initial load + zombie recovery
  useEffect(() => {
    let cancelled = false
    async function init() {
      const all = await loadItems()
      if (cancelled) return
      setItems(all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)))

      const FIVE_MIN = 5 * 60 * 1000
      const zombies = all.filter(
        (it) => it.status === 'running' && Date.now() - new Date(it.updatedAt).getTime() > FIVE_MIN
      )
      if (zombies.length === 0) return
      await Promise.all(zombies.map((it) =>
        saveItem({
          ...it,
          status:    'failed',
          error:     'Run was interrupted (tab closed). Click Retry to start over.',
          updatedAt: new Date().toISOString(),
        })
      ))
      if (!cancelled) await refresh()
    }
    init()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // New staged flow: "Run Venture Flow" creates the idea and opens it, kicking
  // off Follow-Up Questions generation (?run=questions). The user then runs
  // Problem Discovery, and only then the full Innovation Sprint — which reads
  // the problem statement + discovery answers. (The old behaviour ran all 6
  // stages immediately, before any discovery existed.)
  async function handleRun(e) {
    e.preventDefault()
    if (!title.trim() || !problem.trim() || running) return

    const item = { ...createItem(title.trim(), problem.trim()), deepResearchEnabled: deepResearch }
    await saveItem(item)
    setTitle('')
    setProblem('')
    navigate(`/venture-flow/${item.id}?run=questions`)
  }

  async function handleSaveDraft(e) {
    e.preventDefault()
    if (!title.trim()) return
    await saveItem({ ...createItem(title.trim(), problem.trim()), deepResearchEnabled: deepResearch })
    setTitle('')
    setProblem('')
    refresh()
    setTab('ideas')
  }

  async function handleDelete(id) {
    try {
      await deleteItem(id)
      refresh()
    } catch {
      showToast({ severity: 'error', title: 'Delete failed', body: 'Could not reach the daemon. Try again when it is online.' })
    }
  }

  async function handleRetry(item) {
    if (running) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const resetItem = {
      ...item,
      status:    'running',
      error:     null,
      runLogs:   ['Retrying analysis…'],
      updatedAt: new Date().toISOString(),
    }
    await saveItem(resetItem)
    refresh()
    setTab('ideas')

    try {
      await runVentureFlow(
        resetItem,
        (msg) => { setProgressMsg(msg); refresh() },
        ctrl.signal,
      )
    } catch { /* errors already persisted on item */ }
    finally {
      setRunning(false)
      abortRef.current = null
      setProgressMsg('')
      refresh()
    }
  }

  const TABS = [
    { id: 'ideas',   label: 'Venture Ideas', count: items.length },
    { id: 'compare', label: 'Compare',       count: compareRows(items).length },
    { id: 'submit',  label: 'New Analysis' },
    // Venture Intel is a separate FlowAgent subsystem; PointZero leaves it out.
    ...(POINTZERO ? [] : [{ id: 'intel', label: 'Problem Intelligence' }]),
  ]

  return (
    <div className="flex flex-col min-h-full">

      {/* ── Page header ── */}
      <div className="px-6 pt-6 pb-3 flex-shrink-0">
        <div className="mb-2">
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <Telescope size={20} className="text-[color:var(--color-topic)] flex-shrink-0" aria-hidden="true" />
            Venture Flow
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
            Submit a market problem — Flow AI returns a full venture analysis with a 0–100 idea score.
          </p>
        </div>
      </div>

      {/* ── Tab bar — full-bleed ── */}
      <div className="flex gap-0 px-6 border-b border-[color:var(--color-border-subtle)] flex-shrink-0 items-center" data-fm-feature="venture-flow-stages">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            data-fm-landmark={`venture-flow-${t.id}`}
            className={`relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
              tab === t.id
                ? 'text-white'
                : 'text-[color:var(--color-text-tertiary)] hover:text-white'
            }`}
          >
            {t.label}
            {t.count > 0 && (
              <span className="ml-0.5 text-[11px] text-[color:var(--color-text-tertiary)]">
                {t.count}
              </span>
            )}
            {tab === t.id && (
              <span
                className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                style={{ background: 'linear-gradient(90deg, #818cf8, #6366f1)' }}
              />
            )}
          </button>
        ))}
        {/* Idea Scout — daemon agent drafting cited ideas from your research */}
        <div className="ml-auto flex items-center gap-2 pb-1">
          {scoutMsg && (
            <span className="text-[11px] text-[color:var(--color-text-tertiary)] max-w-[340px] truncate" title={scoutMsg}>
              {scoutMsg}
            </span>
          )}
          <button
            onClick={runScout}
            disabled={scouting}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-transform hover:-translate-y-[1px] disabled:opacity-50 disabled:hover:translate-y-0"
            style={{
              background: 'rgba(99,102,241,0.14)',
              border: '1px solid rgba(99,102,241,0.35)',
              color: 'rgba(165,180,252,0.95)',
            }}
          >
            {/* A scout run is a local-model call and takes the better part of
                ten seconds. A static label through that reads as a dead
                button, so the icon spins while it works. */}
            {scouting
              ? <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
              : <Telescope size={12} aria-hidden="true" />}
            {scouting ? 'Scouting…' : 'Scout ideas'}
          </button>
        </div>
      </div>

      {/* ── Venture Ideas tab ── */}
      {tab === 'ideas' && (
        <div className="px-6 py-6 flex-1">
          {/* Scouted ideas wait above the grid until approved — FlowAgent does
              not get to add to this list on its own. */}
          <ScoutProposals
            proposals={proposals}
            busy={proposalBusy}
            onApprove={approveProposal}
            onReject={rejectProposal}
            onDefer={deferProposal}
          />
          <div className="mb-3">
            <BadgeLegend>
              <ViewToggle view={view} onChange={changeView} />
            </BadgeLegend>
          </div>

          {/* The grid below is sized by the space it actually has, not by the
              viewport. The sm/lg/xl breakpoints measure the window, and this
              sits inside a sidebar and a chat panel — so a wide screen asked
              for four columns while the container was 570px, and every card
              title wrapped one word per line. `auto-fit` with a floor asks the
              only question that matters: how many 240px cards fit here. */}
          {view === 'card' ? (
            // ── 340, not 240 ────────────────────────────────────────────────
            // At 240 a wide screen fitted seven columns, and after the card's
            // padding and the 110px score disc the summary had about seventy
            // pixels of it — two words to a line, fifteen lines deep. The
            // content decides the column, not the other way round: 340 leaves
            // the summary around thirty characters a line beside the disc,
            // which is the width it was written for.
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(340px,1fr))]">
              <SubmitCard onSubmit={() => setTab('submit')} />
              {paged.slice.map((item) => (
                <VentureCard
                  key={item.id}
                  item={item}
                  onOpen={(it) => navigate(`/venture-flow/${it.id}`)}
                  onDelete={handleDelete}
                  onRetry={handleRetry}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {paged.slice.map((item) => (
                <VentureRow
                  key={item.id}
                  item={item}
                  onOpen={(it) => navigate(`/venture-flow/${it.id}`)}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}

          <Pager
            page={paged.page}
            pageCount={paged.pageCount}
            total={paged.total}
            onPage={paged.setPage}
          />
        </div>
      )}

      {/* ── Compare tab — portfolio table across scored ideas ── */}
      {/* The intelligence loop sits beside the existing tabs — it feeds Venture
          Flow evidence-backed problems rather than replacing how ideas work. */}
      {!POINTZERO && tab === 'intel' && <IntelligenceTab />}

      {tab === 'compare' && (
        <div className="px-6 py-6 flex-1">
          <CompareTable items={items} onOpen={(it) => navigate(`/venture-flow/${it.id}`)} />
        </div>
      )}

      {/* ── Submit / New Analysis tab: centered hero ── */}
      {tab === 'submit' && (
        <div
          className="flex-1 flex flex-col items-center px-6 pt-12 pb-10 overflow-auto"
          style={{ background: 'radial-gradient(ellipse 40% 25% at 50% 0%, rgba(99,102,241,0.12) 0%, transparent 70%)' }}
        >
          {/* Hero heading */}
          <div className="flex flex-col items-center gap-2 mb-10 text-center">
            <h2 className="text-4xl font-light tracking-tight">What problem are you solving?</h2>
            <p className="text-sm text-[color:var(--color-text-tertiary)] max-w-[460px]">
              Describe a market gap in detail. Flow AI starts by drawing out sharp
              discovery questions — you answer as the user, then run the full
              Innovation Sprint grounded in those answers.
            </p>
          </div>

          {/* Form */}
          <div className="w-full max-w-2xl">
            <form onSubmit={handleRun} className="space-y-4">
              <Input
                label="Problem Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Flight search is too fragmented for budget travellers"
                className="text-sm"
                disabled={running}
              />

              <Textarea
                label="Problem Statement"
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
                placeholder="Describe the problem in detail — who faces it, how often, what they currently do, what's broken or missing, and the real cost of the gap…"
                rows={6}
                className="text-sm resize-none"
                disabled={running}
              />

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-[12px] text-white/40 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deepResearch}
                    onChange={(e) => setDeepResearch(e.target.checked)}
                    className="accent-indigo-400"
                  />
                  Use Deep Research (slower, current web data)
                </label>

                <div className="flex items-center gap-2">
                  {running ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => abortRef.current?.abort()}
                    >
                      Cancel
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleSaveDraft}
                      disabled={!title.trim() || running}
                    >
                      Save draft
                    </Button>
                  )}
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    icon={running ? undefined : Plus}
                    loading={running}
                    disabled={!title.trim() || !problem.trim() || running}
                    style={{
                      background: 'rgba(99,102,241,0.18)',
                      border:     '1px solid rgba(99,102,241,0.3)',
                      color:      'var(--color-info)',
                    }}
                  >
                    {running ? 'Running…' : 'Run Venture Flow'}
                  </Button>
                </div>
              </div>

              {running && progressMsg && (
                <p className="text-[12px] text-indigo-400/80 flex items-center gap-2 pt-1">
                  <RefreshCw size={11} className="animate-spin flex-shrink-0" />
                  {progressMsg}
                </p>
              )}
            </form>
          </div>
        </div>
      )}

    </div>
  )
}
