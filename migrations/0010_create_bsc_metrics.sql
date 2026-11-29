CREATE TABLE bsc_metrics (
  id TEXT PRIMARY KEY,
  year INTEGER NOT NULL,
  perspective TEXT NOT NULL CHECK (perspective IN ('financial', 'customer', 'process', 'growth')),
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  target REAL,
  actual REAL,
  show_amount INTEGER NOT NULL DEFAULT 1 CHECK (show_amount IN (0, 1)),
  why TEXT,
  auto_key TEXT,
  sort_no INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO bsc_metrics (id, year, perspective, name, unit, target, actual, show_amount, why, auto_key, sort_no)
VALUES
  ('bsc-2026-sales', 2026, 'financial', '총매출', '원', NULL, NULL, 0, '협회 매출이 늘면 Sub_HQ 정산 몫과 강사 혜택 재원이 함께 늡니다', NULL, 1),
  ('bsc-2026-margin', 2026, 'financial', '영업이익률', '%', NULL, NULL, 0, NULL, NULL, 2),
  ('bsc-2026-divers', 2026, 'customer', '신규 다이버 발급 수', '명', NULL, NULL, 1, NULL, NULL, 1),
  ('bsc-2026-active', 2026, 'customer', '강사 Active 유지율', '%', NULL, NULL, 1, NULL, NULL, 2),
  ('bsc-2026-subhq', 2026, 'process', 'Sub_HQ 신규 개설 수', '개', NULL, NULL, 1, NULL, NULL, 1),
  ('bsc-2026-decision', 2026, 'process', '결정 실행률', '%', NULL, NULL, 1, NULL, 'decision_rate', 2),
  ('bsc-2026-upgrade', 2026, 'growth', '강사 업그레이드 수', '명', NULL, NULL, 1, NULL, NULL, 1),
  ('bsc-2026-manual', 2026, 'growth', '매뉴얼 출간 수', '권', NULL, NULL, 1, NULL, NULL, 2);
