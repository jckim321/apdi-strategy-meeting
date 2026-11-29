ALTER TABLE decisions ADD COLUMN perspective TEXT CHECK (
  perspective IS NULL OR perspective IN ('financial', 'customer', 'process', 'growth')
);

ALTER TABLE ai_drafts ADD COLUMN perspective TEXT CHECK (
  perspective IS NULL OR perspective IN ('financial', 'customer', 'process', 'growth')
);
