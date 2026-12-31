import { Pool, type PoolClient } from "pg";

const connectionString = process.env.DATABASE_URL;
export const dbConfigured = Boolean(connectionString);
export const pool = connectionString
  ? new Pool({
      connectionString,
      ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
    })
  : null;

export async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new Error("DATABASE_URL is not configured.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function ensureWorkspace(userId: string, name: string) {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [userId]);
    const existing = await client.query(
      "SELECT w.id, w.name, m.role FROM solvexa_workspaces w JOIN solvexa_workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.created_at LIMIT 1",
      [userId],
    );
    if (existing.rows[0]) return existing.rows[0];
    const created = await client.query(
      "INSERT INTO solvexa_workspaces(name,owner_user_id) VALUES($1,$2) RETURNING id,name",
      [name || "My workspace", userId],
    );
    await client.query(
      "INSERT INTO solvexa_workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner')",
      [created.rows[0].id, userId],
    );
    return { ...created.rows[0], role: "owner" };
  });
}
