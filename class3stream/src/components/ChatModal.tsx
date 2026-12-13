import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, MessageSquare, Search, Send, User as UserIcon, X } from 'lucide-react';
import {
  fetchChatMessages,
  fetchChatThreads,
  markChatRead,
  sendChatMessage,
} from '../api/client';
import type { ChatMessage, ChatThread, User } from '../types';

interface ChatModalProps {
  isOpen: boolean;
  user: User;
  wsStatus: 'connected' | 'reconnecting' | 'disconnected';
  incomingMessage: ChatMessage | null;
  onUnreadRefresh: () => void;
  onClose: () => void;
}

function toPersianNumbers(n: number | string): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

function formatMessageTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function ChatModal({
  isOpen,
  user,
  wsStatus,
  incomingMessage,
  onUnreadRefresh,
  onClose,
}: ChatModalProps) {
  const isAdmin = user.role === 'admin';

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadSearch, setThreadSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  }, []);

  const loadThreads = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingThreads(true);
    try {
      const res = await fetchChatThreads();
      setThreads(res.threads);
      setSelectedStudentId((prev) => {
        if (prev && res.threads.some((t) => t.studentId === prev)) return prev;
        return res.threads[0]?.studentId ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت فهرست گفتگوها.');
    } finally {
      setLoadingThreads(false);
    }
  }, [isAdmin]);

  const loadMessages = useCallback(
    async (studentId?: number) => {
      if (isAdmin && !studentId) {
        setMessages([]);
        return;
      }
      setLoadingMessages(true);
      setError(null);
      try {
        const res = await fetchChatMessages(isAdmin ? studentId : undefined);
        setMessages(res.messages);
        if (isAdmin && studentId) {
          setThreads((prev) =>
            prev.map((t) => (t.studentId === studentId ? { ...t, unreadCount: 0 } : t))
          );
        }
        onUnreadRefresh();
        scrollToBottom();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'خطا در دریافت پیام‌ها.');
      } finally {
        setLoadingMessages(false);
      }
    },
    [isAdmin, onUnreadRefresh, scrollToBottom]
  );

  // Initial load when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (isAdmin) {
      loadThreads();
    } else {
      loadMessages();
    }
  }, [isOpen, isAdmin, loadThreads, loadMessages]);

  // Load selected thread messages for admin
  useEffect(() => {
    if (!isOpen || !isAdmin || !selectedStudentId) return;
    loadMessages(selectedStudentId);
  }, [isOpen, isAdmin, selectedStudentId, loadMessages]);

  // Cloudflare Workers use authenticated polling instead of a persistent WebSocket.
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const sync = async () => {
      try {
        if (isAdmin) {
          const [threadRes, messageRes] = await Promise.all([
            fetchChatThreads(),
            selectedStudentId ? fetchChatMessages(selectedStudentId) : Promise.resolve({ messages: [] as ChatMessage[] }),
          ]);
          if (!active) return;
          setThreads(threadRes.threads);
          if (selectedStudentId) setMessages(messageRes.messages);
        } else {
          const messageRes = await fetchChatMessages();
          if (!active) return;
          setMessages(messageRes.messages);
        }
        onUnreadRefresh();
      } catch {
        // Keep the last successfully loaded messages during temporary network issues.
      }
    };
    const timer = window.setInterval(sync, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isOpen, isAdmin, selectedStudentId, onUnreadRefresh]);

  // Handle real-time WebSocket message pushed from App
  useEffect(() => {
    if (!isOpen || !incomingMessage) return;

    if (isAdmin) {
      const isCurrentThread = incomingMessage.studentId === selectedStudentId;
      setThreads((prev) => {
        const exists = prev.some((t) => t.studentId === incomingMessage.studentId);
        if (!exists) {
          loadThreads();
          return prev;
        }
        const updated = prev.map((t) => {
          if (t.studentId !== incomingMessage.studentId) return t;
          const addUnread =
            !isCurrentThread && incomingMessage.senderRole === 'student' ? 1 : 0;
          return {
            ...t,
            lastMessage: incomingMessage.body,
            lastMessageAt: incomingMessage.createdAt,
            unreadCount: isCurrentThread ? 0 : t.unreadCount + addUnread,
          };
        });
        return [...updated].sort((a, b) =>
          (b.lastMessageAt || '').localeCompare(a.lastMessageAt || '')
        );
      });

      if (isCurrentThread) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === incomingMessage.id)) return prev;
          return [...prev, incomingMessage];
        });
        if (incomingMessage.senderRole === 'student') {
          markChatRead(incomingMessage.studentId).then(onUnreadRefresh).catch(() => {});
        }
        scrollToBottom();
      }
    } else if (incomingMessage.studentId === user.id) {
      setMessages((prev) => {
        if (prev.some((m) => m.id === incomingMessage.id)) return prev;
        return [...prev, incomingMessage];
      });
      if (incomingMessage.senderRole === 'admin') {
        markChatRead().then(onUnreadRefresh).catch(() => {});
      }
      scrollToBottom();
    }
  }, [
    isOpen,
    incomingMessage,
    isAdmin,
    selectedStudentId,
    user.id,
    loadThreads,
    onUnreadRefresh,
    scrollToBottom,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    if (isAdmin && !selectedStudentId) return;

    setSending(true);
    setError(null);
    try {
      const res = await sendChatMessage({
        body: trimmed,
        studentId: isAdmin ? selectedStudentId ?? undefined : undefined,
      });
      setDraft('');
      // Idempotent append in case WebSocket hasn't echoed yet
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
      if (isAdmin && selectedStudentId) {
        setThreads((prev) =>
          prev.map((t) =>
            t.studentId === selectedStudentId
              ? {
                  ...t,
                  lastMessage: res.message.body,
                  lastMessageAt: res.message.createdAt,
                  unreadCount: 0,
                }
              : t
          )
        );
      }
      scrollToBottom();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ارسال پیام ناموفق بود.');
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.displayName.toLowerCase().includes(q));
  }, [threads, threadSearch]);

  const activeThread = useMemo(
    () => threads.find((t) => t.studentId === selectedStudentId) ?? null,
    [threads, selectedStudentId]
  );

  const connectionLabel =
    wsStatus === 'connected'
      ? 'اتصال زنده برقرار است'
      : wsStatus === 'reconnecting'
        ? 'در حال اتصال مجدد...'
        : 'حالت همگام‌سازی خودکار';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#182230]/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${
              isAdmin ? 'max-w-4xl' : 'max-w-2xl'
            } h-[82vh] max-h-[680px] bg-[#FAF8F4] border border-[#D8D2C5] rounded-2xl shadow-xl overflow-hidden flex flex-col`}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#E5E0D5] shrink-0">
              <div>
                <h2 id="chat-modal-title" className="text-lg font-bold text-[#182230]">
                  {isAdmin ? 'گفتگوی مستقیم با دانش‌آموزان' : 'گفتگو با آموزگار کلاس سوم'}
                </h2>
                <p className="text-xs text-[#596578] mt-0.5">
                  {isAdmin
                    ? `پاسخ‌گویی خصوصی به پرسش‌های درسی · ${connectionLabel}`
                    : `پیام‌های شما فقط برای معلم کلاس ارسال می‌شود · ${connectionLabel}`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="بستن گفتگو"
                className="p-2 rounded-lg text-[#596578] hover:text-[#182230] hover:bg-[#EDEAE0] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12">
              {isAdmin && (
                <aside className="md:col-span-4 border-b md:border-b-0 md:border-l border-[#E5E0D5] bg-white flex flex-col min-h-[160px] md:min-h-0">
                  <div className="p-3 border-b border-[#EDEAE0]">
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#596578] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={threadSearch}
                        onChange={(e) => setThreadSearch(e.target.value)}
                        placeholder="جستجوی دانش‌آموز..."
                        className="w-full pr-9 pl-3 py-2 bg-[#FAF8F4] border border-[#DFD9CC] rounded-xl text-xs text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F]"
                      />
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto divide-y divide-[#EDEAE0]">
                    {loadingThreads && threads.length === 0 ? (
                      <div className="p-4 space-y-2.5">
                        {[1, 2, 3].map((n) => (
                          <div key={n} className="h-12 bg-[#FAF8F4] rounded-xl animate-pulse" />
                        ))}
                      </div>
                    ) : filteredThreads.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#596578]">
                        {threads.length === 0
                          ? 'هنوز دانش‌آموزی ثبت‌نام نکرده است.'
                          : 'دانش‌آموزی با این نام پیدا نشد.'}
                      </div>
                    ) : (
                      filteredThreads.map((thread) => {
                        const selected = thread.studentId === selectedStudentId;
                        return (
                          <button
                            key={thread.studentId}
                            type="button"
                            onClick={() => setSelectedStudentId(thread.studentId)}
                            className={`w-full text-right px-4 py-3 transition-colors cursor-pointer ${
                              selected ? 'bg-[#EDEAE0]/80' : 'hover:bg-[#FAF8F4]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-sm font-bold text-[#182230] truncate">
                                {thread.displayName}
                              </span>
                              {thread.unreadCount > 0 && (
                                <span className="text-xs font-bold text-[#B45309] tabular-nums shrink-0">
                                  {toPersianNumbers(thread.unreadCount)} جدید
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#596578] truncate">
                              {thread.lastMessage || 'هنوز پیامی ارسال نشده است'}
                            </p>
                          </button>
                        );
                      })
                    )}
                  </div>
                </aside>
              )}

              {/* Active Conversation Pane */}
              <div
                className={`${
                  isAdmin ? 'md:col-span-8' : 'md:col-span-12'
                } flex flex-col min-h-0 bg-[#FAF8F4]`}
              >
                {isAdmin && activeThread && (
                  <div className="px-5 py-3 bg-[#FAF8F4] border-b border-[#E5E0D5] flex items-center gap-2.5 shrink-0">
                    <div className="w-8 h-8 rounded-lg bg-[#EDEAE0] flex items-center justify-center text-[#1E3A5F]">
                      <UserIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-[#182230]">{activeThread.displayName}</p>
                      <p className="text-[11px] text-[#596578]">گفتگوی خصوصی با دانش‌آموز</p>
                    </div>
                  </div>
                )}

                {/* Messages Scroll Area */}
                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 p-3 rounded-xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-xs"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  {isAdmin && !selectedStudentId ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-[#596578] py-10">
                      <MessageSquare className="w-8 h-8 mb-2 text-[#1E3A5F]/60" />
                      <p className="text-sm font-medium">
                        برای مشاهده و پاسخ به پیام‌ها، یک دانش‌آموز را از فهرست انتخاب کنید.
                      </p>
                    </div>
                  ) : loadingMessages ? (
                    <div className="space-y-3">
                      {[1, 2, 3].map((n) => (
                        <div
                          key={n}
                          className="h-14 w-2/3 bg-white border border-[#E5E0D5] rounded-xl animate-pulse"
                        />
                      ))}
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-[#596578] py-10">
                      <MessageSquare className="w-8 h-8 mb-2 text-[#B45309]/70" />
                      <p className="text-sm font-semibold text-[#182230] mb-1">
                        {isAdmin ? 'هنوز پیامی در این گفتگو ثبت نشده است' : 'سلام! سوالی درباره درس‌ها داری؟'}
                      </p>
                      <p className="text-xs max-w-sm leading-relaxed">
                        {isAdmin
                          ? 'می‌توانید اولین پیام راهنما یا تشویقی را برای این دانش‌آموز بفرستید.'
                          : 'سوال یا پیام خودت را اینجا بنویس تا معلم کلاس پاسخ بدهد.'}
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.senderRole === user.role;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed border ${
                              isMine
                                ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                                : 'bg-white border-[#D8D2C5] text-[#182230]'
                            }`}
                          >
                            <div
                              className={`flex items-center gap-2 text-[11px] mb-1 ${
                                isMine ? 'text-white/75' : 'text-[#596578]'
                              }`}
                            >
                              <span className="font-semibold">
                                {msg.senderRole === 'admin' ? `معلم (${msg.senderName})` : msg.senderName}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatMessageTime(msg.createdAt)}</span>
                            </div>
                            <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Composer */}
                {(!isAdmin || selectedStudentId) && (
                  <form
                    onSubmit={handleSend}
                    className="p-4 bg-white border-t border-[#E5E0D5] flex items-end gap-3 shrink-0"
                  >
                    <textarea
                      rows={2}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      placeholder={
                        isAdmin
                          ? 'پاسخ خود را برای دانش‌آموز بنویسید...'
                          : 'پیام یا سوال درسی خود را بنویسید...'
                      }
                      maxLength={1000}
                      className="flex-1 resize-none px-3.5 py-2.5 bg-[#FAF8F4] border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F]"
                    />
                    <button
                      type="submit"
                      disabled={sending || !draft.trim()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>{sending ? 'ارسال...' : 'ارسال'}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
