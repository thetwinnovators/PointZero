// daemon/src/ui/serveUi.ts
//
// The built application, served by the daemon.
//
// ── The fallback has to be selective ─────────────────────────────────────────
//
// A single-page app needs unknown paths to return index.html, or a refresh on
// /poschi/reports 404s. But applying that to every unmatched path turns a
// missing or mistyped API call into a 200 with an HTML body, which a fetch()
// parses as JSON and fails somewhere far from the cause — the response looks
// like an ordinary success, so the caller finding out is the only signal
// this failure mode ever gives.
//
// ── Why this is decided by Accept, not by the path ────────────────────────────
//
// Two earlier versions of this file tried to answer "is this path ours?"
// from the URL alone: first a hand-written list of namespaces to exclude
// from the fallback (/api, /os, /health, /mcp), then a set of namespaces
// derived from the daemon's own registered routes. Both failed against this
// app's real URL design, in the same direction: the daemon and its own SPA
// deliberately share top-level words. /venture-flow, /poschi, /system,
// /globe, /flowtask and /flow-trade each name both a daemon namespace and a
// client-side page, and the API only ever implements PART of what lives
// under that word — e.g. /venture-flow/items/:id, never bare
// /venture-flow/:id, which is the SPA's own item page (src/App.jsx). No
// amount of path-shape matching can tell "the daemon doesn't have this
// sub-path" apart from "this sub-path was never the daemon's to have" — both
// look identical from the URL alone. The derived version got this wrong in
// exactly the way the hand-written list did, just for different paths: a
// hard refresh on /poschi/reports or /venture-flow/<id> returned a JSON 404
// instead of the app, which is a worse regression than the one this file was
// being rewritten to fix.
//
// The one signal that actually answers the real question — does the CALLER
// want a page, or data? — is the Accept header, and every real caller here
// already sets it correctly without being asked to. A browser navigating to
// any URL (typed, clicked, refreshed) sends "Accept: text/html, ..." because
// that is what browsers do for top-level navigations, unconditionally. A
// fetch() call sends "Accept: */*" unless the caller overrides it, and
// nothing in this codebase's daemon clients does (checked: osApi.js,
// systemApi.js, flow-trade/api.js, and siblings all omit Accept and rely on
// the fetch() default). So: an unmatched request that wants HTML gets the
// app, on the working assumption that only the SPA's own client router can
// say whether that page exists. An unmatched request that does not — no
// Accept header, "*/*", "application/json", anything without "text/html" in
// it — gets a 404, because the one thing it is certainly not asking for is
// HTML. This needs no list and nothing to keep in sync: it isn't a property
// of what the daemon happens to have registered today, it's a property of
// what browsers and fetch() have always done.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance } from 'fastify'

export interface UiOptions {
  /** Absolute path to the Vite build output. */
  dist: string
}

export async function registerUi(app: FastifyInstance, o: UiOptions): Promise<void> {
  const built = existsSync(join(o.dist, 'index.html'))

  if (!built) {
    // A blank window with a 404 in the console is the least useful thing this
    // could do. Say what is missing and how to fix it.
    app.get('/', async (_req, reply) => {
      reply.code(503).type('text/html')
      return '<!doctype html><meta charset="utf-8">'
        + '<title>FlowAgent is not built</title>'
        + '<body style="font-family:system-ui;max-width:40rem;margin:4rem auto;line-height:1.6">'
        + '<h1>FlowAgent is not built yet</h1>'
        + '<p>The daemon is running, but there is no <code>dist/</code> to serve.</p>'
        + '<p>From the project root, run:</p>'
        + '<pre style="background:#f4f4f4;padding:1rem">npm run build</pre>'
        + '<p>Then reload this page.</p>'
    })
    return
  }

  // ── This route list is a snapshot, taken once, right here ────────────────
  //
  // wildcard: false makes @fastify/static glob dist/ once, at this line, and
  // register one route per file it finds. Run `npm run build` again without
  // restarting the daemon and the files on disk change but the registered
  // routes don't.
  //
  // index.html still looks fine: its route was registered against the old
  // build, but @fastify/static streams file *content* off disk per request
  // rather than caching it (checked directly — editing dist/index.html on
  // disk while the daemon kept running changed what the next request served,
  // with no restart), so the daemon immediately serves the NEW index.html.
  // That new index.html references the new build's content-hashed JS/CSS —
  // assets/index-<newhash>.js — and nothing registered a route for that
  // filename, because the one-time glob above never saw it (also checked
  // directly: a file dropped into dist/assets/ after this line 404s). The
  // result is a page that loads and then white-screens on its own missing
  // script, and nothing about the request for / hints at why. The fix is
  // restarting the daemon after every build, not a code change here —
  // watch-and-reload is out of scope for this file.
  //
  // Testing this by hand has the same trap in miniature: curl defaults to
  // `Accept: */*`, which the notFoundHandler below treats as "not asking for
  // HTML" (see the file header), so `curl .../poschi/reports` 404s even when
  // the build is current and everything is working. Pass
  // `-H "Accept: text/html"` to see what a browser would actually get.
  await app.register(fastifyStatic, { root: o.dist, wildcard: false })

  app.setNotFoundHandler(async (req, reply) => {
    // See the file header for why Accept, not the path, is the signal: a
    // browser navigation always prefers text/html; this codebase's own
    // fetch() calls never do.
    if ((req.headers.accept ?? '').includes('text/html')) {
      return reply.sendFile('index.html')
    }
    reply.code(404)
    return { error: 'not found' }
  })
}
