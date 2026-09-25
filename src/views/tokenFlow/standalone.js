// src/views/tokenFlow/standalone.js
//
// Token Flow as one file you can open anywhere.
//
// ── Why this exists ──────────────────────────────────────────────────────────
//
// The page is useful on a machine that will never run FlowAgent — a tablet, a
// work laptop, somebody else's desk. Everything it does already happens in the
// browser, so there is nothing to host: the whole tool fits in one HTML file.
//
// ── The three rules this file follows ────────────────────────────────────────
//
// Nothing leaves this machine. Not a font, not a stylesheet, not a script: one
// that needs a CDN is one that stops working on a plane, so everything is
// inline and it runs from a `file://` URL.
//
// The promise used to be "no network at all", which was simpler and is no
// longer true: the rewrite button talks to Ollama on 127.0.0.1. That is still
// nothing leaving the machine, and it is the narrower claim the tests now pin —
// a fetch to anywhere that is not loopback fails the suite. The wider claim was
// worth giving up for the one feature the four regexes cannot do.
//
// No framework. The app version is React; this is a few hundred lines of plain
// DOM. Shipping React to run four regexes would be most of the file, and would
// need a build step to produce something the user could open.
//
// No storage. It writes nothing — no localStorage, no cookies. Close the tab
// and it is as if it never ran, which is the honest match for what it promises.
//
// ── The drift this is exposed to ─────────────────────────────────────────────
//
// The compression modes exist twice: once as React in `TokenFlow.jsx`, once as
// text in here. That is a real risk and the reason `__tests__/standalone.test.js`
// asserts every mode and model in the app appears in this file — a mode added
// to one and not the other fails the suite rather than quietly shipping a
// standalone that does less than the page it came from.

/**
 * The document, as a string.
 *
 * Takes the app's own tables so the model list and prices cannot disagree with
 * the page that produced the download, and stamps the date it was generated —
 * a file that lives on a tablet for a year should say how old its prices are.
 */
export function buildStandaloneHtml({ models, ratesChecked, charsPerToken, cacheReadRatio, generatedAt }) {
  const modelRows = models
    .map((m) => `{id:${JSON.stringify(m.id)},label:${JSON.stringify(m.label)},input:${m.input}}`)
    .join(',')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Token Flow</title>
<style>
  :root {
    --bg: #05070f; --deep: #0b0d18;
    --glass: rgba(255,255,255,0.04); --glass-2: rgba(255,255,255,0.06);
    /* Black, matching the app. Only the two text boxes use it, and a
       translucent white behind a full-height block of monospace reads as pale
       grey rather than as a field. */
    --input: #000;
    --text: rgba(255,255,255,0.92); --text-2: rgba(255,255,255,0.62); --text-3: rgba(255,255,255,0.38);
    --line: rgba(255,255,255,0.08); --line-2: rgba(255,255,255,0.11);
    --ok: #2dd4bf; --warn: #fbbf24; --accent: #d946ef; --info: #a5b4fc; --danger: #f87171;
    --radius: 9px;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    /* The app's left rail. Its readouts sit on this rather than on glass,
       which sets them into the panel instead of lifting them off it. */
    --rail: rgba(11,13,24,0.72);
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    background:
      radial-gradient(ellipse 60% 40% at 50% -10%, rgba(217,70,239,0.10) 0%, transparent 70%),
      var(--bg);
    color: var(--text); min-height: 100vh;
    font: 400 15px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    -webkit-text-size-adjust: 100%;
  }
  .wrap { max-width: 1400px; margin: 0 auto; padding: 24px 20px 48px; }
  .brand { display: flex; align-items: center; gap: 10px; padding-bottom: 18px; margin-bottom: 20px;
           border-bottom: 1px solid var(--line); }
  .brand .mark { flex-shrink: 0; }
  .brand-name { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; color: var(--text); }
  .brand-sub { font-size: 11px; color: var(--text-3); margin-top: 1px; }
  .brand-tag { margin-left: auto; font-size: 10px; font-weight: 600; letter-spacing: 0.16em;
               text-transform: uppercase; color: var(--text-3); }
  @media (max-width: 560px) { .brand-tag { display: none; } }
  h1 { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 6px;
       display: flex; align-items: center; gap: 10px; }
  h1 svg { color: var(--ok); }
  .lede { font-size: 13px; color: var(--text-3); margin: 0 0 20px; max-width: 70ch; }

  .grid { display: grid; gap: 16px;
          grid-template-columns: minmax(420px, 1fr) auto minmax(420px, 1fr); }
  /* The light goes between the panels, not around them: the page is one
     movement from the left box to the right one, and this is where it happens.
     Radial so it holds whichever way they sit. */
  /* On a pseudo-element wider than the column, because a background cannot
     spill out of its own box: painted on the column, the circle was cropped
     square at 80px and read as a rounded rectangle. */
  .arrow { display: flex; align-items: center; justify-content: center; width: 80px;
           position: relative; }
  .arrow::before { content: ''; position: absolute; left: 50%; top: 50%;
                   width: 460px; height: 460px; margin: -230px 0 0 -230px;
                   border-radius: 50%; pointer-events: none;
                   background: radial-gradient(circle at center, rgba(45,212,191,0.13) 0%,
                               rgba(45,212,191,0.045) 42%, transparent 70%); }
  .arrow span { position: relative; }
  .arrow span { width: 32px; height: 32px; border-radius: 50%; display: flex;
                align-items: center; justify-content: center; background: var(--glass);
                border: 1px solid var(--line); color: var(--text-3);
                transition: border-color .2s, color .2s; }
  .arrow.on span { border-color: var(--ok); color: var(--ok); }
  @media (max-width: 900px) {
    .grid { grid-template-columns: 1fr; }
    /* Down is the only orientation that is true once they stack. */
    .arrow { width: auto; min-height: 56px; }
    .arrow span { rotate: 90deg; }
  }

  .panel { background: var(--glass); border: 1px solid var(--line-2); border-radius: var(--radius);
           padding: 20px; display: flex; flex-direction: column; gap: 16px;
           box-shadow: inset 0 1px 0 var(--glass-2); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .title { font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 8px; }

  button, .linkish {
    font: inherit; background: none; border: none; color: var(--text-3);
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    font-size: 11px; padding: 6px 4px; border-radius: 6px;
    /* A tablet has no hover, so every control is big enough to hit. */
    min-height: 32px;
  }
  button:hover:not(:disabled) { color: var(--text); }
  button:disabled { opacity: 0.3; cursor: default; }

  /* The small panel actions. Bare text with a hover colour is
     indistinguishable from a label until you happen to point at one. */
  .tool { background: var(--glass); border: 1px solid var(--line); color: var(--text-2);
          padding: 6px 10px; font-weight: 500; }
  .tool:hover:not(:disabled) { border-color: rgba(45,212,191,0.35); }

  textarea {
    width: 100%; min-height: 280px; flex: 1; resize: vertical;
    background: var(--input); border: 1px solid var(--line); border-radius: var(--radius);
    padding: 12px; color: var(--text);
    font: 400 12px/1.65 var(--mono);
    outline: none;
  }
  textarea:focus { border-color: var(--accent); }
  textarea[readonly] { color: var(--ok); }
  textarea.drag { border-color: var(--accent); }

  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px;
           background: var(--rail); border: 1px solid var(--line); border-radius: var(--radius);
           padding: 14px; }
  .stat .k { font-size: 10px; text-transform: uppercase; letter-spacing: 0.14em;
             color: var(--text-3); font-weight: 600; }
  .stat .v { font-size: 19px; font-weight: 600; margin-top: 4px; font-family: var(--mono);
             font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }

  /* The model button. Same muted teal as the app's: a solid fill at this width
     reads as an alert rather than a control. */
  .ai { display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
        width: 100%; padding: 12px 16px; text-align: left; border-radius: var(--radius);
        background: linear-gradient(135deg, rgba(20,184,166,0.18) 0%, rgba(99,102,241,0.18) 100%);
        border: 1px solid rgba(45,212,191,0.3); color: rgba(94,234,212,0.9);
        box-shadow: 0 1px 2px rgba(0,0,0,0.30), 0 3px 8px rgba(0,0,0,0.32);
        cursor: pointer; transition: transform .12s ease; }
  .ai:hover { transform: translateY(-1px); }
  .ai:disabled { opacity: .55; cursor: wait; transform: none; }
  .ai-t { font-size: 12.5px; font-weight: 600; }
  .ai-s { font-size: 10.5px; line-height: 1.45; color: var(--text-3); font-weight: 400; }

  /* What the check found. Shown, never acted on — a dropped number is fatal to
     one prompt and irrelevant to the next. */
  .warn { margin-top: 10px; padding: 10px 12px; border-radius: var(--radius); font-size: 11.5px;
          line-height: 1.5; background: rgba(251,191,36,0.07);
          border: 1px solid rgba(251,191,36,0.28); color: var(--text-2); }
  .warn code { font-family: var(--mono); font-size: 10.5px; background: var(--input);
               color: var(--text); padding: 1px 5px; border-radius: 4px;
               display: inline-block; margin: 3px 3px 0 0; }

  .setup-link { margin-top: 8px; font-size: 11px; color: var(--text-3);
                text-decoration: underline; text-underline-offset: 3px; }
  .setup-link:hover { color: var(--ok); }

  .setup { margin-top: 16px; }
  .setup[hidden] { display: none; }
  .setup .step { display: grid; grid-template-columns: 24px 1fr; gap: 10px; align-items: start;
                 padding: 10px 0; border-top: 1px solid var(--line); font-size: 12.5px;
                 line-height: 1.6; }
  .setup .step .n { font-weight: 700; color: var(--ok); font-size: 12px; padding-top: 2px; }
  .setup pre { font-family: var(--mono); font-size: 11.5px; background: var(--input);
               border: 1px solid var(--line); border-radius: 6px; padding: 9px 11px;
               margin: 7px 0; overflow-x: auto; color: var(--text); white-space: pre-wrap; }
  .setup pre i { color: var(--text-3); font-style: italic; }
  .mono { font-family: var(--mono); font-size: .92em; color: var(--text); }

  .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
  .mode { text-align: left; flex-direction: column; align-items: stretch; gap: 6px;
          background: var(--glass); border: 1px solid var(--line); border-radius: var(--radius);
          padding: 12px; min-height: 64px; }
  .mode-i { color: var(--ok); flex-shrink: 0; }
  .mode .n { font-size: 12px; font-weight: 600; color: var(--text);
             display: flex; align-items: center; gap: 6px; }
  .mode .s { font-size: 10.5px; line-height: 1.35; color: var(--text-3); }
  .mode[aria-pressed="true"] { background: var(--glass-2); }

  .pill { font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
          background: rgba(45,212,191,0.12); color: var(--ok);
          border: 1px solid rgba(45,212,191,0.25); font-variant-numeric: tabular-nums; }
  .note { font-size: 11.5px; line-height: 1.6; color: var(--text-3);
          background: var(--glass); border: 1px solid var(--line);
          border-radius: var(--radius); padding: 12px; }
  .file { font-size: 11px; color: var(--text-3); display: flex; gap: 8px; align-items: center; }
  .file .right { margin-left: auto; }
  /* A class that sets display beats the user-agent rule for the hidden
     attribute, so the filename line showed with no file loaded. */
  [hidden] { display: none !important; }

  .models { display: flex; gap: 6px; flex-wrap: wrap; }
  .model { font-size: 11.5px; padding: 8px 12px; border-radius: 7px;
           border: 1px solid var(--line); color: var(--text-2); background: none; }
  .model[aria-pressed="true"] { border-color: var(--ok); color: var(--text); background: var(--glass-2); }
  .model .p { color: var(--text-3); margin-left: 6px; font-variant-numeric: tabular-nums; }

  .foot { margin-top: 16px; }
  .small { font-size: 11.5px; line-height: 1.6; color: var(--text-3); }
  .toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
           background: var(--deep); border: 1px solid var(--line-2); border-radius: 8px;
           padding: 10px 16px; font-size: 12px; box-shadow: 0 12px 32px rgba(0,0,0,0.5);
           opacity: 0; pointer-events: none; transition: opacity .18s; max-width: 90vw; }
  .toast.on { opacity: 1; }
</style>
</head>
<body>
<div class="wrap">
  <header class="brand">
    <svg class="mark" width="26" height="25" viewBox="0 0 48 46" fill="none" aria-hidden="true">
      <path fill="#863bff" d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/>
    </svg>
    <div>
      <div class="brand-name">FlowAgent</div>
      <div class="brand-sub">Personal Intelligence</div>
    </div>
    <span class="brand-tag">Token Flow</span>
  </header>

  <h1>Token Flow</h1>
  <p class="lede">
    See what a prompt costs before you send, then convert it and see what you saved.
    This is one file — it runs from your disk and stores nothing. The only thing it ever
    talks to is a model on this machine, and only when you ask it to.
  </p>

  <div class="grid">
    <div class="panel">
      <div class="row">
        <div class="title">What you were going to send</div>
        <div style="display:flex;gap:12px;align-items:center">
          <input id="file" type="file" hidden>
          <button id="open" class="tool" title="Read a file from this device. It never leaves it.">Open a file</button>
          <button id="clear" class="tool" title="Clear">Clear</button>
        </div>
      </div>
      <textarea id="raw" spellcheck="false"
        placeholder="Paste a prompt, a file, a git log, terminal output — or drop a file here."></textarea>
      <div class="file" id="fileline" hidden>
        <span id="filename"></span><span id="filesize"></span>
        <span class="right">read on this device, not uploaded</span>
      </div>
      <div class="stats">
        <div class="stat"><div class="k">Tokens</div><div class="v" id="inTok">0</div></div>
        <div class="stat"><div class="k">If sent new</div><div class="v" id="inCost" style="color:var(--warn)">$0.0000</div></div>
        <div class="stat"><div class="k">If cache hits</div><div class="v" id="cacheCost" style="color:var(--ok)">$0.0000</div></div>
      </div>
      <div>
        <button id="ai" class="ai">
          <span class="ai-t" id="ai-t">Let a local model rewrite it</span>
          <span class="ai-s" id="ai-s">Keeps what you asked for, drops what you did not need to say.
            Runs on this machine, and it is the only one that can change your meaning.</span>
        </button>
        <div class="warn" id="lost" hidden></div>
        <button id="setup-open" class="setup-link">How do I connect a model?</button>

        <div class="small" style="margin-top:16px;margin-bottom:8px">
          Or do it yourself — what did you paste?
        </div>
        <div class="modes" id="modes"></div>
      </div>
    </div>

    <div class="arrow" id="arrow" aria-hidden="true"><span>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
    </span></div>

    <div class="panel" id="outpanel">
      <div class="row">
        <div class="title">What you could send instead <span class="pill" id="pct" hidden></span></div>
        <div style="display:flex;gap:12px;align-items:center">
          <button id="copy" class="tool" disabled>Copy</button>
          <button id="save" class="tool" disabled>Save</button>
        </div>
      </div>
      <textarea id="out" readonly spellcheck="false"
        placeholder="Pick one of the four modes on the left and the compressed version lands here."></textarea>
      <div class="stats">
        <div class="stat"><div class="k">Tokens now</div><div class="v" id="outTok" style="color:var(--ok)">0</div></div>
        <div class="stat"><div class="k">Tokens saved</div><div class="v" id="saved">0</div></div>
        <div class="stat"><div class="k">Saved per send</div><div class="v" id="savedCost" style="color:var(--ok)">$0.0000</div></div>
      </div>
      <div class="note" id="hint">Each mode is a plain text transform. Read what it produced before you
        send it — none of them understands your prompt, they only recognise its shape.</div>
    </div>
  </div>

  <div class="panel setup" id="setup" hidden>
    <div class="row">
      <div class="title">Connect a local model</div>
      <button id="setup-x" class="tool" title="Hide">Hide</button>
    </div>
    <p class="small" style="margin:8px 0 14px">
      The four modes above are text transforms — they recognise the shape of what you pasted,
      not what it says. A model can do better: it can rewrite the prompt and keep what it asks
      for. That needs <b>Ollama</b> running on this machine. Nothing is sent anywhere else, and
      this file has no way to send it anywhere else.
    </p>

    <div class="step"><span class="n">1</span><div>
      <b>Install Ollama</b> from <span class="mono">ollama.com</span>, and start it.
    </div></div>

    <div class="step"><span class="n">2</span><div>
      <b>Pull the model.</b>
      <pre>ollama pull qwen2.5:7b-instruct</pre>
      Small enough to be quick, good enough to follow the instruction. This file asks for
      <span class="mono">qwen2.5:7b-instruct</span> by name, so pull that one — there is no
      box here to point it at another.
    </div></div>

    <div class="step"><span class="n">3</span><div>
      <b>Open this file over <span class="mono">localhost</span>, not by double-clicking it.</b>
      <p class="small" style="margin:6px 0">
        This is the step that catches people out. A page opened straight from disk has no
        origin — the browser sends <span class="mono">Origin: null</span> — and Ollama answers
        it with <span class="mono">403 Forbidden</span>. Served from a folder it has a real
        origin, and Ollama allows <span class="mono">localhost</span> out of the box, so
        nothing needs reconfiguring.
      </p>
      <pre>cd <i>the folder holding this file</i>
python -m http.server 8000</pre>
      <p class="small" style="margin:6px 0">
        Then open <span class="mono">http://localhost:8000/token-flow.html</span>. Any static
        server does — <span class="mono">npx serve .</span> if you have Node.
      </p>
    </div></div>

    <div class="small" style="border-top:1px solid var(--line);padding-top:12px;margin-top:4px">
      <b>If you would rather keep opening the file directly</b>, you can tell Ollama to accept
      the origin-less page instead:
      <pre>OLLAMA_ORIGINS="null" ollama serve</pre>
      Setting it to <span class="mono">*</span> also works, and lets <i>any</i> website you
      visit reach your Ollama — a much bigger door than this needs. Serving the file is the
      safer of the two.
    </div>
  </div>

  <div class="panel foot">
    <div class="row" style="flex-wrap:wrap">
      <div>
        <div class="title">Priced against</div>
        <div class="small" style="margin-top:2px">Input tokens only. Output is priced separately and
          cannot be known before the model replies.</div>
      </div>
      <div class="models" id="models"></div>
    </div>
    <div class="small" style="border-top:1px solid var(--line);padding-top:14px">
      Token counts are an estimate — roughly ${charsPerToken} characters each, which is close enough to
      tell a small paste from an expensive one and not close enough to bill anyone. The real count comes
      from the model's own tokeniser. Prices are per million input tokens and were last checked on
      ${ratesChecked}; they move, so confirm them before you plan around a number here.
      This copy was downloaded on ${generatedAt}.
    </div>
  </div>
</div>
<div class="toast" id="toast"></div>

<script>
(function () {
  'use strict';
  var CHARS_PER_TOKEN = ${charsPerToken};
  var CACHE_RATIO = ${cacheReadRatio};
  var MAX_BYTES = 2 * 1024 * 1024;
  var MODELS = [${modelRows}];

  // Lucide, the same four the app draws, as inner markup. Teal for all of
  // them: four hues made the row read as four categories rather than four
  // variants of one, and no hue told you which was which anyway.
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var ICONS = {
    terse: [['path', { d: 'M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z' }]],
    code: [['circle', { cx: '6', cy: '6', r: '3' }],
           ['path', { d: 'M8.12 8.12 12 12' }],
           ['path', { d: 'M20 4 8.12 15.88' }],
           ['circle', { cx: '6', cy: '18', r: '3' }],
           ['path', { d: 'M14.8 14.8 20 20' }]],
    cli: [['path', { d: 'M12 19h8' }], ['path', { d: 'm4 17 6-6-6-6' }]],
    rules: [['path', { d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z' }],
            ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }],
            ['path', { d: 'M10 9H8' }],
            ['path', { d: 'M16 13H8' }],
            ['path', { d: 'M16 17H8' }]]
  };

  var MODES = [
    { id: 'terse', label: 'A prompt', sub: 'Cuts filler, asks for terse replies',
      hint: 'Conversational filler removed and a terse-output instruction prepended.',
      run: function (raw) {
        var body = raw
          .replace(/\\b(hello|hi) claude[,!.]?/gi, '')
          .replace(/\\b(could|can) you please\\b/gi, '')
          .replace(/\\bi (would like|want) you to\\b/gi, '')
          .replace(/\\bplease\\b/gi, '')
          .replace(/\\bthank you so much\\b[.!]?/gi, '')
          .replace(/\\bmake sure to\\b|\\bbe careful to\\b|\\bkeep in mind that\\b/gi, 'Constraint:')
          .replace(/\\bplease explain (all )?your (thought process|thinking)( and)?\\b/gi, '')
          .replace(/\\n{3,}/g, '\\n\\n').trim();
        return '[TERSE]\\n- Code and diffs only\\n- No preamble, no closing remarks\\n\\n' + body;
      } },
    { id: 'code', label: 'Source code', sub: 'Drops comments, blank lines, logging',
      hint: 'Comments, blank lines and console statements removed.',
      run: function (raw) {
        return raw
          .replace(/\\/\\*[\\s\\S]*?\\*\\//g, '')
          .replace(/(^|[^:])\\/\\/.*$/gm, '$1')
          .replace(/console\\.(log|debug|info|warn)\\([^)]*\\);?/g, '')
          .replace(/^\\s*[\\r\\n]/gm, '').trim();
      } },
    { id: 'cli', label: 'Terminal output', sub: 'Drops colour codes and git/npm noise',
      hint: 'Escape codes and git/npm boilerplate removed; errors kept.',
      run: function (raw) {
        return raw
          .replace(/\\u001B\\[[0-9;]*[a-zA-Z]/g, '')
          .replace(/^npm (notice|WARN).*$/gm, '')
          .replace(/^On branch .*$/gm, '')
          .replace(/^Your branch is up to date.*$/gm, '')
          .replace(/^\\s*\\(use "git .*\\)$/gm, '')
          .replace(/^\\s*$\\n/gm, '').trim();
      } },
    { id: 'rules', label: 'A rules file', sub: 'Flattens to bullets so it caches well',
      hint: 'Flattened to bullets for a stable, cacheable preamble.',
      run: function (raw) {
        var lines = raw.split('\\n').map(function (l) { return l.trim(); })
          .filter(function (l) { return l.length > 0 && l.indexOf('# ') !== 0; });
        return '# Project instructions\\n' + lines.map(function (l) {
          return l.charAt(0) === '-' ? l : '- ' + l;
        }).join('\\n');
      } },
  ];

  // ── The model, if there is one ──
  //
  // Loopback only. The address is a constant rather than a field because a box
  // that lets you point this at a remote host is a box that turns "nothing
  // leaves this machine" into a lie the first time somebody fills it in.
  var OLLAMA = 'http://127.0.0.1:11434';
  var MODEL_NAME = 'qwen2.5:7b-instruct';

  // The parts of a prompt where a change is a change of meaning. Same set the
  // app checks; see src/views/tokenFlow/rewrite.js for why each one is here.
  var PATTERNS = [
    /\`([^\`\\n]{1,120})\`/g,
    /"([^"\\n]{2,120})"/g,
    /'([^'\\n]{2,120})'/g,
    /\\b(https?:\\/\\/[^\\s)<>"']+)/g,
    /(?:^|[\\s(])([\\w.-]+\\/[\\w./-]+\\.\\w{1,6})\\b/g,
    /\\b([\\w-]+\\.(?:js|jsx|ts|tsx|py|rb|go|rs|java|json|ya?ml|toml|md|sql|sh|css|html))\\b/gi,
    /\\b(\\d+(?:\\.\\d+)?%?)\\b/g,
    /\\b([A-Za-z_][A-Za-z0-9_]*\\.[A-Za-z_][A-Za-z0-9_]*(?:\\(\\))?)\\b/g,
    /\\b([a-z]+_[a-z0-9_]+)\\b/gi,
    /\\b([A-Z][A-Z0-9_]{2,})\\b/g
  ];
  var IGNORE = ['HTTP','HTTPS','JSON','HTML','CSS','API','URL','SQL','PDF','CSV','XML',
                'YAML','AND','NOT','THE','FOR','YOU','ALL','ANY','USE','ADD'];

  function literalsIn(text) {
    var src = String(text == null ? '' : text);
    if (!src.trim()) return [];
    var seen = {}, found = [];
    PATTERNS.forEach(function (re) {
      re.lastIndex = 0;
      var m;
      while ((m = re.exec(src)) !== null) {
        var v = String(m[1] == null ? '' : m[1]).trim();
        if (!v || v.length > 120) continue;
        if (v.length < 2 && !/^\\d$/.test(v)) continue;
        if (IGNORE.indexOf(v.toUpperCase()) !== -1) continue;
        var key = v.toLowerCase();
        if (seen[key]) continue;
        seen[key] = 1;
        found.push({ v: v, at: m.index });
      }
    });
    var ordered = found.sort(function (a, b) { return a.at - b.at; })
      .map(function (x) { return x.v; });
    // "src/a.ts" and "a.ts" both match; reporting both says one thing twice.
    return ordered.filter(function (v) {
      return !ordered.some(function (o) {
        return o !== v && o.length > v.length &&
          o.toLowerCase().slice(-v.length) === v.toLowerCase();
      });
    });
  }

  // Plain containment, except for numbers: "15 seconds" contains "5", and
  // reading that as the threshold surviving is the one way this check could
  // reassure somebody wrongly.
  function kept(hay, lit) {
    var n = lit.toLowerCase();
    if (!/^\\d+(?:\\.\\d+)?%?$/.test(n)) return hay.indexOf(n) !== -1;
    var esc = n.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
    return new RegExp('(^|[^0-9.])' + esc + '([^0-9.]|$)').test(hay);
  }

  function missingFrom(original, rewritten) {
    var hay = String(rewritten == null ? '' : rewritten).toLowerCase();
    var all = literalsIn(original);
    if (!hay.trim()) return all;
    return all.filter(function (l) { return !kept(hay, l); });
  }

  var $ = function (id) { return document.getElementById(id); };
  var modelId = ${JSON.stringify(models[0].id)};
  var modeId = null;
  var loaded = null;

  function tokens(t) { return (!t || !t.trim()) ? 0 : Math.max(1, Math.ceil(t.length / CHARS_PER_TOKEN)); }
  function money(n) { return '$' + n.toFixed(4); }
  function bytes(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function model() { for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === modelId) return MODELS[i]; return MODELS[0]; }

  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 3200);
  }

  function render() {
    var raw = $('raw').value, out = $('out').value;
    var inT = tokens(raw), outT = tokens(out);
    var saved = out ? Math.max(0, inT - outT) : 0;
    var rate = model().input;

    $('inTok').textContent = inT.toLocaleString();
    $('inCost').textContent = money(inT / 1e6 * rate);
    $('cacheCost').textContent = money(inT / 1e6 * rate * CACHE_RATIO);
    $('outTok').textContent = outT.toLocaleString();
    $('saved').textContent = saved.toLocaleString();
    $('savedCost').textContent = money(saved / 1e6 * rate);

    var pct = $('pct');
    if (out && inT > 0 && saved > 0) { pct.hidden = false; pct.textContent = '\\u2212' + Math.round(saved / inT * 100) + '%'; }
    else pct.hidden = true;

    $('copy').disabled = !out;
    $('save').disabled = !out;

    // Dimmed and flat until there is something in it — a panel of zeroes at
    // full strength reads as a result rather than as a waiting room.
    var panel = $('outpanel');
    panel.style.opacity = out ? '1' : '0.5';
    panel.style.boxShadow = out ? '' : 'none';
    panel.style.background = out ? '' : 'transparent';
    $('arrow').className = out ? 'arrow on' : 'arrow';
  }

  // ── The model ──
  //
  // The whole reason the setup guide exists. A page opened straight from disk
  // sends \`Origin: null\`, which Ollama answers with 403 — so the failure a
  // reader will actually hit is not "no model", it is "you double-clicked the
  // file". The guide says that in those words, and opens itself the first time
  // the call fails rather than waiting to be found.
  function showSetup() {
    $('setup').hidden = false;
    $('setup').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function showLost(list, grew) {
    var box = $('lost');
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!list.length && !grew) { box.hidden = true; return; }
    if (grew) {
      var g = document.createElement('div');
      g.textContent = 'This came back longer than what you pasted. Send the original.';
      box.appendChild(g);
    }
    if (list.length) {
      var head = document.createElement('div');
      head.style.marginTop = grew ? '6px' : '0';
      head.textContent = list.length + ' thing' + (list.length === 1 ? '' : 's') +
        ' in your prompt ' + (list.length === 1 ? 'is' : 'are') + ' not in the rewrite:';
      box.appendChild(head);
      list.slice(0, 14).forEach(function (l) {
        var c = document.createElement('code'); c.textContent = l; box.appendChild(c);
      });
      if (list.length > 14) {
        var more = document.createElement('span');
        more.textContent = ' and ' + (list.length - 14) + ' more';
        box.appendChild(more);
      }
    }
    box.hidden = false;
  }

  $('ai').addEventListener('click', function () {
    var raw = $('raw').value;
    if (!raw.trim()) { toast('Paste something first, or open a file.'); return; }

    var btn = $('ai');
    btn.disabled = true;
    $('ai-t').textContent = 'Rewriting…';
    $('lost').hidden = true;

    fetch(OLLAMA + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL_NAME,
        stream: false,
        format: 'json',
        options: { temperature: 0 },
        messages: [
          { role: 'system', content: 'You rewrite prompts so they cost fewer tokens. You never ' +
            'change what is being asked. You reply with JSON only.' },
          { role: 'user', content:
            'Rewrite the prompt below so it uses fewer tokens and asks for exactly the same thing.\\n\\n' +
            'Keep:\\n- every instruction, question, constraint and requirement\\n' +
            '- every name, number, file path, identifier and quoted string, character for character\\n' +
            '- the order the requirements are given in\\n\\n' +
            'Remove:\\n- greetings, thanks, apologies and hedging\\n' +
            '- context restated more than once\\n- words that carry no requirement\\n\\n' +
            'Do not answer the prompt. Do not add a requirement it does not state. Do not replace ' +
            'a specific with a general word. If the prompt is already terse, return it unchanged.\\n\\n' +
            'Return exactly: {"prompt": "<the rewritten prompt>"}\\n\\n' +
            '--- PROMPT BEGINS ---\\n' + raw + '\\n--- PROMPT ENDS ---' }
        ]
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      var body = data && data.message && data.message.content;
      var parsed = null;
      try { parsed = JSON.parse(body); } catch (e) { parsed = null; }
      var text = parsed && typeof parsed.prompt === 'string' ? parsed.prompt.trim() : '';
      if (!text) { toast('The model returned nothing usable. Your prompt is untouched.'); return; }
      $('out').value = text;
      $('hint').textContent = 'A local model rewrote this. It is the only mode here that ' +
        'understands your prompt — which is also why it is the only one that can change what ' +
        'you asked for. Read it against the original before you send it.';
      showLost(missingFrom(raw, text), text.length >= raw.length);
      render();
    }).catch(function () {
      toast('Could not reach a model on this machine.');
      showSetup();
    }).then(function () {
      btn.disabled = false;
      $('ai-t').textContent = 'Let a local model rewrite it';
    });
  });

  $('setup-x').addEventListener('click', function () { $('setup').hidden = true; });
  $('setup-open').addEventListener('click', showSetup);

  // ── Modes ──
  MODES.forEach(function (m) {
    var b = document.createElement('button');
    b.className = 'mode';
    b.setAttribute('aria-pressed', 'false');
    b.title = m.sub;
    var n = document.createElement('span'); n.className = 'n';
    if (ICONS[m.id]) {
      var ico = document.createElementNS(SVG_NS, 'svg');
      ico.setAttribute('width', '13'); ico.setAttribute('height', '13');
      ico.setAttribute('viewBox', '0 0 24 24'); ico.setAttribute('fill', 'none');
      ico.setAttribute('stroke', 'currentColor'); ico.setAttribute('stroke-width', '2');
      ico.setAttribute('stroke-linecap', 'round'); ico.setAttribute('stroke-linejoin', 'round');
      ico.setAttribute('class', 'mode-i');
      ICONS[m.id].forEach(function (part) {
        var el = document.createElementNS(SVG_NS, part[0]);
        for (var a in part[1]) el.setAttribute(a, part[1][a]);
        ico.appendChild(el);
      });
      n.appendChild(ico);
    }
    n.appendChild(document.createTextNode(m.label));
    var sEl = document.createElement('span'); sEl.className = 's'; sEl.textContent = m.sub;
    b.appendChild(n); b.appendChild(sEl);
    b.addEventListener('click', function () {
      var raw = $('raw').value;
      if (!raw.trim()) { toast('Paste something first, or open a file.'); return; }
      modeId = m.id;
      $('out').value = m.run(raw);
      $('hint').textContent = m.hint;
      Array.prototype.forEach.call(document.querySelectorAll('.mode'), function (el, i) {
        el.setAttribute('aria-pressed', MODES[i].id === modeId ? 'true' : 'false');
      });
      render();
    });
    $('modes').appendChild(b);
  });

  // ── Models ──
  MODELS.forEach(function (m) {
    var b = document.createElement('button');
    b.className = 'model';
    b.setAttribute('aria-pressed', m.id === modelId ? 'true' : 'false');
    b.appendChild(document.createTextNode(m.label));
    var p = document.createElement('span'); p.className = 'p'; p.textContent = '$' + m.input.toFixed(2);
    b.appendChild(p);
    b.addEventListener('click', function () {
      modelId = m.id;
      Array.prototype.forEach.call(document.querySelectorAll('.model'), function (el, i) {
        el.setAttribute('aria-pressed', MODELS[i].id === modelId ? 'true' : 'false');
      });
      render();
    });
    $('models').appendChild(b);
  });

  // ── Reading a file, which never leaves this device ──
  function loadFile(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast('That file is ' + bytes(file.size) + ' — the limit is ' + bytes(MAX_BYTES) + '.');
      return;
    }
    var r = new FileReader();
    r.onerror = function () { toast('Could not read ' + file.name); };
    r.onload = function () {
      var text = String(r.result || '');
      if (text.indexOf('\\u0000') !== -1) {
        toast('That looks like a binary file. This counts text.');
        return;
      }
      $('raw').value = text; $('out').value = ''; modeId = null;
      loaded = { name: file.name, size: file.size };
      $('fileline').hidden = false;
      $('filename').textContent = file.name;
      $('filesize').textContent = '\\u00b7 ' + bytes(file.size);
      Array.prototype.forEach.call(document.querySelectorAll('.mode'), function (el) {
        el.setAttribute('aria-pressed', 'false');
      });
      render();
    };
    r.readAsText(file);
  }

  $('open').addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function (e) { loadFile(e.target.files[0]); e.target.value = ''; });
  $('clear').addEventListener('click', function () {
    $('raw').value = ''; $('out').value = ''; modeId = null; loaded = null;
    $('fileline').hidden = true;
    Array.prototype.forEach.call(document.querySelectorAll('.mode'), function (el) {
      el.setAttribute('aria-pressed', 'false');
    });
    render();
  });

  var raw = $('raw');
  raw.addEventListener('input', function () { $('out').value = ''; modeId = null; loaded = null; $('fileline').hidden = true; render(); });
  raw.addEventListener('dragover', function (e) { e.preventDefault(); raw.classList.add('drag'); });
  raw.addEventListener('dragleave', function () { raw.classList.remove('drag'); });
  raw.addEventListener('drop', function (e) {
    e.preventDefault(); raw.classList.remove('drag');
    if (e.dataTransfer && e.dataTransfer.files) loadFile(e.dataTransfer.files[0]);
  });

  $('copy').addEventListener('click', function () {
    var text = $('out').value;
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Copied.'); },
        function () { toast('Your browser blocked the clipboard.'); });
    } else {
      // A file:// page in an older browser has no async clipboard. Selecting
      // the text is a worse answer than copying it and a much better one than
      // a button that does nothing.
      $('out').select(); toast('Selected — press Ctrl/Cmd+C to copy.');
    }
  });

  $('save').addEventListener('click', function () {
    var text = $('out').value;
    if (!text) return;
    var name;
    if (loaded && loaded.name.lastIndexOf('.') > 0) {
      var d = loaded.name.lastIndexOf('.');
      name = loaded.name.slice(0, d) + '.trimmed' + loaded.name.slice(d);
    } else {
      name = 'token-flow-trimmed-' + new Date().toISOString().slice(0, 10) + '.md';
    }
    var url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    toast('Saved ' + name);
  });

  render();
})();
</script>
</body>
</html>`
}
