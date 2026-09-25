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
      radial-gradient(ellipse 60% 40% at 50% -10%, rgba(217,70,239,0.10) 0%, transparent 72%),
      var(--bg);
    color: var(--text);
    font: 400 15px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    -webkit-text-size-adjust: 100%;
    /* The app fills its window and pins a footer to the bottom; this does the
       same, so the download is the same shape as the page it came from. "dvh"
       rather than "vh" because a phone's address bar makes "vh" a promise the
       browser does not keep. */
    height: 100dvh; display: flex; flex-direction: column; overflow: hidden;
  }
  /* The scrollbar belongs to the window, so it has to be painted by a
     full-width box. When the centred 1400px wrap was the scroller, the bar sat
     at the wrap's right edge — inset from the page on a wide screen, which
     reads as a panel that scrolls rather than a page that does. */
  .scroll { flex: 1; min-height: 0; overflow-y: auto; }
  .wrap { max-width: 1400px; width: 100%; margin: 0 auto; padding: 10px 20px 12px;
          min-height: 100%; display: flex; flex-direction: column; }
  h1 { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 4px;
       display: flex; align-items: center; gap: 10px; }
  h1 svg { color: var(--ok); }
  .lede { font-size: 13px; color: var(--text-3); margin: 0 0 12px; max-width: 70ch; }

  /* Grows, and deliberately never shrinks past its content.
     Growing is what fills the window: spare height goes to the grid, the row
     stretches, the panels stretch, and the text boxes take up the slack — they
     are the only flexible thing in a panel.
     Not shrinking is what keeps it whole. A grid box made shorter than its rows
     does not squeeze them; it lets them spill over whatever comes after, which
     put the four modes on top of the panel below. So when there is genuinely no
     room this keeps its size and the page scrolls. The text boxes' floor is
     what keeps that from happening at any ordinary window height. */
  .grid { display: grid; gap: 16px; flex: 1;
          grid-template-columns: minmax(420px, 1fr) auto minmax(420px, 1fr); }
  /* The light goes between the panels, not around them: the page is one
     movement from the left box to the right one, and this is where it happens.
     Radial so it holds whichever way they sit. */
  /* On a pseudo-element wider than the column, because a background cannot
     spill out of its own box: painted on the column, the circle was cropped
     square at 80px and read as a rounded rectangle. */
  .arrow { display: flex; align-items: center; justify-content: center; width: 40px;
           position: relative; isolation: isolate; }
  .arrow::before { content: ''; position: absolute; left: 50%; top: 50%; z-index: -1;
                   width: 680px; height: 680px; margin: -340px 0 0 -340px;
                   border-radius: 50%; pointer-events: none;
                   background: radial-gradient(circle at center, rgba(45,212,191,0.085) 0%,
                               rgba(45,212,191,0.028) 42%, transparent 72%); }
  .arrow span { position: relative; }
  .arrow span { width: 32px; height: 32px; border-radius: 50%; display: flex;
                align-items: center; justify-content: center; background: var(--glass);
                border: 1px solid var(--line); color: var(--text-3);
                transition: border-color .2s, color .2s; }
  .arrow.on span { border-color: var(--ok); color: var(--ok); }
  @media (max-width: 900px) {
    .grid { grid-template-columns: 1fr; }
    /* Down is the only orientation that is true once they stack. */
    .arrow { width: auto; min-height: 48px; }
    .arrow span { rotate: 90deg; }
  }

  /* No "min-height: 0" here, deliberately. A panel's automatic minimum is its
     own content — the header, the text box at its floor, the buttons, the
     modes — and that is what stops it collapsing under them when the window is
     short or the columns have stacked. The page scrolls instead, which is the
     right answer when there genuinely is not room. */
  .panel { background: var(--glass); border: 1px solid var(--line-2); border-radius: var(--radius);
           padding: 20px; display: flex; flex-direction: column; gap: 8px;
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

  /* The border lives on the wrapper, not on the textarea, so the field and the
     counts under it read as one object rather than a box with a tray beneath.
     A textarea cannot hold children, which is why the wrapper exists at all. */
  .field { background: var(--input); border: 1px solid var(--line);
           border-radius: var(--radius); overflow: hidden;
           display: flex; flex-direction: column; }
  /* The one thing in a panel that gives way. Everything else — the header row,
     the counts, the buttons, the notes — is sized by its content, so when the
     window is short this is where the shortage goes. */
  .field.grow { flex: 1; min-height: 0; }
  .field:focus-within { border-color: var(--accent); }
  .field.drag { border-color: var(--accent); }
  textarea {
    /* A floor, not a size: tall enough to still be a text box on a short
       window, low enough that the page fits on one before it has to scroll. */
    width: 100%; min-height: 72px; flex: 1; resize: vertical; display: block;
    background: none; border: none;
    padding: 12px; color: var(--text);
    font: 400 12px/1.65 var(--mono);
    outline: none;
  }
  textarea[readonly] { color: var(--ok); }


  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px;
           background: var(--rail); border-top: 1px solid var(--line); padding: 12px 14px; }
  .stat .k { font-size: 10px; text-transform: uppercase; letter-spacing: 0.14em;
             color: var(--text-3); font-weight: 600; }
  .stat .v { font-size: 19px; font-weight: 600; margin-top: 4px; font-family: var(--mono);
             font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .stat .sub { font-size: 10px; margin-top: 4px; font-family: var(--mono);
               font-variant-numeric: tabular-nums; color: var(--text-3);
               display: flex; align-items: center; gap: 4px; }
  .stat .sub.over { color: var(--warn); }
  .stat .sub svg { flex-shrink: 0; }

  /* The model button. Same muted teal as the app's: a solid fill at this width
     reads as an alert rather than a control. */
  .ai { display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
        width: 100%; padding: 12px 16px; text-align: left; border-radius: var(--radius);
        background: linear-gradient(135deg, rgba(20,184,166,0.18) 0%, rgba(99,102,241,0.18) 100%);
        border: 1px solid rgba(45,212,191,0.3); color: rgba(94,234,212,0.9);
        box-shadow: 0 1px 2px rgba(0,0,0,0.30), 0 3px 8px rgba(0,0,0,0.32);
        cursor: pointer; transition: transform .12s ease; }
  .ai:hover { transform: translateY(-1px); }
  /* not-allowed rather than wait: this is disabled for a paste that is too long
     as well as for one that is in flight, and "wait" on the first is a lie. */
  .ai:disabled { opacity: .55; cursor: not-allowed; transform: none; }
  /* Red once the paste is past the ceiling. Teal is this file's "this is fine"
     and the button is not fine — it cannot run at all — so keeping the
     recommending colour on a control that refuses to work reads as a button
     somebody should keep pressing. */
  .ai.over { background: rgba(248,113,113,0.12); border-color: rgba(248,113,113,0.25);
             color: #f87171; opacity: 1; }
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

  .foot-bar { flex-shrink: 0; display: flex; flex-direction: column; gap: 8px;
              padding: 14px 24px; border-top: 1px solid rgba(255,255,255,0.18);
              background: rgba(12,6,24,0.88); }
  .foot-bar .r1 { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .foot-bar .nm { font-size: 14px; font-weight: 600; letter-spacing: -0.01em; color: var(--text); }
  .foot-bar .v { font-size: 10px; font-family: var(--mono); color: var(--text-3); }
  .foot-bar .c { font-size: 11px; color: rgba(255,255,255,0.55); }
  .foot-bar .sl { font-size: 11px; font-style: italic; color: var(--text-3); }
  .foot-bar .when { margin-left: auto; font-size: 10px; font-family: var(--mono);
                    color: var(--text-3); }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .chips span { font-size: 9px; font-weight: 600; letter-spacing: 0.1em;
                text-transform: uppercase; color: var(--text-3);
                border: 1px solid var(--line); border-radius: 999px; padding: 3px 8px; }
  @media (max-width: 560px) { .foot-bar .sl, .foot-bar .when { display: none; } }

  /* ── The setup modal, in light ─────────────────────────────────────────────
     The rest of the file is dark and stays that way. This is the one place
     somebody reads several paragraphs and copies commands out, and dark grey on
     near-black is where people stop reading. So the sheet carries its own small
     palette — nothing outside it refers to these. Body copy is 14px here rather
     than the 12.5px the tool uses, for the same reason. */
  .modal { position: fixed; inset: 0; z-index: 40; display: flex;
           align-items: center; justify-content: center; padding: 20px;
           background: rgba(4, 2, 10, 0.78); }
  .modal[hidden] { display: none; }
  .sheet {
    --s-text: #16161f;
    --s-body: #35353f;
    --s-dim:  #6b6b78;
    --s-line: #e4e4ec;
    --s-soft: #f5f5f9;
    --s-ok:   #0d8a7d;
    --s-bad:  #b4451f;
    --s-brand:#6d28d9;
    width: 100%; max-width: 720px; max-height: 100%;
    background: #fff; color: var(--s-body);
    border-radius: 14px; padding: 0; overflow: hidden;
    font-size: 14px; line-height: 1.62;
    box-shadow: 0 30px 80px rgba(0,0,0,0.6);
    /* Head and foot hold still, the middle scrolls: on a long step the reader
       should not lose which step they are on, or have to scroll to find Next. */
    display: flex; flex-direction: column;
  }
  .sheet-head { flex-shrink: 0; border-bottom: 1px solid var(--s-line); }
  .sheet-body { flex: 1; min-height: 0; overflow-y: auto; }
  .sheet-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
               padding: 20px 24px 0; }
  .sheet-h { font-size: 19px; font-weight: 700; letter-spacing: -0.015em; color: var(--s-text); }
  .sheet-sub { font-size: 13px; color: var(--s-dim); margin-top: 2px; }
  .sheet .x { font-size: 22px; line-height: 1; color: var(--s-dim); background: none; border: none;
              padding: 2px 8px; border-radius: 6px; min-height: 32px; }
  .sheet .x:hover { background: var(--s-soft); color: var(--s-text); }

  /* ── The four steps, and where the reader is ──
     Each is a button, so a step already read can be gone back to. The rail is
     drawn behind them and the filled part is how far along they are. */
  .prog { display: flex; align-items: flex-start; gap: 0; padding: 16px 20px 14px;
          position: relative; }
  .prog .pstep { flex: 1; flex-direction: column; gap: 6px; background: none; border: none;
                 padding: 0 2px; min-height: 0; position: relative; color: var(--s-dim);
                 font-size: 10.5px; font-weight: 600; text-align: center; line-height: 1.3; }
  /* The rail: drawn from each step to the next, never past the last. */
  .prog .pstep:not(:last-child)::before {
    content: ''; position: absolute; top: 12px; left: 50%; right: -50%; height: 2px;
    background: var(--s-line); }
  .prog .pstep.done:not(:last-child)::before { background: var(--s-ok); }
  .prog .dot { position: relative; z-index: 1; width: 26px; height: 26px; border-radius: 50%;
               display: flex; align-items: center; justify-content: center; flex-shrink: 0;
               font-size: 11.5px; font-weight: 700; font-family: var(--mono);
               background: #fff; border: 2px solid var(--s-line); color: var(--s-dim); }
  .prog .pstep.on  .dot { border-color: var(--s-ok); color: var(--s-ok);
                          box-shadow: 0 0 0 4px rgba(13,138,125,0.13); }
  .prog .pstep.done .dot { border-color: var(--s-ok); background: var(--s-ok); color: #fff; }
  .prog .pstep.on .lb   { color: var(--s-text); }
  .prog .pstep.done .lb { color: var(--s-ok); }
  @media (max-width: 560px) { .prog .lb { display: none; } }

  .pane { display: block; padding: 18px 24px 4px; }
  .pane[hidden] { display: none; }
  .pane h3 { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; color: var(--s-text);
             margin: 0 0 8px; }
  .pane p { margin: 0 0 12px; }
  .pane p.do { color: var(--s-text); font-weight: 500; margin-bottom: 6px; }
  .pane p.sm { font-size: 12.5px; color: var(--s-dim); margin-top: -4px; }

  /* Each step draws what is happening before it explains it. The pictures are
     inline, like everything else here — this file fetches nothing. */
  .dg { margin: 4px 0 14px; padding: 12px; background: var(--s-soft);
        border: 1px solid var(--s-line); border-radius: 10px; }
  .dg svg { display: block; width: 100%; height: auto; }
  .dg-frame { fill: none; stroke: #c9c9d6; stroke-width: 1.5; stroke-dasharray: 4 4; }
  .dg-box { fill: #fff; stroke: #b9b9c8; stroke-width: 1.5; }
  .dg-box.ok  { stroke: var(--s-ok); }
  .dg-box.bad { stroke: var(--s-bad); }
  .dg-txt { font: 600 11px Inter, system-ui, sans-serif; fill: var(--s-text); }
  .dg-sm  { font: 500 9.5px var(--mono); fill: var(--s-dim); }
  .dg-sm.ok  { fill: var(--s-ok); }
  .dg-sm.bad { fill: var(--s-bad); }
  .dg-cap { font: 700 8px Inter, system-ui, sans-serif; fill: #9a9aab; letter-spacing: 0.14em; }
  .dg-line { stroke-width: 1.8; fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .dg-line.ok  { stroke: var(--s-ok); }
  .dg-line.bad { stroke: var(--s-bad); stroke-dasharray: 4 4; }
  .dg-x { stroke: var(--s-bad); stroke-width: 2.2; stroke-linecap: round; fill: none; }

  /* The link out, and the one button that does something. */
  .cta { display: inline-flex; align-items: center; gap: 8px; min-height: 40px;
         padding: 0 16px; border-radius: 8px; font-size: 14px; font-weight: 600;
         text-decoration: none; margin-bottom: 8px;
         background: var(--s-brand); color: #fff; border: 1px solid var(--s-brand); }
  .cta:hover { filter: brightness(1.08); }
  .cta.solid { background: var(--s-ok); border-color: var(--s-ok); }

  /* Every command is copyable. Retyping "qwen2.5:7b-instruct" by eye is how a
     walkthrough produces a typo it then blames the reader for. */
  .cmd { position: relative; margin: 8px 0 12px; }
  .cmd pre { margin: 0; padding-right: 46px; }
  .cmd .copy { position: absolute; top: 7px; right: 7px; width: 30px; height: 30px;
               min-height: 0; padding: 0; border-radius: 6px;
               display: flex; align-items: center; justify-content: center;
               background: rgba(255,255,255,0.09); border: 1px solid rgba(255,255,255,0.16);
               color: #d6d6e2; }
  .cmd .copy:hover { background: rgba(255,255,255,0.17); color: #fff; }
  .cmd .copy.done { background: var(--s-ok); border-color: var(--s-ok); color: #fff; }

  /* A picture of the terminal you are about to be looking at, so the reply can
     be recognised rather than parsed. */
  .term { border-radius: 8px; overflow: hidden; border: 1px solid #2a2a38; }
  .term-bar { display: flex; gap: 6px; padding: 8px 10px; background: #23232f; }
  .term-bar span { width: 9px; height: 9px; border-radius: 50%; background: #4a4a5c; }
  .term-body { background: #1a1a24; padding: 11px 13px;
               font-family: var(--mono); font-size: 12px; line-height: 1.75; }
  .term-body .l { color: #f2f2f7; white-space: pre; overflow-x: auto; }
  .term-body .p { color: var(--s-ok); margin-right: 6px; }
  .term-body .out { color: #9a9ab0; }
  .term-body .hit { color: #5eead4; }

  .sheet pre { font-family: var(--mono); font-size: 12.5px; line-height: 1.55;
               background: #1a1a24; color: #f2f2f7; border: none; border-radius: 8px;
               padding: 11px 13px; margin: 8px 0 12px; overflow-x: auto;
               white-space: pre-wrap; word-break: break-word; }
  .sheet pre.hero { font-size: 13.5px; }
  .sheet pre i { color: #a9a9bd; font-style: italic; }
  .sheet .mono { font-family: var(--mono); font-size: .9em; color: var(--s-text);
                 background: var(--s-soft); border: 1px solid var(--s-line);
                 border-radius: 4px; padding: 1px 5px; }

  /* "How to tell it worked" — the part that is missing from most instructions,
     and the reason people conclude a working install is broken. */
  .know { font-size: 13.5px; background: var(--s-soft); border: 1px solid var(--s-line);
          border-left: 3px solid var(--s-ok); border-radius: 8px;
          padding: 12px 14px; margin: 0 0 14px; }
  .know b { color: var(--s-text); }
  .know pre { margin: 8px 0; }

  .alt { border: 1px solid var(--s-line); border-radius: 8px; padding: 10px 14px;
         margin-bottom: 14px; }
  .alt summary { font-size: 13px; font-weight: 600; color: var(--s-text); cursor: pointer; }
  .alt p { margin: 10px 0 0; }

  .sheet-nav { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
               gap: 12px; padding: 14px 24px; border-top: 1px solid var(--s-line);
               background: #fff; }
  .sheet-nav .nav { min-height: 38px; padding: 0 18px; border-radius: 8px; font-size: 13.5px;
                    font-weight: 600; background: #fff; color: var(--s-text);
                    border: 1px solid var(--s-line); }
  .sheet-nav .nav:hover:not(:disabled) { background: var(--s-soft); }
  .sheet-nav .nav.go { background: var(--s-text); color: #fff; border-color: var(--s-text); }
  .sheet-nav .nav:disabled { opacity: 0.38; }
  .sheet-nav .where { font-size: 12.5px; font-weight: 600; color: var(--s-dim); }

  /* What the browser says about the hardware, and what it cannot say. */
  .rig { margin: 14px 0; border-top: 1px solid var(--s-line); padding-top: 14px;
         font-size: 13.5px; color: var(--s-body); }
  .rig .hd { font-size: 11px; font-weight: 700; letter-spacing: 0.12em;
             text-transform: uppercase; color: var(--s-dim); margin-bottom: 8px; }
  .rig .card { font-family: var(--mono); font-size: 11.5px; color: var(--s-text);
               background: var(--s-soft); border: 1px solid var(--s-line); border-radius: 6px;
               padding: 8px 10px; margin-bottom: 10px; word-break: break-word; }
  .rig .verdict b { color: var(--s-ok); }
  .rig .verdict.slow b { color: var(--s-bad); }

  .probe-out { font-size: 13.5px; color: var(--s-body);
               background: var(--s-soft); border: 1px solid var(--s-line);
               border-left: 3px solid var(--s-ok); border-radius: 8px;
               padding: 12px 14px; margin: 4px 0 14px; }
  .probe-out[hidden] { display: none; }
  .probe-out b { color: var(--s-ok); }
  .probe-out.bad { border-left-color: var(--s-bad); }
  .probe-out.bad b { color: var(--s-bad); }
  .probe-out .list { font-family: var(--mono); font-size: 11.5px; color: var(--s-dim);
                     margin-top: 8px; word-break: break-word; }

  .mono { font-family: var(--mono); font-size: .92em; color: var(--text); }

  /* 128px rather than 150: at 150 the four modes needed 624px and the panel
     gives 568, so the fourth wrapped onto a row of its own — 70px taken from
     the paste box above it to show one button. They fit on one row now. */
  .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 8px; }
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
  .file { font-size: 11px; color: var(--text-3); display: flex; gap: 8px; align-items: center;
          padding: 0 12px 8px; }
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
<div class="scroll">
<div class="wrap">
  <h1>Token Flow</h1>
  <p class="lede">
    See what a prompt costs before you send, then convert it and see what you saved.
    Everything here runs on this device — nothing is uploaded, nothing is stored.
  </p>

  <div class="grid">
    <div class="panel">
      <div class="row">
        <div class="title">What you were going to send</div>
        <div style="display:flex;gap:12px;align-items:center">
          <input id="file" type="file" hidden>
          <button id="open" class="tool" title="Read a text file from this device — source, config, Markdown, CSV or a log, up to 2 MB. It never leaves it.">Open a file</button>
          <button id="clear" class="tool" title="Clear">Clear</button>
        </div>
      </div>
      <div class="field grow" id="rawfield">
        <textarea id="raw" spellcheck="false"
          placeholder="Paste a prompt, a file, a git log, terminal output — or drop a file here.

Text files only — source, config, Markdown, CSV, logs. Up to 2 MB. A PDF or an image has to be converted to text first."></textarea>
        <div class="file" id="fileline" hidden>
          <span id="filename"></span><span id="filesize"></span>
          <span class="right">read on this device, not uploaded</span>
        </div>
        <div class="stats">
          <!-- The rewrite has a ceiling, and it used to announce itself only as
               a refusal after the button was pressed. Shown here instead. -->
          <div class="stat"><div class="k">Tokens</div><div class="v" id="inTok">0</div>
            <div class="sub" id="aiLimit"></div></div>
          <div class="stat"><div class="k">If sent new</div><div class="v" id="inCost" style="color:var(--warn)">$0.0000</div></div>
          <div class="stat"><div class="k">If cache hits</div><div class="v" id="cacheCost" style="color:var(--ok)">$0.0000</div></div>
        </div>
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
      <div class="field grow">
        <textarea id="out" readonly spellcheck="false"
          placeholder="Pick one of the four modes on the left and the compressed version lands here."></textarea>
        <div class="stats">
          <div class="stat"><div class="k">Tokens now</div><div class="v" id="outTok" style="color:var(--ok)">0</div></div>
          <div class="stat"><div class="k">Tokens saved</div><div class="v" id="saved">0</div></div>
          <div class="stat"><div class="k">Saved per send</div><div class="v" id="savedCost" style="color:var(--ok)">$0.0000</div></div>
        </div>
      </div>
      <div class="note" id="hint">Each mode is a plain text transform. Read what it produced before you
        send it — none of them understands your prompt, they only recognise its shape.</div>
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
</div>

<!-- Pinned to the bottom of the window, like the app's. It is the only place
     the brand appears now: the header lockup came off so the page opens on its
     own title, the way it does in the app, where the rail carries the mark. -->
<div class="foot-bar">
  <div class="r1">
    <svg width="22" height="21" viewBox="0 0 48 46" fill="none" aria-hidden="true">
      <path fill="#863bff" d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/>
    </svg>
    <span class="nm">FlowAgent</span>
    <span class="v">v1</span>
    <span class="c">&copy; 2026 The Twinnovators</span>
    <span class="sl">"Think deeper. Move faster. Stay ahead."</span>
    <span class="when">Downloaded ${generatedAt}</span>
  </div>
  <div class="chips">
    <span>Local-first</span><span>Private by design</span><span>No cloud required</span>
  </div>
</div>

<!-- ── Connect a local model ──────────────────────────────────────────────────
     Six steps, one at a time, in light. The page is dark and the tool wants to
     stay that way, but this is the one place somebody reads a paragraph and
     copies a command, and dark grey on black is where people give up. The sheet
     brings its own palette so nothing else has to change.

     Doing and checking are separate steps on purpose. The failures here are
     quiet ones — Ollama installs and does not obviously start, a pull ends and
     nothing says it worked, the file opens and the browser reports a refusal as
     if the program were missing — so every instruction is followed by a step
     that proves it, with the command to run and the output to expect. Each step
     draws what is happening first, because the shape of the problem is easier
     to see than to read.

     The header and the footer are fixed: the steps stay visible while a long
     step scrolls, and Back and Next never have to be scrolled to. -->
<div class="modal" id="setup" hidden>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="setup-h">

    <div class="sheet-head">
      <div class="sheet-top">
        <div>
          <div class="sheet-h" id="setup-h">Connect a local model</div>
          <div class="sheet-sub">Six steps. Everything stays on this machine.</div>
        </div>
        <button id="setup-x" class="x" title="Close" aria-label="Close">&times;</button>
      </div>

      <!-- Where the reader is, and the way back to a step already read. -->
      <div class="prog" id="prog">
        <button class="pstep on" data-go="1"><span class="dot">1</span><span class="lb">Install</span></button>
        <button class="pstep" data-go="2"><span class="dot">2</span><span class="lb">Test it</span></button>
        <button class="pstep" data-go="3"><span class="dot">3</span><span class="lb">Get model</span></button>
        <button class="pstep" data-go="4"><span class="dot">4</span><span class="lb">Test it</span></button>
        <button class="pstep" data-go="5"><span class="dot">5</span><span class="lb">Open it</span></button>
        <button class="pstep" data-go="6"><span class="dot">6</span><span class="lb">Connect</span></button>
      </div>
    </div>

    <div class="sheet-body">

    <!-- ── 1 ── -->
    <div class="pane" data-pane="1">
      <h3>Install Ollama</h3>
      <p>
        Ollama is one free, open-source program that runs language models on your own computer.
        Once it is installed it sits in the background and waits to be asked. The four modes on
        the page behind this one are text transforms; a model is what can rewrite a prompt and
        still keep what it asks for.
      </p>

      <figure class="dg">
        <svg viewBox="0 0 440 120" role="img" aria-label="Ollama runs inside your computer; nothing goes to the internet.">
          <rect class="dg-frame" x="8" y="14" width="250" height="92" rx="10"/>
          <text class="dg-cap" x="20" y="34">YOUR COMPUTER</text>
          <rect class="dg-box" x="24" y="46" width="104" height="44" rx="8"/>
          <text class="dg-txt" x="76" y="66" text-anchor="middle">Ollama</text>
          <text class="dg-sm" x="76" y="80" text-anchor="middle">127.0.0.1:11434</text>
          <rect class="dg-box" x="148" y="46" width="94" height="44" rx="8"/>
          <text class="dg-txt" x="195" y="66" text-anchor="middle">This page</text>
          <text class="dg-sm" x="195" y="80" text-anchor="middle">Token Flow</text>
          <path class="dg-line ok" d="M148 68 L132 68"/>
          <path class="dg-line ok" d="M138 63 L132 68 L138 73"/>
          <path class="dg-line bad" d="M266 60 L330 60"/>
          <path class="dg-x" d="M292 52 L306 68 M306 52 L292 68"/>
          <text class="dg-sm bad" x="344" y="56">the internet</text>
          <text class="dg-sm bad" x="344" y="70">never involved</text>
        </svg>
      </figure>

      <p class="do">Get it from the official download page — it has builds for macOS, Windows and Linux:</p>
      <a class="cta" href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">
        Download Ollama
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M15 3h6v6"/><path d="M10 14 21 3"/>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
        </svg>
      </a>
      <p class="sm">Opens ollama.com in a new tab. It is the only link in this file, and this page
        does not fetch anything from it.</p>

      <div class="know">
        <b>Run the installer and let it finish.</b> On macOS and Windows it starts itself and
        keeps running in the background — you will see a small llama in the menu bar or the
        system tray. There is nothing to configure. The next step proves it is there.
      </div>
    </div>

    <!-- ── 2 ── -->
    <div class="pane" data-pane="2" hidden>
      <h3>Check the install worked</h3>
      <p>
        Worth thirty seconds, because the rest of this assumes it. Open a terminal —
        <b>Terminal</b> on macOS, <b>PowerShell</b> on Windows — and run:
      </p>

      <div class="cmd">
        <pre>ollama --version</pre>
        <button class="copy" type="button" aria-label="Copy this command"></button>
      </div>

      <figure class="dg">
        <div class="term" aria-label="A terminal showing the version command and its reply.">
          <div class="term-bar"><span></span><span></span><span></span></div>
          <div class="term-body"><div class="l"><span class="p">$</span> ollama --version</div>
            <div class="l out">ollama version is 0.x.x</div></div>
        </div>
      </figure>

      <div class="know">
        <b>A version number means you are done here.</b> Move on to step 3.
        <br><br>
        <b>If it says the command is not found</b>, one of two things is true: the installer has
        not finished, or the terminal was already open when it did and has not picked up the new
        program. Close the terminal, open a fresh one and run it again. If it still fails, go
        back to step 1 and reinstall.
      </div>
    </div>

    <!-- ── 3 ── -->
    <div class="pane" data-pane="3" hidden>
      <h3>Get the model</h3>
      <p>
        Ollama is the engine; the model is the thing that does the reading. This one is small
        enough to be quick and good enough to follow an instruction faithfully, which is the
        whole job here.
      </p>

      <figure class="dg">
        <svg viewBox="0 0 440 110" role="img" aria-label="The model is downloaded once and then lives on your disk.">
          <rect class="dg-box" x="8" y="34" width="112" height="44" rx="8"/>
          <text class="dg-txt" x="64" y="54" text-anchor="middle">ollama pull</text>
          <text class="dg-sm" x="64" y="68" text-anchor="middle">once</text>
          <path class="dg-line ok" d="M126 56 L182 56"/>
          <path class="dg-line ok" d="M176 51 L182 56 L176 61"/>
          <ellipse class="dg-box" cx="238" cy="42" rx="46" ry="11"/>
          <path class="dg-box" d="M192 42 v26 a46 11 0 0 0 92 0 v-26"/>
          <text class="dg-txt" x="238" y="94" text-anchor="middle">a few GB on your disk</text>
          <path class="dg-line ok" d="M290 56 L346 56"/>
          <path class="dg-line ok" d="M340 51 L346 56 L340 61"/>
          <rect class="dg-box" x="352" y="34" width="80" height="44" rx="8"/>
          <text class="dg-txt" x="392" y="54" text-anchor="middle">Ollama</text>
          <text class="dg-sm" x="392" y="68" text-anchor="middle">ready</text>
        </svg>
      </figure>

      <p class="do">In the same terminal, run:</p>
      <div class="cmd">
        <pre class="hero">ollama pull qwen2.5:7b-instruct</pre>
        <button class="copy" type="button" aria-label="Copy this command"></button>
      </div>
      <p class="sm">
        This file asks for <span class="mono">qwen2.5:7b-instruct</span> by name, so pull exactly
        that one — there is no box here to point it at another, deliberately.
      </p>

      <div class="know">
        <b>What you will see.</b> A progress bar, then <span class="mono">success</span>. The
        download is a few gigabytes, so this is the slow step — on a normal connection, minutes
        rather than seconds. Leave it running. It happens once; afterwards the model is on your
        disk and starts instantly.
      </div>
    </div>

    <!-- ── 4 ── -->
    <div class="pane" data-pane="4" hidden>
      <h3>Check the model is there</h3>
      <p>Ask Ollama what it is holding:</p>

      <div class="cmd">
        <pre>ollama list</pre>
        <button class="copy" type="button" aria-label="Copy this command"></button>
      </div>

      <figure class="dg">
        <div class="term" aria-label="A terminal showing the model list with qwen2.5:7b-instruct in it.">
          <div class="term-bar"><span></span><span></span><span></span></div>
          <div class="term-body"><div class="l"><span class="p">$</span> ollama list</div>
            <div class="l out">NAME                     SIZE</div>
            <div class="l hit">qwen2.5:7b-instruct      4.7 GB</div></div>
        </div>
      </figure>

      <div class="know">
        <b>If <span class="mono">qwen2.5:7b-instruct</span> is in the list, it is ready.</b>
        The size will depend on the build; what matters is the name.
        <br><br>
        <b>If the list is empty or the name is missing</b>, the pull did not finish — go back to
        step 3 and run it again. It resumes rather than starting over.
      </div>
    </div>

    <!-- ── 5 ── -->
    <div class="pane" data-pane="5" hidden>
      <h3>Then open this address in your browser</h3>
      <p>
        This is the step that catches almost everybody, and the browser describes it badly. A page
        opened straight off the disk has no origin — the browser sends
        <span class="mono">Origin: null</span> — and Ollama answers that with
        <span class="mono">403 Forbidden</span>. From the page's side it looks identical to Ollama
        not running at all, so people go and reinstall a program that was working.
      </p>

      <figure class="dg">
        <svg viewBox="0 0 440 130" role="img" aria-label="A file opened from disk is refused with 403; the same file served over localhost is allowed.">
          <rect class="dg-box bad" x="8" y="10" width="150" height="40" rx="8"/>
          <text class="dg-txt" x="83" y="28" text-anchor="middle">file:///…/token-flow.html</text>
          <text class="dg-sm bad" x="83" y="42" text-anchor="middle">Origin: null</text>
          <path class="dg-line bad" d="M164 30 L250 30"/>
          <path class="dg-x" d="M200 22 L214 38 M214 22 L200 38"/>
          <text class="dg-sm bad" x="258" y="27">403 Forbidden</text>
          <text class="dg-sm bad" x="258" y="41">Ollama refuses it</text>

          <rect class="dg-box ok" x="8" y="76" width="150" height="40" rx="8"/>
          <text class="dg-txt" x="83" y="94" text-anchor="middle">http://localhost:8000</text>
          <text class="dg-sm ok" x="83" y="108" text-anchor="middle">a real origin</text>
          <path class="dg-line ok" d="M164 96 L250 96"/>
          <path class="dg-line ok" d="M244 91 L250 96 L244 101"/>
          <text class="dg-sm ok" x="258" y="93">Allowed</text>
          <text class="dg-sm ok" x="258" y="107">nothing to configure</text>
        </svg>
      </figure>

      <p class="do">
        So serve the folder this file is sitting in. In a terminal, move into that folder and
        start any static server — Python is already on most machines:
      </p>
      <div class="cmd">
        <pre class="hero" data-copy="python -m http.server 8000">cd <i>the folder holding this file</i>
python -m http.server 8000</pre>
        <button class="copy" type="button" aria-label="Copy this command"></button>
      </div>
      <p class="sm">
        If you have Node instead, <span class="mono">npx serve .</span> does the same thing. Leave
        the terminal open — closing it stops the server.
      </p>

      <div class="know">
        <b>Then open this address in your browser:</b>
        <div class="cmd">
          <pre>http://localhost:8000/token-flow.html</pre>
          <button class="copy" type="button" aria-label="Copy this address"></button>
        </div>
        Ollama allows <span class="mono">localhost</span> out of the box, so from here nothing
        needs reconfiguring. Use the page at that address from now on, not the one you
        double-clicked.
      </div>

      <details class="alt">
        <summary>Or keep opening the file directly, and tell Ollama to allow it</summary>
        <p>Stop Ollama, then start it with the origin-less page allowed:</p>
        <div class="cmd">
          <pre>OLLAMA_ORIGINS="null" ollama serve</pre>
          <button class="copy" type="button" aria-label="Copy this command"></button>
        </div>
        <p class="sm">
          Setting it to <span class="mono">*</span> also works, and lets <i>any</i> website you
          visit reach your Ollama — a much bigger door than this needs. Serving the file is the
          safer of the two, which is why it is the step and this is the footnote.
        </p>
      </details>
    </div>

    <!-- ── 6 ── -->
    <div class="pane" data-pane="6" hidden>
      <h3>Check the connection</h3>
      <p>
        This asks <span class="mono">127.0.0.1:11434</span> what it has. It is the same call the
        rewrite button makes, so whatever it answers here is what that button will get.
      </p>

      <figure class="dg">
        <svg viewBox="0 0 440 92" role="img" aria-label="This page asks Ollama for its model list and shows the reply.">
          <rect class="dg-box" x="8" y="24" width="112" height="44" rx="8"/>
          <text class="dg-txt" x="64" y="44" text-anchor="middle">This page</text>
          <text class="dg-sm" x="64" y="58" text-anchor="middle">in your browser</text>
          <path class="dg-line ok" d="M126 38 L214 38"/>
          <path class="dg-line ok" d="M208 33 L214 38 L208 43"/>
          <text class="dg-sm" x="170" y="30" text-anchor="middle">GET /api/tags</text>
          <path class="dg-line ok" d="M214 56 L126 56"/>
          <path class="dg-line ok" d="M132 51 L126 56 L132 61"/>
          <text class="dg-sm" x="170" y="74" text-anchor="middle">the model list</text>
          <rect class="dg-box" x="220" y="24" width="112" height="44" rx="8"/>
          <text class="dg-txt" x="276" y="44" text-anchor="middle">Ollama</text>
          <text class="dg-sm" x="276" y="58" text-anchor="middle">on this machine</text>
        </svg>
      </figure>

      <button id="probe" class="cta solid">Check the connection</button>
      <div class="probe-out" id="probe-out" hidden></div>

      <!-- What the browser will say about the hardware, and what it will not. -->
      <div class="rig" id="rig"></div>

      <div class="know">
        <b>Whether it ended up on the GPU or the CPU</b> is something only Ollama knows — a web
        page cannot see it. Ollama will tell you:
        <div class="cmd">
          <pre>ollama ps</pre>
          <button class="copy" type="button" aria-label="Copy this command"></button>
        </div>
        The <span class="mono">PROCESSOR</span> column says <span class="mono">100% GPU</span>, a
        split, or <span class="mono">100% CPU</span>. All three work. They differ in how long you
        wait.
      </div>
    </div>

    </div>

    <div class="sheet-nav">
      <button id="setup-back" class="nav" disabled>Back</button>
      <span class="where" id="setup-where">Step 1 of 6</span>
      <button id="setup-next" class="nav go">Next</button>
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

  // How much text the rewrite can be given. Ollama's default window is 4096
  // tokens; roughly ${charsPerToken} characters each, about 320 of them spent on the
  // instruction, and half of what is left held back for the answer.
  var REWRITE_MAX_CHARS = Math.floor((4096 - 320) / 2 * ${charsPerToken});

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

    // The rewrite ceiling, beside the count it constrains. Past it the local
    // model is not given the instruction at all, so the button says so rather
    // than taking a press and refusing.
    var over = raw.length > REWRITE_MAX_CHARS;
    var lim = $('aiLimit');
    lim.className = over ? 'sub over' : 'sub';
    lim.textContent = '';
    // A mark, not just a colour. Amber on its own says "this is different" and
    // leaves the reader to work out whether that is a warning — and says
    // nothing at all to anybody who cannot separate it from the grey. Built as
    // nodes, like every other icon here — this file never assigns markup as a
    // string, and a test fails if it starts.
    if (over) {
      var warn = document.createElementNS(SVG_NS, 'svg');
      warn.setAttribute('width', '11'); warn.setAttribute('height', '11');
      warn.setAttribute('viewBox', '0 0 24 24'); warn.setAttribute('fill', 'none');
      warn.setAttribute('stroke', 'currentColor'); warn.setAttribute('stroke-width', '2');
      warn.setAttribute('stroke-linecap', 'round'); warn.setAttribute('stroke-linejoin', 'round');
      warn.setAttribute('aria-hidden', 'true');
      [
        'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
        'M12 9v4',
        'M12 17h.01',
      ].forEach(function (d) {
        var p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        warn.appendChild(p);
      });
      lim.appendChild(warn);
    }
    lim.appendChild(document.createTextNode(raw.length.toLocaleString() + ' / '
      + REWRITE_MAX_CHARS.toLocaleString() + ' chars'));
    $('ai').disabled = over;
    $('ai').className = over ? 'ai over' : 'ai';
    $('ai-t').textContent = over ? 'Too long for Flow AI' : 'Let a local model rewrite it';
    // The ceiling is part of what the button offers, so it is on the button
    // rather than only in the message somebody gets after passing it.
    $('ai-s').textContent = over
      ? raw.length.toLocaleString() + ' characters, and the local model has room for about '
        + REWRITE_MAX_CHARS.toLocaleString() + '. Run one of the four modes below first, then '
        + 'rewrite what those leave you.'
      : 'Keeps what you asked for, drops what you did not need to say. Runs on this machine, '
        + 'and it is the only one that can change your meaning. Takes up to '
        + REWRITE_MAX_CHARS.toLocaleString() + ' characters.';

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
  var SETUP_STEPS = 6;
  var setupStep = 1;

  function goStep(n) {
    setupStep = Math.min(SETUP_STEPS, Math.max(1, n));
    Array.prototype.forEach.call(document.querySelectorAll('.pane'), function (p) {
      p.hidden = Number(p.getAttribute('data-pane')) !== setupStep;
    });
    // Behind counts as done, so the rail fills as they go and a step already
    // read is visibly a step already read.
    Array.prototype.forEach.call(document.querySelectorAll('.pstep'), function (p) {
      var i = Number(p.getAttribute('data-go'));
      p.className = 'pstep' + (i < setupStep ? ' done' : i === setupStep ? ' on' : '');
      p.setAttribute('aria-current', i === setupStep ? 'step' : 'false');
    });
    $('setup-back').disabled = setupStep === 1;
    $('setup-next').disabled = setupStep === SETUP_STEPS;
    $('setup-where').textContent = 'Step ' + setupStep + ' of ' + SETUP_STEPS;
    // Back to the top of the new step. The body is the scroller now — the head
    // and the foot hold still — and arriving halfway down a step because the
    // last one was long is disorienting.
    var body = document.querySelector('.sheet-body');
    if (body) body.scrollTop = 0;
  }

  function showSetup(step) {
    $('setup').hidden = false;
    goStep(step || 1);
    fillRig();
  }

  // ── What the browser will say about the graphics card ──────────────────────
  //
  // WEBGL_debug_renderer_info is the only window onto the hardware a page gets,
  // and it is a narrow one: a renderer string, no memory, no driver, and some
  // browsers reduce or withhold it for fingerprinting reasons. So this reports
  // what it was told and says plainly when it was told nothing — a guess here
  // would be worse than a blank, because the reader would plan around it.
  function renderer() {
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return '';
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (!ext) return '';
      return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    } catch (e) { return ''; }
  }

  function classify(r) {
    var s = r.toLowerCase();
    if (/nvidia|geforce|rtx|gtx|quadro|tesla/.test(s)) {
      return { key: 'nvidia', slow: false, head: 'An NVIDIA card.',
        body: 'Ollama uses CUDA on these, which is the fast path. A 7B model at Q4 needs about '
          + '5 GB of video memory to sit entirely on the card.' };
    }
    if (/apple m\\d|apple gpu/.test(s)) {
      return { key: 'apple', slow: false, head: 'Apple silicon.',
        body: 'Ollama uses Metal here and the GPU shares system memory, so a 7B model runs well '
          + 'on any machine with 16 GB or more.' };
    }
    if (/radeon|amd |gfx1/.test(s)) {
      return { key: 'amd', slow: false, head: 'An AMD card.',
        body: 'Ollama supports ROCm on some of these, and the list of supported cards is shorter '
          + 'than NVIDIA\\'s. If yours is not on it the model still runs, on the CPU, slowly.' };
    }
    if (/intel|iris|uhd|hd graphics/.test(s)) {
      return { key: 'igpu', slow: true, head: 'Integrated Intel graphics.',
        body: 'There is no dedicated video memory to load a model into, so expect Ollama to run '
          + 'this on the CPU. It works — a 7B model will just take tens of seconds per rewrite '
          + 'rather than a few.' };
    }
    return { key: 'other', slow: true, head: 'Not a card this file recognises.',
      body: 'That does not mean it is slow — only that the name did not match anything known '
        + 'here. Ask Ollama instead: it prints what it chose.' };
  }

  function line(cls, text) {
    var d = document.createElement('div');
    if (cls) d.className = cls;
    d.textContent = text;
    return d;
  }

  var rigDone = false;
  function fillRig() {
    if (rigDone) return;
    rigDone = true;
    var box = $('rig');
    box.appendChild(line('hd', 'Will this machine run it?'));

    var r = renderer();
    if (!r) {
      box.appendChild(line('card', 'The browser did not report a graphics card.'));
      box.appendChild(line('verdict slow',
        'Some browsers withhold this, so it says nothing about the hardware. Ollama knows what '
        + 'it picked and will tell you — see step 3.'));
    } else {
      box.appendChild(line('card', r));
      var v = classify(r);
      var d = document.createElement('div');
      d.className = v.slow ? 'verdict slow' : 'verdict';
      var b = document.createElement('b');
      b.textContent = v.head;
      d.appendChild(b);
      d.appendChild(document.createTextNode(' ' + v.body));
      box.appendChild(d);
    }

    // The disk warning, kept to what is true. A page cannot see which drive
    // holds the models — no browser exposes that — so this does not pretend to
    // have looked. What it can do is name the thing people are actually hitting
    // when they say the model "runs off C:": not the model file, the page file.
    box.appendChild(line('', ''));
    var disk = document.createElement('div');
    disk.className = 'verdict';
    var db = document.createElement('b');
    db.textContent = 'Where it runs from matters once, not continuously.';
    disk.appendChild(db);
    disk.appendChild(document.createTextNode(
      ' The model file is read from disk when it loads and then stays in memory, so the drive '
      + 'decides how long the first rewrite waits, not how fast the rest are. What does keep '
      + 'costing you is running out of video memory: the model spills into system RAM, and if '
      + 'that runs short too it spills into the page file on the system drive — and paging a '
      + 'model in and out is the slow that people mean when they say it is running off C:. '
      + 'Ollama keeps its models in the home folder by default; OLLAMA_MODELS moves them to '
      + 'another drive, which changes load time and nothing else.'));
    box.appendChild(disk);
  }

  // ── Does it actually answer? ───────────────────────────────────────────────
  //
  // The same host the rewrite button uses, so the answer here is the answer
  // there. Every branch reports what the request did, never what it implies.
  function probe() {
    var out = $('probe-out');
    out.hidden = false;
    out.className = 'probe-out';
    out.textContent = 'Asking ' + OLLAMA + '…';

    fetch(OLLAMA + '/api/tags').then(function (res) {
      if (res.status === 403) {
        out.className = 'probe-out bad';
        out.textContent = '';
        var t = document.createElement('b');
        t.textContent = 'Ollama refused this page (403).';
        out.appendChild(t);
        out.appendChild(document.createTextNode(
          ' It is running — it just will not accept this page\\'s origin. That is step 2.'));
        return null;
      }
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    }).then(function (data) {
      if (!data) return;
      var names = (data.models || []).map(function (m) { return m.name; });
      var has = names.indexOf(MODEL_NAME) !== -1;
      out.className = has ? 'probe-out' : 'probe-out bad';
      out.textContent = '';
      var t = document.createElement('b');
      t.textContent = has
        ? 'Ollama answered, and ' + MODEL_NAME + ' is pulled.'
        : 'Ollama answered, but ' + MODEL_NAME + ' is not installed.';
      out.appendChild(t);
      out.appendChild(document.createTextNode(has
        ? ' The rewrite button will work.'
        : ' Pull it — that is the command in step 1.'));
      if (names.length) out.appendChild(line('list', 'Installed: ' + names.join(', ')));
    }).catch(function () {
      out.className = 'probe-out bad';
      out.textContent = '';
      var t = document.createElement('b');
      t.textContent = 'Nothing answered on ' + OLLAMA + '.';
      out.appendChild(t);
      out.appendChild(document.createTextNode(
        ' Either Ollama is not running, or this page was opened straight from disk — the '
        + 'browser reports both the same way. Step 2 covers the second one.'));
    });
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

    // Ollama does not refuse a conversation too long for the context window —
    // it drops the oldest tokens until it fits, and the instruction is what
    // goes first. The model is then left with bare text and "json" still set,
    // so it stops rewriting and starts extracting fields: valid JSON, no
    // prompt in it. Checked here instead, with half the window kept back for
    // the answer, because a rewrite can legitimately be as long as what it
    // replaces.
    if (raw.length > REWRITE_MAX_CHARS) {
      toast('Too long for the local model — ' + raw.length.toLocaleString() + ' characters, and it '
        + 'has room for about ' + REWRITE_MAX_CHARS.toLocaleString() + '. Run one of the four modes '
        + 'first, then rewrite what those leave you.');
      return;
    }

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
      if (!text) { toast('The model replied, but not with a rewrite. Your prompt is untouched.'); return; }
      $('out').value = text;
      $('hint').textContent = 'A local model rewrote this. It is the only mode here that ' +
        'understands your prompt — which is also why it is the only one that can change what ' +
        'you asked for. Read it against the original before you send it.';
      showLost(missingFrom(raw, text), text.length >= raw.length);
      render();
    }).catch(function () {
      // Straight to the step that can tell them which failure this is, with the
      // check already run — "could not reach it" has two common causes and
      // guessing between them is what the probe exists to stop.
      toast('Could not reach a model on this machine.');
      showSetup(6);
      probe();
    }).then(function () {
      // Through render(), which reads the ceiling. Re-enabling the button here
      // directly would switch on one the length check had just switched off.
      render();
    });
  });

  function hideSetup() { $('setup').hidden = true; }

  $('setup-x').addEventListener('click', hideSetup);
  $('setup-open').addEventListener('click', function () { showSetup(1); });
  $('setup-back').addEventListener('click', function () { goStep(setupStep - 1); });
  $('setup-next').addEventListener('click', function () { goStep(setupStep + 1); });
  $('probe').addEventListener('click', probe);

  Array.prototype.forEach.call(document.querySelectorAll('.pstep'), function (p) {
    p.addEventListener('click', function () { goStep(Number(p.getAttribute('data-go'))); });
  });

  // ── Copy, on every command in the walkthrough ──────────────────────────────
  //
  // One handler over all of them rather than one per block, so a command added
  // later is copyable without anybody remembering to wire it. "data-copy" is
  // for the block that shows a placeholder line — copying "cd the folder
  // holding this file" would be worse than copying nothing.
  Array.prototype.forEach.call(document.querySelectorAll('.cmd .copy'), function (b) {
    var ico = document.createElementNS(SVG_NS, 'svg');
    ico.setAttribute('width', '14'); ico.setAttribute('height', '14');
    ico.setAttribute('viewBox', '0 0 24 24'); ico.setAttribute('fill', 'none');
    ico.setAttribute('stroke', 'currentColor'); ico.setAttribute('stroke-width', '2');
    ico.setAttribute('stroke-linecap', 'round'); ico.setAttribute('stroke-linejoin', 'round');
    var r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('x', '9'); r.setAttribute('y', '9');
    r.setAttribute('width', '13'); r.setAttribute('height', '13'); r.setAttribute('rx', '2');
    var p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1');
    ico.appendChild(r); ico.appendChild(p);
    b.appendChild(ico);

    b.addEventListener('click', function () {
      var pre = b.parentNode.querySelector('pre');
      if (!pre) return;
      var text = pre.getAttribute('data-copy') || pre.textContent;
      // The toast lives behind the modal, so the button says so itself.
      var said = function () {
        b.className = 'copy done';
        setTimeout(function () { b.className = 'copy'; }, 1400);
      };
      // The old way, which still works where the new one is not allowed — and
      // "not allowed" is the normal case here: a page opened by double-clicking
      // is not a secure context, and that is exactly the reader this guide is
      // written for. So a rejection falls through to this rather than being
      // swallowed, which left the button silent and the clipboard empty.
      var legacy = function () {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('aria-hidden', 'true');
        ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { if (document.execCommand('copy')) said(); } catch (e) { /* nothing to offer */ }
        document.body.removeChild(ta);
      };

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(said, legacy);
        return;
      }
      legacy();
    });
  });

  // Clicking the dark outside closes it; clicking the sheet does not.
  $('setup').addEventListener('click', function (e) {
    if (e.target === $('setup')) hideSetup();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('setup').hidden) hideSetup();
  });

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
  raw.addEventListener('dragover', function (e) { e.preventDefault(); $('rawfield').classList.add('drag'); });
  raw.addEventListener('dragleave', function () { $('rawfield').classList.remove('drag'); });
  raw.addEventListener('drop', function (e) {
    e.preventDefault(); $('rawfield').classList.remove('drag');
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
