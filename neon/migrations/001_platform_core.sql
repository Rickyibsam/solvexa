-- Solvexa platform core schema (additive migration).
CREATE TABLE IF NOT EXISTS solvexa_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_workspaces_owner_idx ON solvexa_workspaces(owner_user_id);
CREATE TABLE IF NOT EXISTS solvexa_workspace_members (
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,user_id)
);
CREATE TABLE IF NOT EXISTS solvexa_api_test_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  service_id text NOT NULL,
  service_name text NOT NULL,
  upstream_status integer,
  ok boolean NOT NULL DEFAULT false,
  elapsed_ms integer,
  content_type text,
  response_preview text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_api_test_runs_workspace_created_idx ON solvexa_api_test_runs(workspace_id,created_at DESC);
CREATE TABLE IF NOT EXISTS solvexa_workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  created_by text NOT NULL,
  name text NOT NULL,
  definition jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_workflows_workspace_updated_idx ON solvexa_workflows(workspace_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS solvexa_workflow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL REFERENCES solvexa_workflows(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  output jsonb,
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_workflow_runs_workspace_created_idx ON solvexa_workflow_runs(workspace_id,created_at DESC);
CREATE TABLE IF NOT EXISTS solvexa_monitor_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  created_by text NOT NULL,
  name text NOT NULL,
  url text NOT NULL,
  interval_seconds integer NOT NULL DEFAULT 300 CHECK (interval_seconds BETWEEN 60 AND 86400),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_monitor_targets_workspace_idx ON solvexa_monitor_targets(workspace_id,enabled);
CREATE TABLE IF NOT EXISTS solvexa_monitor_checks (
  id bigserial PRIMARY KEY,
  target_id uuid NOT NULL REFERENCES solvexa_monitor_targets(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('up','down')),
  http_status integer,
  latency_ms integer,
  error text,
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_monitor_checks_target_checked_idx ON solvexa_monitor_checks(target_id,checked_at DESC);
CREATE TABLE IF NOT EXISTS solvexa_research_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  created_by text NOT NULL,
  query text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed')),
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS solvexa_research_jobs_workspace_created_idx ON solvexa_research_jobs(workspace_id,created_at DESC);
