// src/pointzero/views/sprint/AllSources.jsx — every web address from the
// project's research in one place (user, 2026-12-04): the sources behind the
// claims, then everything else the searches returned. Links open in a new tab;
// only http(s) addresses become links (ui/safeUrl.js).

import { Link2, Search } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { Section } from './parts.jsx'
import { safeExternalUrl } from '../../ui/safeUrl.js'
import { researchSources, SOURCE_STATUS_LABEL } from '../../core/researchSources.js'

const TONE = {
  confirmed: 'border-build-accent bg-build-tint text-build',
  'to-review': 'border-line bg-subtle text-ink-soft',
  rejected: 'border-line bg-page text-ink-soft line-through',
}

function SourceLink({ url, title, domain, pzId }) {
  const href = safeExternalUrl(url)
  if (!href) return <span className="text-body text-ink">{title || domain}</span>
  return (
    <TextLink pzId={pzId} href={href} data-pz-entity-id={href} className="text-body">{title || domain}</TextLink>
  )
}

export default function AllSources({ item }) {
  const { cited, searched, runs } = researchSources(item)
  const none = !cited.length && !searched.length
  const description = none ? undefined
    : `${cited.length} ${cited.length === 1 ? 'source' : 'sources'} behind the research claims${searched.length ? `, and ${searched.length} more the searches found but did not use` : ''}. Confirm or reject each claim inside its pillar.`
  return (
    <Section id="decide-sources" title="All sources" icon={Link2} description={description}>
      {/* No sources yet: Web research is where they come from (user, 2026-12-08: never a dead end). */}
      {none && (
        <EmptyState icon={Link2} title="No sources yet"
          action={(
            <Button pzId="decide.sources.research" variant="secondary" size="sm" icon={Search}
              onClick={() => document.getElementById('decide-research')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              Go to Web research
            </Button>
          )}>
          {runs
            ? 'The research has not returned any sources yet. Search again from Web research.'
            : 'No web research has run on this project yet. Turn it on in Web research below; every address it finds is listed here.'}
        </EmptyState>
      )}
      {cited.length > 0 && (
        <ol className="flex flex-col" data-pz-id="decide.sources.list">
          {cited.map((s) => (
            <li key={s.url} className="flex flex-col gap-1 border-b border-line py-3 last:border-0" data-pz-entity="source" data-pz-entity-id={s.url}>
              <SourceLink url={s.url} title={s.title} domain={s.domain} pzId="decide.sources.open" />
              <span className="break-all text-caption font-normal text-ink-soft">{s.url}</span>
              <span className="flex flex-wrap items-center gap-1.5 text-caption font-normal text-ink-soft">
                <span className={`inline-flex items-center rounded-sm border px-1.5 ${TONE[s.status]}`}>{SOURCE_STATUS_LABEL[s.status]}</span>
                <span>{s.pillars.join(', ')}</span>
                <span aria-hidden="true">·</span>
                <span>{s.claims} {s.claims === 1 ? 'claim' : 'claims'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{s.publishedDate ? `${String(s.publishedDate).slice(0, 10)}${s.dateStatus === 'inferred' ? ' (read from the page)' : ''}` : 'no date'}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {searched.length > 0 && (
        <details className="rounded-md border border-line bg-page">
          <summary data-pz-id="decide.sources.searched" className="cursor-pointer px-3 py-2 text-body font-semibold text-primary">
            Found by the searches but not used ({searched.length})
          </summary>
          <ul className="flex flex-col px-3 pb-2">
            {searched.map((s) => (
              <li key={s.url} className="flex flex-col gap-1 border-b border-line py-2 last:border-0">
                <SourceLink url={s.url} title={s.title} domain={s.domain} pzId="decide.sources.open-searched" />
                <span className="break-all text-caption font-normal text-ink-soft">{s.url}</span>
                {s.pillars.length > 0 && <span className="text-caption font-normal text-ink-soft">Searched for {s.pillars.join(', ')}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  )
}
