// The two-column Answers in Define (user, 2026-12-03): one block per question.
import { describe, it, expect } from 'vitest'
import { questionBlocks } from '../answerBlocks.js'

describe('questionBlocks', () => {
  it('splits at each question, keeping each answer with its question', () => {
    const text = 'Q1: **Why?**\n\nBecause.\n\n- a\n\nAnswer 1: yes\n\nQ2: **How?**\nLike this.\n**Q3.** Last\nok'
    expect(questionBlocks(text)).toEqual(['Q1: **Why?**\n\nBecause.\n\n- a\n\nAnswer 1: yes', 'Q2: **How?**\nLike this.', '**Q3.** Last\nok'])
  })
  it('keeps text without question markers as one block, and text before the first question with nothing lost', () => {
    expect(questionBlocks('Just a paragraph.\nAnd another.')).toEqual(['Just a paragraph.\nAnd another.'])
    expect(questionBlocks('Intro\nQuestion 1: a\nb')).toEqual(['Intro', 'Question 1: a\nb'])
    expect(questionBlocks('')).toEqual([])
  })
})
