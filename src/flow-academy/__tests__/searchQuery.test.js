// src/flow-academy/__tests__/searchQuery.test.js
//
// What gets typed into a search box on a lesson's behalf.
//
// The failure this covers: both the YouTube link and the reading list built
// their query as `lesson.title + course.topic`, and a topic is whatever
// somebody typed into "What would you like to learn?". One real course carried
// an entire workshop plan — markdown tables, <br> tags, two thousand characters
// — so both were searching for a document. Nothing matches a document, so the
// reading list came back empty and read as a subject with no coverage.

import { describe, it, expect } from 'vitest'
import { lessonSearchQuery, searchable } from '../searchQuery.js'

const PASTED_TOPIC = `Help me strategize the workshop for a provider-data (PDA) quality and
audit platform that helps BCBSA and participating health plans validate provider information.

| Phase | Session | Primary purpose |
| :--- | :--- | :--- |
| **Preparation** | **Workout 1**<br>Remote<br>1.5 hrs. | Business process walkthrough |`

describe('making text searchable', () => {
  it('leaves a short plain phrase alone', () => {
    expect(searchable('Audit cycles in provider data')).toBe('Audit cycles in provider data')
  })

  it('strips the markup a pasted document carries', () => {
    const out = searchable(PASTED_TOPIC, 200)
    for (const noise of ['**', '<br>', '|', ':---']) expect(out).not.toContain(noise)
  })

  it('collapses every kind of break into one space', () => {
    expect(searchable('a\n\nb\t c')).toBe('a b c')
  })

  it('caps the length, because a long query matches nothing', () => {
    expect(searchable(PASTED_TOPIC, 90).length).toBeLessThanOrEqual(90)
  })

  it('cuts on a word boundary', () => {
    const out = searchable(PASTED_TOPIC, 60)
    expect(out.endsWith(' ')).toBe(false)
    expect(PASTED_TOPIC.replace(/\s+/g, ' ')).toContain(out.split(' ').pop())
  })

  it('gives back nothing for nothing', () => {
    expect(searchable('')).toBe('')
    expect(searchable(null)).toBe('')
    expect(searchable(undefined)).toBe('')
  })
})

describe('the query for a lesson', () => {
  const lesson = { title: 'Understanding the PDA Quality Audit Platform' }

  // The title is the short, searchable version of the topic, generated at
  // course creation. It was there all along; the query was just using the
  // wrong field.
  it('uses the course title rather than the pasted topic', () => {
    const q = lessonSearchQuery(lesson, {
      title: 'Interactive Workshop Planning for PDA Quality Audit Platform',
      topic: PASTED_TOPIC,
    })
    expect(q).not.toContain('|')
    expect(q).not.toContain('<br>')
    expect(q.length).toBeLessThan(200)
    expect(q).toMatch(/PDA Quality Audit Platform/)
  })

  it('stays short enough for a search engine to answer', () => {
    const q = lessonSearchQuery(lesson, { title: 'A course', topic: PASTED_TOPIC })
    expect(q.split(/\s+/).length).toBeLessThanOrEqual(25)
  })

  it('falls back to the topic when there is no title, and trims it', () => {
    const q = lessonSearchQuery(lesson, { topic: PASTED_TOPIC })
    expect(q).toContain('Understanding the PDA Quality Audit Platform')
    expect(q).not.toContain('|')
    expect(q.length).toBeLessThan(200)
  })

  // Repeating the lesson title inside the course title narrows the search for
  // no gain.
  it('does not say the same thing twice', () => {
    const q = lessonSearchQuery(
      { title: 'Audit cycles' },
      { title: 'Audit cycles for provider data' },
    )
    expect(q).toBe('Audit cycles for provider data')
  })

  it('survives a lesson or course with nothing in it', () => {
    expect(lessonSearchQuery({ title: 'Just the lesson' }, {})).toBe('Just the lesson')
    expect(lessonSearchQuery({}, { title: 'Just the course' })).toBe('Just the course')
    expect(lessonSearchQuery({}, {})).toBe('')
    expect(lessonSearchQuery(null, null)).toBe('')
  })
})
