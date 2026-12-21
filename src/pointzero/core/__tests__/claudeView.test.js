import { describe, it, expect } from 'vitest'
import { peopleOf, maskerFor, claudeView, previewSections } from '../claudeView.js'
import { newReviewItem } from '../review.js'

const base = () => ({
  id: 'p1', projectMode: 'client_discovery',
  anonymize: { enabled: true, alias: 'HamCom' },
  clientProfile: { clientName: 'Harlan & Cole', stakeholders: 'Jane Doe, Operations director; Ravi Patel (sponsor), store managers, Tom Reyes', problemYours: "Harlan & Cole ships late. Jane says Harlan & Cole's planners are stretched." },
  hypotheses: [{ id: 'h1', text: 'Call Jane Doe on +44 161 555 0100 or jane.doe@harlan.example', status: 'assumed' }],
  conflicts: [{ id: 'c1', kind: 'hypothesis', key: 'h1', about: 'Plant count', state: 'open', sides: [{ label: 'Brief', value: 'Three plants' }, { label: 'Doc', value: 'Four plants', quote: 'We run four plants', file: '02_Request_for_Service.docx' }] }],
  notes: 'From "02_Request_for_Service.docx", chosen over a conflicting figure. A client document says otherwise: "We run four plants" (02_Request_for_Service.docx). Revenue 1,270,578 in 2024-2026.',
})
const files = [{ id: 'f1', name: '02_Request_for_Service.docx', notes: 'RAW NOTES' }, { id: 'f2', name: 'plants.xlsx' }]
const members = [{ id: 'a', name: 'Kel A.', role: 'edit' }]

describe('peopleOf', () => {
  it('pairs names with roles and leaves roles alone', () => {
    expect(peopleOf(base(), members)).toEqual([
      { name: 'Jane Doe', role: 'Operations director' },
      { name: 'Ravi Patel', role: 'sponsor' },
      { name: 'Tom Reyes', role: null },
      { name: 'Mat K.', role: null },
      { name: 'Kel A.', role: null },
    ])
  })
  it('finds no one in a line of roles only', () => {
    const item = { clientProfile: { stakeholders: 'Operations director (sponsor), store managers, pharmacists' } }
    expect(peopleOf(item).filter((p) => p.name !== 'Mat K.')).toEqual([])
  })
})

describe('maskerFor', () => {
  const m = () => maskerFor(base(), { files, members })
  it('masks the client name, people, first names and possessives', () => {
    expect(m().mask("Harlan & Cole ships late. Jane says Harlan & Cole's planners are stretched."))
      .toBe("HamCom ships late. The Operations director says HamCom's planners are stretched.")
    expect(m().mask("Kel A.'s note for Tom Reyes")).toBe("Person 3's note for Person 1")
  })
  it('masks emails and phones but not money or year ranges', () => {
    expect(m().mask('Call +44 161 555 0100, (614) 555-0142 or jane.doe@harlan.example'))
      .toBe('Call [phone], [phone] or [email]')
    expect(m().mask('Revenue 1,270,578 in 2024-2026, 81% on time')).toBe('Revenue 1,270,578 in 2024-2026, 81% on time')
  })
  it('turns file names and file quotes into labels', () => {
    expect(m().mask('From "02_Request_for_Service.docx", chosen over a conflicting figure'))
      .toBe('From "File 1", chosen over a conflicting figure')
    expect(m().mask('A client document says otherwise: "We run four plants" (02_Request_for_Service.docx)'))
      .toBe('A client document says otherwise: a quote from File 1')
    expect(m().files).toEqual([{ id: 'f1', label: 'File 1', type: 'DOCX' }, { id: 'f2', label: 'File 2', type: 'XLSX' }])
  })
  it('marks masked parts in segments', () => {
    expect(m().segments('Harlan & Cole and Kel A.')).toEqual([
      { text: 'HamCom', masked: true }, { text: ' and ', masked: false }, { text: 'Person 3', masked: true },
    ])
  })
  it('uses "the client" when the alias is empty, and copes with no client name', () => {
    const blank = { ...base(), anonymize: { enabled: true, alias: '' } }
    expect(maskerFor(blank).mask('Harlan & Cole ships late')).toBe('The client ships late')
    const noName = { ...base(), clientProfile: { stakeholders: '' } }
    const k = maskerFor(noName)
    expect(k.mask('Nothing to hide')).toBe('Nothing to hide')
    expect(k.counts().client).toBe(0)
  })
})

describe('maskerFor edge cases', () => {
  const m = () => maskerFor(base(), { files, members })
  it('masks a name at the end of a sentence and keeps the full stop before the next one', () => {
    expect(m().mask('Ask Tom Reyes.')).toBe('Ask Person 1.')
    expect(m().mask('Ask Kel A. Then call Jane.')).toBe('Ask Person 3. Then call the Operations director.')
  })
  it('leaves a longer word that starts with a first name alone', () => {
    expect(m().mask('Janet and Tomas met Ravindra')).toBe('Janet and Tomas met Ravindra')
  })
  it('masks a full name in any case, and a lone first name as written or in capitals', () => {
    expect(m().mask('tom reyes and JANE')).toBe('Person 1 and the Operations director')
  })
  it('gives the same result on repeated calls and counts every email', () => {
    const k = m()
    expect(k.mask('a@b.example')).toBe('[email]')
    expect(k.mask('a@b.example')).toBe('[email]')
    expect(k.counts()).toMatchObject({ emails: 2, phones: 0, client: 0, people: 5, files: 2 })
  })
  it('tidies a name written with extra spaces', () => {
    const k = maskerFor({ clientProfile: { stakeholders: 'Tom  Reyes' } })
    expect(k.people[0]).toEqual({ name: 'Tom Reyes', label: 'Person 1' })
    expect(k.mask('Tom  Reyes and Tom Reyes')).toBe('Person 1 and Person 1')
  })
  it('copes with an empty stakeholders line and no files', () => {
    const k = maskerFor({ clientProfile: { stakeholders: '  ;, ,\n' } })
    expect(k.people).toEqual([{ name: 'Mat K.', label: 'Person 1' }])
    expect(k.files).toEqual([])
    expect(k.mask('Plain text')).toBe('Plain text')
  })
  it('labels a file with no extension, and does not mask an ordinary word that a file stem matches', () => {
    const k = maskerFor(base(), { files: [{ id: 'x', name: 'Board_pack_v2' }, { id: 'y', name: 'plants.xlsx' }] })
    expect(k.files).toEqual([{ id: 'x', label: 'File 1', type: 'FILE' }, { id: 'y', label: 'File 2', type: 'XLSX' }])
    expect(k.mask('See Board_pack_v2 and plants.xlsx about three plants')).toBe('See File 1 and File 2 about three plants')
  })
  it('masks a file name that holds the client name', () => {
    const k = maskerFor(base(), { files: [{ id: 'x', name: 'Harlan & Cole brief.pdf' }] })
    expect(k.mask('Read Harlan & Cole brief.pdf first')).toBe('Read File 1 first')
  })
  it('does not break an email that holds a person or client name', () => {
    const item = { ...base(), clientProfile: { ...base().clientProfile, clientName: 'Harlan' } }
    expect(maskerFor(item).mask('Write to Jane.Doe@harlan.example today')).toBe('Write to [email] today')
  })
  it('does not treat a short number with a plus as a phone', () => {
    expect(m().mask('Up +15 points on 2026-12-20')).toBe('Up +15 points on 2026-12-20')
  })
})

describe('fix round 1', () => {
  const withLine = (sh) => ({ anonymize: { enabled: true, alias: 'HamCom' }, clientProfile: { clientName: 'Harlan & Cole', stakeholders: sh } })
  it('drops a role that holds an email, a phone, the client name or another name', () => {
    for (const sh of ['Jane Doe (jane.doe@harlan.example)', 'Jane Doe, Harlan & Cole COO', 'Jane Doe, 0161 555 0100', 'Jane Doe (reports to Ravi Patel), Ravi Patel']) {
      const k = maskerFor(withLine(sh))
      expect(k.mask('Ask Jane Doe today')).toBe('Ask Person 1 today')
      expect(JSON.stringify(k.people)).not.toMatch(/jane\.doe@|Harlan|0161|reports to/)
    }
  })
  it('finds names with accents, inner capitals and apostrophes', () => {
    const item = withLine("José García, Head of IT; Ravi McDonald; Sinéad O'Brien; Anne Smith-Jones")
    expect(peopleOf(item).map((p) => p.name)).toEqual(['José García', 'Ravi McDonald', "Sinéad O'Brien", 'Anne Smith-Jones', 'Mat K.'])
    expect(maskerFor(item).mask("José García and Ravi McDonald met Sinéad O'Brien; García said so")).toBe('The Head of IT and Person 1 met Person 2; the Head of IT said so')
    expect(maskerFor(withLine('Ana Lopez')).mask('Anaïs met Ana')).toBe('Anaïs met Person 1')
  })
  it('masks a known quote written after its file name, and its shortened copy', () => {
    const long = 'We run four plants across the north-west, and each one ships to every store in the region twice a week on fixed routes.'
    const item = { ...base(), conflicts: [{ id: 'c1', kind: 'fact', key: 'size', about: 'Size', state: 'open', sides: [{ label: 'Brief', value: 'Three' }, { label: '02_Request_for_Service.docx', file: '02_Request_for_Service.docx', value: 'Four', quote: long }] }] }
    const k = maskerFor(item, { files })
    expect(k.mask(`Two sources disagree. 02_Request_for_Service.docx: "${long.slice(0, 109)}…"; Brief: "Three"`)).toBe('Two sources disagree. A quote from File 1; Brief: "Three"')
    expect(k.mask(`They said ${long} in March`)).toBe('They said a quote from File 1 in March')
    expect(k.mask('Notes: plants.xlsx: "Any words at all"')).toBe('Notes: a quote from File 2')
  })
  it('masks a file that is no longer in the list, its quote and the side label', () => {
    const item = { ...base(), conflicts: [{ id: 'c', kind: 'fact', key: 'size', about: 'Size', state: 'open', sides: [{ label: 'Brief', value: 'Three' }, { label: 'old_minutes.pdf', file: 'old_minutes.pdf', value: 'Four', quote: 'We run four plants' }] }], notes: 'A client document says otherwise: "We run four plants" (old_minutes.pdf)' }
    const v = claudeView(item, { files })
    expect(v.project.conflicts[0].sides[1]).toEqual({ label: 'a client file', file: 'a client file', value: 'a quote from a client file' })
    expect(v.project.notes).toBe('A client document says otherwise: a quote from a client file')
    expect(JSON.stringify(v)).not.toMatch(/old_minutes|We run four plants/)
  })
})

describe('fix round 2', () => {
  const twoFiles = [{ id: 'f1', name: 'brief_a.docx' }, { id: 'f2', name: 'brief_b.pdf' }]
  const project = (size, conflicts) => ({
    anonymize: { enabled: true, alias: 'HamCom' },
    clientProfile: { clientName: 'Harlan & Cole', size, stakeholders: 'Tom Reyes' },
    hypotheses: [{ id: 'h1', text: `With ${size} the rota is tight`, status: 'assumed' }],
    conflicts,
  })
  it('keeps intake facts readable when a source conflict holds them as a value', () => {
    const size = '14 stores, about 220 staff'
    const v = claudeView(project(size, [{ id: 'c', kind: 'source', key: 'k', about: 'Staff', state: 'open', sides: [{ label: 'This project: brief_a.docx', file: 'brief_a.docx', value: size }, { label: 'Other, checked', value: '400 staff', quote: '400 staff' }] }]), { files: twoFiles })
    expect(v.project.clientProfile.size).toBe(size)
    expect(v.project.hypotheses[0].text).toBe(`With ${size} the rota is tight`)
    expect(previewSections(v)[0].lines).toContain(`Size: ${size}`)
    expect(v.project.conflicts[0].sides[0]).toMatchObject({ value: 'a quote from File 1', file: 'File 1', label: 'File 1' })
  })
  it('keeps the intake fact readable after a fact conflict is resolved to the document side', () => {
    const size = 'Four plants and 1,100 staff'
    const v = claudeView(project(size, [{ id: 'c', kind: 'fact', key: 'size', about: 'Size', state: 'resolved', sides: [
      { label: 'brief_a.docx', file: 'brief_a.docx', value: 'Three plants and 900 staff', quote: 'We have three plants and 900 staff.' },
      { label: 'brief_b.pdf', file: 'brief_b.pdf', value: size, quote: 'Today we run four plants and 1,100 staff.' },
    ] }]), { files: twoFiles })
    expect(v.project.clientProfile.size).toBe(size)
    expect(v.project.hypotheses[0].text).toBe(`With ${size} the rota is tight`)
    expect(JSON.stringify(v)).not.toMatch(/We have three plants|Today we run four plants/)
  })
  it('still masks a hypothesis document quote everywhere', () => {
    const quote = 'We ship every order within two working days'
    const item = { ...project('14 stores', [{ id: 'c', kind: 'hypothesis', key: 'h1', about: 'Lead time', state: 'open', sides: [{ label: 'Why it is Assumed', value: 'Orders ship late' }, { label: 'brief_a.docx', file: 'brief_a.docx', value: quote, quote }] }]), notes: `The brief says ${quote}.` }
    const v = claudeView(item, { files: twoFiles })
    expect(v.project.notes).toBe('The brief says a quote from File 1.')
    expect(JSON.stringify(v)).not.toContain(quote)
  })
})

describe('claudeView', () => {
  it('leaves the stored project unchanged', () => {
    const item = base(); const before = structuredClone(item)
    claudeView(item, { files, members })
    expect(item).toEqual(before)
  })
  it('holds no raw file text, notes, quotes or real names', () => {
    const v = claudeView(base(), { files, members, activities: [{ title: 'Highlighted text', body: '“Jane Doe at Harlan & Cole”', who: 'Kel A.' }] })
    const all = JSON.stringify(v)
    for (const s of ['RAW NOTES', 'We run four plants', '02_Request_for_Service', 'Harlan', 'Jane', 'Doe', 'Kel A.', 'jane.doe@', '555 0100']) expect(all).not.toContain(s)
    expect(v.files).toEqual([{ label: 'File 1', type: 'DOCX' }, { label: 'File 2', type: 'XLSX' }])
    expect(v.project.conflicts[0].sides[1]).toMatchObject({ value: 'a quote from File 1', file: 'File 1' })
    expect(v.project.conflicts[0].sides[1].quote).toBeUndefined()
    expect(v.counts).toMatchObject({ client: 1, emails: 1, phones: 1, files: 2 })
  })
  it('gives preview sections with Define first', () => {
    const s = previewSections(claudeView(base(), { files, members }))
    expect(s[0].label).toBe('Define')
    expect(s.map((x) => x.label)).toContain('Hypotheses & validation plan')
    expect(s.flatMap((x) => x.lines).join(' ')).not.toContain('Harlan')
  })
  it('labels a conflict side whose file is not in the list without naming it', () => {
    const item = base(); item.conflicts[0].sides[1].file = 'secret_minutes.pdf'
    const v = claudeView(item, { files, members })
    expect(v.project.conflicts[0].sides[1]).toMatchObject({ value: 'a quote from a client file', file: 'a client file' })
    expect(JSON.stringify(v)).not.toContain('secret_minutes')
  })
  it('masks comments and lists sections in order, leaving out empty ones', () => {
    const item = { ...base(), stakeholders: [{ id: 's1', text: 'Store managers' }], comments: [{ id: 't1', at: '2026-12-20', messages: [{ id: 'm1', by: 'Kel A.', text: 'Ask Jane Doe' }] }] }
    const v = claudeView(item, { files, members, activities: [{ title: 'Edited', body: '', who: 'Kel A.' }] })
    expect(v.comments[0].messages[0]).toMatchObject({ by: 'Person 3', text: 'Ask the Operations director' })
    const s = previewSections(v)
    expect(s.map((x) => x.label)).toEqual(['Define', 'Stakeholders', 'Hypotheses & validation plan', 'Conflicts', 'Comments and activities'])
    expect(s[0].lines.some((l) => l.startsWith('Client name'))).toBe(false)
    expect(s[3].lines).toEqual(['Plant count', 'Three plants', 'a quote from File 1'])
  })
})

describe('fix wave: file notes, file names and links', () => {
  // As AttachmentsPanel.jsx saves .0's notes on a file (newReviewItem + addReviewItems).
  const notesOn = (id, name, text) => newReviewItem({
    id: `rv_file_${id}`, group: 'content', kind: 'attachment-summary', target: `file:${id}`, title: `.0's notes on “${name}”`, text,
    what: '.0 read the whole file and wrote these notes.', why: 'Check them.', alternatives: 'Read the file again.',
    sources: [{ name, passages: 4 }], anchor: 'define.files.open', entity: id, risk: 'low',
  })
  const NOTES = '- The plant lead, Marcus, said "we lose forty orders a week to late picks"'

  it("leaves .0's notes on a file out of the view, and the stored project unchanged", () => {
    const item = { ...base(), reviewItems: [
      notesOn('f1', '02_Request_for_Service.docx', NOTES),
      { ...notesOn('f2', 'plants.xlsx', '- Plant 3 runs a night shift'), state: 'edited', correction: '- Plant 3 runs a night shift (edited)' },
      newReviewItem({ id: 'rv_other', group: 'content', kind: 'hypothesis', target: 'file:f2', title: 'Odd one', text: 'Any text from plants.xlsx' }),
      newReviewItem({ id: 'rv_h', group: 'content', kind: 'hypothesis', target: 'validate', entity: 'h1', title: 'Check with Jane Doe', text: 'A hypothesis to review' }),
    ] }
    const before = structuredClone(item)
    const v = claudeView(item, { files, members })
    expect(v.project.reviewItems.map((r) => r.id)).toEqual(['rv_h'])
    expect(v.project.reviewItems[0].title).toBe('Check with the Operations director')
    expect(JSON.stringify(v)).not.toMatch(/Marcus|forty orders|late picks|night shift|rv_file_|Any text from/)
    expect(item).toEqual(before)
  })

  it('masks file names the project quotes when the file list is empty or stale', () => {
    const item = {
      ...base(), conflicts: [], notes: 'Per "Q3 pricing.pptx" prices rose. They said "we ship late".',
      knownUnknown: {
        size: { state: 'known-client', source: 'From "Harlan ops brief.docx", "Shift roster 2026.xlsx" (read 2026-12-20)' },
        geography: { state: 'known-client', source: 'From "Board minutes v3.pdf", chosen over a conflicting figure (2026-12-20)' },
      },
      hypotheses: [{ id: 'h1', text: 'Shift roster 2026.xlsx shows gaps', status: 'assumed', basis: { kind: 'attachment', files: [{ id: 'f9', name: 'Interview notes 3.docx', n: 2 }] } }],
      discovery: { problem: { evidence: [{ id: 'e1', claim: 'Late picks', sourceFile: 'Survey export.csv', detail: 'Added by .0 from “Survey export.csv”. Not checked yet.' }] } },
    }
    for (const list of [[], [{ id: 'f1', name: 'Harlan ops brief.docx' }]]) {
      const v = claudeView(item, { files: list })
      expect(JSON.stringify(v)).not.toMatch(/ops brief|Shift roster|Board minutes|Interview notes|Survey export|Q3 pricing/)
      expect(v.project.knownUnknown.size.source).toBe(`From "${list.length ? 'File 1' : 'a client file'}", "a client file" (read 2026-12-20)`)
      expect(v.project.hypotheses[0].text).toBe('a client file shows gaps')
      expect(v.project.notes).toBe('Per "a client file" prices rose. They said "we ship late".')
    }
  })

  it('masks web addresses as [link] and counts them, leaving ordinary dotted text alone', () => {
    const k = maskerFor(base(), { files, members })
    expect(k.mask('Site: https://www.harlancole.com/about, www.harlancole.com and harlancole.co.uk.')).toBe('Site: [link], [link] and [link].')
    expect(k.mask('See http://intranet.harlan.example:8080/x?y=1 or linkedin.com/company/harlancole today')).toBe('See [link] or [link] today')
    expect(k.counts().links).toBe(5)
    const plain = 'It took 3.5 days, e.g. in v2.1 (i.e. Node.js on ASP.NET), at 4.2% and U.K. rates. Ends here.Then more, Stage 2.co, release 1.2.3, Mr.Smith'
    expect(k.mask(plain)).toBe(plain)
    expect(k.mask('Write to jane.doe@harlan.example')).toBe('Write to [email]')
    expect(k.counts().links).toBe(5)
  })

  it('masks the client website in the links field and everywhere else in the view', () => {
    const item = { ...base(), clientProfile: { ...base().clientProfile, links: 'https://www.harlancole.com\nwww.harlancole.com/reports' }, notes: 'Their site harlancole.com says so.' }
    const v = claudeView(item, { files, members })
    expect(v.project.clientProfile.links).toBe('[link]\n[link]')
    expect(v.project.notes).toBe('Their site [link] says so.')
    expect(JSON.stringify(v)).not.toMatch(/harlancole/)
    expect(v.counts.links).toBe(3)
    expect(previewSections(v)[0].lines).toContain('Links: [link]\n[link]')
  })
})
