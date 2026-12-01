CREATE TABLE slide_questions (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  slide_id TEXT NOT NULL,
  page_no INTEGER NOT NULL,
  author_email TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
  answer TEXT,
  answered_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
