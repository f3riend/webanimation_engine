# PHP ile kullanım

Bu klasör, editörü kendi sitenizde PHP + MySQL ile çalıştırmak için gereken her şeyi içerir.

| Dosya                    | Görevi                                                                 |
| ------------------------ | ---------------------------------------------------------------------- |
| `index.php`              | Ziyaretçi sayfası (salt okunur)                                        |
| `editor.php`             | Editör: şifreyle giriş; veriyi değişkene ve form alanlarına aktarır    |
| `check.php`              | Kurulum kontrolü (veritabanı, klasör izinleri, limitler, şifre, HTTPS) |
| `database3d.php`         | `HttpAdapter`'ın konuştuğu uç nokta: `cell`, `add`, `update`, `delete` |
| `upload.php`             | Editörden yüklenen modeli saklar, adresini döndürür                    |
| `config.php`             | Ayarlar; kendi değerleriniz `config.local.php`'ye                      |
| `schema.sql`             | MySQL / MariaDB tablosu (`schema.sqlite.sql`: SQLite)                  |
| `.htaccess`, `.user.ini` | Apache güvenliği ve yükleme limitleri                                  |
| `uploads/.htaccess`      | Yüklenen dosyalar asla script olarak çalışmaz                          |

## Sunucuya kurulum (adım adım)

1. Paketi üretin: `npm run package:php` → `deploy/allinone3d-php.zip`. Zip'i sunucuda açın (ör. `public_html/3d/`).
   İçinde PHP dosyaları ve derlenmiş kütüphane (`lib/`) vardır; başka bir şey indirmek gerekmez.
2. Veritabanında `schema.sql`'i çalıştırın (phpMyAdmin → SQL sekmesi).
3. Aynı klasöre `config.local.php` oluşturun:

   ```php
   <?php
   putenv('A3D_DSN=mysql:host=localhost;dbname=VERITABANI;charset=utf8mb4');
   putenv('A3D_DB_USER=KULLANICI');
   putenv('A3D_DB_PASS=SIFRE');
   putenv('A3D_EDITOR_PASSWORD=uzun-bir-editor-sifresi');
   ```

   `A3D_EDITOR_PASSWORD` olmadan editör herkese açıktır (sayfada uyarı çıkar). Şifre yerine
   `password_hash()` çıktısı da yazılabilir.

4. `uploads/models/` klasörünün yazılabilir olduğundan emin olun (genelde 755; gerekirse 775).
5. `editor.php`'yi açıp giriş yapın, ardından `check.php`'yi açın: tüm satırlar ✔ olmalı. `!` uyarıdır
   (ör. HTTPS yok, yükleme limiti düşük), ✘ düzeltilmesi gereken hatadır ve yanında nedeni yazar.
6. Ziyaretçi sayfası: `index.php`. Kendi sayfanıza eklemek için oradaki `<script type="importmap">` ve
   `mount(...)` satırlarını kopyalayın.

**nginx:** `.htaccess` okunmaz. Aynı korumalar için:

```nginx
location ~ (config\.local\.php|\.(sql|sqlite|md|ini))$ { deny all; }
location ^~ /3d/uploads/ { location ~ \.php$ { deny all; } types { model/gltf-binary glb; } }
client_max_body_size 66m;
```

ve `php.ini`'de `upload_max_filesize = 64M`, `post_max_size = 66M`.

## Modeller ve dokular

Editörde **Dosya seç** veya **Klasör seç** ile şunlardan biri verilebilir:

- tek bir `.glb`
- `.gltf` **ve** yanındaki `scene.bin` ile `textures/` içindeki resimler (birden çok dosya ya da klasörün tamamı)
- `.obj` + `.mtl` + dokular
- bunlardan herhangi birini içeren bir `.zip`

Tarayıcı bunları **tek bir, kendi içinde tam `.glb`** dosyasına paketler (geometri ve dokular gömülü). Sunucuya her
zaman bu tek dosya gider, böylece `upload.php` yalnızca bir dosya kaydeder ve kayıttaki `path` hiçbir yan dosyaya
bağlı kalmaz. Eksik dokular editörde uyarı olarak gösterilir; eksik geometri (`.bin`) yükleme hatasıdır.

**Sürükle-bırak ve yapıştır:** Editör açıkken bir dosyayı, birden çok dosyayı, modelin klasörünü ya da bir linki
sayfaya (veya doğrudan bir öğenin kutusuna) sürükleyip bırakabilirsiniz. Bir link kopyalayıp sayfada Ctrl+V ile
de yapıştırabilirsiniz. Model, bırakılan kutudaki öğeye ya da seçili öğeye yüklenir. Bilgisayar yolları
(`C:\...`) web sayfalarında açılamaz; editör bu durumda dosyanın sürüklenmesini ister.

**`uploadModel` verilmezse:** `LocalStorageAdapter` kullanan sitelerde (demo) model tarayıcının dosya deposunda
(IndexedDB) tutulur, kayıtta yalnızca `local-model:…` referansı kalır. Bu model sadece o tarayıcıda vardır.
Gerçek sitede `uploadModel` ile dosyayı sunucuya yükleyin (bkz. `upload.php`).

Yalnızca `scene.gltf` seçilirse editör modelin hangi dosyaları kullandığını gösterir ve klasör seçiciyi açar.
Tarayıcılar güvenlik gereği seçilen dosyanın yanındaki dosyaları kendiliğinden okuyamaz; klasör seçildiğinde
`scene.bin` ve `textures/...` göreli yollarıyla bulunur.

**Link ile model:** "Model URL" alanına ya da `models` listesine bir adres verildiğinde (başka bir sunucu da
olabilir) `.bin` ve dokular o adrese göre çözülür; kayıtta link saklanır. Uzak sunucu CORS izni vermelidir
(`Access-Control-Allow-Origin`). Uzantısız linkler (`/api/model/42`) içerikten tanınır.

Draco, Meshopt ve KTX2 ile sıkıştırılmış glTF modelleri de açılır. Çözücüler yalnızca gerektiğinde indirilir;
kendi sunucunuzdan vermek için: `mount({ decoderPaths: { draco: "/draco/", basis: "/basis/" } })`.

## Editördeki veriyi almak

`mount()`'un döndürdüğü nesne veriyi her an verir:

```js
const el = await mount({ id: "hero-3d", mode: "editor", storage: new HttpAdapter("database3d.php") });

const kayit = el.getRecord(); // { id, siteNo, title, selected, model, hdri, scene: { version, options, keyframes } }
const satir = el.getRow(); // { bls_id, site_no, baslik, selected, points, path, hdriPath } – hepsi metin
await el.save(); // beklemeden kaydet

const birak = el.on("change", (kayit, satir) => {
  /* her düzenleme */
});
el.on("save", (kayit, satir) => {
  /* sunucuya yazıldı */
});
el.on("saveError", () => {
  /* yazılamadı */
});
```

Aynı geri çağırmalar `mount()` seçeneği olarak da verilebilir: `onChange`, `onSave`, `onSaveError`.
`getRecord()` bir kopya döndürür; değiştirmek editörü etkilemez.

`satir`, `HttpAdapter`'ın POST ettiği alanların aynısıdır. Kendi formunuzla göndermek isterseniz bu alanları
gizli `<input>`'lara yazmanız yeterlidir (bkz. `editor.php`).

## PHP tarafında veriyi işlemek

`points` sütunu sahnenin JSON metnidir:

```php
$row   = /* SELECT * FROM allinone3d_elements WHERE bls_id = ? */;
$scene = json_decode($row['points'], true);

foreach ($scene['keyframes'] as $kf) {
    $kf['progress'];          // 0–1 arası kaydırma konumu
    $kf['box'];               // ['x','y','width','height','opacity','rotate'] (px, derece)
    $kf['camera'];            // ['position' => ['x','y','z'], 'target' => ['x','y','z']]
    $kf['meshes'];            // parça anahtarı => ['position' => ['x','y','z'], 'metalness', 'roughness', 'color' (#rrggbb), 'link', 'newTab']
    $kf['lighting'];          // 'studio' | 'outdoor' | 'dramatic' | 'warm' | 'cool'
    $kf['animation'];         // null veya ['enabled','index','speed','loop','time']
}
```

Veriyi yeniden biçimlendirip geri yazarken `version`, `options` ve `keyframes` alanlarını koruyun; yapı
`src/types.ts`'deki `SceneDocument` ile aynıdır.

## Ziyaretçi sayfası

```html
<script type="module">
  import {
    mount,
    HttpAdapter,
  } from "https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.1.0/dist/allinone3d.js";
  await mount({ id: "hero-3d", storage: new HttpAdapter("/database3d.php") });
</script>
```

## Sunucu ayarları (önemli)

- **Yükleme limiti:** PHP'nin varsayılanı `upload_max_filesize = 2M`, `post_max_size = 8M`; 3D modeller için azdır.
  Klasördeki `.user.ini` bunu 64 MB'a çıkarır (PHP-FPM / CGI kullanan paylaşımlı hostinglerin çoğu okur). Apache
  `mod_php` kullanıyorsanız `.htaccess` içinde `php_value upload_max_filesize 64M` ve `php_value post_max_size 66M`
  yazın; kendi sunucunuzda `php.ini`'yi düzenleyin. Limit aşılırsa editör sunucunun mesajını gösterir
  (`upload_max_filesize=…, post_max_size=…`).
- **Kütüphane adresi ve başlangıç modeli:** `config.php` içindeki `A3D_LIB_URL` ve `A3D_DEFAULT_MODEL` (veya aynı
  adlı ortam değişkenleri).
- **Veritabanı:** MySQL / MariaDB için `schema.sql`, SQLite için `schema.sqlite.sql`
  (`A3D_DSN=sqlite:/yol/a3d.sqlite`). Sorgular her ikisinde de aynıdır. `bls_id` büyük/küçük harfe duyarlıdır.
- `display_errors` açık olsa bile uç noktalar yanıtlara PHP uyarısı yazmaz; uyarılar sunucu loguna gider.

## Testler

`npm run test:php` bu klasörü PHP'nin yerleşik sunucusunda, SQLite ve gerçek bir tarayıcıyla test eder: kayıt
API'si, yetkiler (ziyaretçi yazamaz), hatalı girdiler, SQL enjeksiyonu, model yükleme ve limitler, ardından
editör → yükleme → düzenleme → kaydetme → ziyaretçi sayfası → silme akışının tamamı. PHP 8.2+ ve `pdo_sqlite`
gerekir (`PHP_BIN` ile php.exe yolu verilebilir). Aynı testler MySQL üzerinde:
`A3D_TEST_DSN="mysql:host=127.0.0.1;dbname=a3d_test" A3D_DB_USER=… A3D_DB_PASS=… npm run test:php`.
CI her push'ta ikisini de çalıştırır.
