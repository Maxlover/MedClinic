import sql, { type ISqlType } from 'mssql';

export type ProcParam = string | number | boolean | Date | Buffer | null;
export type ProcOutputType = ISqlType | (() => ISqlType);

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
 * mssql has no overload for a Buffer, so a bare req.input() infers a type and
 * the bytes arrive mangled. Binary values are bound explicitly as
 * varbinary(max) - this is what patient photographs and documents travel as.
 */
function bindInput(req: sql.Request, key: string, value: ProcParam) {
  if (Buffer.isBuffer(value)) {
    req.input(key, sql.VarBinary(sql.MAX), value);
  } else {
    req.input(key, value);
  }
}

async function executeProc<T>(
  name: string,
  params: Record<string, ProcParam>,
  outputs: Record<string, ProcOutputType>,
  actorUserId: string | null,
): Promise<{ rows: T[]; outputs: Record<string, unknown> }> {
  const parts = name.split('.');
  if (
    parts.length > 2 ||
    parts.some((part) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(part))
  ) {
    throw new Error(`Invalid stored procedure name: ${name}`);
  }

  const procedure = parts.map((part) => `[${part}]`).join('.');
  const req = (await connected).request();
  req.input('MediClinicActorUserID', sql.UniqueIdentifier, actorUserId);

  const bindings = Object.entries(params).map(([key, value]) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`Invalid stored procedure parameter name: ${key}`);
    }
    bindInput(req, key, value);
    return `@${key} = @${key}`;
  });

  for (const [key, type] of Object.entries(outputs)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`Invalid stored procedure output name: ${key}`);
    }
    req.output(key, type);
    bindings.push(`@${key} = @${key} OUTPUT`);
  }

  const execute = `EXEC ${procedure} ${bindings.join(', ')};`;
  const batch = `
    EXEC sys.sp_set_session_context
      @key = N'MediClinicUserID', @value = @MediClinicActorUserID;
    BEGIN TRY
      ${execute}
    END TRY
    BEGIN CATCH
      EXEC sys.sp_set_session_context
        @key = N'MediClinicUserID', @value = NULL;
      THROW;
    END CATCH;
    EXEC sys.sp_set_session_context
      @key = N'MediClinicUserID', @value = NULL;
  `;
  const result = await req.query(batch);
  return {
    rows: (result.recordset ?? []) as T[],
    outputs: result.output,
  };
}

/**
 * Run procedures with actor context on the same connection as the call.
 */
export async function callProc<T = unknown>(
  name: string,
  params: Record<string, ProcParam> = {},
  actorUserId: string | null = null,
): Promise<T[]> {
  const result = await executeProc<T>(name, params, {}, actorUserId);
  return result.rows;
}

export async function callProcWithOutputs<T = unknown>(
  name: string,
  params: Record<string, ProcParam>,
  outputs: Record<string, ProcOutputType>,
  actorUserId: string | null = null,
): Promise<{ rows: T[]; outputs: Record<string, unknown> }> {
  return executeProc<T>(name, params, outputs, actorUserId);
}

export { sql };
