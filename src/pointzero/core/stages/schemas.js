// src/pointzero/core/stages/schemas.js — the answer's shape for the stages
// that ask for one object, sent as Ollama's structured output (callModel).
// Each mirrors the shape its prompt asks for (core/prompts.js), so the
// stored stage output keeps the shape the parsers and views already know.
//
// Stages 2–4 answer with a top-level array and stage 5 with a large scorecard;
// they are asked as before and checked by their own parser, with the same one
// repair attempt.

const str = { type: 'string' }
const strList = { type: 'array', items: str }

export const STAGE_SCHEMAS = {
  stage1: {
    type: 'object',
    required: ['who', 'what', 'when', 'where', 'whyHow', 'evidence'],
    properties: {
      who: { type: 'object', required: ['primary', 'adjacent'], properties: { primary: str, adjacent: strList } },
      what: str,
      when: str,
      where: str,
      whyHow: { type: 'object', required: ['rootCause', 'fiveWhys'], properties: { rootCause: str, fiveWhys: strList } },
      evidence: {
        type: 'array',
        items: { type: 'object', required: ['claim'], properties: { claim: str, source: str } },
      },
      // The numbered project files it draws on, F1, F2 (user, 2026-12-10); optional.
      files: strList,
    },
  },
  stage6: {
    type: 'object',
    required: ['conceptTitle', 'shortSummary', 'next30Days', 'assumptions', 'wedge'],
    properties: {
      conceptTitle: { type: 'string', minLength: 1 },
      shortSummary: str,
      // For leadership (user, 2026-12-05); optional, so older reports still pass.
      executiveSummary: str,
      businessImpact: str,
      recommendation: str,
      decisionNeeded: str,
      keyRisks: strList,
      next30Days: { type: 'array', items: str, minItems: 1 },
      assumptions: strList,
      wedge: str,
    },
  },
}
