// cashImport.js — CSV/OFX bank statement import parser
// Supports: OFX/QFX, Mint CSV, YNAB CSV, generic CSV
//
// All exported transactions match:
// { id: null, accountId: null, date: 'YYYY-MM-DD', amount: number,
//   merchant: string, category: string, tags: [], notes: '', isSplit: false, splits: [] }

// ─── Format detection ─────────────────────────────────────────────────────────

export function detectFormat(text) {
  if (!text || typeof text !== 'string') return 'generic'
  const sample = text.slice(0, 2000)
  if (/OFXHEADER:|<OFX>/i.test(sample)) return 'ofx'
  if (sample.includes('Transaction Type') && sample.includes('Category') && sample.includes('Account Name')) return 'mint'
  if (sample.includes('Account') && sample.includes('Flag') && (sample.includes('Category Group') || sample.includes('Payee'))) return 'ynab'
  return 'generic'
}

// ─── OFX/QFX parser ──────────────────────────────────────────────────────────

function parseOFXDate(s) {
  // OFX dates: YYYYMMDD or YYYYMMDDHHMMSS[.xxx]
  if (!s) return null
  const clean = String(s).split('.')[0].split('[')[0].replace(/\D/g, '')
  if (clean.length < 8) return null
  const y = clean.slice(0, 4)
  const m = clean.slice(4, 6)
  const d = clean.slice(6, 8)
  return `${y}-${m}-${d}`
}

function extractOFXField(block, tag) {
  // Handles both SGML (<TAG>value) and XML (<TAG>value</TAG>) variants
  const re = new RegExp(`<${tag}>([^<\r\n]*)`, 'i')
  const m = block.match(re)
  return m ? m[1].trim() : ''
}

export function parseOFX(text) {
  if (!text) return []
  const transactions = []
  // Split on each <STMTTRN> block
  const blocks = text.split(/<STMTTRN>/i).slice(1)
  for (const block of blocks) {
    const end = block.indexOf('</STMTTRN>')
    const body = end >= 0 ? block.slice(0, end) : block

    const date = parseOFXDate(extractOFXField(body, 'DTPOSTED'))
    if (!date) continue

    const rawAmount = extractOFXField(body, 'TRNAMT')
    const amount = Number(rawAmount.replace(',', '.'))
    if (!Number.isFinite(amount)) continue

    const name = extractOFXField(body, 'NAME') || extractOFXField(body, 'MEMO') || 'Unknown'
    const memo = extractOFXField(body, 'MEMO') || ''

    transactions.push({
      id: null,
      accountId: null,
      date,
      amount,
      merchant: name,
      category: 'Uncategorized',
      tags: [],
      notes: memo !== name ? memo : '',
      isSplit: false,
      splits: [],
    })
  }
  return transactions
}

// ─── CSV helpers ─────────────────────────────────────────────────────────────

function parseCSVLine(line) {
  const fields = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { field += '"'; i++ }
      else { inQuotes = !inQuotes }
    } else if (ch === ',' && !inQuotes) {
      fields.push(field)
      field = ''
    } else {
      field += ch
    }
  }
  fields.push(field)
  return fields.map(f => f.trim())
}

function parseCSVRows(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim())
  return lines.map(parseCSVLine)
}

function findColIdx(headers, ...candidates) {
  for (const c of candidates) {
    const idx = headers.findIndex(h => h.toLowerCase() === c.toLowerCase())
    if (idx >= 0) return idx
  }
  return -1
}

function normalizeDate(raw) {
  if (!raw) return null
  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim()
  // MM/DD/YYYY or MM-DD-YYYY
  const m1 = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/)
  if (m1) return `${m1[3]}-${m1[1].padStart(2, '0')}-${m1[2].padStart(2, '0')}`
  // YYYY/MM/DD
  const m2 = raw.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/)
  if (m2) return `${m2[1]}-${m2[2]}-${m2[3]}`
  return null
}

function parseAmount(raw) {
  if (!raw) return null
  // Remove currency symbols, spaces, and leading +
  const clean = String(raw).replace(/[$£€,\s]/g, '').replace(/^\+/, '')
  const n = Number(clean)
  return Number.isFinite(n) ? n : null
}

// ─── Mint CSV parser ──────────────────────────────────────────────────────────

export function parseMintCSV(rows) {
  if (rows.length < 2) return []
  const headers = rows[0]
  const dateIdx  = findColIdx(headers, 'Date')
  const descIdx  = findColIdx(headers, 'Description', 'Original Description')
  const amtIdx   = findColIdx(headers, 'Amount')
  const typeIdx  = findColIdx(headers, 'Transaction Type')
  const catIdx   = findColIdx(headers, 'Category')

  const transactions = []
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.length < 3) continue
    const date = normalizeDate(row[dateIdx])
    if (!date) continue
    const rawAmt = parseAmount(row[amtIdx])
    if (rawAmt === null) continue
    // Mint marks expenses as positive "debit" type
    const type = (row[typeIdx] || '').toLowerCase()
    const amount = type === 'debit' ? -Math.abs(rawAmt) : Math.abs(rawAmt)

    transactions.push({
      id: null,
      accountId: null,
      date,
      amount,
      merchant: String(row[descIdx] || 'Unknown').trim(),
      category: String(row[catIdx] || 'Uncategorized').trim() || 'Uncategorized',
      tags: [],
      notes: '',
      isSplit: false,
      splits: [],
    })
  }
  return transactions
}

// ─── YNAB CSV parser ──────────────────────────────────────────────────────────

export function parseYNABCSV(rows) {
  if (rows.length < 2) return []
  const headers = rows[0]
  const dateIdx   = findColIdx(headers, 'Date')
  const payeeIdx  = findColIdx(headers, 'Payee')
  const catIdx    = findColIdx(headers, 'Category Group/Category', 'Category')
  const memoIdx   = findColIdx(headers, 'Memo')
  const outIdx    = findColIdx(headers, 'Outflow')
  const inIdx     = findColIdx(headers, 'Inflow')
  const amtIdx    = findColIdx(headers, 'Amount')

  const transactions = []
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.length < 3) continue
    const date = normalizeDate(row[dateIdx])
    if (!date) continue

    let amount
    if (amtIdx >= 0) {
      amount = parseAmount(row[amtIdx])
    } else {
      const outflow = parseAmount(row[outIdx]) || 0
      const inflow  = parseAmount(row[inIdx])  || 0
      amount = inflow - outflow
    }
    if (amount === null) continue

    transactions.push({
      id: null,
      accountId: null,
      date,
      amount,
      merchant: String(row[payeeIdx] || 'Unknown').trim(),
      category: String(row[catIdx] || 'Uncategorized').trim() || 'Uncategorized',
      tags: [],
      notes: String(row[memoIdx] || '').trim(),
      isSplit: false,
      splits: [],
    })
  }
  return transactions
}

// ─── Generic CSV parser ───────────────────────────────────────────────────────

export function parseGenericCSV(rows) {
  if (rows.length < 2) return []
  const headers = rows[0]

  const dateIdx = findColIdx(
    headers,
    'Date', 'Trans. Date', 'Transaction Date', 'Posted Date', 'Posting Date', 'Settled Date'
  )
  const descIdx = findColIdx(
    headers,
    'Description', 'Merchant', 'Payee', 'Memo', 'Name', 'Transaction Description',
    'Narrative', 'Details', 'Reference', 'Particulars'
  )
  // For single-column amount
  const amtIdx = findColIdx(headers, 'Amount', 'Transaction Amount', 'Debit/Credit', 'Value')
  // For split debit/credit columns
  const debitIdx  = findColIdx(headers, 'Debit', 'Withdrawals', 'Withdrawal', 'Dr')
  const creditIdx = findColIdx(headers, 'Credit', 'Deposits', 'Deposit', 'Cr')
  const catIdx    = findColIdx(headers, 'Category', 'Type', 'Transaction Type')

  const transactions = []
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.length < 2) continue
    const date = dateIdx >= 0 ? normalizeDate(row[dateIdx]) : null
    if (!date) continue

    let amount
    if (amtIdx >= 0) {
      amount = parseAmount(row[amtIdx])
    } else if (debitIdx >= 0 || creditIdx >= 0) {
      const debit  = parseAmount(row[debitIdx])  || 0
      const credit = parseAmount(row[creditIdx]) || 0
      amount = credit - debit
    }
    if (amount === null || amount === undefined || !Number.isFinite(amount)) continue

    const merchant = descIdx >= 0
      ? String(row[descIdx] || '').trim() || 'Unknown'
      : 'Unknown'
    const category = catIdx >= 0
      ? String(row[catIdx] || 'Uncategorized').trim() || 'Uncategorized'
      : 'Uncategorized'

    transactions.push({
      id: null,
      accountId: null,
      date,
      amount,
      merchant,
      category,
      tags: [],
      notes: '',
      isSplit: false,
      splits: [],
    })
  }
  return transactions
}

// ─── Dispatch ─────────────────────────────────────────────────────────────────

export function parseCSV(text, format) {
  if (!text) return []
  let rows
  try { rows = parseCSVRows(text) } catch { return [] }
  if (format === 'mint') return parseMintCSV(rows)
  if (format === 'ynab') return parseYNABCSV(rows)
  return parseGenericCSV(rows)
}

// ─── Main entry point ─────────────────────────────────────────────────────────

export function importTransactions(text) {
  if (!text || typeof text !== 'string') {
    return { transactions: [], format: 'unknown', count: 0 }
  }
  const trimmed = text.trim()
  if (!trimmed) return { transactions: [], format: 'unknown', count: 0 }

  let format, transactions
  try {
    format = detectFormat(trimmed)
    if (format === 'ofx') {
      transactions = parseOFX(trimmed)
    } else {
      transactions = parseCSV(trimmed, format)
    }
  } catch {
    return { transactions: [], format: 'error', count: 0 }
  }

  return {
    transactions: transactions || [],
    format,
    count: (transactions || []).length,
  }
}
