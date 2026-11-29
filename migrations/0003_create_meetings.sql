CREATE TABLE meetings (
  id TEXT PRIMARY KEY,
  round INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  location TEXT,
  online_url TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TRIGGER meetings_assign_round
AFTER INSERT ON meetings
FOR EACH ROW
WHEN NEW.round = 0
BEGIN
  UPDATE meetings
  SET round = (
    SELECT IFNULL(MAX(round), 0) + 1 FROM meetings WHERE id != NEW.id
  )
  WHERE id = NEW.id;
END;

CREATE TABLE attendance (
  meeting_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  response TEXT NOT NULL CHECK (response IN ('yes', 'no')),
  PRIMARY KEY (meeting_id, member_email)
);
