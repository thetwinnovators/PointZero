// daemon/src/integrations/poschi/product/runAnalyses.ts
//
// The three source-derived reviews, run and kept.
//
// ── Why they share one entry point ───────────────────────────────────────────
//
// All three read the same checkout. Running them separately meant reading 148
// files three times and, worse, meant three answers that could disagree about
// what they had read — a product review naming a file the quality review had
// not seen would be two reports about two codebases.
//
// So the files are read once and handed to each. The provenance they report is
// therefore identical by construction rather than by care.
//
// ── Where the checkout is ────────────────────────────────────────────────────
//
// Configurable, and stored with the result. A path baked into the code would
// make every finding true of one machine, and a report whose provenance line
// cannot be trusted is a report with no provenance line.

import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { readLocalSource } from './localRepo.js'
import { analyseLocal, type LocalAnalysis } from './fromLocal.js'
import { opportunitiesFrom, sortOpportunities, type Opportunity } from './opportunities.js'
import { structuralOpportunities } from './structural.js'
import { buildRoadmap, type Roadmap } from './roadmap.js'
import {
  fingerprintOf, diffFingerprints, type Fingerprint, type CodeChanges,
} from '../score/fingerprint.js'
import { analyseCompliance, type ComplianceReport } from '../compliance/analyse.js'
import { analyseSecurity, type SecurityReport } from '../security/analyse.js'
import { analyseQuality, type QualityReport } from '../quality/analyse.js'
import { analyseMonetization, type MonetizationReport } from '../monetization/analyse.js'
import { analyseSeo, type SeoReport } from '../seo/analyse.js'
import { analyseMarketplace, type MarketplaceReport } from '../marketplace/analyse.js'
import { analyseJourneys, type JourneyReport } from '../journeys/analyse.js'
import { analyseMarketing, type MarketingReport } from '../marketing/analyse.js'

const FILE = 'poschi-analyses.json'

/** Where the checkout is, unless told otherwise. */
export const DEFAULT_ROOT = join(homedir(), 'Desktop', 'POSCHI')

/**
 * Capabilities the deployed product is known to have.
 *
 * Used to test whether the checkout is current. Both of these are things
 * FlowAgent has watched the live system do, which is why they can be asserted
 * at all — a list of things somebody assumed would prove nothing.
 */
const EXPECT_LIVE = [
  {
    expected: 'an agent-error-feed edge function',
    knownFrom: 'FlowAgent pulls it and it answers with real issues',
    pattern: /agent-error-feed/,
  },
  {
    expected: 'a global ErrorBoundary capturing client errors',
    knownFrom: 'the POSCHI admin Error Log describes it',
    pattern: /ErrorBoundary|componentDidCatch|getDerivedStateFromError/,
  },
]

export interface StoredAnalyses {
  root: string
  analysedAt: string
  newest: string | null
  filesScanned: number
  filesTotal: number
  stale: boolean
  product: LocalAnalysis
  opportunities: Opportunity[]
  roadmap: Roadmap
  quality: QualityReport
  monetization: MonetizationReport
  seo: SeoReport
  marketplace: MarketplaceReport
  journeys: JourneyReport
  compliance: ComplianceReport
  security: SecurityReport
  marketing: MarketingReport
  /** Path -> content hash, so the next run can say what moved. */
  fingerprint: Fingerprint
  /** What moved since the previous run. Empty lists with `comparedTo: null` on
   *  a first run, which is not the same as nothing having changed. */
  changes: CodeChanges
}

export type RunResult =
  | { ok: true; stored: StoredAnalyses }
  | { ok: false; reason: string }

export function runAnalyses(
  root: string,
  now: Date = new Date(),
  /** The previous run, so this one can report what moved. Null on the first. */
  previous: { fingerprint: Fingerprint; at: string } | null = null,
): RunResult {
  if (!existsSync(root)) {
    return {
      ok: false,
      reason: `Nothing at ${root}. Point this at the POSCHI checkout — a folder that does not exist `
        + 'produces an empty analysis, which reads exactly like a product with nothing in it.',
    }
  }

  const src = readLocalSource(root)
  if (src.files.length === 0) {
    return { ok: false, reason: `No source files under ${root}.` }
  }

  const pkgPath = join(root, 'package.json')
  const pkg = existsSync(pkgPath)
    ? JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>
    : null

  // Taken from the same read every analyser sees, so "what changed" and "what
  // was found" can never describe two different sets of files.
  const fingerprint = fingerprintOf(src.files)

  const product = analyseLocal(root, { now, source: src })
  const quality = analyseQuality(src.files, {
    pkg: pkg as never,
    allPaths: src.files.map((f) => f.path),
    expectLive: EXPECT_LIVE,
  })
  // The staleness verdict is decided once, by the quality pass, and handed to
  // the others. Three modules deciding it separately is how two reports end up
  // disagreeing about whether their own findings can be trusted.
  const monetization = analyseMonetization(src.files, { pkg: pkg as never, stale: quality.stale })

  // How many screens a crawler could reach without an account. Null where no
  // router was read — unknown is not zero, and treating it as zero would tell a
  // team their product is unindexable when nobody looked.
  const publicRoutes = product.routerSources.length === 0
    ? null
    : Object.values(product.map.roles).filter((r) => r.role === 'anonymous').length

  const seo = analyseSeo(src.files, { allPaths: src.files.map((f) => f.path), publicRoutes })

  // Both read the router's own output rather than re-deriving it, so a screen
  // named in one report is the same screen in the others.
  const routePaths = product.map.sitemap.map((s) => s.route)
  const marketplace = analyseMarketplace(src.files, { routes: routePaths, stale: quality.stale })
  const journeys = analyseJourneys(src.files, { roles: product.map.roles, stale: quality.stale })

  const routes = product.map.sitemap.map((s) => ({ route: s.route, element: s.name }))
  const opportunities = sortOpportunities([
    ...opportunitiesFrom(product.audit, null),
    ...structuralOpportunities(
      routes, product.map.roles, product.map.guardsFound,
      product.routerSources[0]?.path ?? 'the router',
    ),
  ])

  return {
    ok: true,
    stored: {
      root,
      analysedAt: now.toISOString(),
      newest: src.newest,
      filesScanned: src.files.length,
      filesTotal: src.total,
      stale: quality.stale,
      product,
      opportunities,
      roadmap: buildRoadmap(opportunities),
      quality,
      monetization,
      seo,
      marketplace,
      journeys,
      // Reads the same files as everything else, and takes the images and the
      // guard verdict from the passes that already established them — so the
      // accessibility finding and the SEO report cannot disagree about one set
      // of images.
      compliance: analyseCompliance(src.files, {
        images: seo.facts.images,
        routeGuards: product.map.guardsFound,
        collectsPayment: monetization.surfaces.processors.length > 0
          || monetization.surfaces.chargeSites.length > 0,
      }),
      // Given the root as well as the files: the shared loader keeps source
      // extensions only, and the security pass needs supabase/config.toml plus the
      // docs and scripts a pasted key actually lands in.
      security: analyseSecurity(src.files, { root }),
      // Reads the router and the metadata the passes above already established,
      // so this section can never disagree with Product intel about how many
      // screens are public or with SEO about what a shared link looks like.
      marketing: analyseMarketing(src.files, {
        publicRouteCount: publicRoutes,
        hasLinkPreviewMeta: Array.isArray((seo as any).facts?.openGraph)
          ? (seo as any).facts.openGraph.length > 0
          : null,
        hasCanonical: typeof (seo as any).facts?.canonical === 'boolean'
          ? (seo as any).facts.canonical
          : null,
        stale: quality.stale,
      }),
      fingerprint,
      changes: diffFingerprints(previous?.fingerprint ?? null, fingerprint, previous?.at ?? null),
    },
  }
}

/** Written through a temp file, so a crash mid-write leaves the last good
 *  analysis rather than half of the new one. */
export function writeStoredAnalyses(configDir: string, stored: StoredAnalyses): void {
  const target = join(configDir, FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(stored), 'utf8')
  renameSync(tmp, target)
}

/** Null when nothing has been run. Not an empty analysis: "nobody has looked"
 *  and "the product has nothing in it" are opposite findings. */
export function readStoredAnalyses(configDir: string): StoredAnalyses | null {
  const p = join(configDir, FILE)
  if (!existsSync(p)) return null
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'))
    return parsed?.product ? parsed as StoredAnalyses : null
  } catch {
    return null
  }
}
