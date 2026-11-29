ALTER TABLE meetings ADD COLUMN current_agenda_id TEXT;

CREATE TABLE recordings (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT,
  seq INTEGER NOT NULL,
  file_key TEXT NOT NULL,
  started_at TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (meeting_id, seq)
);
