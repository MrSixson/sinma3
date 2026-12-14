import { useEffect, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, Eye, EyeOff, Lock, LogIn, UserPlus, X } from 'lucide-react';
import { loginAccount, registerStudent } from '../api/client';
import type { User } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  initialMode: 'login' | 'register';
  contextNotice?: string | null;
  onClose: () => void;
  onSuccess: (user: User) => void;
}

export function AuthModal({
  isOpen,
  initialMode,
  contextNotice,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError(null);
    }
  }, [isOpen, initialMode]);
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!loginName.trim() || !loginPassword) {
      setError('لطفاً نام و رمز عبور خود را وارد کنید.');
      return;
    }
    setSubmitting(true);
    try {
      const { user } = await loginAccount({ name: loginName.trim(), password: loginPassword });
      setLoginPassword('');
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!firstName.trim() || !lastName.trim()) {
      setError('لطفاً نام و نام خانوادگی را کامل بنویسید.');
      return;
    }
    if (regPassword.length < 8) {
      setError('رمز عبور باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (regPassword !== confirmPassword) {
      setError('رمز عبور و تکرار آن با هم برابر نیستند.');
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await registerStudent({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        username: regUsername.trim() || undefined,
        password: regPassword,
        confirmPassword,
      });
      setRegPassword('');
      setConfirmPassword('');
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت‌نام انجام نشد.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162133]/60"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#FFFDF8] border border-[#D4CBB8] rounded-2xl shadow-xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#E5E0D5]">
              <div>
                <h2 id="auth-modal-title" className="text-lg font-bold text-[#182230]">
                  {mode === 'login' ? 'ورود به تماشاخانه کلاس' : 'ثبت‌نام دانش‌آموز جدید'}
                </h2>
                <p className="text-xs text-[#596578] mt-0.5">
                  {mode === 'login'
                    ? 'نام کامل یا نام کاربری و رمز خود را بنویسید'
                    : 'با نام و نام خانوادگی و رمز عبور عضو شوید'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="بستن پنجره"
                className="p-2 rounded-lg text-[#596578] hover:text-[#182230] hover:bg-[#EDEAE0] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Segmented Switch */}
            <div className="px-6 pt-5">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EDEAE0] rounded-xl">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`py-2 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-[#182230] shadow-xs'
                      : 'text-[#596578] hover:text-[#182230]'
                  }`}
                >
                  ورود به حساب
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`py-2 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-[#182230] shadow-xs'
                      : 'text-[#596578] hover:text-[#182230]'
                  }`}
                >
                  ثبت‌نام دانش‌آموز
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4">
              {contextNotice && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEF3C7]/70 border border-[#F59E0B]/30 text-[#92400E] text-sm">
                  <Lock className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{contextNotice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-sm"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {mode === 'login' ? (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-name"
                      className="block text-sm font-medium text-[#182230] mb-1.5"
                    >
                      نام و نام خانوادگی (یا نام کاربری)
                    </label>
                    <input
                      id="login-name"
                      type="text"
                      autoFocus
                      value={loginName}
                      onChange={(e) => setLoginName(e.target.value)}
                      placeholder="مثلاً: علی رضایی یا نام کاربری مدیر"
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-sm font-medium text-[#182230] mb-1.5"
                    >
                      رمز عبور
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="رمز عبور خود را وارد کنید"
                        autoComplete="current-password"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'پنهان کردن رمز' : 'نمایش رمز'}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#596578] hover:text-[#182230] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{submitting ? 'در حال ورود...' : 'ورود به کلاس'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="reg-username"
                      className="block text-sm font-medium text-[#182230] mb-1.5"
                    >
                      نام کاربری دلخواه (اختیاری)
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="مثلاً: علی امیری"
                      autoComplete="username"
                      maxLength={40}
                      className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                    <p className="text-xs text-[#596578] mt-1">اگر خالی بماند، نام و نام خانوادگی به‌عنوان نام کاربری استفاده می‌شود.</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="reg-first"
                        className="block text-sm font-medium text-[#182230] mb-1.5"
                      >
                        نام
                      </label>
                      <input
                        id="reg-first"
                        type="text"
                        autoFocus
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="مثلاً: سارا"
                        autoComplete="given-name"
                        className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="reg-last"
                        className="block text-sm font-medium text-[#182230] mb-1.5"
                      >
                        نام خانوادگی
                      </label>
                      <input
                        id="reg-last"
                        type="text"
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="مثلاً: محمدی"
                        autoComplete="family-name"
                        className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reg-password"
                      className="block text-sm font-medium text-[#182230] mb-1.5"
                    >
                      رمز عبور (حداقل ۸ کاراکتر)
                    </label>
                    <div className="relative">
                      <input
                        id="reg-password"
                        type={showPassword ? 'text' : 'password'}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="یک رمز مطمئن انتخاب کنید"
                        autoComplete="new-password"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'پنهان کردن رمز' : 'نمایش رمز'}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#596578] hover:text-[#182230] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reg-confirm"
                      className="block text-sm font-medium text-[#182230] mb-1.5"
                    >
                      تکرار رمز عبور
                    </label>
                    <input
                      id="reg-confirm"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="رمز عبور را دوباره بنویسید"
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#1E6049] hover:bg-[#174D3A] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{submitting ? 'در حال ساخت حساب...' : 'تکمیل ثبت‌نام'}</span>
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
