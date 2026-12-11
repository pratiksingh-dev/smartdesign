-- Paths: a flow can branch (persona, new or repeat user, KYC route…). A path is an ordered subset
-- of the flow's steps. Its numbers can come from one segment of the imported data.
CREATE TABLE flow_paths (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  segment TEXT,                       -- value in the data's segment column; NULL = everyone
  position INT NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX flow_paths_flow ON flow_paths (flow_id, position);
CREATE TABLE path_steps (
  path_id UUID NOT NULL REFERENCES flow_paths(id) ON DELETE CASCADE,
  step_id UUID NOT NULL REFERENCES flow_steps(id) ON DELETE CASCADE,
  PRIMARY KEY (path_id, step_id)
);

-- A step can hold several screens per platform: the main one (lowest position), plus states such
-- as errors or sheets, and screens that only one path shows.
ALTER TABLE step_screens DROP CONSTRAINT step_screens_step_id_platform_key;
ALTER TABLE step_screens ADD COLUMN title TEXT;
ALTER TABLE step_screens ADD COLUMN position INT NOT NULL DEFAULT 0;
ALTER TABLE step_screens ADD COLUMN path_id UUID REFERENCES flow_paths(id) ON DELETE SET NULL;
CREATE INDEX step_screens_step ON step_screens (step_id, platform, position);

-- Numbers can be split by a segment (e.g. employment type). '' = everyone.
ALTER TABLE step_metrics ADD COLUMN segment TEXT NOT NULL DEFAULT '';
ALTER TABLE step_metrics DROP CONSTRAINT step_metrics_pkey;
ALTER TABLE step_metrics ADD PRIMARY KEY (step_id, platform, day, segment);
