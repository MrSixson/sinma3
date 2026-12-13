import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const configuredSessionSecret = process.env.SESSION_SECRET?.trim();
if (NODE_ENV === 'production' && (!configuredSessionSecret || configuredSessionSecret.length < 32)) {
  throw new Error('Production requires SESSION_SECRET with at least 32 characters.');
}
const VIDEOS_DIR = path.resolve(DATA_DIR, 'uploads', 'videos');
const COVERS_DIR = path.resolve(DATA_DIR, 'uploads', 'covers');
const DIST_DIR = path.resolve(process.cwd(), 'dist');

fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(COVERS_DIR, { recursive: true });

const SESSION_COOKIE_NAME = 'cinema_session';
const SESSION_SECRET = configuredSessionSecret || crypto.randomBytes(32).toString('hex');

const ALLOWED_SUBJECTS = new Set([
  'ریاضی',
  'علوم تجربی',
  'فارسی',
  'مطالعات اجتماعی',
  'هدیه‌های آسمان',
  'هنر و خلاقیت',
]);

const DEFAULT_COVERS_BY_SUBJECT: Record<string, string> = {
  'ریاضی': '/src/assets/images/cover_math_third_grade_1797162866051.jpg',
  'علوم تجربی': '/src/assets/images/cover_science_third_grade_1797162866333.jpg',
  'فارسی': '/src/assets/images/cover_persian_literature_1797162867846.jpg',
  'مطالعات اجتماعی': '/src/assets/images/cover_social_studies_1797162868030.jpg',
  'هدیه‌های آسمان': '/src/assets/images/cover_persian_literature_1797162867846.jpg',
  'هنر و خلاقیت': '/src/assets/images/hero_classic_cinema_classroom_1797162866629.jpg',
};

const ALLOWED_PRESET_COVERS = new Set(Object.values(DEFAULT_COVERS_BY_SUBJECT));

// Precomputed salted scrypt digest for the requested initial admin credential
const INITIAL_ADMIN_DIGEST =
  '8fdcff69c119e99164c280277e155a0d:22faba3025182d877c8c50b400067a49d07d9385b2574a35a5f081b754a3b1a43867a07582145284997ccc88583ba8833b8663789d718dddb68d51a3d94b35fc';

interface DbUser {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  display_name: string;
  password_hash: string;
  role: 'admin' | 'student';
  created_at: string;
}

interface AuthedUser {
  id: number;
  username: string;
  firstName: string;
  lastName: string;
  displayName: string;
  role: 'admin' | 'student';
}

interface RequestWithUser extends Request {
  user?: AuthedUser;
  authMode?: 'bearer' | 'cookie';
}

function normalizeName(input: string): string {
  return input.trim().replace(/\s+/g, ' ').toLowerCase();
}

const scryptAsync = (
  password: string,
  salt: string,
  keylen: number,
  options?: crypto.ScryptOptions
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options ?? {}, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

async function hashPasswordFastAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scryptAsync(password, salt, 64, { N: 4096, r: 8, p: 1 })).toString('hex');
  return `v2$${salt}:${hash}`;
}

async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  try {
    let options: crypto.ScryptOptions | undefined;
    let raw = stored;
    if (stored.startsWith('v2$')) {
      raw = stored.slice(3);
      options = { N: 4096, r: 8, p: 1 };
    }
    const parts = raw.split(':');
    if (parts.length !== 2) return false;
    const [salt, originalHex] = parts;
    if (!salt || !originalHex) return false;
    const derived = await scryptAsync(password, salt, 64, options);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

function signSessionToken(user: AuthedUser): string {
  const payload = {
    uid: user.id,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifySessionToken(token: string): { uid: number; role: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  try {
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      uid?: unknown;
      role?: unknown;
      exp?: unknown;
    };
    if (
      typeof decoded.uid !== 'number' ||
      typeof decoded.role !== 'string' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now()
    ) {
      return null;
    }
    return { uid: decoded.uid, role: decoded.role };
  } catch {
    return null;
  }
}

function resolveConfinedPath(baseDir: string, unsafeFilename: string): string | null {
  const cleanName = path.basename(unsafeFilename);
  if (!cleanName || cleanName === '.' || cleanName === '..') return null;
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function safeUnlink(baseDir: string, filename: string | null | undefined): void {
  if (!filename) return;
  const resolved = resolveConfinedPath(baseDir, filename);
  if (!resolved) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore file cleanup errors
  }
}

function toPersianDigits(input: string | number): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
}

async function detectDurationLabel(filePath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 5000 }
    );
    const secondsTotal = Math.round(Number.parseFloat(stdout.trim()));
    if (!Number.isFinite(secondsTotal) || secondsTotal <= 0) {
      return 'فیلم آموزشی';
    }
    const mins = Math.floor(secondsTotal / 60);
    const secs = secondsTotal % 60;
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return toPersianDigits(formatted);
  } catch {
    return 'فیلم آموزشی';
  }
}

// Initialize SQLite Database with WAL mode for fast non-blocking writes
const db = new DatabaseSync(path.join(DATA_DIR, 'school_cinema.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'student')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    subject TEXT NOT NULL,
    lesson_number TEXT NOT NULL,
    duration_label TEXT NOT NULL,
    video_filename TEXT NOT NULL,
    video_mime TEXT NOT NULL,
    cover_url TEXT NOT NULL,
    cover_filename TEXT,
    views_count INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS video_likes (
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (video_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_role TEXT NOT NULL CHECK(sender_role IN ('admin', 'student')),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_by_admin INTEGER NOT NULL DEFAULT 0,
    read_by_student INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_chat_student_created
    ON chat_messages (student_id, created_at);
`);

function seedAdminAndStarterLessons(): void {
  const configuredAdminUsername = process.env.ADMIN_USERNAME?.trim();
  const adminUsernameRaw = configuredAdminUsername || 'Saleh';
  const adminKey = normalizeName(adminUsernameRaw);
  const envAdminPass = process.env.ADMIN_PASSWORD?.trim();
  if (NODE_ENV === 'production') {
    if (!configuredAdminUsername || !envAdminPass || envAdminPass.length < 12) {
      throw new Error('Production requires ADMIN_USERNAME and ADMIN_PASSWORD (at least 12 characters).');
    }
  }
  const adminPasswordHash = envAdminPass ? hashPassword(envAdminPass) : INITIAL_ADMIN_DIGEST;

  const existingAdmin = db
    .prepare('SELECT id, username FROM users WHERE role = ? LIMIT 1')
    .get('admin') as { id: number; username: string } | undefined;

  let adminId: number;
  if (!existingAdmin) {
    const result = db
      .prepare(
        `INSERT INTO users (username, first_name, last_name, display_name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?, 'admin', ?)`
      )
      .run(
        adminKey,
        adminUsernameRaw,
        'معلم کلاس سوم',
        adminUsernameRaw,
        adminPasswordHash,
        new Date().toISOString()
      );
    adminId = Number(result.lastInsertRowid);
  } else {
    adminId = existingAdmin.id;
    if (envAdminPass) {
      db.prepare('UPDATE users SET password_hash = ?, username = ?, display_name = ? WHERE id = ?').run(
        adminPasswordHash,
        adminKey,
        adminUsernameRaw,
        adminId
      );
    }
  }

  const seededFlag = db
    .prepare('SELECT value FROM meta WHERE key = ?')
    .get('seeded_starter_videos') as { value: string } | undefined;

  if (!seededFlag) {
    const existingCount = (
      db.prepare('SELECT COUNT(*) as count FROM videos').get() as { count: number }
    ).count;

    if (existingCount === 0) {
      const starters = [
        {
          id: 'starter-math-fractions',
          title: 'آشنایی با کسرها و شکل‌های هندسی',
          description:
            'در این درس همراه با چرتکه و شکل‌های چوبی یاد می‌گیریم چطور یک شکل کامل را به قسمت‌های مساوی تقسیم کنیم و کسر آن را بخوانیم و بنویسیم.',
          subject: 'ریاضی',
          lessonNumber: 'فصل دوم · درس اول',
          durationLabel: '۰۰:۰۸',
          videoFilename: 'starter-math.mp4',
          coverUrl: '/src/assets/images/cover_math_third_grade_1797162866051.jpg',
          viewsCount: 24,
        },
        {
          id: 'starter-science-plants',
          title: 'دنیای شگفت‌انگیز گیاهان و جوانه‌زنی',
          description:
            'با ذره‌بین به باغچه شیشه‌ای نگاه می‌کنیم تا ببینیم دانه‌های کوچک چطور با آب، نور خورشید و خاک مناسب جوانه می‌زنند و رشد می‌کنند.',
          subject: 'علوم تجربی',
          lessonNumber: 'درس چهارم',
          durationLabel: '۰۰:۰۸',
          videoFilename: 'starter-science.mp4',
          coverUrl: '/src/assets/images/cover_science_third_grade_1797162866333.jpg',
          viewsCount: 19,
        },
        {
          id: 'starter-farsi-story',
          title: 'قصه‌خوانی، واژه‌آموزی و نگارش زیبا',
          description:
            'در نور گرم چراغ مطالعه کتاب داستان کلاس سوم را ورق می‌زنیم، کلمه‌های هم‌خانواده را پیدا می‌کنیم و نکات مهم املایی درس را تمرین می‌کنیم.',
          subject: 'فارسی',
          lessonNumber: 'درس ششم',
          durationLabel: '۰۰:۰۸',
          videoFilename: 'starter-farsi.mp4',
          coverUrl: '/src/assets/images/cover_persian_literature_1797162867846.jpg',
          viewsCount: 31,
        },
        {
          id: 'starter-social-maps',
          title: 'سفر با کره زمین و شناخت جهت‌های جغرافیایی',
          description:
            'روی میز جغرافیا یاد می‌گیریم چگونه با قطب‌نما جهت‌های اصلی شمال، جنوب، شرق و غرب را پیدا کنیم و نقشه‌های ساده بکشیم.',
          subject: 'مطالعات اجتماعی',
          lessonNumber: 'درس سوم',
          durationLabel: '۰۰:۰۸',
          videoFilename: 'starter-social.mp4',
          coverUrl: '/src/assets/images/cover_social_studies_1797162868030.jpg',
          viewsCount: 15,
        },
      ];

      const insertStmt = db.prepare(
        `INSERT INTO videos (
          id, title, description, subject, lesson_number, duration_label,
          video_filename, video_mime, cover_url, cover_filename, views_count, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'video/mp4', ?, NULL, ?, ?, ?)`
      );

      starters.forEach((item, idx) => {
        const resolved = resolveConfinedPath(VIDEOS_DIR, item.videoFilename);
        if (resolved && fs.existsSync(resolved)) {
          const created = new Date(Date.now() - (starters.length - idx) * 3600_000).toISOString();
          insertStmt.run(
            item.id,
            item.title,
            item.description,
            item.subject,
            item.lessonNumber,
            item.durationLabel,
            item.videoFilename,
            item.coverUrl,
            item.viewsCount,
            adminId,
            created
          );
        }
      });
    }

    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
      'seeded_starter_videos',
      '1'
    );
  }
}

seedAdminAndStarterLessons();

// Multer setup for video and cover image uploads
const VIDEO_EXT_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
};

const COVER_EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const uploadStorage = multer.diskStorage({
  destination: (_req, file, cb) => {
    if (file.fieldname === 'video') {
      cb(null, VIDEOS_DIR);
    } else if (file.fieldname === 'cover') {
      cb(null, COVERS_DIR);
    } else {
      cb(new Error('فیلد فایل نامعتبر است.'), VIDEOS_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const id = crypto.randomUUID();
    cb(null, `${id}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: 250 * 1024 * 1024, // 250MB max video
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === 'video') {
      if (VIDEO_EXT_MIME[ext] && file.mimetype.startsWith('video/')) {
        cb(null, true);
      } else {
        cb(new Error('فرمت فایل فیلم باید MP4، WebM یا MOV باشد.'));
      }
    } else if (file.fieldname === 'cover') {
      if (COVER_EXT_MIME[ext] && file.mimetype.startsWith('image/')) {
        cb(null, true);
      } else {
        cb(new Error('فرمت تصویر کاور باید JPG، PNG یا WebP باشد.'));
      }
    } else {
      cb(new Error('نوع فایل مجاز نیست.'));
    }
  },
});

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: NODE_ENV === 'production' || isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: NODE_ENV === 'production' || isHttps,
    sameSite: 'lax',
    path: '/',
  });
}

function toAuthedUser(row: DbUser): AuthedUser {
  return {
    id: row.id,
    username: row.username,
    firstName: row.first_name,
    lastName: row.last_name,
    displayName: row.display_name,
    role: row.role,
  };
}

function attachUser(req: RequestWithUser, _res: Response, next: NextFunction): void {
  let token: string | undefined;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
    req.authMode = 'bearer';
  } else if (typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string') {
    token = req.cookies[SESSION_COOKIE_NAME];
    req.authMode = 'cookie';
  }

  if (!token) {
    next();
    return;
  }

  const verified = verifySessionToken(token);
  if (!verified) {
    next();
    return;
  }

  const row = db
    .prepare('SELECT id, username, first_name, last_name, display_name, password_hash, role, created_at FROM users WHERE id = ?')
    .get(verified.uid) as DbUser | undefined;

  if (row) {
    req.user = toAuthedUser(row);
  }
  next();
}

function verifyMutationOrigin(req: RequestWithUser, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  // If using cookie auth without Bearer header, require custom X-Requested-With and matching Origin
  if (req.authMode === 'cookie') {
    if (req.get('x-requested-with') !== 'XMLHttpRequest') {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const origin = req.get('origin');
    const host = req.get('x-forwarded-host') || req.get('host');
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          res.status(403).json({ error: 'مبدأ درخواست مجاز نیست.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'مبدأ درخواست نامعتبر است.' });
        return;
      }
    }
  }
  next();
}

function requireAuth(req: RequestWithUser, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'برای انجام این کار ابتدا وارد حساب کاربری خود شوید.' });
    return;
  }
  next();
}

function requireAdmin(req: RequestWithUser, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'لطفاً ابتدا با حساب مدیریت وارد شوید.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({
      error: 'دسترسی غیرمجاز: فقط مدیر کلاس می‌تواند فیلم‌ها را آپلود، ویرایش یا حذف کند.',
    });
    return;
  }
  next();
}

function formatVideoRow(row: {
  id: string;
  title: string;
  description: string;
  subject: string;
  lesson_number: string;
  duration_label: string;
  cover_url: string;
  views_count: number;
  likes_count: number;
  liked_by_me: number;
  author_name: string;
  created_at: string;
}) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    subject: row.subject,
    lessonNumber: row.lesson_number,
    durationLabel: row.duration_label,
    coverUrl: row.cover_url,
    streamUrl: `/api/videos/${encodeURIComponent(row.id)}/stream`,
    viewsCount: Number(row.views_count || 0),
    likesCount: Number(row.likes_count || 0),
    likedByMe: Boolean(row.liked_by_me),
    authorName: row.author_name,
    createdAt: row.created_at,
  };
}

function fetchVideoById(videoId: string, currentUserId: number | null) {
  const row = db
    .prepare(
      `SELECT
        v.id, v.title, v.description, v.subject, v.lesson_number, v.duration_label,
        v.cover_url, v.views_count, v.created_at,
        u.display_name AS author_name,
        (SELECT COUNT(*) FROM video_likes vl WHERE vl.video_id = v.id) AS likes_count,
        CASE WHEN ? IS NOT NULL AND EXISTS (
          SELECT 1 FROM video_likes vl2 WHERE vl2.video_id = v.id AND vl2.user_id = ?
        ) THEN 1 ELSE 0 END AS liked_by_me
      FROM videos v
      JOIN users u ON u.id = v.created_by
      WHERE v.id = ?`
    )
    .get(currentUserId, currentUserId, videoId) as
    | {
        id: string;
        title: string;
        description: string;
        subject: string;
        lesson_number: string;
        duration_label: string;
        cover_url: string;
        views_count: number;
        likes_count: number;
        liked_by_me: number;
        author_name: string;
        created_at: string;
      }
    | undefined;
  return row ? formatVideoRow(row) : null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(attachUser);
  app.use('/api', verifyMutationOrigin);

  // --- Auth Routes ---
  app.get('/api/auth/me', (req: RequestWithUser, res: Response) => {
    res.json({ user: req.user ?? null });
  });

  app.post('/api/auth/register', async (req: RequestWithUser, res: Response) => {
    const firstName = typeof req.body?.firstName === 'string' ? req.body.firstName.trim() : '';
    const lastName = typeof req.body?.lastName === 'string' ? req.body.lastName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!firstName || !lastName) {
      res.status(400).json({ error: 'لطفاً نام و نام خانوادگی خود را کامل وارد کنید.' });
      return;
    }
    if (firstName.length > 40 || lastName.length > 40) {
      res.status(400).json({ error: 'نام و نام خانوادگی نباید بیشتر از ۴۰ حرف باشد.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'رمز عبور و تکرار آن با هم یکسان نیستند.' });
      return;
    }

    const displayName = `${firstName} ${lastName}`.replace(/\s+/g, ' ');
    const usernameKey = normalizeName(displayName);

    const adminNameKey = normalizeName(process.env.ADMIN_USERNAME || 'Saleh');
    if (usernameKey === adminNameKey) {
      res.status(409).json({ error: 'این نام کاربری متعلق به مدیر سایت است.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(usernameKey) as { id: number } | undefined;

    if (existing) {
      res.status(409).json({
        error: 'حسابی با این نام و نام خانوادگی قبلاً ساخته شده است. لطفاً وارد شوید.',
      });
      return;
    }

    const passwordHash = await hashPasswordFastAsync(password);
    const result = db
      .prepare(
        `INSERT INTO users (username, first_name, last_name, display_name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?, 'student', ?)`
      )
      .run(
        usernameKey,
        firstName,
        lastName,
        displayName,
        passwordHash,
        new Date().toISOString()
      );

    const newUser: AuthedUser = {
      id: Number(result.lastInsertRowid),
      username: usernameKey,
      firstName,
      lastName,
      displayName,
      role: 'student',
    };

    const token = signSessionToken(newUser);
    setSessionCookie(req, res, token);
    res.status(201).json({ user: newUser, token });
  });

  app.post('/api/auth/login', async (req: RequestWithUser, res: Response) => {
    const rawName = typeof req.body?.name === 'string' ? req.body.name : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const key = normalizeName(rawName);

    if (!key || !password) {
      res.status(400).json({ error: 'لطفاً نام و رمز عبور خود را وارد کنید.' });
      return;
    }

    const row = db
      .prepare(
        'SELECT id, username, first_name, last_name, display_name, password_hash, role, created_at FROM users WHERE username = ?'
      )
      .get(key) as DbUser | undefined;

    if (!row || !(await verifyPasswordAsync(password, row.password_hash))) {
      res.status(401).json({ error: 'نام یا رمز عبور اشتباه است.' });
      return;
    }

    const user = toAuthedUser(row);
    const token = signSessionToken(user);
    setSessionCookie(req, res, token);
    res.json({ user, token });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- Admin Users Route (Admin Only) ---
  app.get('/api/admin/users', requireAdmin, (_req: RequestWithUser, res: Response) => {
    const rows = db
      .prepare(
        `SELECT
          u.id, u.first_name, u.last_name, u.display_name, u.role, u.created_at,
          (SELECT COUNT(*) FROM video_likes vl WHERE vl.user_id = u.id) AS likes_count
        FROM users u
        ORDER BY CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END, u.created_at DESC`
      )
      .all() as Array<{
      id: number;
      first_name: string;
      last_name: string;
      display_name: string;
      role: 'admin' | 'student';
      created_at: string;
      likes_count: number;
    }>;

    res.json({
      users: rows.map((row) => ({
        id: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        displayName: row.display_name,
        role: row.role,
        likesCount: Number(row.likes_count || 0),
        createdAt: row.created_at,
      })),
    });
  });

  // --- Video Routes ---
  app.get('/api/videos', (req: RequestWithUser, res: Response) => {
    const currentUserId = req.user?.id ?? null;
    const subjectFilter = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';
    const searchQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const sortMode = req.query.sort === 'popular' ? 'popular' : 'newest';

    const whereClauses: string[] = [];
    const params: Array<string | number | null> = [currentUserId, currentUserId];

    if (subjectFilter && subjectFilter !== 'همه درس‌ها') {
      whereClauses.push('v.subject = ?');
      params.push(subjectFilter);
    }

    if (searchQuery) {
      whereClauses.push('(v.title LIKE ? OR v.description LIKE ? OR v.lesson_number LIKE ?)');
      const likeTerm = `%${searchQuery}%`;
      params.push(likeTerm, likeTerm, likeTerm);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const orderSql =
      sortMode === 'popular'
        ? 'ORDER BY likes_count DESC, v.views_count DESC, v.created_at DESC'
        : 'ORDER BY v.created_at DESC';

    const rows = db
      .prepare(
        `SELECT
          v.id, v.title, v.description, v.subject, v.lesson_number, v.duration_label,
          v.cover_url, v.views_count, v.created_at,
          u.display_name AS author_name,
          (SELECT COUNT(*) FROM video_likes vl WHERE vl.video_id = v.id) AS likes_count,
          CASE WHEN ? IS NOT NULL AND EXISTS (
            SELECT 1 FROM video_likes vl2 WHERE vl2.video_id = v.id AND vl2.user_id = ?
          ) THEN 1 ELSE 0 END AS liked_by_me
        FROM videos v
        JOIN users u ON u.id = v.created_by
        ${whereSql}
        ${orderSql}`
      )
      .all(...params) as Array<{
      id: string;
      title: string;
      description: string;
      subject: string;
      lesson_number: string;
      duration_label: string;
      cover_url: string;
      views_count: number;
      likes_count: number;
      liked_by_me: number;
      author_name: string;
      created_at: string;
    }>;

    res.json({ videos: rows.map(formatVideoRow) });
  });

  // Admin-only video upload (requireAdmin runs BEFORE multer)
  app.post(
    '/api/videos',
    requireAdmin,
    (req: RequestWithUser, res: Response, next: NextFunction) => {
      uploadMiddleware.fields([
        { name: 'video', maxCount: 1 },
        { name: 'cover', maxCount: 1 },
      ])(req, res, (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : 'خطا در آپلود فایل.';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    async (req: RequestWithUser, res: Response) => {
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const videoFile = files?.video?.[0];
      const coverFile = files?.cover?.[0];

      const cleanupUploaded = () => {
        if (videoFile) safeUnlink(VIDEOS_DIR, videoFile.filename);
        if (coverFile) safeUnlink(COVERS_DIR, coverFile.filename);
      };

      try {
        if (coverFile && coverFile.size > 10 * 1024 * 1024) {
          cleanupUploaded();
          res.status(400).json({ error: 'حجم تصویر کاور نباید بیشتر از ۱۰ مگابایت باشد.' });
          return;
        }

        if (!videoFile) {
          cleanupUploaded();
          res.status(400).json({ error: 'لطفاً فایل فیلم آموزشی را انتخاب کنید.' });
          return;
        }

        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const description =
          typeof req.body?.description === 'string' ? req.body.description.trim() : '';
        const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
        const lessonNumber =
          typeof req.body?.lessonNumber === 'string' ? req.body.lessonNumber.trim() : '';
        const presetCover =
          typeof req.body?.presetCover === 'string' ? req.body.presetCover.trim() : '';
        const customDuration =
          typeof req.body?.durationLabel === 'string' ? req.body.durationLabel.trim() : '';

        if (!title || title.length > 120) {
          cleanupUploaded();
          res.status(400).json({ error: 'عنوان فیلم الزامی است (حداکثر ۱۲۰ کاراکتر).' });
          return;
        }
        if (!description || description.length > 1500) {
          cleanupUploaded();
          res.status(400).json({ error: 'توضیحات فیلم الزامی است (حداکثر ۱۵۰۰ کاراکتر).' });
          return;
        }
        if (!ALLOWED_SUBJECTS.has(subject)) {
          cleanupUploaded();
          res.status(400).json({ error: 'لطفاً یکی از درس‌های معتبر پایه سوم را انتخاب کنید.' });
          return;
        }

        const videoPath = resolveConfinedPath(VIDEOS_DIR, videoFile.filename);
        if (!videoPath) {
          cleanupUploaded();
          res.status(400).json({ error: 'مسیر فایل فیلم نامعتبر است.' });
          return;
        }

        const detectedDuration = customDuration
          ? toPersianDigits(customDuration)
          : await detectDurationLabel(videoPath);

        const ext = path.extname(videoFile.filename).toLowerCase();
        const videoMime = VIDEO_EXT_MIME[ext] || videoFile.mimetype || 'video/mp4';

        let coverUrl = DEFAULT_COVERS_BY_SUBJECT[subject];
        let coverFilename: string | null = null;
        if (coverFile) {
          coverFilename = coverFile.filename;
          coverUrl = `/api/covers/${encodeURIComponent(coverFile.filename)}`;
        } else if (presetCover && ALLOWED_PRESET_COVERS.has(presetCover)) {
          coverUrl = presetCover;
        }

        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();

        db.prepare(
          `INSERT INTO videos (
            id, title, description, subject, lesson_number, duration_label,
            video_filename, video_mime, cover_url, cover_filename, views_count, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        ).run(
          id,
          title,
          description,
          subject,
          lessonNumber || 'درس آموزشی',
          detectedDuration,
          videoFile.filename,
          videoMime,
          coverUrl,
          coverFilename,
          req.user!.id,
          createdAt
        );

        const createdVideo = fetchVideoById(id, req.user!.id);
        res.status(201).json({ video: createdVideo });
      } catch (error) {
        cleanupUploaded();
        const msg = error instanceof Error ? error.message : 'خطا در ذخیره فیلم.';
        res.status(500).json({ error: msg });
      }
    }
  );

  // Admin-only video metadata & cover update
  app.patch(
    '/api/videos/:id',
    requireAdmin,
    (req: RequestWithUser, res: Response, next: NextFunction) => {
      uploadMiddleware.single('cover')(req, res, (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : 'خطا در آپلود کاور جدید.';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    (req: RequestWithUser, res: Response) => {
      const videoId = req.params.id;
      const existing = db
        .prepare('SELECT id, title, description, subject, lesson_number, duration_label, cover_url, cover_filename FROM videos WHERE id = ?')
        .get(videoId) as
        | {
            id: string;
            title: string;
            description: string;
            subject: string;
            lesson_number: string;
            duration_label: string;
            cover_url: string;
            cover_filename: string | null;
          }
        | undefined;

      const coverFile = req.file;
      if (coverFile && coverFile.size > 10 * 1024 * 1024) {
        safeUnlink(COVERS_DIR, coverFile.filename);
        res.status(400).json({ error: 'حجم تصویر کاور نباید بیشتر از ۱۰ مگابایت باشد.' });
        return;
      }
      if (!existing) {
        if (coverFile) safeUnlink(COVERS_DIR, coverFile.filename);
        res.status(404).json({ error: 'فیلم مورد نظر پیدا نشد.' });
        return;
      }

      const title =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : existing.title;
      const description =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim()
          : existing.description;
      const subject =
        typeof req.body?.subject === 'string' && ALLOWED_SUBJECTS.has(req.body.subject.trim())
          ? req.body.subject.trim()
          : existing.subject;
      const lessonNumber =
        typeof req.body?.lessonNumber === 'string' && req.body.lessonNumber.trim()
          ? req.body.lessonNumber.trim()
          : existing.lesson_number;
      const durationLabel =
        typeof req.body?.durationLabel === 'string' && req.body.durationLabel.trim()
          ? toPersianDigits(req.body.durationLabel.trim())
          : existing.duration_label;
      const presetCover =
        typeof req.body?.presetCover === 'string' ? req.body.presetCover.trim() : '';

      if (title.length > 120 || description.length > 1500) {
        if (coverFile) safeUnlink(COVERS_DIR, coverFile.filename);
        res.status(400).json({ error: 'طول عنوان یا توضیحات بیش از حد مجاز است.' });
        return;
      }

      let coverUrl = existing.cover_url;
      let coverFilename = existing.cover_filename;

      if (coverFile) {
        if (existing.cover_filename) {
          safeUnlink(COVERS_DIR, existing.cover_filename);
        }
        coverFilename = coverFile.filename;
        coverUrl = `/api/covers/${encodeURIComponent(coverFile.filename)}`;
      } else if (presetCover && ALLOWED_PRESET_COVERS.has(presetCover)) {
        if (existing.cover_filename) {
          safeUnlink(COVERS_DIR, existing.cover_filename);
        }
        coverFilename = null;
        coverUrl = presetCover;
      }

      db.prepare(
        `UPDATE videos
         SET title = ?, description = ?, subject = ?, lesson_number = ?, duration_label = ?, cover_url = ?, cover_filename = ?
         WHERE id = ?`
      ).run(title, description, subject, lessonNumber, durationLabel, coverUrl, coverFilename, videoId);

      const updated = fetchVideoById(videoId, req.user!.id);
      res.json({ video: updated });
    }
  );

  // Admin-only video delete
  app.delete('/api/videos/:id', requireAdmin, (req: RequestWithUser, res: Response) => {
    const videoId = req.params.id;
    const existing = db
      .prepare('SELECT id, video_filename, cover_filename FROM videos WHERE id = ?')
      .get(videoId) as { id: string; video_filename: string; cover_filename: string | null } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'فیلم مورد نظر پیدا نشد.' });
      return;
    }

    db.prepare('DELETE FROM videos WHERE id = ?').run(videoId);
    safeUnlink(VIDEOS_DIR, existing.video_filename);
    safeUnlink(COVERS_DIR, existing.cover_filename);

    res.json({ ok: true });
  });

  // Toggle like (authenticated users: students & admin)
  app.post('/api/videos/:id/like', requireAuth, (req: RequestWithUser, res: Response) => {
    const videoId = req.params.id;
    const userId = req.user!.id;

    const videoExists = db
      .prepare('SELECT id FROM videos WHERE id = ?')
      .get(videoId) as { id: string } | undefined;
    if (!videoExists) {
      res.status(404).json({ error: 'فیلم مورد نظر پیدا نشد.' });
      return;
    }

    const existingLike = db
      .prepare('SELECT 1 FROM video_likes WHERE video_id = ? AND user_id = ?')
      .get(videoId, userId);

    let liked = false;
    if (existingLike) {
      db.prepare('DELETE FROM video_likes WHERE video_id = ? AND user_id = ?').run(videoId, userId);
      liked = false;
    } else {
      db.prepare('INSERT INTO video_likes (video_id, user_id, created_at) VALUES (?, ?, ?)').run(
        videoId,
        userId,
        new Date().toISOString()
      );
      liked = true;
    }

    const countRow = db
      .prepare('SELECT COUNT(*) as count FROM video_likes WHERE video_id = ?')
      .get(videoId) as { count: number };

    res.json({ liked, likesCount: Number(countRow.count) });
  });

  // Increment view count
  app.post('/api/videos/:id/view', (req: Request, res: Response) => {
    const videoId = req.params.id;
    const info = db
      .prepare('UPDATE videos SET views_count = views_count + 1 WHERE id = ?')
      .run(videoId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'فیلم پیدا نشد.' });
      return;
    }
    const row = db
      .prepare('SELECT views_count FROM videos WHERE id = ?')
      .get(videoId) as { views_count: number };
    res.json({ viewsCount: Number(row.views_count) });
  });

  // Stream video with HTTP Range support
  app.get('/api/videos/:id/stream', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT video_filename, video_mime FROM videos WHERE id = ?')
      .get(req.params.id) as { video_filename: string; video_mime: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'فیلم پیدا نشد.' });
      return;
    }

    const filePath = resolveConfinedPath(VIDEOS_DIR, row.video_filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'فایل فیلم در سرور یافت نشد.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = Number.parseInt(match[1], 10);
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || start > end) {
        res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': row.video_mime || 'video/mp4',
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': row.video_mime || 'video/mp4',
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath).pipe(res);
  });

  // Serve uploaded cover images safely
  app.get('/api/covers/:filename', (req: Request, res: Response) => {
    const filePath = resolveConfinedPath(COVERS_DIR, req.params.filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'کاور پیدا نشد.' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', COVER_EXT_MIME[ext] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(filePath).pipe(res);
  });

  // --- Student-Teacher Private Chat Routes & WebSocket ---
  interface ChatMessageDto {
    id: string;
    studentId: number;
    senderId: number;
    senderName: string;
    senderRole: 'admin' | 'student';
    body: string;
    createdAt: string;
  }

  const socketsByUserId = new Map<number, Set<WebSocket>>();
  const adminUserIds = new Set<number>();

  function registerSocket(user: AuthedUser, ws: WebSocket): void {
    let set = socketsByUserId.get(user.id);
    if (!set) {
      set = new Set();
      socketsByUserId.set(user.id, set);
    }
    set.add(ws);
    if (user.role === 'admin') {
      adminUserIds.add(user.id);
    }
  }

  function unregisterSocket(userId: number | null, ws: WebSocket): void {
    if (!userId) return;
    const set = socketsByUserId.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      socketsByUserId.delete(userId);
    }
  }

  function broadcastChatMessage(message: ChatMessageDto): void {
    const payload = JSON.stringify({ type: 'chat:message', message });
    const recipientIds = new Set<number>([message.studentId, ...adminUserIds]);
    // Also include any DB admin users currently online
    const adminRows = db
      .prepare('SELECT id FROM users WHERE role = ?')
      .all('admin') as Array<{ id: number }>;
    for (const a of adminRows) {
      recipientIds.add(a.id);
    }

    for (const uid of recipientIds) {
      const sockets = socketsByUserId.get(uid);
      if (!sockets) continue;
      for (const sock of sockets) {
        if (sock.readyState === sock.OPEN) {
          sock.send(payload);
        }
      }
    }
  }

  function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
    if (!cookieHeader) return null;
    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const key = pair.slice(0, idx).trim();
      if (key === name) {
        try {
          return decodeURIComponent(pair.slice(idx + 1).trim());
        } catch {
          return pair.slice(idx + 1).trim();
        }
      }
    }
    return null;
  }

  function authenticateFromToken(token: string | null | undefined): AuthedUser | null {
    if (!token) return null;
    const verified = verifySessionToken(token);
    if (!verified) return null;
    const row = db
      .prepare(
        'SELECT id, username, first_name, last_name, display_name, password_hash, role, created_at FROM users WHERE id = ?'
      )
      .get(verified.uid) as DbUser | undefined;
    return row ? toAuthedUser(row) : null;
  }

  app.get('/api/chat/unread', requireAuth, (req: RequestWithUser, res: Response) => {
    const user = req.user!;
    if (user.role === 'admin') {
      const row = db
        .prepare('SELECT COUNT(*) as count FROM chat_messages WHERE sender_role = ? AND read_by_admin = 0')
        .get('student') as { count: number };
      res.json({ unreadCount: Number(row.count || 0) });
      return;
    }

    const row = db
      .prepare(
        'SELECT COUNT(*) as count FROM chat_messages WHERE student_id = ? AND sender_role = ? AND read_by_student = 0'
      )
      .get(user.id, 'admin') as { count: number };
    res.json({ unreadCount: Number(row.count || 0) });
  });

  app.get('/api/chat/threads', requireAdmin, (_req: RequestWithUser, res: Response) => {
    const rows = db
      .prepare(
        `SELECT
          u.id AS student_id,
          u.first_name,
          u.last_name,
          u.display_name,
          (SELECT body FROM chat_messages cm WHERE cm.student_id = u.id ORDER BY cm.created_at DESC LIMIT 1) AS last_message,
          (SELECT created_at FROM chat_messages cm WHERE cm.student_id = u.id ORDER BY cm.created_at DESC LIMIT 1) AS last_message_at,
          (SELECT COUNT(*) FROM chat_messages cm WHERE cm.student_id = u.id AND cm.sender_role = 'student' AND cm.read_by_admin = 0) AS unread_count
        FROM users u
        WHERE u.role = 'student'
        ORDER BY COALESCE(last_message_at, u.created_at) DESC`
      )
      .all() as Array<{
      student_id: number;
      first_name: string;
      last_name: string;
      display_name: string;
      last_message: string | null;
      last_message_at: string | null;
      unread_count: number;
    }>;

    res.json({
      threads: rows.map((r) => ({
        studentId: r.student_id,
        firstName: r.first_name,
        lastName: r.last_name,
        displayName: r.display_name,
        lastMessage: r.last_message,
        lastMessageAt: r.last_message_at,
        unreadCount: Number(r.unread_count || 0),
      })),
    });
  });

  app.get('/api/chat/messages', requireAuth, (req: RequestWithUser, res: Response) => {
    const user = req.user!;
    let targetStudentId = user.id;

    if (user.role === 'admin') {
      const requestedId = Number(req.query.studentId);
      if (!Number.isInteger(requestedId) || requestedId <= 0) {
        res.status(400).json({ error: 'شناسه دانش‌آموز نامعتبر است.' });
        return;
      }
      const studentRow = db
        .prepare('SELECT id FROM users WHERE id = ? AND role = ?')
        .get(requestedId, 'student') as { id: number } | undefined;
      if (!studentRow) {
        res.status(404).json({ error: 'دانش‌آموز مورد نظر پیدا نشد.' });
        return;
      }
      targetStudentId = requestedId;
      db.prepare('UPDATE chat_messages SET read_by_admin = 1 WHERE student_id = ?').run(
        targetStudentId
      );
    } else {
      db.prepare('UPDATE chat_messages SET read_by_student = 1 WHERE student_id = ?').run(
        targetStudentId
      );
    }

    const rows = db
      .prepare(
        `SELECT cm.id, cm.student_id, cm.sender_id, u.display_name AS sender_name, cm.sender_role, cm.body, cm.created_at
         FROM chat_messages cm
         JOIN users u ON u.id = cm.sender_id
         WHERE cm.student_id = ?
         ORDER BY cm.created_at ASC`
      )
      .all(targetStudentId) as Array<{
      id: string;
      student_id: number;
      sender_id: number;
      sender_name: string;
      sender_role: 'admin' | 'student';
      body: string;
      created_at: string;
    }>;

    res.json({
      messages: rows.map((r) => ({
        id: r.id,
        studentId: r.student_id,
        senderId: r.sender_id,
        senderName: r.sender_name,
        senderRole: r.sender_role,
        body: r.body,
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/chat/read', requireAuth, (req: RequestWithUser, res: Response) => {
    const user = req.user!;
    if (user.role === 'admin') {
      const studentId = Number(req.body?.studentId);
      if (Number.isInteger(studentId) && studentId > 0) {
        db.prepare('UPDATE chat_messages SET read_by_admin = 1 WHERE student_id = ?').run(
          studentId
        );
      }
    } else {
      db.prepare('UPDATE chat_messages SET read_by_student = 1 WHERE student_id = ?').run(user.id);
    }
    res.json({ ok: true });
  });

  app.post('/api/chat/messages', requireAuth, (req: RequestWithUser, res: Response) => {
    const user = req.user!;
    const rawBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!rawBody) {
      res.status(400).json({ error: 'لطفاً متن پیام خود را بنویسید.' });
      return;
    }
    if (rawBody.length > 1000) {
      res.status(400).json({ error: 'طول پیام نباید بیشتر از ۱۰۰۰ کاراکتر باشد.' });
      return;
    }

    let targetStudentId = user.id;
    if (user.role === 'admin') {
      const requestedId = Number(req.body?.studentId);
      if (!Number.isInteger(requestedId) || requestedId <= 0) {
        res.status(400).json({ error: 'لطفاً دانش‌آموز گیرنده پیام را انتخاب کنید.' });
        return;
      }
      const studentRow = db
        .prepare('SELECT id FROM users WHERE id = ? AND role = ?')
        .get(requestedId, 'student') as { id: number } | undefined;
      if (!studentRow) {
        res.status(404).json({ error: 'دانش‌آموز مورد نظر پیدا نشد.' });
        return;
      }
      targetStudentId = requestedId;
    }

    const message: ChatMessageDto = {
      id: crypto.randomUUID(),
      studentId: targetStudentId,
      senderId: user.id,
      senderName: user.displayName,
      senderRole: user.role,
      body: rawBody,
      createdAt: new Date().toISOString(),
    };

    db.prepare(
      `INSERT INTO chat_messages (
        id, student_id, sender_id, sender_role, body, created_at, read_by_admin, read_by_student
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      message.id,
      message.studentId,
      message.senderId,
      message.senderRole,
      message.body,
      message.createdAt,
      user.role === 'admin' ? 1 : 0,
      user.role === 'student' ? 1 : 0
    );

    broadcastChatMessage(message);
    res.status(201).json({ message });
  });

  // Vite dev middleware or production static serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws, req) => {
    const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    let authedUser = authenticateFromToken(cookieToken);

    if (authedUser) {
      registerSocket(authedUser, ws);
      ws.send(JSON.stringify({ type: 'chat:ready', userId: authedUser.id }));
    }

    const authTimeout = setTimeout(() => {
      if (!authedUser && ws.readyState === ws.OPEN) {
        ws.close(4001, 'Authentication required');
      }
    }, 5000);

    ws.on('message', (raw) => {
      try {
        const data = JSON.parse(String(raw)) as { type?: string; token?: string };
        if (data.type === 'auth' && typeof data.token === 'string') {
          const user = authenticateFromToken(data.token);
          if (!user) {
            ws.close(4001, 'Invalid token');
            return;
          }
          if (authedUser && authedUser.id !== user.id) {
            unregisterSocket(authedUser.id, ws);
          }
          authedUser = user;
          clearTimeout(authTimeout);
          registerSocket(user, ws);
          ws.send(JSON.stringify({ type: 'chat:ready', userId: user.id }));
        }
      } catch {
        // Ignore malformed WebSocket frames
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      unregisterSocket(authedUser?.id ?? null, ws);
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname === '/ws/chat') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
        return;
      }
    } catch {
      // Ignore invalid URL
    }
    // Let other upgrade handlers (if any) or destroy unknown sockets
    if (!req.url?.startsWith('/?')) {
      socket.destroy();
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
