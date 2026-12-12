import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getPool, sql } from './db.js';

const ACCESS_MINUTES = Number(process.env.ACCESS_TOKEN_MINUTES ?? 15);
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_DAYS ?? 30);
const JWT_SECRET = process.env.JWT_SECRET!;
const MAX_FAILED = 5;
const LOCKOUT_MINUTES = 15;

export type Role =
  | 'CLINIC_ADMIN' | 'DOCTOR' | 'NURSE' | 'HR_OFFICER' | 'EMPLOYEE' | 'PATIENT';

export interface SessionUser {
  userId: string;
  username: string;
  email: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

interface UserRow {
  UserID: string;
  Username: string;
  Email: string;
  PasswordHash: string;
  FullName: string;
  RoleCode: Role;
  IsActive: boolean;
  MustChangePassword: boolean;
  FailedLoginCount: number;
  LockoutEnd: Date | null;
}

const hashToken = (t: string) =>
  crypto.createHash('sha256').update(t).digest('hex');

function issueAccessToken(user: SessionUser): string {
  return jwt.sign(
    { sub: user.userId, role: user.role, username: user.username },
    JWT_SECRET,
    { expiresIn: `${ACCESS_MINUTES}m` },
  );
}

/** Load the session from the database, so a deactivated account dies at once. */
export async function verifyAccessToken(token: string): Promise<SessionUser | null> {
  try {
    const payload = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    const p = await getPool();
    const req = p.request();
    req.input('UserID', sql.UniqueIdentifier, payload.sub as string);
    const r = await req.execute('usp_GetUserSession');
    return (r.recordset?.[0] as SessionUser) ?? null;
  } catch {
    return null;
  }
}

/** Sign in. Honours lockout, counts failures, stamps LastLoginDate. */
export async function login(
  username: string, password: string, ip: string | null, userAgent: string | null,
) {
  const p = await getPool();
  const req = p.request();
  req.input('Username', sql.VarChar(50), username);

  const r = await req.query<UserRow>(`
    SELECT TOP 1 u.UserID, u.Username, u.Email, u.PasswordHash, u.FullName,
           r.RoleCode, u.IsActive, u.MustChangePassword,
           u.FailedLoginCount, u.LockoutEnd
      FROM dbo.Users u
      JOIN dbo.Roles r ON r.RoleID = u.RoleID
     WHERE u.Username = @Username`);

  const user = r.recordset[0];
  const invalid = { ok: false as const, error: 'INVALID_CREDENTIALS' as const };
  if (!user || !user.IsActive) return invalid;

  if (user.LockoutEnd && user.LockoutEnd > new Date()) {
    return { ok: false as const, error: 'LOCKED_OUT' as const, until: user.LockoutEnd };
  }

  if (!(await bcrypt.compare(password, user.PasswordHash))) {
    const failed = user.FailedLoginCount + 1;
    const lock = failed >= MAX_FAILED
      ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000)
      : null;
    const upd = p.request();
    upd.input('UserID', sql.UniqueIdentifier, user.UserID);
    upd.input('Failed', sql.Int, failed);
    upd.input('Lock', sql.DateTime2, lock);
    await upd.query(`
      UPDATE dbo.Users SET FailedLoginCount = @Failed, LockoutEnd = @Lock
       WHERE UserID = @UserID`);
    return invalid;
  }

  const ok = p.request();
  ok.input('UserID', sql.UniqueIdentifier, user.UserID);
  await ok.query(`
    UPDATE dbo.Users
       SET FailedLoginCount = 0, LockoutEnd = NULL, LastLoginDate = getdate()
     WHERE UserID = @UserID`);

  const sessionUser: SessionUser = {
    userId: user.UserID,
    username: user.Username,
    email: user.Email,
    fullName: user.FullName,
    role: user.RoleCode,
    mustChangePassword: user.MustChangePassword,
  };

  const refreshToken = crypto.randomBytes(32).toString('base64url');
  const ins = p.request();
  ins.input('UserID', sql.UniqueIdentifier, user.UserID);
  ins.input('Hash', sql.VarChar(64), hashToken(refreshToken));
  ins.input('Expires', sql.DateTime2, new Date(Date.now() + REFRESH_DAYS * 86_400_000));
  ins.input('Ip', sql.VarChar(45), ip);
  ins.input('UA', sql.NVarChar(255), userAgent);
  await ins.query(`
    INSERT INTO dbo.RefreshTokens
        (RefreshTokenID, UserID, TokenHash, ExpiresDate, CreatedByIp, UserAgent)
    VALUES (NEWID(), @UserID, @Hash, @Expires, @Ip, @UA)`);

  return {
    ok: true as const,
    accessToken: issueAccessToken(sessionUser),
    refreshToken,
    user: sessionUser,
  };
}

/** Rotate, and treat a replayed token as theft. */
export async function refresh(
  presented: string, ip: string | null, userAgent: string | null,
) {
  const p = await getPool();
  const req = p.request();
  req.input('Hash', sql.VarChar(64), hashToken(presented));

  const r = await req.query<{
    RefreshTokenID: string; UserID: string; ExpiresDate: Date; RevokedDate: Date | null;
    Username: string; Email: string; FullName: string;
    RoleCode: Role; IsActive: boolean; MustChangePassword: boolean;
  }>(`
    SELECT t.RefreshTokenID, t.UserID, t.ExpiresDate, t.RevokedDate,
           u.Username, u.Email, u.FullName, u.IsActive, u.MustChangePassword,
           r.RoleCode
      FROM dbo.RefreshTokens t
      JOIN dbo.Users u ON u.UserID = t.UserID
      JOIN dbo.Roles r ON r.RoleID = u.RoleID
     WHERE t.TokenHash = @Hash`);

  const row = r.recordset[0];
  if (!row) return { ok: false as const, error: 'INVALID_TOKEN' as const };

  if (row.RevokedDate) {
    const kill = p.request();
    kill.input('UserID', sql.UniqueIdentifier, row.UserID);
    await kill.query(`
      UPDATE dbo.RefreshTokens
         SET RevokedDate = getdate(), RevokedReason = 'REUSE_DETECTED'
       WHERE UserID = @UserID AND RevokedDate IS NULL`);
    return { ok: false as const, error: 'TOKEN_REUSED' as const };
  }

  if (row.ExpiresDate <= new Date())
    return { ok: false as const, error: 'TOKEN_EXPIRED' as const };
  if (!row.IsActive)
    return { ok: false as const, error: 'ACCOUNT_INACTIVE' as const };

  const sessionUser: SessionUser = {
    userId: row.UserID,
    username: row.Username,
    email: row.Email,
    fullName: row.FullName,
    role: row.RoleCode,
    mustChangePassword: row.MustChangePassword,
  };

  const nextToken = crypto.randomBytes(32).toString('base64url');
  const tx = new sql.Transaction(p);
  await tx.begin();
  try {
    const ins = new sql.Request(tx);
    ins.input('UserID', sql.UniqueIdentifier, row.UserID);
    ins.input('Hash', sql.VarChar(64), hashToken(nextToken));
    ins.input('Expires', sql.DateTime2, new Date(Date.now() + REFRESH_DAYS * 86_400_000));
    ins.input('Ip', sql.VarChar(45), ip);
    ins.input('UA', sql.NVarChar(255), userAgent);
    const inserted = await ins.query<{ RefreshTokenID: string }>(`
      INSERT INTO dbo.RefreshTokens
          (RefreshTokenID, UserID, TokenHash, ExpiresDate, CreatedByIp, UserAgent)
      OUTPUT INSERTED.RefreshTokenID
      VALUES (NEWID(), @UserID, @Hash, @Expires, @Ip, @UA)`);

    const upd = new sql.Request(tx);
    upd.input('PrevID', sql.UniqueIdentifier, row.RefreshTokenID);
    upd.input('NextID', sql.UniqueIdentifier, inserted.recordset[0]!.RefreshTokenID);

    await upd.query(`
      UPDATE dbo.RefreshTokens
         SET RevokedDate = getdate(), RevokedReason = 'ROTATED', ReplacedByID = @NextID
       WHERE RefreshTokenID = @PrevID`);

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return {
    ok: true as const,
    accessToken: issueAccessToken(sessionUser),
    refreshToken: nextToken,
    user: sessionUser,
  };
}

/** Logout revokes only the presented token, so other devices stay signed in. */
export async function logout(presented: string) {
  const p = await getPool();
  const req = p.request();
  req.input('Hash', sql.VarChar(64), hashToken(presented));
  await req.query(`
    UPDATE dbo.RefreshTokens
       SET RevokedDate = getdate(), RevokedReason = 'LOGOUT'
     WHERE TokenHash = @Hash AND RevokedDate IS NULL`);
}
