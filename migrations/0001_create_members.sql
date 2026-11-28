CREATE TABLE members (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('chair', 'member')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'blocked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO members (email, name, role, status)
VALUES ('jckim321@gmail.com', '대표', 'chair', 'active');
