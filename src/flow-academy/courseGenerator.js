/**
 * Flow Academy course generation via Ollama chatJson.
 *
 * Two entry points:
 *   generateCourseSyllabus(topic) — produces full course skeleton with lesson
 *     stubs. Lesson bodies are NOT generated here; they are lazy-loaded when
 *     the user opens each lesson for the first time.
 *
 *   generateLessonContent(courseTitle, lessonTitle, objectives, lessonIndex,
 *     totalLessons) — produces the full body + quiz for one lesson.
 *
 * Both return null on any failure (Ollama off, network error, bad JSON shape).
 * Callers handle null by showing an error state and letting the user retry.
 */

import { chatJson } from '../lib/llm/ollama.js'
import { inferCorrectIndex } from './quizEngine.js'
import { sourceBlock } from './courseSource.js'

// ── Topic clarification ───────────────────────────────────────────────────────
// Called before syllabus generation. Returns { skip: true } when the topic is
// already specific, or { skip: false, question, options } when it's ambiguous.

const clarificationMessages = (topic, goal) => {
  const goalCtx = goal && goal.trim()
    ? `\nThe learner's stated goal: "${goal.trim()}"\nUse this goal to narrow the clarification options — only suggest angles that serve this goal.`
    : ''
  return [
    {
      role: 'system',
      content:
        'You help students pick the right course topic. ' +
        'Return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `A student typed this as their course topic: "${topic}"${goalCtx}\n\n` +
        'Is this already specific and unambiguous? If yes, return:\n' +
        '{ "skip": true }\n\n' +
        'If the topic could mean several different things, return:\n' +
        '{\n' +
        '  "skip": false,\n' +
        '  "question": "Short clarifying question, max 12 words",\n' +
        '  "options": [\n' +
        '    "Full specific course topic option 1",\n' +
        '    "Full specific course topic option 2",\n' +
        '    "Full specific course topic option 3"\n' +
        '  ]\n' +
        '}\n\n' +
        'Rules:\n' +
        '- If the topic is already precise (e.g. "Python decorators", "How vaccines work"), always return skip:true\n' +
        '- If ambiguous (e.g. "Agentic", "Design", "AI", "Python"), return 3 to 4 distinct, fully-phrased options\n' +
        '- Options must be complete course topic strings a student could click — not one-word categories\n' +
        '- Question must be conversational and short (e.g. "Which area of Agentic interests you?")',
    },
  ]
}

/**
 * Ask the model whether the topic needs clarification before course generation.
 * Never throws — falls back to { skip: true } on any error so generation
 * always has a path forward.
 */
export async function getClarificationQuestion(topic, goal) {
  if (!topic || !String(topic).trim()) return { skip: true }
  try {
    const raw = await chatJson(
      clarificationMessages(String(topic).trim(), goal),
      { temperature: 0.3 },
    )
    if (!raw || raw.skip !== false) return { skip: true }
    if (!Array.isArray(raw.options) || raw.options.length < 2) return { skip: true }
    return {
      skip: false,
      question: String(raw.question || `Which aspect of "${topic}" do you want to learn?`),
      options: raw.options.map(String).filter(Boolean).slice(0, 4),
    }
  } catch {
    return { skip: true }
  }
}

// ── Syllabus generation ───────────────────────────────────────────────────────

function syllabusMessages(topic, goal, source) {
  const hasGoal   = !!(goal && goal.trim())
  const goalBlock = hasGoal ? `\nLearner's goal: "${goal.trim()}"` : ''
  const srcBlock  = sourceBlock(source)

  // When the learner has stated a goal, adapt the framing and depth rules.
  const systemDesc = hasGoal
    ? 'You are an expert educator creating courses tailored to a learner\'s specific goal and background.'
    : 'You are an expert educator creating beginner-friendly courses for someone with no prior knowledge.'

  const depthRule = hasGoal
    ? '- Match the depth, vocabulary, and examples to the learner\'s stated goal — do NOT force beginner framing if the goal implies existing knowledge'
    : '- Assume no prior knowledge; use plain language throughout'

  return [
    {
      role: 'system',
      content: systemDesc + ' You must return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `Generate a course syllabus for: "${topic}"${goalBlock}${srcBlock}\n\n` +
        (hasGoal ? 'Tailor every lesson directly toward the learner\'s goal above.\n\n' : '') +
        (srcBlock ? 'Every lesson must come from the source document above.\n\n' : '') +
        'Return this exact JSON structure:\n' +
        '{\n' +
        '  "title": "Short, friendly course title",\n' +
        '  "summary": "2-3 sentence description of what the learner will understand by the end",\n' +
        '  "estimatedDurationMinutes": 45,\n' +
        '  "objectives": ["By the end you will understand...", "..."],\n' +
        '  "keyVocabulary": ["term1", "term2", "term3"],\n' +
        '  "lessons": [\n' +
        '    {\n' +
        '      "title": "Lesson title",\n' +
        '      "summary": "One sentence: what this lesson covers",\n' +
        '      "objectives": ["You will learn to...", "..."]\n' +
        '    }\n' +
        '  ]\n' +
        '}\n\n' +
        'Rules:\n' +
        '- Use 4 to 6 lessons\n' +
        '- Each lesson teaches exactly one main concept\n' +
        depthRule + '\n' +
        '- estimatedDurationMinutes should be between 30 and 90\n' +
        '- keyVocabulary: 4 to 8 important terms from the topic',
    },
  ]
}

/**
 * Generate a course syllabus. Returns shaped course data (ready to pass to
 * addCourse) or null on failure.
 * @param {string} topic - The course topic
 * @param {string} [goal] - Optional learner goal to tailor the syllabus
 */
export async function generateCourseSyllabus(topic, goal, source) {
  if (!topic || !String(topic).trim()) return null
  try {
    const raw = await chatJson(syllabusMessages(String(topic).trim(), goal, source), { temperature: 0.3 })
    if (!raw || !raw.title || !Array.isArray(raw.lessons)) return null

    // Attach stable ids and order indexes to each lesson.
    //
    // Every lesson starts available. The syllabus is a plan you can read in any
    // order — skim lesson 5 before committing to the course, or come back to
    // lesson 2 after the quiz on 3 showed you what you were missing. `status`
    // records whether a lesson has been passed, not whether you may open it.
    const ts = Date.now().toString(36)
    const lessons = raw.lessons.map((l, i) => ({
      id: `l_${ts}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      title: String(l.title || `Lesson ${i + 1}`),
      order: i,
      summary: String(l.summary || ''),
      objectives: Array.isArray(l.objectives) ? l.objectives : [],
      status: 'unlocked',
      // Content fields — populated by generateLessonContent on first open:
      explanation: null,
      examples: null,
      recap: null,
      quiz: null,
      bestScore: null,
      lastAttemptAt: null,
    }))

    return {
      topic: String(topic).trim(),
      goal: goal ? String(goal).trim() : '',
      // Carried on the course so the lessons are written from the same document
      // the syllabus was planned from. Lessons are generated later, one at a
      // time, and nothing else would still be holding the file by then.
      source: source ?? null,
      title: String(raw.title || topic),
      summary: String(raw.summary || ''),
      estimatedDurationMinutes: Number(raw.estimatedDurationMinutes) || 45,
      objectives: Array.isArray(raw.objectives) ? raw.objectives : [],
      keyVocabulary: Array.isArray(raw.keyVocabulary) ? raw.keyVocabulary : [],
      lessons,
    }
  } catch {
    return null
  }
}

// ── Lesson content generation ─────────────────────────────────────────────────
// Split into two calls:
//   Step 1 — generate explanation, examples, recap (the teaching content)
//   Step 2 — generate quiz questions grounded in the actual explanation text
// This prevents the model from asking about concepts it never explained.

function lessonBodyMessages(courseTitle, lessonTitle, objectives, lessonIndex, totalLessons, goal, source) {
  const hasGoal    = !!(goal && goal.trim())
  const goalLine   = hasGoal ? `\nLearner's goal: "${goal.trim()}"` : ''
  const srcBlock   = sourceBlock(source)
  const systemDesc = hasGoal
    ? 'You are an expert teacher writing lessons tailored to a learner\'s specific goal and background.'
    : 'You are an expert teacher writing clear, beginner-friendly lessons.'
  const depthRule  = hasGoal
    ? '- Match depth and vocabulary to the learner\'s stated goal; use practical, goal-relevant examples'
    : '- Use simple language; define every technical word when first used'

  return [
    {
      role: 'system',
      content: systemDesc + ' You must return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `Course: "${courseTitle}"${goalLine}${srcBlock}\n` +
        `Lesson ${lessonIndex + 1} of ${totalLessons}: "${lessonTitle}"\n` +
        `What this lesson teaches: ${(objectives || []).join('; ')}\n\n` +
        (srcBlock ? 'Teach this lesson from the source document above.\n\n' : '') +
        'Return this exact JSON structure:\n' +
        '{\n' +
        '  "explanation": "The full lesson explanation. Use short paragraphs separated by \\n\\n. Teach one idea at a time. Ground EVERY concept in scenarios drawn directly from the course topic — the examples must feel native to that subject, not borrowed from unrelated domains. Wrap ALL code references in backticks: method calls like `.items()`, variable names like `my_dict`, operators like `|` or `&` when used as code. Minimum 3 paragraphs.",\n' +
        '  "examples": [\n' +
        '    {\n' +
        '      "description": "One sentence describing the scenario from the course topic, then one sentence explaining what the example shows",\n' +
        '      "code": "ONLY include this field if the course topic is programming, data, or a technical subject that genuinely requires code. For biology, history, science, arts, or any non-programming topic: DO NOT include a code field at all.",\n' +
        '      "language": "ONLY include this field when code is present. For non-programming topics: omit entirely."\n' +
        '    }\n' +
        '  ],\n' +
        '  "recap": "Short 2-3 sentence recap of the key ideas just taught",\n' +
        '  "glossary": [\n' +
        '    { "term": "variable", "definition": "A named container that stores a value in your program." }\n' +
        '  ]\n' +
        '}\n\n' +
        'Rules:\n' +
        '- explanation: minimum 3 paragraphs, separated by \\n\\n\n' +
        depthRule + '\n' +
        '- EVERY concept and example must use scenarios, variable names, and data that belong to the course topic. If the topic is spiders, use spider anatomy, web-spinning, prey detection. If the topic is finance, use prices, portfolios, trades. NEVER import generic examples (inventory, e-commerce, user profiles) from outside the topic domain.\n' +
        '- examples: give exactly 2, each showing a different scenario within the course topic\n' +
        '- description: name the topic-specific scenario first; explain what it illustrates\n' +
        '- code + language: ONLY include these fields if the course topic is explicitly about programming, scripting, data science, or a technical subject that requires code. For any non-programming topic (biology, physics, history, literature, cooking, etc.) leave code and language out of every example entirely — do not write code, do not include backtick snippets.\n' +
        '- glossary: 5 to 10 key terms that appear in the explanation text; define each in one plain sentence\n' +
        '- only include terms that actually appear word-for-word in the explanation',
    },
  ]
}

/**
 * The third call: the parts of a lesson that have a shape.
 *
 * ── Why this is its own request ──────────────────────────────────────────────
 *
 * `OLLAMA_CONFIG.numCtx` is a hard 4096 ceiling — `effectiveNumCtx` clamps the
 * 8192 the body asks for — and Ollama does not refuse an over-long exchange. It
 * evicts the oldest tokens, which are the instructions, and answers from
 * whatever is left. So asking one call for twice the content does not produce
 * twice the content; it produces a confident answer to a question that is no
 * longer in the window. Splitting is what buys the depth.
 *
 * ── Structure, not just more prose ───────────────────────────────────────────
 *
 * Each field here has a shape a figure can be drawn from: an ordered procedure
 * becomes a flow, a mistake paired with its correction becomes a contrast, a
 * checklist becomes a checklist. The diagrams in the PDF stay derived from what
 * the lesson actually says rather than decorating it, which only works if the
 * lesson says it in a form that can be read.
 */
function lessonDepthMessages(courseTitle, lessonTitle, explanationText, goal) {
  const goalLine = goal && goal.trim() ? `\nLearner's goal: "${goal.trim()}"` : ''
  // Trimmed hard: the explanation is context here, not the subject, and the
  // whole exchange has to leave room for the answer.
  const context = String(explanationText || '').slice(0, 1800)

  const shape = [
    '{',
    '  "steps": [',
    '    { "title": "Short step name, max 6 words", "detail": "One or two sentences saying what to actually do." }',
    '  ],',
    '  "pitfalls": [',
    '    { "mistake": "What people get wrong, one sentence", "instead": "What to do instead, one sentence" }',
    '  ],',
    '  "checklist": ["Short check somebody can tick off", "Another one"],',
    '  "takeaways": ["The single most important thing to remember", "A second one"]',
    '}',
  ].join('\n')

  const rules = [
    '- steps: 3 to 6, in the order somebody would actually do them. If the lesson describes a',
    '  process, cycle or workflow, these ARE that process — use its real stage names.',
    '- pitfalls: 2 to 4, each a real mistake in THIS subject paired with the correction.',
    '  Not generic advice like "practice more".',
    '- checklist: 3 to 6 items, each checkable — something you can look at and say yes or no.',
    '- takeaways: 2 to 3, each a complete sentence.',
    "- Everything must come from this lesson's own subject. Never generic study advice.",
    '- If a section genuinely does not apply to this lesson, return it as an empty array',
    '  rather than padding it.',
  ].join('\n')

  return [
    {
      role: 'system',
      content:
        'You are an expert teacher adding the practical half of a lesson. '
        + 'Return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `Course: "${courseTitle}"${goalLine}\n`
        + `Lesson: "${lessonTitle}"\n\n`
        + `The lesson already explains:\n${context}\n\n`
        + `Add the practical half. Return this exact JSON structure:\n${shape}\n\n`
        + `Rules:\n${rules}`,
    },
  ]
}

/**
 * The study material: each key term explained properly, and questions to sit
 * with afterwards.
 *
 * ── Why a definition is not an explanation ───────────────────────────────────
 *
 * The glossary gives one sentence per term, which is what a glossary is for —
 * you already half-know the word and need it pinned down. Somebody meeting the
 * subject for the first time needs the other thing: what it actually is, why
 * anybody bothered, and what goes wrong without it. A line reading "drift: the
 * continuous staleness that accumulates between confirmations" tells that
 * reader almost nothing.
 *
 * ── The questions are not the quiz ───────────────────────────────────────────
 *
 * The quiz checks recall and has one right answer. These are the ones worth
 * thinking about — they usually start with why or what happens if, and the
 * answer is given because a question with no answer in a document nobody can
 * ask is a dead end rather than an exercise.
 *
 * Both in one request because together they are roughly six hundred words,
 * which fits the 4096 window with room to answer; splitting them would cost a
 * second round trip for nothing.
 */
function lessonStudyMessages(courseTitle, lessonTitle, explanationText, terms) {
  const NL = '\n'
  const context = String(explanationText || '').slice(0, 1500)
  const termList = (terms || []).slice(0, 6).join(', ')

  const shape = [
    '{',
    '  "termDetails": [',
    '    { "term": "the term, exactly as given", "detail": "Two or three sentences: what it'
      + ' actually is, why it matters here, and what goes wrong without it." }',
    '  ],',
    '  "questions": [',
    '    { "question": "Something worth thinking about", "answer": "Two or three sentences'
      + ' answering it from this lesson." }',
    '  ]',
    '}',
  ].join(NL)

  const rules = [
    `- termDetails: one per term, for exactly these: ${termList}. Use the term verbatim.`,
    '- Write for somebody meeting this subject for the first time. Assume no background.',
    '- Do not restate the one-line definition — say what it is, why it matters, and what',
    '  goes wrong without it.',
    '- questions: 3, the kind worth sitting with rather than recalling. Prefer "why" and',
    '  "what happens if" over "what is".',
    '- Every answer must come from this lesson, not from general knowledge.',
    '- No question whose answer is a single word.',
  ].join(NL)

  return [
    {
      role: 'system',
      content:
        'You are an expert teacher writing study material for a lesson. '
        + 'Return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `Course: "${courseTitle}"${NL}Lesson: "${lessonTitle}"${NL}${NL}`
        + `What the lesson explains:${NL}${context}${NL}${NL}`
        + `Write the study material in this shape:${NL}${shape}${NL}${NL}`
        + `Rules:${NL}${rules}`,
    },
  ]
}

function lessonQuizMessages(lessonTitle, explanationText) {
  return [
    {
      role: 'system',
      content:
        'You are a quiz writer for a beginner-friendly online academy. ' +
        'You must return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `Below is the EXACT lesson text a student just read. ` +
        `Write a quiz that tests ONLY what is stated in this lesson — nothing more.\n\n` +
        `LESSON TITLE: "${lessonTitle}"\n\n` +
        `LESSON TEXT:\n${explanationText}\n\n` +
        '--- END OF LESSON ---\n\n' +
        'Return this exact JSON structure:\n' +
        '{\n' +
        '  "questions": [\n' +
        '    {\n' +
        '      "id": "q1",\n' +
        '      "question": "Question text ending with ?",\n' +
        '      "options": ["Option A text", "Option B text", "Option C text", "Option D text"],\n' +
        '      "correctIndex": 1,\n' +
        '      "explanation": "The correct answer is \'Option B text\'. Brief reason why. Why the others are wrong."\n' +
        '    }\n' +
        '  ]\n' +
        '}\n\n' +
        'Rules:\n' +
        '- Write exactly 6 questions\n' +
        '- EVERY question must directly reference a specific concept, term, or example from the lesson text above\n' +
        '- Do NOT introduce concepts, syntax, or vocabulary that does not appear in the lesson text\n' +
        '- All 4 answer options must be plausible (no obviously wrong answers)\n' +
        '- CRITICAL: correctIndex is the 0-based position of the correct option in the options array (0=first, 1=second, 2=third, 3=fourth)\n' +
        '- CRITICAL: the explanation field MUST start with: The correct answer is \'<exact text of correct option>\'\n' +
        '- CRITICAL: the text in options[correctIndex] must exactly match what you write in the explanation\n' +
        '- question ids must be q1, q2, q3, ... in order',
    },
  ]
}

/** The depth sections, each trimmed to what it promised. An absent or malformed
 *  section becomes an empty array — the lesson renders without it rather than
 *  with a heading over nothing. */
function shapeDepth(raw) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '')
  const list = (v) => (Array.isArray(v) ? v : [])
  return {
    steps: list(raw?.steps)
      .map((s) => ({ title: text(s?.title), detail: text(s?.detail) }))
      .filter((s) => s.title || s.detail)
      .slice(0, 6),
    pitfalls: list(raw?.pitfalls)
      .map((p) => ({ mistake: text(p?.mistake), instead: text(p?.instead) }))
      .filter((p) => p.mistake)
      .slice(0, 4),
    checklist: list(raw?.checklist).map(text).filter(Boolean).slice(0, 6),
    takeaways: list(raw?.takeaways).map(text).filter(Boolean).slice(0, 3),
  }
}

/**
 * What the lesson prompt actually promised, as numbers.
 *
 * The prompt says "minimum 3 paragraphs", "exactly 2" examples and "5 to 10"
 * glossary terms. A local model agrees and then returns one paragraph and no
 * examples, and nothing here noticed — a check on `typeof explanation ===
 * "string"` passes a hundred-word lesson as readily as a thousand-word one.
 * These are the numbers the prompt already committed to; this is the code
 * finally holding it to them.
 */
const LESSON_MINIMUMS = { paragraphs: 3, examples: 2, glossary: 4 }

const PARAGRAPH_BREAK = new RegExp('\\n\\s*\\n')

const paragraphsIn = (text) =>
  String(text || '').split(PARAGRAPH_BREAK).map((p) => p.trim()).filter(Boolean).length

/** What is short, named. Empty when the lesson is the size it promised. */
function whatIsMissing(explanation, examples, glossary) {
  const missing = []
  const paras = paragraphsIn(explanation)
  if (paras < LESSON_MINIMUMS.paragraphs) {
    missing.push(`the explanation is only ${paras} paragraph${paras === 1 ? '' : 's'} — `
      + `it needs at least ${LESSON_MINIMUMS.paragraphs}, each teaching a distinct idea`)
  }
  const realExamples = examples.filter((e) => e.description || e.code).length
  if (realExamples < LESSON_MINIMUMS.examples) {
    missing.push(`there ${realExamples === 1 ? 'is' : 'are'} only ${realExamples} worked `
      + `example${realExamples === 1 ? '' : 's'} — it needs ${LESSON_MINIMUMS.examples}`)
  }
  const terms = Object.keys(glossary).length
  if (terms < LESSON_MINIMUMS.glossary) {
    missing.push(`the glossary has ${terms} term${terms === 1 ? '' : 's'} — `
      + `it needs at least ${LESSON_MINIMUMS.glossary} that appear in the explanation`)
  }
  return missing
}

/**
 * Ask again for only the parts that came back short.
 *
 * A focused second request rather than a retry of the whole thing: the first
 * answer is usually fine as far as it goes, regenerating it risks losing a good
 * explanation to get a longer one, and a narrower question fits the 4096 window
 * with room to answer properly.
 */
function lessonTopUpMessages(courseTitle, lessonTitle, explanation, missing) {
  const context = String(explanation || '').slice(0, 1400)
  const NL = '\n'

  const shape = [
    '{',
    '  "moreExplanation": "Additional paragraphs, separated by a blank line. Continue the'
      + ' lesson — do not repeat what is already written. Omit this field if the explanation'
      + ' was not short.",',
    '  "examples": [ { "description": "Scenario from the course topic, then what it shows" } ],',
    '  "glossary": [ { "term": "word from the explanation", "definition": "One plain sentence." } ]',
    '}',
  ].join(NL)

  const rules = [
    '- Do not repeat anything already written above — add to it.',
    "- Everything must use scenarios from this course's own subject.",
    '- Only include a field you were actually asked for.',
    '- glossary terms must appear word-for-word in the lesson text.',
  ].join(NL)

  return [
    {
      role: 'system',
      content:
        'You are an expert teacher completing a lesson that came back too short. '
        + 'Return ONLY a valid JSON object — no markdown, no code fences, no extra text.',
    },
    {
      role: 'user',
      content:
        `Course: "${courseTitle}"${NL}Lesson: "${lessonTitle}"${NL}${NL}`
        + `What has been written so far:${NL}${context}${NL}${NL}`
        + `This lesson is incomplete: ${missing.join('; ')}.${NL}${NL}`
        + `Supply ONLY the missing parts, in this shape:${NL}${shape}${NL}${NL}`
        + `Rules:${NL}${rules}`,
    },
  ]
}

/** The study material, trimmed to what it promised. A missing or malformed
 *  section becomes an empty list — the PDF renders without it rather than with
 *  a heading over nothing. */
function shapeStudy(raw) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '')
  const list = (v) => (Array.isArray(v) ? v : [])
  return {
    termDetails: list(raw?.termDetails)
      .map((t) => ({ term: text(t?.term), detail: text(t?.detail) }))
      .filter((t) => t.term && t.detail)
      .slice(0, 8),
    questions: list(raw?.questions)
      .map((q) => ({ question: text(q?.question), answer: text(q?.answer) }))
      .filter((q) => q.question && q.answer)
      .slice(0, 4),
  }
}

function shapeExamples(raw) {
  if (!Array.isArray(raw)) return []
  return raw.map((ex) => {
    if (typeof ex === 'string') return { description: ex, code: null, language: null }
    return {
      description: String(ex.description || ex.text || '').trim(),
      code: ex.code ? String(ex.code).trim() : null,
      language: ex.language ? String(ex.language).toLowerCase() : null,
    }
  })
}

function shapeQuestions(rawQuestions) {
  return rawQuestions.map((q, i) => {
    const shaped = {
      id: q.id || `q${i + 1}`,
      question: String(q.question || ''),
      options: Array.isArray(q.options) ? q.options.map(String) : [],
      correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
      explanation: String(q.explanation || ''),
    }
    // Verify correctIndex against explanation — AI often misaligns these.
    shaped.correctIndex = inferCorrectIndex(shaped)
    return shaped
  })
}

/**
 * The two optional halves — the practical one and the study one — on their own.
 *
 * ── Why this is a function and not two calls inline ─────────────────────────
 *
 * Because lessons written before these sections existed still need them. A
 * course generated three days before the feature has an explanation, examples,
 * a glossary and a passed quiz, and no `questions`, `steps` or `termDetails` —
 * not empty, absent. `generateLessonContent` cannot help it: the lesson view
 * only calls that when there is no explanation at all, and rebuilding the course
 * to gain a section throws away the quizzes somebody passed.
 *
 * So the two calls live here, and `generateLessonContent` uses this rather than
 * keeping its own copy. Two code paths writing the same fields is how the PDF
 * exports drifted, and the fix is the same: one place, used by both.
 *
 * Both halves are optional in the same way they are during generation. Failing
 * costs the sections and nothing else; the lesson stands as the lesson this app
 * produced before they existed.
 *
 * @param {string} courseTitle
 * @param {string} lessonTitle
 * @param {string} explanationText - the lesson as written
 * @param {string[]} terms - the glossary terms, so the deep dives cover the
 *   words the lesson chose to define rather than words a second model picked
 * @param {string} [goal]
 * @returns {Promise<object|null>} the fields to merge, or null if neither call
 *   produced anything — so a caller can say "nothing came back" rather than
 *   writing six empty arrays and calling it done.
 */
export async function generateLessonStudy(courseTitle, lessonTitle, explanationText, terms, goal) {
  let depth = { steps: [], pitfalls: [], checklist: [], takeaways: [] }
  try {
    const raw = await chatJson(
      lessonDepthMessages(courseTitle, lessonTitle, explanationText, goal),
      { temperature: 0.4, num_ctx: 8192 },
    )
    if (raw) depth = shapeDepth(raw)
  } catch { /* the lesson stands without its practical half */ }

  let study = { termDetails: [], questions: [] }
  try {
    const raw = await chatJson(
      lessonStudyMessages(courseTitle, lessonTitle, explanationText, terms || []),
      { temperature: 0.4, num_ctx: 8192 },
    )
    if (raw) study = shapeStudy(raw)
  } catch { /* the lesson stands without its study material */ }

  const patch = { ...depth, ...study }
  const anything = Object.values(patch).some((v) => Array.isArray(v) && v.length > 0)
  return anything ? patch : null
}

/**
 * Generate full content for one lesson using two sequential LLM calls:
 * 1. Lesson body (explanation, examples, recap)
 * 2. Quiz grounded in the actual explanation text
 *
 * @param {string} courseTitle
 * @param {string} lessonTitle
 * @param {string[]} objectives
 * @param {number} lessonIndex
 * @param {number} totalLessons
 * @param {string} [goal] - Learner's stated goal from course creation
 * @param {object} [source] - Markdown document the course was built from, if any
 * Returns the content patch object (fields to merge into the lesson) or null on failure.
 */
export async function generateLessonContent(courseTitle, lessonTitle, objectives, lessonIndex, totalLessons, goal, source) {
  try {
    // ── Step 1: generate teaching content ──────────────────────────────────────
    const body = await chatJson(
      lessonBodyMessages(courseTitle, lessonTitle, objectives || [], lessonIndex, totalLessons, goal, source),
      { temperature: 0.4, num_ctx: 8192 },
    )
    if (!body || typeof body.explanation !== 'string') return null

    const explanation = String(body.explanation).trim()
    const examples    = shapeExamples(body.examples)
    const recap       = String(body.recap || '').trim()

    // Build a lowercase-keyed lookup: { "variable": "A named container..." }
    const glossary = {}
    if (Array.isArray(body.glossary)) {
      for (const entry of body.glossary) {
        if (entry?.term && entry?.definition) {
          glossary[String(entry.term).toLowerCase()] = String(entry.definition).trim()
        }
      }
    }

    // ── Step 1b: hold the model to what the prompt asked for ──────────────────
    //
    // Everything below used to be accepted as-is, which is how lessons of one
    // paragraph with no examples reached the page under a prompt demanding
    // three and two. One top-up attempt, then whatever it produced — a short
    // lesson still beats no lesson, and a loop here would hang on a model
    // that simply will not comply.
    let fullExplanation = explanation
    let fullExamples = examples
    const missing = whatIsMissing(explanation, examples, glossary)
    if (missing.length > 0) {
      try {
        const extra = await chatJson(
          lessonTopUpMessages(courseTitle, lessonTitle, explanation, missing),
          { temperature: 0.4, num_ctx: 8192 },
        )
        const more = String(extra?.moreExplanation || '').trim()
        // The opening of the new text is checked against what is already there,
        // because a model asked to continue will sometimes restate the lesson
        // from the top — and appending that would print it twice.
        if (more && !explanation.includes(more.slice(0, 60))) {
          fullExplanation = [explanation, more].join('\n\n')
        }
        const extraExamples = shapeExamples(extra?.examples)
          .filter((e) => e.description || e.code)
        if (extraExamples.length > 0) {
          const seen = new Set(fullExamples.map((e) => e.description))
          fullExamples = [...fullExamples, ...extraExamples.filter((e) => !seen.has(e.description))]
        }
        if (Array.isArray(extra?.glossary)) {
          for (const entry of extra.glossary) {
            if (entry?.term && entry?.definition) {
              const key = String(entry.term).toLowerCase()
              if (!glossary[key]) glossary[key] = String(entry.definition).trim()
            }
          }
        }
      } catch { /* the lesson stands at whatever length it reached */ }
    }

    // ── Step 2: the practical and study halves, in their own calls ────────────
    //
    // Both optional, both failing quietly: a lesson without them is the lesson
    // this app produced before they existed, which is still a lesson. Losing
    // the whole thing over the optional half would be worse.
    //
    // The same function the lesson view calls to fill these in on a lesson
    // written before they existed, so the two paths cannot write different
    // fields.
    const extra = await generateLessonStudy(
      courseTitle, lessonTitle, fullExplanation, Object.keys(glossary), goal,
    ) ?? {}

    // ── Step 3: generate quiz grounded in the actual explanation text ──────────
    const quizRaw = await chatJson(
      lessonQuizMessages(lessonTitle, fullExplanation),
      { temperature: 0.3, num_ctx: 8192 },
    )
    if (!quizRaw || !Array.isArray(quizRaw.questions) || quizRaw.questions.length < 4) return null

    return {
      explanation: fullExplanation,
      examples: fullExamples,
      recap,
      glossary,
      termDetails: extra.termDetails ?? [],
      questions: extra.questions ?? [],
      steps: extra.steps ?? [],
      pitfalls: extra.pitfalls ?? [],
      checklist: extra.checklist ?? [],
      takeaways: extra.takeaways ?? [],
      quiz: {
        passingScore: 70,
        questions: shapeQuestions(quizRaw.questions),
      },
    }
  } catch {
    return null
  }
}

// Exposed for tests. These decide whether a lesson is thorough enough to keep,
// which is worth pinning — the failure they guard against is silent.
export const __testing = { whatIsMissing, paragraphsIn, LESSON_MINIMUMS }
