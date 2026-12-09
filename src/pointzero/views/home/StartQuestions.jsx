// src/pointzero/views/home/StartQuestions.jsx — the quick questions after the
// start box (One Start, Curated Path update §3.2, CP-2, CP-10; phase P2).
//
// Each question says why it is asked, in one line, and has Skip and "Let
// Copilot decide". A decided answer is marked "Assumed", never as yours.
// The chosen option of a question shows a border, a check and the word
// "Selected", so it never depends on colour alone. Options are native radio
// buttons, so arrow keys, focus and screen readers work as for any radio
// group. Above the questions, "Looks like: … Change" shows the project type
// PointZero inferred, and lets you choose another.

import { useId, useState } from 'react'
import { Lightbulb, Briefcase, Package, Compass, CalendarCheck, ClipboardList, Target, Scale, Users, User, TrendingUp, Timer, Clock, Hourglass, Globe, HardDrive } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Skeleton } from '../../design/components/Misc.jsx'
import { ZERO } from '../../design/components/logoPaths.js'
import { LogoMark } from '../../design/components/Logo.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { AiPill } from '../../design/components/Origin.jsx'
import { PROJECT_TYPES, decideFor, optionLabel, outputChoices } from '../../core/questionnaire.js'

/** "Looks like: Evaluating an idea. Change" (CP-10). `brief`: the explanation only when you open Change (it was on the screen before). */
export function TypeTag({ inferred, value, onChange, brief = false, glass = false, why = null }) {
  const [open, setOpen] = useState(false)
  const t = PROJECT_TYPES[value]
  return (
    <div data-pz-id="home.questions.type" className={`flex flex-col gap-2 ${glass ? 'pz-glass rounded-none px-5 py-4 md:px-7 md:py-5' : 'rounded-md border border-line bg-page/70 px-4 py-3'}`}>
      <p className="text-body text-ink">
        <span className="font-semibold">Looks like: {t.label}.</span>{' '}
        <button type="button" data-pz-id="home.questions.type-change" aria-expanded={open} onClick={() => setOpen((o) => !o)}
          className="text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          {open ? 'Done' : 'Change intent'}
        </button>
      </p>
      {/* why: the conclusion explained from your answers and your words (user, 2026-12-03). */}
      {(!brief || open) && (why?.length
        ? <p className="text-body text-ink">{why.join(' ')}</p>
        : <p className="text-caption text-ink-soft">{t.text} {inferred.overridden ? 'You chose it.' : inferred.why}</p>)}
      {open && (
        <ChoiceGroup
          pzId="home.questions.type-option"
          legend="What kind of project is it?"
          options={Object.values(PROJECT_TYPES).map((p) => ({ value: p.key, label: p.label, text: p.text }))}
          value={value}
          onChange={(v) => onChange(v)}
        />
      )}
    </div>
  )
}

/** One question: its title, why, the options or a text box, and Skip / Let Copilot decide. */
/**
 * A panel with the landing page's marks peeking out behind it (user,
 * 2026-12-03): the teal point behind the bottom left, and behind the top
 * right either the logo's zero (mark="zero") or the section's number.
 * Decorative; hidden on phones.
 */
export function PeekPanel({ mark = null, children }) {
  // Panels cascade in, one after another, in their order (user, 2026-12-03; base.css .pz-stagger).
  const order = mark === 'zero' ? 0 : Number(mark) || 0
  return (
    <div className="pz-stagger relative" style={{ '--pz-i': order }}>
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-3 -left-3 hidden h-10 w-10 bg-signal md:block" />
      {mark === 'zero' ? (
        <svg aria-hidden="true" focusable="false" viewBox="20 8 40 48" className="pointer-events-none absolute -right-5 -top-5 hidden h-[64px] w-[53px] fill-page md:block">
          <path d={ZERO} fillRule="evenodd" />
        </svg>
      ) : mark != null && (
        <span aria-hidden="true" className="pointer-events-none absolute -right-4 -top-10 hidden select-none font-heading text-[72px] font-semibold leading-none text-page md:block">{mark}</span>
      )}
      <div className="relative">{children}</div>
    </div>
  )
}

/**
 * The questions' placeholders while the step loads (user, 2026-12-03): the
 * description panel and the first panels, as glass shapes with shimmering lines.
 */
export function QuestionsSkeleton({ count = 3 }) {
  const lines = (widths) => widths.map((w, i) => <Skeleton key={i} className={`h-4 ${w}`} />)
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-10">
      <span className="sr-only">Loading the questions</span>
      <div aria-hidden="true" className="flex flex-col gap-3 pz-glass rounded-none px-5 py-4 md:px-7 md:py-5">
        {lines(['w-56', 'w-40', 'w-full', 'w-3/4'])}
      </div>
      {Array.from({ length: Math.min(Math.max(count, 1), 3) }, (_, n) => (
        <div key={n} aria-hidden="true" className="flex flex-col gap-3 pz-glass rounded-none px-5 py-4 md:px-7 md:py-5">
          {lines(['w-72', 'w-1/2'])}
          <div className="grid gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3].map((c) => <Skeleton key={c} className="h-14" />)}
          </div>
        </div>
      ))}
    </div>
  )
}

/** `extra`: shown under the answers, above Skip (the situation's "Looks like", user 2026-12-03). `number`: the section's number, behind its top right. */
export function Question({ q, answer, answers, onAnswer, extra = null, number = null }) {
  const id = useId()
  const set = (value, by = 'you') => onAnswer(q.key, { value, by })
  const state = answer?.by === 'skipped' ? 'Skipped. You can answer it later.'
    : answer?.by === 'copilot' ? `Assumed by Agent .0: ${q.options ? optionLabel(q.key, answer.value) : answer.value || q.none}. Pick an answer to replace it.`
      : null
  return (
    <PeekPanel mark={number}>
    <fieldset data-pz-id="home.questions.question" data-question={q.key} className="flex flex-col gap-2 pz-glass rounded-none px-5 py-4 md:px-7 md:py-5">
      <legend className="sr-only">{q.title}{q.optional ? ' (Optional)' : ''}</legend>
      {/* Teal questions (user, 2026-12-03); "(Optional)" beside the question, not under the box. */}
      <p aria-hidden="true" className="pz-panel-heading text-h3 text-primary">{q.title}{q.optional && <span className="ml-2 text-body font-normal text-ink">(Optional)</span>}</p>
      <p id={`${id}-why`} className="-mt-1 text-caption text-ink-soft">Why we ask: {q.why}</p>
      {q.options ? (
        // Question 3 lists the presets that fit the situation, the recommended one first (user, 2026-12-09).
        <ChoiceGroup pzId="home.questions.option" icons={OPTION_ICONS[q.key]} legend={q.title} describedBy={`${id}-why`} options={q.key === 'outputs' ? outputChoices(answers) : q.options} value={answer?.by === 'skipped' ? null : answer?.value} onChange={(v) => set(v)} bare aiPicked={answer?.by === 'copilot'} />
      ) : (
        <TextArea
          pzId="home.questions.text"
          label="Your answer"
          rows={2}
          dictate
          value={answer?.by === 'you' ? answer.value : ''}
          onChange={(e) => set(e.target.value)}
          placeholder={q.placeholder}
          className="resize-y text-body"
        />
      )}
      {extra}
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="home.questions.skip" size="sm" variant="tertiary" onClick={() => onAnswer(q.key, { value: null, by: 'skipped' })} aria-label={`Skip: ${q.title}`}>Skip</Button>
        <Button pzId="home.questions.decide" size="sm" variant="tertiary" onClick={() => set(decideFor(q.key, answers), 'copilot')} aria-label={`Let Agent .0 decide: ${q.title}`}>
          {/* "Let Agent .0 decide", the .0 as the mark (user, 2026-12-04). */}
          <span aria-hidden="true" className="inline-flex items-center gap-1">Let Agent<LogoMark size={16} className="-ml-0.5" />decide</span>
        </Button>
        {state && <span role="status" className="inline-flex flex-wrap items-center gap-2 text-caption text-ink-soft">{answer?.by === 'copilot' && !q.options && <AiPill />}{state}</span>}
      </div>
    </fieldset>
    </PeekPanel>
  )
}

// An icon on each answer (user, 2026-12-03), by question and value. "Not sure, recommend" shows the .0 mark: PointZero decides (never sparkles).
const OPTION_ICONS = {
  situation: { idea: Lightbulb, client: Briefcase, product: Package, exploring: Compass },
  outputs: { clientMeeting: CalendarCheck, clientNeeds: ClipboardList, shouldIBuild: Scale, solveProblem: Target, understandUsers: Users, recommend: LogoMark },
  audience: { me: User, team: Users, client: Briefcase, investors: TrendingUp },
  time: { '15m': Timer, '1h': Clock, deep: Hourglass },
  research: { yes: Globe, no: HardDrive },
}

/** Radio cards: border, check and "Selected" on the chosen one. `icons`: value → icon component. Three answers sit in three columns (user, 2026-12-03). */
// `aiPicked`: Copilot chose the answer, so the chosen card carries the AI pill (user, 2026-12-03).
export function ChoiceGroup({ pzId, legend, options, value, onChange, describedBy, bare = false, icons = null, aiPicked = false }) {
  const name = useId()
  const list = (
    <div role="radiogroup" aria-label={legend} aria-describedby={describedBy} className={`grid gap-2 sm:grid-cols-2 ${options.length === 3 ? 'lg:grid-cols-3' : ''}`}>
      {options.map((o) => {
        const on = value === o.value
        const Icon = icons?.[o.value]
        return (
          <label key={o.value} data-pz-id={pzId} data-value={o.value}
            className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-[background-color,border-color] duration-200 ease-out-soft has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${on ? 'border-2 border-primary bg-primary-tint' : 'border-transparent bg-page/35 hover:border-primary'}`}>
            <input type="radio" name={name} value={o.value} checked={on} onChange={() => onChange(o.value)} data-pz-id={pzId} data-pz-entity-id={o.value} className="sr-only" />
            {/* One choice of several: a round mark with a dot, as a radio button (usability test, 2026-12-03). Round via the pill token: the user allowed it for radio marks (2026-12-03). */}
            <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-pill border-2 ${on ? 'border-primary bg-page' : 'border-ink-muted bg-page'}`}>
              {on && <span className="h-2.5 w-2.5 rounded-pill bg-primary" />}
            </span>
            {Icon && <Icon size={20} strokeWidth={1.5} aria-hidden="true" className={`mt-0.5 shrink-0 ${on ? 'text-primary' : 'text-ink'}`} />}
            <span className="flex min-w-0 flex-col">
              <span className="flex flex-wrap items-center gap-x-2 text-body font-semibold text-ink">{o.label}{o.recommended && <span className="text-caption font-semibold text-ink-soft">Recommended</span>}{on &&<span className="text-caption font-semibold text-primary">Selected</span>}{on && aiPicked && <AiPill detail="Chosen by Agent .0. Pick an answer to replace it." />}</span>
              {o.text && <span className="text-caption text-ink-soft">{o.text}</span>}
              {/* What the option makes, by name (user, 2026-12-09). */}
              {o.makes && <span className="mt-1 text-caption text-ink"><span className="font-semibold">Makes:</span> {o.makes}</span>}
            </span>
          </label>
        )
      })}
    </div>
  )
  return bare ? list : <div className="flex flex-col gap-2"><p className="text-caption font-semibold text-primary">{legend}</p>{list}</div>
}
