import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, RefreshCw, Search, Users, X } from 'lucide-react';
import { fetchRegisteredUsers } from '../api/client';
import type { RegisteredUserSummary } from '../types';

interface AdminUsersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function toPersianNumbers(n: number | string): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

function formatPersianDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

export function AdminUsersModal({ isOpen, onClose }: AdminUsersModalProps) {
  const [users, setUsers] = useState<RegisteredUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRegisteredUsers();
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت فهرست کاربران.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      loadUsers();
    }
  }, [isOpen, loadUsers]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.firstName.toLowerCase().includes(q) ||
        u.lastName.toLowerCase().includes(q)
    );
  }, [users, query]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#182230]/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-users-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl bg-[#FAF8F4] border border-[#D8D2C5] rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#E5E0D5]">
              <div>
                <h2 id="admin-users-modal-title" className="text-lg font-bold text-[#182230]">
                  فهرست اعضای ثبت‌نام‌شده
                </h2>
                <p className="text-xs text-[#596578] mt-0.5 tabular-nums">
                  {toPersianNumbers(students.length)} دانش‌آموز عضو شده · قابل مشاهده فقط برای مدیر
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="بستن"
                className="p-2 rounded-lg text-[#596578] hover:text-[#182230] hover:bg-[#EDEAE0] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search & Refresh Toolbar */}
            <div className="px-6 py-4 border-b border-[#E5E0D5] bg-[#FAF8F4] flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[#596578] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="جستجوی نام یا نام خانوادگی..."
                  className="w-full pr-9 pl-3 py-2 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>

              <button
                type="button"
                onClick={loadUsers}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-[#D8D2C5] hover:bg-[#EDEAE0] text-xs font-semibold text-[#182230] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>به‌روزرسانی</span>
              </button>
            </div>

            {/* Content */}
            <div className="p-6 overflow-y-auto flex-1">
              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-4 rounded-xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-sm"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              ) : loading && users.length === 0 ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-14 bg-white border border-[#E5E0D5] rounded-xl animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-10 text-center space-y-2 bg-white border border-[#E5E0D5] rounded-xl">
                  <Users className="w-7 h-7 mx-auto text-[#596578]" />
                  <p className="text-sm font-medium text-[#182230]">
                    {query.trim()
                      ? 'کاربری با این نام پیدا نشد.'
                      : 'هنوز هیچ دانش‌آموزی ثبت‌نام نکرده است.'}
                  </p>
                </div>
              ) : (
                <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="border-b border-[#E5E0D5] bg-[#FAF8F4] text-xs text-[#596578]">
                          <th className="py-3 px-4 font-semibold">#</th>
                          <th className="py-3 px-4 font-semibold">نام</th>
                          <th className="py-3 px-4 font-semibold">نام خانوادگی</th>
                          <th className="py-3 px-4 font-semibold">نقش</th>
                          <th className="py-3 px-4 font-semibold">تعداد پسندها</th>
                          <th className="py-3 px-4 font-semibold">زمان ثبت‌نام</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDEAE0] text-sm">
                        {filteredUsers.map((item, idx) => (
                          <tr key={item.id} className="hover:bg-[#FAF8F4]/70 transition-colors">
                            <td className="py-3 px-4 text-xs text-[#596578] tabular-nums">
                              {toPersianNumbers(idx + 1)}
                            </td>
                            <td className="py-3 px-4 font-semibold text-[#182230]">
                              {item.firstName}
                            </td>
                            <td className="py-3 px-4 text-[#182230]">{item.lastName}</td>
                            <td className="py-3 px-4 text-xs">
                              <span
                                className={
                                  item.role === 'admin'
                                    ? 'font-semibold text-[#1E3A5F]'
                                    : 'text-[#4A5568]'
                                }
                              >
                                {item.role === 'admin' ? 'مدیر سایت' : 'دانش‌آموز'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-xs text-[#4A5568] tabular-nums">
                              {toPersianNumbers(item.likesCount)} پسند
                            </td>
                            <td className="py-3 px-4 text-xs text-[#596578] tabular-nums whitespace-nowrap">
                              {formatPersianDate(item.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
