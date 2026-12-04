ALTER TABLE events ADD COLUMN key_plan INTEGER NOT NULL DEFAULT 0 CHECK (key_plan IN (0, 1));
ALTER TABLE events ADD COLUMN plan_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (plan_status IN ('confirmed', 'proposed'));
