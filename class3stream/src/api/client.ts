import { supabase, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../lib/supabase';
import type {
  ChatMessage,
  ChatThread,
  RegisteredUserSummary,
  User,
  VideoItem,
} from '../types';

let inMemoryToken: string | null = null;

supabase.auth.onAuthStateChange((_event, session) => {
  inMemoryToken = session?.access_token ?? null;
});

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function authRequest<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const headers = new Headers({
    apikey: SUPABASE_PUBLISHABLE_KEY,
    'Content-Type': 'application/json',
  });
  if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);

  const response = await fetch(`${SUPABASE_URL}/functions/v1/cinema-auth`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || 'خطایی در سرویس ورود رخ داد.');
  return data;
}

type AuthResponse = {
  user: User;
  session: { access_token: string; refresh_token: string };
};

async function persistAuthSession(session: AuthResponse['session']): Promise<void> {
  const { error } = await supabase.auth.setSession(session);
  if (error) throw error;
  inMemoryToken = session.access_token;
}

export async function fetchMe(): Promise<{ user: User | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    inMemoryToken = null;
    return { user: null };
  }
  inMemoryToken = session.access_token;
  const result = await authRequest<{ user: User | null }>('me');
  return result;
}

export async function loginAccount(payload: {
  name: string;
  password: string;
}): Promise<{ user: User; token: string }> {
  const result = await authRequest<AuthResponse>('login', payload);
  await persistAuthSession(result.session);
  return { user: result.user, token: result.session.access_token };
}

export async function registerStudent(payload: {
  firstName: string;
  lastName: string;
  password: string;
  confirmPassword: string;
}): Promise<{ user: User; token: string }> {
  const result = await authRequest<AuthResponse>('register', payload);
  await persistAuthSession(result.session);
  return { user: result.user, token: result.session.access_token };
}

export async function logoutAccount(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  inMemoryToken = null;
  if (error) throw error;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (inMemoryToken) headers.set('Authorization', `Bearer ${inMemoryToken}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || 'خطایی در ارتباط با سرور رخ داد.');
  return data;
}

export async function fetchRegisteredUsers(): Promise<{ users: RegisteredUserSummary[] }> {
  return apiFetch<{ users: RegisteredUserSummary[] }>('/api/admin/users');
}

export async function fetchChatUnreadCount(): Promise<{ unreadCount: number }> {
  return apiFetch<{ unreadCount: number }>('/api/chat/unread');
}

export async function fetchChatThreads(): Promise<{ threads: ChatThread[] }> {
  return apiFetch<{ threads: ChatThread[] }>('/api/chat/threads');
}

export async function fetchChatMessages(
  studentId?: number
): Promise<{ messages: ChatMessage[] }> {
  const qs = studentId ? `?studentId=${encodeURIComponent(String(studentId))}` : '';
  return apiFetch<{ messages: ChatMessage[] }>(`/api/chat/messages${qs}`);
}

export async function sendChatMessage(payload: {
  body: string;
  studentId?: number;
}): Promise<{ message: ChatMessage }> {
  return apiFetch<{ message: ChatMessage }>('/api/chat/messages', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function markChatRead(studentId?: number): Promise<void> {
  await apiFetch('/api/chat/read', {
    method: 'POST',
    body: JSON.stringify(studentId ? { studentId } : {}),
  });
}

export async function fetchVideos(params: {
  subject?: string;
  q?: string;
  sort?: 'newest' | 'popular';
}): Promise<{ videos: VideoItem[] }> {
  const search = new URLSearchParams();
  if (params.subject && params.subject !== 'همه درس‌ها') search.set('subject', params.subject);
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.sort) search.set('sort', params.sort);
  const qs = search.toString();
  return apiFetch<{ videos: VideoItem[] }>(`/api/videos${qs ? `?${qs}` : ''}`);
}

export async function toggleVideoLike(
  videoId: string
): Promise<{ liked: boolean; likesCount: number }> {
  return apiFetch<{ liked: boolean; likesCount: number }>(
    `/api/videos/${encodeURIComponent(videoId)}/like`,
    { method: 'POST' }
  );
}

export async function recordVideoView(videoId: string): Promise<{ viewsCount: number }> {
  return apiFetch<{ viewsCount: number }>(`/api/videos/${encodeURIComponent(videoId)}/view`, {
    method: 'POST',
  });
}

export async function deleteVideo(videoId: string): Promise<void> {
  await apiFetch(`/api/videos/${encodeURIComponent(videoId)}`, { method: 'DELETE' });
}

export async function updateVideo(
  videoId: string,
  formData: FormData
): Promise<{ video: VideoItem }> {
  return apiFetch<{ video: VideoItem }>(`/api/videos/${encodeURIComponent(videoId)}`, {
    method: 'PATCH',
    body: formData,
  });
}

export function uploadVideoWithProgress(
  formData: FormData,
  onProgress: (percent: number) => void
): Promise<{ video: VideoItem }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as {
          video?: VideoItem;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.video) {
          onProgress(100);
          resolve({ video: data.video });
        } else {
          reject(new Error(data.error || 'خطا در آپلود فیلم.'));
        }
      } catch {
        reject(new Error('پاسخ سرور نامعتبر بود.'));
      }
    };

    xhr.onerror = () => reject(new Error('ارتباط با سرور قطع شد.'));
    xhr.send(formData);
  });
}
