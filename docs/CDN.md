# AllInOne3D'yi CDN ile kullanmak

Bu rehber, editörü ve görüntüleyiciyi herhangi bir `index.html` dosyasından, derleme aracı olmadan
kullanmayı anlatır. Çalışan örnek: [`examples/cdn/index.html`](../examples/cdn/index.html).

## 1. Kütüphaneyi CDN'e koymak (GitHub + jsDelivr)

`dist/` klasörü `.gitignore` içinde olduğu için ana dala eklenmez. Bunun yerine derlenmiş dosyaları
yalnızca bir **sürüm etiketine (tag)** koyun; jsDelivr GitHub'daki her etiketi otomatik olarak sunar.

```bash
npm ci
npm run build                     # dist/allinone3d.js, dist/chunks/*, dist/allinone3d.iife.js
git switch --detach               # ana dalı kirletmemek için
git add -f dist
git commit -m "release v0.1.0"
git tag v0.1.0
git push origin v0.1.0
git switch -                      # geri dön
```

Adres şu biçimdedir (`KULLANICI/REPO` yerine kendi deponuzu yazın):

```
https://cdn.jsdelivr.net/gh/KULLANICI/REPO@v0.1.0/dist/allinone3d.js        (ES modül: görüntüleyici + editör)
https://cdn.jsdelivr.net/gh/KULLANICI/REPO@v0.1.0/dist/allinone3d.iife.js   (klasik <script>: sadece görüntüleyici)
```

Editör ayrı bir parça (`dist/chunks/editor-*.js`) olarak yalnızca `mode: "editor"` istendiğinde indirilir;
göreli yollar CDN'de de çalışır. Her zaman sabit bir etiket (`@v0.1.0`) kullanın, `@main` önbellek
yüzünden güncel olmayabilir.

## 2. En basit sayfa

```html
<script type="importmap">
  { "imports": { "allinone3d": "https://cdn.jsdelivr.net/gh/KULLANICI/REPO@v0.1.0/dist/allinone3d.js" } }
</script>
<script type="module">
  import { mount } from "allinone3d";
  await mount({ id: "hero-3d", mode: "editor", model: "https://.../model.glb" });
</script>
```

Sayfayı bir sunucudan açın (`npx serve .` gibi); `file://` ile ES modüller çalışmaz.

- **Editör**: kutuyu sürükleyin/boyutlandırın, çift tıklayarak Sahne moduna geçin, "Nokta ekle" ile anahtar
  kare kaydedin.
- **Ziyaretçi**: aynı `id` ve aynı `storage` ile `mode: "viewer"` (varsayılan) kullanın.

## 3. Kendi modelini eklemek

Özellikler panelinin **Konum & Boyut** bölümünde üç yol vardır:

| Yol               | Açıklama                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| Model listesi     | `models: [{ name, path }]` seçeneğiyle verdiğiniz hazır modeller                                                 |
| **Model URL**     | Herhangi bir `.glb` / `.gltf` / `.obj` adresi (sunucu CORS izni vermeli)                                         |
| **Kendi modelin** | Diskten: `.glb`; `.bin` ve dokularıyla `.gltf`; `.mtl` ve dokularıyla `.obj`; dokularıyla `.fbx`; klasör; `.zip` |

Klasör veya `.zip` seçildiğinde önce bir özet açılır: 4 seviyeye kadar dosya ağacı, bulunan modeller, animasyonları,
dokuları, eksik ve desteklenmeyen dosyalar. Birden fazla model varsa hangisinin yükleneceği seçilir. Dokular
2048 pikseli ya da toplamda 4 MB'ı aşarsa editör küçültüp WebP'ye çevirmeyi önerir.

Seçilen dosyalar tarayıcıda **tek bir `.glb`** dosyasına paketlenir (geometri ve dokular gömülü), böylece
`scene.bin` / `textures/...` gibi yan dosyalar kaybolmaz. Bu `.glb` varsayılan olarak kayda **data URL** olarak gömülür. Bu, küçük modeller ve demolar için
yeterlidir (localStorage yaklaşık 5 MB tutar). Gerçek sitede dosyayı kendi sunucunuza yükleyin:

```js
mount({
  id: "hero-3d",
  mode: "editor",
  storage,
  uploadModel: async (file) => {
    const body = new FormData();
    body.append("file", file);
    const res = await fetch("/upload.php", { method: "POST", body });
    return (await res.json()).url; // kayda bu adres yazılır
  },
  // allowModelUpload: false,  // yükleme düğmesini gizler
});
```

Model değişince o öğenin anahtar kareleri silinir (editör önce onay ister). PHP için hazır uç noktalar ve
editördeki veriyi bir değişkene almanın örneği: [`examples/php`](../examples/php/README.md).

## 4. Katmanlar panelinden öğe eklemek ve kaldırmak

Her satırdaki çöp kutusu düğmesi, onaydan sonra öğeyi sayfadan ve depodan (`storage.remove`) siler.
Sayfanızın hangi öğeleri yükleyeceğini siz bildiğiniz için listeyi iki geri çağırma ile güncel tutun:

```js
mount({
  id,
  storage,
  mode: "editor",
  onAddElement: () => {
    /* yeni id üret, listeye ekle, mount() çağır */
  },
  onRemoveElement: (id) => {
    /* id'yi listeden çıkar */
  },
});
```

Tam hali örnek dosyadadır.

## 5. Depolama

| Adaptör                          | Kullanım                                                                |
| -------------------------------- | ----------------------------------------------------------------------- |
| `new LocalStorageAdapter("x:")`  | Tarayıcıda saklar (varsayılan). Demo ve yerel düzenleme için.           |
| `new HttpAdapter("/kayit.php")`  | `action=cell\|add\|update\|delete` form POST'u (bkz. README).           |
| `new JsonAdapter("/sahne.json")` | Salt okunur; editörde kaydedilen sahneyi statik sitede yayınlamak için. |

`HttpAdapter` ile silme için uç noktanız `action=delete&bls_id=…` isteğini desteklemelidir.

## 6. Klasik `<script>` (yalnızca görüntüleyici)

```html
<script src="https://cdn.jsdelivr.net/gh/KULLANICI/REPO@v0.1.0/dist/allinone3d.iife.js"></script>
<script>
  AllInOne3D.mount({ id: "hero-3d", storage: new AllInOne3D.JsonAdapter("/sahne.json") });
</script>
```

Bu derlemede editör yoktur; `mode: "editor"` açıklayıcı bir hata verir.
