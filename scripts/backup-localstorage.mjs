// scripts/backup-localstorage.mjs
//
// FlowAgent's entire dataset lives in localStorage under http://localhost:5273,
// and localStorage is keyed by ORIGIN. Node cannot reach it, so this prints a
// snippet to paste into the browser console at that origin.
//
//   node scripts/backup-localstorage.mjs
//
// Run it before anything that could change the port the app is served on.
// Serving FlowAgent from any other origin shows an empty application over data
// that is still on disk, and this file is the way back from that.

const EXPORT = `(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    out[k] = localStorage.getItem(k);
  }
  const meta = {
    origin: location.origin,
    savedAt: new Date().toISOString(),
    keys: Object.keys(out).length,
    bytes: Object.entries(out).reduce((n, [k, v]) => n + k.length + v.length, 0),
  };
  const blob = new Blob([JSON.stringify({ meta, data: out }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'flowagent-localstorage-backup.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return meta;
})()`

// Restoring sets the keys back one at a time rather than clearing first: a
// clear-then-write leaves nothing at all if the paste is truncated, which is
// the one moment you cannot afford a second mistake.
const RESTORE = `(() => {
  const RESTORE = null; /* paste the file's "data" object here, replacing null */
  if (!RESTORE) throw new Error('paste the data object first');
  let n = 0;
  for (const [k, v] of Object.entries(RESTORE)) { localStorage.setItem(k, v); n++; }
  return n + ' keys restored — reload the page';
})()`

console.log('\nOpen FlowAgent, press F12, and paste this into the Console tab:\n')
console.log(EXPORT)
console.log('\n\nTo restore from a backup file, paste this with the data pasted in:\n')
console.log(RESTORE)
console.log('\nKeep the file somewhere outside the repo. ~/.flowagent/backups/ is a')
console.log('reasonable home for it — it sits beside the daemon config it pairs with.\n')
