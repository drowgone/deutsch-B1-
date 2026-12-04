# Deutsch B1: xavfsizlik tekshiruvi

2026-12-04 · Android 3.2.15 (42) va unga mos mahalliy veb-server.

| Qism | Tekshiruv va himoya |
| --- | --- |
| Veb boshqaruvi | Boshqaruv paneli faqat kompyuterning o‘zida (127.0.0.1). Brauzer manbasi va so‘rov sarlavhalari tekshiriladi; sahifani boshqa saytda ramka ichida ochish bloklangan. |
| QR juftlash | Kompyuter juftlashni vaqtincha ochadi va skanerdan keyin qo‘lda tasdiqlaydi. Bitta telefon tasdiqlanadi. QR aynan shu qidiruvga va uni boshlagan mahalliy manzilga bog‘langan. Tasdiqlangach QR qayta ko‘rsatilmaydi. |
| Wi-Fi almashinuvi | Kamida TLS 1.2. Android aynan juftlangan server sertifikatini tekshiradi; server esa telefonning maxfiy kalitini tekshiradi. IP o‘zgarganda topilgan manzil TLS orqali tekshirilmaguncha qabul qilinmaydi. Sertifikat o‘zgarsa, yangi QR bilan qayta juftlash kerak. |
| So‘rov va ma’lumotlar | Telefon faqat ruxsat etilgan amallarni bajaradi. Ruxsatsiz so‘rov ma’lumotlargacha yetmaydi; kutish va navbatlar cheklangan. Import va sinxronlashda format, tuzilma va hajm tekshiriladi; telefon kompyuterning ish maydoni holatini o‘zgartira olmaydi. |
| Sirlar va zaxira | Telefon juftlash ma’lumotlari Android Keystore bilan himoyalanadi. Server kaliti, qurilmalar ro‘yxati va profil bazasi mahalliy foydalanuvchiga yopiq ruxsatlar bilan saqlanadi; juftlash kalitlari Git yoki loyiha zaxirasiga qo‘shilmaydi. |

**Tekshirildi:** yangi Android versiyasi haqiqiy telefonda serverga qayta ulandi.
Jonli TLS serveri juftlash kalitisiz oddiy so‘rovni 403 bilan rad etdi.
Mahalliy sinovda tasdiqlangan telefon so‘rovi qabul qilindi va ruxsat bekor
qilinganidan keyin rad etildi. Yangi telefonni haqiqiy qurilmada boshidan
juftlash sinovi mavjud juftlikni buzmaslik uchun bajarilmadi; QR qoidalari avtomatik sinovda tekshirildi.

**Chegaralar:** bu mustaqil penetratsion audit emas. Router, operatsion
tizimlar, Android System WebView va media kutubxonalari alohida tekshiruv
doirasida emas. Tarmoq bloklanishi ma’lumotga ruxsat berilishi bilan bir xil
emas; shifrlash ulanishning doim ishlashini kafolatlamaydi. 8743 yoki 8744
portlarini internetga ochmang. Yo‘qolgan telefonni platformada «Uzish» orqali
bekor qiling. Ishlatilmayotganda Android Wireless debugging’ni o‘chiring.
