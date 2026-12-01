// src/pointzero/ui/sandboxedPreview.js
//
// Open model-generated HTML (the Launch Kit's prototype and landing page) in a
// new tab, inside an iframe sandboxed WITHOUT allow-same-origin.
//
// Why: a blob: or data: URL opened from the app runs on the app's own origin,
// so a script in generated HTML could call /api/info for the token and then
// read or delete sprints, or read browser storage. The model writes this HTML
// from the problem statement and search results, so it is not trusted. In the
// sandbox the page gets an opaque origin: its scripts run, but cannot reach
// PointZero.
//
// An opaque origin has no localStorage, which the generated pages use to keep
// demo state, so a small in-memory stand-in is defined before the page's own
// code. Demo state then lasts for the tab, not across reloads; "Download"
// gives the full file for real use.

const MEMORY_STORAGE = `<script>(function(){try{window.localStorage.getItem('x');return}catch(e){}
var m={};var s={getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},
setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},
key:function(i){return Object.keys(m)[i]||null}};Object.defineProperty(s,'length',{get:function(){return Object.keys(m).length}});
try{Object.defineProperty(window,'localStorage',{value:s,configurable:true})}catch(e){}})()</script>`

/** Returns false when the browser blocked the new tab. */
export function openSandboxedPreview(html, title = 'Preview') {
  const win = window.open('', '_blank')
  if (!win) return false
  win.opener = null
  const doc = win.document
  doc.title = title
  const style = doc.createElement('style')
  style.textContent = 'html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}'
  doc.head.appendChild(style)
  const frame = doc.createElement('iframe')
  // Scripts, forms and dialogs work; same-origin access, top navigation and
  // downloads do not. Pop-ups open their own sandboxed context.
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups')
  frame.setAttribute('title', title)
  frame.srcdoc = MEMORY_STORAGE + String(html ?? '')
  doc.body.appendChild(frame)
  return true
}
