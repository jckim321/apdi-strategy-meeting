CREATE TABLE pre_comments (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  author_email TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('opinion', 'question', 'data_request')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'reflected')),
  answer TEXT,
  answered_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
