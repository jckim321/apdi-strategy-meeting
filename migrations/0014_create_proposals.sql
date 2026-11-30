CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('report', 'discussion', 'decision')),
  minutes_est INTEGER NOT NULL,
  proposer_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'adopted', 'rejected')),
  adopted_meeting_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE proposal_likes (
  proposal_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  PRIMARY KEY (proposal_id, member_email)
);

CREATE TABLE proposal_seen (
  proposal_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  PRIMARY KEY (proposal_id, member_email)
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
