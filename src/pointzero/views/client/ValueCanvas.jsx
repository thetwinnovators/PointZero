// src/pointzero/views/client/ValueCanvas.jsx — the Value Proposition Canvas
// in phase 3 (user, 2026-12-02): the product side (benefits, features,
// experience, the product and its ideal customer) and the customer side
// (wants, needs, fears and substitutes), laid out as in Peter J. Thomson's
// canvas. Each block holds cards, like the Business Model Canvas; the
// summary above it is counted by code from the accepted cards.

import { ArrowLeft, Plus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { VALUE_CANVAS, accepted, valueSummary } from '../../core/discovery.js'

const BLOCK = Object.fromEntries(VALUE_CANVAS.blocks.map((b) => [b.key, b]))
// Where each block sits on a wide screen, inside its side.
const AREA = {
  benefits: 'pg-md:col-start-1 pg-md:row-start-1',
  features: 'pg-md:col-start-1 pg-md:row-start-2',
  experience: 'pg-md:col-start-2 pg-md:row-start-1 pg-md:row-span-2',
  wants: 'pg-md:col-start-1 pg-md:row-start-1',
  needs: 'pg-md:col-start-1 pg-md:row-start-2',
  fears: 'pg-md:col-start-2 pg-md:row-start-1 pg-md:row-span-2',
  product: '', customer: '', substitutes: 'pg-md:col-span-2',
}

/** `card(e)` renders an entry; `form(initial)` the add form; `adding` the block being added to. */
export default function ValueCanvas({ item, adding, setAdding, card, form }) {
  const list = accepted(item, 'valueProp')
  const sum = valueSummary(item)

  const block = (key, tall = false) => {
    const b = BLOCK[key]
    const cards = list.filter((e) => e.block === key)
    return (
      <Card as="section" key={key} radius="md" role="listitem" aria-labelledby={`vp-${key}`} data-pz-id="research.value.block" data-pz-entity-id={key}
        className={`flex flex-col gap-3 p-4 ${tall ? 'min-h-[16rem]' : 'min-h-[8rem]'} ${AREA[key]}`}>
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col">
            <h4 id={`vp-${key}`} className="text-body font-semibold text-ink">{b.label}</h4>
            <p className="text-caption font-normal text-ink-soft">{b.ask}</p>
          </div>
          {/* An empty block asks with its own button instead (one button per action; user, 2026-12-09: no dead ends). */}
          {(cards.length > 0 || adding === key) && (
            <Button pzId="research.value.add" data-pz-entity-id={key} variant="tertiary" size="icon" icon={Plus} aria-label={`Add to ${b.label}`} title={`Add to ${b.label}`}
              disabled={adding === key} onClick={() => setAdding(key)} />
          )}
        </div>
        {adding === key && form({ block: key })}
        {cards.map((e) => card(e, { compact: true }))}
        {!cards.length && adding !== key && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-caption font-normal text-ink-soft">Nothing yet.</p>
            <Button pzId="research.value.add" data-pz-entity-id={key} variant="tertiary" size="sm" icon={Plus} aria-label={`Add the first card to ${b.label}`}
              onClick={() => setAdding(key)}>Add the first card</Button>
          </div>
        )}
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-8">
      {/* One summary panel (user, 2026-12-08): counts in the title row, then what
          is missing beside how to read the canvas, instead of three loose blocks. */}
      <Card as="section" radius="md" aria-label="What the canvas holds" data-pz-id="research.value.summary" className="flex flex-col">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-6 pb-4 pt-5">
          <div className="flex flex-col gap-1">
            <h3 className="text-h3 text-heading">What the canvas holds</h3>
            <p className="text-caption font-normal text-ink-soft">Counted by PointZero from the cards you accepted.{sum.pending > 0 ? ` ${sum.pending} ${sum.pending === 1 ? 'draft waits' : 'drafts wait'} for review and ${sum.pending === 1 ? 'is' : 'are'} not counted.` : ''}</p>
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-1">
            {[['cards', sum.cards], ['product side', sum.product], ['customer side', sum.customer]].map(([k, v]) => (
              <div key={k} className="flex items-baseline gap-2"><dd className="font-data text-h3 text-heading">{v}</dd><dt className="text-caption font-normal text-ink-soft">{k}</dt></div>
            ))}
          </dl>
        </div>
        <div className="grid gap-px border-t border-line bg-line pg-lg:grid-cols-2">
          <div className="flex flex-col gap-1.5 bg-page px-6 py-5">
            <h4 className="text-body font-semibold text-heading">Blocks with nothing yet ({sum.emptyBlocks.length})</h4>
            {/* Each empty block starts a card in it (user, 2026-12-08: no dead ends). */}
            {sum.emptyBlocks.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {sum.emptyBlocks.map((b) => (
                  <li key={b.key}>
                    <button type="button" data-pz-id="research.value.empty-block" data-pz-entity-id={b.key} onClick={() => setAdding(b.key)}
                      aria-label={`Add a card to ${b.label}`} title={`Add a card to ${b.label}`}
                      className="inline-flex items-center gap-1 rounded-pill border border-line px-2.5 py-0.5 text-caption font-normal text-primary transition-colors duration-150 hover:border-primary hover:bg-primary-tint">
                      <Plus size={14} strokeWidth={1.5} aria-hidden="true" />{b.label}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-body text-ink">None: every block has a card.</p>}
          </div>
          <div className="flex flex-col gap-1.5 bg-page px-6 py-5">
            <h4 className="text-body font-semibold text-heading">How to read it</h4>
            <p className="max-w-[80ch] text-caption font-normal text-ink">The customer side, on the right, is what the client&apos;s customers want, need and fear, and what they use today instead. The product side, on the left, is what the client offers in answer. Where a want, need or fear has nothing on the product side to answer it, there is a question to ask the client.</p>
          </div>
        </div>
      </Card>

      <div className="grid items-stretch gap-6 pg-xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]" aria-label={VALUE_CANVAS.label}>
        <section aria-labelledby="vp-side-product" className="flex flex-col gap-4">
          <h3 id="vp-side-product" className="text-h3 text-heading">Product</h3>
          <div role="list" aria-label="Product side" className="grid gap-4 pg-md:grid-cols-2">
            {block('benefits')}{block('features')}{block('experience', true)}
          </div>
          <div role="list" aria-label="Product and ideal customer" className="grid gap-4 pg-md:grid-cols-2">
            {block('product')}{block('customer')}
          </div>
        </section>
        {/* The link between the sides, as a labelled connector (user, 2026-12-09: "no one
            notices the arrow"): what the customer wants is answered by the product. */}
        <div aria-hidden="true" className="hidden flex-col items-center gap-2 pt-12 pg-xl:flex">
          <span className="w-px flex-1 bg-line" />
          <span className="flex h-11 w-11 items-center justify-center rounded-pill border border-primary bg-primary-tint text-primary">
            <ArrowLeft size={22} strokeWidth={2} />
          </span>
          <span className="max-w-[9ch] text-center text-caption font-semibold text-primary">Answered by</span>
          <span className="w-px flex-1 bg-line" />
        </div>
        <section aria-labelledby="vp-side-customer" className="flex flex-col gap-4">
          <h3 id="vp-side-customer" className="text-h3 text-heading">Customer</h3>
          <div role="list" aria-label="Customer side" className="grid gap-4 pg-md:grid-cols-2">
            {block('wants')}{block('needs')}{block('fears', true)}{block('substitutes')}
          </div>
        </section>
      </div>
      <p className="text-caption font-normal text-ink-soft">{VALUE_CANVAS.credit}</p>
    </div>
  )
}
