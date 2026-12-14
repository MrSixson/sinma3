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

async function videoRequest<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/cinema-videos`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || 'خطا در سرویس فیلم‌ها.');
  return data;
}

export async function fetchRegisteredUsers(): Promise<{ users: RegisteredUserSummary[] }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('برای مشاهده فهرست دانش‌آموزان وارد حساب معلم شوید.');
  const response = await fetch(`${SUPABASE_URL}/functions/v1/cinema-admin`, {
    method: 'POST',
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'users' }),
  });
  const data = await response.json().catch(() => ({})) as { users?: RegisteredUserSummary[]; error?: string };
  if (!response.ok) throw new Error(data.error || 'خطا در دریافت فهرست دانش‌آموزان.');
  return { users: data.users ?? [] };
}

async function chatRequest<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('برای استفاده از گفتگو ابتدا وارد حساب شوید.');
  const response = await fetch(`${SUPABASE_URL}/functions/v1/cinema-chat`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || 'خطا در سرویس گفتگو.');
  return data;
}

export async function fetchChatUnreadCount(): Promise<{ unreadCount: number }> {
  return chatRequest<{ unreadCount: number }>('unread');
}

export async function fetchChatThreads(): Promise<{ threads: ChatThread[] }> {
  return chatRequest<{ threads: ChatThread[] }>('threads');
}

export async function fetchChatMessages(studentId?: number): Promise<{ messages: ChatMessage[] }> {
  return chatRequest<{ messages: ChatMessage[] }>('messages', studentId ? { studentId } : {});
}

export async function sendChatMessage(payload: { body: string; studentId?: number }): Promise<{ message: ChatMessage }> {
  return chatRequest<{ message: ChatMessage }>('send', payload);
}

export async function markChatRead(studentId?: number): Promise<void> {
  await chatRequest<{ ok: boolean }>('read', studentId ? { studentId } : {});
}

export function subscribeChatMessages(
  onMessage: (message: ChatMessage) => void,
  onStatus: (status: 'connected' | 'reconnecting' | 'disconnected') => void
) {
  const channel = supabase.channel(`cinema-chat-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cinema_chat_messages' }, (payload) => {
      const row = payload.new as { id:string; student_id:number; sender_id:number; sender_name:string; sender_role:'admin'|'student'; body:string; created_at:string };
      onMessage({ id:row.id, studentId:Number(row.student_id), senderId:Number(row.sender_id), senderName:row.sender_name, senderRole:row.sender_role, body:row.body, createdAt:row.created_at });
    })
    .subscribe((status) => {
      if(status==='SUBSCRIBED') onStatus('connected');
      else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') onStatus('reconnecting');
      else if(status==='CLOSED') onStatus('disconnected');
    });
  return () => { void supabase.removeChannel(channel); };
}

export async function fetchVideos(params: { subject?: string; q?: string; sort?: 'newest'|'popular' }): Promise<{ videos: VideoItem[] }> {
  const result = await videoRequest<{ videos: VideoItem[] }>('list');
  let videos = result.videos;
  if(params.subject && params.subject!=='همه درس‌ها') videos=videos.filter(v=>v.subject===params.subject);
  if(params.q?.trim()) {
    const q=params.q.trim().toLocaleLowerCase();
    videos=videos.filter(v=>[v.title,v.description,v.subject,v.lessonNumber].some(x=>x.toLocaleLowerCase().includes(q)));
  }
  if(params.sort==='popular') videos=[...videos].sort((a,b)=>b.likesCount-a.likesCount||b.viewsCount-a.viewsCount);
  return { videos };
}

export async function toggleVideoLike(videoId:string):Promise<{liked:boolean;likesCount:number}> {
  return videoRequest('like',{id:videoId});
}
export async function recordVideoView(videoId:string):Promise<{viewsCount:number}> {
  return videoRequest('view',{id:videoId});
}
export async function deleteVideo(videoId:string):Promise<void> {
  await videoRequest('delete',{id:videoId});
}

export async function updateVideo(videoId:string,formData:FormData):Promise<{video:VideoItem}> {
  let coverPath:string|undefined;
  const cover=formData.get('cover');
  if(cover instanceof File && cover.size>0) {
    const signed=await videoRequest<{path:string;token:string;bucket:string}>('prepare-upload',{kind:'cover',fileName:cover.name,mime:cover.type,size:cover.size});
    const {error}=await supabase.storage.from(signed.bucket).uploadToSignedUrl(signed.path,signed.token,cover,{contentType:cover.type,upsert:false});
    if(error) throw error;
    coverPath=signed.path;
  }
  return videoRequest('edit',{
    id:videoId,title:formData.get('title'),description:formData.get('description'),
    subject:formData.get('subject'),lessonNumber:formData.get('lessonNumber'),
    durationLabel:formData.get('durationLabel'),coverPath,
  });
}

export async function uploadVideoWithProgress(formData:FormData,onProgress:(percent:number)=>void):Promise<{video:VideoItem}> {
  const file=formData.get('video');
  if(!(file instanceof File)) throw new Error('فایل ویدیو انتخاب نشده است.');
  const signed=await videoRequest<{path:string;token:string;bucket:string}>('prepare-upload',{
    kind:'video',fileName:file.name,mime:file.type,size:file.size,
  });
  onProgress(5);
  const {error}=await supabase.storage.from(signed.bucket).uploadToSignedUrl(signed.path,signed.token,file,{
    contentType:file.type,upsert:false,
  });
  if(error) throw error;
  onProgress(88);
  let coverPath:string|undefined;
  const cover=formData.get('cover');
  if(cover instanceof File && cover.size>0) {
    const coverSigned=await videoRequest<{path:string;token:string;bucket:string}>('prepare-upload',{
      kind:'cover',fileName:cover.name,mime:cover.type,size:cover.size,
    });
    const {error:coverError}=await supabase.storage.from(coverSigned.bucket).uploadToSignedUrl(coverSigned.path,coverSigned.token,cover,{
      contentType:cover.type,upsert:false,
    });
    if(coverError) throw coverError;
    coverPath=coverSigned.path;
  }
  const presetCover=formData.get('presetCover');
  const result=await videoRequest<{video:VideoItem}>('publish',{
    title:formData.get('title'),subject:formData.get('subject'),lessonNumber:formData.get('lessonNumber'),
    durationLabel:formData.get('durationLabel'),description:formData.get('description'),
    videoPath:signed.path,videoMime:file.type,coverPath,
    coverUrl:!coverPath && typeof presetCover==='string' ? presetCover : undefined,
  });
  onProgress(100);
  return result;
}

