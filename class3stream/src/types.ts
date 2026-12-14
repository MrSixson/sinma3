export type UserRole = 'admin' | 'student';

export interface User {
  id: number;
  username: string;
  firstName: string;
  lastName: string;
  displayName: string;
  role: UserRole;
}

export interface RegisteredUserSummary {
  id: number;
  firstName: string;
  lastName: string;
  displayName: string;
  role: UserRole;
  likesCount: number;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  studentId: number;
  senderId: number;
  senderName: string;
  senderRole: UserRole;
  body: string;
  createdAt: string;
}

export interface ChatThread {
  studentId: number;
  firstName: string;
  lastName: string;
  displayName: string;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface VideoItem {
  id: string;
  title: string;
  description: string;
  subject: string;
  lessonNumber: string;
  durationLabel: string;
  coverUrl: string;
  streamUrl: string;
  viewsCount: number;
  likesCount: number;
  likedByMe: boolean;
  authorName: string;
  createdAt: string;
}

export const SUBJECTS = [
  'همه درس‌ها',
  'ریاضی',
  'علوم تجربی',
  'فارسی',
  'مطالعات اجتماعی',
  'هدیه‌های آسمان',
  'هنر و خلاقیت',
] as const;

export const UPLOAD_SUBJECTS = SUBJECTS.filter((s) => s !== 'همه درس‌ها');

export const PRESET_COVERS: Record<string, string> = {
  'ریاضی': new URL('../assets/images/cover_math_third_grade_1797162866051.jpg', import.meta.url).href,
  'علوم تجربی': new URL('../assets/images/cover_science_third_grade_1797162866333.jpg', import.meta.url).href,
  'فارسی': new URL('../assets/images/cover_persian_literature_1797162867846.jpg', import.meta.url).href,
  'مطالعات اجتماعی': new URL('../assets/images/cover_social_studies_1797162868030.jpg', import.meta.url).href,
  'هدیه‌های آسمان': new URL('../assets/images/cover_persian_literature_1797162867846.jpg', import.meta.url).href,
  'هنر و خلاقیت': new URL('../assets/images/hero_classic_cinema_classroom_1797162866629.jpg', import.meta.url).href,
};
