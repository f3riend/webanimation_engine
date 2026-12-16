# AllInOne3D'yi CDN ile kullanmak

Bu rehber, editörü ve görüntüleyiciyi herhangi bir HTML sayfasından, hiçbir şey kurmadan kullanmayı anlatır.
Çalışan örnek: [`examples/cdn/index.html`](../examples/cdn/index.html). Veri formatı: [`DATA.md`](DATA.md).

## 1. Adresler

```
https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.js        (ES modül: görüntüleyici + editör)
https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.iife.js   (klasik <script>: sadece görüntüleyici)
```

- three.js, GSAP ve editör arayüzü paketin içindedir; ayrıca bir şey yüklemeniz gerekmez.
- Editör ayrı bir parça olarak sadece `mode: "editor"` istendiğinde iner; ziyaretçiler onu hiç indirmez.
- Her zaman sabit bir sürüm (`@v0.2.0`) kullanın. `@main` önbellek yüzünden eski kalabilir.
- Sayfayı bir sunucudan açın (`npx serve .` gibi). `file://` ile açılan sayfada ES modüller çalışmaz.

## 2. En basit sayfa

```html
<div style="height: 300vh">
  <h1>Aşağı kaydırın</h1>
</div>
<script type="module">
  import { mount } from "https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.js";

  await mount({
    id: "hero-3d",
    mode: "editor", // ziyaretçi sayfasında bu satırı silin
    model: "https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/Fox/glTF-Binary/Fox.glb",
  });
</script>
```

`data` ve `onSave` vermezseniz sahne bu tarayıcının localStorage'ında tutulur. Denemek için yeterlidir, gerçek site
için değil: ziyaretçiler sizin tarayıcınızdaki veriyi göremez.

## 3. Veriyi kendiniz saklamak (gerçek site)

Editör sahneyi JSON olarak verir; siz istediğiniz yere kaydedersiniz.

```js
import { mount } from "https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.js";

// Kendi sunucunuzdan okuyun (yoksa null)
const json = await fetch("/api/sahne/hero-3d").then((r) => (r.ok ? r.json() : null));

// Editör sayfası
await mount({
  id: "hero-3d",
  mode: "editor",
  data: json,
  onSave: async (json) => {
    const r = await fetch("/api/sahne/hero-3d", { method: "PUT", body: JSON.stringify(json) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`); // editör "Kaydedilemedi" gösterir
  },
});

// Ziyaretçi sayfası: aynı JSON, mode yok
await mount({ id: "hero-3d", data: json });
```

- `onSave` değişiklikler oturunca (kısa bir beklemeyle) çağrılır. Promise döndürürse editör onu bekler; başarılıysa
  "Kaydedildi", hata verirse "Kaydedilemedi" gösterir.
- `onChange(json)` her değişiklikte (beklemeden) çağrılır.
- `el.getData()` o anki JSON'u verir, `el.save()` beklemeden kaydeder.
- Kaydeden uç noktanızı (`PUT /api/sahne/...`) sadece editörü kullanan kişiler çağırabilmeli. Bu kısım sizin
  sunucunuzdadır.

Alanların anlamı ve JSON Schema: [`DATA.md`](DATA.md).

## 4. Model eklemek

Özellikler panelinin **Konum & Boyut** bölümünde üç yol vardır:

| Yol               | Açıklama                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Model listesi     | `models: [{ name, path }]` seçeneğiyle verdiğiniz hazır modeller                                                                        |
| **Model URL**     | Herhangi bir `.glb` / `.gltf` / `.obj` adresi (sunucu CORS izni vermeli). Linki yapıştırmak (Ctrl+V) ya da sürükleyip bırakmak da olur. |
| **Kendi modelin** | Diskten: `.glb`; `.bin` ve dokularıyla `.gltf`; `.mtl` ve dokularıyla `.obj`; dokularıyla `.fbx`; klasör; `.zip`                        |

Klasör veya `.zip` seçildiğinde önce bir özet açılır: 4 seviyeye kadar dosya ağacı, bulunan modeller, animasyonları,
dokuları, eksik ve desteklenmeyen dosyalar. Birden fazla model varsa hangisinin yükleneceği seçilir. Dokular
2048 pikseli ya da toplamda 4 MB'ı aşarsa editör küçültüp WebP'ye çevirmeyi önerir.

Seçilen dosyalar tarayıcıda **tek bir `.glb`** dosyasına paketlenir. Bu dosyayı nereye koyacağınızı siz
belirlersiniz:

```js
await mount({
  id: "hero-3d",
  mode: "editor",
  data: json,
  onSave: kaydet,
  uploadModel: async (file) => {
    const body = new FormData();
    body.append("file", file); // her zaman tek bir .glb
    const r = await fetch("/api/model-yukle", { method: "POST", body });
    return (await r.json()).url; // JSON'a bu adres yazılır
  },
});
```

- `uploadModel` **yoksa** model yükleme düğmeleri gizlenir; çünkü JSON'a sadece sizin tarayıcınızda geçerli bir
  dosya yazılırdı. Model linki girmek her zaman çalışır.
- İstisna, `data`/`onSave` vermediğiniz deneme kurulumu: orada model bu tarayıcıda tutulur (konsol uyarır).
- Modeli bilerek JSON'un içine gömmek isterseniz: `uploadModel: fileToModelDataUrl` (aynı adresten import edilir).
  JSON model boyutunun ~4/3'ü kadar büyür; küçük modeller için uygundur.

## 5. Birden fazla öğe

Katmanlar panelindeki "Öğe ekle" ve çöp kutusu düğmeleri için listeyi siz tutarsınız:

```js
mount({
  id,
  mode: "editor",
  data,
  onSave,
  onAddElement: () => {
    /* yeni id üret, listenize ekleyin, mount() çağırın */
  },
  onRemoveElement: (id) => {
    /* id'yi listeden ve veritabanınızdan çıkarın */
  },
});
```

Tam hali örnek dosyadadır.

## 6. Klasik `<script>` (yalnızca görüntüleyici)

```html
<script src="https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.iife.js"></script>
<script>
  fetch("/api/sahne/hero-3d")
    .then((r) => r.json())
    .then((json) => AllInOne3D.mount({ id: "hero-3d", data: json }));
</script>
```

Bu derlemede editör yoktur; `mode: "editor"` açıklayıcı bir hata verir.

## 7. Yeni sürüm yayınlamak (bakımcılar için)

`dist/` klasörü dallara eklenmez; derlenmiş dosyalar sadece bir **sürüm etiketine (tag)** konur ve jsDelivr her
etiketi otomatik sunar.

```bash
# package.json içindeki "version" alanını yükseltin (ör. 0.2.0 → 0.2.1), commit'leyin, sonra:
npm run release -- --push
```

Komut derler, `dist/`'i içeren tek bir commit'i (çalışma klasörünüze ve dalınıza dokunmadan) `v<sürüm>`
etiketine koyar, GitHub'a gönderir, jsDelivr önbelleğini temizler ve dosyaların erişilebilir olduğunu kontrol eder.
