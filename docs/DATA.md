# Veri formatı (SceneData, sürüm 2)

Editör, düzenlenen sahneyi bu JSON biçiminde verir (`onSave`, `onChange`, `el.getData()`). Siz onu istediğiniz
yerde saklarsınız (veritabanı, dosya, CMS alanı…) ve ziyaretçi sayfasında `mount({ data })` ile geri verirsiniz.
Kütüphanenin bir sunucusu yoktur; veri tamamen sizdedir.

JSON Schema: [`schema/scene-data.v2.json`](../schema/scene-data.v2.json) (CDN'de de:
`https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.1/schema/scene-data.v2.json`).

## Akış

```js
// 1) Editör sayfası: değişiklikler oturunca onSave çağrılır
await mount({
  id: "hero-3d",
  mode: "editor",
  data: await sahneyiOku("hero-3d"), // yoksa null
  onSave: (json) => sahneyiKaydet("hero-3d", json), // Promise döndürürse editör bekler
});

// 2) Ziyaretçi sayfası: aynı JSON geri verilir
await mount({ id: "hero-3d", data: await sahneyiOku("hero-3d") });
```

`sahneyiOku` / `sahneyiKaydet` sizin kodunuzdur: `fetch` ile kendi API'niz, Supabase, Firebase, bir dosya…

- `onSave` hata fırlatırsa ya da Promise'i reddedilirse editör "Kaydedilemedi" gösterir ve `onSaveError` çağrılır.
- `onChange(json)` her düzenlemede (beklemeden) çağrılır; bir değişkeni veya form alanını güncel tutmak için.
- `data` bir nesne ya da JSON metni olabilir. Geçersizse konsola uyarı yazılır ve boş sahneyle başlanır.

## Alanlar

```json
{
  "version": 2,
  "id": "hero-3d",
  "model": "https://site.com/models/bee.glb",
  "hdri": "",
  "options": { "rotateEnabled": true },
  "keyframes": [
    {
      "progress": 0.25,
      "box": { "x": 80, "y": 600, "width": 480, "height": 360, "opacity": 1, "rotate": 0 },
      "camera": { "position": { "x": 0, "y": 1.2, "z": 4 }, "target": { "x": 0, "y": 0.8, "z": 0 } },
      "meshes": {
        "0:Scene/Body": {
          "position": { "x": 0, "y": 0, "z": 0 },
          "metalness": 0,
          "roughness": 0.6,
          "color": "#ffcc00",
          "link": "https://site.com/urun",
          "newTab": true
        }
      },
      "lighting": "studio",
      "animation": { "enabled": true, "index": 0, "speed": 1, "loop": true, "time": 0 }
    }
  ]
}
```

| Alan                    | Anlamı                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `version`               | Biçim sürümü, şu an `2`.                                                                             |
| `id`                    | `mount()`'a verilen öğe kimliği. Okurken sayfadaki `id` geçerlidir.                                  |
| `model`                 | Model adresi (`.glb` / `.gltf` / `.obj`). Yüklenen model için `uploadModel`'in döndürdüğü adres.     |
| `hdri`                  | Ortam ışığı (`.hdr`) adresi, `""` = yerleşik ışık.                                                   |
| `options.rotateEnabled` | Ziyaretçi modeli sürükleyerek döndürebilir mi.                                                       |
| `keyframes`             | Animasyon: kaydırma konumuna göre sıralı anahtar kareler.                                            |
| `progress`              | Kaydırma konumu: `0` sayfanın başı, `1` sonu (piksel değil; sayfa uzunluğu değişse de çalışır).      |
| `box`                   | Kutunun sayfa koordinatlarındaki yeri ve boyutu (px), `rotate` derece, `opacity` 0–1.                |
| `camera`                | Kamera konumu ve baktığı nokta.                                                                      |
| `meshes`                | Parça başına durum. Anahtar, modelin içindeki parçanın kalıcı adıdır (`sıra:yol`).                   |
| `meshes.*.link`         | Parçaya tıklanınca açılacak adres. Sadece `http(s)`, `mailto:`, `tel:` ve göreli linkler kullanılır. |
| `lighting`              | Işık profili: `studio`, `outdoor`, `dramatic`, `warm`, `cool`.                                       |
| `animation`             | Modelin animasyon klibi (bu noktadan sonraki bölüm için); model animasyonsuzsa `null`.               |

Aradaki konumlar iki anahtar kare arasında yumuşakça hesaplanır.

## Güvenlik ve doğrulama

Geri verilen veri güvenilmeyen girdi gibi okunur: bozuk anahtar kareler atlanır, değerler sınırlara çekilir,
`javascript:` gibi tehlikeli linkler silinir. Yine de veriyi kaydeden uç noktanızı sadece yetkili kişilerin
(editörü kullananların) çağırabildiğinden emin olun; bu kısım sizin sunucunuzdadır.

## Eski veriler

Okurken otomatik çevrilir:

- Sürüm 1 sahne belgesi: `{ "version": 1, "options": {…}, "keyframes": […] }` (model adresi yoktur).
- Eski PHP satırı: `{ "bls_id", "site_no", "baslik", "selected", "points", "path", "hdriPath" }`.

Toplu çevirmek için: `toSceneData(parseSceneData(eskiVeri, id))` (ikisi de dışa açıktır).
