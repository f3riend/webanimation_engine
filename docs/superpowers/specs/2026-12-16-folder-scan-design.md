# Klasör taraması ve SpecularGlossiness desteği — kısa tasarım

## Neden

Kullanıcı bir model klasörü seçtiğinde (ör. Sketchfab indirmesi: `bee/source/model.glb`, `bee/textures/*.png`)
içinde gerçekten bir 3D model, doku ve animasyon olup olmadığını görmek istiyor; `tree -L 4` gibi.
Ayrıca `flying-bee` örneği beyaz görünüyor: malzemeleri three.js r147'de kaldırılan
`KHR_materials_pbrSpecularGlossiness` biçiminde, dokular `.glb` içinde olduğu halde kullanılmıyor.

## Hedefler

- Klasör (veya .zip) seçilince / bırakılınca **her zaman** bir özet penceresi: ağaç görünümü (en fazla 4 seviye),
  bulunan modeller, her modelin animasyonları, doku sayısı (gömülü / dış dosya / eksik), desteklenmeyen dosyalar.
- Birden fazla model varsa pencerede **hangisinin yükleneceği seçilir**.
- Tek tek dosya seçiminde / bırakmada pencere **sadece sorun varsa** çıkar: birden fazla model, desteklenen model
  yok ama desteklenmeyen var (.fbx, .blend…), ya da hiç model yok.
- SpecularGlossiness malzemeli modeller dokularıyla görünür (yükleme, link ve eski kayıtlar).

## Hedef olmayanlar

- FBX / Blend / USDZ vb. desteği (sadece "desteklenmiyor, .glb olarak dışa aktarın" uyarısı).
- Önizleme küçük resmi, ağacı düzenleme.
- Eksik dosya isteme akışını değiştirmek (mevcut "Klasörü seç" sorusu aynen kalır).

## Yaklaşım

Tek mantıklı yol: modeli three.js ile yüklemeden **dosya başlıklarını okuyarak** taramak. glb'nin JSON parçası,
.gltf JSON'u ve .obj içindeki `mtllib` / .mtl içindeki `map_*` satırları yeterli: animasyon adları, görseller,
dış referanslar buradan çıkar. Modeli three.js ile yükleyip incelemek 24 MB'lık bir dosya için yavaş ve işi iki kez
yapar; sadece dosya ağacı göstermek ise "animasyon var mı" sorusunu cevaplamaz.

SpecularGlossiness için GLTFLoader'a küçük bir eklenti: `diffuseTexture/diffuseFactor` → renk dokusu/rengi,
`glossinessFactor` → `roughness = 1 - glossiness`, metalness 0, normal/occlusion olduğu gibi. Yaklaşık bir
dönüşüm (specular-glossiness dokusu piksel düzeyinde çevrilmez), ama model renkli ve dokulu görünür.

## Tasarım

- `src/editor/folderScan.ts`: saf fonksiyon `scanEntries(entries) → ScanReport` (ağaç, modeller, uyarılar).
  4 seviyeden derin dosyalar yok sayılır ve "N dosya daha derinde, atlandı" olarak raporlanır.
- `packModel(files, { main })`: seçilen modelin yolu verilebilir; verilmezse bugünkü "en sığ" seçim.
- `ui/`: `ScanDialog` — ağaç (monospace, `├─ └─`), model seçimi (radio), uyarılar, "Yükle" / "Vazgeç".
  Desteklenen model yoksa "Yükle" kapalı. Store'a `askScan(report) → Promise<string | null>`.
- `controller.uploadModel(files, { fromFolder })`: klasör düğmesi, bırakılan klasör ve .zip `fromFolder: true`.
- `runtime/loaders.ts`: SpecularGlossiness eklentisi (viewer paketine birkaç yüz bayt).
- i18n: tr + en metinleri.

Örnek pencere:

```
flying-bee/
├─ source/
│  └─ Flying bee.glb   ✓ model · 3 animasyon (hover, idle, take_off_and_land) · 4 gömülü doku
└─ textures/           5 görsel (modelin içinde zaten var, kullanılmayacak)
                                             [Vazgeç] [Yükle]
```

## Testler

- Birim: `scanEntries` (iç içe klasör, birden fazla model, desteklenmeyen dosya, derinlik sınırı, gömülü/dış/eksik doku).
- E2E: klasör seçince özet çıkar ve yüklenir; iki modelli klasörde ikincisi seçilip yüklenir; tek .glb dosya seçiminde
  pencere çıkmaz; SpecularGlossiness'li model renk dokusuyla yüklenir.

## Yapanın kararına kalanlar

Ağacın görsel ayrıntıları, uyarı metinlerinin tam ifadesi, rapordaki dosya sıralaması.
