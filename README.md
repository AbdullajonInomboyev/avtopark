# Avtopark web (2-bosqich)

ATX bo'limi uchun web dastur: texnikalar, kunlik yoqilg'i, spidometr, oy yakuni, servis eslatmalari, hujjatlar, 7 ta Excel hisobot (namunadagi shaklda), uch til, foydalanuvchilar va kunlik zaxira nusxa. Kompyuterda ham, telefonda ham brauzer orqali ishlaydi.

## Tuzilishi
- `server/` — Node.js 22 + Express, SQLite (Node ichidagi `node:sqlite`), ExcelJS. Hisob-kitob `server/src/calc.js`, hisobotlar `server/src/reports.js`.
- `web/` — React sahifalar (Vite bilan yig'iladi, natija `server/public/` ga tushadi).
- `deploy/` — arxiv tayyorlash va VPS'ga o'rnatish skriptlari.

## Ishlab chiqish
```
cd server && npm ci && npm test
AVTOPARK_DATA=../data npm run seed   # namuna ma'lumot (login admin / admin123)
npm start                            # http://127.0.0.1:3000
cd ../web && npm ci && npm run dev   # sahifalar, /api serverga yo'naltiriladi
```

## VPS'ga o'rnatish
```
bash deploy/build-package.sh                      # dist/avtopark-web.tar.gz
scp dist/avtopark-web.tar.gz deploy/install.sh root@SERVER:/root/
ssh root@SERVER 'bash /root/install.sh /root/avtopark-web.tar.gz [domen]'
```
Skript Node.js 22 va nginx'ni o'rnatadi, `avtopark` systemd xizmatini yaratadi, nginx'ni 80-portga ulaydi, domen berilsa HTTPS sertifikat oladi. Yangilash uchun ham shu buyruq ishlatiladi; ma'lumotlar `/var/lib/avtopark` da qoladi va yangilashdan oldin nusxa olinadi.

Birinchi ochilganda administrator yaratish so'raladi.

- Jurnal: `journalctl -u avtopark -f`
- Qayta ishga tushirish: `systemctl restart avtopark`
- Zaxira nusxalar: `/var/lib/avtopark/backups` (har kuni, oxirgi 60 ta; Sozlamalar sahifasidan yuklab olish va tiklash mumkin)

## GitHub orqali avtomatik yangilash
- `main` ga `server/`, `web/` yoki `deploy/` o'zgarishi tushsa, **Serverga yangilash** workflow ishlaydi:
  1. sahifalarni yig'adi va testlarni o'tkazadi;
  2. serverdagi boshqa xizmatlar (DuooShop, botlar) holatini yozib oladi;
  3. paketni serverga yuklab, `install.sh` ni ishga tushiradi (u oldin bazani zaxiralaydi);
  4. Avtopark ishlayotganini va boshqa xizmatlar o'zgarmaganini tekshiradi.
- Maxfiy sozlamalar (Settings → Secrets and variables → Actions): `VPS_SSH_KEY` (faqat shu ish uchun alohida kalit), `VPS_HOST`.
- Telefon ilovasi: `mobile/` o'zgarsa yoki **APK yig'ish** qo'lda ishga tushirilsa, APK yig'iladi va **Releases** bo'limiga qo'yiladi.
