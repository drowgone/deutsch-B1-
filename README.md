# Deutsch B1 · Nemis tilini o‘zbekcha o‘rganish

Bir kuni darsdagi **der Bahnhof** so‘zini o‘rganasiz, ertasi kuni uni kartada takrorlaysiz, keyin esa filmdagi *„Wo ist der Bahnhof?“* jumlasini aktyor ortidan aytib ko‘rasiz. Deutsch B1 shu uch mashqni — **o‘rganish, eslab qolish va gapirishni** — bitta mahalliy platformaga jamlaydi. Natijalaringiz kompyuteringizda saqlanadi.

[**Ishga tushirish**](#ishga-tushirish) · [**Android va Wi-Fi**](#android-va-wi-fi) · [**Mashq tanlash**](#mashq-tanlash) · [**Movie va TV**](#movie-va-tv) · [**Dars importi**](#dars-importi) · [**Zaxira va tiklash**](#zaxira-va-tiklash) · [**Muammo yechimi**](#muammo-yechimi)

## Ishga tushirish

Linux kompyuterida **Git**, **Python 3** hamda **FFmpeg** (`ffmpeg` va `ffprobe`) kerak. Loyiha papkasini yuklab olgan bo‘lsangiz, faqat uning ichida `./start.sh` buyrug‘ini bajaring. Birinchi marta klonlayotgan bo‘lsangiz:

```bash
git clone https://github.com/drowgone/deutsch-B1-.git Deutsch-B1-Platforma
cd Deutsch-B1-Platforma
./start.sh
```

Brauzerda `http://127.0.0.1:8743/` ochiladi. Birinchi sinov uchun **Darslar** bo‘limiga o‘ting, darsni tanlang va matndan bir jumlani tinglang. Keyin **Kartalar** bo‘limida to‘plamni shu darsga moslang.

<details>
<summary><strong>Terminalni yopgandan keyin ham ishlatish</strong></summary>

Oddiy ishga tushirishda terminal ochiq turadi; serverni to‘xtatish uchun <kbd>Ctrl</kbd> + <kbd>C</kbd> bosing. Terminaldan mustaqil ishlatish uchun boshidan `./start.sh --background` buyrug‘idan foydalaning. Film papkasi va profil bazasi birinchi ishga tushirishda yaratiladi.

</details>

## Android va Wi-Fi

Android ilovasining pastki panelida **Asosiy**, **Darslar**, **Lug‘at**, **Kartalar**, **Media** va kompyuterga ulanish belgisi bor. Faol tabni qayta bossangiz, sahifa boshiga qaytasiz. **Darslar** ichidan **Grammatika** va **Goethe** ham ochiladi. **Asosiy → Bugun** oxirgi dars, taymer va so‘zni ko‘rsatadi. **Faollik** orqali statistika, kalendar va diagrammani ko‘rasiz. Lug‘atdagi **＋** yangi so‘z qo‘shadi. Boshqa bo‘limlardagi **＋** dars importini ochadi. **Qidiruv** dars va so‘zlarni topadi. Android’ning **Orqaga** tugmasi avval oynani yopadi yoki oldingi bo‘limga qaytaradi.

**Media** bo‘limida ikkala pleyer ham tik ekranda ikki qatorli, yotiq to‘liq ekranda bir qatorli boshqaruv panelini ko‘rsatadi. Markazdagi tugma Movie’da filmni boshlaydi yoki pauzaga qo‘yadi, TV’da jonli efirga qaytaradi. **±10** tugmalari vaqtni suradi. **1×** orqali tezlikni tanlang. **Subtitr** matnni yoqadi yoki o‘chiradi. Karnay yonidagi slayder ovoz balandligini sozlaydi. Karnayga bir marta tegish ovozni o‘chiradi yoki qaytaradi. Sozlamalar belgisi subtitr ko‘rinishini ochadi. TV yozuvlarining nomida kanal va yozish boshlangan mahalliy sana-vaqt ko‘rinadi. TV’da **Yozish**, Movie’da **Takror** shu panelda. Shadowing’dagi **⏮ / ⏭** oldingi yoki keyingi jumlani ijro etadi. To‘liq ekranda panel yashiringanda ekranga bir marta tegish uni qaytaradi.

**Reja** veb-platformada qoladi. Android taymeri **Asosiy → Bugun** bo‘limida ishlaydi. Boshqa tabga o‘tganda vaqt va pauza tugmasi yuqorida ko‘rinadi. Tizim bildirishnomasi uchun taymerdagi qo‘ng‘iroqni bosing va Android ruxsatini bering. Android ilovani fonda to‘xtatsa, xabar qayta ochilganda kechikib kelishi mumkin.

Kompyuterda `./start.sh` ishlayotganida va telefon shu Wi-Fi tarmog‘iga ulanganida ochiq ilova va brauzer darslar hamda lug‘atdagi o‘zgarishlarni taxminan har 5 soniyada tekshiradi. Har bir qurilma o‘zining ochiq tabi va o‘yindagi joyini saqlaydi.

| Amaliyot | Natija |
|---|---|
| Telefonda **Asosiy → ＋ → JSON fayl tanlash → Qo‘shish** | Darsdagi so‘zlar kartalarga darhol qo‘shiladi. To‘liq dars va asl JSON kompyuter profiliga yuboriladi. Mavjud dars raqami uchun **Yangilash** chiqadi. |
| Kompyuterda dars yoki so‘z qo‘shish | Ilova lug‘ati yangilanadi. Yangi kartalar joriy filtrlarga mos bo‘lsa, to‘plamga qo‘shiladi. |
| Telefonda TV yozish | Video, ovoz va mavjud subtitrlar qismlarga bo‘lib telefonda saqlanadi. Yozish tugagach fayl kompyuterga yuboriladi. Ulanish uzilsa, yuborish davom ettiriladi. |
| Ikkala qurilmada **Media → Movie** | Bitta umumiy kutubxona ochiladi. Film kompyuterdan uzatiladi. Uni savatga ko‘chirish ikkala qurilmaga ham ta’sir qiladi. |

Dars fayli 8 MB gacha bo‘lishi mumkin. Bitta dars, darslar ro‘yxati yoki `{"lessons":[...]}` qabul qilinadi. Har bir darsda `title` va `words` bo‘lsin. **Dars qo‘shish** oynasi ulanish va yuborishni kutayotgan yozuvlar sonini ko‘rsatadi.

> Kompyuter o‘chiq bo‘lsa, kartalar va dars importi ishlaydi. Jonli TV uchun internet kerak. Movie va ovozdan avtomatik subtitr olish uchun kompyuter ham ishlashi kerak. Server saqlaganini tasdiqlagach, yozuvning vaqtinchalik nusxasi telefondan olib tashlanadi. Android fondagi yuborishni kechiktirishi mumkin. Ilovani ochish navbatni yana tekshiradi.

### Bosh ekran vidjetlari

**Kartalar → Vidjetlar → ＋** orqali kerakli vidjetni tanlang va Android oynasida tasdiqlang. Yoki telefon bosh ekranidagi bo‘sh joyni bosib turib, **Vidjetlar → Deutsch B1** ni oching. Vidjetni bosib turib o‘lchamini o‘zgartirishingiz mumkin.

- **Kun so‘zi** nemischa so‘zni artikli bilan ko‘rsatadi. Bosganda tarjima ochiladi yoki yashiriladi. **↗** shu so‘zni ilovada ochadi. So‘z mahalliy sana almashgach, Android vidjetni navbatdagi yangilashida o‘zgaradi.
- **Fleshkartalar**, **Artikllar**, **Juftlik topish**, **Yozib yodlash**, **Tezkor test**, **SRS takrorlash** va **Gap konstruktori** bosh ekranda qisqa mashqlar beradi. **→** keyingi mashqqa o‘tadi. Sarlavha ilovada tegishli o‘yinni ochadi.
- **⚙** orqali har bir nusxaning rang rejimi, til darajasi va qiyinligini alohida tanlang. **Kun so‘zi** uchun tarjimani dastlab yashirish mumkin.

Vidjetlar ilova ochilganda lug‘at va SRS muddatlarini telefonga saqlab, oflayn ishlaydi. Vidjetdagi javoblar statistika va takrorlash jadvalini o‘zgartirmaydi.

### Android’da jonli TV

Ekranga tegish ovozni o‘chiradi yoki yoqadi. **Jonli efirga qaytish** tugmasi orqaga surilgan efirni joriy nuqtaga olib keladi. Yozish vaqtida tezlik va vaqt bo‘ylab surish vaqtincha qulflanadi.

- Yozuv telefonning ovoz balandligidan mustaqil. Ilova kanaldan kelgan video va audioga mavjud subtitrlarni qo‘shadi. Tasvirni qayta kodlamaslik uchun yozuv joriy efir bo‘lagining boshidan boshlanadi. Tugma bosilishidan oldingi bir necha soniya ham kirishi mumkin.
- Yozayotgan paytda boshqa tabga o‘tsangiz, kichik oynani tutqichidan surishingiz, **⤢** orqali qaytishingiz yoki **■** bilan yozishni tugatishingiz mumkin.
- Telefonning bosh ekraniga yoki boshqa ilovaga o‘tsangiz, Android efirni **Picture-in-Picture** oynasida davom ettiradi. Buning uchun Android sozlamalarida Deutsch B1 ilovasiga shu ruxsatni bering. Oynani yopish yozishni tugatadi.
- Kanal almashishi yoki efir uzilishi yozuvni tugatishi mumkin. Ilova majburan yopilsa, qayta ochilganda telefonda saqlangan qismlar yuboriladi.

### Maxfiylik va yangilash

Android 2.2 va undan keyingi versiyalar juftlash ma’lumotlarini Android Keystore kaliti bilan shifrlaydi. Ilova yangilanganda avvalgi juftlik avtomatik ko‘chiriladi. Juftlangan telefonda yangi imzolangan `android/DeutschB1.apk` faylini mavjud ilova ustidan o‘rnating. Ilovani o‘chirish mahalliy yozuvlarni yo‘qotishi mumkin.

Platformani `./start.sh` bilan oching. HTML faylini bevosita ochgan sahifaga server profil va videolarni bermaydi. Darsdagi YouTube videosi faqat tugma bosilganda yuklanadi. TV, YouTube va onlayn tarjima xizmatlari ularga yuborilgan so‘rovlar hamda IP manzilni ko‘rishi mumkin. Kompyuterdagi profil, media va zaxiralarni himoyalash uchun diskni shifrlang.

### Birinchi ulanish

1. Kompyuter va telefonni bir xil ishonchli Wi-Fi tarmog‘iga yoki telefon hotspotiga ulang. Platformadagi **Wi-Fi** belgisini bosing. Telefon juftlanmagan bo‘lsa, QR kodni telefon kamerasi bilan skanerlang. **DeutschB1.apk** faylini yuklab, Android o‘rnatish oynasida tasdiqlang. Ilova allaqachon o‘rnatilgan bo‘lsa, bu bosqichni o‘tkazing. Kompyuterda **Telefon ulash**ni bosing.
2. Ikki daqiqa ichida telefonda **Kompyuter belgisi → Kompyuterni topish**ni bosing. Avtomatik qidirish ishlamasa, kompyuter oynasidagi IP manzilini kiriting.
3. **Ikkala ekrandagi kodni to‘liq solishtiring.** Kodlar bir xil bo‘lsagina avval kompyuterda, keyin telefonda tasdiqlang.

Bir vaqtning o‘zida faqat **bitta telefon** juftlanadi. Telefon oflayn bo‘lsa ham joy band qoladi. Juftlash tasdiqlanganda, oyna yopilganda yoki 5 daqiqadan so‘ng yuklash havolasi ishlamaydi. Yangi kod olish uchun oynani qayta oching.

QR kodi mahalliy yaratiladi. Linuxda `iproute2` kerak. Vaqtinchalik HTTPS porti faqat shu xususiy IPv4 tarmog‘iga `android/DeutschB1.apk` faylini beradi. Yuklash TLS orqali shifrlanadi. Mahalliy sertifikat avtomatik tanilmasa, telefondagi sertifikat SHA-256 qiymatini kompyuterda QR ostidagi qiymat bilan solishtiring. Tekshira olmasangiz yuklashni bekor qiling. Ishonchli tarmoqdan foydalaning va zarur bo‘lsa, faylning SHA-256 qiymatini kompyuterdagi nusxa bilan solishtiring. Juftlash va keyingi sinxronlash sertifikati tekshiriladigan TLS orqali ishlaydi. Eski umumiy ADB kaliti bilan ulangan telefonni Wi-Fi orqali qayta juftlang.

Shundan keyin qurilmalar bir tarmoqda avtomatik ulanadi. Juftlash va sinxronlash uchun ADB kerak emas. Telefon yo‘qolsa, kompyuterdagi Wi-Fi oynasida o‘sha qurilma yonidagi **Uzish → Tasdiqlash**ni bosing.

Menyudagi **Rang rejimi** tugmasi **Tizim → Kunduzgi → Tungi** tartibida ishlaydi. Tanlov sinxronlanadi. **Tizim** rejimida har bir qurilma o‘zining rang sozlamasiga amal qiladi. Android’da pleyer to‘liq ekranda gorizontal ochiladi. Qaytish uchun pleyerdagi kichraytirish tugmasini yoki **Orqaga**ni bosing.

<details>
<summary><strong>Android ilovasini yig‘ish va ulanish tafsilotlari</strong></summary>

JDK 17, Android SDK 35, Gradle 8.14 va kompyuterda OpenSSL kerak. Loyiha papkasida `gradle -p android assembleDebug` buyrug‘ini bajaring. Hosil bo‘lgan `android/build/outputs/apk/debug/DeutschB1-debug.apk` faylini Android 9 yoki undan yangi tizimli telefonga o‘rnating.

Server juftlash oynasi birinchi marta yoqilganidan so‘ng mahalliy tarmoqda TCP 8744 orqali TLS ulanishlarini qabul qiladi. IP o‘zgarsa, UDP 8744 orqali serverni qidiradi. Telefon server sertifikatini, server esa juftlash kalitini tekshiradi. Routerda portlarni internetga ochmang. Kompyuterdagi `.platform-data/lan/` maxfiy bo‘lib, Git va loyiha zaxirasiga kirmaydi. Zaxiradan yangi kompyuterga ko‘chganda telefonni qayta juftlang.

</details>

## Mashq tanlash

Nemischa so‘z ustida kursorni bir lahza tuting: lug‘atda topilsa, uning asosiy shakli va o‘zbekcha tarjimasi ko‘rinadi. Masalan, **Häusern → das Haus**, **ging → gehen**. Iboraning istalgan qismiga boring: **zu Hause** birga belgilanadi va «uyda» deb ko‘rsatiladi. **Ich biege rechts ab** gapida esa **biege** yoki **ab** ustida ikkala bo‘lak belgilanib, **abbiegen — burilmoq** tarjimasi chiqadi. Tarjima yetishmasa, so‘zni belgilang va **o‘ng tugma → Tarjima kiritish**ni tanlang. Tarjimani saqlashingiz bilan so‘z shaxsiy lug‘atingizga qo‘shiladi.

| Maqsad | Qayerga kirish | Nimadan boshlash |
| --- | --- | --- |
| Bugungi ishni rejalash | **Bosh sahifa → Reja** | O‘quv blokini tanlang. Oddiy taymerda muddatni, Pomodoroda sikllar sonini belgilang. |
| Yangi mavzuni tushunish | **Darslar · Grammatika** | Qoidani misolda ko‘ring, mashqni bajaring, so‘ng dars testida o‘zingizni tekshiring. |
| Unutilayotgan so‘zlarni qaytarish | **Lug‘at → Kartalar** | Takrorlash vaqti kelgan so‘zlarni tanlang. Javobni ko‘rishdan oldin so‘zni ovoz chiqarib ayting. |
| Gap tuzishni mashq qilish | **Kartalar → Gap konstruktori** | O‘zbekcha gapga qarab nemischa so‘zlarni tering. Tartibni tuzatish uchun so‘zni sichqoncha bilan sudrang. |
| Imtihonga tayyorlanish | **Goethe** | Daraja va ko‘nikmani tanlab, o‘qish, tinglash yoki yozish topshirig‘ini bajaring. |
| Talaffuz va ohang ustida ishlash | **Media → Movie** | Dialog ro‘yxatidan bitta jumlani tanlang, tinglang va shu ohangda qaytaring. |

<details>
<summary><strong>Kartani tarjimasidan emas, nemischa ta’rifidan topish</strong></summary>

Kartalar sozlamalarida **Savol tomoni → Nemischa izoh**ni tanlang. Masalan, *„Ein Ort, an dem Züge halten.“* ta’rifidan **der Bahnhof** so‘zini eslang. Til darajasi va qiyinlik filtrlarini birga ishlatishingiz mumkin. **Sevimli so‘zlar** o‘zingiz tanlagan to‘plamni, **Takrorlash vaqti kelgan** esa takrorlash jadvalidagi so‘zlarni ochadi.

</details>

<details>
<summary><strong>Pomodorodagi ⑤ tugmasi nima qiladi?</strong></summary>

Pomodoroda dars qismi **25 daqiqa**. **⑤** ni yoqsangiz, dars yakunida **5 daqiqalik majburiy tanaffus** boshlanadi. Tanaffus tugaganda platformaga qaytishingiz kutiladi. ⑤ o‘chiq bo‘lsa, majburiy tanaffus o‘tkazib yuboriladi. Bosh sahifadagi statistikada **Pomodoro dars vaqti** va **yakunlangan sikllar** alohida ko‘rinadi; tanaffus dars vaqtiga kirmaydi.

</details>

<details>
<summary><strong>Interfeysni o‘zingizga moslash</strong></summary>

Bosh sahifadagi kartalarni joylashtirish va o‘lchamini o‘zgartirish mumkin. Rang rejimini **Tizim**da qoldirsangiz, platforma kompyuterning yorug‘ yoki qorong‘i mavzusiga moslashadi. Avatar sozlamalarida yurish, hazilkash rejim, ovoz va kunlik eslatmalarni alohida boshqarasiz. Nemischa matnni belgilab, o‘ng tugma menyusidan tinglash yoki tarjimani tanlashingiz mumkin.

</details>

## Movie va TV

**Movie** o‘zingizdagi fayllar bilan ishlaydi. **TV** esa internet orqali jonli efirni ochadi va tanlangan kanal, ovoz hamda subtitr sozlamalarini eslab qoladi. GitHub nusxasiga filmlar kiritilmagan.

**Birinchi shadowing mashqi:**

1. Filmni `movie/` papkasiga qo‘ying. Tashqi nemischa subtitr bo‘lsa, masalan, `Beispiel.mkv` yoniga `Beispiel.de.srt`ni joylang.
2. **Media → Movie**ni oching. Server filmni aniqlagach, uni tanlang va **Subtitr treki**ni tekshiring. Film ichidagi subtitrni tanlash yoki **Subtitr ochish** orqali `.srt` / `.vtt` faylini berish mumkin.
3. Dialog qatorini bosing: pleyer shu jumlaga o‘tadi. **Jumlani takrorlash** bilan talaffuzni mashq qiling. Uzunroq parcha uchun boshini **A**, oxirini **B** bilan belgilang.
4. **Ibora + urg‘u** ko‘rinishida butun jumla ekranda qoladi. So‘z vaqt belgilari mavjud bo‘lsa, aytilayotgan so‘z ajralib turadi. Tezlikni pasaytirib mashq qiling, keyin asl tezlikda yana tinglang.

<details>
<summary><strong>So‘z darajasidagi vaqt belgilari va rasmli subtitrlar</strong></summary>

Oddiy SRT ko‘pincha faqat jumlaning boshlanishi va tugashini beradi. **Deutsch · so‘zma-so‘z (avtomatik)** treki esa nemischa audiodan vaqtlarni mahalliy Vosk modeli bilan hisoblaydi. PGS subtitrlari rasm sifatida chiqadi. Bu imkoniyatlar kerak bo‘lsa, loyiha papkasida:

```bash
python3 -m pip install --target .speech-runtime/packages av pillow vosk
```

Vosk’ning `vosk-model-small-de-0.15` modelini alohida olib, `.speech-runtime/vosk-model-small-de-0.15/` ichiga oching. PyAV va Pillow PGS rasmlarini o‘qish uchun, Vosk va nemischa model esa audiodan so‘z vaqtlarini olish uchun ishlatiladi. VLC uchun alohida SRT yaratish buyrug‘i va ijro variantlari [Movie qo‘llanmasida](Movie-qollanma.txt) berilgan.

</details>

## Dars importi

Mahalliy server orqali yangi dars saqlanganda u avtomatik ravishda Obsidian’dagi **Deutsch B1 → Platforma darslari** papkasiga Markdown qayd sifatida yoziladi. Vault ichidagi **Darslar xaritasi**dan darsni tanlang. Uning matni, dialogi, grammatikasi va mashqlari alohida qaydlarda ochiladi. So‘z va ibora qaydlarida ular keltirilgan darslarga havolalar bor. Obsidian ochiq turishi shart emas. Vault manzili: `~/Documents/Deutsch B1`. Mavjud darsni tahrirlash oldingi qaydni almashtirmaydi.

**Dars qo‘shish** oynasida import turini maqsadga qarab tanlang: **Jadval xabaridan import** — butun dars uchun; **Ommaviy so‘zlar (CSV/JSON)** — faqat lug‘at uchun. To‘liq dars JSON’ini lug‘at maydoniga joylamang.

<details>
<summary><strong>Nusxalab import qilish mumkin bo‘lgan dars: «Am Bahnhof»</strong></summary>

Quyidagi namunani **Jadval xabaridan import** maydoniga qo‘ying. `id` berilmasa, platforma keyingi dars raqamini ajratadi. Mavjud `id`ni qayta ishlatsangiz, shu raqamdagi dars yangilanadi.

```json
{
  "level": "A1.2",
  "title": "Am Bahnhof",
  "summary": "Vokzal qayerdaligini so‘rash.",
  "examples": [{ "de": "Wo ist der Bahnhof?", "uz": "Vokzal qayerda?" }],
  "words": [{
    "de": "der Bahnhof",
    "plural": "die Bahnhöfe",
    "uz": "vokzal",
    "meaningDe": "Ein Ort, an dem Züge halten.",
    "difficulty": "oson"
  }],
  "exercises": [{
    "type": "choice",
    "prompt": "Wo ist _____ Bahnhof?",
    "options": ["der", "die", "das"],
    "answers": ["der"]
  }]
}
```

`meaningDe` — kartada ishlatiladigan **nemischa izoh**. `difficulty` uchun `oson`, `o'rta` yoki `qiyin` yozing. Ko‘proq maydonlar kerak bo‘lsa, import oynasidagi **Namuna JSON shablonini ko‘rish** tugmasini bosing.

</details>

## Zaxira va tiklash

Server orqali kirgan brauzerlar o‘qish profilini shu loyihadagi `.platform-data/profile.sqlite3` bazasidan oladi. Boshqa kompyuterda repozitoriyni klonlash kodni olib keladi; **o‘z darslaringiz va natijalaringizni olib o‘tish uchun zaxira kerak**.

| Sizda nima qolgan? | Qaysi nusxa kerak? | Qanday davom etasiz? |
| --- | --- | --- |
| Platforma bor, profil bo‘sh | **Profilni saqlash (.json)** | **Dars qo‘shish → Zaxira nusxa**da faylni tanlang. Tasdiqlanganda joriy profil almashtiriladi. Filmning ijro joyi saqlanadi, film faylining o‘zi JSON’ga kirmaydi. |
| Loyiha papkasi butunlay yo‘qolgan | **Butun loyiha (.tar)** | Joriy loyiha orqali `./start.sh --restore-backup /disk/Deutsch-B1.tar /disk/Deutsch-B1-Tiklangan` buyrug‘ini ishlating. Profil, mahalliy filmlar va mavjud nutq modeli birga qaytadi. |

<details>
<summary><strong>Terminaldan to‘liq nusxa olish va yaxlitligini tekshirish</strong></summary>

Loyiha papkasida bajaring. Birinchi buyruq serverga saqlangan so‘nggi holatni oladi; ochiq ekrandagi ayni holat uchun brauzerdagi zaxira tugmasidan foydalaning.

```bash
backup="../Deutsch-B1-$(date +%Y%m%d-%H%M%S).tar"
./start.sh --backup "$backup"
./start.sh --verify-backup "$backup"
```

Arxivni loyiha papkasidan tashqarida saqlang. Disk buzilganda ham tiklay olish uchun uni boshqa diskka ko‘chiring. [Tiklash bo‘yicha to‘liq yo‘riqnoma →](Zaxira-qollanma.txt)

</details>

## Muammo yechimi

<details>
<summary><strong>Boshqa brauzerda natijalarim yo‘q</strong></summary>

Ikkala brauzerda ham `./start.sh` ochadigan `http://127.0.0.1:8743/` manzilidan foydalaning. `index.html`ni fayl sifatida ochgan bo‘lsangiz, eski brauzerdan JSON zaxira oling, so‘ng uni server manzilida tiklang.

</details>

<details>
<summary><strong>Film ro‘yxatda yo‘q yoki subtitr ko‘rinmayapti</strong></summary>

Fayl nusxalanishi tugaganini va `.mkv` bevosita `movie/` ichida ekanini tekshiring. Film ochilsa-yu, yozuv chiqmasa, **Subtitr treki**dan nemischa trekni tanlang va **Birinchi jumla** bilan kirishdagi sukutni o‘tkazing. Tashqi subtitr bo‘lsa, **Subtitr ochish** orqali filmga biriktiring.

</details>

<details>
<summary><strong>Qaysi klaviatura tugmalari ishlaydi?</strong></summary>

| Qayerda | Tugma | Amal |
| --- | --- | --- |
| Platformada | <kbd>Ctrl</kbd> + <kbd>K</kbd> / <kbd>⌘</kbd> + <kbd>K</kbd> | Qidiruv |
| Platformada | <kbd>?</kbd> | Yordam |
| Movie pleyerida | <kbd>Space</kbd> yoki <kbd>K</kbd> | Ijro / pauza |
| Movie pleyerida | <kbd>←</kbd> / <kbd>→</kbd> | 10 soniya orqaga / oldinga |
| Movie pleyerida | <kbd>F</kbd> · <kbd>C</kbd> · <kbd>M</kbd> | To‘liq ekran · subtitr · ovozni o‘chirish/yoqish |

Pleyer tugmalari ishlashi uchun fokus video qismida bo‘lsin. Matn kiritish maydonida ular yozayotgan matningizga ta’sir qilmaydi.

</details>

## Kod xaritasi

| Qaysi qismni o‘zgartirmoqchisiz? | Boshlash uchun fayllar |
| --- | --- |
| Sahifa, darslar va mashqlar | [index.html](index.html) · [platforma.js](assets/platforma.js) · [platforma.css](assets/platforma.css) |
| Kartalar joylashuvi va o‘qish statistikasi | [dashboard-layout.js](assets/dashboard-layout.js) · [study-stats.js](assets/study-stats.js) |
| Movie, TV va subtitrlar | [movie.js](assets/movie.js) · [live-tv.js](assets/live-tv.js) · [movie_tracks.py](movie_tracks.py) · [movie_words.py](movie_words.py) |
| Mahalliy server, profil va zaxira | [movie_server.py](movie_server.py) · [platform_profile.py](platform_profile.py) · [profile-sync.js](assets/profile-sync.js) · [project_backup.py](project_backup.py) |

[↑ Ishga tushirishga qaytish](#ishga-tushirish)
