CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('association', 'education', 'other')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  location TEXT,
  memo TEXT,
  repeat_yearly INTEGER NOT NULL DEFAULT 0 CHECK (repeat_yearly IN (0, 1)),
  perspective TEXT CHECK (
    perspective IS NULL OR perspective IN ('financial', 'customer', 'process', 'growth')
  ),
  progress INTEGER CHECK (progress IS NULL OR (progress >= 0 AND progress <= 100)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
