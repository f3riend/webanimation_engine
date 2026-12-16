# Yol haritası ve ilerleme

Bu dosya, işin nerede kaldığını gösterir. Her adım bittiğinde güncellenir ve commit'lenir.
Yeni bir oturumda **önce bu dosyayı okuyun**.

## Ürün kararı (2026-12-16)

- **Backend / PHP bizim işimiz değil.** Kütüphane düzenlenen veriyi tanımlı bir **JSON** biçiminde geri verir;
  kullanan kişi onu kendi veritabanına istediği gibi kaydeder ve görüntüleyiciye geri verir.
  `examples/php` en fazla bir örnektir, ürünün parçası değildir.
- Dağıtım: GitHub + jsDelivr (`https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@vX.Y.Z/dist/allinone3d.js`).
  `dist/` sadece release tag'lerinde bulunur: `npm run release -- --push` (bkz. `docs/CDN.md`).
- Lisans: MIT.

## Durum

Son yayınlanan sürüm: **v0.2.1** (2026-12-16): JSON sözleşmesi (`data` + `onSave`); 0.2.1 = yükleme düğmesi `.fbx`'i de anar, release script'i takılmaz. Önceki: v0.2.0, v0.1.1 (madde 1–2), v0.1.0. `examples/cdn/index.html` v0.2.0 ile gerçek tarayıcıda uçtan uca doğrulandı (kayıt, model yükleme, ziyaretçi görünümü).
Değerlendirme: 7/10 — aşağıdaki maddeler production için.

| #   | İş                                                                                          | Durum     |
| --- | ------------------------------------------------------------------------------------------- | --------- |
| 1   | Link güvenliği: mesh linklerinde sadece güvenli protokoller (`javascript:` vb. engellenir)  | ✅ bitti  |
| 2   | Yüklenen modeller JSON'da taşınabilir olsun (`local-model:` / dev data URL dışarı sızmasın) | ✅ bitti  |
| 3   | JSON sözleşmesi: belgelenmiş şema (JSON Schema + örnek), sürüm geçişi (migration)           | ✅ bitti  |
| 4   | PHP kalıntıları: `getRow()` / `HttpAdapter` PHP sütunları geri plana                        | ✅ bitti  |
| 5   | TypeScript tipleri (`.d.ts`) dağıtımda + npm yayını hazırlığı                               | ⬜        |
| 6   | Tek, düzenli dokümantasyon (kur → kullan → JSON al → geri ver), API referansı               | ⏳ kısmen |
| 7   | Release'i CI'dan yapmak + CHANGELOG                                                         | ⬜        |

Durum işaretleri: ⬜ başlanmadı · ⏳ devam ediyor · ✅ bitti (commit adıyla)

## Sıradaki adım (2026-12-16 oturum sonu)

- Kullanıcı `examples/cdn/index.html`'i kendi sunucusuna kurup deneyecek; sonucunu bekliyoruz.
- Ardından sırayla: madde 5 (`.d.ts` tipleri + npm hazırlığı) → madde 6'nın kalanı (API referansı) → madde 7.

## Ayrıntılar ve kararlar

### 1. Link güvenliği

- Sorun: `src/runtime/interaction.ts` mesh linkini hiçbir kontrol olmadan `location.assign` / `window.open` ile açıyor.
  JSON müşterinin veritabanından geldiği için `javascript:` linki ziyaretçide kod çalıştırabilir (stored XSS).
- Karar: izin verilenler `http:`, `https:`, `mailto:`, `tel:` ve göreli linkler (`/sayfa`, `#bolum`, `sayfa.html`).
  Diğerleri yok sayılır. Kontrol hem açılırken (asıl koruma) hem editörde kaydederken yapılır.
- Yapılan: `src/runtime/safeLink.ts` (kontrol), `interaction.ts` (açarken), `schema.ts` (JSON okunurken kötü link
  silinir), editörde güvensiz link reddedilir ve uyarı gösterilir (`toast.unsafeLink`). Testler:
  `tests/unit/safeLink.test.ts`, e2e "a mesh link must be a web, mail or phone link".

### 2. Yüklenen modeller JSON'da taşınabilir

- Sorun: `uploadModel` verilmezse yüklenen model ya `local-model:…` (sadece o tarayıcıda geçerli) ya da megabaytlarca
  data URL olarak JSON'a giriyordu; müşteri JSON'u saklayınca ziyaretçide açılmıyordu / JSON şişiyordu.
- Karar ve yapılan:
  - `uploadModel` varsa → o kullanılır (müşterinin sunucusu, JSON'a sadece URL yazılır).
  - Yoksa ve depolama `LocalStorageAdapter` ise (deneme/demo) → IndexedDB, konsola bir kez "sadece bu tarayıcıda" uyarısı.
  - Yoksa ve başka depolama → yükleme kapalı (düğmeler gizli, bırakılan dosyada açıklayıcı uyarı). Model linki her zaman çalışır.
  - Data URL artık varsayılan değil; bilerek seçilir: `uploadModel: fileToModelDataUrl` (`src/modelDataUrl.ts`, public export).
  - `controller.canUploadModels`, `toast.uploadDisabled`. Testler: e2e "without uploadModel…", "fileToModelDataUrl…",
    "announced once on the console".

### Düzeltildi: yenilemeden sonra model bir an yanlış yerde (madde 2 sırasında bulundu)

- Belirti: `viewer.spec.ts` "a restored scroll position is applied immediately" ~%40 kırılıyordu.
- Kök neden (kare kare log ile bulundu): `scrollBinding.snap()` ilerlemeyi ScrollTrigger'ın `start/end` ölçümünden
  hesaplıyordu; ScrollTrigger yeni tetikleyiciyi bazen bir sonraki karede ölçüyor, o ana kadar aralık 0 → ilerleme 0.
  Sayfa yenilenince sahne ~0,5 sn en baştaki halinde görünüp sonra doğru yere zıplıyordu.
- Düzeltme: ilerleme doğrudan `scrollY / (scrollHeight − innerHeight)` ile hesaplanıyor. 10/10 geçti.

### 3–4. JSON sözleşmesi ve PHP kalıntıları (kullanıcı onayladı, 2026-12-16)

- Dışa verilen format (`SceneData`, sürüm 2): `{ version: 2, id, model, hdri, options, keyframes }`.
  PHP'den kalan `siteNo`, `title`, `selected` formatta yok.
- Akış (callback): `mount({ id, data: json, onSave: async (json) => { … } })`.
  - `data`: kullanıcının kendi veritabanından okuduğu JSON (nesne ya da string; yoksa boş sahne).
  - `onSave(json)`: `storage` verilmemişse **kaydın kendisi** budur; Promise döndürürse editör bekler, hata
    fırlatırsa "Kaydedilemedi" gösterir. `storage` verilmişse eskisi gibi kayıttan sonra haber verir.
  - `onChange(json)`, `onSaveError(err, json)`, `el.on("change" | "save" | "saveError", (json) => …)`, `el.getData()`.
- Eski veriler okunmaya devam eder ve yeni formata çevrilir: sürüm 1 sahne belgesi, PHP satırı (`bls_id`, `points`, …).
- `getRecord()` / `getRow()` / `HttpAdapter` / PHP satır biçimi: kalır ama "eski uyumluluk" (deprecated) olarak belgelenir.
- JSON Schema: `schema/scene-data.v2.json` (tag'lerle birlikte jsDelivr'dan da erişilebilir).
- Format değiştiği için sürüm **0.2.0**.
- Yapılan: `src/sceneData.ts` (format, `toSceneData`, `parseSceneData`), `src/storage/callbackAdapter.ts`
  (`data` + `onSave` = depolama), `Instance` callback'leri JSON veriyor, `el.getData()`, `schema/scene-data.v2.json`.
  Eski API'ler `@deprecated`. Testler: `tests/unit/sceneData.test.ts`, e2e "data + onSave: …", PHP testleri yeşil.
- Dokümanlar (madde 6'nın büyük kısmı): README baştan (CDN + JSON akışı), `docs/DATA.md` (Türkçe alan referansı),
  `docs/CDN.md` baştan, `examples/cdn/index.html` (JSON'u IndexedDB'de tutar, canlı JSON paneli, model gömülü yükleme).

### 5–7

Her madde başlandığında kararları buraya yazılır.

## Yeni oturumda devam etmek için

1. Bu dosyayı ve `git log --oneline -15` çıktısını okuyun.
2. Testler: `npm run lint && npm run typecheck && npm test && npm run build && npx playwright test`.
   Kullanıcının kendi `npm run dev` sunucusu açıksa Playwright başlayamaz: önce
   `npx vite --port 5173 --host 127.0.0.1 --strictPort --bypass-lock` başlatın (iş bitince kapatın).
3. CDN sayfası denemek için Vite değil düz statik sunucu: `PORT=4199 node tools/static-server.mjs`.
