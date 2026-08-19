import Database from 'better-sqlite3'

// Approved instruments: major ETFs, gold, oil, and bitcoin ETFs.
// Kept in sync with APPROVED_SYMBOLS in autopilotEligibility.ts (identical —
// the equity-only stream means only equity-listed symbols are approved).
const APPROVED_EQUITY_SYMBOLS = [
  'SPY', 'QQQ', 'IWM', 'DIA', 'VOO', 'IVV', 'QQQM',
  'GLD', 'IAU', 'GLDM',
  'USO', 'UCO',
  'IBIT', 'FBTC', 'BITB', 'ARKB',
]
const DEFAULT_SYMBOLS = APPROVED_EQUITY_SYMBOLS

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS watchlist (
    symbol   TEXT PRIMARY KEY,
    name     TEXT,
    pinned   INTEGER DEFAULT 0,
    active   INTEGER DEFAULT 1,
    added_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS signals (
    id              TEXT PRIMARY KEY,
    symbol          TEXT NOT NULL,
    setup_type      TEXT NOT NULL,
    direction       TEXT NOT NULL,
    trigger_price   REAL NOT NULL,
    trigger_volume  REAL NOT NULL,
    entry_zone_low  REAL NOT NULL,
    entry_zone_high REAL NOT NULL,
    stop_level      REAL NOT NULL,
    target_level    REAL NOT NULL,
    risk_reward     REAL NOT NULL,
    rationale       TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active',
    fired_at        TEXT NOT NULL,
    expires_at      TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS positions (
    id           TEXT PRIMARY KEY,
    signal_id    TEXT REFERENCES signals(id),
    symbol       TEXT NOT NULL,
    direction    TEXT NOT NULL,
    entry_price  REAL NOT NULL,
    stop_level   REAL NOT NULL,
    target_level REAL NOT NULL,
    quantity     INTEGER NOT NULL,
    status       TEXT NOT NULL DEFAULT 'open',
    close_price  REAL,
    pnl          REAL,
    opened_at    TEXT NOT NULL,
    closed_at    TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS daily_risk (
    trade_date          TEXT PRIMARY KEY,
    realized_pnl        REAL DEFAULT 0,
    open_position_count INTEGER DEFAULT 0,
    blocked             INTEGER DEFAULT 0,
    reset_at            TEXT,
    force_closed_at     TEXT,
    consecutive_losses  INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS account_snapshots (
    id             TEXT PRIMARY KEY,
    balance        REAL NOT NULL,
    buying_power   REAL NOT NULL,
    snapshotted_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS approval_queue (
    id          TEXT PRIMARY KEY,
    signal_id   TEXT NOT NULL REFERENCES signals(id),
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL,
    resolved_at TEXT
  )`,
  // Per-trade R log, appended by validationScorecard.record().
  //
  // The scorecard keeps only aggregates, so a windowed drawdown had to be
  // recomputed from shadow_trades and positions — a DIFFERENT population than
  // the one the sample and expectancy gates use. On this install the tables
  // held 40 trades for a lane the scorecard had recorded 2 of, so the three
  // gates would have been judging different records. This log is written by the
  // same call that updates the aggregates, so the window and the other gates
  // can never disagree about which trades count.
  `CREATE TABLE IF NOT EXISTS scorecard_trades (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    strategy      TEXT NOT NULL,
    symbol_bucket TEXT NOT NULL,
    regime        TEXT NOT NULL,
    r             REAL NOT NULL,
    recorded_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_scorecard_trades_lane
     ON scorecard_trades (strategy, symbol_bucket, regime, id)`,
  `CREATE TABLE IF NOT EXISTS scorecard (
    strategy      TEXT NOT NULL,
    symbol_bucket TEXT NOT NULL,
    regime        TEXT NOT NULL,
    version       TEXT NOT NULL DEFAULT 'v4',
    sample_size   INTEGER DEFAULT 0,
    wins          INTEGER DEFAULT 0,
    losses        INTEGER DEFAULT 0,
    total_pnl     REAL DEFAULT 0,
    gross_wins    REAL DEFAULT 0,
    gross_losses  REAL DEFAULT 0,
    max_drawdown  REAL DEFAULT 0,
    status        TEXT DEFAULT 'shadow',
    updated_at    TEXT,
    PRIMARY KEY (strategy, symbol_bucket, regime, version)
  )`,
  `CREATE TABLE IF NOT EXISTS shadow_trades (
    id           TEXT PRIMARY KEY,
    signal_id    TEXT,
    symbol       TEXT NOT NULL,
    direction    TEXT NOT NULL,
    setup_type   TEXT NOT NULL,
    regime       TEXT NOT NULL,
    entry_price  REAL NOT NULL,
    stop_level   REAL NOT NULL,
    target_level REAL NOT NULL,
    quantity     INTEGER NOT NULL,
    status       TEXT NOT NULL DEFAULT 'open',
    close_price  REAL,
    pnl          REAL,
    opened_at    TEXT NOT NULL,
    closed_at    TEXT
  )`,
]

/**
 * Mark active signals whose window has passed as 'expired'. Without this sweep
 * rows sat in status 'active' forever — the UI and approval queue re-derived
 * expiry from expires_at, but the DB never reflected it. Timestamps are ISO
 * UTC strings (rules write `new Date(...).toISOString()`), so lexicographic
 * comparison is chronological. Returns the number of rows expired.
 */
export function sweepExpiredSignals(db: Database.Database, nowIso = new Date().toISOString()): number {
  return db.prepare(
    "UPDATE signals SET status = 'expired' WHERE status = 'active' AND expires_at < ?",
  ).run(nowIso).changes
}

/**
 * Prepared MFE/MAE capture for open shadow trades — the per-tick hot path.
 *
 * Values are R-multiples: favorable/adverse excursion divided by the risk per
 * share (|entry − stop|), floored at 0. ONE guarded UPDATE per call: the WHERE
 * clause skips the write entirely unless at least one value actually improves,
 * and MAX() in SET keeps the non-improving column untouched. Rows closed before
 * capture began stay NULL (= no path data), never fabricated.
 */
export function createShadowPathRecorder(
  db: Database.Database,
): (sh: { id: string; direction: string; entry_price: number; stop_level: number }, price: number) => void {
  const stmt = db.prepare(`
    UPDATE shadow_trades
       SET mfe = MAX(COALESCE(mfe, 0), @fav),
           mae = MAX(COALESCE(mae, 0), @adv)
     WHERE id = @id AND status = 'open'
       AND (@fav > COALESCE(mfe, 0) OR @adv > COALESCE(mae, 0))
  `)
  return (sh, price) => {
    const risk = Math.abs(sh.entry_price - sh.stop_level)
    if (!(risk > 0) || !(price > 0)) return
    const isLong = sh.direction === 'long'
    const fav = ((isLong ? price - sh.entry_price : sh.entry_price - price) / risk)
    const adv = ((isLong ? sh.entry_price - price : price - sh.entry_price) / risk)
    // Round to 4 dp so float noise doesn't force a write on every tick.
    stmt.run({ id: sh.id, fav: Math.round(fav * 10000) / 10000, adv: Math.round(adv * 10000) / 10000 })
  }
}

export function openFlowTradeDb(dbPath: string): Database.Database {
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  for (const stmt of SCHEMA) db.prepare(stmt).run()

  // Idempotent migrations
  try { db.prepare('ALTER TABLE watchlist  ADD COLUMN name            TEXT').run()    } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions  ADD COLUMN scaled          INTEGER DEFAULT 0').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions  ADD COLUMN trail_stop      REAL').run()    } catch { /* already present */ }
  try { db.prepare('ALTER TABLE daily_risk ADD COLUMN consecutive_losses INTEGER DEFAULT 0').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals    ADD COLUMN conviction_score  INTEGER DEFAULT 4').run()  } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions  ADD COLUMN alpaca_order_id   TEXT').run()               } catch { /* already present */ }
  // approval_queue predates this schema in some DBs (denormalized, queued_at/decided_at)
  try { db.prepare('ALTER TABLE approval_queue ADD COLUMN created_at  TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE approval_queue ADD COLUMN resolved_at TEXT').run() } catch { /* already present */ }
  try { db.prepare('UPDATE approval_queue SET created_at = queued_at WHERE created_at IS NULL').run() } catch { /* legacy column absent */ }
  try { db.prepare("UPDATE approval_queue SET status = 'expired' WHERE status = 'pending' AND created_at IS NULL").run() } catch { /* nothing to retire */ }
  // v4 migrations: regime classification and autopilot tier on signals
  try { db.prepare('ALTER TABLE signals ADD COLUMN regime TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN autopilot_tier TEXT').run() } catch { /* already present */ }

  // v6 migrations: level-based pattern confirmation
  try { db.prepare('ALTER TABLE signals ADD COLUMN pattern_type TEXT').run() }         catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN level_type TEXT').run() }           catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN level_price REAL').run() }          catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN confirmation_score INTEGER').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN confirmation_reasons TEXT').run() }  catch { /* already present */ }

  // v5 migrations: execution provider abstraction
  try { db.prepare("ALTER TABLE positions ADD COLUMN provider TEXT DEFAULT 'local'").run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions ADD COLUMN provider_order_id TEXT').run() }        catch { /* already present */ }
  try { db.prepare("ALTER TABLE positions ADD COLUMN provider_environment TEXT DEFAULT 'sim'").run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions ADD COLUMN normalized_status TEXT').run() }        catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions ADD COLUMN strategy_id TEXT').run() }              catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions ADD COLUMN scanner TEXT').run() }                  catch { /* already present */ }
  try { db.prepare("ALTER TABLE positions ADD COLUMN regime TEXT DEFAULT ''").run() }        catch { /* already present */ }

  // Hot path: resolve open shadow trades for a symbol on every tick.
  try { db.prepare('CREATE INDEX IF NOT EXISTS idx_shadow_open ON shadow_trades(symbol, status)').run() } catch { /* already present */ }

  // v7 migrations: risk-based sizing + partial-scale P&L + R-multiple scorecard
  try { db.prepare('ALTER TABLE positions  ADD COLUMN partial_pnl      REAL DEFAULT 0').run() }  catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions  ADD COLUMN initial_quantity INTEGER').run() }         catch { /* already present */ }

  // Multi-pattern structure at fire time (sequence context — measurement
  // first; earns confidence weight only from its own ledger).
  try { db.prepare('ALTER TABLE signals ADD COLUMN pattern_seq     TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN pattern_context TEXT').run() } catch { /* already present */ }

  // Close serialization (PRD §4): who asked for the close and where it stands.
  try { db.prepare('ALTER TABLE positions  ADD COLUMN close_state        TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions  ADD COLUMN close_source       TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE positions  ADD COLUMN close_requested_at TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE daily_risk ADD COLUMN equity_open      REAL').run() }            catch { /* already present */ }

  // v8 migrations: Edge Lab path capture. MFE/MAE are stored as R-multiples
  // (excursion ÷ |entry − stop|, floored at 0), updated per tick while a shadow
  // trade is open. NULL = the row predates capture (no path data recorded).
  try { db.prepare('ALTER TABLE shadow_trades ADD COLUMN mfe REAL').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE shadow_trades ADD COLUMN mae REAL').run() } catch { /* already present */ }

  // Signal consumption state — written by placeOrderViaProvider when the
  // engine acts on a signal ('filled' | 'rejected' | 'unknown'). Without it a
  // rejected attempt looked like an untouched actionable signal (seen live
  // 2026-07-24: a SPY fade wore "Top pick" + SELL for 22 minutes after its
  // real order had been rejected).
  try { db.prepare('ALTER TABLE signals ADD COLUMN attempted_at   TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN attempt_status TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN attempt_reason TEXT').run() } catch { /* already present */ }

  // Per-signal context stamped at fire time — session window, minutes since
  // the open, relative volume, and ATR. Learning (pattern/session ledgers,
  // Edge Lab, any future model) reads these instead of re-deriving context.
  try { db.prepare('ALTER TABLE signals ADD COLUMN session            TEXT').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN minutes_since_open INTEGER').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN rel_vol            REAL').run() } catch { /* already present */ }
  try { db.prepare('ALTER TABLE signals ADD COLUMN atr                REAL').run() } catch { /* already present */ }

  // Backfill attempts that predate the columns from their positions row
  // (rejected stays rejected; anything else reached the book → filled).
  // Idempotent: only touches rows still NULL.
  try {
    db.prepare(`
      UPDATE signals SET
        attempted_at   = (SELECT p.opened_at FROM positions p WHERE p.signal_id = signals.id ORDER BY p.opened_at LIMIT 1),
        attempt_status = CASE (SELECT p.normalized_status FROM positions p WHERE p.signal_id = signals.id ORDER BY p.opened_at LIMIT 1)
                           WHEN 'rejected' THEN 'rejected' ELSE 'filled' END
      WHERE attempt_status IS NULL
        AND EXISTS (SELECT 1 FROM positions p WHERE p.signal_id = signals.id)
    `).run()
  } catch { /* best-effort backfill */ }
  try { db.prepare('ALTER TABLE scorecard  ADD COLUMN total_r          REAL DEFAULT 0').run() }  catch { /* already present */ }
  try { db.prepare('ALTER TABLE scorecard  ADD COLUMN gross_win_r      REAL DEFAULT 0').run() }  catch { /* already present */ }
  try { db.prepare('ALTER TABLE scorecard  ADD COLUMN gross_loss_r     REAL DEFAULT 0').run() }  catch { /* already present */ }
  try { db.prepare('ALTER TABLE scorecard  ADD COLUMN peak_r           REAL DEFAULT 0').run() }  catch { /* already present */ }
  try { db.prepare('ALTER TABLE scorecard  ADD COLUMN max_dd_r         REAL DEFAULT 0').run() }  catch { /* already present */ }

  try {
    db.prepare(`CREATE TABLE IF NOT EXISTS spy_bars (
      ts     INTEGER PRIMARY KEY,
      open   REAL NOT NULL,
      high   REAL NOT NULL,
      low    REAL NOT NULL,
      close  REAL NOT NULL,
      volume REAL NOT NULL DEFAULT 0
    )`).run()
  } catch { /* already present */ }

  try {
    db.prepare(`CREATE TABLE IF NOT EXISTS provider_events (
      id          TEXT PRIMARY KEY,
      event_type  TEXT NOT NULL,
      intent_id   TEXT,
      position_id TEXT,
      payload     TEXT DEFAULT '{}',
      occurred_at TEXT NOT NULL
    )`).run()
  } catch { /* already present */ }

  const { c } = db.prepare('SELECT COUNT(*) as c FROM watchlist').get() as { c: number }
  if (c === 0) {
    const ins = db.prepare(
      'INSERT OR IGNORE INTO watchlist (symbol, pinned, active, added_at) VALUES (?, 1, 1, ?)',
    )
    const now = new Date().toISOString()
    for (const sym of DEFAULT_SYMBOLS) ins.run(sym, now)
  }

  // Seed approved instruments if missing — but NEVER force user watchlist
  // state. The old boot-time enforcement deactivated every non-approved
  // symbol and re-activated every approved one on EVERY restart, silently
  // wiping user additions ("added stocks kept returning to the bench").
  // That gate was in the wrong layer: restricted mode already gates CAPITAL
  // at order time (non-approved symbols shadow-trade only), and the house
  // rule is that gates control capital, never data. The watchlist belongs
  // to the user; the only hard bound is the feed's 30-symbol cap, enforced
  // where adds happen.
  const approvedIns = db.prepare('INSERT OR IGNORE INTO watchlist (symbol, pinned, active, added_at) VALUES (?, 1, 1, ?)')
  const migrateNow = new Date().toISOString()
  for (const sym of APPROVED_EQUITY_SYMBOLS) approvedIns.run(sym, migrateNow)

  return db
}
