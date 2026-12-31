-- SOLVEXA operational alerts and mobile projects.
CREATE TABLE IF NOT EXISTS solvexa_monitor_alerts (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES solvexa_monitor_targets(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('queued','sent','failed')),
  channel text NOT NULL CHECK (channel IN ('email','webhook')),
  destination text NOT NULL,
  message text NOT NULL,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS solvexa_monitor_alerts_workspace_created_idx ON solvexa_monitor_alerts(workspace_id,created_at DESC);
CREATE TABLE IF NOT EXISTS solvexa_notification_settings (
  workspace_id uuid PRIMARY KEY REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  alert_email text,
  webhook_url text,
  email_enabled boolean NOT NULL DEFAULT false,
  webhook_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS solvexa_mobile_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
  created_by text NOT NULL,
  name text NOT NULL,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_mobile_projects_workspace_updated_idx ON solvexa_mobile_projects(workspace_id,updated_at DESC);
