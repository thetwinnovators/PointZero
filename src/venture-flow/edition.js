// src/venture-flow/edition.js
//
// Which product this code is built into. The venture subsystem ships in two
// places: inside FlowAgent, and as the standalone PointZero app
// (vite.pointzero.config.js sets VITE_EDITION=pointzero).
//
// Only a handful of places differ, and only where the FlowAgent build talks
// about other FlowAgent apps that PointZero does not include: the Venture
// Intel tab, "Explain" via the Flow.AI chat, FlowTask checklist tasks and the
// Knowledge document store. Everything else is identical. Anywhere else, this
// is false, so FlowAgent's behaviour and its tests are unchanged.

// Written exactly as `import.meta.env.VITE_EDITION` (no optional chaining) so
// Vite replaces it with a literal at build time and the FlowAgent-only
// branches are dropped from the PointZero bundle.
export const POINTZERO = import.meta.env.VITE_EDITION === 'pointzero'
