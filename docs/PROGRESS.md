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

Son yayınlanan sürüm: **v0.1.0** (2026-12-16, CDN'de gerçek tarayıcıda doğrulandı).
Değerlendirme: 7/10 — aşağıdaki maddeler production için.

| #   | İş                                                                                          | Durum    |
| --- | ------------------------------------------------------------------------------------------- | -------- |
| 1   | Link güvenliği: mesh linklerinde sadece güvenli protokoller (`javascript:` vb. engellenir)  | ✅ bitti |
| 2   | Yüklenen modeller JSON'da taşınabilir olsun (`local-model:` / dev data URL dışarı sızmasın) | ⬜       |
| 3   | JSON sözleşmesi: belgelenmiş şema (JSON Schema + örnek), sürüm geçişi (migration)           | ⬜       |
| 4   | PHP kalıntıları: `getRow()` / `HttpAdapter` PHP sütunları geri plana                        | ⬜       |
| 5   | TypeScript tipleri (`.d.ts`) dağıtımda + npm yayını hazırlığı                               | ⬜       |
| 6   | Tek, düzenli dokümantasyon (kur → kullan → JSON al → geri ver), API referansı               | ⬜       |
| 7   | Release'i CI'dan yapmak + CHANGELOG                                                         | ⬜       |

Durum işaretleri: ⬜ başlanmadı · ⏳ devam ediyor · ✅ bitti (commit adıyla)

## Ayrıntılar ve kararlar

### 1. Link güvenliği

- Sorun: `src/runtime/interaction.ts` mesh linkini hiçbir kontrol olmadan `location.assign` / `window.open` ile açıyor.
  JSON müşterinin veritabanından geldiği için `javascript:` linki ziyaretçide kod çalıştırabilir (stored XSS).
- Karar: izin verilenler `http:`, `https:`, `mailto:`, `tel:` ve göreli linkler (`/sayfa`, `#bolum`, `sayfa.html`).
  Diğerleri yok sayılır. Kontrol hem açılırken (asıl koruma) hem editörde kaydederken yapılır.
- Yapılan: `src/runtime/safeLink.ts` (kontrol), `interaction.ts` (açarken), `schema.ts` (JSON okunurken kötü link
  silinir), editörde güvensiz link reddedilir ve uyarı gösterilir (`toast.unsafeLink`). Testler:
  `tests/unit/safeLink.test.ts`, e2e "a mesh link must be a web, mail or phone link".

### 2–7

Her madde başlandığında kararları buraya yazılır.

## Yeni oturumda devam etmek için

1. Bu dosyayı ve `git log --oneline -15` çıktısını okuyun.
2. Testler: `npm run lint && npm run typecheck && npm test && npm run build && npx playwright test`.
   Kullanıcının kendi `npm run dev` sunucusu açıksa Playwright başlayamaz: önce
   `npx vite --port 5173 --host 127.0.0.1 --strictPort --bypass-lock` başlatın (iş bitince kapatın).
3. CDN sayfası denemek için Vite değil düz statik sunucu: `PORT=4199 node tools/static-server.mjs`.
