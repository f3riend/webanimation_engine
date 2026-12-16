# FBX yükleme ve doku küçültme — kısa tasarım

## Neden

Sketchfab gibi kaynaklardan inen "source" klasörlerinde en sık `.fbx` var ve bugün yüklenemiyor. Ayrıca
indirilen modellerin dokuları çok büyük (flying-bee: 24 MB, 4 MB'lık PNG'ler): sitenin açılışı yavaşlıyor,
CDN ile kullanımda bu doğrudan ziyaretçiye yansıyor.

## Hedefler

- `.fbx` (ikili ve ASCII, 7.x) yükleme ve klasör özetinde normal model olarak görünme: animasyonlar korunur,
  gömülü dokular ve klasördeki dış dokular kullanılır; eksik dokular mevcut "Klasörü seç" akışıyla istenir.
- Dokular toplamda 4 MB'ı ya da bir doku 2048 px'i aşarsa sorulur; "Küçült (önerilen)" → en fazla 2048 px,
  WebP (`EXT_texture_webp`), şeffaflık korunur. "Olduğu gibi kullan" → değişiklik yok.

## Hedef olmayanlar

- FBX linkleri (viewer paketi büyümesin; sonra editörde çevrilerek eklenebilir).
- KTX2 / Basis'e sıkıştırma; meshopt ile sıkıştırılmış GLB'lerde doku küçültme (atlanır).

## Yaklaşım

- FBX: three'nin FBXLoader'ı (sadece editörde, gerektiğinde inen parça) → Phong/Lambert malzemeler
  MeshStandardMaterial'a çevrilir → mevcut GLTFExporter yolu ile `.glb`. Dokular LoadingManager'ın URL
  değiştiricisi ile seçilen dosyalardan (blob URL) verilir; bulunamayan doku 1×1 beyaz piksel olur ve
  `missing` listesine girer (OBJ ile aynı davranış).
- Doku küçültme GLB üzerinde doğrudan çalışır: her gömülü görsel `createImageBitmap` ile (gerekirse
  küçültülerek) çözülür, canvas ile WebP'ye kodlanır, sadece küçülürse ya da boyutu indiyse değiştirilir;
  BIN parçası yeniden kurulur. Tarayıcı WebP kodlayamıyorsa (eski Safari) sadece boyut küçültülür, biçim aynı
  kalır. Ağır model sadeleştirmesinden sonra çalışır (o adım GLB'yi yeniden dışa aktarır).

## Testler

Elle yazılmış CC0 ASCII FBX (`test-assets/models/quad-fbx`: dokulu kare + 1 sn animasyon). Birim: FBX
özet bilgisi, BIN'in yeniden kurulması (sahte kodlayıcı ile), eşik kararları, PNG/JPEG boyut okuma. E2E: FBX
klasörü yüklenir ve animasyon gelir; büyük dokulu model için soru çıkar, küçültülen GLB `EXT_texture_webp`
kullanır ve yüklenir.
