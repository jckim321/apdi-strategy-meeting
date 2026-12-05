CREATE TABLE bsc_monthly (
  metric_id TEXT NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  value REAL NOT NULL,
  PRIMARY KEY (metric_id, month)
);

ALTER TABLE bsc_metrics ADD COLUMN agg TEXT NOT NULL DEFAULT 'last' CHECK (agg IN ('sum', 'last'));
