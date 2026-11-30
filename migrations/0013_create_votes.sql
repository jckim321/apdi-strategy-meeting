CREATE TABLE votes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  statement TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'post')),
  anonymous INTEGER NOT NULL DEFAULT 0 CHECK (anonymous IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  deadline TEXT,
  outcome TEXT CHECK (outcome IS NULL OR outcome IN ('passed', 'rejected', 'parked')),
  decision_id TEXT,
  yes INTEGER NOT NULL DEFAULT 0,
  abstain INTEGER NOT NULL DEFAULT 0,
  no INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE vote_voters (
  vote_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  PRIMARY KEY (vote_id, member_email)
);

CREATE TABLE vote_ballots (
  vote_id TEXT NOT NULL,
  ballot_key TEXT NOT NULL,
  member_email TEXT,
  choice TEXT NOT NULL CHECK (choice IN ('yes', 'abstain', 'no')),
  PRIMARY KEY (vote_id, ballot_key)
);
