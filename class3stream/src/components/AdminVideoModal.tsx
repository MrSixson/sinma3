import { useEffect, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, Film, Link2, Upload, X } from 'lucide-react';
import { PRESET_COVERS, UPLOAD_SUBJECTS, type VideoItem } from '../types';
import { createVideo, updateVideo } from '../api/client';

interface AdminVideoModalProps {
  isOpen: boolean;
  editingVideo: VideoItem | null;
  onClose: () => void;
  onSaved: (video: VideoItem, isEdit: boolean) => void;
}

export function AdminVideoModal({ isOpen, editingVideo, onClose, onSaved }: AdminVideoModalProps) {
  const isEdit = Boolean(editingVideo);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState<string>(UPLOAD_SUBJECTS[0]);
  const [lessonNumber, setLessonNumber] = useState('');
  const [durationLabel, setDurationLabel] = useState('');
  const [description, setDescription] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState<string>(PRESET_COVERS['ریاضی']);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingVideo) {
      setTitle(editingVideo.title);
      setSubject(editingVideo.subject);
      setLessonNumber(editingVideo.lessonNumber);
      setDurationLabel(editingVideo.durationLabel);
      setDescription(editingVideo.description);
      setVideoUrl(editingVideo.streamUrl || '');
      setCoverUrl(editingVideo.coverUrl || PRESET_COVERS[editingVideo.subject] || PRESET_COVERS['ریاضی']);
    } else {
      setTitle('');
      setSubject(UPLOAD_SUBJECTS[0]);
      setLessonNumber('');
      setDurationLabel('');
      setDescription('');
      setVideoUrl('');
      setCoverUrl(PRESET_COVERS[UPLOAD_SUBJECTS[0]]);
    }
  }, [isOpen, editingVideo]);

  const handleSubjectChange = (nextSubject: string) => {
    setSubject(nextSubject);
    if (!isEdit) setCoverUrl(PRESET_COVERS[nextSubject] || PRESET_COVERS['ریاضی']);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !description.trim()) {
      setError('لطفاً عنوان و توضیحات درس را کامل کنید.');
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(videoUrl.trim());
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error();
    } catch {
      setError('لینک ویدیو باید یک آدرس عمومی و معتبر با HTTPS باشد.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        subject,
        lessonNumber: lessonNumber.trim() || 'درس آموزشی',
        durationLabel: durationLabel.trim(),
        description: description.trim(),
        videoUrl: videoUrl.trim(),
        coverUrl,
      };
      const res = editingVideo
        ? await updateVideo(editingVideo.id, payload)
        : await createVideo(payload);
      onSaved(res.video, isEdit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت درس آموزشی.');
    } finally {
      setSubmitting(false);
    }
  };

  const uniquePresetCovers = Array.from(new Set(Object.values(PRESET_COVERS)));

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#182230]/55 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="admin-video-modal-title" onClick={onClose}>
          <motion.div initial={{ opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }} onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl bg-[#FAF8F4] border border-[#D8D2C5] rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#E5E0D5]">
              <div>
                <h2 id="admin-video-modal-title" className="text-lg font-bold text-[#182230]">{isEdit ? 'ویرایش مشخصات درس' : 'افزودن درس آموزشی جدید'}</h2>
                <p className="text-xs text-[#596578] mt-0.5">فقط مدیر کلاس می‌تواند درس جدید منتشر کند یا مشخصات آن را تغییر دهد.</p>
              </div>
              <button type="button" onClick={onClose} aria-label="بستن" className="p-2 rounded-lg text-[#596578] hover:text-[#182230] hover:bg-[#EDEAE0] transition-colors cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
              {error && <div role="alert" className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-sm"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /><span>{error}</span></div>}

              <div>
                <label htmlFor="video-url" className="block text-sm font-medium text-[#182230] mb-1.5">لینک مستقیم ویدیو (HTTPS)</label>
                <div className="flex items-center gap-2 p-3 bg-white border border-[#B6AEA0] rounded-xl">
                  <Link2 className="w-5 h-5 text-[#1E3A5F] shrink-0" />
                  <input id="video-url" type="url" required value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://example.com/lesson.mp4" className="w-full min-w-0 text-sm text-[#182230] outline-none" />
                </div>
                <p className="text-xs text-[#596578] mt-1.5">آدرس باید مستقیماً فایل ویدیویی یا پخش‌کننده سازگار با مرورگر را ارائه کند. لینک صفحه اشتراک‌گذاری معمولاً کافی نیست.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                <div className="sm:col-span-5">
                  <span className="block text-sm font-medium text-[#182230] mb-1.5">پیش‌نمایش کاور</span>
                  <div className="aspect-4/3 rounded-xl overflow-hidden border border-[#D8D2C5] bg-[#EDEAE0]"><img src={coverUrl} alt="پیش‌نمایش کاور" className="w-full h-full object-cover" /></div>
                </div>
                <div className="sm:col-span-7">
                  <span className="block text-sm font-medium text-[#182230] mb-1.5">انتخاب کاور آماده</span>
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                    {uniquePresetCovers.map((preset) => (
                      <button key={preset} type="button" aria-label="انتخاب کاور" aria-pressed={coverUrl === preset} onClick={() => setCoverUrl(preset)} className={`aspect-4/3 rounded-lg overflow-hidden border-2 ${coverUrl === preset ? 'border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20' : 'border-transparent opacity-80 hover:opacity-100'}`}>
                        <img src={preset} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-[#596578] mt-2">آپلود تصویر اختصاصی تا زمان اتصال فضای ذخیره‌سازی غیرفعال است.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="video-title" className="block text-sm font-medium text-[#182230] mb-1.5">عنوان درس</label>
                  <input id="video-title" type="text" maxLength={160} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً: آموزش ضرب دو رقمی" className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1E3A5F]" />
                </div>
                <div>
                  <label htmlFor="video-subject" className="block text-sm font-medium text-[#182230] mb-1.5">درس پایه سوم</label>
                  <select id="video-subject" value={subject} onChange={(e) => handleSubjectChange(e.target.value)} className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230]">{UPLOAD_SUBJECTS.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                </div>
                <div>
                  <label htmlFor="video-lesson" className="block text-sm font-medium text-[#182230] mb-1.5">شماره درس یا فصل</label>
                  <input id="video-lesson" type="text" maxLength={100} value={lessonNumber} onChange={(e) => setLessonNumber(e.target.value)} placeholder="مثلاً: فصل سوم، درس دوم" className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230]" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="video-duration" className="block text-sm font-medium text-[#182230] mb-1.5">مدت زمان (اختیاری)</label>
                  <input id="video-duration" type="text" maxLength={30} value={durationLabel} onChange={(e) => setDurationLabel(e.target.value)} placeholder="مثلاً: ۱۲:۳۰" className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230]" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="video-description" className="block text-sm font-medium text-[#182230] mb-1.5">توضیحات درس برای دانش‌آموزان</label>
                  <textarea id="video-description" rows={3} maxLength={3000} required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="توضیح دهید دانش‌آموزان در این فیلم چه نکته‌هایی یاد می‌گیرند..." className="w-full px-3.5 py-2.5 bg-white border border-[#D8D2C5] rounded-xl text-sm text-[#182230]" />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E5E0D5]">
                <button type="button" onClick={onClose} disabled={submitting} className="px-4 py-2 text-sm font-medium text-[#4A5568] rounded-xl hover:bg-[#EDEAE0] disabled:opacity-60">انصراف</button>
                <button type="submit" disabled={submitting} className="flex items-center gap-2 px-5 py-2.5 bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 text-white text-sm font-semibold rounded-xl"><Film className="w-4 h-4" /><span>{submitting ? 'در حال ذخیره...' : isEdit ? 'ذخیره تغییرات' : 'انتشار درس'}</span></button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
