import pg from "pg";
import { createDatabaseConnector } from "@aws-amplifygen3/db-js";

// numeric → number, int8 → number (event ids stay far below 2^53)
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export type Db = pg.PoolClient;

let poolPromise: Promise<pg.Pool> | null = null;

/**
 * One pool per server process. db-js resolves the connection:
 *  - under `aws amplifygen3 local run`: AMPLIFY_BACKEND_URL points at the local stack
 *  - deployed: AMPLIFY_BACKEND_BRANCH_ARN + AMPLIFY_DATABASE_* with a refreshing token
 *  - scripts/tests outside `local run`: NABIRA_LOCAL_BACKEND_URL (e.g. http://localhost:3001)
 */
export function getPool(): Promise<pg.Pool> {
  poolPromise ??= (async () => {
    const backendUrl = process.env.AMPLIFY_BACKEND_URL ? undefined : process.env.NABIRA_LOCAL_BACKEND_URL;
    const connector = createDatabaseConnector(
      backendUrl ? { backendUrl, local: process.env.NABIRA_LOCAL_FORCE === "true" ? true : undefined } : undefined,
    );
    const config = await connector.pgConfig();
    // Docker test only (docs/10-runbook.md): the stack reports its host-side address,
    // which a container on the stack's network reaches by container name instead.
    if (process.env.NABIRA_DB_HOST) config.host = process.env.NABIRA_DB_HOST;
    if (process.env.NABIRA_DB_PORT) config.port = Number(process.env.NABIRA_DB_PORT);
    const pool = new pg.Pool({ ...config, max: Number(process.env.NABIRA_DB_POOL_MAX ?? 5) });
    pool.on("error", (err) => console.error("[db] idle client error", err.message));
    return pool;
  })().catch((err) => {
    poolPromise = null; // let the next request retry
    throw err;
  });
  return poolPromise;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const pool = await getPool();
  const res = await pool.query<T>(text, params);
  return res.rows;
}

export async function withTx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (!poolPromise) return;
  const pool = await poolPromise;
  poolPromise = null;
  await pool.end();
}
