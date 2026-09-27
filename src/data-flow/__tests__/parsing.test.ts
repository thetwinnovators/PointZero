// src/data-flow/__tests__/parsing.test.ts
//
// The parser tests are mostly about the shapes that break a naive split, since
// those are the ones that corrupt data quietly: the row count stays right, the
// columns shift, and the damage arrives downstream looking like data.

import { describe, it, expect } from 'vitest'
import { parseDelimited, detectDelimiter } from '../data/parseDelimited.js'
import { inferField, inferFields, toNumber, toDate } from '../data/inferFieldTypes.js'

describe('finding the delimiter', () => {
  it.each([
    ['a,b,c\n1,2,3', ','],
    ['a\tb\tc\n1\t2\t3', '\t'],
    ['a;b;c\n1;2;3', ';'],
  ])('reads %j as %j', (text, expected) => {
    expect(detectDelimiter(text)).toBe(expected)
  })

  // A text column full of commas beats a real tab delimiter on raw count, so
  // consistency across lines decides rather than frequency.
  it('is not fooled by commas inside a tab-delimited text column', () => {
    const text = 'name\tnote\nAcme\tone, two, three\nBeta\tfour, five, six'
    expect(detectDelimiter(text)).toBe('\t')
  })
})

describe('parsing a delimited file', () => {
  it('keeps a comma that lives inside a quoted field', () => {
    const t = parseDelimited('name,city\n"Acme, Inc.",Leeds')
    expect(t.rows[0]).toEqual(['Acme, Inc.', 'Leeds'])
  })

  it('reads a doubled quote as one quote', () => {
    const t = parseDelimited('name\n"He said ""hello"""')
    expect(t.rows[0]![0]).toBe('He said "hello"')
  })

  // The case a line-by-line parser cannot survive at all.
  it('keeps a newline that lives inside a quoted field', () => {
    const t = parseDelimited('name,note\n"Acme","line one\nline two"\n"Beta","x"')
    expect(t.rows).toHaveLength(2)
    expect(t.rows[0]![1]).toBe('line one\nline two')
  })

  it('records a ragged row rather than dropping or padding it', () => {
    const t = parseDelimited('a,b,c\n1,2,3\n4,5')
    expect(t.rows).toHaveLength(2)
    expect(t.raggedRows).toEqual([1])
  })

  it('does not invent a record from a trailing newline', () => {
    expect(parseDelimited('a,b\n1,2\n').rows).toHaveLength(1)
  })

  it('returns nothing for an empty input rather than throwing', () => {
    expect(parseDelimited('')).toEqual({ headers: [], rows: [], delimiter: ',', raggedRows: [] })
  })
})

describe('reading a number out of a string', () => {
  it.each([
    ['1234', 1234],
    ['1,234', 1234],
    ['$12,400', 12400],
    ['£99.50', 99.5],
    ['45%', 45],
    ['-12', -12],
    ['(1,234)', -1234],
  ])('%s becomes %s', (raw, expected) => {
    expect(toNumber(raw)).toBe(expected)
  })

  // Null rather than NaN, so nothing downstream has to guard against a number
  // that is not a number.
  it.each(['', '   ', 'n/a', 'abc', '12abc'])('%j becomes null', (raw) => {
    expect(toNumber(raw)).toBeNull()
  })
})

describe('reading a date', () => {
  it('reads the formats a spreadsheet produces', () => {
    expect(toDate('2026-01-15')).toBeInstanceOf(Date)
    expect(toDate('Jan 2026')).toBeInstanceOf(Date)
  })

  // `new Date('1')` is a valid date in JavaScript and is never what was meant.
  it.each(['1', '2026', '42', 'hello'])('refuses %j', (raw) => {
    expect(toDate(raw)).toBeNull()
  })
})

describe('working out what a column is', () => {
  const f = (name: string, values: string[]) => inferField(name, values, values.length)

  it('calls money a currency measure', () => {
    const got = f('Revenue', ['$1,200', '$980', '$14,000'])
    expect(got.type).toBe('currency')
    expect(got.role).toBe('measure')
  })

  it('calls a percentage a measure', () => {
    expect(f('Growth', ['12%', '4%', '18%']).type).toBe('percentage')
  })

  it('calls a date column time', () => {
    expect(f('Month', ['2026-01-01', '2026-02-01', '2026-03-01']).role).toBe('time')
  })

  it('calls a small set of repeating values a category', () => {
    const got = f('Region', ['North', 'South', 'North', 'South', 'North', 'South'])
    expect(got.type).toBe('category')
    expect(got.role).toBe('category')
  })

  // The expensive mistake: an order number summed as revenue.
  it('calls a mostly-unique integer column an identifier, not a measure', () => {
    const got = f('Order', ['1001', '1002', '1003', '1004', '1005', '1006', '1007', '1008'])
    expect(got.type).toBe('identifier')
    expect(got.role).toBe('identifier')
  })

  it('trusts the name when it says id, whatever the values look like', () => {
    expect(f('customer_id', ['7', '7', '8', '9']).role).toBe('identifier')
  })

  // The opposite mistake, and just as wrong: money is usually all different, so
  // uniqueness alone must not stop a quantity being summed.
  it('keeps a quantity a measure even when every value is unique', () => {
    const amounts = ['1001', '1002', '1003', '1004', '1005', '1006', '1007', '1008']
    expect(f('invoice_amount', amounts).role).toBe('measure')
    expect(f('Revenue', amounts).role).toBe('measure')
    expect(f('units', amounts).role).toBe('measure')
  })

  it('still calls it an identifier when the name says so and a quantity word follows', () => {
    expect(f('price_id', ['1001', '1002', '1003', '1004']).role).toBe('identifier')
  })

  it('reads account_balance as money rather than an account number', () => {
    const v = ['1001', '1002', '1003', '1004', '1005', '1006', '1007', '1008']
    expect(f('account_balance', v).role).toBe('measure')
    expect(f('account_number', v).role).toBe('identifier')
  })

  it('does not let one stray value demote a measure', () => {
    const got = f('Revenue', ['100', '200', '300', '400', '500', '600', '700', '800', '900', 'n/a'])
    expect(got.role).toBe('measure')
  })

  it('records that a column had blanks', () => {
    expect(f('Notes', ['a', '', 'c']).nullable).toBe(true)
  })

  it('says a system guess was a system guess', () => {
    expect(f('Anything', ['x']).inferredBy).toBe('system')
  })

  it('survives a column with nothing in it', () => {
    const got = f('Empty', ['', '', ''])
    expect(got.role).toBe('unknown')
    expect(got.type).toBe('string')
  })
})

describe('a whole table', () => {
  it('reads a realistic sheet end to end', () => {
    const t = parseDelimited([
      'Order,Date,Region,Product,Revenue,Growth',
      '1001,2026-01-15,North,"Pro, annual",$12400,12%',
      '1002,2026-02-15,South,Starter,$980,4%',
      '1003,2026-03-15,North,Starter,$1450,18%',
    ].join('\n'))
    const fields = inferFields(t.headers, t.rows)
    const byName = Object.fromEntries(fields.map((x) => [x.name, x]))

    expect(t.rows).toHaveLength(3)
    expect(t.rows[0]![3]).toBe('Pro, annual')
    expect(byName.Order!.role).toBe('identifier')
    expect(byName.Date!.role).toBe('time')
    expect(byName.Region!.role).toBe('category')
    expect(byName.Revenue!.type).toBe('currency')
    expect(byName.Growth!.type).toBe('percentage')
  })
})
