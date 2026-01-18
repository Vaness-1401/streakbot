# Discord Streak Bot (Upgraded)

Fitur:
- 🔥 Progress bar streak (mirip TikTok) menuju badge berikutnya
- ⏳ DM reminder jam 22:00 WIB kalau streak hari ini belum lengkap
- 💬 Anti-spam: streak hanya dihitung jika kamu **Reply** pesan pasanganmu
- 🏅 Badge: 7 / 30 / 100 hari

## Cara jalanin
1) Install:
   npm install

2) Rename .env.example -> .env, isi token & id

3) Deploy slash command (sekali):
   npm run deploy

4) Start bot:
   npm start

## Cara pakai
- /streak channel #streak  (admin)
- /streak pair @teman
- Untuk naik streak: gunakan fitur **Reply** ke pesan pasanganmu (1x per hari)
- /streak check
- /streak leaderboard
