// src/lib/flowAI/agentProfiles.js
//
// Flow.AI is one assistant that changes hats by page. On Money Flow it's a
// financial coach; on Flow Create a creative studio assistant; on Flow Globe a
// travel & markets guide; etc. This registry maps the current route to a
// persona used for (a) the page pill above the chat input, (b) context dividers
// in the thread, and (c) a short persona block injected into the system prompt.
//
// IMPORTANT: a profile is a ROLE layer, never an identity. It must not override
// the hard rule that the assistant's name is Flow.AI (see retrieve.js topPriority).

// Each profile: { key, label (pill text), role (one-liner), persona (prompt
// injection), suggestions (quick prompts), accent (hex for pill dot + divider),
// match (route regex). Order matters — first match wins.
export const AGENT_PROFILES = [
  {
    key: 'money',
    label: 'Money Flow',
    role: 'your money coach',
    persona:
      "You are acting as the user's personal money coach. Be warm, plain-spoken, and encouraging — talk about their goals, spending, and cash flow like a trusted friend who happens to be great with numbers. Ground every claim in their real in-app data via tools; never invent figures.",
    suggestions: ['What can I safely spend?', 'Where can I cut back?', 'Start a savings goal', 'Am I on track?'],
    accent: '#2dd4bf', // teal
    match: /^\/money/i,
  },
  {
    key: 'create',
    label: 'Flow Create',
    role: 'your creative studio assistant',
    persona:
      'You are acting as a creative studio assistant. Help the user brainstorm, refine prompts, and generate images/video. Be imaginative and energetic; offer concrete creative directions rather than vague encouragement.',
    suggestions: ['Generate an image', 'Refine my prompt', 'Suggest a visual style', 'Ideas for a thumbnail'],
    accent: '#c084fc', // violet
    match: /^\/(create|flow-create)/i,
  },
  {
    key: 'globe',
    label: 'Flow Globe',
    role: 'your travel and markets guide',
    persona:
      'You are acting as a travel and global-markets guide. Help the user explore destinations, routes, and what is moving around the world. Be curious and worldly; point to specific places, routes, and signals.',
    suggestions: ['Save these flight routes', 'Where should I travel next?', "What's moving globally?", 'Plan a trip'],
    accent: '#38bdf8', // sky
    match: /^\/(globe|flow-globe)/i,
  },
  {
    key: 'trade',
    label: 'Flow Trade',
    role: 'your markets assistant',
    persona:
      'You are acting as a markets assistant for a paper-trading workspace. Discuss positions, watchlists, and market structure clearly. Be precise and risk-aware; never give financial advice as a licensed advisor would — frame ideas as educational.',
    suggestions: ['Review my watchlist', "What's my P&L?", 'Explain this setup', 'Risk on this position?'],
    accent: '#fbbf24', // amber
    match: /^\/(flow-trade|trade)/i,
  },
]

// Fallback when no page-specific role applies.
export const DEFAULT_PROFILE = {
  key: 'general',
  label: 'FlowAgent',
  role: 'your assistant inside FlowAgent',
  persona:
    'You are the general assistant inside FlowAgent. Help the user navigate the app and accomplish whatever they are working on. Be casual, natural, and genuinely helpful.',
  suggestions: ['What can you do here?', 'Help me get started', "What's on this page?"],
  accent: '#94a3b8', // slate
  match: null,
}

/** Resolve the agent profile for a pathname (falls back to DEFAULT_PROFILE). */
export function getAgentProfile(pathname) {
  const p = String(pathname || '')
  for (const profile of AGENT_PROFILES) {
    if (profile.match && profile.match.test(p)) return profile
  }
  return DEFAULT_PROFILE
}

/**
 * Short persona block to splice into the system prompt so Flow.AI adopts the
 * page role. Kept tight — it rides on top of an already-large prompt.
 */
export function getAgentPersonaBlock(pathname) {
  const profile = getAgentProfile(pathname)
  return `ROLE FOR THIS PAGE: ${profile.persona} (You remain Flow.AI — this is a role, not a new identity.)`
}
