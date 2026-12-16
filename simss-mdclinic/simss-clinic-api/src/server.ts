import 'dotenv/config';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import bcrypt from 'bcrypt';
import { getPool, callProc, callProcWithOutputs, sql } from './db.js';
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
await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

/* Check-in and logout POST with no body, while apiFetch always sets
   Content-Type: application/json. Fastify rejects an empty body otherwise,
   which reached the page as a 400 with no detail to display. */
app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return done(null, {});
  try {
    done(null, JSON.parse(text));
  } catch (err) {
    done(err as Error, undefined);
  }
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

const requireRole = (...roles: SessionUser['role'][]) =>
  async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await requireUser(req, reply);
    if (!user) return;
    if (!roles.includes(user.role)) {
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

app.get('/admin/users', { preHandler: requireRole('CLINIC_ADMIN') }, async () => {
  const p = await getPool();
  const r = await p.request().query(`
    SELECT u.UserID, u.Username, u.Email, u.FullName, u.IsActive,
           u.MustChangePassword, u.LastLoginDate, r.RoleCode
      FROM dbo.Users u
      JOIN dbo.Roles r ON r.RoleID = u.RoleID
     ORDER BY u.Username`);
  return r.recordset;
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

/* ---- Dashboard reads ---- */

app.get('/patients', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { term, page, pageSize } = req.query as Record<string, string>;
  return callProc('usp_SearchPatients', {
    Term: term ?? null,
    ActiveOnly: 1,
    Page: Number(page ?? 1),
    PageSize: Number(pageSize ?? 25),
  }, user.userId);
});

app.get('/schedule', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { date, physicianId } = req.query as Record<string, string>;
  return callProc('usp_GetDailySchedule', {
    ScheduleDate: date ?? null,
    PhysicianID: physicianId ?? null,
  }, user.userId);
});

/* Physicians available to the booking form. The daily schedule reports who is
   working on one date, which is not the same as who can be booked. */
app.get('/physicians', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const p = await getPool();
  const r = await p.request().query(`
    SELECT ph.PhysicianID,
           LTRIM(RTRIM(CONCAT(ph.LastName, N', ', ph.FirstName))) AS FullName,
           s.SpecializationName
      FROM dbo.Physicians ph
      JOIN dbo.Specializations s ON s.SpecializationID = ph.SpecializationID
     WHERE ph.IsActive = 1
     ORDER BY ph.LastName, ph.FirstName`);
  return r.recordset;
});

/* ---- Patients: register, detail, photo ---- */

app.post('/patients', {
  preHandler: requireRole('CLINIC_ADMIN', 'DOCTOR', 'NURSE', 'HR_OFFICER', 'EMPLOYEE'),
}, async (req, reply) => {
  const user = req.user!;
  const b = (req.body ?? {}) as Record<string, string>;

  if (!b.firstName || !b.lastName || !b.dateOfBirth || !b.contactNumber) {
    return reply.code(400).send({ error: 'MISSING_FIELDS' });
  }

  try {
    const result = await callProcWithOutputs('usp_RegisterPatient', {
      FirstName: b.firstName,
      LastName: b.lastName,
      MiddleName: b.middleName || null,
      DateOfBirth: b.dateOfBirth,
      Gender: b.gender || null,
      ContactNumber: b.contactNumber,
      Email: b.email || null,
      StreetAddress: b.streetAddress || null,
      BarangayCode: b.barangayCode || null,
      BarangayName: b.barangayName || null,
      CityMunicipalityCode: b.cityCode || null,
      CityMunicipalityName: b.cityName || null,
      ProvinceCode: b.provinceCode || null,
      ProvinceName: b.provinceName || null,
      RegionCode: b.regionCode || null,
      RegionName: b.regionName || null,
      PostalCode: b.postalCode || null,
      UserID: null,
      EmployeeNo: b.employeeNo || null,
      Department: b.department || null,
      Position: b.position || null,
      EmploymentType: b.employmentType || 'REGULAR',
      DateHired: b.dateHired || null,
      ActorUserID: user.userId,
    }, {
      PatientID: sql.UniqueIdentifier,
      PatientCode: sql.VarChar(20),
      Success: sql.Bit,
      Message: sql.NVarChar(400),
    }, user.userId);

    const { PatientID, PatientCode, Success, Message } = result.outputs;
    if (Success !== true) {
      const detail = typeof Message === 'string' ? Message : 'Patient registration failed.';
      const duplicate = /UNIQUE|duplicate|already in use/i.test(detail);
      return reply.code(duplicate ? 409 : 400).send({
        error: duplicate ? 'ALREADY_EXISTS' : 'REGISTRATION_FAILED',
        detail,
      });
    }

    return reply.code(201).send({ ok: true, PatientID, PatientCode });
  } catch (err) {
    const error = err as Error & { number?: number };
    if (error.number === 2601 || error.number === 2627) {
      return reply.code(409).send({
        error: 'ALREADY_EXISTS',
        detail: 'A patient with these details already exists. Review the information and try again.',
      });
    }

    req.log.error({ err }, 'Patient registration failed');
    return reply.code(500).send({
      error: 'REGISTRATION_FAILED',
      detail: 'We could not register this patient right now. Please try again.',
    });
  }
});

app.post('/patients/:id/photo', {
  preHandler: requireRole('CLINIC_ADMIN', 'DOCTOR', 'NURSE'),
}, async (req, reply) => {
  const user = req.user!;
  const { id } = req.params as { id: string };

  const file = await req.file();
  if (!file) return reply.code(400).send({ error: 'MISSING_FILE' });

  const buffer = await file.toBuffer();

  try {
    const result = await callProcWithOutputs('usp_SetPatientPhoto', {
      PatientID: id,
      Photo: buffer,
      ContentType: file.mimetype,
      FileName: file.filename,
      ActorUserID: user.userId,
    }, {
      ArchiveID: sql.UniqueIdentifier,
      Success: sql.Bit,
      Message: sql.NVarChar(400),
    }, user.userId);

    const { ArchiveID, Success, Message } = result.outputs;
    if (Success !== true) {
      const detail = typeof Message === 'string' ? Message : 'The photograph could not be stored.';
      return reply.code(400).send({ error: 'PHOTO_FAILED', detail });
    }

    return reply.code(201).send({ ok: true, archiveId: ArchiveID });
  } catch (err) {
    req.log.error({ err }, 'Patient photo upload failed');
    return reply.code(500).send({
      error: 'PHOTO_FAILED',
      detail: 'We could not store the photograph right now. Please try again.',
    });
  }
});

app.get('/patients/:id/chart', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { id } = req.params as { id: string };
  return callProc('usp_GetPatientChart', {
    PatientID: id,
    EncounterLimit: 10,
  }, user.userId);
});

/* ---- Appointments ---- */

app.post('/appointments', {
  preHandler: requireRole('CLINIC_ADMIN', 'DOCTOR', 'NURSE', 'HR_OFFICER', 'EMPLOYEE'),
}, async (req, reply) => {
  const user = req.user!;
  const b = (req.body ?? {}) as Record<string, string>;

  if (!b.patientId || !b.physicianId || !b.appointmentDate) {
    return reply.code(400).send({ error: 'MISSING_FIELDS' });
  }

  try {
    const result = await callProcWithOutputs('usp_BookAppointment', {
      PatientID: b.patientId,
      PhysicianID: b.physicianId,
      AppointmentDate: b.appointmentDate,
      StartTime: b.startTime || null,
      ReasonForVisit: b.reasonForVisit || null,
      ActorUserID: user.userId,
    }, {
      AppointmentID: sql.UniqueIdentifier,
      AppointmentNo: sql.VarChar(30),
      Success: sql.Bit,
      Message: sql.NVarChar(400),
    }, user.userId);

    const { AppointmentID, AppointmentNo, Success, Message } = result.outputs;
    if (Success !== true) {
      return reply.code(400).send({
        error: 'BOOKING_FAILED',
        detail: typeof Message === 'string' ? Message : 'The appointment could not be booked.',
      });
    }

    return reply.code(201).send({ ok: true, AppointmentID, AppointmentNo });
  } catch (err) {
    req.log.error({ err }, 'Appointment booking failed');
    return reply.code(500).send({
      error: 'BOOKING_FAILED',
      detail: 'We could not book this appointment right now. Please try again.',
    });
  }
});

app.get('/appointments', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { date } = req.query as Record<string, string>;

  const p = await getPool();
  const r = p.request();
  r.input('Date', sql.Date, date || null);

  const result = await r.query(`
    SELECT a.AppointmentID, a.AppointmentNo, a.AppointmentDate, a.StartTime,
           a.TimeStatus, a.StatusCode, a.ReasonForVisit,
           p.PatientCode,
           LTRIM(RTRIM(CONCAT(p.LastName, N', ', p.FirstName)))  AS PatientName,
           LTRIM(RTRIM(CONCAT(ph.LastName, N', ', ph.FirstName))) AS PhysicianName
      FROM dbo.Appointments a
      JOIN dbo.Patients   p  ON p.PatientID   = a.PatientID
      JOIN dbo.Physicians ph ON ph.PhysicianID = a.PhysicianID
     WHERE (@Date IS NOT NULL AND a.AppointmentDate = @Date)
        OR (@Date IS NULL AND a.AppointmentDate >= CAST(getdate() AS date))
     ORDER BY a.AppointmentDate DESC,
              CASE WHEN a.StartTime IS NULL THEN 1 ELSE 0 END,
              a.StartTime,
              PatientName`);

  return result.recordset;
});

app.get('/appointments/:id', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { id } = req.params as { id: string };
  const p = await getPool();
  const r = p.request();
  r.input('AppointmentID', sql.UniqueIdentifier, id);

  const result = await r.query(`
    SELECT a.AppointmentID, a.AppointmentNo, a.AppointmentDate, a.StartTime,
           a.StatusCode, a.PatientID, a.PhysicianID,
           p.PatientCode,
           LTRIM(RTRIM(CONCAT(p.LastName, N', ', p.FirstName))) AS PatientName,
           LTRIM(RTRIM(CONCAT(ph.LastName, N', ', ph.FirstName))) AS PhysicianName
      FROM dbo.Appointments a
      JOIN dbo.Patients p ON p.PatientID = a.PatientID
      JOIN dbo.Physicians ph ON ph.PhysicianID = a.PhysicianID
     WHERE a.AppointmentID = @AppointmentID`);

  if (!result.recordset[0]) {
    return reply.code(404).send({
      error: 'APPOINTMENT_NOT_FOUND',
      detail: 'This appointment could not be found.',
    });
  }

  return result.recordset[0];
});

app.post('/appointments/:id/check-in', {
  preHandler: requireRole('CLINIC_ADMIN', 'DOCTOR', 'NURSE', 'HR_OFFICER', 'EMPLOYEE'),
}, async (req, reply) => {
  const user = req.user!;
  const { id } = req.params as { id: string };

  try {
    /* Uses the procedure rather than inline SQL, so a refused check-in returns
       the procedure's own message instead of a silent zero-row update. */
    const result = await callProcWithOutputs('usp_CheckInAppointment', {
      AppointmentID: id,
      ActorUserID: user.userId,
    }, {
      Success: sql.Bit,
      Message: sql.NVarChar(400),
    }, user.userId);

    const { Success, Message } = result.outputs;
    if (Success !== true) {
      return reply.code(400).send({
        error: 'CHECK_IN_FAILED',
        detail: typeof Message === 'string' ? Message : 'Check-in failed.',
      });
    }

    return { ok: true };
  } catch (err) {
    req.log.error({ err }, 'Check-in failed');
    return reply.code(500).send({
      error: 'CHECK_IN_FAILED',
      detail: 'We could not check in this appointment right now.',
    });
  }
});

app.patch('/appointments/:id', {
  preHandler: requireRole('CLINIC_ADMIN', 'DOCTOR', 'NURSE'),
}, async (req, reply) => {
  const user = req.user!;
  const { id } = req.params as { id: string };
  const { statusCode } = (req.body ?? {}) as { statusCode?: string };

  if (!statusCode || !['CANCELLED', 'NO_SHOW', 'CONFIRMED'].includes(statusCode)) {
    return reply.code(400).send({ error: 'INVALID_STATUS' });
  }

  const p = await getPool();
  const r = p.request();
  r.input('AppointmentID', sql.UniqueIdentifier, id);
  r.input('StatusCode', sql.VarChar(20), statusCode);

  const result = await r.query(`
    UPDATE dbo.Appointments
       SET StatusCode = @StatusCode
     WHERE AppointmentID = @AppointmentID
       AND StatusCode NOT IN ('COMPLETED','CANCELLED')`);

  if (result.rowsAffected[0] === 0) {
    return reply.code(400).send({
      error: 'UPDATE_FAILED',
      detail: 'That appointment cannot be changed from its current state.',
    });
  }

  return { ok: true };
});

/* ---- Encounters ---- */

app.get('/diagnoses', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { term } = req.query as Record<string, string>;

  const p = await getPool();
  const r = p.request();
  r.input('Term', sql.NVarChar(100), term ? `%${term}%` : null);

  const result = await r.query(`
    SELECT TOP (50) DiagnosisID, ICDCode, Description
      FROM dbo.ICD10Diagnoses
     WHERE @Term IS NULL OR ICDCode LIKE @Term OR Description LIKE @Term
     ORDER BY ICDCode`);

  return result.recordset;
});

app.post('/encounters', {
  preHandler: requireRole('CLINIC_ADMIN', 'DOCTOR', 'NURSE'),
}, async (req, reply) => {
  const user = req.user!;
  const b = (req.body ?? {}) as Record<string, string>;

  if (!b.patientId || !b.physicianId || !b.chiefComplaint) {
    return reply.code(400).send({ error: 'MISSING_FIELDS' });
  }

  try {
    const result = await callProcWithOutputs('usp_CreateEncounter', {
      PatientID: b.patientId,
      PhysicianID: b.physicianId,
      ChiefComplaint: b.chiefComplaint,
      AppointmentID: b.appointmentId || null,
      SystolicBP: b.systolicBP ? Number(b.systolicBP) : null,
      DiastolicBP: b.diastolicBP ? Number(b.diastolicBP) : null,
      TemperatureCelsius: b.temperatureCelsius ? Number(b.temperatureCelsius) : null,
      HeartRateBPM: b.heartRateBPM ? Number(b.heartRateBPM) : null,
      PrimaryDiagnosisID: b.primaryDiagnosisId || null,
      ClinicalNotes: b.clinicalNotes || null,
      ActorUserID: user.userId,
    }, {
      EncounterID: sql.UniqueIdentifier,
      EncounterNo: sql.VarChar(30),
      Success: sql.Bit,
      Message: sql.NVarChar(400),
    }, user.userId);

    const { EncounterID, EncounterNo, Success, Message } = result.outputs;
    if (Success !== true) {
      return reply.code(400).send({
        error: 'ENCOUNTER_FAILED',
        detail: typeof Message === 'string' ? Message : 'The encounter could not be recorded.',
      });
    }

    return reply.code(201).send({ ok: true, EncounterID, EncounterNo });
  } catch (err) {
    req.log.error({ err }, 'Encounter creation failed');
    return reply.code(500).send({
      error: 'ENCOUNTER_FAILED',
      detail: 'We could not record this encounter right now. Please try again.',
    });
  }
});

/* ---- Patient chart ---- */

app.get('/patients/:id', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { id } = req.params as { id: string };

  const p = await getPool();
  const r = p.request();
  r.input('PatientID', sql.UniqueIdentifier, id);

  const result = await r.query(`
    SELECT p.PatientID, p.PatientCode, p.FirstName, p.MiddleName, p.LastName,
           p.DateOfBirth, p.Gender, p.ContactNumber, p.Email, p.IsActive,
           p.StreetAddress, p.BarangayCode, p.BarangayName,
           p.CityMunicipalityCode, p.CityMunicipalityName,
           p.ProvinceCode, p.ProvinceName, p.RegionCode, p.RegionName,
           p.PostalCode, p.AddressLine, p.PhotoArchiveID,
           DATEDIFF(year, p.DateOfBirth, getdate())
             - CASE WHEN DATEADD(year, DATEDIFF(year, p.DateOfBirth, getdate()), p.DateOfBirth) > getdate()
                    THEN 1 ELSE 0 END AS Age,
           h.BloodType, h.KnownAllergies, h.ChronicConditions, h.FamilyHistory,
           e.EmployeeNo, e.Department, e.Position, e.EmploymentType,
           e.DateHired, e.ImmediateSupervisor
      FROM dbo.Patients p
      LEFT JOIN dbo.PatientMedicalHistoryHeader h ON h.PatientID = p.PatientID
      LEFT JOIN dbo.EmployeeProfiles e ON e.PatientID = p.PatientID
     WHERE p.PatientID = @PatientID`);

  if (result.recordset.length === 0) {
    return reply.code(404).send({ error: 'NOT_FOUND' });
  }
  return result.recordset[0];
});

app.get('/patients/:id/encounters', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { id } = req.params as { id: string };

  const p = await getPool();
  const r = p.request();
  r.input('PatientID', sql.UniqueIdentifier, id);

  const result = await r.query(`
    SELECT e.EncounterID, e.EncounterNo, e.EncounterDate,
           e.SystolicBP, e.DiastolicBP, e.TemperatureCelsius, e.HeartRateBPM,
           e.ChiefComplaint, e.ClinicalNotes, e.StatusCode,
           LTRIM(RTRIM(CONCAT(ph.LastName, N', ', ph.FirstName))) AS PhysicianName,
           icd.ICDCode, icd.Description AS Diagnosis
      FROM dbo.PatientEncounters e
      JOIN dbo.Physicians ph ON ph.PhysicianID = e.PhysicianID
      LEFT JOIN dbo.ICD10Diagnoses icd ON icd.DiagnosisID = e.PrimaryDiagnosisID
     WHERE e.PatientID = @PatientID
     ORDER BY e.EncounterDate DESC`);

  return result.recordset;
});

app.get('/patients/:id/prescriptions', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { id } = req.params as { id: string };

  const p = await getPool();
  const r = p.request();
  r.input('PatientID', sql.UniqueIdentifier, id);

  const result = await r.query(`
    SELECT pr.PrescriptionNo, pr.PrescriptionDate, pr.StatusCode,
           pi.PrescriptionItemID, pi.DrugName, pi.Dosage, pi.Frequency,
           pi.DurationDays, pi.Instructions,
           pi.IsDispensed, pi.QuantityDispensed, pi.IsStockLinked
      FROM dbo.Prescriptions pr
      JOIN dbo.PrescriptionItems pi ON pi.PrescriptionID = pr.PrescriptionID
      JOIN dbo.PatientEncounters e ON e.EncounterID = pr.EncounterID
     WHERE e.PatientID = @PatientID
     ORDER BY pr.PrescriptionDate DESC, pi.DrugName`);

  return result.recordset;
});

/* Streams the stored photograph straight from DocumentArchive.FileContent,
   so the chart shows the picture without a separate file store. */
app.get('/patients/:id/photo', async (req, reply) => {
  const user = await requireUser(req, reply);
  if (!user) return;

  const { id } = req.params as { id: string };

  const p = await getPool();
  const r = p.request();
  r.input('PatientID', sql.UniqueIdentifier, id);

  const result = await r.query<{ FileContent: Buffer; ContentType: string }>(`
    SELECT d.FileContent, d.ContentType
      FROM dbo.Patients p
      JOIN dbo.DocumentArchive d ON d.DocumentArchiveID = p.PhotoArchiveID
     WHERE p.PatientID = @PatientID AND d.IsCurrent = 1`);

  const row = result.recordset[0];
  if (!row?.FileContent) return reply.code(404).send({ error: 'NO_PHOTO' });

  return reply
    .header('Content-Type', row.ContentType || 'image/jpeg')
    .header('Cache-Control', 'private, max-age=300')
    .send(row.FileContent);
});


await app.listen({ port: Number(process.env.PORT ?? 3001), host: '0.0.0.0' });
