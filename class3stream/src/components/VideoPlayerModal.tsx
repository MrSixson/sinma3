import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Heart, X } from 'lucide-react';
import type { VideoItem } from '../types';
import { recordVideoView } from '../api/client';

interface VideoPlayerModalProps {
  video: VideoItem | null;
  onClose: () => void;
  onToggleLike: (videoId: string) => void;
  onViewRecorded: (videoId: string, viewsCount: number) => void;
}

function toPersianNumbers(n: number): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

export function VideoPlayerModal({
  video,
  onClose,
  onToggleLike,
  onViewRecorded,
}: VideoPlayerModalProps) {
  const recordedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!video) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [video, onClose]);

  useEffect(() => {
    if (!video) return;
    if (recordedIdsRef.current.has(video.id)) return;
    recordedIdsRef.current.add(video.id);

    recordVideoView(video.id)
      .then((res) => onViewRecorded(video.id, res.viewsCount))
      .catch(() => {
        // Ignore non-critical view counter failures
      });
  }, [video, onViewRecorded]);

  return (
    <AnimatePresence>
      {video && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#111827]/80 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="player-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl bg-[#FFFDF8] border border-[#D4CBB8] rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            {/* Cinema Frame Top Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#EAE3D5]">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#596578] mb-1">
                  <span className="font-semibold text-[#B45309]">{video.subject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{video.lessonNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{video.durationLabel}</span>
                </div>
                <h2
                  id="player-modal-title"
                  className="text-lg sm:text-xl font-bold text-[#162133] truncate"
                >
                  {video.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="بستن پخش‌کننده"
                className="p-2 rounded-lg text-[#596578] hover:text-[#162133] hover:bg-[#EBE5D8] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cinema Stage */}
            <div className="overflow-y-auto">
              <div className="bg-[#0F1724] aspect-video w-full relative border-b border-[#D4CBB8]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-0 h-2 bg-[#0F1724]/85 film-sprockets z-10"
                />
                <video
                  key={video.id}
                  src={video.streamUrl}
                  poster={video.coverUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              </div>

              {/* Lesson Notes & Like Action */}
              <div className="p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E0D5]">
                  <div className="flex items-center gap-3 text-sm text-[#4A5568]">
                    <span>آموزگار: {video.authorName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {toPersianNumbers(video.viewsCount)} بازدید
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleLike(video.id)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      video.likedByMe
                        ? 'bg-[#FEF2F2] border-[#DC2626]/30 text-[#B91C1C]'
                        : 'bg-white border-[#D8D2C5] text-[#182230] hover:bg-[#EDEAE0]'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 transition-transform ${
                        video.likedByMe ? 'fill-[#DC2626] text-[#DC2626] scale-110' : ''
                      }`}
                    />
                    <span>{video.likedByMe ? 'پسندیده شد' : 'پسندیدن این درس'}</span>
                    <span className="tabular-nums font-bold">
                      ({toPersianNumbers(video.likesCount)})
                    </span>
                  </button>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-[#182230] mb-2">توضیحات درس</h3>
                  <p className="text-[15px] leading-relaxed text-[#374151] whitespace-pre-line">
                    {video.description}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
