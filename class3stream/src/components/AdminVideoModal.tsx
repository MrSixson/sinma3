import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, Film, ImagePlus, Upload, X } from 'lucide-react';
import { PRESET_COVERS, UPLOAD_SUBJECTS, type VideoItem } from '../types';
import { updateVideo, uploadVideoWithProgress } from '../api/client';

interface AdminVideoModalProps {
  isOpen: boolean;
  editingVideo: VideoItem | null;
  onClose: () => void;
  onSaved: (video: VideoItem, isEdit: boolean) => void;
}

export function AdminVideoModal({
  isOpen,
  editingVideo,
  onClose,
  onSaved,
}: AdminVideoModalProps) {
  const isEdit = Boolean(editingVideo);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState<string>(UPLOAD_SUBJECTS[0]);
  const [lessonNumber, setLessonNumber] = useState('');
  const [durationLabel, setDurationLabel] = useState('');
  const [description, setDescription] = useState('');

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string>(PRESET_COVERS['ریاضی']);
  const [selectedPresetCover, setSelectedPresetCover] = useState<string>(PRESET_COVERS['ریاضی']);

  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setUploadProgress(0);
    setRemainingSeconds(null);
    setVideoFile(null);
    setCoverFile(null);

    if (editingVideo) {
      setTitle(editingVideo.title);
      setSubject(editingVideo.subject);
      setLessonNumber(editingVideo.lessonNumber);
      setDurationLabel(editingVideo.durationLabel);
      setDescription(editingVideo.description);
      setCoverPreviewUrl(editingVideo.coverUrl);
      setSelectedPresetCover(editingVideo.coverUrl);
    } else {
      setTitle('');
      setSubject(UPLOAD_SUBJECTS[0]);
      setLessonNumber('');
      setDurationLabel('');
      setDescription('');
      const defaultCover = PRESET_COVERS[UPLOAD_SUBJECTS[0]];
      setCoverPreviewUrl(defaultCover);
      setSelectedPresetCover(defaultCover);
    }
  }, [isOpen, editingVideo]);

  useEffect(() => {
    return () => {
      if (coverPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(coverPreviewUrl);
      }
    };
  }, [coverPreviewUrl]);

  const handleVideoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setVideoFile(file);
  };

  const handleCoverChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    setCoverFile(file);
    const objectUrl = URL.createObjectURL(file);
    setCoverPreviewUrl(objectUrl);
  };

  const handleSelectPreset = (coverUrl: string) => {
    setCoverFile(null);
    setSelectedPresetCover(coverUrl);
    setCoverPreviewUrl(coverUrl);
  };

  const handleSubjectChange = (nextSubject: string) => {
    setSubject(nextSubject);
    if (!isEdit && !coverFile) {
      const preset = PRESET_COVERS[nextSubject] || PRESET_COVERS['ریاضی'];
      setSelectedPresetCover(preset);
      setCoverPreviewUrl(preset);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('لطفاً عنوان فیلم آموزشی را بنویسید.');
      return;
    }
    if (!description.trim()) {
      setError('لطفاً توضیحات درس را برای دانش‌آموزان وارد کنید.');
      return;
    }
    if (!isEdit && !videoFile) {
      setError('لطفاً فایل فیلم (MP4، WebM یا MOV) را انتخاب کنید.');
      return;
    }

    const formData = new FormData();
    formData.append('title', title.trim());
    formData.append('subject', subject);
    formData.append('lessonNumber', lessonNumber.trim() || 'درس آموزشی');
    if (durationLabel.trim()) {
      formData.append('durationLabel', durationLabel.trim());
    }
    formData.append('description', description.trim());

    if (videoFile) {
      formData.append('video', videoFile);
    }
    if (coverFile) {
      formData.append('cover', coverFile);
    } else if (selectedPresetCover && !selectedPresetCover.startsWith('/api/covers/')) {
      formData.append('presetCover', selectedPresetCover);
    }

    setSubmitting(true);
    try {
      if (editingVideo) {
        const res = await updateVideo(editingVideo.id, formData);
        onSaved(res.video, true);
      } else {
        const res = await uploadVideoWithProgress(formData, (percent, remaining) => {
          setUploadProgress(percent);
          setRemainingSeconds(remaining);
        });
        onSaved(res.video, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت فیلم آموزشی.');
    } finally {
      setSubmitting(false);
    }
  };

  const uniquePresetCovers = Array.from(new Set(Object.values(PRESET_COVERS)));

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#182230]/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-video-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#FAF8F4] border border-[#D8D2C5] rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#E5E0D5]">
              <div>
                <h2 id="admin-video-modal-title" className="text-lg font-bold text-[#182230]">
                  {isEdit ? 'ویرایش مشخصات و کاور فیلم' : 'آپلود فیلم آموزشی جدید'}
                </h2>
                <p className="text-xs text-[#596578] mt-0.5">
                  فقط مدیر کلاس می‌تواند فیلم جدید اضافه کند یا کاور و توضیحات را تغییر دهد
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

            <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-sm"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {!isEdit && (
                <div>
                  <label className="block text-sm font-medium text-[#182230] mb-1.5">
                    فایل فیلم آموزشی (MP4، WebM یا MOV)
                  </label>
                  <label className="flex items-center justify-between gap-4 p-4 bg-white border border-dashed border-[#B6AEA0] rounded-xl hover:border-[#1E3A5F] transition-colors cursor-pointer">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-[#EDEAE0] flex items-center justify-center text-[#1E3A5F] shrink-0">
                        <Film className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#182230] truncate">
                          {videoFile ? videoFile.name : 'برای انتخاب فیلم از دستگاه کلیک کنید'}
                        </p>
                        <p className="text-xs text-[#596578]">
                          {videoFile
                            ? `${(videoFile.size / (1024 * 1024)).toFixed(1)} مگابایت`
                            : 'حداکثر حجم مجاز: ۲۵۰ مگابایت'}
                        </p>
                      </div>
                    </div>
                    <span className="px-3 py-1.5 bg-[#EDEAE0] text-[#182230] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0">
                      انتخاب فایل
                    </span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                      onChange={handleVideoChange}
                      className="sr-only"
                    />
                  </label>
                </div>
              )}

              {/* Cover Image Selection & Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                <div className="sm:col-span-5">
                  <span className="block text-sm font-medium text-[#182230] mb-1.5">
                    پیش‌نمایش کاور فیلم
                  </span>
                  <div className="aspect-4/3 rounded-xl overflow-hidden border border-[#D8D2C5] bg-[#EDEAE0]">
                    <img
                      src={coverPreviewUrl}
                      alt="پیش‌نمایش کاور"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                <div className="sm:col-span-7 space-y-3">
                  <div>
                    <span className="block text-sm font-medium text-[#182230] mb-1.5">
                      تصویر کاور دلخواه (اختیاری)
                    </span>
                    <label className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm font-medium text-[#182230] hover:bg-[#EDEAE0] transition-colors cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#B45309]" />
                      <span>{coverFile ? coverFile.name : 'آپلود تصویر کاور از دستگاه'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        onChange={handleCoverChange}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <div>
                    <span className="block text-xs text-[#596578] mb-1.5">
                      یا یکی از کاورهای کلاسیک آماده را انتخاب کنید:
                    </span>
                    <div className="grid grid-cols-5 gap-2">
                      {uniquePresetCovers.map((presetUrl) => {
                        const active = !coverFile && selectedPresetCover === presetUrl;
                        return (
                          <button
                            key={presetUrl}
                            type="button"
                            onClick={() => handleSelectPreset(presetUrl)}
                            className={`aspect-4/3 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                              active
                                ? 'border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20'
                                : 'border-transparent opacity-80 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={presetUrl}
                              alt="کاور آماده"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Metadata Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="video-title"
                    className="block text-sm font-medium text-[#182230] mb-1.5"
                  >
                    عنوان فیلم
                  </label>
                  <input
                    id="video-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثلاً: آموزش ضرب دو رقمی با جدول ارزش مکانی"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="video-subject"
                    className="block text-sm font-medium text-[#182230] mb-1.5"
                  >
                    درس پایه دوم
                  </label>
                  <select
                    id="video-subject"
                    value={subject}
                    onChange={(e) => handleSubjectChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                  >
                    {UPLOAD_SUBJECTS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="video-lesson"
                    className="block text-sm font-medium text-[#182230] mb-1.5"
                  >
                    شماره درس یا فصل
                  </label>
                  <input
                    id="video-lesson"
                    type="text"
                    value={lessonNumber}
                    onChange={(e) => setLessonNumber(e.target.value)}
                    placeholder="مثلاً: فصل سوم · درس دوم"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="video-duration"
                    className="block text-sm font-medium text-[#182230] mb-1.5"
                  >
                    مدت زمان (اختیاری — در صورت خالی بودن خودکار محاسبه می‌شود)
                  </label>
                  <input
                    id="video-duration"
                    type="text"
                    value={durationLabel}
                    onChange={(e) => setDurationLabel(e.target.value)}
                    placeholder="مثلاً: ۱۲:۳۰"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="video-description"
                    className="block text-sm font-medium text-[#182230] mb-1.5"
                  >
                    توضیحات فیلم برای دانش‌آموزان
                  </label>
                  <textarea
                    id="video-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="توضیح دهید بچه‌ها در این فیلم چه نکته‌هایی یاد می‌گیرند..."
                    className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                </div>
              </div>

              {submitting && !isEdit && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#182230]">
                    <span>{uploadProgress < 88 ? 'در حال آپلود فایل ویدیو...' : uploadProgress < 96 ? 'در حال ذخیره کاور...' : uploadProgress < 100 ? 'در حال انتشار فیلم...' : 'آپلود کامل شد'}</span>
                    <span className="tabular-nums font-semibold">{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-3 bg-[#EDEAE0] rounded-full overflow-hidden" role="progressbar" aria-label="پیشرفت آپلود ویدیو" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress}>
                    <div
                      className="h-full bg-[#1E3A5F] transition-[width] duration-200 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#596578]">
                    <span>{videoFile ? `حجم فایل: ${(videoFile.size / (1024 * 1024)).toFixed(1)} مگابایت` : ''}</span>
                    <span>{uploadProgress < 88 ? (remainingSeconds === null ? 'در حال محاسبه زمان باقی‌مانده...' : remainingSeconds <= 0 ? 'تقریباً تمام شد' : `زمان باقی‌مانده: ${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`) : uploadProgress < 100 ? 'در حال نهایی‌سازی انتشار...' : 'آماده نمایش در سایت'}</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E5E0D5]">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-[#4A5568] hover:text-[#182230] rounded-xl hover:bg-[#EDEAE0] transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex items-center gap-2 px-5 py-2.5 bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'در حال ذخیره...'
                      : isEdit
                        ? 'ذخیره تغییرات'
                        : 'انتشار فیلم آموزشی'}
                  </span>
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
