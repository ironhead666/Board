import type { Express } from 'express';
import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AdminChatArea,
  AdminChatCategory,
  AdminChatMessage,
  AdminChatPriority,
  AdminChatStatus,
  AdminChatThread,
  UserProfile,
  UserRole,
} from '../src/types.ts';
import { type AuthenticatedRequest, requireAuth } from './auth.ts';
import { db, hashToken, mapUserRow } from './db.ts';

const VALID_AREAS: AdminChatArea[] = ['Cigarette', 'Filter', 'Primary', 'IPM', 'System'];
const VALID_CATEGORIES: AdminChatCategory[] = [
  'Bug / Error',
  'Data Correction',
  'Access & Account',
  'Feature / UI',
  'Other',
];
const VALID_PRIORITIES: AdminChatPriority[] = ['Low', 'Normal', 'Urgent'];
const VALID_STATUSES: AdminChatStatus[] = ['Open', 'In Progress', 'Resolved', 'Closed'];

function mapThreadRow(row: Record<string, unknown>): AdminChatThread {
  return {
    id: row.id as number,
    ticketCode: row.ticket_code as string,
    userId: row.user_id as number,
    username: row.username as string,
    userFullName: row.user_full_name as string,
    userRole: row.user_role as UserRole,
    area: row.area as AdminChatArea,
    category: row.category as AdminChatCategory,
    priority: row.priority as AdminChatPriority,
    subject: row.subject as string,
    status: row.status as AdminChatStatus,
    lastMessagePreview: (row.last_message_preview as string) || '',
    lastMessageAt: row.last_message_at as string,
    unreadForAdmin: Number(row.unread_for_admin || 0),
    unreadForUser: Number(row.unread_for_user || 0),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapMessageRow(row: Record<string, unknown>): AdminChatMessage {
  return {
    id: row.id as number,
    threadId: row.thread_id as number,
    senderId: row.sender_id as number,
    senderUsername: row.sender_username as string,
    senderName: row.sender_name as string,
    senderRole: row.sender_role as UserRole,
    isAdminReply: Boolean(row.is_admin_reply),
    body: row.body as string,
    createdAt: row.created_at as string,
  };
}

function generateTicketCode(): string {
  const year = new Date().getUTCFullYear();
  const prefix = `REQ-${year}-`;
  const row = db
    .prepare(
      `SELECT ticket_code FROM admin_chat_threads
       WHERE ticket_code LIKE ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(`${prefix}%`) as { ticket_code: string } | undefined;

  let seq = 1;
  if (row?.ticket_code) {
    const tail = Number(row.ticket_code.slice(prefix.length));
    if (Number.isFinite(tail) && tail >= 1) {
      seq = tail + 1;
    }
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

function authenticateRawToken(rawToken: string): UserProfile | null {
  const clean = rawToken.trim();
  if (!clean) return null;
  const tokenHash = hashToken(clean);
  const row = db
    .prepare(
      `SELECT s.expires_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (new Date(row.expires_at as string).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (!row.is_active) return null;
  return mapUserRow(row);
}

interface AuthedSocket {
  ws: WebSocket;
  user: UserProfile;
  alive: boolean;
}

const activeClients = new Set<AuthedSocket>();

function getOnlineAdminCount(): number {
  const adminIds = new Set<number>();
  for (const client of activeClients) {
    if (client.user.role === 'Admin' && client.ws.readyState === WebSocket.OPEN) {
      adminIds.add(client.user.id);
    }
  }
  return adminIds.size;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastPresence(): void {
  const onlineAdmins = getOnlineAdminCount();
  for (const client of activeClients) {
    sendJson(client.ws, {
      event: 'chat:presence',
      onlineAdmins,
    });
  }
}

function broadcastToThreadAudience(
  threadOwnerUserId: number,
  event: string,
  data: Record<string, unknown>
): void {
  for (const client of activeClients) {
    if (client.user.role === 'Admin' || client.user.id === threadOwnerUserId) {
      sendJson(client.ws, { event, ...data });
    }
  }
}

function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser or same-origin tools
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim()
      ?.toLowerCase();
    const reqHost = (req.headers.host || '').toLowerCase();
    let appUrlHost = '';
    if (process.env.APP_URL) {
      try {
        appUrlHost = new URL(process.env.APP_URL).host.toLowerCase();
      } catch {
        appUrlHost = '';
      }
    }
    return (
      originHost === reqHost ||
      (Boolean(forwardedHost) && originHost === forwardedHost) ||
      (Boolean(appUrlHost) && originHost === appUrlHost)
    );
  } catch {
    return false;
  }
}

export function attachAdminChatWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws/admin-chat') {
      return; // leave other upgrade paths alone
    }

    if (!isAllowedOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  // Periodic keep-alive ping to drop dead connections cleanly
  const pingInterval = setInterval(() => {
    for (const client of activeClients) {
      if (!client.alive) {
        activeClients.delete(client);
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      client.ws.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(pingInterval);
  });

  wss.on('connection', (ws) => {
    let authedClient: AuthedSocket | null = null;

    // Require client auth frame within 10s
    const authTimeout = setTimeout(() => {
      if (!authedClient) {
        ws.close(4401, 'Authentication timeout');
      }
    }, 10000);

    ws.on('pong', () => {
      if (authedClient) authedClient.alive = true;
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { event: 'error', message: 'Invalid JSON payload' });
        return;
      }

      if (!authedClient) {
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const user = authenticateRawToken(msg.token);
          if (!user) {
            clearTimeout(authTimeout);
            ws.close(4401, 'Invalid session');
            return;
          }
          clearTimeout(authTimeout);
          authedClient = { ws, user, alive: true };
          activeClients.add(authedClient);
          sendJson(ws, {
            event: 'chat:ready',
            userId: user.id,
            onlineAdmins: getOnlineAdminCount(),
          });
          broadcastPresence();
        } else {
          sendJson(ws, { event: 'error', message: 'Authenticate first' });
        }
        return;
      }

      if (msg.type === 'ping') {
        sendJson(ws, { event: 'pong' });
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (authedClient) {
        const wasAdmin = authedClient.user.role === 'Admin';
        activeClients.delete(authedClient);
        if (wasAdmin) {
          broadcastPresence();
        }
      }
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      if (authedClient) {
        activeClients.delete(authedClient);
      }
    });
  });
}

function getUnreadTotalForUser(user: UserProfile): number {
  if (user.role === 'Admin') {
    const row = db
      .prepare('SELECT COALESCE(SUM(unread_for_admin), 0) AS total FROM admin_chat_threads')
      .get() as { total: number };
    return Number(row.total || 0);
  }
  const row = db
    .prepare(
      'SELECT COALESCE(SUM(unread_for_user), 0) AS total FROM admin_chat_threads WHERE user_id = ?'
    )
    .get(user.id) as { total: number };
  return Number(row.total || 0);
}

export function registerAdminChatRoutes(app: Express): void {
  // Unread badge count for navigation sidebar
  app.get('/api/admin-chat/unread-count', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      unreadCount: getUnreadTotalForUser(req.user!),
      onlineAdmins: getOnlineAdminCount(),
    });
  });

  // List threads: Admin sees all requests, non-Admin sees only their own requests
  app.get('/api/admin-chat/threads', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const rows =
      user.role === 'Admin'
        ? (db
            .prepare(
              `SELECT * FROM admin_chat_threads
               ORDER BY last_message_at DESC, id DESC`
            )
            .all() as Array<Record<string, unknown>>)
        : (db
            .prepare(
              `SELECT * FROM admin_chat_threads
               WHERE user_id = ?
               ORDER BY last_message_at DESC, id DESC`
            )
            .all(user.id) as Array<Record<string, unknown>>);

    res.json({
      threads: rows.map(mapThreadRow),
      unreadCount: getUnreadTotalForUser(user),
      onlineAdmins: getOnlineAdminCount(),
    });
  });

  // Create a new repair request thread with initial message
  app.post('/api/admin-chat/threads', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const body = req.body as {
      subject?: unknown;
      area?: unknown;
      category?: unknown;
      priority?: unknown;
      message?: unknown;
    };

    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const area = (typeof body.area === 'string' ? body.area : 'System') as AdminChatArea;
    const category = (
      typeof body.category === 'string' ? body.category : 'Bug / Error'
    ) as AdminChatCategory;
    const priority = (
      typeof body.priority === 'string' ? body.priority : 'Normal'
    ) as AdminChatPriority;

    if (subject.length < 3 || subject.length > 140) {
      res.status(400).json({ error: 'Subject harus 3–140 karakter' });
      return;
    }
    if (message.length < 1 || message.length > 2000) {
      res.status(400).json({ error: 'Pesan harus 1–2000 karakter' });
      return;
    }
    if (!VALID_AREAS.includes(area)) {
      res.status(400).json({ error: 'Area tidak valid' });
      return;
    }
    if (!VALID_CATEGORIES.includes(category)) {
      res.status(400).json({ error: 'Kategori tidak valid' });
      return;
    }
    if (!VALID_PRIORITIES.includes(priority)) {
      res.status(400).json({ error: 'Prioritas tidak valid' });
      return;
    }

    const now = new Date().toISOString();
    const preview = message.slice(0, 120);
    const isAdminCreator = user.role === 'Admin';

    let createdThread!: AdminChatThread;
    let createdMessage!: AdminChatMessage;

    const tx = db.transaction(() => {
      const ticketCode = generateTicketCode();
      const threadRes = db
        .prepare(
          `INSERT INTO admin_chat_threads (
            ticket_code, user_id, username, user_full_name, user_role,
            area, category, priority, subject, status,
            last_message_preview, last_message_at,
            unread_for_admin, unread_for_user, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, 0, ?, ?)`
        )
        .run(
          ticketCode,
          user.id,
          user.username,
          user.fullName,
          user.role,
          area,
          category,
          priority,
          subject,
          preview,
          now,
          isAdminCreator ? 0 : 1,
          now,
          now
        );

      const threadId = Number(threadRes.lastInsertRowid);
      const msgRes = db
        .prepare(
          `INSERT INTO admin_chat_messages (
            thread_id, sender_id, sender_username, sender_name, sender_role,
            is_admin_reply, body, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          threadId,
          user.id,
          user.username,
          user.fullName,
          user.role,
          isAdminCreator ? 1 : 0,
          message,
          now
        );

      const threadRow = db
        .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
        .get(threadId) as Record<string, unknown>;
      const msgRow = db
        .prepare('SELECT * FROM admin_chat_messages WHERE id = ?')
        .get(msgRes.lastInsertRowid) as Record<string, unknown>;

      createdThread = mapThreadRow(threadRow);
      createdMessage = mapMessageRow(msgRow);
    });

    tx();

    broadcastToThreadAudience(createdThread.userId, 'chat:thread_created', {
      thread: createdThread,
      message: createdMessage,
    });

    res.status(201).json({ thread: createdThread, message: createdMessage });
  });

  // Get messages in a thread & clear caller's unread counter
  app.get('/api/admin-chat/threads/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const threadId = Number(req.params.id);
    if (!Number.isInteger(threadId) || threadId <= 0) {
      res.status(400).json({ error: 'ID percakapan tidak valid' });
      return;
    }

    const threadRow = db
      .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
      .get(threadId) as Record<string, unknown> | undefined;

    if (!threadRow) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }

    const user = req.user!;
    const ownerId = threadRow.user_id as number;
    if (user.role !== 'Admin' && ownerId !== user.id) {
      res.status(403).json({ error: 'Akses ditolak' });
      return;
    }

    const wasUnread =
      user.role === 'Admin'
        ? Number(threadRow.unread_for_admin || 0) > 0
        : Number(threadRow.unread_for_user || 0) > 0;

    if (wasUnread) {
      if (user.role === 'Admin') {
        db.prepare('UPDATE admin_chat_threads SET unread_for_admin = 0 WHERE id = ?').run(threadId);
      } else {
        db.prepare('UPDATE admin_chat_threads SET unread_for_user = 0 WHERE id = ?').run(threadId);
      }
    }

    const updatedThreadRow = db
      .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
      .get(threadId) as Record<string, unknown>;
    const messageRows = db
      .prepare('SELECT * FROM admin_chat_messages WHERE thread_id = ? ORDER BY id ASC')
      .all(threadId) as Array<Record<string, unknown>>;

    const thread = mapThreadRow(updatedThreadRow);
    if (wasUnread) {
      broadcastToThreadAudience(ownerId, 'chat:thread_updated', { thread });
    }

    res.json({
      thread,
      messages: messageRows.map(mapMessageRow),
      unreadCount: getUnreadTotalForUser(user),
    });
  });

  // Send a message into an existing thread
  app.post('/api/admin-chat/threads/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const threadId = Number(req.params.id);
    if (!Number.isInteger(threadId) || threadId <= 0) {
      res.status(400).json({ error: 'ID percakapan tidak valid' });
      return;
    }

    const bodyRaw = (req.body as { body?: unknown }).body;
    const body = typeof bodyRaw === 'string' ? bodyRaw.trim() : '';
    if (body.length < 1 || body.length > 2000) {
      res.status(400).json({ error: 'Pesan harus 1–2000 karakter' });
      return;
    }

    const threadRow = db
      .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
      .get(threadId) as Record<string, unknown> | undefined;

    if (!threadRow) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }

    const user = req.user!;
    const ownerId = threadRow.user_id as number;
    if (user.role !== 'Admin' && ownerId !== user.id) {
      res.status(403).json({ error: 'Akses ditolak' });
      return;
    }

    const currentStatus = threadRow.status as AdminChatStatus;
    if (currentStatus === 'Closed' && user.role !== 'Admin') {
      res.status(400).json({ error: 'Tiket sudah ditutup. Buat request baru atau hubungi Admin.' });
      return;
    }

    const now = new Date().toISOString();
    const isAdminReply = user.role === 'Admin';
    const preview = body.slice(0, 120);
    // If Admin replies to an Open thread, automatically move it to In Progress.
    // If user replies to a Resolved thread, reopen it automatically.
    let nextStatus = currentStatus;
    if (isAdminReply && currentStatus === 'Open') {
      nextStatus = 'In Progress';
    } else if (!isAdminReply && currentStatus === 'Resolved') {
      nextStatus = 'Open';
    }

    let createdMessage!: AdminChatMessage;
    let updatedThread!: AdminChatThread;

    const tx = db.transaction(() => {
      const msgRes = db
        .prepare(
          `INSERT INTO admin_chat_messages (
            thread_id, sender_id, sender_username, sender_name, sender_role,
            is_admin_reply, body, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          threadId,
          user.id,
          user.username,
          user.fullName,
          user.role,
          isAdminReply ? 1 : 0,
          body,
          now
        );

      if (isAdminReply) {
        db.prepare(
          `UPDATE admin_chat_threads
           SET status = ?, last_message_preview = ?, last_message_at = ?,
               unread_for_user = unread_for_user + 1, unread_for_admin = 0, updated_at = ?
           WHERE id = ?`
        ).run(nextStatus, preview, now, now, threadId);
      } else {
        db.prepare(
          `UPDATE admin_chat_threads
           SET status = ?, last_message_preview = ?, last_message_at = ?,
               unread_for_admin = unread_for_admin + 1, unread_for_user = 0, updated_at = ?
           WHERE id = ?`
        ).run(nextStatus, preview, now, now, threadId);
      }

      const msgRow = db
        .prepare('SELECT * FROM admin_chat_messages WHERE id = ?')
        .get(msgRes.lastInsertRowid) as Record<string, unknown>;
      const tRow = db
        .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
        .get(threadId) as Record<string, unknown>;

      createdMessage = mapMessageRow(msgRow);
      updatedThread = mapThreadRow(tRow);
    });

    tx();

    broadcastToThreadAudience(ownerId, 'chat:message_created', {
      thread: updatedThread,
      message: createdMessage,
    });

    res.status(201).json({ thread: updatedThread, message: createdMessage });
  });

  // Update ticket status or priority
  app.patch('/api/admin-chat/threads/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
    const threadId = Number(req.params.id);
    if (!Number.isInteger(threadId) || threadId <= 0) {
      res.status(400).json({ error: 'ID percakapan tidak valid' });
      return;
    }

    const threadRow = db
      .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
      .get(threadId) as Record<string, unknown> | undefined;

    if (!threadRow) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }

    const user = req.user!;
    const ownerId = threadRow.user_id as number;
    if (user.role !== 'Admin' && ownerId !== user.id) {
      res.status(403).json({ error: 'Akses ditolak' });
      return;
    }

    const body = req.body as { status?: unknown; priority?: unknown };
    let nextStatus = threadRow.status as AdminChatStatus;
    let nextPriority = threadRow.priority as AdminChatPriority;

    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !VALID_STATUSES.includes(body.status as AdminChatStatus)) {
        res.status(400).json({ error: 'Status tidak valid' });
        return;
      }
      const requested = body.status as AdminChatStatus;
      // Non-admin owners can only close a ticket or reopen a resolved/closed one
      if (user.role !== 'Admin' && requested !== 'Closed' && requested !== 'Open') {
        res.status(403).json({ error: 'Hanya Admin yang dapat mengubah status ke In Progress/Resolved' });
        return;
      }
      nextStatus = requested;
    }

    if (body.priority !== undefined) {
      if (user.role !== 'Admin') {
        res.status(403).json({ error: 'Hanya Admin yang dapat mengubah prioritas' });
        return;
      }
      if (
        typeof body.priority !== 'string' ||
        !VALID_PRIORITIES.includes(body.priority as AdminChatPriority)
      ) {
        res.status(400).json({ error: 'Prioritas tidak valid' });
        return;
      }
      nextPriority = body.priority as AdminChatPriority;
    }

    const now = new Date().toISOString();
    db.prepare(
      'UPDATE admin_chat_threads SET status = ?, priority = ?, updated_at = ? WHERE id = ?'
    ).run(nextStatus, nextPriority, now, threadId);

    const updatedRow = db
      .prepare('SELECT * FROM admin_chat_threads WHERE id = ?')
      .get(threadId) as Record<string, unknown>;
    const updatedThread = mapThreadRow(updatedRow);

    broadcastToThreadAudience(ownerId, 'chat:thread_updated', { thread: updatedThread });

    res.json({ thread: updatedThread });
  });
}
