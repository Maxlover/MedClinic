import sql from 'mssql';

export type ProcParam = string | number | boolean | Date | null;

const pool = new sql.ConnectionPool({
  server: process.env.DB_HOST!,
  database: process.env.DB_NAME ?? 'db_9b4298_clinicdb2',
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: { encrypt: true, trustServerCertificate: false },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
});

const connected = pool.connect();

export async function getPool() {
  return connected;
}

/**
 * Every procedure call goes through here. Session context is set on the SAME
 * connection as the call, so the acting user is never guessed and can never
 * come from the request body.
 */
export async function callProc<T = unknown>(
  name: string,
  params: Record<string, ProcParam> = {},
  actorUserId: string | null = null,
): Promise<T[]> {
  const p = await connected;
  const req = p.request();

  req.input('ActorUserID', sql.UniqueIdentifier, actorUserId);
  for (const [key, value] of Object.entries(params)) {
    req.input(key, value);
  }

  const ctx = p.request();
  ctx.input('uid', sql.UniqueIdentifier, actorUserId);
  await ctx.query(
    "EXEC sys.sp_set_session_context @key=N'MediClinicUserID', @value=@uid;",
  );

  const result = await req.execute(name);
  return (result.recordset ?? []) as T[];
}

export { sql };
