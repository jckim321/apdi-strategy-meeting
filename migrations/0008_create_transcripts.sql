CREATE TABLE transcripts (
  recording_id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE ai_drafts (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'decision', 'action', 'unresolved')),
  content TEXT NOT NULL,
  owner_email TEXT,
  due_date TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'applied', 'discarded')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
