import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  MessageSquarePlus,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { adminChatSocket } from '../adminChatSocket';
import { apiFetch } from '../api';
import { pickLang, translations } from '../i18n';
import type {
  AdminChatArea,
  AdminChatCategory,
  AdminChatMessage,
  AdminChatPriority,
  AdminChatStatus,
  AdminChatThread,
  Language,
  UserProfile,
} from '../types';

interface AdminChatViewProps {
  lang: Language;
  user: UserProfile;
  onUnreadChange: (count: number) => void;
}

const ALL_AREAS: AdminChatArea[] = ['Cigarette', 'Filter', 'Primary', 'IPM', 'System'];
const ALL_CATEGORIES: AdminChatCategory[] = [
  'Bug / Error',
  'Data Correction',
  'Access & Account',
  'Feature / UI',
  'Other',
];
const ALL_PRIORITIES: AdminChatPriority[] = ['Low', 'Normal', 'Urgent'];
const ALL_STATUSES: AdminChatStatus[] = ['Open', 'In Progress', 'Resolved', 'Closed'];

function formatTimestamp(iso: string, lang: Language): string {
  const locale = lang === 'ko' ? 'ko-KR' : lang === 'id' ? 'id-ID' : 'en-GB';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const todayIso = new Date().toISOString().slice(0, 10);
  if (iso.slice(0, 10) === todayIso) {
    return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return d.toLocaleDateString(locale, { day: '2-digit', month: 'short' });
}

export const AdminChatView: React.FC<AdminChatViewProps> = ({ lang, user, onUnreadChange }) => {
  const t = translations[lang];
  const isAdmin = user.role === 'Admin';

  const [threads, setThreads] = useState<AdminChatThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AdminChatMessage[]>([]);
  const [onlineAdmins, setOnlineAdmins] = useState<number>(0);

  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AdminChatStatus>('ALL');
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Create Request Modal
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState<{
    subject: string;
    area: AdminChatArea;
    category: AdminChatCategory;
    priority: AdminChatPriority;
    message: string;
  }>({
    subject: '',
    area: (user.areas[0] || 'System') as AdminChatArea,
    category: 'Data Correction',
    priority: 'Normal',
    message: '',
  });

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedThreadIdRef = useRef<number | null>(null);
  selectedThreadIdRef.current = selectedThreadId;

  const statusLabel = useCallback(
    (s: AdminChatStatus) => {
      switch (s) {
        case 'Open':
          return t.chatStatusOpen;
        case 'In Progress':
          return t.chatStatusInProgress;
        case 'Resolved':
          return t.chatStatusResolved;
        case 'Closed':
          return t.chatStatusClosed;
      }
    },
    [t]
  );

  const priorityLabel = useCallback(
    (p: AdminChatPriority) => {
      switch (p) {
        case 'Low':
          return t.chatPriorityLow;
        case 'Normal':
          return t.chatPriorityNormal;
        case 'Urgent':
          return t.chatPriorityUrgent;
      }
    },
    [t]
  );

  const categoryLabel = (c: AdminChatCategory) => {
    switch (c) {
      case 'Bug / Error':
        return pickLang(lang, 'Bug / Error', 'Bug / Error', '버그 / 오류');
      case 'Data Correction':
        return pickLang(lang, 'Koreksi Data', 'Data Correction', '데이터 수정');
      case 'Access & Account':
        return pickLang(lang, 'Akses & Akun', 'Access & Account', '계정 및 권한');
      case 'Feature / UI':
        return pickLang(lang, 'Fitur / Tampilan', 'Feature / UI', '기능 / 화면');
      case 'Other':
        return pickLang(lang, 'Lainnya', 'Other', '기타');
    }
  };

  const computeTotalUnread = useCallback(
    (list: AdminChatThread[]) =>
      list.reduce((sum, item) => sum + (isAdmin ? item.unreadForAdmin : item.unreadForUser), 0),
    [isAdmin]
  );

  const upsertThread = useCallback(
    (incoming: AdminChatThread) => {
      setThreads((prev) => {
        const next = [incoming, ...prev.filter((item) => item.id !== incoming.id)];
        next.sort(
          (a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt) || b.id - a.id
        );
        onUnreadChange(computeTotalUnread(next));
        return next;
      });
    },
    [computeTotalUnread, onUnreadChange]
  );

  const loadThreads = useCallback(async () => {
    setLoadingThreads(true);
    setError(null);
    try {
      const res = await apiFetch<{
        threads: AdminChatThread[];
        unreadCount: number;
        onlineAdmins: number;
      }>('/api/admin-chat/threads');
      setThreads(res.threads);
      setOnlineAdmins(res.onlineAdmins);
      onUnreadChange(res.unreadCount);
      if (res.threads.length > 0 && !selectedThreadIdRef.current) {
        // Keep unselected on small mobile screens so list shows cleanly; auto-select on desktop
        if (window.innerWidth >= 1024) {
          setSelectedThreadId(res.threads[0].id);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : pickLang(lang, 'Gagal memuat percakapan.', 'Failed to load conversations.', '대화를 불러오지 못했습니다.')
      );
    } finally {
      setLoadingThreads(false);
    }
  }, [lang, onUnreadChange]);

  const loadMessages = useCallback(
    async (threadId: number) => {
      setLoadingMessages(true);
      setError(null);
      try {
        const res = await apiFetch<{
          thread: AdminChatThread;
          messages: AdminChatMessage[];
          unreadCount: number;
        }>(`/api/admin-chat/threads/${threadId}/messages`);
        setMessages(res.messages);
        upsertThread(res.thread);
        onUnreadChange(res.unreadCount);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : pickLang(lang, 'Gagal memuat pesan.', 'Failed to load messages.', '메시지를 불러오지 못했습니다.')
        );
      } finally {
        setLoadingMessages(false);
      }
    },
    [lang, onUnreadChange, upsertThread]
  );

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (selectedThreadId !== null) {
      loadMessages(selectedThreadId);
    } else {
      setMessages([]);
    }
  }, [selectedThreadId, loadMessages]);

  // Real-time WebSocket subscription (idempotent merges by id)
  useEffect(() => {
    const unsubscribe = adminChatSocket.subscribe((evt) => {
      if (evt.event === 'chat:ready' || evt.event === 'chat:presence') {
        setOnlineAdmins(evt.onlineAdmins);
        if (evt.event === 'chat:ready') {
          // Resync after reconnect
          loadThreads();
          if (selectedThreadIdRef.current !== null) {
            loadMessages(selectedThreadIdRef.current);
          }
        }
        return;
      }

      if (evt.event === 'chat:thread_created') {
        upsertThread(evt.thread);
        if (selectedThreadIdRef.current === evt.thread.id) {
          setMessages((prev) =>
            prev.some((m) => m.id === evt.message.id) ? prev : [...prev, evt.message]
          );
        }
        return;
      }

      if (evt.event === 'chat:message_created') {
        upsertThread(evt.thread);
        if (selectedThreadIdRef.current === evt.thread.id) {
          setMessages((prev) =>
            prev.some((m) => m.id === evt.message.id) ? prev : [...prev, evt.message]
          );
          // Mark read immediately if viewer is currently reading this thread and message is from the other side
          const incomingForMe = isAdmin ? !evt.message.isAdminReply : evt.message.isAdminReply;
          if (incomingForMe) {
            apiFetch<{ thread: AdminChatThread; unreadCount: number }>(
              `/api/admin-chat/threads/${evt.thread.id}/messages`
            )
              .then((res) => {
                upsertThread(res.thread);
                onUnreadChange(res.unreadCount);
              })
              .catch(() => {
                // ignore background read-receipt failure
              });
          }
        }
        return;
      }

      if (evt.event === 'chat:thread_updated') {
        upsertThread(evt.thread);
      }
    });

    adminChatSocket.connect();
    return unsubscribe;
  }, [isAdmin, loadMessages, loadThreads, onUnreadChange, upsertThread]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedThreadId]);

  const selectedThread = useMemo(
    () => threads.find((item) => item.id === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.ticketCode.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        item.userFullName.toLowerCase().includes(q) ||
        item.username.toLowerCase().includes(q)
      );
    });
  }, [threads, search, statusFilter]);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setError(null);
    setCreating(true);
    try {
      const res = await apiFetch<{ thread: AdminChatThread; message: AdminChatMessage }>(
        '/api/admin-chat/threads',
        {
          method: 'POST',
          body: JSON.stringify(createForm),
        }
      );
      upsertThread(res.thread);
      setSelectedThreadId(res.thread.id);
      setMessages([res.message]);
      setShowCreate(false);
      setCreateForm({
        subject: '',
        area: (user.areas[0] || 'System') as AdminChatArea,
        category: 'Data Correction',
        priority: 'Normal',
        message: '',
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : pickLang(lang, 'Gagal mengirim request.', 'Failed to submit request.', '요청을 전송하지 못했습니다.')
      );
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedThread || !replyText.trim() || sendingReply) return;
    const text = replyText.trim();
    setSendingReply(true);
    setError(null);
    try {
      const res = await apiFetch<{ thread: AdminChatThread; message: AdminChatMessage }>(
        `/api/admin-chat/threads/${selectedThread.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body: text }),
        }
      );
      setReplyText('');
      upsertThread(res.thread);
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : pickLang(lang, 'Gagal mengirim pesan.', 'Failed to send message.', '메시지를 전송하지 못했습니다.')
      );
    } finally {
      setSendingReply(false);
    }
  };

  const handleUpdateMeta = async (payload: {
    status?: AdminChatStatus;
    priority?: AdminChatPriority;
  }) => {
    if (!selectedThread) return;
    setError(null);
    try {
      const res = await apiFetch<{ thread: AdminChatThread }>(
        `/api/admin-chat/threads/${selectedThread.id}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
      upsertThread(res.thread);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : pickLang(lang, 'Gagal memperbarui status.', 'Failed to update status.', '상태를 업데이트하지 못했습니다.')
      );
    }
  };

  const statusTextColor = (s: AdminChatStatus) => {
    switch (s) {
      case 'Open':
        return 'text-blue-700 dark:text-blue-400';
      case 'In Progress':
        return 'text-amber-700 dark:text-amber-400';
      case 'Resolved':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'Closed':
        return 'text-slate-500 dark:text-slate-400';
    }
  };

  const priorityDotColor = (p: AdminChatPriority) => {
    switch (p) {
      case 'Urgent':
        return 'bg-red-500';
      case 'Normal':
        return 'bg-blue-500';
      case 'Low':
        return 'bg-slate-400';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t.chatTitle}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.chatSubtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span
              className={`w-2 h-2 rounded-full ${
                onlineAdmins > 0 ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
              }`}
            />
            <span>{onlineAdmins > 0 ? t.chatAdminOnline : t.chatAdminOffline}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>{t.chatNewRequestBtn}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-500 hover:text-red-700 dark:hover:text-red-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Two-Pane Chat Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100vh-260px)] min-h-[520px]">
        {/* Left Thread List */}
        <div
          className={`lg:col-span-4 border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 ${
            selectedThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.chatSearchPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {(['ALL', ...ALL_STATUSES] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {st === 'ALL' ? t.chatAllStatuses : statusLabel(st)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loadingThreads ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t.loading}
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-3">
                <p>{t.chatEmptyList}</p>
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="px-3.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40"
                >
                  {t.chatNewRequestBtn}
                </button>
              </div>
            ) : (
              filteredThreads.map((item) => {
                const unread = isAdmin ? item.unreadForAdmin : item.unreadForUser;
                const isSelected = item.id === selectedThreadId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedThreadId(item.id)}
                    className={`w-full text-left p-3.5 transition-colors space-y-1.5 ${
                      isSelected
                        ? 'bg-slate-100/90 dark:bg-slate-800/80'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${priorityDotColor(item.priority)}`} />
                        <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                          {item.ticketCode}
                        </span>
                        <span className={`font-medium ${statusTextColor(item.status)}`}>
                          · {statusLabel(item.status)}
                        </span>
                      </div>
                      <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums shrink-0">
                        {formatTimestamp(item.lastMessageAt, lang)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.subject}
                      </div>
                      {unread > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold font-mono flex items-center justify-center shrink-0">
                          {unread}
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.lastMessagePreview}
                    </div>

                    <div className="text-[10px] text-slate-400 dark:text-slate-500 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {item.area} · {categoryLabel(item.category)}
                      </span>
                      {isAdmin && (
                        <span className="font-mono truncate shrink-0">{item.userFullName}</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Conversation Pane */}
        <div
          className={`lg:col-span-8 flex flex-col min-h-0 ${
            selectedThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400 space-y-3">
              <p className="max-w-sm">{t.chatEmptySelect}</p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>{t.chatNewRequestBtn}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedThreadId(null)}
                    className="lg:hidden mt-0.5 p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    aria-label="Back to list"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {selectedThread.ticketCode}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {selectedThread.subject}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedThread.userFullName} ({selectedThread.userRole}) · {selectedThread.area} ·{' '}
                      {categoryLabel(selectedThread.category)} · {priorityLabel(selectedThread.priority)}
                    </div>
                  </div>
                </div>

                {/* Controls */}
                <div className="flex items-center gap-2 shrink-0">
                  {isAdmin ? (
                    <>
                      <select
                        aria-label={t.chatPriorityLabel}
                        value={selectedThread.priority}
                        onChange={(e) =>
                          handleUpdateMeta({ priority: e.target.value as AdminChatPriority })
                        }
                        className="px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        {ALL_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {priorityLabel(p)}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={t.statusLabel}
                        value={selectedThread.status}
                        onChange={(e) =>
                          handleUpdateMeta({ status: e.target.value as AdminChatStatus })
                        }
                        className="px-2 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        {ALL_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {statusLabel(s)}
                          </option>
                        ))}
                      </select>
                    </>
                  ) : selectedThread.status === 'Closed' ? (
                    <button
                      type="button"
                      onClick={() => handleUpdateMeta({ status: 'Open' })}
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40"
                    >
                      {t.chatReopenBtn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleUpdateMeta({ status: 'Closed' })}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t.chatCloseTicketBtn}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Message Timeline */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/50 dark:bg-slate-950/40">
                {loadingMessages ? (
                  <div className="text-center text-xs text-slate-500 dark:text-slate-400 py-8">
                    {t.loading}
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === user.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-1.5 mb-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {msg.isAdminReply && (
                            <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          )}
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {isMine ? t.chatYouLabel : msg.senderName}
                          </span>
                          {msg.isAdminReply && (
                            <span className="text-blue-700 dark:text-blue-400 font-medium">
                              · {t.chatRoleAdminLabel}
                            </span>
                          )}
                          <span className="font-mono tabular-nums text-[10px]">
                            {formatTimestamp(msg.createdAt, lang)}
                          </span>
                        </div>
                        <div
                          className={`max-w-[82%] rounded-xl px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                            isMine
                              ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                              : msg.isAdminReply
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-blue-200 dark:border-blue-800/70'
                              : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {msg.body}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply Input */}
              <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
                {selectedThread.status === 'Closed' && !isAdmin ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
                    {t.chatClosedNotice}
                  </div>
                ) : (
                  <form onSubmit={handleSendReply} className="flex items-end gap-2.5">
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendReply();
                        }
                      }}
                      placeholder={
                        isAdmin ? t.chatReplyPlaceholderAdmin : t.chatReplyPlaceholder
                      }
                      className="flex-1 resize-none px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                    <button
                      type="submit"
                      disabled={sendingReply || !replyText.trim()}
                      className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{t.chatSendBtn}</span>
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create Repair Request Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.chatNewRequestBtn}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateRequest} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.chatSubjectLabel}
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={createForm.subject}
                  onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })}
                  placeholder={t.chatSubjectPlaceholder}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.chatAreaLabel}
                  </label>
                  <select
                    value={createForm.area}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, area: e.target.value as AdminChatArea })
                    }
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {ALL_AREAS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.chatCategoryLabel}
                  </label>
                  <select
                    value={createForm.category}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        category: e.target.value as AdminChatCategory,
                      })
                    }
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.chatPriorityLabel}
                  </label>
                  <select
                    value={createForm.priority}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        priority: e.target.value as AdminChatPriority,
                      })
                    }
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {ALL_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {priorityLabel(p)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.chatMessageLabel}
                </label>
                <textarea
                  rows={4}
                  required
                  minLength={1}
                  maxLength={2000}
                  value={createForm.message}
                  onChange={(e) => setCreateForm({ ...createForm, message: e.target.value })}
                  placeholder={t.chatMessagePlaceholder}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{creating ? t.chatSubmitting : t.chatCreateSubmit}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
