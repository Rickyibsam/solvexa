CREATE TABLE IF NOT EXISTS solvexa_storage_objects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES solvexa_workspaces(id) ON DELETE CASCADE,
 uploaded_by text NOT NULL,
 object_key text NOT NULL UNIQUE,
 file_name text NOT NULL,
 content_type text NOT NULL,
 size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 0 AND 52428800),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solvexa_storage_objects_workspace_created_idx ON solvexa_storage_objects(workspace_id,created_at DESC);
