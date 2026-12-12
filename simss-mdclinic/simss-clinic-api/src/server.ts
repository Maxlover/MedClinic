import 'dotenv/config';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import bcrypt from 'bcrypt';
import { getPool, sql } from './db.js';
import { login, logout, refresh, verifyAccessToken, type SessionUser } from './auth.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

const app = Fastify({ logger: true });
await app.register(cors, {
  origin: process.env.FRONTEND_ORIGIN ?? true,
  credentials: true,
});

const bearer = (h: unknown): string | null =>
  typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : null;

async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<SessionUser | null> {
  const user = await verifyAccessToken(bearer(req.headers['authorization']) ?? '');
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORISED' });
    return null;
  }
  return user;
}

const requireRole = (role: SessionUser['role']) => async (req: FastifyRequest, reply: FastifyReply) => {
  const user = await requireUser(req, reply);
  if (!user) return;
  if (user.role !== role) {
    reply.code(403).send({ error: 'FORBIDDEN' });
    return;
  }
  req.user = user;
};

app.post('/auth/login', async (req, reply) => {
  const { username, password } = (req.body ?? {}) as Record<string, string>;
  if (!username || !password) return reply.code(400).send({ error: 'MISSING_CREDENTIALS' });
  const result = await login(username, password, req.ip, req.headers['user-agent'] ?? null);
  if (!result.ok) return reply.code(401).send(result);
  return result;
});

app.post('/auth/refresh', async (req, reply) => {
  const { refreshToken } = (req.body ?? {}) as Record<string, string>;
  if (!refreshToken) return reply.code(400).send({ error: 'MISSING_TOKEN' });
  const result = await refresh(refreshToken, req.ip, req.headers['user-agent'] ?? null);
  if (!result.ok) return reply.code(401).send(result);
  return result;
});

app.post('/auth/logout', async (req) => {
  const { refreshToken } = (req.body ?? {}) as Record<string, string>;
  if (refreshToken) await logout(refreshToken);
  return { ok: true };
});

app.get('/auth/me', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;
  return user;
});

app.post('/auth/change-password', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;
  const { currentPassword, newPassword } = (req.body ?? {}) as Record<string, string>;
  if (!currentPassword || !newPassword || newPassword.length < 12) {
    return reply.code(400).send({ error: 'WEAK_OR_MISSING_PASSWORD' });
  }

  const p = await getPool();
  const check = p.request();
  check.input('UserID', sql.UniqueIdentifier, user.userId);
  const r = await check.query<{ PasswordHash: string }>(
    'SELECT PasswordHash FROM dbo.Users WHERE UserID = @UserID',
  );

  const current = r.recordset[0];
  if (!current || !(await bcrypt.compare(currentPassword, current.PasswordHash))) {
    return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
  }

  const upd = p.request();
  upd.input('UserID', sql.UniqueIdentifier, user.userId);
  upd.input('Hash', sql.NVarChar(255), await bcrypt.hash(newPassword, 12));
  await upd.query(`
    UPDATE dbo.Users
       SET PasswordHash = @Hash, MustChangePassword = 0, UpdatedDate = getdate()
     WHERE UserID = @UserID`);

  const rev = p.request();
  rev.input('UserID', sql.UniqueIdentifier, user.userId);
  await rev.query(`
    UPDATE dbo.RefreshTokens
       SET RevokedDate = getdate(), RevokedReason = 'ADMIN_REVOKE'
     WHERE UserID = @UserID AND RevokedDate IS NULL`);

  return { ok: true };
});

/* ---- CLINIC_ADMIN only ---- */

app.post('/admin/users', { preHandler: requireRole('CLINIC_ADMIN') }, async (req, reply) => {
  const { username, email, fullName, password, roleCode } =
    (req.body ?? {}) as Record<string, string>;
  if (!username || !email || !fullName || !password || !roleCode) {
    return reply.code(400).send({ error: 'MISSING_FIELDS' });
  }
  if (password.length < 12) return reply.code(400).send({ error: 'WEAK_PASSWORD' });

  const p = await getPool();
  const dup = p.request();
  dup.input('Username', sql.VarChar(50), username);
  dup.input('Email', sql.NVarChar(100), email);
  const exists = await dup.query(
    'SELECT 1 AS x FROM dbo.Users WHERE Username = @Username OR Email = @Email',
  );
  if (exists.recordset.length) return reply.code(409).send({ error: 'ALREADY_EXISTS' });

  const ins = p.request();
  ins.input('RoleCode', sql.VarChar(30), roleCode);
  ins.input('Username', sql.VarChar(50), username);
  ins.input('Email', sql.NVarChar(100), email);
  ins.input('Hash', sql.NVarChar(255), await bcrypt.hash(password, 12));
  ins.input('FullName', sql.NVarChar(120), fullName);

  const created = await ins.query<{ UserID: string }>(`
    INSERT INTO dbo.Users
        (UserID, RoleID, Username, Email, PasswordHash, FullName,
         IsActive, IsEmailVerified, MustChangePassword, FailedLoginCount, CreatedDate)
    OUTPUT INSERTED.UserID
    SELECT NEWID(), r.RoleID, @Username, @Email, @Hash, @FullName, 1, 0, 1, 0, getdate()
      FROM dbo.Roles r WHERE r.RoleCode = @RoleCode`);

  if (!created.recordset[0]) return reply.code(400).send({ error: 'UNKNOWN_ROLE' });
  return { ok: true, userId: created.recordset[0].UserID };
});

app.patch('/admin/users/:id', { preHandler: requireRole('CLINIC_ADMIN') }, async (req, reply) => {
  const { id } = req.params as { id: string };
  const { roleCode, isActive, resetPassword } = (req.body ?? {}) as {
    roleCode?: string;
    isActive?: boolean;
    resetPassword?: string;
  };

  const p = await getPool();
  const upd = p.request();
  upd.input('UserID', sql.UniqueIdentifier, id);
  upd.input('RoleCode', sql.VarChar(30), roleCode ?? null);
  upd.input('IsActive', sql.Bit, isActive ?? null);
  upd.input(
    'Hash',
    sql.NVarChar(255),
    resetPassword ? await bcrypt.hash(resetPassword, 12) : null,
  );

  const r = await upd.query(`
    UPDATE dbo.Users
       SET RoleID = ISNULL((SELECT RoleID FROM dbo.Roles WHERE RoleCode = @RoleCode), RoleID),
           IsActive = ISNULL(@IsActive, IsActive),
           PasswordHash = ISNULL(@Hash, PasswordHash),
           MustChangePassword = CASE WHEN @Hash IS NULL THEN MustChangePassword ELSE 1 END,
           UpdatedDate = getdate()
     WHERE UserID = @UserID`);

  if (r.rowsAffected[0] === 0) return reply.code(404).send({ error: 'NOT_FOUND' });

  if (resetPassword || isActive === false) {
    const rev = p.request();
    rev.input('UserID', sql.UniqueIdentifier, id);
    await rev.query(`
      UPDATE dbo.RefreshTokens
         SET RevokedDate = getdate(), RevokedReason = 'ADMIN_REVOKE'
       WHERE UserID = @UserID AND RevokedDate IS NULL`);
  }

  return { ok: true };
});

await app.listen({ port: Number(process.env.PORT ?? 3001), host: '0.0.0.0' });
