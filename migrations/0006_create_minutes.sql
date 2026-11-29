CREATE TABLE minutes (
  meeting_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
  confirmed_at TEXT
);

CREATE TABLE agenda_summaries (
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  PRIMARY KEY (meeting_id, agenda_id)
);

CREATE TABLE decisions (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE action_items (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  task TEXT NOT NULL,
  owner_email TEXT,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done', 'delayed'))
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  author_email TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
