ALTER TABLE action_items ADD COLUMN decision_id TEXT;
ALTER TABLE action_items ADD COLUMN volunteered INTEGER NOT NULL DEFAULT 0 CHECK (volunteered IN (0, 1));
ALTER TABLE action_items ADD COLUMN progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100);
ALTER TABLE action_items ADD COLUMN created_at TEXT;

CREATE TRIGGER action_items_stamp_created
AFTER INSERT ON action_items
FOR EACH ROW
WHEN NEW.created_at IS NULL
BEGIN
  UPDATE action_items SET created_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TABLE action_updates (
  id TEXT PRIMARY KEY,
  action_id TEXT NOT NULL,
  author_email TEXT NOT NULL,
  progress INTEGER NOT NULL CHECK (progress >= 0 AND progress <= 100),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
