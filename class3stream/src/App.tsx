import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Check,
  Edit3,
  Film,
  Heart,
  MessageSquare,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import {
  deleteVideo,
  fetchChatUnreadCount,
  fetchMe,
  fetchVideos,
  logoutAccount,
  toggleVideoLike,
  subscribeChatMessages,
} from './api/client';
import { SUBJECTS, type ChatMessage, type User, type VideoItem } from './types';
import { AuthModal } from './components/AuthModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { AdminVideoModal } from './components/AdminVideoModal';
import { AdminUsersModal } from './components/AdminUsersModal';
import { ChatModal } from './components/ChatModal';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './lib/supabase';

const bundledImages = import.meta.glob('./assets/images/*', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

function resolveCoverUrl(url: string): string {
  const match = url.match(/(?:^|\/)src\/assets\/images\/([^/?#]+)/);
  if (match?.[1]) {
    return bundledImages['./assets/images/' + match[1]] ?? url;
  }
  return url;
}

function toPersianNumbers(n: number): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

function getSubjectTextColor(subject: string): string {
  switch (subject) {
    case 'علوم تجربی':
      return 'text-[#1E5B45]';
    case 'ریاضی':
      return 'text-[#1B365D]';
    case 'فارسی':
      return 'text-[#B45309]';
    case 'مطالعات اجتماعی':
      return 'text-[#854D0E]';
    case 'هدیه‌های آسمان':
      return 'text-[#1E5B45]';
    default:
      return 'text-[#1B365D]';
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedSubject, setSelectedSubject] = useState<string>('همه درس‌ها');
  const [sortMode, setSortMode] = useState<'newest' | 'popular'>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [usersModalOpen, setUsersModalOpen] = useState(false);
  const [chatModalOpen, setChatModalOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [wsStatus, setWsStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>(
    'disconnected'
  );
  const [incomingChatMessage, setIncomingChatMessage] = useState<ChatMessage | null>(null);
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [networkStatus, setNetworkStatus] = useState<'checking' | 'online' | 'offline'>('online');
  const [connectionCheckKey, setConnectionCheckKey] = useState(0);

  const videoRequestId = useRef(0);
  const loadVideosRef = useRef<(() => Promise<void>) | null>(null);

  const loadSession = useCallback(async () => {
    try {
      const meRes = await fetchMe();
      setUser(meRes.user);
    } catch {
      setUser(null);
    }
  }, []);

  const loadVideos = useCallback(async () => {
    const requestId = ++videoRequestId.current;
    setLoading(true);
    setLoadError(null);
    try {
      const videosRes = await fetchVideos({
        subject: selectedSubject,
        q: searchQuery,
        sort: sortMode,
      });
      if (requestId === videoRequestId.current) setVideos(videosRes.videos);
    } catch (err) {
      if (requestId === videoRequestId.current) {
        setLoadError(err instanceof Error ? err.message : 'خطا در دریافت لیست فیلم‌ها.');
      }
    } finally {
      if (requestId === videoRequestId.current) setLoading(false);
    }
  }, [selectedSubject, searchQuery, sortMode]);

  useEffect(() => {
    loadVideosRef.current = loadVideos;
  }, [loadVideos]);

  useEffect(() => {
    let active = true;
    let wasOnline = true;
    let consecutiveFailures = 0;
    let checking = false;

    const checkConnection = async () => {
      if (checking || !active) return;
      if (!navigator.onLine) {
        wasOnline = false;
        consecutiveFailures = 3;
        setNetworkStatus('offline');
        return;
      }

      checking = true;
      try {
        // Any HTTP response means the browser reached Supabase. A timeout or
        // network exception must happen repeatedly before showing an offline screen.
        await fetch(`${SUPABASE_URL}/rest/v1/`, {
          method: 'GET',
          headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
          cache: 'no-store',
          signal: AbortSignal.timeout(12000),
        });
        if (!active) return;

        consecutiveFailures = 0;
        setNetworkStatus('online');
        if (!wasOnline) {
          void loadSession();
          void loadVideosRef.current?.();
        }
        wasOnline = true;
      } catch {
        if (!active) return;
        consecutiveFailures += 1;
        // A single slow Supabase response is not proof that the device is offline.
        if (consecutiveFailures >= 3) {
          wasOnline = false;
          setNetworkStatus('offline');
        }
      } finally {
        checking = false;
      }
    };

    void checkConnection();
    const onOnline = () => {
      consecutiveFailures = 0;
      void checkConnection();
    };
    const onOffline = () => {
      wasOnline = false;
      consecutiveFailures = 3;
      setNetworkStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const interval = window.setInterval(() => { void checkConnection(); }, 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [loadSession, connectionCheckKey]);

  const loadAll = useCallback(() => {
    void loadSession();
    void loadVideos();
  }, [loadSession, loadVideos]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const delay = searchQuery.trim() ? 280 : 0;
    const timer = window.setTimeout(() => void loadVideos(), delay);
    return () => window.clearTimeout(timer);
  }, [loadVideos, searchQuery]);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const refreshUnreadChat = useCallback(async () => {
    if (!user) {
      setUnreadChatCount(0);
      return;
    }
    try {
      const res = await fetchChatUnreadCount();
      setUnreadChatCount(res.unreadCount);
    } catch {
      // Ignore transient unread polling errors
    }
  }, [user]);

  useEffect(() => {
    refreshUnreadChat();
  }, [refreshUnreadChat]);

  useEffect(() => {
    if (!user) {
      setWsStatus('disconnected');
      setIncomingChatMessage(null);
      return;
    }

    setWsStatus('reconnecting');
    const unsubscribe = subscribeChatMessages(
      (message) => {
        setIncomingChatMessage(message);
        if (message.senderRole !== user.role) {
          setUnreadChatCount((prev) => prev + 1);
        }
      },
      setWsStatus
    );

    return () => {
      unsubscribe();
      setWsStatus('disconnected');
    };
  }, [user, refreshUnreadChat]);

  const openAuth = (mode: 'login' | 'register', notice: string | null = null) => {
    setAuthMode(mode);
    setAuthNotice(notice);
    setAuthModalOpen(true);
  };

  const openChat = () => {
    if (!user) {
      openAuth('login', 'برای گفتگو با معلم ابتدا وارد حساب خود شوید یا ثبت‌نام کنید.');
      return;
    }
    setChatModalOpen(true);
  };

  const refreshVideosSilent = useCallback(async () => {
    try {
      const videosRes = await fetchVideos({
        subject: selectedSubject,
        q: searchQuery,
        sort: sortMode,
      });
      setVideos(videosRes.videos);
    } catch {
      // Keep existing video list on transient refresh failures
    }
  }, [selectedSubject, searchQuery, sortMode]);

  const handleAuthSuccess = (authedUser: User) => {
    setUser(authedUser);
    setAuthModalOpen(false);
    setAuthNotice(null);
    setStatusMessage(
      authedUser.role === 'admin'
        ? `خوش آمدید ${authedUser.displayName} — دسترسی مدیریت کلاس فعال شد.`
        : `خوش آمدی ${authedUser.displayName}! حالا می‌توانی فیلم‌های مورد علاقه‌ات را بپسندی.`
    );
    refreshVideosSilent();
  };

  const handleLogout = async () => {
    await logoutAccount();
    setUser(null);
    setUsersModalOpen(false);
    setAdminModalOpen(false);
    setChatModalOpen(false);
    setUnreadChatCount(0);
    setConfirmDeleteId(null);
    setStatusMessage('از حساب کاربری خارج شدید.');
    refreshVideosSilent();
  };

  const handleToggleLike = async (videoId: string) => {
    if (!user) {
      openAuth('login', 'برای پسندیدن فیلم‌ها ابتدا وارد حساب خود شوید یا ثبت‌نام کنید.');
      return;
    }

    try {
      const res = await toggleVideoLike(videoId);
      setVideos((prev) =>
        prev.map((item) =>
          item.id === videoId
            ? { ...item, likedByMe: res.liked, likesCount: res.likesCount }
            : item
        )
      );
      setActiveVideo((prev) =>
        prev && prev.id === videoId
          ? { ...prev, likedByMe: res.liked, likesCount: res.likesCount }
          : prev
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'خطا در ثبت پسند.');
    }
  };

  const handleViewRecorded = useCallback((videoId: string, viewsCount: number) => {
    setVideos((prev) =>
      prev.map((item) => (item.id === videoId ? { ...item, viewsCount } : item))
    );
    setActiveVideo((prev) =>
      prev && prev.id === videoId ? { ...prev, viewsCount } : prev
    );
  }, []);

  const handleAdminSaved = (savedVideo: VideoItem, isEdit: boolean) => {
    setAdminModalOpen(false);
    setEditingVideo(null);
    setVideos((prev) =>
      isEdit
        ? prev.map((v) => (v.id === savedVideo.id ? savedVideo : v))
        : [savedVideo, ...prev]
    );
    setStatusMessage(isEdit ? 'تغییرات فیلم با موفقیت ذخیره شد.' : 'فیلم جدید منتشر شد.');
  };

  const handleDeleteConfirm = async (videoId: string) => {
    try {
      await deleteVideo(videoId);
      setVideos((prev) => prev.filter((v) => v.id !== videoId));
      setConfirmDeleteId(null);
      if (activeVideo?.id === videoId) {
        setActiveVideo(null);
      }
      setStatusMessage('فیلم با موفقیت حذف شد.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'خطا در حذف فیلم.');
    }
  };

  const stats = useMemo(() => {
    const totalLikes = videos.reduce((acc, v) => acc + v.likesCount, 0);
    const subjectsCount = new Set(videos.map((v) => v.subject)).size;
    return {
      totalVideos: videos.length,
      totalLikes,
      subjectsCount,
    };
  }, [videos]);

  const isAdmin = user?.role === 'admin';
  const featuredVideo = videos[0] ?? null;

  return (
    <div className="min-h-screen flex flex-col text-[#162133]">
      {networkStatus !== 'online' && (
        <div role="alertdialog" aria-live="assertive" aria-modal="true" className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center bg-[#F6F2E9] px-6 py-10 text-center" dir="rtl">
          <div className="w-full max-w-md rounded-[2rem] border border-[#DDD5C4] bg-[#FFFDF8] px-7 py-10 shadow-[0_24px_70px_-28px_rgba(22,33,51,0.28)]">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-[#EBE5D8] text-[#1B365D]">
              {networkStatus === 'checking' ? <RefreshCw className="h-9 w-9 animate-spin" aria-hidden="true" /> : <WifiOff className="h-10 w-10" aria-hidden="true" />}
            </div>
            <h1 className="font-display text-2xl text-[#162133] sm:text-3xl">
              {networkStatus === 'checking' ? 'در حال بررسی اتصال اینترنت...' : 'گلم اینترنت رو چک کن متصل باشه'}
            </h1>
            <p className="mt-4 text-sm leading-8 text-[#596578]">
              {networkStatus === 'checking' ? 'چند لحظه صبر کن تا اتصال بررسی بشه.' : 'به محض اینکه اینترنت وصل بشه، خودکار وارد سایت می‌شی. لازم نیست صفحه رو ببندی یا دوباره باز کنی.'}
            </p>
            {networkStatus === 'offline' && (
              <button type="button" onClick={() => { setNetworkStatus('online'); setConnectionCheckKey((value) => value + 1); }} className="mt-7 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B365D] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#142947]">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                بررسی دوباره اتصال
              </button>
            )}
          </div>
        </div>
      )}
      {/* Top Bar: Strict 3-Zone Contract */}
      <header className="sticky top-0 z-40 bg-[#FFFDF8]/92 backdrop-blur-sm border-b border-[#DED6C4]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#top"
            className="flex items-center gap-2.5 text-xl font-display tracking-tight text-[#162133] whitespace-nowrap shrink-0"
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-[#B45309] shrink-0"
            >
              <rect
                x="2.5"
                y="4.5"
                width="19"
                height="15"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.75"
              />
              <path
                d="M7 4.5V19.5M17 4.5V19.5M10.5 9.5L14.5 12L10.5 14.5V9.5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>سینما درس دوم</span>
          </a>

          {/* Zone 2: Concise Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A5568]">
            <a
              href="#lessons"
              onClick={() => setSortMode('newest')}
              className="hover:text-[#162133] transition-colors whitespace-nowrap shrink-0"
            >
              همه درس‌ها
            </a>
            <a
              href="#lessons"
              onClick={() => setSortMode('popular')}
              className="hover:text-[#162133] transition-colors whitespace-nowrap shrink-0"
            >
              محبوب‌ترین‌ها
            </a>
            <button
              type="button"
              onClick={openChat}
              className="hover:text-[#162133] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAdmin ? 'پیام‌ها' : 'گفتگو با معلم'}
              {unreadChatCount > 0 ? ` (${toPersianNumbers(unreadChatCount)})` : ''}
            </button>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setUsersModalOpen(true)}
                className="hover:text-[#162133] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                دانش‌آموزان
              </button>
            ) : (
              <a
                href="#about"
                className="hover:text-[#162133] transition-colors whitespace-nowrap shrink-0"
              >
                درباره کلاس
              </a>
            )}
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="hover:text-[#991B1B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                خروج از حساب
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuth('register')}
                className="hover:text-[#162133] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                ثبت‌نام دانش‌آموز
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => {
                  setEditingVideo(null);
                  setAdminModalOpen(true);
                }}
                className="flex items-center gap-2 px-4 py-2 bg-[#1B365D] hover:bg-[#142947] text-white text-sm font-semibold rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>آپلود فیلم جدید</span>
              </button>
            ) : user ? (
              <button
                type="button"
                onClick={handleLogout}
                title="برای خروج کلیک کنید"
                className="flex items-center gap-2 px-4 py-2 bg-[#EBE5D8] hover:bg-[#DFD7C6] text-[#162133] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCheck className="w-4 h-4 text-[#1E5B45]" />
                <span className="max-w-[140px] truncate">{user.displayName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="px-5 py-2 bg-[#1B365D] hover:bg-[#142947] text-white text-sm font-semibold rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                ورود به کلاس
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Transient Feedback Banner */}
      {statusMessage && (
        <div className="max-w-7xl mx-auto w-full px-6 pt-4">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#FFFDF8] border border-[#D4CBB8] rounded-xl text-sm text-[#162133] shadow-xs">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-[#1E5B45] shrink-0" />
              <span>{statusMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-xs text-[#596578] hover:text-[#162133] cursor-pointer"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      <main id="top" className="flex-1">
        {/* Classic Animated Storybook Cinema Hero */}
        <section className="max-w-7xl mx-auto px-6 pt-9 pb-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            {/* Editorial Copy Column */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center py-2"
            >
              <div className="flex items-center gap-3 mb-3.5">
                <span className="h-[2px] w-8 bg-[#B45309]/70 rounded-full" aria-hidden="true" />
                <p className="text-sm font-semibold text-[#B45309]">
                  تماشاخانه آموزشی پایه دوم دبستان
                </p>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl lg:text-[3rem] leading-[1.2] text-[#162133] text-balance mb-4">
                فیلم‌های درسی کلاس دوم، به روایت سینمای کلاسیک
              </h1>

              <p className="text-[15px] sm:text-base text-[#4A5568] leading-relaxed max-w-xl mb-7">
                اینجا فیلم‌های ریاضی، علوم، فارسی و مطالعات اجتماعی با تصویرسازی‌های آرام و
                داستانی دسته‌بندی شده‌اند تا بچه‌ها با اشتیاق تماشا کنند، درس‌های محبوبشان را
                بپسندند و سوال‌هایشان را مستقیم از معلم بپرسند.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="#lessons"
                  className="inline-flex items-center gap-2.5 px-6 py-3 bg-[#1B365D] hover:bg-[#142947] text-white text-sm font-semibold rounded-xl shadow-[0_8px_20px_-10px_rgba(27,54,93,0.65)] transition-all hover:-translate-y-0.5 whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>شروع تماشای درس‌ها</span>
                </a>

                {isAdmin ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingVideo(null);
                        setAdminModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-[#FFFDF8] border border-[#D4CBB8] hover:bg-[#EBE5D8] text-[#162133] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-[#B45309]" />
                      <span>افزودن فیلم جدید</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setUsersModalOpen(true)}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-[#FFFDF8] border border-[#D4CBB8] hover:bg-[#EBE5D8] text-[#162133] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-[#1B365D]" />
                      <span>فهرست ثبت‌نام‌ها</span>
                    </button>
                    <button
                      type="button"
                      onClick={openChat}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-[#FFFDF8] border border-[#D4CBB8] hover:bg-[#EBE5D8] text-[#162133] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-4 h-4 text-[#1E5B45]" />
                      <span>
                        پیام دانش‌آموزان
                        {unreadChatCount > 0 ? ` (${toPersianNumbers(unreadChatCount)})` : ''}
                      </span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={openChat}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-[#FFFDF8] border border-[#D4CBB8] hover:bg-[#EBE5D8] text-[#162133] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-4 h-4 text-[#1E5B45]" />
                      <span>
                        گفتگو با معلم
                        {unreadChatCount > 0 ? ` (${toPersianNumbers(unreadChatCount)})` : ''}
                      </span>
                    </button>
                    {!user && (
                      <button
                        type="button"
                        onClick={() => openAuth('register')}
                        className="inline-flex items-center gap-2 px-5 py-3 bg-[#FFFDF8] border border-[#D4CBB8] hover:bg-[#EBE5D8] text-[#162133] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>ثبت‌نام دانش‌آموز</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </motion.div>

            {/* Classic Animated Cinema Stage Column */}
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6"
            >
              <div className="relative h-full min-h-[290px] sm:min-h-[360px] rounded-2xl border border-[#D4CBB8] bg-[#FFFDF8] p-3 shadow-[0_18px_45px_-22px_rgba(22,33,51,0.3)]">
                {/* Brass Corner Brackets */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1.5 right-1.5 w-3.5 h-3.5 border-t-2 border-r-2 border-[#B45309]/50 rounded-tr-sm"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1.5 left-1.5 w-3.5 h-3.5 border-t-2 border-l-2 border-[#B45309]/50 rounded-tl-sm"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-1.5 right-1.5 w-3.5 h-3.5 border-b-2 border-r-2 border-[#B45309]/50 rounded-br-sm"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-1.5 left-1.5 w-3.5 h-3.5 border-b-2 border-l-2 border-[#B45309]/50 rounded-bl-sm"
                />

                <div className="relative w-full h-full rounded-xl overflow-hidden bg-[#162133]">
                  <img
                    src="https://snzrtwvetwlajhyoebag.supabase.co/storage/v1/object/public/cinema-covers/hero_classic_cinema_classroom_1797162866629.jpg"
                    alt="فضای کلاسیک انیمیشنی کلاس دوم با پروژکتور و کتاب‌های درسی"
                    referrerPolicy="no-referrer"
                    loading="eager"
                    decoding="async"
                    fetchPriority="high"
                    className="w-full h-full object-cover"
                  />

                  {/* Subtle Film Sprocket Borders */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 inset-x-0 h-2.5 bg-[#162133]/70 film-sprockets"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 inset-x-0 h-2.5 bg-[#162133]/70 film-sprockets"
                  />

                  {/* Warm Projector Light Beam & Floating Motes */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#162133]/35 via-transparent to-[#F59E0B]/18 animate-lantern"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/3 right-1/3 w-2 h-2 rounded-full bg-[#FDE68A]/70 blur-[1px] animate-mote-1"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-1/3 w-1.5 h-1.5 rounded-full bg-[#FDE68A]/60 blur-[1px] animate-mote-2"
                  />

                  {/* Quick Screening Action on Hero Stage */}
                  {featuredVideo && (
                    <button
                      type="button"
                      onClick={() => setActiveVideo(featuredVideo)}
                      className="absolute bottom-5 right-4 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#162133]/82 hover:bg-[#162133] backdrop-blur-xs border border-white/20 text-white text-xs font-semibold transition-all hover:scale-[1.02] cursor-pointer"
                    >
                      <span className="w-6 h-6 rounded-full bg-[#D97706] text-white flex items-center justify-center shrink-0">
                        <Play className="w-3 h-3 fill-current mr-[-1px]" />
                      </span>
                      <span className="max-w-[200px] truncate">
                        پخش اولین درس: {featuredVideo.title}
                      </span>
                    </button>
                  )}

                  {/* Classic Film Reel Emblem */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-5 left-4 w-11 h-11 rounded-full bg-[#162133]/75 backdrop-blur-xs border border-[#FCD34D]/35 flex items-center justify-center text-[#FCD34D]"
                  >
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      className="animate-reel-slow"
                    >
                      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
                      <circle cx="12" cy="7.2" r="1.4" fill="currentColor" />
                      <circle cx="16.2" cy="10.2" r="1.4" fill="currentColor" />
                      <circle cx="14.6" cy="15.4" r="1.4" fill="currentColor" />
                      <circle cx="9.4" cy="15.4" r="1.4" fill="currentColor" />
                      <circle cx="7.8" cy="10.2" r="1.4" fill="currentColor" />
                      <circle cx="12" cy="12" r="1.6" stroke="currentColor" strokeWidth="1.3" />
                    </svg>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* 4-Column Summary Strip Below Hero Split */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 border border-[#DDD5C4] bg-[#FFFDF8] rounded-2xl overflow-hidden shadow-[0_6px_22px_-16px_rgba(22,33,51,0.18)]">
            <div className="px-5 py-4 border-b lg:border-b-0 border-l border-[#EAE3D5]">
              <div className="flex items-center gap-2 text-xs text-[#596578] mb-1">
                <Film className="w-3.5 h-3.5 text-[#1B365D]" />
                <span>فیلم‌های آماده تماشا</span>
              </div>
              <p className="text-xl font-bold text-[#162133] tabular-nums">
                {toPersianNumbers(stats.totalVideos)} درس
              </p>
            </div>
            <div className="px-5 py-4 border-b lg:border-b-0 lg:border-l border-[#EAE3D5]">
              <div className="flex items-center gap-2 text-xs text-[#596578] mb-1">
                <Heart className="w-3.5 h-3.5 text-[#B45309]" />
                <span>مجموع پسند دانش‌آموزان</span>
              </div>
              <p className="text-xl font-bold text-[#162133] tabular-nums">
                {toPersianNumbers(stats.totalLikes)} پسند
              </p>
            </div>
            <div className="px-5 py-4 border-l border-[#EAE3D5]">
              <div className="flex items-center gap-2 text-xs text-[#596578] mb-1">
                <BookOpen className="w-3.5 h-3.5 text-[#1E5B45]" />
                <span>موضوعات درسی فعال</span>
              </div>
              <p className="text-xl font-bold text-[#162133] tabular-nums">
                {toPersianNumbers(stats.subjectsCount)} کتاب درسی
              </p>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center gap-2 text-xs text-[#596578] mb-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1E5B45]" />
                <span>شعار ما</span>
              </div>
              <p className="text-sm font-semibold text-[#1E5B45] mt-1">
                آموزش از معلم · یادگیری از شما
              </p>
            </div>
          </div>
        </section>

        {/* Lessons Toolbar & Video Grid */}
        <section id="lessons" className="max-w-7xl mx-auto px-6 py-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl text-[#162133]">
                گنجینه فیلم‌های آموزشی
              </h2>
              <p className="text-sm text-[#596578] mt-1">
                درس مورد نظر خود را انتخاب کنید، فیلم را ببینید و درس‌های خوب را لایک کنید.
              </p>
            </div>

            {/* Search & Sort Controls */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-[#596578] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو در عنوان یا شماره درس..."
                  className="w-full pr-9 pl-3 py-2 bg-[#FFFDF8] border border-[#D4CBB8] rounded-xl text-sm text-[#162133] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1B365D]"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#EBE5D8] rounded-xl border border-[#DDD5C4]">
                <button
                  type="button"
                  onClick={() => setSortMode('newest')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sortMode === 'newest'
                      ? 'bg-[#FFFDF8] text-[#162133] shadow-xs'
                      : 'text-[#596578] hover:text-[#162133]'
                  }`}
                >
                  جدیدترین
                </button>
                <button
                  type="button"
                  onClick={() => setSortMode('popular')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sortMode === 'popular'
                      ? 'bg-[#FFFDF8] text-[#162133] shadow-xs'
                      : 'text-[#596578] hover:text-[#162133]'
                  }`}
                >
                  محبوب‌ترین
                </button>
              </div>
            </div>
          </div>

          {/* Animated Subject Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-3 mb-7">
            {SUBJECTS.map((subject) => {
              const active = selectedSubject === subject;
              return (
                <button
                  key={subject}
                  type="button"
                  onClick={() => setSelectedSubject(subject)}
                  className={`relative px-4 py-2 text-sm font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#1B365D] text-white'
                      : 'bg-[#FFFDF8] border-[#DDD5C4] text-[#4A5568] hover:text-[#162133] hover:bg-[#EBE5D8]/60'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="activeSubjectTab"
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 bg-[#1B365D] rounded-[11px] -z-0"
                    />
                  )}
                  <span className="relative z-10">{subject}</span>
                </button>
              );
            })}
          </div>

          {/* Loading / Error / Empty / Cards */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="bg-[#FFFDF8] border border-[#DDD5C4] rounded-2xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-4/3 bg-[#EBE5D8]" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 w-28 bg-[#EBE5D8] rounded" />
                    <div className="h-5 w-3/4 bg-[#EBE5D8] rounded" />
                    <div className="h-4 w-full bg-[#EBE5D8] rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="p-8 bg-[#FFFDF8] border border-[#DDD5C4] rounded-2xl text-center space-y-3">
              <p className="text-sm text-[#991B1B] font-medium">{loadError}</p>
              <button
                type="button"
                onClick={loadAll}
                className="px-4 py-2 bg-[#1B365D] text-white text-sm font-semibold rounded-xl cursor-pointer"
              >
                تلاش دوباره
              </button>
            </div>
          ) : videos.length === 0 ? (
            <div className="p-12 bg-[#FFFDF8] border border-[#DDD5C4] rounded-2xl text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[#EBE5D8] flex items-center justify-center text-[#1B365D]">
                <Film className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#162133]">
                هنوز فیلمی در این بخش ثبت نشده است
              </h3>
              <p className="text-sm text-[#596578] max-w-md mx-auto">
                {isAdmin
                  ? 'می‌توانید همین حالا اولین فیلم آموزشی این درس را با کاور و توضیحات آپلود کنید.'
                  : 'به‌زودی معلم کلاس فیلم‌های جدید را در این بخش قرار می‌دهد.'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingVideo(null);
                    setAdminModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1B365D] text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>آپلود فیلم جدید</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
              {videos.map((video, index) => {
                const imgFailed = failedImages[video.id];
                return (
                  <motion.article
                    key={video.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.35,
                      delay: Math.min(index * 0.05, 0.25),
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="group bg-[#FFFDF8] border border-[#DDD5C4] rounded-2xl overflow-hidden flex flex-col shadow-[0_6px_22px_-16px_rgba(22,33,51,0.18)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_18px_36px_-18px_rgba(22,33,51,0.26)]"
                  >
                    {/* Cover Frame */}
                    <button
                      type="button"
                      onClick={() => setActiveVideo(video)}
                      aria-label={`تماشای فیلم ${video.title}`}
                      className="relative aspect-4/3 w-full overflow-hidden bg-[#EBE5D8] text-right cursor-pointer"
                    >
                      {!imgFailed ? (
                        <img
                          src={resolveCoverUrl(video.coverUrl)}
                          alt={video.title}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [video.id]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#EBE5D8] to-[#D4CBB8] p-4 text-center">
                          <Film className="w-8 h-8 text-[#1B365D] mb-2" />
                          <span className="text-xs font-medium text-[#162133]">
                            {video.subject}
                          </span>
                        </div>
                      )}

                      {/* Subtle top film sprocket detail */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 inset-x-0 h-2 bg-[#162133]/55 film-sprockets opacity-80"
                      />

                      {/* Measured Scrim & Brass Play Medallion */}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#162133]/65 via-transparent to-transparent opacity-80 group-hover:opacity-95 transition-opacity" />

                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="w-13 h-13 rounded-full bg-[#FFFDF8]/95 text-[#1B365D] ring-4 ring-[#F59E0B]/20 shadow-lg flex items-center justify-center transition-all duration-200 group-hover:scale-110 group-hover:ring-[#F59E0B]/45">
                          <Play className="w-5 h-5 fill-current mr-[-2px]" />
                        </span>
                      </div>

                      <div className="absolute bottom-3 right-3.5 left-3.5 flex items-center justify-between text-xs text-white/95">
                        <span className="font-medium truncate">{video.lessonNumber}</span>
                        <span className="tabular-nums font-medium">{video.durationLabel}</span>
                      </div>
                    </button>

                    {/* Content Body */}
                    <div className="p-5 flex-1 flex flex-col">
                      {/* Zero-Pill Metadata Line */}
                      <div className="flex items-center gap-2 text-xs text-[#596578] mb-2">
                        <span className={`font-semibold ${getSubjectTextColor(video.subject)}`}>
                          {video.subject}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {toPersianNumbers(video.viewsCount)} بازدید
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-[#162133] leading-snug mb-2">
                        <button
                          type="button"
                          onClick={() => setActiveVideo(video)}
                          className="text-right hover:text-[#1B365D] transition-colors cursor-pointer"
                        >
                          {video.title}
                        </button>
                      </h3>

                      <p className="text-sm text-[#4A5568] leading-relaxed line-clamp-2 mb-5 flex-1">
                        {video.description}
                      </p>

                      {/* Card Footer Actions */}
                      <div className="pt-3.5 border-t border-[#EAE3D5] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(video.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            video.likedByMe
                              ? 'bg-[#FEF2F2] border-[#DC2626]/30 text-[#B91C1C]'
                              : 'bg-[#F6F2E9] border-[#DDD5C4] text-[#162133] hover:bg-[#EBE5D8]'
                          }`}
                        >
                          <motion.span
                            key={video.likedByMe ? 'liked' : 'unliked'}
                            initial={{ scale: 0.8 }}
                            animate={{ scale: 1 }}
                            transition={{ duration: 0.18 }}
                            className="inline-flex"
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                video.likedByMe ? 'fill-[#DC2626] text-[#DC2626]' : ''
                              }`}
                            />
                          </motion.span>
                          <span>{video.likedByMe ? 'پسندیدم' : 'پسندیدن'}</span>
                          <span className="tabular-nums">
                            ({toPersianNumbers(video.likesCount)})
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveVideo(video)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#1B365D] hover:bg-[#142947] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>تماشای درس</span>
                        </button>
                      </div>

                      {/* Admin-Only Management Controls */}
                      {isAdmin && (
                        <div className="mt-3 pt-3 border-t border-dashed border-[#D4CBB8] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingVideo(video);
                              setAdminModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B365D] hover:underline cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ویرایش کاور و توضیحات</span>
                          </button>

                          {confirmDeleteId === video.id ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDeleteConfirm(video.id)}
                                className="px-2.5 py-1 bg-[#DC2626] text-white text-xs font-semibold rounded-lg cursor-pointer"
                              >
                                تایید حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-[#596578] hover:text-[#162133] cursor-pointer"
                              >
                                لغو
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(video.id)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف فیلم</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.article>
                );
              })}
            </div>
          )}
        </section>

        {/* Classroom Structure & Permissions Section */}
        <section id="about" className="max-w-7xl mx-auto px-6 py-12">
          <div className="bg-[#FFFDF8] border border-[#DDD5C4] rounded-2xl p-6 sm:p-8 shadow-[0_8px_28px_-18px_rgba(22,33,51,0.18)]">
            <div className="max-w-2xl mb-6">
              <div className="flex items-center gap-2.5 mb-2">
                <span className="h-[2px] w-6 bg-[#B45309]/70 rounded-full" aria-hidden="true" />
                <span className="text-xs font-semibold text-[#B45309]">منشور تماشاخانه</span>
              </div>
              <h2 className="font-display text-2xl text-[#162133] mb-2">
                نظم و آرامش در تماشاخانه کلاس دوم
              </h2>
              <p className="text-sm text-[#4A5568] leading-relaxed">
                این فضا طوری طراحی شده که دانش‌آموزان کلاس دوم به‌سادگی فیلم‌های آموزشی را ببینند،
                محبوب‌ترین درس‌ها را علامت بزنند و مستقیم با معلم گفتگو کنند، بدون آنکه امکان تغییر
                یا حذف ناخواسته وجود داشته باشد.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-5 border-t border-[#EAE3D5]">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#162133]">
                  <ShieldCheck className="w-4 h-4 text-[#1E5B45]" />
                  <span>کنترل اختصاصی معلم</span>
                </div>
                <p className="text-sm text-[#4A5568] leading-relaxed">
                  آپلود فیلم، انتخاب کاور، ویرایش عنوان و توضیحات و حذف ویدئو تنها با حساب مدیر
                  سایت انجام می‌شود.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#162133]">
                  <UserCheck className="w-4 h-4 text-[#1B365D]" />
                  <span>حساب ساده دانش‌آموزی</span>
                </div>
                <p className="text-sm text-[#4A5568] leading-relaxed">
                  بچه‌ها با وارد کردن نام و نام خانوادگی و انتخاب رمز عبور ثبت‌نام می‌کنند و در
                  مراجعات بعدی به‌سرعت وارد می‌شوند.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#162133]">
                  <MessageSquare className="w-4 h-4 text-[#B45309]" />
                  <span>پرسش و پاسخ مستقیم با معلم</span>
                </div>
                <p className="text-sm text-[#4A5568] leading-relaxed">
                  هر دانش‌آموز می‌تواند در بخش گفتگوی خصوصی سوال‌های درسی خود را مستقیماً از معلم
                  کلاس بپرسد و پاسخ بگیرد.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#DED6C4] bg-[#FFFDF8] py-6">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#596578]">
          <span>سینما درس دوم — ویژه دانش‌آموزان پایه دوم دبستان</span>
          <div className="flex items-center gap-5">
            <a href="#lessons" className="hover:text-[#162133] transition-colors">
              فهرست درس‌ها
            </a>
            <button
              type="button"
              onClick={openChat}
              className="hover:text-[#162133] transition-colors cursor-pointer"
            >
              گفتگو با معلم
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="hover:text-[#162133] transition-colors cursor-pointer"
              >
                ورود به حساب
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Modals */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authMode}
        contextNotice={authNotice}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      <VideoPlayerModal
        video={activeVideo}
        onClose={() => setActiveVideo(null)}
        onToggleLike={handleToggleLike}
        onViewRecorded={handleViewRecorded}
      />

      {isAdmin && (
        <>
          <AdminVideoModal
            isOpen={adminModalOpen}
            editingVideo={editingVideo}
            onClose={() => {
              setAdminModalOpen(false);
              setEditingVideo(null);
            }}
            onSaved={handleAdminSaved}
          />
          <AdminUsersModal
            isOpen={usersModalOpen}
            onClose={() => setUsersModalOpen(false)}
          />
        </>
      )}

      {user && (
        <ChatModal
          isOpen={chatModalOpen}
          user={user}
          wsStatus={wsStatus}
          incomingMessage={incomingChatMessage}
          onUnreadRefresh={refreshUnreadChat}
          onClose={() => setChatModalOpen(false)}
        />
      )}
    </div>
  );
}
