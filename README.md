# Vitwar — فيتوار

موقع ومطعم فيتوار (وافل · ميني بان كيك · براونيز · كنافة).

- `public/` — الموقع (HTML/CSS/JS ثابت، عربي RTL) منشور على Cloudflare Pages
- `public/admin/` — لوحة الفرع
- `public/owner/` — لوحة المالك
- `tools/seed.py` — تهيئة بيانات Firebase (المنيو، الفروع، الإعدادات، الحسابات)

Backend: Firebase (Firestore + Auth) على مشروع `mohand-e526f`، كوليكشنات `vitwar_*`.
النشر: `npx wrangler pages deploy public --project-name vitwar`.
