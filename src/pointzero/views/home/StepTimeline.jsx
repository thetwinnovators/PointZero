// src/pointzero/views/home/StepTimeline.jsx — how a project runs, as a
// numbered timeline (the user's reference, 2026-12-02): a circle per step on
// one connecting line, who does it, the step's name and one line on what
// happens. A step that is switched off is drawn dashed and says what turns
// it on. On a narrow screen the steps stack, without the line.

import { User, Cpu } from 'lucide-react'

/**
 * steps: [{ n, phase, who: 'You' | 'PointZero', text, off?, offText? }]
 */
/** Who does a step, in colour: the number and the pill under it match (user, 2026-12-02). */
const tone = (who) => (who === 'You' ? 'border-transparent bg-primary-tint text-primary' : 'border-transparent bg-copilot-tint text-copilot')

export default function StepTimeline({ steps, label }) {
  return (
    <ol
      aria-label={label}
      // The line runs from the first circle's centre to the last one's.
      style={{ '--pz-steps': steps.length, '--pz-edge': `${50 / steps.length}%` }}
      className="relative grid grid-cols-1 gap-5 pg-sm:grid-cols-[repeat(var(--pz-steps),minmax(0,1fr))] pg-sm:gap-3 pg-sm:before:absolute pg-sm:before:left-[var(--pz-edge)] pg-sm:before:right-[var(--pz-edge)] pg-sm:before:top-[15px] pg-sm:before:h-0.5 pg-sm:before:bg-primary-soft pg-sm:before:content-['']"
    >
      {steps.map((s) => {
        const Who = s.who === 'You' ? User : Cpu
        return (
          <li key={s.n} className="relative flex flex-col items-center gap-2 text-center">
            <span
              aria-hidden="true"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-pill border font-data text-body font-semibold ${tone(s.who)} ${s.off ? 'border-dashed' : ''}`}
            >
              {s.n}
            </span>
            {/* Who does it (user, 2026-12-02): You in teal, PointZero in magenta. */}
            <span className={`inline-flex items-center gap-1 rounded-pill border h-5 px-2 text-caption font-normal ${tone(s.who)}`}>
              <Who size={11} strokeWidth={1.5} aria-hidden="true" />{s.who}
            </span>
            <span className="text-h3 font-semibold text-heading">
              <span className="sr-only">{`Step ${s.n}: `}</span>{s.phase}{s.off && <span className="font-normal"> (off)</span>}
            </span>
            {/* 14 px (user, 2026-12-08; was 13 px from 2026-12-07). */}
            <span className="max-w-[24ch] text-caption font-normal text-ink">{s.off ? s.offText : s.text}</span>
          </li>
        )
      })}
    </ol>
  )
}
