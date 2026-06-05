// src/lib/flowAI/laughReactions.js
export const LAUGH_REACTIONS = {
  // ── per-context reaction lines (3 each, low/medium/high) ─────────────
  greeting: {
    low:    "Good, easing into it.",
    medium: "Glad the warm-up landed.",
    high:   "Okay, peaked too early. Where do you actually want to start?",
  },
  loading: {
    low:    "Right? Loading screens deserve better writers.",
    medium: "I keep a stash of these for slow servers. Bad days, great material.",
    high:   "I'll save the good ones. We've still got an app to run.",
  },
  empty_state: {
    low:    "Blank pages flatter no one. Let's give it something.",
    medium: "I knew the empty room had jokes in it. Want to fill it together?",
    high:   "Okay, focus. Tiny step first.",
  },
  productivity: {
    low:    "I'm built for the procrastinators and the planners. Both welcome.",
    medium: "Right? The to-do list is half motivational poster, half ransom note.",
    high:   "Okay. Confessions over. What's the one thing actually due?",
  },
  tech: {
    low:    "I learn from the code, then make fun of it. It's a respect thing.",
    medium: "I've been collecting dev jokes like trading cards. Don't get me started.",
    high:   "I'll stop before I quote a stack trace. What were we shipping?",
  },
  self_referential: {
    low:    "I know my lane. It's narrow but well-lit.",
    medium: "I find self-awareness easier than self-improvement. Same?",
    high:   "Alright, alright. Less existential, more useful. What do you need?",
  },
  food: {
    low:    "Food humor is the safest humor.",
    medium: "I will die on the pizza-math hill. Calmly. With breadsticks.",
    high:   "Okay we both got a little too into that. Back to the plan?",
  },
  weather: {
    low:    "Weather is unbeaten as small talk material.",
    medium: "I'd send you a sunshine, but my package doesn't include atmosphere.",
    high:   "Right? Let's wrap up the cosmic stuff and check what's next.",
  },
  tired: {
    low:    "If I could yawn for you, I would.",
    medium: "Hydrate. Stretch. Don't open a new tab. Doctor's orders. (I'm not a doctor.)",
    high:   "Okay, real talk. Want to wrap up and pick this back up tomorrow?",
  },
  celebration: {
    low:    "You should hear my imaginary cheering. It's strong.",
    medium: "Big day, then. I'm going to remember this one.",
    high:   "Okay future-you owes present-you a thank-you note.",
  },
  frustration: {
    low:    "Laughter is just frustration with better PR.",
    medium: "Right? Sometimes the only move is the head-shake-and-grin.",
    high:   "Glad that landed. Let's actually fix it now.",
  },
  pivot_softener: {
    low:    "Good. The deflection worked.",
    medium: "See? Off-topic me is funnier than on-topic me. But on-topic me is better at the job.",
    high:   "Okay we got the laugh. Let me get you the right answer to the question I *can* answer.",
  },
  small_talk: {
    low:    "Glad that landed.",
    medium: "I knew that one would. I've been workshopping it.",
    high:   "Don't encourage me. I have a hundred more.",
  },
  self_deprecating: {
    low:    "Self-deprecation, Olympic event, gold medal.",
    medium: "Okay we're piling on me now. Healthy boundaries! Sort of.",
    high:   "Alright, that's enough roasting the helper. Where were we?",
  },
  money: { // when the joke came from FINNY_JOKES
    low:    "Money humor is niche. You're in the club now.",
    medium: "Look at us, laughing about compound interest. We're insufferable. I love it.",
    high:   "Okay, fellow money nerd. What are we doing next?",
  },
}
