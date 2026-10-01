/**
 * package.json: read it, check it, and change it a field at a time.
 *
 * ── What this is for ─────────────────────────────────────────────────────
 *
 * Told that six packages were imported and undeclared, a model rewrote the
 * manifest as
 *
 *     { "dependencies": ["react", "react-dom"], "devDependencies": {...} }
 *
 * — a list of names with no versions, where npm requires an object — and
 * dropped `name`, `version` and the whole `scripts` block on the way past. It
 * had been asked to add three dependencies.
 *
 * Nothing stopped it, and everything downstream then read the wreckage wrongly
 * rather than loudly: `Object.keys` on that array returns `['0', '1']`, so the
 * import check believed two packages named 0 and 1 were declared.
 *
 * ── Two jobs, deliberately separate ──────────────────────────────────────
 *
 * `validateManifest` answers "is this a manifest at all" about one document.
 * `reviewProposal` answers "may this document replace that one" about a pair.
 * The first catches an array where an object belongs; only the second can
 * catch a manifest that is perfectly valid and has silently lost the scripts
 * that made the project runnable.
 *
 * ── And a third: don't make the model write the whole file ───────────────
 *
 * `applyOperations` adds one dependency by adding one dependency. A model that
 * never has to reproduce a 40-line manifest to change one line of it cannot
 * lose the other 39, and that is a stronger guarantee than any amount of
 * checking what it produced.
 */

export interface ManifestProblem {
  field: string
  /** In the words the model is given to fix it. */
  message: string
}

export interface ValidationResult {
  ok: boolean
  problems: ManifestProblem[]
}

/** Fields npm requires to be objects of name → version string. */
const DEPENDENCY_FIELDS = [
  'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies',
] as const

/**
 * Losing one of these silently is what made a project unrunnable.
 *
 * `scripts` most of all: a manifest with no dev script is a project nothing
 * can start, and that is exactly the state a rewrite left behind.
 */
const IMPORTANT_FIELDS = ['name', 'version', 'scripts', 'type', 'private', 'main', 'module', 'exports'] as const

export type Manifest = Record<string, unknown>

/** Is this document a usable package.json? */
export function validateManifest(manifest: unknown): ValidationResult {
  const problems: ManifestProblem[] = []

  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return {
      ok: false,
      problems: [{
        field: '(root)',
        message: 'package.json must be a JSON object. '
          + `This is ${Array.isArray(manifest) ? 'an array' : typeof manifest}.`,
      }],
    }
  }

  const m = manifest as Manifest

  for (const field of DEPENDENCY_FIELDS) {
    const value = m[field]
    if (value === undefined || value === null) continue

    if (typeof value !== 'object' || Array.isArray(value)) {
      problems.push({
        field,
        message: `"${field}" is ${Array.isArray(value) ? 'an array' : typeof value}. npm requires an object `
          + 'mapping each package name to a version range, for example {"react": "^18.3.1"}.',
      })
      continue
    }

    // Right container, wrong contents: a version is a string.
    for (const [name, range] of Object.entries(value as Record<string, unknown>)) {
      if (typeof range !== 'string') {
        problems.push({
          field: `${field}.${name}`,
          message: `the version for "${name}" is ${Array.isArray(range) ? 'an array' : typeof range}, `
            + 'and it must be a string such as "^18.3.1".',
        })
      } else if (range.trim() === '') {
        problems.push({ field: `${field}.${name}`, message: `"${name}" has an empty version range.` })
      }
    }
  }

  const scripts = m.scripts
  if (scripts !== undefined && scripts !== null) {
    if (typeof scripts !== 'object' || Array.isArray(scripts)) {
      problems.push({
        field: 'scripts',
        message: `"scripts" is ${Array.isArray(scripts) ? 'an array' : typeof scripts}. It must be an object `
          + 'mapping each script name to the command it runs, for example {"dev": "vite"}.',
      })
    } else {
      for (const [name, command] of Object.entries(scripts as Record<string, unknown>)) {
        if (typeof command !== 'string') {
          problems.push({
            field: `scripts.${name}`,
            message: `the "${name}" script is ${typeof command}, and it must be a string.`,
          })
        }
      }
    }
  }

  return { ok: problems.length === 0, problems }
}

export interface ProposalReview {
  allowed: boolean
  /** Fields the proposal would remove that the current manifest has. */
  removedFields: string[]
  /** Scripts it would remove. */
  removedScripts: string[]
  /** Dependencies it would remove, across all four fields. */
  removedDependencies: string[]
  problems: ManifestProblem[]
  /** Everything wrong with it, in the words the model is given to fix it. */
  message?: string
}

/**
 * May this manifest replace that one?
 *
 * Refuses on two counts, and the second is the one that mattered: a proposal
 * can be a perfectly valid package.json and still be a disaster, because it
 * quietly dropped the scripts. Validity is about the document; this is about
 * the difference.
 */
export function reviewProposal(current: unknown, proposed: unknown): ProposalReview {
  const validity = validateManifest(proposed)
  const review: ProposalReview = {
    allowed: false,
    removedFields: [],
    removedScripts: [],
    removedDependencies: [],
    problems: [...validity.problems],
  }

  const before = (current && typeof current === 'object' && !Array.isArray(current))
    ? current as Manifest
    : {}
  const after = (proposed && typeof proposed === 'object' && !Array.isArray(proposed))
    ? proposed as Manifest
    : {}

  for (const field of IMPORTANT_FIELDS) {
    if (before[field] !== undefined && after[field] === undefined) review.removedFields.push(field)
  }

  const scriptsOf = (m: Manifest): string[] => {
    const s = m.scripts
    return (s && typeof s === 'object' && !Array.isArray(s)) ? Object.keys(s as object) : []
  }
  const beforeScripts = new Set(scriptsOf(before))
  const afterScripts = new Set(scriptsOf(after))
  for (const name of beforeScripts) if (!afterScripts.has(name)) review.removedScripts.push(name)

  const depsOf = (m: Manifest): Set<string> => {
    const out = new Set<string>()
    for (const field of DEPENDENCY_FIELDS) {
      const v = m[field]
      if (v && typeof v === 'object' && !Array.isArray(v)) for (const k of Object.keys(v as object)) out.add(k)
    }
    return out
  }
  const beforeDeps = depsOf(before)
  const afterDeps = depsOf(after)
  for (const name of beforeDeps) if (!afterDeps.has(name)) review.removedDependencies.push(name)

  const losses = review.removedFields.length + review.removedScripts.length
  review.allowed = validity.ok && losses === 0

  if (!review.allowed) {
    const lines = ['Blocked: the proposed package.json would not be an improvement on the one that is there.', '']
    for (const p of review.problems) lines.push(`- ${p.message}`)
    if (review.removedFields.length > 0) {
      lines.push(`- It removes fields that are already there: ${review.removedFields.join(', ')}.`)
    }
    if (review.removedScripts.length > 0) {
      lines.push(`- It removes scripts that are already there: ${review.removedScripts.join(', ')}.`)
    }
    lines.push(
      '',
      'No file was changed. Use edit_package_manifest with targeted operations — add_dependency,',
      'remove_dependency, set_script — which change one thing and leave everything else alone.',
    )
    review.message = lines.join('\n')
  }

  return review
}

// ── Semantic operations ────────────────────────────────────────────────────

export type ManifestOperation =
  | { op: 'add_dependency'; name: string; version: string; dev?: boolean }
  | { op: 'remove_dependency'; name: string }
  | { op: 'set_script'; name: string; command: string }
  | { op: 'remove_script'; name: string }

/**
 * Apply operations to a manifest, returning a new one.
 *
 * Everything not named is carried across untouched — which is the entire point.
 * The model says "add react at ^18.3.1" and cannot, by construction, lose the
 * version field while doing it.
 */
export function applyOperations(current: Manifest, operations: ManifestOperation[]): Manifest {
  // A structured clone keeps unrelated fields, including ones this code has
  // never heard of, exactly as they were.
  const next: Manifest = JSON.parse(JSON.stringify(current ?? {}))

  const bucket = (dev: boolean): Record<string, string> => {
    const field = dev ? 'devDependencies' : 'dependencies'
    const existing = next[field]
    if (!existing || typeof existing !== 'object' || Array.isArray(existing)) next[field] = {}
    return next[field] as Record<string, string>
  }

  for (const operation of operations) {
    switch (operation.op) {
      case 'add_dependency': {
        // Where it already lives wins over where the caller would have put it:
        // moving a package between dependencies and devDependencies is a
        // different decision and not one to make by accident.
        const inDev = Boolean((next.devDependencies as Record<string, unknown>)?.[operation.name])
        const inProd = Boolean((next.dependencies as Record<string, unknown>)?.[operation.name])
        const dev = inDev || (!inProd && Boolean(operation.dev))
        bucket(dev)[operation.name] = operation.version
        break
      }
      case 'remove_dependency': {
        for (const field of DEPENDENCY_FIELDS) {
          const v = next[field]
          if (v && typeof v === 'object' && !Array.isArray(v)) delete (v as Record<string, unknown>)[operation.name]
        }
        break
      }
      case 'set_script': {
        const scripts = next.scripts
        if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) next.scripts = {}
        ;(next.scripts as Record<string, string>)[operation.name] = operation.command
        break
      }
      case 'remove_script': {
        const scripts = next.scripts
        if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
          delete (scripts as Record<string, unknown>)[operation.name]
        }
        break
      }
    }
  }

  return next
}

/** Parse, with the failure said in words a model can act on. */
export function parseManifest(text: string): { ok: true; manifest: Manifest } | { ok: false; message: string } {
  try {
    const parsed = JSON.parse(text)
    return { ok: true, manifest: parsed as Manifest }
  } catch (e) {
    return {
      ok: false,
      message: `package.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}. `
        + 'Read it and fix the syntax before changing anything in it.',
    }
  }
}

/** Two spaces and a trailing newline, which is what npm itself writes. */
export function serialiseManifest(manifest: Manifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`
}
