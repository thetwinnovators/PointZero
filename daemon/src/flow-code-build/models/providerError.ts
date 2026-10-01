/**
 * What went wrong with a model call, in a form something can branch on.
 *
 * ── Why a type and not a message ─────────────────────────────────────────
 *
 * Node's fetch throws `TypeError: fetch failed` for every transport failure
 * there is and puts the reason on `error.cause`. Reading that cause into the
 * message was the first fix and it was the right one — a run recorded as
 * `primitives: fetch failed` is a sentence with no information in it.
 *
 * But a message is for a person, and the decisions here are not made by a
 * person. Whether to retry, whether to shrink the context and try again,
 * whether to stop the run entirely — those are made in code, and code that
 * decides by matching a regex against prose is code that breaks when somebody
 * improves the wording. The retry policy really did work this way: a set of
 * `errno` strings, which meant a failure arriving with no `code` at all — the
 * shared client's timeout, for one — was invisible to it.
 *
 * So the cause is read once, here, and turned into a classification. The
 * message is still written for a person and still carries the detail. Nothing
 * downstream has to parse it.
 *
 * ── The one that matters most ────────────────────────────────────────────
 *
 * `aborted` and `timeout` are different, and they arrive as the same
 * `AbortError`. A request that outlived its budget may be worth another go
 * with less context. A request somebody cancelled must never be retried: the
 * person has already said stop, and a retry is the machine saying no.
 *
 * Telling them apart cannot be done from the error, because the error is
 * identical. It is done by knowing which timer fired, which is why the
 * classification is passed in by whoever owns the controller rather than
 * guessed at here.
 */

export type FailureClass =
  /** The host does not resolve. A name is wrong, or there is no network. */
  | 'dns_failure'
  /** The host resolves and nothing is listening. Ollama is not running. */
  | 'connection_refused'
  /** The connection died mid-request — what a runner eviction looks like. */
  | 'connection_reset'
  /** TLS could not be established. */
  | 'tls_failure'
  /** Our own budget ran out. */
  | 'timeout'
  /** Somebody asked for this to stop. Never retried. */
  | 'aborted'
  /** The server answered, and the answer was a refusal. */
  | 'http_error'
  /** The server has no such model. */
  | 'model_missing'
  /** The model cannot do what was asked of it. */
  | 'model_incapable'
  /** It answered, and the answer was empty. */
  | 'empty_response'
  /** Classified honestly as unclassified, rather than guessed at. */
  | 'unknown'

/**
 * The failures where the same request, sent again, might work.
 *
 * Deliberately short, and every entry has a reason:
 *
 *  · `connection_reset` — Ollama restarting a runner under VRAM pressure. The
 *    request lost its result either way, so sending it again costs nothing.
 *  · `connection_refused` — nothing ran, so nothing is repeated. On this
 *    machine it is usually a port relay that has not come back up yet.
 *
 * `timeout` is not here on purpose. It is handled a layer up by retrying with
 * *less context*, because a timeout usually means the request was too big
 * rather than that the connection was unlucky; an identical retry would take
 * just as long and fail the same way.
 *
 * `dns_failure` is not here because a second lookup will not make a host
 * exist. `aborted` is not here because retrying a cancellation is the one
 * retry that is always wrong.
 */
const RETRYABLE: ReadonlySet<FailureClass> = new Set<FailureClass>([
  'connection_reset',
  'connection_refused',
])

export class ProviderError extends Error {
  readonly classification: FailureClass
  /** Whether sending the identical request again is worth doing. */
  readonly retryable: boolean
  readonly url?: string
  /** How long was allowed, for the failures where that is the question. */
  readonly waitedMs?: number
  /** The HTTP status, when there was one. */
  readonly status?: number

  constructor(
    message: string,
    classification: FailureClass,
    details: { cause?: unknown; url?: string; waitedMs?: number; status?: number } = {},
  ) {
    super(message)
    this.name = 'ProviderError'
    this.classification = classification
    this.retryable = RETRYABLE.has(classification)
    this.url = details.url
    this.waitedMs = details.waitedMs
    this.status = details.status
    if (details.cause !== undefined) this.cause = details.cause
  }
}

export const isProviderError = (e: unknown): e is ProviderError => e instanceof ProviderError

/**
 * The classification of a failure, whether or not it is one of ours.
 *
 * Anything that is not a ProviderError is `unknown` rather than guessed at —
 * an exception from somewhere else in the stack is not a transport failure and
 * should not be retried as though it were.
 */
export const classOf = (e: unknown): FailureClass =>
  isProviderError(e) ? e.classification : 'unknown'

export const isRetryable = (e: unknown): boolean => isProviderError(e) && e.retryable

/** errno and undici codes, mapped to what they mean. */
const CODE_CLASSES: ReadonlyMap<string, FailureClass> = new Map<string, FailureClass>([
  ['ENOTFOUND', 'dns_failure'],
  ['EAI_AGAIN', 'dns_failure'],
  ['ECONNREFUSED', 'connection_refused'],
  ['ECONNRESET', 'connection_reset'],
  ['UND_ERR_SOCKET', 'connection_reset'],
  ['EPIPE', 'connection_reset'],
  ['ECONNABORTED', 'connection_reset'],
  ['UND_ERR_HEADERS_TIMEOUT', 'timeout'],
  ['UND_ERR_BODY_TIMEOUT', 'timeout'],
  ['ETIMEDOUT', 'timeout'],
  ['CERT_HAS_EXPIRED', 'tls_failure'],
  ['DEPTH_ZERO_SELF_SIGNED_CERT', 'tls_failure'],
  ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'tls_failure'],
  ['SELF_SIGNED_CERT_IN_CHAIN', 'tls_failure'],
])

/**
 * Finds the code, wherever in the cause chain it is hiding.
 *
 * Not one level: the shared client wraps a fetch failure in an Error of its
 * own, so the TypeError carrying the code sits one link down. Checking only
 * the top is why the text phases — Gate 0, Research, Architecture, Design —
 * got no retry at all while the tool path did.
 */
export function transportClassOf(err: unknown): FailureClass | null {
  let node: unknown = err
  for (let depth = 0; node && depth < 6; depth++) {
    const code = (node as { code?: unknown }).code
    if (typeof code === 'string') {
      const known = CODE_CLASSES.get(code)
      if (known) return known
    }
    node = (node as { cause?: unknown }).cause
  }
  return null
}

/** The detail worth putting in the message, from wherever it is. */
export function transportDetail(err: unknown): string {
  let node: unknown = err
  for (let depth = 0; node && depth < 6; depth++) {
    const n = node as { code?: unknown; message?: unknown }
    if (typeof n.code === 'string' && typeof n.message === 'string') return n.message
    node = (node as { cause?: unknown }).cause
  }
  return err instanceof Error ? err.message : String(err)
}

/** What a person should try, for the classes where there is an answer. */
export const REMEDY: Partial<Record<FailureClass, string>> = {
  dns_failure: 'the host name does not resolve — check the address, not the server',
  connection_refused: 'nothing is listening there; is `ollama serve` running?',
  connection_reset: 'the server closed the connection mid-request, which it does when it evicts '
    + 'a model to make room for another',
  tls_failure: 'the certificate could not be verified — on this machine that is usually the '
    + 'antivirus intercepting TLS, and the fix is the system CA store, never disabling verification',
}
