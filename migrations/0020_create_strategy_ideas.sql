CREATE TABLE strategy_ideas (
  id TEXT PRIMARY KEY,
  perspective TEXT NOT NULL CHECK (perspective IN ('financial', 'customer', 'process', 'growth')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  author_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewing', 'adopted', 'archived')),
  chair_note TEXT,
  linked_metric_id TEXT,
  linked_event_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE idea_likes (
  idea_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  PRIMARY KEY (idea_id, member_email)
);
