CREATE TABLE agendas (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  order_no INTEGER NOT NULL,
  title TEXT NOT NULL,
  presenter_email TEXT,
  minutes INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('report', 'discussion', 'decision')),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'parked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
