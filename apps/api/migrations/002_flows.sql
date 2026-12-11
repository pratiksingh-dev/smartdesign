-- Version 1: company accounts, products, flows with one funnel each, metrics imported from Tableau,
-- research and hypotheses on flow steps, comments, activity and notifications.

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

-- owner and admin manage the organization and are admins of every product; member needs a product grant.
CREATE TABLE org_members (
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  platforms TEXT[] NOT NULL DEFAULT ARRAY['android', 'ios', 'web'],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE product_members (
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  PRIMARY KEY (product_id, user_id)
);

CREATE TABLE invites (
  token TEXT PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  org_role TEXT NOT NULL DEFAULT 'member',
  product_role TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ
);

CREATE TABLE flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT 'General',
  description TEXT,
  owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
  tableau_view_id TEXT,
  tableau_mapping JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE flow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  position INT NOT NULL,
  name TEXT NOT NULL,
  -- the step's name as it appears in the Tableau view or CSV, when different
  source_label TEXT
);
CREATE INDEX flow_steps_flow ON flow_steps (flow_id, position);

CREATE TABLE step_screens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  step_id UUID NOT NULL REFERENCES flow_steps(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  image_file TEXT,
  figma_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (step_id, platform)
);

-- People reaching a step per platform per day, as imported.
CREATE TABLE step_metrics (
  step_id UUID NOT NULL REFERENCES flow_steps(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  day DATE NOT NULL,
  users INT NOT NULL,
  PRIMARY KEY (step_id, platform, day)
);

CREATE TABLE imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  label TEXT,
  rows INT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tableau_connections (
  product_id UUID PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  server_url TEXT NOT NULL,
  site TEXT NOT NULL DEFAULT '',
  token_name TEXT NOT NULL,
  token_secret TEXT NOT NULL,
  api_version TEXT NOT NULL DEFAULT '3.21',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  step_id UUID REFERENCES flow_steps(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('user', 'market')),
  source_type TEXT NOT NULL DEFAULT 'other',
  source_label TEXT,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unlinked' CHECK (status IN ('unlinked', 'suggested', 'confirmed')),
  reason TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ideas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  step_id UUID NOT NULL REFERENCES flow_steps(id) ON DELETE CASCADE,
  statement TEXT NOT NULL,
  expected TEXT,
  figma_url TEXT,
  status TEXT NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'designing', 'shipped')),
  shipped_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('flow', 'step')),
  target_id UUID NOT NULL,
  parent_id UUID REFERENCES comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  author_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX comments_target ON comments (target_type, target_id);

CREATE TABLE activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  summary TEXT NOT NULL,
  link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activity_product ON activity (product_id, created_at DESC);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);
