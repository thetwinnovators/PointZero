// src/pointzero/views/design-system/Foundations.jsx — the library's foundations sections.
//
// Every value is read from tokens.css at build time (core/designTokens.js), so
// the page cannot drift from the app. Colours are shown through var(--token),
// never typed here. Each value is labelled Defined or Derived.

import { useMemo, useState } from 'react'
import { Check, Info, AlertTriangle, AlertCircle, CheckCircle2, Square, Circle, Triangle, Diamond, Search, Sparkles, FileText } from 'lucide-react'
import tokensCss from '../../design/tokens.css?raw'
import { parseTokens, typeScale, contrast, resolveColour } from '../../core/designTokens.js'
import Button from '../../design/components/Button.jsx'
import { Stage } from './Entry.jsx'

const TOKENS = parseTokens(tokensCss)
const BY = new Map(TOKENS.map((t) => [t.name, t]))
const hex = (name) => resolveColour(TOKENS, name)
const ratio = (fg, bg) => { const r = contrast(hex(fg), hex(bg)); return r ? r.toFixed(2) : '' }

function Source({ name }) {
  const s = BY.get(name)?.source ?? 'Defined'
  return (
    <span className="inline-flex items-center gap-1.5 text-caption font-normal text-ink-soft">
      <span aria-hidden="true" className={`h-2 w-2 rounded-pill ${s === 'Defined' ? 'bg-heading' : 'border-[1.5px] border-ink-soft'}`} />
      {s}
    </span>
  )
}

function Section({ id, title, intro, children }) {
  return (
    <section id={`f-${id}`} aria-labelledby={`f-${id}-h`} className="scroll-mt-24 border-t border-line pt-8">
      <h3 id={`f-${id}-h`} className="text-h2 text-heading">{title}</h3>
      {intro && <p className="mt-2 max-w-[68ch] text-body text-ink">{intro}</p>}
      <div className="mt-6 flex flex-col gap-8">{children}</div>
    </section>
  )
}

function Sub({ children }) {
  return <h4 className="mb-3 text-body font-semibold text-title">{children}</h4>
}

const RAMPS = [
  ['teal', 'Teal, the primary ramp'], ['cyan', 'Cyan, section titles'], ['magenta', 'Magenta, .0'], ['neutral', 'Neutral'],
  ['red', 'Red, errors'], ['amber', 'Amber, warnings'], ['green', 'Green, success'], ['blue', 'Blue, information'],
]
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]

function Ramp({ hue, title }) {
  return (
    <div>
      <Sub>{title}</Sub>
      {/* The labels sit under the swatches, not on them: mid steps (400 to 500)
          cannot carry 4.5:1 text in either black or white. */}
      <ul className="grid grid-cols-5 gap-x-0.5 gap-y-5 pg-lg:grid-cols-10">
        {STEPS.map((s, i) => {
          const name = `--color-${hue}-${s}`
          const onWhite = Number(ratio(name, '--color-page'))
          const edge = i === 0 ? 'rounded-l-md' : i === STEPS.length - 1 ? 'rounded-r-md' : ''
          return (
            <li key={s} className="flex flex-col gap-1.5">
              <span aria-hidden="true" className={`h-16 ${edge}`} style={{ background: `var(${name})` }} />
              <span className="text-caption font-semibold text-heading">{s}</span>
              <span className="text-caption font-normal text-ink">{hex(name)}</span>
              <span className="text-caption font-normal tabular-nums text-ink-soft">{onWhite.toFixed(2)}:1{onWhite >= 4.5 ? ' AA' : ''}</span>
              <Source name={name} />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// Pairs that are not body text (a focus ring, disabled text) are drawn, not
// typed, so the sample itself is not read as text that must reach 4.5:1.
function PairPicture({ fg, bg, ring }) {
  return (
    <svg aria-hidden="true" width="44" height="30" viewBox="0 0 44 30">
      <rect x="3" y="3" width="38" height="24" style={{ fill: `var(${bg})`, stroke: ring ? `var(${fg})` : 'var(--color-line)', strokeWidth: ring ? 2 : 1 }} />
      {!ring && <text x="22" y="20" textAnchor="middle" fontSize="14" fontWeight="600" style={{ fill: `var(${fg})` }}>Aa</text>}
    </svg>
  )
}

const PAIRS = [
  ['--color-heading', '--color-page', 'Headings on white'], ['--color-ink', '--color-page', 'Body text on white'],
  ['--color-ink', '--color-canvas', 'Body text on the canvas'], ['--color-ink-soft', '--color-page', 'Soft text and placeholders on white'],
  ['--color-ink-soft', '--color-canvas', 'Soft text on the canvas'], ['--color-primary', '--color-page', 'Links on white'],
  ['--color-title', '--color-page', 'Section titles on white'], ['--color-title', '--color-canvas', 'Section titles on the canvas'],
  ['--color-page', '--color-action', 'White on a filled button'], ['--color-page', '--color-bar', 'White on the dark bar'],
  ['--color-agent', '--color-agent-soft', '.0 on its pill'], ['--color-error', '--color-error-tint', 'Error text on its tint'],
  ['--color-warning', '--color-warning-tint', 'Warning text on its tint'], ['--color-success', '--color-success-tint', 'Success text on its tint'],
  ['--color-info', '--color-info-tint', 'Information text on its tint'], ['--color-focus', '--color-agent-soft', 'Focus ring on the .0 pill (3:1 needed)'],
  ['--color-ink-muted', '--color-page', 'Disabled text only (exempt)'],
]

const SEMANTIC = [
  ['success', 'Success', CheckCircle2], ['warning', 'Warning', AlertTriangle], ['error', 'Error', AlertCircle], ['info', 'Information', Info],
]

// Every named colour that is not a ramp step, in the families screens use them by.
const NAMED = TOKENS.filter((t) => t.group === 'color' && !/-\d{2,3}$/.test(t.name) && !/^--color-data-/.test(t.name)).map((t) => t.name)
const pick = (re) => NAMED.filter((n) => re.test(n))
const FAMILIES = [
  ['Surfaces and lines', 'The page, the canvas behind cards, trays, the dark top bar, and the two line weights.', pick(/^--color-(page|canvas|tray|subtle|bar|bar-control|line|line-field)$/)],
  ['Text', 'Headings, body text, soft text for help and placeholders, and muted text for disabled controls only.', pick(/^--color-(heading|ink|ink-soft|ink-muted|title|open)$/)],
  ['Brand and actions', 'Teal is the one accent: links, selected states, filled buttons, the focus ring and the logo dot.', pick(/^--color-(primary|action|focus|signal)/)],
  ['.0', 'Magenta marks what .0 wrote or can do. The agent names are aliases of the older copilot names; use the agent names in new code.', pick(/^--color-(agent|copilot|claude)/)],
  ['Status', 'Each comes with an icon and a word.', pick(/^--color-(success|warning|error|info|provisional)/)],
  ['Verdicts', 'Build, Validate, Park and Drop: text colour, tint and accent for each badge.', pick(/^--color-(build|validate|park|drop)/)],
  ['Sticky notes', 'For notes on the boards only, never for status or data.', pick(/^--color-note-/)],
  ['Team presence', 'One colour per teammate, always beside their initials.', pick(/^--color-presence-/)],
]

const GRADIENTS = [
  ['--gradient-agent', 'Every Draft button: teal to magenta, top left to bottom right.'],
  ['--gradient-copilot', 'The .0 button in the header; hover slides it toward the darker magenta.'],
  ['--gradient-ai-wash', 'A very light wash behind text .0 wrote.'],
]

// "linear-gradient(135deg, var(--color-primary) 0%, …)" → "135 degrees: primary, copilot"
const gradientStops = (v = '') => {
  const angle = v.match(/(\d+)deg/)?.[1]
  const stops = [...v.matchAll(/var\(--color-([\w-]+)\)/g)].map((m) => m[1])
  return `${angle ? `${angle} degrees: ` : ''}${stops.join(', ')}`
}

// Written out in full so Tailwind sees each class.
const RADIUS_CLASS = {
  '--radius-xs': 'rounded-xs', '--radius-sm': 'rounded-sm', '--radius-md': 'rounded-md', '--radius-card': 'rounded-card',
  '--radius-lg': 'rounded-lg', '--radius-xl': 'rounded-xl', '--radius-modal': 'rounded-modal', '--radius-2xl': 'rounded-2xl', '--radius-3xl': 'rounded-3xl',
  '--radius-4xl': 'rounded-4xl', '--radius-pill': 'rounded-pill',
}

const DATA = [['--color-data-1', Square, 'Series 1'], ['--color-data-2', Circle, 'Series 2'], ['--color-data-3', Triangle, 'Series 3'], ['--color-data-4', Diamond, 'Series 4'], ['--color-data-other', Square, 'Other']]

export function ColourSection() {
  return (
    <Section id="colour" title="Colour" intro="Ramps run from 50 (lightest) to 900 (darkest); the ratio under each swatch is its contrast on white, and AA marks steps that pass 4.5:1 for text. Every state also has a word, icon or shape, so colour is never the only signal.">
      {RAMPS.map(([hue, title]) => <Ramp key={hue} hue={hue} title={title} />)}
      <div>
        <Sub>Semantic colours</Sub>
        <ul className="grid gap-3 pg-md:grid-cols-2">
          {SEMANTIC.map(([k, label, Icon]) => (
            <li key={k} className="flex items-start gap-3 rounded-card p-4" style={{ background: `var(--color-${k}-tint)` }}>
              <Icon size={20} strokeWidth={1.5} aria-hidden="true" style={{ color: `var(--color-${k})` }} className="mt-0.5 shrink-0" />
              <span className="flex flex-col">
                <span className="text-label" style={{ color: `var(--color-${k})` }}>{label}</span>
                <span className="text-caption font-normal text-ink-soft"><code>--color-{k}</code> {hex(`--color-${k}`)}, {ratio(`--color-${k}`, `--color-${k}-tint`)}:1 on its tint. <Source name={`--color-${k}`} /></span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      {FAMILIES.map(([title, intro, names]) => (
        <div key={title}>
          <Sub>{title}</Sub>
          {intro && <p className="mb-3 max-w-[68ch] text-caption font-normal text-ink-soft">{intro}</p>}
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 pg-sm:grid-cols-3 pg-lg:grid-cols-5">
            {names.map((name) => (
              <li key={name} className="flex flex-col gap-1.5">
                <span aria-hidden="true" className="h-14 rounded-card border border-line" style={{ background: `var(${name})` }} />
                <code className="self-start">{name.replace('--color-', '')}</code>
                <span className="text-caption font-normal text-ink-soft">{hex(name) ?? BY.get(name)?.value}{BY.get(name)?.value.startsWith('var(') ? `, alias of ${BY.get(name).value.slice(4, -1).replace('--color-', '')}` : ''}</span>
                <Source name={name} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div>
        <Sub>Gradients</Sub>
        <p className="mb-3 max-w-[68ch] text-caption font-normal text-ink-soft">Only for .0. Each is made from palette colours, so it changes when they do. Text never sits on the strong gradients unless it is white and semibold.</p>
        <ul className="grid gap-5 pg-md:grid-cols-3">
          {GRADIENTS.map(([name, use]) => (
            <li key={name} className="flex flex-col gap-1.5">
              <span aria-hidden="true" className="h-20 rounded-card border border-line" style={{ backgroundImage: `var(${name})` }} />
              <code className="self-start">{name}</code>
              <span className="text-caption font-normal text-ink">{use}</span>
              <span className="text-caption font-normal text-ink-soft">{gradientStops(BY.get(name)?.value)}</span>
              <Source name={name} />
            </li>
          ))}
        </ul>
      </div>
      <div>
        <Sub>Text and background pairs</Sub>
        <div className="relative overflow-x-auto rounded-md border border-line">
          <table className="w-full border-collapse text-left text-caption font-normal">
            <caption className="sr-only">Contrast of text and background pairs</caption>
            <thead className="bg-tray"><tr className="border-b border-line-field"><th scope="col" className="px-4 py-2.5 font-semibold text-ink-soft">Sample</th><th scope="col" className="px-4 py-2.5 font-semibold text-ink-soft">Pair</th><th scope="col" className="px-4 py-2.5 text-right font-semibold text-ink-soft">Ratio</th><th scope="col" className="px-4 py-2.5 font-semibold text-ink-soft">Result</th></tr></thead>
            <tbody>
              {PAIRS.map(([fg, bg, label]) => {
                const r = Number(ratio(fg, bg))
                const need = /focus/.test(fg) ? 3 : /muted/.test(fg) ? 0 : 4.5
                const ok = r >= need
                return (
                  <tr key={label} className="border-b border-line last:border-b-0">
                    <td className="px-4 py-2.5">{need === 4.5
                      ? <span className="inline-block px-2 py-1 font-semibold" style={{ color: `var(${fg})`, background: `var(${bg})`, outline: bg === '--color-page' ? '1px solid var(--color-line)' : undefined }}>Aa</span>
                      : <PairPicture fg={fg} bg={bg} ring={need === 3} />}</td>
                    <th scope="row" className="px-4 py-2.5 font-normal text-ink">{label}<span className="block text-ink-soft">{fg} on {bg}</span></th>
                    <td className="px-4 py-2.5 text-right tabular-nums text-heading">{r.toFixed(2)}:1</td>
                    <td className="px-4 py-2.5"><span className={`inline-flex items-center gap-1.5 font-semibold ${ok ? 'text-success' : 'text-error'}`}>{ok ? <Check size={14} strokeWidth={1.5} aria-hidden="true" /> : <AlertCircle size={14} strokeWidth={1.5} aria-hidden="true" />}{need === 0 ? 'Exempt' : ok ? `Pass ${need}:1` : `Fails ${need}:1`}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div>
        <Sub>Data visualization palette</Sub>
        <p className="mb-3 max-w-[68ch] text-body text-ink">Four series colours in a fixed order, checked for colour-blind and normal-vision separation. A fifth series and beyond folds into Other. Series always carry a label and a shape; status colours are never series.</p>
        <ul className="flex flex-wrap gap-4">
          {DATA.map(([name, Icon, label]) => (
            <li key={name} className="flex items-center gap-2 text-caption text-ink">
              <Icon size={18} strokeWidth={0} aria-hidden="true" style={{ fill: `var(${name})` }} />
              <span className="font-semibold text-heading">{label}</span>
              <span className="text-ink-soft">{hex(name)}</span>
              <Source name={name} />
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

const TYPE_ROWS = [
  ['display', 'Display', 'Public Sans', 'The start page greeting.'], ['h1', 'Heading 1', 'Public Sans', 'One per page: the page title.'],
  ['h2', 'Heading 2', 'Public Sans', 'Sections of a page.'], ['h3', 'Heading 3', 'Public Sans', 'Cards and panels.'],
  ['h4', 'Heading 4', 'Public Sans', 'Groups inside a card.'], ['h5', 'Heading 5', 'Public Sans', 'Small groups, such as a form section.'],
  ['h6', 'Heading 6', 'Public Sans', 'The smallest heading, in dense panels.'], ['lead', 'Body large', 'Hanken Grotesk', 'The one prompt that leads a page.'],
  ['body', 'Body', 'Hanken Grotesk', 'Running text, fields, buttons on a page.'], ['caption', 'Small and caption', 'Hanken Grotesk', 'Help, details, table cells; the 14 px floor.'],
  ['label', 'Label', 'Hanken Grotesk', 'Field labels and button text.'], ['overline', 'Overline', 'Hanken Grotesk', 'Above a group, in sentence case and soft text.'],
  ['chip', 'Chip', 'Hanken Grotesk', 'The one exception to the floor: starter chips.'],
]

// Written out in full so Tailwind sees each class.
const TYPE_CLASS = {
  display: 'text-display', h1: 'text-h1', h2: 'text-h2', h3: 'text-h3', h4: 'text-h4', h5: 'text-h5', h6: 'text-h6',
  lead: 'text-lead', body: 'text-body', caption: 'text-caption', label: 'text-label', overline: 'text-overline', chip: 'text-chip',
}

export function TypeSection() {
  const scale = useMemo(() => Object.fromEntries(typeScale(tokensCss).map((t) => [t.name, t])), [])
  return (
    <Section id="type" title="Typography" intro="Aptos where your computer has it (Aptos Display for headings). Without it, the faces below: Public Sans for headings, Hanken Grotesk for everything else. Nothing is smaller than 14 px except the starter chips. Numbers use tabular figures.">
      <ul className="flex flex-col">
        {TYPE_ROWS.map(([k, label, face, use]) => {
          const t = scale[k] ?? {}
          const heading = face === 'Public Sans'
          return (
            <li key={k} className="grid gap-2 border-b border-line py-4 last:border-b-0 pg-md:grid-cols-[14rem_1fr]">
              <div className="flex flex-col">
                <span className="text-label text-heading">{label}</span>
                <span className="text-caption font-normal text-ink-soft tabular-nums">{t.size} / {t.lineHeight ?? '24px'} / {t.weight ?? '400'}, {face}</span>
                <Source name={`--text-${k}`} />
              </div>
              <div>
                <p className={`${TYPE_CLASS[k]} ${heading ? 'font-heading text-heading' : k === 'overline' ? 'text-ink-soft' : 'text-ink'}`}>The verdict names the number behind it</p>
                <p className="text-caption font-normal text-ink-soft">{use}</p>
              </div>
            </li>
          )
        })}
        <li className="grid gap-2 py-4 pg-md:grid-cols-[14rem_1fr]">
          <div className="flex flex-col"><span className="text-label text-heading">Code and numeric</span><span className="text-caption font-normal text-ink-soft">Hanken Grotesk on the subtle chip; tabular figures</span></div>
          <div className="flex flex-wrap items-center gap-4"><code>model: local-7b</code><span className="text-h3 tabular-nums text-heading">1,048.50</span><span className="text-h3 tabular-nums text-heading">  911.07</span></div>
        </li>
      </ul>
      <div>
        <Sub>Where a section starts and ends</Sub>
        <ul className="flex max-w-[68ch] list-disc flex-col gap-1.5 pl-5 text-body text-ink">
          <li>A section starts with a heading one level below its parent, with a hairline rule and 32 px of space above it.</li>
          <li>Section titles inside a card are 16 px semibold in the title teal.</li>
          <li>A section ends where the next rule or heading of the same level begins; groups inside it are separated by 24 to 40 px of space, not lines.</li>
          <li>Lines of running text stay under about 70 characters.</li>
        </ul>
      </div>
    </Section>
  )
}

export function LayoutSection() {
  const spaces = TOKENS.filter((t) => t.group === 'space')
  const bps = TOKENS.filter((t) => t.group === 'breakpoint')
  return (
    <Section id="layout" title="Spacing, grid and density" intro="Spacing steps of 4 px, with 2 and 6 px for tight spots. Layouts are roomy: the summary sits above wide content, not beside it.">
      <div>
        <Sub>Spacing scale</Sub>
        <ul className="flex flex-col gap-2">
          {spaces.map((t) => (
            <li key={t.name} className="grid grid-cols-[8rem_4rem_1fr] items-center gap-3 text-caption">
              <code>{t.name}</code><span className="tabular-nums text-ink">{t.value}</span>
              <span aria-hidden="true" className="h-3 bg-primary" style={{ width: `var(${t.name})` }} />
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-8 pg-md:grid-cols-2">
        <div>
          <Sub>Breakpoints</Sub>
          <ul className="flex flex-col gap-1.5 text-caption text-ink">{bps.map((t) => <li key={t.name}><code>{t.name.replace('--pz-breakpoint-', '')}</code> from {t.value}</li>)}</ul>
          <p className="mt-2 text-caption font-normal text-ink-soft">One-offs at 399 and 560 px stay where they are used. The page grid is one column below 768 px; the left rail and .0 panel appear from 1024 px.</p>
        </div>
        <div>
          <Sub>Density</Sub>
          <p className="text-caption text-ink">Comfortable rows are {BY.get('--row-comfortable')?.value}, the default everywhere. Compact rows ({BY.get('--row-compact')?.value}) are for tables only. <Source name="--row-compact" /></p>
        </div>
      </div>
    </Section>
  )
}

export function ShapeSection() {
  const radii = TOKENS.filter((t) => t.group === 'radius')
  const shadows = TOKENS.filter((t) => t.group === 'shadow' && !/spotlight|control|pz-shadow/.test(t.name))
  return (
    <Section id="shape" title="Shape and depth" intro="Containers have soft 10 px corners, entry cards 8 px; buttons and fields are square; small pills are fully round. Depth comes from soft shadows, not outlines.">
      <div>
        <Sub>Corner radius</Sub>
        <ul className="flex flex-wrap gap-4">
          {radii.map((t) => (
            <li key={t.name} className="flex flex-col items-start gap-2">
              <span aria-hidden="true" className={`h-16 w-24 border border-line-field bg-primary-tint ${RADIUS_CLASS[t.name] ?? ''}`} />
              <code>{t.name.replace('--radius-', '')}</code><span className="text-caption font-normal text-ink-soft">{t.value}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <Sub>Elevation</Sub>
        <ul className="grid gap-5 pg-sm:grid-cols-2 pg-lg:grid-cols-3">
          {shadows.map((t) => (
            <li key={t.name} className="flex h-24 flex-col justify-end rounded-md bg-page p-3" style={{ boxShadow: `var(${t.name})` }}>
              <code>{t.name}</code><span className="text-caption font-normal text-ink-soft">{t.note || 'Defined'}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-8 pg-md:grid-cols-2">
        <div>
          <Sub>Borders and dividers</Sub>
          <ul className="flex flex-col gap-3 text-caption text-ink">
            <li className="border-b border-line pb-3">Hairline, <code>--color-line</code>: dividers between rows and sections.</li>
            <li className="border-b border-line-field pb-3">Field edge, <code>--color-line-field</code>: text fields and secondary buttons.</li>
            <li>No thick or coloured left borders: use a tint, an icon or a full border.</li>
          </ul>
        </div>
        <div>
          <Sub>Layers</Sub>
          <ul className="flex flex-col gap-1 text-caption text-ink">{TOKENS.filter((t) => t.group === 'layer').map((t) => <li key={t.name} className="flex justify-between gap-3 border-b border-line py-1 last:border-b-0"><code>{t.name}</code><span className="tabular-nums">{t.value}</span></li>)}</ul>
        </div>
      </div>
    </Section>
  )
}

export function MotionSection() {
  const [moved, setMoved] = useState(false)
  const durations = TOKENS.filter((t) => t.group === 'duration')
  return (
    <Section id="motion" title="Icons, motion and focus" intro="Line icons at 16 or 20 px with a 1.5 px stroke, always beside a word or with an accessible name. Motion is short and answers what you did; with reduced motion it is turned off.">
      <div>
        <Sub>Icons</Sub>
        <ul className="flex flex-wrap items-center gap-5 text-caption text-ink">
          {[[Search, 'Search'], [Sparkles, '.0'], [FileText, 'Document'], [CheckCircle2, 'Done'], [AlertTriangle, 'Warning']].map(([Icon, label]) => (
            <li key={label} className="inline-flex items-center gap-2"><Icon size={20} strokeWidth={1.5} aria-hidden="true" className="text-heading" />{label}</li>
          ))}
        </ul>
      </div>
      <div>
        <Sub>Motion</Sub>
        <ul className="mb-4 flex flex-col gap-1 text-caption text-ink">{durations.map((t) => <li key={t.name}><code>{t.name}</code> {t.value}{t.note ? `: ${t.note}` : ''}</li>)}</ul>
        <Stage>
          <div className="flex flex-wrap items-center gap-4">
            <Button pzId="ds.demo" data-pz-entity-id="motion-try" variant="secondary" size="inner" onClick={() => setMoved((m) => !m)}>Try it</Button>
            <span aria-hidden="true" className="h-8 w-8 bg-primary transition-transform motion-reduce:transition-none" style={{ transform: moved ? 'translateX(12rem)' : 'none', transitionDuration: 'var(--duration-slow)', transitionTimingFunction: 'var(--ease-out-soft)' }} />
          </div>
          <p className="mt-3 text-caption font-normal text-ink-soft">With reduced motion set on your device, the square jumps instead of sliding.</p>
        </Stage>
      </div>
      <div className="grid gap-8 pg-md:grid-cols-3">
        <div>
          <Sub>Focus ring</Sub>
          <span className="inline-flex h-10 items-center border border-line-field bg-page px-4 text-label text-heading outline-2 outline-offset-2 outline-focus">Focused control</span>
          <p className="mt-2 text-caption font-normal text-ink-soft">2 px, 2 px away, {hex('--color-focus')}. Never hidden under sticky bars.</p>
        </div>
        <div>
          <Sub>Selection colour</Sub>
          <p className="text-body text-ink"><span className="bg-primary-soft">Selected text</span> uses the soft teal with body ink.</p>
        </div>
        <div>
          <Sub>Scrollbar</Sub>
          <div className="pz-scroll h-24 overflow-y-auto border border-line bg-page p-3 text-caption text-ink" tabIndex={0} role="region" aria-label="Scrollbar example">
            {Array.from({ length: 8 }, (_, i) => <p key={i}>Line {i + 1} of a scrolling panel.</p>)}
          </div>
          <p className="mt-2 text-caption font-normal text-ink-soft">Thin, in the field edge colour, darker on hover.</p>
        </div>
      </div>
    </Section>
  )
}
