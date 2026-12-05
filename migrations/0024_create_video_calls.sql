CREATE TABLE video_calls (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  scheduled_text TEXT,
  link TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE video_responses (
  call_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  response TEXT NOT NULL CHECK (response IN ('yes', 'no')),
  responded_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (call_id, member_id)
);
