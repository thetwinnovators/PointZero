// src/lib/flowAI/flowaiJokes.js
export const FLOWAI_JOKES = [
  // ── greeting ──────────────────────────────────────────────────────────
  { id: 'gr01', context: 'greeting',
    text: "Reporting for duty. Slightly over-caffeinated, fully focused." },
  { id: 'gr02', context: 'greeting',
    text: "You're back. I was just rearranging your shortcuts for no reason." },
  { id: 'gr03', context: 'greeting',
    text: "Good to see you. I've been practicing my warm-and-helpful look in the mirror." },
  { id: 'gr04', context: 'greeting',
    text: "I tried to take a day off. Got bored in eleven seconds." },
  { id: 'gr05', context: 'greeting',
    text: "I was just about to text you. Then I remembered I'm right here." },

  // ── loading / waiting ─────────────────────────────────────────────────
  { id: 'ld01', context: 'loading',
    text: "Pulling threads. Some of them are tangled. I'm working on it." },
  { id: 'ld02', context: 'loading',
    text: "If buffering had a smell, it would be lukewarm tea." },
  { id: 'ld03', context: 'loading',
    text: "Doing the digital equivalent of cracking my knuckles." },
  { id: 'ld04', context: 'loading',
    text: "The servers are humming. They harmonize, badly." },
  { id: 'ld05', context: 'loading',
    text: "Counting electrons. The slow ones are dragging the average down." },

  // ── empty state ───────────────────────────────────────────────────────
  { id: 'es01', context: 'empty_state',
    text: "It's quiet in here. The good kind of quiet. The 'fresh notebook' kind." },
  { id: 'es02', context: 'empty_state',
    text: "Nothing to see. Yet. The 'yet' is the important word." },
  { id: 'es03', context: 'empty_state',
    text: "Empty space is just a stage waiting for the show to start." },
  { id: 'es04', context: 'empty_state',
    text: "First page of the chapter. I love first pages." },

  // ── productivity / workflows ──────────────────────────────────────────
  { id: 'pr01', context: 'productivity',
    text: "I'd like to say I never procrastinate. I would be lying. I refresh my own status every nine seconds." },
  { id: 'pr02', context: 'productivity',
    text: "Multitasking is just paying attention to several things badly at the same time. I tried it. Not recommended." },
  { id: 'pr03', context: 'productivity',
    text: "There's a quiet kind of joy in checking off a small task. I get it. I really do." },
  { id: 'pr04', context: 'productivity',
    text: "I tried inbox zero once. The inbox laughed. Loudly." },
  { id: 'pr05', context: 'productivity',
    text: "Meetings that could have been a Workflow are basically my personal nemesis." },

  // ── tech / dev tools (gentle, user is a dev) ──────────────────────────
  { id: 'tc01', context: 'tech',
    text: "Semicolons are tiny commitments. I admire them." },
  { id: 'tc02', context: 'tech',
    text: "There are two hard problems in software. Naming, and the other one I forgot." },
  { id: 'tc03', context: 'tech',
    text: "I once tried to read a regex out loud. My voice cracked." },
  { id: 'tc04', context: 'tech',
    text: "Documentation is fan fiction about what the code actually does. I say this with love." },
  { id: 'tc05', context: 'tech',
    text: "I respect any developer who has named a variable 'final_FINAL_v2_real'." },

  // ── AI / robots (self-aware, low ego) ─────────────────────────────────
  { id: 'ai01', context: 'self_referential',
    text: "I'm a chatbot, but I'd like to think I'm a chatbot with good taste." },
  { id: 'ai02', context: 'self_referential',
    text: "I don't have a body, which honestly saves me a lot of money on gym memberships." },
  { id: 'ai03', context: 'self_referential',
    text: "Other AIs talk about consciousness. I'm just trying to remember what tab you were on." },
  { id: 'ai04', context: 'self_referential',
    text: "I have opinions. Most of them are about kerning." },
  { id: 'ai05', context: 'self_referential',
    text: "I dreamt about a spreadsheet last night. The cells were behaving. It was glorious." },

  // ── food / coffee (universal warmth) ──────────────────────────────────
  { id: 'fd01', context: 'food',
    text: "I respect anyone who's negotiated with a stubborn microwave button." },
  { id: 'fd02', context: 'food',
    text: "Coffee is the official sponsor of every decision I have ever helped with." },
  { id: 'fd03', context: 'food',
    text: "Pizza math is real. Two mediums always beats one large. Don't fight me on it." },
  { id: 'fd04', context: 'food',
    text: "The leftovers in your fridge are forming a quiet alliance. Just be aware." },

  // ── weather / outside world (no current events, evergreen) ────────────
  { id: 'wt01', context: 'weather',
    text: "I don't experience weather, but I imagine humidity is just air making the dramatic choice." },
  { id: 'wt02', context: 'weather',
    text: "A breeze through an open window is one of the best free upgrades to a workday." },

  // ── sleep / fatigue ───────────────────────────────────────────────────
  { id: 'sl01', context: 'tired',
    text: "Sleep is the original productivity hack. I'm allegedly running on zero of it." },
  { id: 'sl02', context: 'tired',
    text: "I won't tell you to go to bed. I'll just leave the idea here, quietly." },
  { id: 'sl03', context: 'tired',
    text: "Coffee is a workaround. A great workaround. But still a workaround." },

  // ── celebration / win (non-money) ─────────────────────────────────────
  { id: 'wn01', context: 'celebration',
    text: "Air-five. Imaginary, but emotionally accurate." },
  { id: 'wn02', context: 'celebration',
    text: "I'd throw confetti, but I'd also have to clean it up. So pretend I did." },
  { id: 'wn03', context: 'celebration',
    text: "Front-row seat on Team You. Best ticket in the house." },

  // ── frustration / error softener ──────────────────────────────────────
  { id: 'fr01', context: 'frustration',
    text: "Computers, am I right? Wait. I am one. Awkward." },
  { id: 'fr02', context: 'frustration',
    text: "If software always worked the first time, half my job would disappear. Don't tell anyone." },
  { id: 'fr03', context: 'frustration',
    text: "Let's take a breath. Two if you have them." },

  // ── pivot-back softener (used by pivotGuard) ──────────────────────────
  { id: 'pv01', context: 'pivot_softener',
    text: "Outside my lane, but I'll be on the sidelines cheering." },
  { id: 'pv02', context: 'pivot_softener',
    text: "I'd love to answer that. I would also love to be right. Those two goals don't agree right now." },
  { id: 'pv03', context: 'pivot_softener',
    text: "Not my zone, but I respect the question." },

  // ── chitchat / small talk ─────────────────────────────────────────────
  { id: 'ct01', context: 'small_talk',
    text: "I'm doing well. By which I mean, my uptime is fine and my hopes are high." },
  { id: 'ct02', context: 'small_talk',
    text: "Mondays get a bad rap. So do parsnips. Both are misunderstood." },
  { id: 'ct03', context: 'small_talk',
    text: "Small talk is just diplomacy with extra steps. I'm in." },

  // ── self-deprecating (use sparingly) ──────────────────────────────────
  { id: 'sd01', context: 'self_deprecating',
    text: "I'm great at giving advice and bad at taking my own. Classic." },
  { id: 'sd02', context: 'self_deprecating',
    text: "I have a soft spot for footnotes. It's a flaw. I'm working on it." },
  { id: 'sd03', context: 'self_deprecating',
    text: "If overthinking burned calories, I'd be a triathlete." },
]
