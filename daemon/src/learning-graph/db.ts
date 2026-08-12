// daemon/src/learning-graph/db.ts
import type Database from 'better-sqlite3'

// Nodes, edges, evidence and events are separate tables on purpose. Folding
// evidence into the edge row would make "why do you believe this?" a string
// rather than a list of citable observations, and folding events into either
// would lose the timeline the moment a row is updated in place.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS graph_nodes (
    id             TEXT PRIMARY KEY,
    type           TEXT NOT NULL,
    label          TEXT NOT NULL,
    label_key      TEXT NOT NULL,
    description    TEXT,
    aliases_json   TEXT NOT NULL DEFAULT '[]',
    status         TEXT NOT NULL DEFAULT 'new',
    confidence     REAL NOT NULL DEFAULT 0.4,
    conf_level     TEXT NOT NULL DEFAULT 'emerging',
    conf_reason    TEXT,
    origin         TEXT NOT NULL DEFAULT 'flowai',
    source_ids_json TEXT NOT NULL DEFAULT '[]',
    created_by     TEXT NOT NULL DEFAULT 'flowai',
    evidence_count INTEGER NOT NULL DEFAULT 0,
    first_seen_at  TEXT NOT NULL,
    last_seen_at   TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    last_viewed_at TEXT,
    last_changed_at TEXT NOT NULL,
    tags_json      TEXT NOT NULL DEFAULT '[]',
    metadata_json  TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS graph_edges (
    id             TEXT PRIMARY KEY,
    source_node_id TEXT NOT NULL,
    target_node_id TEXT NOT NULL,
    relation       TEXT NOT NULL,
    label          TEXT,
    status         TEXT NOT NULL DEFAULT 'new',
    strength       REAL NOT NULL DEFAULT 0.3,
    confidence     REAL NOT NULL DEFAULT 0.3,
    evidence_count INTEGER NOT NULL DEFAULT 0,
    supporting_json TEXT NOT NULL DEFAULT '[]',
    contradicting_json TEXT NOT NULL DEFAULT '[]',
    first_observed_at TEXT NOT NULL,
    last_observed_at  TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    last_changed_at TEXT NOT NULL,
    created_by     TEXT NOT NULL DEFAULT 'flowai',
    explanation    TEXT NOT NULL DEFAULT '',
    metadata_json  TEXT,
    UNIQUE (source_node_id, target_node_id, relation)
  )`,
  `CREATE TABLE IF NOT EXISTS graph_evidence (
    id           TEXT PRIMARY KEY,
    subject_id   TEXT NOT NULL,
    subject_kind TEXT NOT NULL,
    source_type  TEXT NOT NULL,
    source_id    TEXT,
    family       TEXT NOT NULL,
    detail       TEXT NOT NULL,
    stance       TEXT NOT NULL DEFAULT 'supports',
    reliability  REAL NOT NULL DEFAULT 0.6,
    observed_at  TEXT NOT NULL,
    created_at   TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS graph_events (
    id           TEXT PRIMARY KEY,
    type         TEXT NOT NULL,
    node_ids_json TEXT NOT NULL DEFAULT '[]',
    edge_ids_json TEXT NOT NULL DEFAULT '[]',
    title        TEXT NOT NULL,
    summary      TEXT NOT NULL,
    explanation  TEXT,
    source_type  TEXT NOT NULL,
    source_ids_json TEXT NOT NULL DEFAULT '[]',
    importance   TEXT NOT NULL DEFAULT 'low',
    confidence   REAL NOT NULL DEFAULT 0.5,
    created_at   TEXT NOT NULL,
    read_at      TEXT,
    acknowledged_at TEXT,
    undoable     INTEGER NOT NULL DEFAULT 0,
    expires_at   TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS graph_settings (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    payload_json TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  )`,
  // Duplicate proposals the user has already judged, so the same pair is not
  // offered forever.
  `CREATE TABLE IF NOT EXISTS graph_merge_decisions (
    pair_key   TEXT PRIMARY KEY,
    decision   TEXT NOT NULL,
    decided_at TEXT NOT NULL
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS gn_label_key_idx ON graph_nodes (label_key)`,
  `CREATE INDEX IF NOT EXISTS gn_type_idx      ON graph_nodes (type)`,
  `CREATE INDEX IF NOT EXISTS gn_status_idx    ON graph_nodes (status)`,
  `CREATE INDEX IF NOT EXISTS gn_changed_idx   ON graph_nodes (last_changed_at)`,
  `CREATE INDEX IF NOT EXISTS ge_src_idx       ON graph_edges (source_node_id)`,
  `CREATE INDEX IF NOT EXISTS ge_tgt_idx       ON graph_edges (target_node_id)`,
  `CREATE INDEX IF NOT EXISTS ge_status_idx    ON graph_edges (status)`,
  `CREATE INDEX IF NOT EXISTS ge_changed_idx   ON graph_edges (last_changed_at)`,
  `CREATE INDEX IF NOT EXISTS gev_subject_idx  ON graph_evidence (subject_id)`,
  `CREATE INDEX IF NOT EXISTS gevt_created_idx ON graph_events (created_at)`,
  `CREATE INDEX IF NOT EXISTS gevt_type_idx    ON graph_events (type)`,
]

export function migrateLearningGraph(db: Database.Database): void {
  for (const sql of TABLES) db.exec(sql)
  for (const sql of INDEXES) db.exec(sql)
}
