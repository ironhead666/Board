import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { OperationalArea, UserProfile, UserRole } from '../src/types.ts';
import { db, hashPassword, hashToken, mapUserRow, verifyPassword } from './db.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  tokenHash?: string;
}

function createSessionForUser(userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 12); // 12h session
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return rawToken;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Invalid session token' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.expires_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }

  if (new Date(row.expires_at as string).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    res.status(401).json({ error: 'Session expired' });
    return;
  }

  if (!row.is_active) {
    res.status(403).json({ error: 'Account is disabled by administrator' });
    return;
  }

  req.user = mapUserRow(row);
  req.tokenHash = tokenHash;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: `Forbidden: requires role ${roles.join(' or ')}` });
      return;
    }
    next();
  };
}

export function hasAreaAccess(user: UserProfile, area: OperationalArea): boolean {
  if (user.role === 'Admin' || user.role === 'Manager') return true;
  if (user.role === 'User View Only') return false;
  return user.areas.includes(area);
}

export function registerAuthRoutes(app: import('express').Express): void {
  // Status check for first-run admin bootstrap
  app.get('/api/auth/status', (_req, res) => {
    const activeAdminCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM users WHERE role = 'Admin' AND is_active = 1 AND password_hash IS NOT NULL"
        )
        .get() as { c: number }
    ).c;

    const envConfigured = Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
    const needsAdminBootstrap = activeAdminCount === 0 && !envConfigured;

    res.json({
      needsAdminBootstrap,
      firstAdminEmail: '',
      smtpConfigured: false,
    });
  });

  // One-time atomic bootstrap for first Admin when env secret is unset
  app.post('/api/auth/bootstrap-admin', (req, res) => {
    if (process.env.ADMIN_INITIAL_PASSWORD?.trim()) {
      res.status(403).json({ error: 'Admin password is already managed by environment configuration' });
      return;
    }

    const { username, email, password, fullName } = req.body as {
      username?: string;
      email?: string | null;
      password?: string;
      fullName?: string;
    };
    if (!password || typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password minimal 8 karakter / minimum 8 characters' });
      return;
    }

    const cleanUsername = (username || 'admin').trim();
    if (!cleanUsername || cleanUsername.length < 3) {
      res.status(400).json({ error: 'Username minimal 3 karakter' });
      return;
    }

    const cleanEmail =
      typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;
    if (cleanEmail && !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Format email tidak valid' });
      return;
    }

    const now = new Date().toISOString();
    const newHash = hashPassword(password);
    const cleanName = (fullName || 'Administrator').trim() || 'Administrator';
    let targetUserId: number | null = null;

    const tx = db.transaction(() => {
      const activeAdminCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM users WHERE role = 'Admin' AND is_active = 1 AND password_hash IS NOT NULL"
          )
          .get() as { c: number }
      ).c;

      if (activeAdminCount > 0) {
        return;
      }

      const existing = db
        .prepare('SELECT id FROM users WHERE username = ?')
        .get(cleanUsername) as { id: number } | undefined;

      if (existing) {
        db.prepare(
          'UPDATE users SET password_hash = ?, full_name = ?, email = ?, role = ?, is_active = 1, last_login_at = ? WHERE id = ?'
        ).run(newHash, cleanName, cleanEmail, 'Admin', now, existing.id);
        targetUserId = existing.id;
      } else {
        const resInsert = db
          .prepare(
            `INSERT INTO users (username, email, full_name, password_hash, role, areas_json, is_active, preferred_lang, last_login_at, created_at)
             VALUES (?, ?, ?, ?, 'Admin', ?, 1, 'id', ?, ?)`
          )
          .run(
            cleanUsername,
            cleanEmail,
            cleanName,
            newHash,
            JSON.stringify(['Cigarette', 'Filter', 'Primary', 'IPM'] as OperationalArea[]),
            now,
            now
          );
        targetUserId = Number(resInsert.lastInsertRowid);
      }
    });

    try {
      tx();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Username atau email sudah terdaftar' });
        return;
      }
      res.status(500).json({ error: 'Gagal mengaktifkan akun Admin' });
      return;
    }

    if (targetUserId === null) {
      res.status(409).json({ error: 'Admin account has already been initialized' });
      return;
    }

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as Record<string, unknown>;
    const token = createSessionForUser(targetUserId);
    res.json({ token, user: mapUserRow(updated) });
  });

  // Login with username OR email + password (NO Google login, NO self-signup)
  app.post('/api/auth/login', (req, res) => {
    const { identifier, password, preferredLang } = req.body as {
      identifier?: string;
      password?: string;
      preferredLang?: 'id' | 'en' | 'ko';
    };

    if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Username/email dan password wajib diisi' });
      return;
    }

    const cleanId = identifier.trim();
    const userRow = db
      .prepare('SELECT * FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?)')
      .get(cleanId, cleanId) as Record<string, unknown> | undefined;

    if (!userRow || !userRow.password_hash) {
      res.status(401).json({ error: 'Username/email atau password tidak valid' });
      return;
    }

    if (!userRow.is_active) {
      res.status(403).json({ error: 'Akun dinonaktifkan. Hubungi Admin.' });
      return;
    }

    if (!verifyPassword(password, userRow.password_hash as string)) {
      res.status(401).json({ error: 'Username/email atau password tidak valid' });
      return;
    }

    const now = new Date().toISOString();
    const nextLang =
      preferredLang === 'en' || preferredLang === 'id' || preferredLang === 'ko'
        ? preferredLang
        : (userRow.preferred_lang as string);
    db.prepare('UPDATE users SET last_login_at = ?, preferred_lang = ? WHERE id = ?').run(now, nextLang, userRow.id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userRow.id) as Record<string, unknown>;
    const token = createSessionForUser(userRow.id as number);
    res.json({ token, user: mapUserRow(updated) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.tokenHash);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  app.patch('/api/auth/language', requireAuth, (req: AuthenticatedRequest, res) => {
    const { lang } = req.body as { lang?: 'id' | 'en' | 'ko' };
    if (lang !== 'id' && lang !== 'en' && lang !== 'ko') {
      res.status(400).json({ error: 'Invalid language' });
      return;
    }
    db.prepare('UPDATE users SET preferred_lang = ? WHERE id = ?').run(lang, req.user!.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });

  // Password resets are handled strictly by Admin via PATCH /api/users/:id (no email flow).

  // Admin-only User & Role Management
  app.get('/api/users', requireAuth, requireRole('Admin'), (_req, res) => {
    const rows = db.prepare('SELECT * FROM users ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    res.json({ users: rows.map(mapUserRow) });
  });

  app.post('/api/users', requireAuth, requireRole('Admin'), (req, res) => {
    const { username, email, fullName, password, role, areas } = req.body as {
      username?: string;
      email?: string | null;
      fullName?: string;
      password?: string;
      role?: UserRole;
      areas?: OperationalArea[];
    };

    if (!username || !fullName || !password || !role) {
      res.status(400).json({ error: 'Username, nama lengkap, password, dan role wajib diisi' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password minimal 8 karakter' });
      return;
    }
    const cleanEmail =
      typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;
    if (cleanEmail && !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Format email tidak valid' });
      return;
    }
    const validRoles: UserRole[] = ['Admin', 'Manager', 'User PIC', 'User View Only'];
    if (!validRoles.includes(role)) {
      res.status(400).json({ error: 'Role tidak valid' });
      return;
    }

    const validAreas: OperationalArea[] = ['Cigarette', 'Filter', 'Primary', 'IPM'];
    const cleanAreas = Array.isArray(areas) ? areas.filter((a) => validAreas.includes(a)) : [];

    try {
      const now = new Date().toISOString();
      const result = db
        .prepare(
          `INSERT INTO users (username, email, full_name, password_hash, role, areas_json, is_active, preferred_lang, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, 'id', ?)`
        )
        .run(
          username.trim(),
          cleanEmail,
          fullName.trim(),
          hashPassword(password),
          role,
          JSON.stringify(cleanAreas),
          now
        );

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid) as Record<string, unknown>;
      res.status(201).json({ user: mapUserRow(created) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Username atau email sudah terdaftar' });
        return;
      }
      res.status(500).json({ error: 'Gagal membuat akun pengguna' });
    }
  });

  app.patch('/api/users/:id', requireAuth, requireRole('Admin'), (req: AuthenticatedRequest, res) => {
    const userId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan' });
      return;
    }

    const { fullName, email, role, areas, isActive, newPassword } = req.body as {
      fullName?: string;
      email?: string | null;
      role?: UserRole;
      areas?: OperationalArea[];
      isActive?: boolean;
      newPassword?: string;
    };

    const validRoles: UserRole[] = ['Admin', 'Manager', 'User PIC', 'User View Only'];
    const nextRole = role && validRoles.includes(role) ? role : (existing.role as UserRole);
    const validAreas: OperationalArea[] = ['Cigarette', 'Filter', 'Primary', 'IPM'];
    const nextAreas = Array.isArray(areas)
      ? JSON.stringify(areas.filter((a) => validAreas.includes(a)))
      : (existing.areas_json as string);
    const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : (existing.is_active as number);
    const nextName = fullName && fullName.trim() ? fullName.trim() : (existing.full_name as string);

    let nextEmail = (existing.email as string | null) ?? null;
    if (email !== undefined) {
      nextEmail = typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;
      if (nextEmail && !nextEmail.includes('@')) {
        res.status(400).json({ error: 'Format email tidak valid' });
        return;
      }
    }

    // Prevent disabling self or removing last Admin
    if (userId === req.user!.id && (nextActive === 0 || nextRole !== 'Admin')) {
      res.status(400).json({ error: 'Tidak dapat menonaktifkan atau menurunkan role Admin diri sendiri' });
      return;
    }

    if (newPassword !== undefined && newPassword !== '') {
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Password baru minimal 8 karakter' });
        return;
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
    }

    try {
      db.prepare(
        'UPDATE users SET full_name = ?, email = ?, role = ?, areas_json = ?, is_active = ? WHERE id = ?'
      ).run(nextName, nextEmail, nextRole, nextAreas, nextActive, userId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Email sudah digunakan akun lain' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui akun pengguna' });
      return;
    }

    if (nextActive === 0) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });
}
