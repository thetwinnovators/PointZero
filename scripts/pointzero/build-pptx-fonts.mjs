#!/usr/bin/env node
// scripts/pointzero/build-pptx-fonts.mjs — the fonts the PPTX deck embeds
// (typeface correction, 2026-12-02: "embed only Public Sans and Hanken
// Grotesk in PDF and PPTX").
//
//   node scripts/pointzero/build-pptx-fonts.mjs <public-sans.woff> <hanken-grotesk.woff>
//
// PowerPoint cannot embed a variable font, so the deck carries the static
// Regular (400) faces: the deck sets no bold. Inputs are the static Latin WOFF
// files from @fontsource/public-sans and @fontsource/hanken-grotesk 5.3.0
// (files/<name>-latin-400-normal.woff), SIL Open Font License 1.1, which
// allows embedding. Each is unpacked to TrueType and wrapped as Embedded
// OpenType (version 0x00020001, uncompressed), the format of a PowerPoint
// .fntdata part. Output: src/pointzero/brand/fonts/<name>-regular.fntdata.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = join(ROOT, 'src/pointzero/brand/fonts')

/** WOFF 1.0 → the TrueType (sfnt) bytes it wraps. */
export function woffToSfnt(woff) {
  if (woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error('not a WOFF 1.0 file')
  const flavor = woff.readUInt32BE(4)
  const n = woff.readUInt16BE(12)
  const tables = []
  for (let i = 0; i < n; i++) {
    const p = 44 + i * 20
    const tag = woff.toString('latin1', p, p + 4)
    const off = woff.readUInt32BE(p + 4), comp = woff.readUInt32BE(p + 8), orig = woff.readUInt32BE(p + 12), sum = woff.readUInt32BE(p + 16)
    const raw = woff.subarray(off, off + comp)
    tables.push({ tag, sum, data: comp < orig ? inflateSync(raw) : Buffer.from(raw) })
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1))
  const pow = 2 ** Math.floor(Math.log2(n))
  const head = Buffer.alloc(12 + n * 16)
  head.writeUInt32BE(flavor, 0)
  head.writeUInt16BE(n, 4)
  head.writeUInt16BE(pow * 16, 6)
  head.writeUInt16BE(Math.log2(pow), 8)
  head.writeUInt16BE(n * 16 - pow * 16, 10)
  let off = head.length
  const bodies = []
  tables.forEach((t, i) => {
    const r = 12 + i * 16
    head.write(t.tag, r, 'latin1')
    head.writeUInt32BE(t.sum, r + 4)
    head.writeUInt32BE(off, r + 8)
    head.writeUInt32BE(t.data.length, r + 12)
    const padded = Buffer.alloc((t.data.length + 3) & ~3)
    t.data.copy(padded)
    bodies.push(padded)
    off += padded.length
  })
  return Buffer.concat([head, ...bodies])
}

function table(sfnt, tag) {
  const n = sfnt.readUInt16BE(4)
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16
    if (sfnt.toString('latin1', r, r + 4) === tag) return sfnt.subarray(sfnt.readUInt32BE(r + 8), sfnt.readUInt32BE(r + 8) + sfnt.readUInt32BE(r + 12))
  }
  throw new Error(`no ${tag} table`)
}

/** A name-table string (Windows, Unicode BMP, English) by name ID. */
function name(sfnt, id) {
  const t = table(sfnt, 'name')
  const count = t.readUInt16BE(2), strings = t.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12
    if (t.readUInt16BE(r) === 3 && t.readUInt16BE(r + 2) === 1 && t.readUInt16BE(r + 6) === id) {
      const len = t.readUInt16BE(r + 8), off = t.readUInt16BE(r + 10)
      return Buffer.from(t.subarray(strings + off, strings + off + len)).swap16().toString('utf16le')
    }
  }
  return ''
}

/** TrueType → Embedded OpenType 0x00020001, font data uncompressed and unencrypted. */
export function sfntToEot(sfnt) {
  const os2 = table(sfnt, 'OS/2')
  const head = table(sfnt, 'head')
  const fsType = os2.readUInt16BE(8)
  if (fsType & 0x0002) throw new Error('the font forbids embedding (fsType restricted)')
  const str = (s) => {
    const b = Buffer.from(s, 'utf16le')
    const out = Buffer.alloc(4 + b.length)
    out.writeUInt16LE(0, 0)          // padding
    out.writeUInt16LE(b.length, 2)
    b.copy(out, 4)
    return out
  }
  const fixed = Buffer.alloc(82)
  fixed.writeUInt32LE(sfnt.length, 4)               // FontDataSize
  fixed.writeUInt32LE(0x00020001, 8)                // Version
  fixed.writeUInt32LE(0, 12)                        // Flags: plain TrueType
  os2.copy(fixed, 16, 32, 42)                       // FontPANOSE
  fixed.writeUInt8(1, 26)                           // Charset: DEFAULT_CHARSET
  fixed.writeUInt8(os2.readUInt16BE(62) & 1, 27)    // Italic (fsSelection bit 0)
  fixed.writeUInt32LE(os2.readUInt16BE(4), 28)      // Weight (usWeightClass)
  fixed.writeUInt16LE(fsType, 32)
  fixed.writeUInt16LE(0x504C, 34)                   // MagicNumber
  for (let i = 0; i < 4; i++) fixed.writeUInt32LE(os2.readUInt32BE(42 + i * 4), 36 + i * 4)   // UnicodeRange1–4
  for (let i = 0; i < 2; i++) fixed.writeUInt32LE(os2.readUInt32BE(78 + i * 4), 52 + i * 4)   // CodePageRange1–2
  fixed.writeUInt32LE(head.readUInt32BE(8), 60)     // CheckSumAdjustment
  // 64–79 Reserved1–4, 80–81 Padding1: zero.
  const names = Buffer.concat([
    str(name(sfnt, 1)).subarray(2),                 // FamilyName (Padding1 is in `fixed`)
    str(name(sfnt, 2)), str(name(sfnt, 5)), str(name(sfnt, 4)),
    str(''),                                        // RootString (none)
  ])
  const eot = Buffer.concat([fixed, names, sfnt])
  eot.writeUInt32LE(eot.length, 0)                  // EOTSize
  return eot
}

function main() {
  const [ps, hg] = process.argv.slice(2)
  if (!ps || !hg) { console.error('usage: build-pptx-fonts.mjs <public-sans-latin-400-normal.woff> <hanken-grotesk-latin-400-normal.woff>'); process.exit(2) }
  mkdirSync(OUT, { recursive: true })
  for (const [file, out] of [[ps, 'public-sans-regular.fntdata'], [hg, 'hanken-grotesk-regular.fntdata']]) {
    const sfnt = woffToSfnt(readFileSync(file))
    const eot = sfntToEot(sfnt)
    writeFileSync(join(OUT, out), eot)
    console.log(`${out}: ${name(sfnt, 4)}, ${eot.length} bytes, fsType ${table(sfnt, 'OS/2').readUInt16BE(8)}`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
