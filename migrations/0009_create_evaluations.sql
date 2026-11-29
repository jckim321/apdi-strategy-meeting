ALTER TABLE meetings ADD COLUMN eval_published INTEGER NOT NULL DEFAULT 0;

CREATE TABLE evaluations (
  meeting_id TEXT NOT NULL,
  respondent_hash TEXT NOT NULL,
  prep INTEGER NOT NULL CHECK (prep BETWEEN 1 AND 5),
  discussion INTEGER NOT NULL CHECK (discussion BETWEEN 1 AND 5),
  time_mgmt INTEGER NOT NULL CHECK (time_mgmt BETWEEN 1 AND 5),
  clarity INTEGER NOT NULL CHECK (clarity BETWEEN 1 AND 5),
  best_agenda_id TEXT,
  wish TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (meeting_id, respondent_hash)
);

CREATE TABLE evaluation_respondents (
  meeting_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  PRIMARY KEY (meeting_id, member_email)
);
