# انتشار امن روی Cloudflare

## وضعیت فعلی
این شاخه APIهای سازگار با Workers را پیاده‌سازی می‌کند. فایل‌های ویدیویی هنوز به R2 منتقل نشده‌اند؛ به همین دلیل ایجاد/ویرایش فایل ویدیویی عمداً با پاسخ 503 متوقف می‌شود. هیچ فایل محلی یا ویدیوی قدیمی به‌صورت خودکار منتقل نمی‌شود.

## Secrets الزامی Worker
پیش از انتشار، این سه مقدار را با Wrangler یا Dashboard به‌صورت Secret تنظیم کنید:
- `SESSION_SECRET`: رشته تصادفی حداقل ۳۲ کاراکتر
- `ADMIN_USERNAME`: نام ورود مدیر
- `ADMIN_PASSWORD`: رمز مدیر حداقل ۱۲ کاراکتر

هرگز این مقادیر را در Git، فایل wrangler یا پیام عمومی قرار ندهید. مدیر در اولین درخواست API به‌صورت خودکار در D1 ساخته می‌شود. الگوریتم رمز جدید PBKDF2-SHA256 است؛ هش‌های scrypt پایگاه SQLite قدیمی مستقیماً قابل استفاده نیستند.

## Build و اعتبارسنجی
از ریشه مخزن:
```bash
cd class3stream
npm install
npm run build
cd ../cloudflare
npm install
npx wrangler deploy --dry-run
```

برای انتشار پس از تنظیم Secrets:
```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_USERNAME
npx wrangler secret put ADMIN_PASSWORD
npx wrangler deploy
```

## محدودیت‌های شناخته‌شده
- مسیرهای تغییردهنده داده، هدر `X-Requested-With: XMLHttpRequest` را الزامی می‌کنند تا درخواست‌های ساده cross-site رد شوند؛ این به‌تنهایی جایگزین rate limiting و بازبینی امنیتی کامل نیست.
- محدودسازی تلاش‌های ورود/ثبت‌نام هنوز پیاده‌سازی نشده است؛ تا افزودن rate limit و تست امنیتی، از انتشار عمومی و ثبت اطلاعات واقعی دانش‌آموزان خودداری کنید.
- ویدیو/کاور آپلودی و پخش Range نیازمند R2 است. R2 هنوز برای این حساب فعال نشده و فعال‌سازی آن بدون تأیید پرداخت انجام نمی‌شود.
- گفت‌وگوی زنده WebSocket با polling چهارهزار میلی‌ثانیه‌ای جایگزین شده است.
- برای انتقال کاربران قدیمی باید مهاجرت جداگانه و امن رمزهای scrypt طراحی شود؛ هیچ‌کدام از کاربران SQLite قدیمی به D1 کپی نشده‌اند.
- قبل از استفاده واقعی، یک حساب آزمایشی، ثبت‌نام، ورود، پسندیدن، شمارش بازدید و پیام‌رسانی را تست کنید.


## Privacy gate before public deployment

The legacy SQLite database files are still tracked in the repository. The CI workflow reports aggregate row counts only for users, videos, likes, and chat messages; it never prints row contents. If any count is non-zero, do not deploy until the database contents have been reviewed and any personal data or credentials have been handled safely. Removing a database file in a new commit does not erase it from Git history.

No legacy student accounts or messages are migrated to D1. Create a fresh administrator through the Worker secrets after deployment. Never commit secrets or send them through chat.
