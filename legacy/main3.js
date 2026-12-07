// ============================================================
// IMPORTS
// ============================================================
import * as THREE from "https://cdn.skypack.dev/three@0.135.0/build/three.module.js";
import { OrbitControls }    from "https://cdn.skypack.dev/three@0.135.0/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "https://cdn.skypack.dev/three@0.135.0/examples/jsm/controls/TransformControls.js";
import { GLTFLoader }       from "https://cdn.skypack.dev/three@0.135.0/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader }        from "https://cdn.skypack.dev/three@0.135.0/examples/jsm/loaders/OBJLoader.js";
import { RGBELoader }       from "https://cdn.skypack.dev/three@0.135.0/examples/jsm/loaders/RGBELoader.js";
import { MTLLoader }        from "https://cdn.skypack.dev/three@0.135.0/examples/jsm/loaders/MTLLoader.js";
import dat                  from "https://cdn.jsdelivr.net/npm/dat.gui@0.7.9/+esm";

// ============================================================
// GSAP SETUP
// ============================================================
gsap.registerPlugin(ScrollTrigger, ScrollSmoother);

const smoother = ScrollSmoother.create({
  wrapper: "#smooth-wrapper",
  content: "#smooth-content",
  effects: true,
  normalizeScroll: true,
});

// ============================================================
// STORAGE ADAPTERS
// ============================================================

/**
 * LocalStorageAdapter — default, zero-dependency persistence.
 * Stores each element's data in localStorage keyed as "AllInOne3d_<id>".
 */
class LocalStorageAdapter {
  #prefix = "AllInOne3d_";
  #key(id) { return `${this.#prefix}${id}`; }

  async create(data) {
    const key = this.#key(data.bls_id);
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ ...data, points: data.points ?? [] }));
    }
    return this.load(data.bls_id);
  }

  async load(id) {
    const raw = localStorage.getItem(this.#key(id));
    // Kayıt yoksa hata fırlatma — boş default döndür.
    // Yoksa loadData().then() hiç çalışmaz, butonlar bağlanmaz.
    if (!raw) {
      return {
        bls_id:   id,
        site_no:  "1",
        baslik:   null,
        selected: false,
        points:   [],
        path:     "",
        hdriPath: "",
      };
    }
    return JSON.parse(raw);
  }

  async update(data) {
    localStorage.setItem(this.#key(data.bls_id), JSON.stringify(data));
    return data;
  }

  delete(id) { localStorage.removeItem(this.#key(id)); }
}

/**
 * FetchAdapter — drop-in for a REST/PHP backend.
 *
 * Usage:
 *   const el = new AllInOne3d("id", "no", "./model.gltf", "./env.hdr",
 *                              null, false,
 *                              { adapter: new FetchAdapter("database3d.php") });
 *
 * Expects the same JSON contract the original PHP backend used.
 */
class FetchAdapter {
  constructor(url, options = {}) {
    this.url = url;
    this.headers = { "Content-Type": "application/json", ...options.headers };
  }

  async _post(body) {
    const res = await fetch(this.url, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`FetchAdapter: ${res.status} ${res.statusText}`);
    const data = await res.json();
    // Support both single-object and legacy array responses
    return Array.isArray(data) ? data[0] : data;
  }

  create(data) {
    return this._post({ action: "add", ...data, points: JSON.stringify(data.points ?? []) });
  }
  load(id) {
    return this._post({ action: "cell", bls_id: id });
  }
  update(data) {
    return this._post({ action: "update", ...data, points: JSON.stringify(data.points ?? []) });
  }
}

// ============================================================
// MATH UTILITIES
// ============================================================
let pageHeight    = document.documentElement.scrollHeight - window.innerHeight;
let scrollPertence = 0;

// Keep pageHeight in sync when layout changes
window.addEventListener("resize", () => {
  pageHeight = document.documentElement.scrollHeight - window.innerHeight;
  slider.style.width = pageHeight + "px";
  slider.max = `${pageHeight}`;
  points.style.width = pageHeight + "px";
});

function convertPercentageToPixel(percentage) {
  if (pageHeight === 0) return 0;
  return ((percentage / 100) * pageHeight).toFixed(3);
}

function convertPixelToPercentage(pixelValue) {
  if (pageHeight === 0) return 0;
  return ((pixelValue / pageHeight) * 100).toFixed(3);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// ============================================================
// SCROLL ELEMENT
// ============================================================
function createScrollElement() {
  const slideElement = document.createElement("span");
  slideElement.classList.add("slideElement");
  document.body.appendChild(slideElement);

  gsap.fromTo(
    slideElement,
    { x: 0, y: 0 },
    {
      x: 600,
      y: 600,
      scrollTrigger: {
        scrub: 1,
        start: "0% top",
        end: "100% bottom",
        markers: false,
        onUpdate: ({ progress }) => {
          scrollPertence = convertPercentageToPixel((progress * 100).toFixed(3));
          slider.value = scrollPertence;
          timeline.scrollLeft = scrollPertence - window.innerHeight;
        },
      },
    }
  );
}

// ============================================================
// DOM ELEMENT REFERENCES
// ============================================================
const slider   = document.querySelector("#slider");
slider.style.width = pageHeight + "px";
slider.max = `${pageHeight}`;

const points   = document.querySelector("#points");
points.style.width = pageHeight + "px";

const timeline = document.querySelector("#timeline");
const layers   = document.querySelector(".layers");

function slide() {
  window.scrollTo(0, slider.value);
}

// Init scroll element once
createScrollElement();

$("#slider").on("input", slide);

// ============================================================
// ALLINONE3D CLASS
// ============================================================

class AllInOne3d {
  // Internal debug logger — enable with options.debug = true
  _log(...args) { if (this.debug) console.log("[AllInOne3d]", ...args); }

  constructor(id, no, path, hdriPath, texturePath, isNew = true, options = {}) {
    this.id = id;
    this.no = no;

    // Storage adapter (swappable — localStorage by default)
    this.adapter = options.adapter ?? new LocalStorageAdapter();
    // Enable verbose logging: new AllInOne3d(..., { debug: true })
    this.debug = options.debug ?? false;

    this.title = null;
    this.selected = false;
    this.points = [];
    this.response = null;
    this.sameIndex = 0;
    this.fileUrl = new URL(path, import.meta.url);
    this.hdriPath = new URL(hdriPath, import.meta.url);
    this.width = 100;
    this.height = 100;

    this.orginalPath = path;
    this.orginalHDRI = hdriPath;

    this.rightClickRotationEnabled = true;
    this.developmentMode = true;

    this.models = [
      { name: "Gözlük", path: "./ey-glasses.gltf" },
      { name: "Kafe", path: "./free_isometric_cafe/scene.gltf" },
      {
        name: "Bilim-Kurgu Kiti",
        path: "./modular_sci-fi_kit_for_ue5_free.glb",
      },
      { name: "Porsche 911", path: "./free_porsche_911_carrera_4s.glb" },
      { name: "Canavar Paketi", path: "./ultimate_monsters_pack.glb" },
      {
        name: "Starbucks Gözlüğü",
        path: "./Ey starbucks/glasses-gok-1_obj.obj",
      },
      {
        name: "Düşük Poli Şehir",
        path: "./3dexport_lowpolycity_1606225581/Lowpoly_City_Pack.obj",
      },
      { name: "Papyon", path: "./papyon_obj/papyon_obj.obj" },
      { name: "NB574", path: "./nb574/nb574.obj" },
      { name: "Bee", path: "./flying-bee/source/Flying bee.glb" },
    ];

    // HDRI listesi tanımı
    this.hdris = [
      { name: "Mutfak Pierre", path: "./MR_INT-003_Kitchen_Pierre.hdr" },
      { name: "Gökyüzü", path: "./753-hdri-skies-com.hdr" },
    ];

    this.firstPointAnimation = {
      enabled: false,
      index: 0,
      speed: 1.0,
      loop: true,
    };
    this.isFirstPoint = true;

    this.mixer = null; // AnimationMixer nesnesi
    this.animations = []; // Animasyon clip'leri
    this.animationActions = []; // Animasyon aksiyonları
    this.animationNames = []; // Animasyon isimleri
    this.hasAnimations = false; // Animasyon var mı
    this.currentAnimationIndex = -1; // Şu an oynayan animasyon indeksi
    this.lastTime = 0;

    // Constructor iÃ§inde Ä±ÅŸÄ±klandÄ±rma ayarlarÄ± tanÄ±mlamalarÄ±
    this.lightingPresets = {
      studio: {
        ambient: { color: 0xffffff, intensity: 0.5 },
        main: { color: 0xffffff, intensity: 1.0, position: [10, 10, 10] },
        fill: { color: 0x9090ff, intensity: 0.6, position: [-10, 5, -10] },
        rim: { color: 0xffffdc, intensity: 0.8, position: [0, 10, -15] },
      },
      outdoor: {
        ambient: { color: 0xb9d5ff, intensity: 0.8 },
        main: { color: 0xffffeb, intensity: 1.5, position: [50, 50, 10] },
        fill: { color: 0xffffdc, intensity: 0.5, position: [-10, 5, -10] },
        rim: { color: 0xffffaa, intensity: 0.3, position: [0, -10, -15] },
      },
      dramatic: {
        ambient: { color: 0x333344, intensity: 0.3 },
        main: { color: 0xffffff, intensity: 1.8, position: [5, 8, 10] },
        fill: { color: 0x4466ff, intensity: 0.6, position: [-10, 3, -8] },
        rim: { color: 0xff5555, intensity: 0.7, position: [0, 5, -15] },
      },
      warm: {
        ambient: { color: 0xffeecc, intensity: 0.7 },
        main: { color: 0xffaa55, intensity: 1.2, position: [10, 10, 10] },
        fill: { color: 0xff9977, intensity: 0.5, position: [-10, 5, -10] },
        rim: { color: 0xffff99, intensity: 0.6, position: [0, 10, -15] },
      },
      cool: {
        ambient: { color: 0xccddff, intensity: 0.7 },
        main: { color: 0x77aaff, intensity: 1.2, position: [10, 10, 10] },
        fill: { color: 0x8899ff, intensity: 0.5, position: [-10, 5, -10] },
        rim: { color: 0xaaccff, intensity: 0.5, position: [0, 10, -15] },
      },
    };

    // Aktif Ä±ÅŸÄ±klandÄ±rma ayarÄ±
    this.currentLightingPreset = "studio";

    // IÅŸÄ±k objeleri
    this.lights = {
      ambient: null,
      main: null,
      fill: null,
      rim: null,
      hemisphere: null,
    };

    if (isNew) {
      this.adapter.create({
        bls_id:   `${this.id}`,
        site_no:  `${this.no}`,
        baslik:   this.title,
        selected: `${this.selected}`,
        points:   this.points,
        path:     `${path}`,
        hdriPath: `${hdriPath}`,
      });
    }

    this.loadData().then(() => {
      this.element = document.createElement("div");
      this.element.id = this.id;
      this.element.title = `${this.id}`;
      this.element.classList.add("draggable");
      $("#smooth-content").append(this.element);

      this.layer = document.createElement("span");
      this.layer.contentEditable = false;
      this.layer.spellcheck = false;
      this.layer.innerText = `Element ${this.id}`;
      this.layer.id = `layer${this.id}`;
      this.layer.title = `${this.id}`;
      $(".layers").append(this.layer);

      $(".layers span").removeClass("selected");
      $(".draggable").removeClass("selected");
      $(`#layer${this.id}`).addClass("selected");
      $(`#${this.id}`).addClass("selected");

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
        precision: "highp",
      });
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.physicallyCorrectLights = true;
      this.element.appendChild(this.renderer.domElement);

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(
        45,
        this.width / this.height,
        0.1,
        5000 // 1000 yerine daha bÃ¼yÃ¼k bir deÄŸer kullanÄ±n
      );
      this.camera.position.set(0, 0, 5);

      this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
      this.orbit.update(); // Update orbit controls

      this.raycaster = new THREE.Raycaster();
      this.mouse = new THREE.Vector2();

      if (this.selected) {
        this.createGSAP();
      }

      if (this.hasAnimations) {
        this.initializePointAnimationData();
      }

      this.setupLighting(this.currentLightingPreset); // Işıklandırmayı kur
      if (this.hasAnimations && this.animationNames.length > 0) {
        // Varsayılan olarak ilk animasyonu başlat
        this.playAnimation(0, 1.0);

        // İlk durumda animasyon parametrelerini ayarla
        this.guiParams.animationEnabled = true;
        this.guiParams.currentAnimation = 0;

        // GUI'yi güncelle
        this.updateGUIControllers();
      }

      this.ambientLight = new THREE.AmbientLight(0xededed, 0.8);
      this.scene.add(this.ambientLight);

      this.directionalLight = new THREE.DirectionalLight(0xffffff, 1);
      this.directionalLight.position.set(10, 11, 7);
      this.scene.add(this.directionalLight);

      this.modelTransform = new TransformControls(
        this.camera,
        this.renderer.domElement
      );
      this.modelTransform.addEventListener("dragging-changed", (event) => {
        this.orbit.enabled = !event.value; // OrbitControls devre dÄ±ÅŸÄ± bÄ±rakma/aÃ§ma
        if (event.value == false) {
        }
      });

      this.assetLoader = this.fileUrl.href.endsWith(".obj")
        ? new OBJLoader()
        : new GLTFLoader();
      this.model = null;

      this.loadHDRIONCE(); // Load HDRI environment map (but not as background)
      this.loadHDRI(); // Load HDRI environment map (but not as background)

      this.listContainer = document.createElement("ul");

      $(this.listContainer)
        .addClass("dlayers") // jQuery ile sınıf ekleme
        .css({
          position: "fixed",
          zIndex: 10,
          display: "none",
        });

      document.body.appendChild(this.listContainer);

      window.addEventListener("resize", this.onWindowResize.bind(this));
      window.addEventListener("keydown", this.onKeyDown.bind(this));

      this.renderer.domElement.addEventListener("mousemove", (event) =>
        this.onMouseMove(event)
      );
      this.renderer.domElement.addEventListener("click", (event) =>
        this.onRaycasterClick(event)
      );

      this.lock = true;

      $(this.layer).on("click", (e) => this.layerClick(e));
      $(this.element).on("click", (e) => this.elementClick(e));

      if (this.lock && this.developmentMode) {
        this.orbit.enabled = false;
        $(this.element).draggable({
          start: (e) => this.dragStart(e),
          drag: (event, ui) => {
            var scrollTop = $(window).scrollTop(); // Sayfa kaydÄ±rma miktarÄ±nÄ± al
            ui.position.top += scrollTop; // YÃ¼kseklik deÄŸerine kaydÄ±rma ekle
            this.getSelectedInformation();
          },
          stop: (e) => this.dragEnd(e),
        });
        $(this.element).resizable({
          resize: () => {
            this.getSelectedInformation();
            this.renderer.setSize(
              this.element.clientWidth,
              this.element.clientHeight
            );
            this.camera.aspect =
              this.element.clientWidth / this.element.clientHeight;
            this.camera.updateProjectionMatrix();
          },
          stop: (e) => {
            this.dragEnd(e);
          },
        });
      }

      if (!this.developmentMode) {
        $(".timeline").css({
          display: "none",
        });
        $(".layers").css({
          display: "none",
        });
        $(".props").css({
          display: "none",
        });
      }

      /**
       * 10. Element çift tıklama olayını düzeltin
       */
      // Çift tıklama olay dinleyicisini değiştirin (yaklaşık 415. satır):
      $(this.element).on("dblclick", () => {
        if (!this.developmentMode) return;

        // Mevcut animasyon durumunu sakla
        let currentAnimIndex = this.currentAnimationIndex;
        let currentAction = null;
        if (
          currentAnimIndex !== -1 &&
          this.animationActions[currentAnimIndex]
        ) {
          currentAction = this.animationActions[currentAnimIndex];
        }

        // Animasyon bilgilerini sakla
        let currentAnimEnabled = false;
        let currentAnimSpeed = 1.0;
        let currentAnimLoop = true;

        // Eğer mevcut bir animasyon varsa bilgilerini al
        if (currentAction) {
          currentAnimEnabled = !currentAction.paused;
          currentAnimSpeed = currentAction.getEffectiveTimeScale();
          currentAnimLoop = currentAction.loop === THREE.LoopRepeat;
        }
        // Eğer GUI parametreleri varsa bilgileri oradan al
        else if (this.guiParams) {
          currentAnimEnabled = this.guiParams.animationEnabled;
          currentAnimSpeed = this.guiParams.animationSpeed || 1.0;
          currentAnimLoop = this.guiParams.loop !== false;
        }

        // Lock durumunu değiştir
        this.lock = !this.lock;

        if (this.lock) {
          // LOCK TRUE - GUI'yi göster, animasyonları durdur
          this.orbit.enabled = false;

          // TRANSFORM CONTROLS'U GİZLE
          if (this.modelTransform) {
            this.modelTransform.detach();
            this.scene.remove(this.modelTransform);
          }

          if (this.model) {
            this.setupGUI();
          }

          // Eğer animasyonlar varsa, animasyon GUI'sini de ekle
          if (this.hasAnimations) {
            this.setupAnimationGUI();
          }

          $(this.element).draggable({
            start: (e) => this.dragStart(e),
            drag: (event, ui) => {
              var scrollTop = $(window).scrollTop();
              ui.position.top += scrollTop;
              this.getSelectedInformation();
            },
            stop: (e) => this.dragEnd(e),
          });

          $(this.element).resizable({
            resize: () => {
              this.getSelectedInformation();
              this.renderer.setSize(
                this.element.clientWidth,
                this.element.clientHeight
              );
              this.camera.aspect =
                this.element.clientWidth / this.element.clientHeight;
              this.camera.updateProjectionMatrix();
            },
            stop: (e) => {
              this.dragEnd(e);
            },
          });

          $(".dlayers").css({
            display: "none",
          });

          smoother.paused(false);

          // NOKTA KONTROLÜ (animasyon başlatmadan)
          let isSamePoint = false;
          if (this.selected) {
            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;
                this.sameIndex = i;

                const updatedPointInfo = this.getSelectedInformation(true);
                if (this.points[i].animation) {
                  updatedPointInfo.animation = this.points[i].animation;
                }

                this.points[i] = updatedPointInfo;
                this.updateData();
                this.createGSAP(true, i);
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();
              let newPoint = this.getSelectedInformation(true);

              if (this.hasAnimations) {
                if (this.gui && this.guiParams) {
                  newPoint.animation = {
                    enabled: this.guiParams.animationEnabled !== false,
                    index: this.guiParams.currentAnimation || 0,
                    speed: 1.0,
                    loop: true,
                    time: currentAction ? currentAction.time : 0,
                  };
                } else {
                  newPoint.animation = {
                    enabled: false, // Varsayılan olarak kapalı
                    index: 0,
                    speed: 1.0,
                    loop: true,
                    time: 0,
                  };
                }
              }

              this.points.splice(insertIndex, 0, newPoint);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP(true, insertIndex);
            }
          }
        } else {
          // LOCK FALSE - GUI'yi gizle, 3D kontrolleri aktive et
          this.orbit.enabled = true;

          // GUI'yi tamamen temizle
          if (this.gui) {
            this.gui.destroy();
            this.gui = null;
          }

          // Yeni GUI parametreleri oluştur
          // Element'in gerçek pozisyonunu ve boyutunu alalım
          const rect = this.element.getBoundingClientRect();

          // Scroll değerlerini ekleyerek tam pozisyonu hesaplayalım
          const scrollX =
            window.pageXOffset || document.documentElement.scrollLeft;
          const scrollY =
            window.pageYOffset || document.documentElement.scrollTop;

          this.guiParams = {
            // Pozisyon ve boyut
            x: rect.left + scrollX, // Scroll offset'i ekleyerek gerçek left değerini al
            y: rect.top + scrollY, // Scroll offset'i ekleyerek gerçek top değerini al
            width: rect.width, // Element'in gerçek genişliği
            height: rect.height, // Element'in gerçek yüksekliği
            angle: parseFloat($("#rotate").val()) || 0,
            opacity:
              parseFloat(window.getComputedStyle(this.element).opacity) || 1,

            // Model seçimi
            model: this.orginalPath,

            // HDRI seçimi
            hdri: this.orginalHDRI,

            // Işıklandırma presetleri
            lightPreset: this.currentLightingPreset,
            showHelpers: false,

            // Animasyon değerleri
            animationEnabled: currentAnimEnabled,
            currentAnimation: currentAnimIndex,
            animationSpeed: currentAnimSpeed,
            loop: currentAnimLoop,
          };

          console.log(
            "Düzenleme moduna geçildi, animasyon değerleri:",
            this.guiParams.animationEnabled,
            this.guiParams.currentAnimation,
            this.guiParams.animationSpeed,
            this.guiParams.loop
          );

          // Yeni GUI'yi oluştur
          this.setupGUI();

          $(this.element).draggable("destroy");
          $(this.element).resizable("destroy");

          smoother.paused(true);

          $(".dlayers").css({
            display: "block",
          });

          // TRANSFORM CONTROLS'U GÖSTER
          const firstLi = $(".dlayers li").eq(0);
          if (firstLi.length > 0) {
            const meshId = parseInt(firstLi.data("id"));

            let selectedMesh = null;
            this.model.traverse((child) => {
              if (child.isMesh && child.id === meshId) {
                selectedMesh = child;
              }
            });

            if (selectedMesh && this.modelTransform) {
              this.modelTransform.attach(selectedMesh);
              this.scene.add(this.modelTransform);
              firstLi.addClass("actived");
            }
          }

          $(".dlayers li").eq(0).click();
        }
      });

      // Modeli döndürmek için gerekli değişkenler
      let isRotatingModel = false;
      let previousMouseX = 0;
      let previousMouseY = 0;
      let modelRotationSpeed = 0.01;
      let originalOrbitEnabled = false;
      let originalModelRotation = null;

      // rightClickRotationEnabled durumunu kontrol et
      let rotationEnabled =
        this.points.length > 0
          ? this.points[0].rightClickRotationEnabled
          : this.rightClickRotationEnabled;

      // OrbitControls ayarları - rightClickRotationEnabled ve developmentMode'a göre
      if (!rotationEnabled) {
        // rightClickRotationEnabled false ise orbit controls tamamen kapat
        this.orbit.enabled = false;
        console.log(
          "rightClickRotationEnabled false - Orbit controls tamamen kapatıldı"
        );
      } else if (!this.developmentMode) {
        // Canlı sitede (developmentMode = false) kaydırma devre dışı ama orbit açık
        this.orbit.enabled = true;
        this.orbit.enablePan = false;
        this._log("Canlı site modu - Pan (kaydırma) devre dışı bırakıldı");
      } else {
        // Geliştirici modunda tüm kontroller açık
        this.orbit.enabled = true;
        this.orbit.enablePan = true;
        this._log("Geliştirici modu - Tüm orbit controls etkin");
      }

      // Sağ tıklama ile döndürme
      $(this.element).on("contextmenu", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        // developmentMode false iken de sağ tık menüsünü engelle
        // (çünkü sağ tık orbit kontrollerini tetiklememeli)
        e.preventDefault();
        return false;
      });

      // Mouse düğmesine basıldığında
      $(this.element).on("mousedown", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        // Döndürme için hangi button'ı kullanacağını belirle
        const rotationButton = this.developmentMode ? 2 : 0; // 2=sağ, 0=sol

        // developmentMode false iken sağ tık ile orbit kontrollerini engelle
        if (!this.developmentMode && e.button === 2) {
          // Sağ tık ile orbit kontrollerini engelle
          e.preventDefault();
          e.stopPropagation();
          return false;
        }

        if (e.button === rotationButton) {
          // Debug için
          this._log("=== DÖNDÜRME BAŞLIYOR ===");
          console.log("developmentMode:", this.developmentMode);
          this._log("button:", e.button);
          this._log("this.lock:", this.lock);
          this._log("rotationEnabled:", rotationEnabled);

          // İşlem başladığında flag'i ayarla
          isRotatingModel = true;

          // Mouse başlangıç pozisyonunu kaydet
          previousMouseX = e.clientX;
          previousMouseY = e.clientY;

          // Orijinal orbit durumunu kaydet
          originalOrbitEnabled = this.orbit.enabled;
          console.log("Orijinal orbit enabled durumu:", originalOrbitEnabled);

          // Orbit'i tamamen devre dışı bırak (döndürme sırasında)
          this.orbit.enabled = false;
          console.log("Orbit disabled yapıldı");

          // Orijinal model rotasyonunu kaydet
          if (this.model) {
            originalModelRotation = {
              x: this.model.rotation.x,
              y: this.model.rotation.y,
              z: this.model.rotation.z,
            };
            console.log(
              "Orijinal model rotasyonu kaydedildi:",
              originalModelRotation
            );
          }

          // Ön izleme UI değişikliklerini uygula
          $(this.element).addClass("rotating-preview");

          // Sayfa kaydırmayı engelle
          e.preventDefault();
        }
      });

      // Mouse hareket ettiğinde
      $(document).on("mousemove", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        if (!isRotatingModel) return;

        // Mouse hareketi miktarını hesapla - SADECE YATAY (X) DEĞİŞİMİ AL
        const deltaX = e.clientX - previousMouseX;
        // Dikey hareket tamamen göz ardı edilir (deltaY hesaplanmıyor bile)

        // Modeli SADECE Y EKSENİ etrafında döndür (yatay döndürme)
        if (this.model) {
          this.model.rotation.y += deltaX * modelRotationSpeed;
          // X ve Z eksenleri hiç değiştirilmiyor
        }

        // Sadece X pozisyonunu güncelle (Y pozisyonu değil)
        previousMouseX = e.clientX;
        previousMouseY = e.clientY; // Kullanılmıyor ama güncelleyelim

        // Sayfa kaydırmayı engelle
        e.preventDefault();
      });

      // Mouse düğmesi bırakıldığında
      $(document).on("mouseup", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        // Sadece döndürme işlemi için işlem sonlandır
        if (isRotatingModel) {
          this._log("=== DÖNDÜRME BİTİYOR ===");
          console.log("developmentMode:", this.developmentMode);
          console.log(
            "Mevcut model rotation:",
            this.model ? this.model.rotation : "model yok"
          );
          console.log("Hedef rotation:", originalModelRotation);

          // Döndürme işlemini sonlandır
          isRotatingModel = false;

          // Orbit kontrollerini orijinal durumuna geri getir
          this.orbit.enabled = originalOrbitEnabled;
          console.log("Orbit enabled geri yüklendi:", originalOrbitEnabled);

          // Her iki durumda da modeli orijinal rotasyonuna geri getir
          if (this.model && originalModelRotation) {
            console.log("Model geri döndürme animasyonu başlıyor...");

            // Başlangıç değerlerini sakla
            const startRotation = {
              x: this.model.rotation.x,
              y: this.model.rotation.y,
              z: this.model.rotation.z,
            };

            console.log("Başlangıç rotasyonu:", startRotation);
            console.log("Hedef rotasyonu:", originalModelRotation);

            const targetRotation = originalModelRotation;
            const duration = 500; // 0.5 saniye
            const startTime = Date.now();

            const animateRotation = () => {
              const elapsed = Date.now() - startTime;
              const progress = Math.min(elapsed / duration, 1);

              // Easing function (power2.out)
              const easedProgress = 1 - Math.pow(1 - progress, 2);

              // Linear interpolation
              this.model.rotation.x =
                startRotation.x +
                (targetRotation.x - startRotation.x) * easedProgress;
              this.model.rotation.y =
                startRotation.y +
                (targetRotation.y - startRotation.y) * easedProgress;
              this.model.rotation.z =
                startRotation.z +
                (targetRotation.z - startRotation.z) * easedProgress;

              if (progress < 1) {
                requestAnimationFrame(animateRotation);
              } else {
                console.log("=== MODEL GERİ DÖNDÜRME TAMAMLANDI ===");
                console.log("Final rotation:", this.model.rotation);
              }
            };

            animateRotation();
          } else {
            console.log("HATA: Model veya originalModelRotation bulunamadı");
            console.log("this.model:", this.model);
            console.log("originalModelRotation:", originalModelRotation);
          }

          // Ön izleme UI değişikliklerini kaldır
          $(this.element).removeClass("rotating-preview");
        }
      });

      // Dokunmatik cihazlar için sadece yatay döndürme desteği
      let touchStartX = 0;

      $(this.element).on("touchstart", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        // Tek parmak dokunuşu için kontrol
        if (e.originalEvent.touches.length === 1) {
          // İşlem başladığında flag'i ayarla
          isRotatingModel = true;

          // Başlangıç X pozisyonunu kaydet
          const touch = e.originalEvent.touches[0];
          touchStartX = touch.clientX;

          // Orijinal orbit durumunu kaydet ve etkinleştir
          originalOrbitEnabled = this.orbit.enabled;
          this.orbit.enabled = true;

          // Orijinal model rotasyonunu kaydet
          if (this.model) {
            originalModelRotation = {
              x: this.model.rotation.x,
              y: this.model.rotation.y,
              z: this.model.rotation.z,
            };
          }

          // Ön izleme UI değişikliklerini uygula
          $(this.element).addClass("rotating-preview");

          // Sayfa kaydırmayı engelle - normalde bunu etkinleştirmek gerekir ama
          // sayfa kaydırma işlevselliğini bozmamak için isteğe bağlı olarak yorumlanabilir
          // e.preventDefault();
        }
      });

      $(document).on("touchmove", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        if (!isRotatingModel) return;

        // Tek parmak kontrolü
        if (e.originalEvent.touches.length === 1) {
          const touch = e.originalEvent.touches[0];

          // Sadece X ekseni (yatay) değişimini hesapla
          const deltaX = touch.clientX - touchStartX;
          // Dikey hareket (deltaY) tamamen göz ardı edilir

          // Modeli sadece Y ekseni etrafında döndür (yatay döndürme)
          if (this.model) {
            this.model.rotation.y += deltaX * 0.005; // Mobil için daha düşük hız
            // X ve Z rotasyonları hiç değiştirilmiyor
          }

          // Yeni başlangıç X pozisyonunu güncelle
          touchStartX = touch.clientX;
          // Y pozisyonu takip edilmiyor

          // Sayfa kaydırmayı engelle - normalde bunu etkinleştirmek gerekir ama
          // sayfa kaydırma işlevselliğini bozmamak için isteğe bağlı olarak yorumlanabilir
          // e.preventDefault();
        }
      });

      $(document).on("touchend", (e) => {
        // this.lock kontrol et - eğer false ise işlem yapma
        if (!this.lock) return;

        // Sağ tık döndürme devre dışıysa işlem yapma
        let rotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;

        if (!rotationEnabled) return;

        // Döndürme işlemi sona erdiğinde
        if (isRotatingModel) {
          console.log("Touch döndürme bitiyor, geri döndürme başlıyor...");

          // Döndürme işlemini sonlandır
          isRotatingModel = false;

          // Orbit kontrollerini orijinal durumuna geri getir
          this.orbit.enabled = originalOrbitEnabled;

          // Her iki durumda da modeli orijinal rotasyonuna geri getir
          if (this.model && originalModelRotation) {
            console.log("Model geri döndürülüyor...", originalModelRotation);

            // GSAP yerine manuel animasyon kullan
            const startRotation = {
              x: this.model.rotation.x,
              y: this.model.rotation.y,
              z: this.model.rotation.z,
            };

            const targetRotation = originalModelRotation;
            const duration = 500; // 0.5 saniye
            const startTime = Date.now();

            const animateRotation = () => {
              const elapsed = Date.now() - startTime;
              const progress = Math.min(elapsed / duration, 1);

              // Easing function (power2.out)
              const easedProgress = 1 - Math.pow(1 - progress, 2);

              // Linear interpolation
              this.model.rotation.x =
                startRotation.x +
                (targetRotation.x - startRotation.x) * easedProgress;
              this.model.rotation.y =
                startRotation.y +
                (targetRotation.y - startRotation.y) * easedProgress;
              this.model.rotation.z =
                startRotation.z +
                (targetRotation.z - startRotation.z) * easedProgress;

              if (progress < 1) {
                requestAnimationFrame(animateRotation);
              } else {
                console.log("Touch model geri döndürme tamamlandı");
              }
            };

            animateRotation();
          }

          // Ön izleme UI değişikliklerini kaldır
          $(this.element).removeClass("rotating-preview");
        }
      });

      window.addEventListener("scroll", () => {
        // Throttle uygulamadan, her scroll olayında paneli güncelle
        if (this.hasAnimations && this.selected) {
          this.updateAnimationGUIFromCurrentPosition();

          // Ayrıca animasyon kontrolünü de yap
          this.scrollAnimationControl();
        }
      });

      if (this.hasAnimations) {
        // İlk başta animasyonu başlat
        setTimeout(() => {
          this.ensureAnimationIsPlaying();
        }, 500);

        // Periyodik olarak animasyonun çalıştığını kontrol et
        setInterval(() => {
          this.ensureAnimationIsPlaying();
        }, 2000);
      }

      $("#points").on("mousemove", (e) => this.pointMove(e));
      $("#points").on("mouseup", (e) => this.pointUp(e));

      $("#clear").on("click", (e) => this.clear(e));
      $("#addPoint").on("click", (e) => this.add(e));
      $("#removePoint").on("click", (e) => this.removePoint(e));
    });
  }

  updateAnimationGUIFromCurrentPosition() {
    if (!this.hasAnimations || !this.gui || !this.points.length) return;

    // Mevcut scroll pozisyonunu al
    const currentScroll = window.scrollY || document.documentElement.scrollTop;

    // Kendinden önceki (aktif) noktayı bul
    let activePointIndex = -1;

    // Noktaları tersine sırala ve ilk mevcut scroll'dan küçük olanı bul
    for (let i = this.points.length - 1; i >= 0; i--) {
      if (this.points[i].pertence <= currentScroll) {
        activePointIndex = i;
        break;
      }
    }

    // Eğer hiçbir nokta bulunamazsa, ilk noktayı kullan
    if (activePointIndex === -1 && this.points.length > 0) {
      activePointIndex = 0;
    }

    if (activePointIndex !== -1) {
      const activePoint = this.points[activePointIndex];

      // Bu noktanın animasyon ayarlarını GUI'ye yansıt
      if (activePoint.animation) {
        this.guiParams.animationEnabled = activePoint.animation.enabled;
        this.guiParams.currentAnimation = activePoint.animation.index;
        this.guiParams.animationSpeed = activePoint.animation.speed || 1.0;
        this.guiParams.loop = activePoint.animation.loop !== false;

        // GUI kontrollerini güncelle
        this.updateGUIControllers();

        // Animasyon klasörünü açık tut
        if (this.gui.__folders["Animasyonlar"]) {
          this.gui.__folders["Animasyonlar"].open();
          this.gui.__folders["Animasyonlar"].__ul.style.height = "auto";
        }

        // Animasyonu oynat
        if (activePoint.animation.enabled) {
          const animIndex = activePoint.animation.index;
          const animSpeed = activePoint.animation.speed || 1.0;

          // Mevcut animasyon değiştiyse yeni animasyonu başlat
          if (this.currentAnimationIndex !== animIndex) {
            this.playAnimation(animIndex, animSpeed);

            // Döngü ayarını da uygula
            if (this.animationActions[animIndex]) {
              this.animationActions[animIndex].setLoop(
                activePoint.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce
              );
            }

            console.log(
              "Animasyon başlatıldı:",
              animIndex,
              "Hız:",
              animSpeed,
              "Döngü:",
              activePoint.animation.loop
            );
          } else {
            // Aynı animasyon ama hız değişti mi kontrol et
            if (this.animationActions[animIndex]) {
              this.animationActions[animIndex].setEffectiveTimeScale(animSpeed);
            }
          }
        } else {
          // Animasyon devre dışıysa, çalışan animasyonu durdur
          if (this.currentAnimationIndex !== -1) {
            this.stopAnimation(this.currentAnimationIndex);
          }
        }

        console.log(
          "GUI ve animasyon güncellendi, aktif nokta:",
          activePointIndex,
          "pozisyon:",
          currentScroll
        );
      }
    }
  }

  setupGUI() {
    // Eğer lock TRUE ise GUI oluşturma
    if (this.lock) {
      // *** YENİ: GUI kapatılmadan önce değerleri firstPointAnimation'a kaydet ***
      if (this.guiParams && this.points.length === 0 && this.hasAnimations) {
        this.firstPointAnimation.enabled = this.guiParams.animationEnabled;
        this.firstPointAnimation.index = this.guiParams.currentAnimation;
        this.firstPointAnimation.speed = this.guiParams.animationSpeed || 1.0;
        this.firstPointAnimation.loop = this.guiParams.loop;

        console.log(
          "GUI kapatılırken firstPointAnimation güncellendi:",
          this.firstPointAnimation
        );
      }

      if (this.gui) {
        this.gui.domElement.style.display = "none";
      }
      return null;
    }

    // Eğer önceden bir GUI oluşturulmuşsa kaldır
    if (this.gui) {
      try {
        this.gui.destroy();
      } catch (e) {
        console.warn("GUI temizleme hatası:", e);
      }
      this.gui = null;
    }

    // Yeni GUI oluştur - autoPlace: true ile
    try {
      this.gui = new dat.GUI({ width: 300, autoPlace: true });

      // GUI'yi görünür yap
      this.gui.domElement.style.display = "block";

      // Parametreleri başlat
      if (!this.guiParams) {
        this.guiParams = {};
      }

      // Pozisyon ve boyut değerleri
      // Element'in gerçek pozisyonunu ve boyutunu alalım
      const rect = this.element.getBoundingClientRect();

      // Scroll değerlerini ekleyerek tam pozisyonu hesaplayalım
      const scrollX = window.pageXOffset || document.documentElement.scrollLeft;
      const scrollY = window.pageYOffset || document.documentElement.scrollTop;

      // guiParams değerlerini gerçek pozisyon ve boyutlarla güncelle
      this.guiParams.x = rect.left + scrollX; // Scroll offset'i ekleyerek gerçek left değerini al
      this.guiParams.y = rect.top + scrollY; // Scroll offset'i ekleyerek gerçek top değerini al
      this.guiParams.width = rect.width; // Element'in gerçek genişliği
      this.guiParams.height = rect.height; // Element'in gerçek yüksekliği
      this.guiParams.angle = parseFloat($("#rotate").val()) || 0;
      this.guiParams.opacity =
        parseFloat(window.getComputedStyle(this.element).opacity) || 1;

      // Model seçimi
      this.guiParams.model = this.orginalPath;

      // HDRI seçimi
      this.guiParams.hdri = this.orginalHDRI;

      // Işıklandırma presetleri
      this.guiParams.lightPreset = this.currentLightingPreset;
      this.guiParams.showHelpers = false;

      // *** YENİ: Animasyon değerlerini doğru kaynaktan al ***
      if (this.hasAnimations) {
        if (this.points.length === 0) {
          // Nokta yoksa firstPointAnimation'dan al
          this.guiParams.animationEnabled = this.firstPointAnimation.enabled;
          this.guiParams.currentAnimation = this.firstPointAnimation.index;
          this.guiParams.animationSpeed = this.firstPointAnimation.speed;
          this.guiParams.loop = this.firstPointAnimation.loop;

          console.log(
            "GUI açılırken firstPointAnimation'dan değerler alındı:",
            {
              enabled: this.guiParams.animationEnabled,
              index: this.guiParams.currentAnimation,
              speed: this.guiParams.animationSpeed,
              loop: this.guiParams.loop,
            }
          );
        } else {
          // Nokta varsa mevcut scroll pozisyonuna en yakın noktadan al
          const currentScroll =
            window.scrollY || document.documentElement.scrollTop;
          let closestPointIndex = 0;
          let minDistance = Number.MAX_VALUE;

          for (let i = 0; i < this.points.length; i++) {
            const distance = Math.abs(this.points[i].pertence - currentScroll);
            if (distance < minDistance) {
              minDistance = distance;
              closestPointIndex = i;
            }
          }

          const closestPoint = this.points[closestPointIndex];
          if (closestPoint.animation) {
            this.guiParams.animationEnabled = closestPoint.animation.enabled;
            this.guiParams.currentAnimation = closestPoint.animation.index;
            this.guiParams.animationSpeed = closestPoint.animation.speed;
            this.guiParams.loop = closestPoint.animation.loop;
          } else {
            // Nokta animasyon verisi yoksa varsayılan değerler
            this.guiParams.animationEnabled = false;
            this.guiParams.currentAnimation = 0;
            this.guiParams.animationSpeed = 1.0;
            this.guiParams.loop = true;
          }
        }
      }

      // Seçilen nesnenin materyali için parametreler ayarla
      let selectedObject = null;

      // Önce transform kontrol üzerindeki nesneyi kontrol et
      if (this.modelTransform && this.modelTransform.object) {
        selectedObject = this.modelTransform.object;
      }

      // Eğer transform kontrolünde bir nesne yoksa, aktif listedeki nesneyi bul
      if (!selectedObject && this.model) {
        const activeLi = $("ul li.actived");
        if (activeLi.length > 0) {
          const selectedId = parseInt(activeLi.data("id"));
          this.model.traverse((child) => {
            if (child.isMesh && child.id === selectedId) {
              selectedObject = child;
            }
          });
        }
      }

      // Materyal parametrelerini başlat
      if (selectedObject && selectedObject.material) {
        const material = Array.isArray(selectedObject.material)
          ? selectedObject.material[0]
          : selectedObject.material;

        // Bu değerleri guiParams'a ekle
        this.guiParams.metalness =
          material.metalness !== undefined ? material.metalness : 0.5;
        this.guiParams.roughness =
          material.roughness !== undefined ? material.roughness : 0.5;
        this.guiParams.color = material.color
          ? "#" + material.color.getHexString()
          : "#ffffff";
        this.guiParams.link = selectedObject.userData.link || "";
        this.guiParams.newTab = selectedObject.userData.newTab || false;
      } else {
        // Varsayılan materyal değerleri
        this.guiParams.metalness = 0.5;
        this.guiParams.roughness = 0.5;
        this.guiParams.color = "#ffffff";
        this.guiParams.link = "";
        this.guiParams.newTab = false;
      }

      // Opsiyonlar için parametre ekle (eğer yoksa)
      if (this.guiParams.customOption === undefined) {
        this.guiParams.customOption = false;
      }

      // GUI Klasörleri oluştur
      const positionFolder = this.gui.addFolder("Pozisyon & Boyut");
      const materialFolder = this.gui.addFolder("Materyal");
      const lightingFolder = this.gui.addFolder("Işıklandırma");
      const linksFolder = this.gui.addFolder("Bağlantılar");
      const optionsFolder = this.gui.addFolder("Opsiyonlar");

      // X kontrolü - değişiklikleri sadece blur'da kaydet
      positionFolder
        .add(this.guiParams, "x")
        .onChange((value) => {
          // İlk olarak numerik bir değer olmasını sağla
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 0;

          // Değeri GUI'de güncelle
          this.guiParams.x = parsedValue;

          // Elementi güncelle - sadece görsel değişim
          if ($(this.element).hasClass("selected")) {
            this.element.style.left = parsedValue + "px";
          }
        })
        .onFinishChange((value) => {
          // Blur olduğunda değişiklikleri kaydet
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 0;

          // Panel blur mantığını uygula
          if ($(this.element).hasClass("selected") && this.selected) {
            let isSamePoint = false;

            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;

                // X değerini manuel olarak güncelle
                this.points[i].x = parsedValue;

                this.updateData();
                this.createGSAP();
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();

              // Mevcut bilgileri kopyala ve x değerini güncelle
              let pointInfo = this.getSelectedInformation(true);
              pointInfo.x = parsedValue;

              this.points.splice(insertIndex, 0, pointInfo);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP();
            }
          }
        });

      // Y kontrolü - değişiklikleri sadece blur'da kaydet
      positionFolder
        .add(this.guiParams, "y")
        .onChange((value) => {
          // İlk olarak numerik bir değer olmasını sağla
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 0;

          // Değeri GUI'de güncelle
          this.guiParams.y = parsedValue;

          // Elementi güncelle - sadece görsel değişim
          if ($(this.element).hasClass("selected")) {
            this.element.style.top = parsedValue + "px";
          }
        })
        .onFinishChange((value) => {
          // Blur olduğunda değişiklikleri kaydet
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 0;

          // Panel blur mantığını uygula
          if ($(this.element).hasClass("selected") && this.selected) {
            let isSamePoint = false;

            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;

                // Y değerini manuel olarak güncelle
                this.points[i].y = parsedValue;

                this.updateData();
                this.createGSAP();
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();

              // Mevcut bilgileri kopyala ve y değerini güncelle
              let pointInfo = this.getSelectedInformation(true);
              pointInfo.y = parsedValue;

              this.points.splice(insertIndex, 0, pointInfo);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP();
            }
          }
        });

      // Genişlik kontrolü - değişiklikleri sadece blur'da kaydet
      positionFolder
        .add(this.guiParams, "width")
        .onChange((value) => {
          // İlk olarak numerik bir değer olmasını sağla
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 100;

          // Değeri GUI'de güncelle
          this.guiParams.width = parsedValue;

          // Elementi güncelle - sadece görsel değişim
          if ($(this.element).hasClass("selected")) {
            this.element.style.width = parsedValue + "px";

            // Renderer'ı da güncelle
            this.renderer.setSize(parsedValue, this.element.clientHeight);
            this.camera.aspect = parsedValue / this.element.clientHeight;
            this.camera.updateProjectionMatrix();
          }
        })
        .onFinishChange((value) => {
          // Blur olduğunda değişiklikleri kaydet
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 100;

          // Panel blur mantığını uygula
          if ($(this.element).hasClass("selected") && this.selected) {
            let isSamePoint = false;

            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;

                // Width değerini manuel olarak güncelle
                this.points[i].width = parsedValue;

                this.updateData();
                this.createGSAP();
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();

              // Mevcut bilgileri kopyala ve width değerini güncelle
              let pointInfo = this.getSelectedInformation(true);
              pointInfo.width = parsedValue;

              this.points.splice(insertIndex, 0, pointInfo);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP();
            }
          }
        });

      // Yükseklik kontrolü - değişiklikleri sadece blur'da kaydet
      positionFolder
        .add(this.guiParams, "height")
        .onChange((value) => {
          // İlk olarak numerik bir değer olmasını sağla
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 100;

          // Değeri GUI'de güncelle
          this.guiParams.height = parsedValue;

          // Elementi güncelle - sadece görsel değişim
          if ($(this.element).hasClass("selected")) {
            this.element.style.height = parsedValue + "px";

            // Renderer'ı da güncelle
            this.renderer.setSize(this.element.clientWidth, parsedValue);
            this.camera.aspect = this.element.clientWidth / parsedValue;
            this.camera.updateProjectionMatrix();
          }
        })
        .onFinishChange((value) => {
          // Blur olduğunda değişiklikleri kaydet
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 100;

          // Panel blur mantığını uygula
          if ($(this.element).hasClass("selected") && this.selected) {
            let isSamePoint = false;

            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;

                // Height değerini manuel olarak güncelle
                this.points[i].height = parsedValue;

                this.updateData();
                this.createGSAP();
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();

              // Mevcut bilgileri kopyala ve height değerini güncelle
              let pointInfo = this.getSelectedInformation(true);
              pointInfo.height = parsedValue;

              this.points.splice(insertIndex, 0, pointInfo);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP();
            }
          }
        });

      // Açı kontrolü - değişiklikleri sadece blur'da kaydet
      positionFolder
        .add(this.guiParams, "angle")
        .onChange((value) => {
          // Sadece pozitif değerler kabul et
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 0;

          // Değeri GUI'de güncelle
          this.guiParams.angle = parsedValue;

          // Elementi güncelle - SADECE transform değişsin
          if ($(this.element).hasClass("selected")) {
            // Konum bilgisini geçici saklayalım
            const prevX = parseFloat(this.element.style.left) || 0;
            const prevY = parseFloat(this.element.style.top) || 0;

            // Sadece rotate değişsin
            this.element.style.transform = `rotate(${parsedValue}deg)`;

            // Konum bilgisini tekrar ayarlayalım (transform değişimi konumu etkilemesin)
            this.element.style.left = `${prevX}px`;
            this.element.style.top = `${prevY}px`;

            // Açı bilgisini manuel güncelleyelim
            $("#rotate").val(parsedValue);
          }
        })
        .onFinishChange((value) => {
          // Blur olduğunda değişiklikleri kaydet
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = parseFloat(numericValue) || 0;

          // Panel blur mantığını uygula
          if ($(this.element).hasClass("selected") && this.selected) {
            let isSamePoint = false;

            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;

                // Mevcut nokta bilgilerini koru, sadece açıyı değiştir
                this.points[i].rotate = parsedValue;

                this.updateData();
                this.createGSAP();
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();

              // Mevcut bilgileri al, sadece açıyı değiştir
              let info = this.getSelectedInformation(true);
              info.rotate = parsedValue;

              this.points.splice(insertIndex, 0, info);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP();
            }
          }
        });

      // Opaklık kontrolü - değişiklikleri sadece blur'da kaydet
      positionFolder
        .add(this.guiParams, "opacity")
        .onChange((value) => {
          // İlk olarak numerik bir değer olmasını sağla
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          // Opaklık 0-1 arasında olmalı
          const parsedValue = Math.min(
            1,
            Math.max(0, parseFloat(numericValue) || 1)
          );

          // Değeri GUI'de güncelle
          this.guiParams.opacity = parsedValue;

          // Elementi güncelle
          if ($(this.element).hasClass("selected")) {
            this.element.style.opacity = parsedValue;
          }
        })
        .onFinishChange((value) => {
          // Blur olduğunda değişiklikleri kaydet
          let numericValue = String(value).replace(/[^0-9.]/g, "");
          let dotCount = (numericValue.match(/\./g) || []).length;

          if (dotCount > 1) {
            numericValue = numericValue.substring(
              0,
              numericValue.lastIndexOf(".")
            );
          }

          const parsedValue = Math.min(
            1,
            Math.max(0, parseFloat(numericValue) || 1)
          );

          // Panel blur mantığını uygula
          if ($(this.element).hasClass("selected") && this.selected) {
            let isSamePoint = false;

            $(".points > input").each((i, e) => {
              if (
                Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                Math.round(scrollPertence) <= Math.round($(e).val()) + 10
              ) {
                isSamePoint = true;

                // Opacity değerini manuel olarak güncelle
                this.points[i].opacity = parsedValue;

                this.updateData();
                this.createGSAP();
              }
            });

            if (isSamePoint == false) {
              let insertIndex = this.getInsertIndex();

              // Mevcut bilgileri kopyala ve opacity değerini güncelle
              let pointInfo = this.getSelectedInformation(true);
              pointInfo.opacity = parsedValue;

              this.points.splice(insertIndex, 0, pointInfo);
              this.createPoint(scrollPertence);
              this.updateData();
              this.createGSAP();
            }
          }
        });

      // Model seçimi
      const modelOptions = {};
      this.models.forEach((model) => {
        modelOptions[model.name] = model.path;
      });

      positionFolder
        .add(this.guiParams, "model", modelOptions)
        .name("Model")
        .onChange((value) => {
          this.changeModel(value);
        });

      // HDRI seçimi
      const hdriOptions = {};
      this.hdris.forEach((hdri) => {
        hdriOptions[hdri.name] = hdri.path;
      });

      lightingFolder
        .add(this.guiParams, "hdri", hdriOptions)
        .name("HDRI Ortam")
        .onChange((value) => {
          if (value !== this.orginalHDRI) {
            this.hdrTextureUrl = new URL(value, import.meta.url);
            this.orginalHDRI = value;

            new RGBELoader()
              .setDataType(THREE.HalfFloatType)
              .load(this.hdrTextureUrl, (texture) => {
                texture.mapping = THREE.EquirectangularReflectionMapping;
                this.scene.environment = texture;
                this.renderer.outputEncoding = THREE.sRGBEncoding;
              });

            this.updateData();
          }
        });

      // Işıklandırma Kontrolleri - Sadece preset seçimi ve ışık yardımcıları
      const presetOptions = {};
      Object.keys(this.lightingPresets).forEach((preset) => {
        presetOptions[preset.charAt(0).toUpperCase() + preset.slice(1)] =
          preset;
      });

      lightingFolder
        .add(this.guiParams, "lightPreset", presetOptions)
        .name("Işık Profili")
        .onChange((value) => {
          this.applyLightingPreset(value);
        });

      // Işık yardımcıları
      lightingFolder
        .add(this.guiParams, "showHelpers")
        .name("Işık Yardımcıları")
        .onChange((value) => {
          if (value) {
            this.addLightHelpers();
          } else {
            this.removeHelpers();
          }
        });

      // Materyal Kontrolleri (sadece metalness, roughness, color)
      if (selectedObject && selectedObject.material) {
        // Materyal kontrollerini ekle
        materialFolder
          .add(this.guiParams, "metalness", 0, 1)
          .onChange((value) => {
            if (selectedObject.material) {
              const material = Array.isArray(selectedObject.material)
                ? selectedObject.material[0]
                : selectedObject.material;
              material.metalness = value;
              material.needsUpdate = true;
            }
          });

        materialFolder
          .add(this.guiParams, "roughness", 0, 1)
          .onChange((value) => {
            if (selectedObject.material) {
              const material = Array.isArray(selectedObject.material)
                ? selectedObject.material[0]
                : selectedObject.material;
              material.roughness = value;
              material.needsUpdate = true;
            }
          });

        materialFolder.addColor(this.guiParams, "color").onChange((value) => {
          if (selectedObject.material) {
            const material = Array.isArray(selectedObject.material)
              ? selectedObject.material[0]
              : selectedObject.material;
            material.color.set(value);
            material.needsUpdate = true;
          }
        });
      } else {
        // Eğer seçili nesne yoksa bilgilendirme mesajı ekle
        materialFolder
          .add({ message: "Lütfen bir nesne seçin" }, "message")
          .name("Bilgi");
      }

      // *** YENİ: Bağlantılar Klasörü ***
      if (selectedObject) {
        linksFolder
          .add(this.guiParams, "link")
          .name("Link URL")
          .onChange((value) => {
            if (selectedObject) {
              // Sadece seçili nesnenin link değerini güncelle
              selectedObject.userData.link = value;

              // Mevcut noktada bu nesnenin sub bilgisini güncelle
              if (this.selected) {
                $(".points > input").each((i, e) => {
                  if (
                    Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                    Math.round(scrollPertence) <= Math.round($(e).val()) + 10
                  ) {
                    // Mevcut noktanın subs dizisinde seçili nesneyi bul ve güncelle
                    if (this.points[i].subs) {
                      this.points[i].subs.forEach((sub) => {
                        if (sub.id === selectedObject.id) {
                          sub.link = value;
                        }
                      });
                    }

                    // Değişiklikleri veritabanına kaydet
                    this.updateData();
                  }
                });
              }
            }
          });

        linksFolder
          .add(this.guiParams, "newTab")
          .name("Yeni Sekmede Aç")
          .onChange((value) => {
            if (selectedObject) {
              selectedObject.userData.newTab = value === true;

              // Mevcut noktada bu nesnenin sub bilgisini güncelle
              if (this.selected) {
                $(".points > input").each((i, e) => {
                  if (
                    Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
                    Math.round(scrollPertence) <= Math.round($(e).val()) + 10
                  ) {
                    // Mevcut noktanın subs dizisinde seçili nesneyi bul ve güncelle
                    if (this.points[i].subs) {
                      this.points[i].subs.forEach((sub) => {
                        if (sub.id === selectedObject.id) {
                          sub.newTab = value === true;
                        }
                      });
                    }

                    // Değişiklikleri veritabanına kaydet
                    this.updateData();
                  }
                });
              }
            }
          });
      } else {
        // Eğer seçili nesne yoksa bilgilendirme mesajı ekle
        linksFolder
          .add({ message: "Lütfen bir nesne seçin" }, "message")
          .name("Bilgi");
      }

      if (this.guiParams.rightClickRotationEnabled === undefined) {
        this.guiParams.rightClickRotationEnabled =
          this.points.length > 0
            ? this.points[0].rightClickRotationEnabled
            : this.rightClickRotationEnabled;
      }

      optionsFolder
        .add(this.guiParams, "rightClickRotationEnabled")
        .name("Sağ Tık ile Döndürme")
        .onChange((value) => {
          this.rightClickRotationEnabled = value;

          // İlk noktayı güncelle
          if (this.points.length > 0) {
            this.points[0].rightClickRotationEnabled = value;
            this.updateData();
          }

          console.log("Sağ tık döndürme:", value ? "Etkin" : "Devre Dışı");
        });

      // Klasörleri aç/kapat
      positionFolder.open();
      materialFolder.open();
      lightingFolder.open();
      linksFolder.open();
      optionsFolder.open();

      // Animasyon GUI'sini ekle (lock false iken)
      if (this.hasAnimations) {
        this.setupAnimationGUI();
      }

      return this.gui;
    } catch (e) {
      console.error("GUI oluşturma hatası:", e);
      return null;
    }
  }

  //#region Lighting
  setupLighting(preset) {
    // EÄŸer daha Ã¶nce Ä±ÅŸÄ±k eklenmiÅŸ ise, onlarÄ± kaldÄ±r
    if (this.lights.ambient) this.scene.remove(this.lights.ambient);
    if (this.lights.main) this.scene.remove(this.lights.main);
    if (this.lights.fill) this.scene.remove(this.lights.fill);
    if (this.lights.rim) this.scene.remove(this.lights.rim);
    if (this.lights.hemisphere) this.scene.remove(this.lights.hemisphere);

    const settings = this.lightingPresets[preset];

    // Ambient Light (ortam Ä±ÅŸÄ±ÄŸÄ±)
    this.lights.ambient = new THREE.AmbientLight(
      settings.ambient.color,
      settings.ambient.intensity
    );
    this.scene.add(this.lights.ambient);

    // Main Light (ana Ä±ÅŸÄ±k kaynaÄŸÄ±) - Direction Light with shadow
    this.lights.main = new THREE.DirectionalLight(
      settings.main.color,
      settings.main.intensity
    );
    this.lights.main.position.set(...settings.main.position);
    this.lights.main.castShadow = true;
    this.lights.main.shadow.mapSize.width = 1024;
    this.lights.main.shadow.mapSize.height = 1024;
    this.lights.main.shadow.camera.near = 0.5;
    this.lights.main.shadow.camera.far = 5000; // 500 yerine daha bÃ¼yÃ¼k bir deÄŸer
    this.lights.main.shadow.normalBias = 0.02;

    // Shadow alanÄ±nÄ± ayarla
    const shadowSize = 15;
    this.lights.main.shadow.camera.left = -shadowSize;
    this.lights.main.shadow.camera.right = shadowSize;
    this.lights.main.shadow.camera.top = shadowSize;
    this.lights.main.shadow.camera.bottom = -shadowSize;

    this.scene.add(this.lights.main);

    // Fill Light (dolgu Ä±ÅŸÄ±ÄŸÄ±)
    this.lights.fill = new THREE.PointLight(
      settings.fill.color,
      settings.fill.intensity,
      50,
      2
    );
    this.lights.fill.position.set(...settings.fill.position);
    this.scene.add(this.lights.fill);

    // Rim Light (arka Ä±ÅŸÄ±k)
    this.lights.rim = new THREE.DirectionalLight(
      settings.rim.color,
      settings.rim.intensity
    );
    this.lights.rim.position.set(...settings.rim.position);
    this.scene.add(this.lights.rim);

    // Hemisphere Light (gÃ¶kyÃ¼zÃ¼ Ä±ÅŸÄ±ÄŸÄ±)
    this.lights.hemisphere = new THREE.HemisphereLight(
      0xffffff, // GÃ¶kyÃ¼zÃ¼ rengi
      0x444444, // Yer rengi
      0.4 // YoÄŸunluk
    );
    this.scene.add(this.lights.hemisphere);

    // IÅŸÄ±k yardÄ±mcÄ±larÄ±nÄ± ekle (geliÅŸtirme iÃ§in)
    if (this.helpers) {
      this.removeHelpers();
    }
  }

  addLightHelpers() {
    this.helpers = {
      main: new THREE.DirectionalLightHelper(this.lights.main, 5),
      fill: new THREE.PointLightHelper(this.lights.fill, 1),
      rim: new THREE.DirectionalLightHelper(this.lights.rim, 3),
    };

    this.scene.add(this.helpers.main);
    this.scene.add(this.helpers.fill);
    this.scene.add(this.helpers.rim);
  }

  removeHelpers() {
    if (this.helpers) {
      if (this.helpers.main) this.scene.remove(this.helpers.main);
      if (this.helpers.fill) this.scene.remove(this.helpers.fill);
      if (this.helpers.rim) this.scene.remove(this.helpers.rim);
      this.helpers = null;
    }
  }

  applyLightingPreset(presetName) {
    if (this.lightingPresets[presetName]) {
      this.currentLightingPreset = presetName;
      this.setupLighting(presetName);

      // GUI'yi gÃ¼ncelle
      if (this.lightingGUI) {
      }
    }
  }

  saveLightingPreset() {
    const customName = prompt(
      "Enter a name for this lighting preset:",
      "custom"
    );
    if (customName) {
      this.lightingPresets[customName] = {
        ambient: {
          color: this.lights.ambient.color.getHex(),
          intensity: this.lights.ambient.intensity,
        },
        main: {
          color: this.lights.main.color.getHex(),
          intensity: this.lights.main.intensity,
          position: [
            this.lights.main.position.x,
            this.lights.main.position.y,
            this.lights.main.position.z,
          ],
        },
        fill: {
          color: this.lights.fill.color.getHex(),
          intensity: this.lights.fill.intensity,
          position: [
            this.lights.fill.position.x,
            this.lights.fill.position.y,
            this.lights.fill.position.z,
          ],
        },
        rim: {
          color: this.lights.rim.color.getHex(),
          intensity: this.lights.rim.intensity,
          position: [
            this.lights.rim.position.x,
            this.lights.rim.position.y,
            this.lights.rim.position.z,
          ],
        },
      };

      alert(`Preset "${customName}" saved successfully!`);
    }
  }

  //#endregion

  extractFileName(url, withExtension = true) {
    // URL'den son kÄ±smÄ± al
    const fileName = url.split("/").pop();

    if (withExtension) {
      // Dosya adÄ±nÄ± uzantÄ±sÄ±yla birlikte dÃ¶ndÃ¼r
      return fileName;
    } else {
      // Dosya adÄ±nÄ± uzantÄ±sÄ±z dÃ¶ndÃ¼r
      return fileName.split(".")[0];
    }
  }

  lerpHexColor(minHex, maxHex, progress) {
    const hexToRgb = (hex) => {
      hex = hex.replace(/^#/, "");
      if (hex.length === 3) {
        hex = hex
          .split("")
          .map((x) => x + x)
          .join("");
      }
      let bigint = parseInt(hex, 16);
      return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
    };

    const rgbToHex = (r, g, b) => {
      return `#${((1 << 24) + (r << 16) + (g << 8) + b)
        .toString(16)
        .slice(1)
        .toUpperCase()}`;
    };

    let minRgb = hexToRgb(minHex);
    let maxRgb = hexToRgb(maxHex);

    let lerpedRgb = minRgb.map((min, i) =>
      Math.round(min + (maxRgb[i] - min) * progress)
    );

    return rgbToHex(...lerpedRgb);
  }

  overDown(min, max, progress) {
    let diff = min + (max - min) * progress;
    return parseFloat(diff);
  }

  onMouseMove(event) {
    // Calculate mouse position in normalized device coordinates (-1 to +1)
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  onRaycasterClick(event) {
    // Render alanına göre doğru fare pozisyonunu hesapla
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mouseX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const mouseY = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    // Raycaster'ı bu hassas pozisyonla güncelle
    this.raycaster.setFromCamera(
      new THREE.Vector2(mouseX, mouseY),
      this.camera
    );

    // Etkileşime girebilecek tüm nesneleri topla
    const interactiveObjects = [];
    this.model.traverse((child) => {
      if (child.isMesh) {
        interactiveObjects.push(child);
      }
    });

    // Raycaster'la kesişen nesneleri hesapla
    const intersects = this.raycaster.intersectObjects(interactiveObjects);

    if (intersects.length > 0) {
      // İlk kesişen nesneyi al
      const selectedObject = intersects[0].object;
      console.log(
        "Seçilen nesne:",
        selectedObject.name || "İsimsiz",
        selectedObject.id
      );

      if (this.lock == false) {
        var element = $('[data-id="' + selectedObject.id + '"]');
        // Seçilen nesneye transform kontrolleri ekle - GUI oluşturma!
        this.attachTransformControls(selectedObject, element);
      } else {
        // Lock true iken link kontrolü
        if (selectedObject.userData.link) {
          if (selectedObject.userData.newTab === true) {
            window.open(selectedObject.userData.link, "_blank");
          } else {
            window.location.href = selectedObject.userData.link;
          }
        }
      }
    }
  }

  changeModel(selectedModel) {
    if (selectedModel) {
      // Destroy GUI if it exists
      if (this.gui) {
        this.gui.destroy();
        this.gui = null;
      }

      // Remove transform controls from scene if attached to an object
      if (this.modelTransform && this.modelTransform.object) {
        this.modelTransform.detach();
        this.scene.remove(this.modelTransform);
      }

      // Remove current model from scene
      if (this.model) {
        this.scene.remove(this.model);
      }

      if (this.hasAnimations && this.animationNames.length > 0) {
        // Varsayılan olarak ilk animasyonu başlat
        this.playAnimation(0, 1.0);

        // İlk durumda animasyon parametrelerini ayarla
        this.guiParams.animationEnabled = false;
        this.guiParams.currentAnimation = 0;
        this.currentAnimationIndex = -1;

        // GUI'yi güncelle
        this.updateGUIControllers();
      }

      // Clear the mesh list
      if (this.listContainer) {
        this.listContainer.innerHTML = "";
      }

      // Kill all GSAP animations
      gsap.registerPlugin(ScrollTrigger);
      gsap.killTweensOf(this.element);

      // Clear points array and remove point indicators
      this.points = [];
      $("#points").empty();

      // Reset selected state
      this.selected = false;

      // Update model path
      this.fileUrl = new URL(`./${selectedModel}`, import.meta.url);
      this.orginalPath = `${selectedModel}`;

      // Update loader type based on file extension
      this.assetLoader = selectedModel.endsWith(".obj")
        ? new OBJLoader()
        : new GLTFLoader();

      // Update database with cleared points and selected=false
      this.updateData();

      // Load the new model
      this.loadModel();
      $(this.element).dblclick();
    }
  }

  loadHDRI() {
    $("#hdri").on("change", (event) => {
      const selectedHdri = event.target.value;
      if (selectedHdri) {
        this.hdrTextureUrl = new URL(`./${selectedHdri}`, import.meta.url);
        this.orginalHDRI = `${selectedHdri}`;
        new RGBELoader()
          .setDataType(THREE.HalfFloatType) // Set the data type for the HDR image
          .load(this.hdrTextureUrl, (texture) => {
            texture.mapping = THREE.EquirectangularReflectionMapping;
            this.scene.environment = texture; // Set HDRI as environment map for lighting
            // No need to set background to HDRI; leave it as default or set to color if needed
            // Set a solid color for the background if needed
            this.renderer.outputEncoding = THREE.sRGBEncoding; // Ensure proper encoding for the texture
          });
        this.updateData();
      }
    });
  }

  loadHDRIONCE() {
    // YÃ¼kleme gÃ¶stergesi elementi oluÅŸtur
    const loadingContainer = document.createElement("div");
    loadingContainer.className = "loading-container";
    loadingContainer.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      background-color: rgba(0, 0, 0, 0.5);
      z-index: 1000;
      transition: opacity 0.5s ease;
    `;

    // Ä°lerleme Ã§ubuÄŸu
    const progressBarContainer = document.createElement("div");
    progressBarContainer.style.cssText = `
      width: 80%;
      height: 8px;
      background-color: rgba(255, 255, 255, 0.2);
      border-radius: 4px;
      margin-top: 10px;
      overflow: hidden;
    `;

    const progressBar = document.createElement("div");
    progressBar.style.cssText = `
      width: 0%;
      height: 100%;
      background-color: #4a8fff;
      border-radius: 4px;
      transition: width 0.3s ease-out;
    `;
    progressBarContainer.appendChild(progressBar);

    const loadingText = document.createElement("div");
    loadingText.className = "loading-text";
    loadingText.textContent = "HDR YÃ¼kleniyor: 0%";
    loadingText.style.cssText = `
      color: white;
      font-size: 18px;
      font-weight: bold;
      margin-bottom: 10px;
    `;

    loadingContainer.appendChild(loadingText);
    loadingContainer.appendChild(progressBarContainer);
    this.element.appendChild(loadingContainer);

    // HDR yÃ¼kleyici
    const loader = new RGBELoader();
    loader.setDataType(THREE.HalfFloatType);

    // YÃ¼kleme izleyici ekle
    loader.onProgress = (xhr) => {
      if (xhr.lengthComputable) {
        const percentComplete = Math.round((xhr.loaded / xhr.total) * 100);
        loadingText.textContent = `HDR YÃ¼kleniyor: ${percentComplete}%`;
        progressBar.style.width = `${percentComplete}%`;
      }
    };

    this.hdrTextureUrl = new URL(this.orginalHDRI, import.meta.url);

    // HDR'yi yÃ¼kle
    loader.load(
      this.hdrTextureUrl.href,
      (texture) => {
        // YÃ¼kleme tamamlandÄ±
        texture.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = texture;

        this.renderer.outputEncoding = THREE.sRGBEncoding;

        // YÃ¼kleme tamamlandÄ± mesajÄ±
        loadingText.textContent = "HDR YÃ¼kleme TamamlandÄ±!";
        progressBar.style.width = "100%";
        progressBar.style.backgroundColor = "#4caf50"; // YeÅŸil renk

        // KÄ±sa bir sÃ¼re bekle, sonra yÃ¼kleme gÃ¶stergesini kaldÄ±r ve modeli yÃ¼kle
        setTimeout(() => {
          loadingContainer.style.opacity = "0";
          setTimeout(() => {
            this.element.removeChild(loadingContainer);
            // HDR yÃ¼klendikten sonra modeli yÃ¼kle
            this.loadModel();
          }, 500); // Fade-out sÃ¼resi
        }, 800);
      },
      undefined,
      (error) => {
        console.error("HDR yÃ¼klenirken hata oluÅŸtu:", error);
        loadingText.textContent = "HDR YÃ¼klenirken Hata!";
        progressBar.style.backgroundColor = "#ff4444"; // KÄ±rmÄ±zÄ± renk

        // Hata durumunda da modeli yÃ¼klemeye Ã§alÄ±ÅŸ
        setTimeout(() => {
          loadingContainer.style.opacity = "0";
          setTimeout(() => {
            this.element.removeChild(loadingContainer);
            this.loadModel();
          }, 500);
        }, 1500);
      }
    );
  }

  // setupAnimationGUI fonksiyonunu ekleyin (eksik gibi görünüyor)
  setupAnimationGUI() {
    if (!this.hasAnimations || !this.gui) return;

    console.log(
      "setupAnimationGUI çağrıldı, mevcut değerler:",
      this.guiParams.animationEnabled,
      this.guiParams.currentAnimation
    );

    // Önce mevcut animasyon klasörünü temizle
    if (this.gui.__folders["Animasyonlar"]) {
      this.gui.removeFolder(this.gui.__folders["Animasyonlar"]);
    }

    // Yeni animasyon klasörü oluştur
    const animationFolder = this.gui.addFolder("Animasyonlar");

    // Animasyon parametrelerini kontrol et
    if (!this.guiParams) {
      this.guiParams = {};
    }

    // Animasyon değerlerini kontrol et
    this.guiParams.animationEnabled =
      this.guiParams.animationEnabled !== undefined
        ? this.guiParams.animationEnabled
        : false;
    this.guiParams.currentAnimation =
      this.guiParams.currentAnimation !== undefined &&
      this.guiParams.currentAnimation >= 0
        ? this.guiParams.currentAnimation
        : 0;
    this.guiParams.animationSpeed =
      this.guiParams.animationSpeed !== undefined
        ? this.guiParams.animationSpeed
        : 1.0;
    this.guiParams.loop =
      this.guiParams.loop !== undefined ? this.guiParams.loop : true;

    // Animasyon seçeneklerini oluştur
    const animationOptions = {};
    this.animationNames.forEach((name, index) => {
      animationOptions[name] = index;
    });

    // Animasyonu etkinleştir/devre dışı bırak
    animationFolder
      .add(this.guiParams, "animationEnabled")
      .name("Animasyon Etkin")
      .onChange((value) => {
        if (value) {
          this.playAnimation(
            this.guiParams.currentAnimation,
            this.guiParams.animationSpeed
          );
        } else {
          if (
            this.currentAnimationIndex !== -1 &&
            this.animationActions[this.currentAnimationIndex]
          ) {
            this.animationActions[
              this.currentAnimationIndex
            ].setEffectiveTimeScale(0.0001);
          }
        }
        this.updateCurrentPointAnimationData();
      });

    // Animasyon seçimi
    animationFolder
      .add(this.guiParams, "currentAnimation", animationOptions)
      .name("Animasyon Seç")
      .onChange((value) => {
        if (this.guiParams.animationEnabled) {
          this.playAnimation(value, this.guiParams.animationSpeed);
        }
        this.updateCurrentPointAnimationData();
      });

    // Animasyon hızı
    animationFolder
      .add(this.guiParams, "animationSpeed", 0.1, 2.0)
      .name("Animasyon Hızı")
      .onChange((value) => {
        if (
          this.guiParams.animationEnabled &&
          this.currentAnimationIndex !== -1
        ) {
          this.animationActions[
            this.currentAnimationIndex
          ].setEffectiveTimeScale(value);
        }
        this.updateCurrentPointAnimationData();
      });

    // Döngü ayarı
    animationFolder
      .add(this.guiParams, "loop")
      .name("Döngü")
      .onChange((value) => {
        if (this.currentAnimationIndex !== -1) {
          this.animationActions[this.currentAnimationIndex].setLoop(
            value ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }
        this.updateCurrentPointAnimationData();
      });

    // Klasörü açık tut
    animationFolder.open();
    animationFolder.__ul.style.height = "auto";

    console.log(
      "Animasyon GUI'si tamamlandı, son değerler:",
      this.guiParams.animationEnabled,
      this.guiParams.currentAnimation
    );

    // Kontrolcüleri bir kez daha güncelle (değerlerin doğru görüntülenmesi için)
    this.updateGUIControllers();

    // Değerlerin güncellenmesini zorlamak için gecikmeli ikinci bir güncelleme yap
    setTimeout(() => {
      this.updateGUIControllers();
      this._log("Gecikmeli kontrolcü güncellemesi yapıldı");
    }, 50);

    return animationFolder;
  }

  loadMtlFile(mtlPath) {
    return new Promise((resolve, reject) => {
      fetch(new URL(mtlPath, import.meta.url).href)
        .then((response) => {
          if (!response.ok) {
            throw new Error(`MTL dosyasÄ± bulunamadÄ±: ${mtlPath}`);
          }
          return response.text();
        })
        .then(async (mtlContent) => {
          console.log("MTL dosyasÄ± baÅŸarÄ±yla yÃ¼klendi");

          // MTL iÃ§eriÄŸini parse et ve materyal isimlerini topla
          const materialNames = [];
          const materialColorMap = {};
          const materialTextureMap = {};

          // MTL materyallerini bul
          const materialSections = mtlContent.split("newmtl ").filter(Boolean);

          materialSections.forEach((section) => {
            const lines = section.split("\n");
            const materialName = lines[0].trim();
            materialNames.push(materialName);

            materialTextureMap[materialName] = {
              diffuse: null,
              metallic: null,
              roughness: null,
              normal: null,
            };

            // Materyal rengini bul (Kd deÄŸeri)
            const kdMatch = section.match(
              /Kd\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/
            );
            if (kdMatch) {
              const r = parseFloat(kdMatch[1]);
              const g = parseFloat(kdMatch[2]);
              const b = parseFloat(kdMatch[3]);
              materialColorMap[materialName] = new THREE.Color(r, g, b);
            } else {
              materialColorMap[materialName] = new THREE.Color(1, 1, 1); // VarsayÄ±lan beyaz
            }

            // PNG dosya yollarÄ±nÄ± bul
            const diffuseMatch = section.match(/map_Kd\s+([^\s]+\.png)/);
            const metallicMatch = section.match(/map_metallic\s+([^\s]+\.png)/);
            const roughnessMatch = section.match(
              /map_roughness\s+([^\s]+\.png)/
            );
            const normalMatch =
              section.match(/map_normal\s+([^\s]+\.png)/) ||
              section.match(/map_bump\s+([^\s]+\.png)/);

            if (diffuseMatch)
              materialTextureMap[materialName].diffuse = diffuseMatch[1];
            if (metallicMatch)
              materialTextureMap[materialName].metallic = metallicMatch[1];
            if (roughnessMatch)
              materialTextureMap[materialName].roughness = roughnessMatch[1];
            if (normalMatch)
              materialTextureMap[materialName].normal = normalMatch[1];
          });

          console.log("Bulunan materyaller:", materialNames);
          console.log("Materyal renkleri:", materialColorMap);
          console.log("Materyal dokularÄ±:", materialTextureMap);

          // Materyal bilgilerini dÃ¶ndÃ¼r
          resolve({
            materialNames: materialNames,
            materialColorMap: materialColorMap,
            materialTextureMap: materialTextureMap,
          });
        })
        .catch((error) => {
          console.error("MTL dosyasÄ± yÃ¼kleme hatasÄ±:", error);
          reject(error);
        });
    });
  }

  loadModel() {
    // OBJ dosyası için
    if (this.orginalPath.toLowerCase().endsWith(".obj")) {
      // Önce dosyayı text olarak fetch edelim ve MTL kontrolü yapalım
      fetch(new URL(this.orginalPath, import.meta.url).href)
        .then((response) => response.text())
        .then((objContent) => {
          // mtllib kelimesini ara
          const mtlMatch = objContent.match(/^mtllib\s+(.+)$/m);

          if (mtlMatch) {
            console.log("OBJ dosyası MTL referansı içeriyor:", mtlMatch[1]);

            // orginalPath içindeki .obj uzantısını .mtl ile değiştir
            const mtlPath = this.orginalPath.replace(/\.obj$/i, ".mtl");
            console.log("MTL dosya yolu:", mtlPath);

            // MTL dosyasını yükle
            this.loadMtlFile(mtlPath)
              .then((result) => {
                // Materyal bilgilerini sınıfa kaydet
                this.materialNames = result.materialNames;
                this.materialColorMap = result.materialColorMap;
                this.materialTextureMap = result.materialTextureMap;
                this.continueLoading();
              })
              .catch((error) => {
                console.error("MTL dosyası yüklenemedi:", error);
                // MTL yüklenemese bile normal yükleme işlemine devam et
                this.continueLoading();
              });
          } else {
            console.log("OBJ dosyası MTL referansı içermiyor");
            // MTL yoksa normal yükleme işlemine devam et
            this.continueLoading();
          }
        })
        .catch((error) => {
          console.error("OBJ dosyası kontrol edilemedi:", error);
          // Hata durumunda da normal yüklemeyi deneyelim
          this.continueLoading();
        });
    } else {
      // GLTF/GLB modeli yükleme (mevcut kod)
      const loadingContainer = document.createElement("div");
      loadingContainer.className = "loading-container";
      loadingContainer.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      background-color: rgba(0, 0, 0, 0.5);
      z-index: 1000;
      transition: opacity 0.5s ease;
    `;

      const progressBarContainer = document.createElement("div");
      progressBarContainer.style.cssText = `
      width: 80%;
      height: 8px;
      background-color: rgba(255, 255, 255, 0.2);
      border-radius: 4px;
      margin-top: 10px;
      overflow: hidden;
    `;

      const progressBar = document.createElement("div");
      progressBar.style.cssText = `
      width: 0%;
      height: 100%;
      background-color: #4a8fff;
      border-radius: 4px;
      transition: width 0.3s ease-out;
    `;
      progressBarContainer.appendChild(progressBar);

      const loadingText = document.createElement("div");
      loadingText.className = "loading-text";
      loadingText.textContent = "Model Yükleniyor: 0%";
      loadingText.style.cssText = `
      color: white;
      font-size: 18px;
      font-weight: bold;
      margin-bottom: 10px;
    `;

      loadingContainer.appendChild(loadingText);
      loadingContainer.appendChild(progressBarContainer);
      this.element.appendChild(loadingContainer);

      // Yükleme yöneticisi
      const manager = new THREE.LoadingManager();
      manager.onProgress = (url, itemsLoaded, itemsTotal) => {
        const currentProgress = Math.floor((itemsLoaded / itemsTotal) * 100);
        loadingText.textContent = `Model Yükleniyor: ${currentProgress}%`;
        progressBar.style.width = `${currentProgress}%`;
      };

      manager.onLoad = () => {
        loadingText.textContent = "Yükleme Tamamlandı!";
        progressBar.style.width = "100%";
        progressBar.style.backgroundColor = "#4caf50";

        setTimeout(() => {
          loadingContainer.style.opacity = "0";
          setTimeout(() => {
            this.element.removeChild(loadingContainer);
          }, 500);
        }, 800);
      };

      // GLTF/GLB modeli yükleme
      const gltfLoader = new GLTFLoader(manager);
      gltfLoader.load(
        this.fileUrl.href,
        (gltf) => {
          this.model = gltf.scene;
          this.setupModel(gltf.scene);

          // Animasyonları işle
          if (gltf.animations && gltf.animations.length > 0) {
            this.setupAnimations(gltf.animations);
          } else {
            this.hasAnimations = false;
            console.log("Bu modelde animasyon bulunamadı.");
          }
        },
        undefined,
        (error) => {
          console.error("GLTF model yükleme hatası:", error);
          loadingText.textContent = "Yükleme başarısız!";
          progressBar.style.backgroundColor = "#ff4444";
          setTimeout(() => {
            loadingContainer.style.opacity = "0";
            setTimeout(() => {
              this.element.removeChild(loadingContainer);
            }, 500);
          }, 2000);
        }
      );
    }

    window.scrollTo(0, parseInt(scrollPertence) + 8);
    setTimeout(() => {
      window.scrollTo(0, parseInt(scrollPertence) - 8);
    }, 1);
  }

  setupModel(model) {
    this.scene.add(model);

    // Gölge ayarları
    model.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    // Model sınırlarını hesapla ve kamerayı konumlandır
    const boundingBox = new THREE.Box3().setFromObject(model);
    const size = boundingBox.getSize(new THREE.Vector3());
    const center = boundingBox.getCenter(new THREE.Vector3());

    const maxDim = Math.max(size.x, size.y, size.z);
    const distance = maxDim * 1.5;
    const offset = maxDim * 0.5;

    this.camera.position.set(
      center.x + offset,
      center.y + offset * 0.8,
      center.z + distance
    );

    this.camera.lookAt(center);
    this.orbit.target.copy(center);
    this.camera.updateProjectionMatrix();

    // Nesne listesini oluştur
    this.generateObjectList();

    // Render döngüsünü başlat
    this.renderer.setAnimationLoop(this.animate.bind(this));

    if (!this.lock) {
      this.setupGUI();
    }
  }

  continueLoading() {
    const loadingContainer = document.createElement("div");
    loadingContainer.className = "loading-container";
    loadingContainer.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      background-color: rgba(0, 0, 0, 0.5);
      z-index: 1000;
      transition: opacity 0.5s ease;
    `;

    const progressBarContainer = document.createElement("div");
    progressBarContainer.style.cssText = `
      width: 80%;
      height: 8px;
      background-color: rgba(255, 255, 255, 0.2);
      border-radius: 4px;
      margin-top: 10px;
      overflow: hidden;
    `;

    const progressBar = document.createElement("div");
    progressBar.style.cssText = `
      width: 0%;
      height: 100%;
      background-color: #4a8fff;
      border-radius: 4px;
      transition: width 0.3s ease-out;
    `;
    progressBarContainer.appendChild(progressBar);

    const loadingText = document.createElement("div");
    loadingText.className = "loading-text";
    loadingText.textContent = "Model YÃ¼kleniyor: 0%";
    loadingText.style.cssText = `
      color: white;
      font-size: 18px;
      font-weight: bold;
      margin-bottom: 10px;
    `;

    loadingContainer.appendChild(loadingText);
    loadingContainer.appendChild(progressBarContainer);
    this.element.appendChild(loadingContainer);

    const manager = new THREE.LoadingManager();
    let lastProgress = 0;

    manager.onProgress = (url, itemsLoaded, itemsTotal) => {
      const currentProgress = Math.floor((itemsLoaded / itemsTotal) * 100);

      const smoothUpdate = () => {
        if (lastProgress < currentProgress) {
          lastProgress += 1;
          loadingText.textContent = `Model YÃ¼kleniyor: ${lastProgress}%`;
          progressBar.style.width = `${lastProgress}%`;

          if (lastProgress < currentProgress) {
            requestAnimationFrame(smoothUpdate);
          }
        }
      };

      smoothUpdate();
    };

    manager.onLoad = () => {
      loadingText.textContent = "YÃ¼kleme TamamlandÄ±!";
      progressBar.style.width = "100%";
      progressBar.style.backgroundColor = "#4caf50";

      setTimeout(() => {
        loadingContainer.style.opacity = "0";
        setTimeout(() => {
          this.element.removeChild(loadingContainer);
        }, 500);
      }, 800);
    };

    const textureLoader = new THREE.TextureLoader(manager);
    const objLoader = new OBJLoader(manager);

    if (this.fileUrl.href.endsWith(".obj")) {
      objLoader.load(
        new URL(this.orginalPath, import.meta.url).href,
        (model) => {
          this.model = model;

          const getDirectoryPath = (filePath) => {
            const lastSlashIndex = filePath.lastIndexOf("/");
            return lastSlashIndex !== -1
              ? filePath.substring(0, lastSlashIndex + 1)
              : "./";
          };

          if (
            this.materialNames &&
            this.materialColorMap &&
            this.materialTextureMap
          ) {
            model.traverse((child) => {
              if (child.isMesh) {
                // ÖNCELİKLE USERDATA'YI SAKLA
                const originalUserData = { ...child.userData };

                const meshName = child.name;
                let materialName = null;
                for (const matName of this.materialNames) {
                  if (meshName.includes(matName)) {
                    materialName = matName;
                    break;
                  }
                }

                if (materialName) {
                  const color =
                    this.materialColorMap[materialName] ||
                    new THREE.Color(1, 1, 1);
                  const textureData =
                    this.materialTextureMap[materialName] || {};
                  const materialParams = {
                    color: color,
                    roughness: 0.5,
                    metalness: 0.5,
                    side: THREE.DoubleSide,
                  };

                  const texturePath = getDirectoryPath(this.orginalPath);

                  if (textureData.diffuse) {
                    materialParams.map = textureLoader.load(
                      new URL(
                        texturePath + textureData.diffuse,
                        import.meta.url
                      ).href
                    );
                  }
                  if (textureData.metallic) {
                    materialParams.metalnessMap = textureLoader.load(
                      new URL(
                        texturePath + textureData.metallic,
                        import.meta.url
                      ).href
                    );
                  }
                  if (textureData.roughness) {
                    materialParams.roughnessMap = textureLoader.load(
                      new URL(
                        texturePath + textureData.roughness,
                        import.meta.url
                      ).href
                    );
                  }
                  if (textureData.normal) {
                    materialParams.normalMap = textureLoader.load(
                      new URL(texturePath + textureData.normal, import.meta.url)
                        .href
                    );
                  }

                  child.material = new THREE.MeshStandardMaterial(
                    materialParams
                  );
                } else {
                  child.material = new THREE.MeshStandardMaterial({
                    color: 0xcccccc,
                    roughness: 0.5,
                    metalness: 0.5,
                    side: THREE.DoubleSide,
                  });
                }

                // USERDATA'YI GERİ YÜKLE
                child.userData = { ...originalUserData };

                child.castShadow = true;
                child.receiveShadow = true;
              }
            });
          } else {
            // MTL bilgisi yoksa sadece varsayılan materyal uygula
            model.traverse((child) => {
              if (child.isMesh) {
                // USERDATA'YI SAKLA
                const originalUserData = { ...child.userData };

                child.material = new THREE.MeshStandardMaterial({
                  color: 0xcccccc,
                  roughness: 0.5,
                  metalness: 0.5,
                  side: THREE.DoubleSide,
                });

                // USERDATA'YI GERİ YÜKLE
                child.userData = { ...originalUserData };

                child.castShadow = true;
                child.receiveShadow = true;
              }
            });
          }

          this.scene.add(this.model);

          // OBJ modellerinde animasyon olmaz
          this.hasAnimations = false;

          const boundingBox = new THREE.Box3().setFromObject(this.model);
          const size = boundingBox.getSize(new THREE.Vector3());
          const center = boundingBox.getCenter(new THREE.Vector3());

          const maxDim = Math.max(size.x, size.y, size.z);
          const distance = maxDim * 1.5;
          const offset = maxDim * 0.5;

          this.camera.position.set(
            center.x + offset,
            center.y + offset * 0.8,
            center.z + distance
          );

          this.camera.lookAt(center);
          this.orbit.target.copy(center);
          this.camera.updateProjectionMatrix();

          this.generateObjectList();
          this.renderer.setAnimationLoop(this.animate.bind(this));
        },
        undefined,
        (error) => {
          console.error("Model yükleme hatası:", error);
          loadingText.textContent = "Yükleme başarısız!";
          progressBar.style.backgroundColor = "#ff4444";
          setTimeout(() => {
            loadingContainer.style.opacity = "0";
            setTimeout(() => {
              this.element.removeChild(loadingContainer);
            }, 500);
          }, 2000);
        }
      );
    } else {
      const gltfLoader = new GLTFLoader(manager);
      gltfLoader.load(
        new URL(this.orginalPath, import.meta.url).href,
        (gltf) => {
          this.model = gltf.scene;
          this.scene.add(this.model);

          this.model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
            }
          });

          const boundingBox = new THREE.Box3().setFromObject(this.model);
          const size = boundingBox.getSize(new THREE.Vector3());
          const center = boundingBox.getCenter(new THREE.Vector3());

          const maxDim = Math.max(size.x, size.y, size.z);
          const distance = maxDim * 1.5;
          const offset = maxDim * 0.5;

          this.camera.position.set(
            center.x + offset,
            center.y + offset * 0.8,
            center.z + distance
          );

          this.camera.lookAt(center);
          this.orbit.target.copy(center);
          this.camera.updateProjectionMatrix();

          this.generateObjectList();
          this.renderer.setAnimationLoop(this.animate.bind(this));
          if (!this.lock) {
            this.setupGUI();
          }
        },
        undefined,
        (error) => {
          console.error("GLTF model yÃ¼kleme hatasÄ±:", error);
          loadingText.textContent = "YÃ¼kleme baÅŸarÄ±sÄ±z!";
          progressBar.style.backgroundColor = "#ff4444";

          setTimeout(() => {
            loadingContainer.style.opacity = "0";
            setTimeout(() => {
              this.element.removeChild(loadingContainer);
            }, 500);
          }, 2000);
        }
      );
    }
  }

  generateObjectList() {
    this.listContainer.innerHTML = ""; // Önceki listeyi temizle
    let index = 0;

    // Tüm meshler üzerinde geçiş yap
    this.model.traverse((child) => {
      if (child.isMesh) {
        // Liste öğesi oluştur
        const li = document.createElement("li");
        li.textContent = `Mesh: ${child.name || "Unnamed"} (ID: ${child.id})`;
        li.dataset.id = child.id;

        if (index == 0) {
          li.classList.add("actived");
          // Liste elemanlarını varsayılan olarak gizle
          // (orbit kontrolü kapalıyken)
          $(".dlayers").css({
            display: "none",
          });
        }

        index++;

        // Liste öğesine tıklama işleyicisi ekle
        li.addEventListener("click", (e) =>
          this.attachTransformControls(child, e.target)
        );

        // Liste öğesini konteyner'a ekle
        this.listContainer.appendChild(li);
      }
    });

    // İlk mesh seçiliyse GUI'yi güncelle
    if (index > 0) {
      // İlk mesh'i seçilmiş olarak işaretle
      const firstMesh = this.listContainer.querySelector("li");
      if (firstMesh) {
        const meshId = parseInt(firstMesh.dataset.id);

        // İlgili nesneyi bul
        let selectedObject = null;
        this.model.traverse((child) => {
          if (child.isMesh && child.id === meshId) {
            selectedObject = child;
          }
        });

        // GUI'yi güncelle
        this.setupGUI();
      }
    }
  }

  attachTransformControls(selectedObject, e) {
    // Liste elemanlarının seçim durumunu güncelle
    $(".dlayers li").removeClass("actived");
    $(e).addClass("actived");

    // Eğer daha önce bir transform kontrolü eklenmişse, kaldır
    if (this.modelTransform.object) {
      this.modelTransform.detach();
    }

    // Yeni seçilen nesneyi transform kontrolüne ekle
    this.modelTransform.attach(selectedObject);
    this.scene.add(this.modelTransform);

    // Seçilen nesnenin materyal parametrelerini güncelle
    if (selectedObject && selectedObject.material) {
      // Materyal bir dizi olabilir, ilk materyali al veya tek materyali kullan
      const material = Array.isArray(selectedObject.material)
        ? selectedObject.material[0]
        : selectedObject.material;

      // Materyal değerlerini güiParams'a aktar
      if (this.guiParams) {
        this.guiParams.metalness =
          material.metalness !== undefined ? material.metalness : 0.5;
        this.guiParams.roughness =
          material.roughness !== undefined ? material.roughness : 0.5;
        this.guiParams.color = material.color
          ? "#" + material.color.getHexString()
          : "#ffffff";
        this.guiParams.link = selectedObject.userData.link || "";
        this.guiParams.newTab = selectedObject.userData.newTab || false;
      }
    }

    // GUI'yi yeniden oluştur
    this.setupGUI();

    // TransformControls'un change olayını dinle
    this.modelTransform.addEventListener("change", () => {
      // Nesne pozisyonu değiştiğinde GUI'yi güncelle
      if (this.guiParams && selectedObject) {
        // Eğer düzenleme modundayken materyal değişiklikleri yapıldıysa
        // bunları nesne üzerinde güncelle
        if (selectedObject.material) {
          const material = Array.isArray(selectedObject.material)
            ? selectedObject.material[0]
            : selectedObject.material;

          material.metalness = this.guiParams.metalness;
          material.roughness = this.guiParams.roughness;
          material.color.set(this.guiParams.color);
          material.needsUpdate = true;
        }

        // Diğer userData bilgilerini güncelle
        selectedObject.userData.link = this.guiParams.link;
        selectedObject.userData.newTab = this.guiParams.newTab;

        // GUI kontrollerini güncelle
        this.updateGUIControllers();
      }
    });

    // Nesne değiştirildiğinde seçim durumunu güncelleme
    this.modelTransform.addEventListener("objectChange", () => {
      // Seçilen nesnenin transform değişikliklerini kaydet
      if (this.selected && selectedObject) {
        // Gerekirse burada pozisyon değişikliklerini kaydet
        // veya diğer gereken işlemleri yap
      }
    });

    // Eğer transform modu değişirse (translation, rotation, scale)
    this.modelTransform.addEventListener("mode-changed", (event) => {
      console.log("Transform modu değişti:", event.mode);
    });

    // Konsola seçilen nesne bilgilerini yazdır
    console.log("Seçilen nesne:", {
      ad: selectedObject.name || "İsimsiz",
      id: selectedObject.id,
      tip: selectedObject.type,
      pozisyon: selectedObject.position.clone(),
      materyal: selectedObject.material
        ? {
            metalness: selectedObject.material.metalness,
            roughness: selectedObject.material.roughness,
            renk: selectedObject.material.color
              ? "#" + selectedObject.material.color.getHexString()
              : "tanımsız",
          }
        : "materyal yok",
      bağlantı: selectedObject.userData.link || "",
      yeniSekmede: selectedObject.userData.newTab || false,
    });
  }

  getChildPositions() {
    const positions = [];
    if (this.model) {
      this.model.traverse((child) => {
        if (child.isMesh) {
          // Make sure we're storing userData consistently
          positions.push({
            name: child.name || "Unnamed",
            id: child.id,
            position: child.position.clone(),
            metalness: child.material?.metalness ?? null,
            roughness: child.material?.roughness ?? null,
            color: child.material?.color?.getHexString() ?? null,
            link: child.userData.link || "", // Get link from userData
            newTab: child.userData.newTab === true, // Use explicit boolean comparison
          });
        }
      });
    }
    return positions;
  }

  setPositionByIdAndName(
    id,
    name,
    newPosition,
    metalness = 1,
    roughness = 1,
    color = "#ff0000",
    link = "",
    newTab = false
  ) {
    if (this.model) {
      // Önce nesneyi ada göre bulmaya çalış
      let object = null;

      // Öncelikle tam ad eşleşmesi ile ara
      object = this.model.getObjectByName(name);

      // Eğer bulunamazsa ID'ye göre ara
      if (!object) {
        this.model.traverse((child) => {
          if (child.isMesh && child.id === id) {
            object = child;
          }
        });
      }

      // Eğer nesne bulunduysa değerlerini güncelle
      if (object) {
        // Pozisyonu güncelle
        object.position.set(newPosition.x, newPosition.y, newPosition.z);

        // Materyal değerlerini güncelle
        if (object.material) {
          // Eğer materyal bir dizi ise, ilk materyali kullan
          const material = Array.isArray(object.material)
            ? object.material[0]
            : object.material;

          // Değerleri atama
          material.roughness = roughness;
          material.metalness = metalness;
          material.color.set(color);
          material.needsUpdate = true;
        }

        // userData özelliklerini ayarla
        object.userData.link = link;
        // newTab değerini boolean'a zorla
        object.userData.newTab = newTab === true;

        // GUI parametrelerini güncelle (eğer varsa)
        if (this.guiParams) {
          this.guiParams.metalness = metalness;
          this.guiParams.roughness = roughness;
          this.guiParams.color = color;
          this.guiParams.link = link;
          this.guiParams.newTab = newTab;
        }

        // İşlem başarılı mesajı
        console.log(
          `${object.name || "İsimsiz"} nesnesinin (ID: ${
            object.id
          }) pozisyonu güncellendi:`,
          {
            pozisyon: object.position,
            metalness: metalness,
            roughness: roughness,
            renk: color,
            bağlantı: link,
            yeniSekmede: object.userData.newTab,
          }
        );

        return true; // Başarılı işlem
      } else {
        // Hata mesajı
        console.warn(`Nesne bulunamadı - Ad: ${name}, ID: ${id}`);
        return false; // Başarısız işlem
      }
    } else {
      console.warn("Model yüklenmedi");
      return false; // Model yok
    }
  }

  //#region Handle keydown events

  onKeyDown(event) {
    if (event.key === "q" || event.key === "Q") {
      // Bir nesneyi GSAP ile ayarladıktan sonra

      // Normal stil özelliklerini kontrol et
      console.log("Style Properties:");
      console.log("Left:", this.element.style.left);
      console.log("Top:", this.element.style.top);
      console.log("Width:", this.element.style.width);
      console.log("Height:", this.element.style.height);
      console.log("Transform:", this.element.style.transform);

      // GSAP'nin kendi getter metodlarını kullan
      console.log("GSAP Values:");
      console.log("X:", gsap.getProperty(this.element, "x"));
      console.log("Y:", gsap.getProperty(this.element, "y"));
      console.log("Width:", gsap.getProperty(this.element, "width"));
      console.log("Height:", gsap.getProperty(this.element, "height"));
      console.log("Rotation:", gsap.getProperty(this.element, "rotation"));
    }

    if (event.key === "e" || event.key === "E") {
      let testData = JSON.parse(localStorage.getItem("clone"));

      // e.rotation, e.quaternion ve e.aspectRatio gibi deÄŸerleri gÃ¼ncelleme
      let eRotation = testData.cameraRotation; // Kamera rotasÄ± (Euler)
      let eQuaternion = testData.cameraQuaternion; // Kamera quaternion'u
      let eAspectRatio = testData.cameraAspectRatio; // Kamera aspect ratio

      // 1. Kamera pozisyonunu ayarlama
      this.camera.position.set(
        testData.cameraX,
        testData.cameraY,
        testData.cameraZ
      );

      this.orbit.target.set(
        testData.target.x,
        testData.target.y,
        testData.target.z
      );

      // 2. Kamera rotasÄ±nÄ± (Euler) ayarlama
      this.camera.rotation.set(eRotation.x, eRotation.y, eRotation.z);

      // 3. Kamera quaternion'unu ayarlama
      this.camera.quaternion.set(
        eQuaternion.x,
        eQuaternion.y,
        eQuaternion.z,
        eQuaternion.w
      );

      // 4. Kamera aspect ratio'sunu ayarlama ve projeksiyon matrisini gÃ¼ncelleme
      this.camera.aspect = eAspectRatio;
      this.camera.updateProjectionMatrix();
    }

    if (
      event.key === " " ||
      event.key === "ArrowUp" ||
      event.key === "ArrowDown"
    ) {
      // Kısa süre bekleyerek kaydırma işleminin tamamlanmasını bekleyelim
      setTimeout(() => {
        if (this.hasAnimations && this.gui && this.selected) {
          this.setupAnimationGUI();
        }
      }, 100);
    }
  }

  onWindowResize() {
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
  }

  animate(time) {
    // Animasyon mikseri varsa güncelle
    if (this.mixer) {
      const deltaTime = (time - (this.lastTime || time)) * 0.001; // saniyeye çevir
      this.lastTime = time;
      this.mixer.update(deltaTime);
    }

    // Sahneyi render et
    this.renderer.render(this.scene, this.camera);

    // Kontrolleri güncelle
    if (this.modelTransform) this.modelTransform.update();
    if (this.orbit) this.orbit.update();
  }

  /**
   * 2. playAnimation fonksiyonunu düzeltin
   */
  /**
   * 2. playAnimation fonksiyonunu düzeltin
   */
  playAnimation(index, timeScale = 1.0, loop = true) {
    if (
      !this.hasAnimations ||
      !this.animationActions ||
      index >= this.animationActions.length
    ) {
      console.warn("Animasyon bulunamadı veya geçersiz indeks:", index);
      return false;
    }

    // Eğer GUI'den animasyon kapatılmışsa hiçbir şey yapma
    if (this.guiParams && this.guiParams.animationEnabled === false) {
      return false;
    }

    // Eğer aynı animasyon zaten çalışıyorsa, sadece devam et
    if (this.currentAnimationIndex === index) {
      const action = this.animationActions[index];
      if (action.paused) {
        action.paused = false;
      }
      action.setEffectiveTimeScale(timeScale);

      // Döngü ayarını güncelle
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);

      return true;
    }

    console.log(
      "Yeni animasyon başlatılıyor:",
      index,
      "Zaman Ölçeği:",
      timeScale,
      "Döngü:",
      loop ? "Açık" : "Kapalı"
    );

    // Önceki tüm animasyonları durdur
    for (let i = 0; i < this.animationActions.length; i++) {
      if (i !== index) {
        this.animationActions[i].stop();
      }
    }

    // Seçilen animasyonu oynat
    const action = this.animationActions[index];

    // Animasyon daha önce oynatılmamışsa veya tamamlanmışsa reset
    if (!action.isRunning()) {
      action.reset();
    }

    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(1.0);
    action.paused = false;

    // Döngü ayarını belirle
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce);

    // loop=false ise, animasyon sonunda kalsın
    if (!loop) {
      action.clampWhenFinished = true;
    }

    action.play();
    this.currentAnimationIndex = index;

    return true;
  }

  /**
   * 6. ensureAnimationIsPlaying fonksiyonunu düzeltin
   */
  ensureAnimationIsPlaying() {
    if (!this.hasAnimations) return;

    // Mevcut scroll pozisyonuna göre hangi animasyonun çalışması gerektiğini belirle
    let animationToPlay = 0;

    if (this.points.length > 0) {
      // En yakın noktayı bul
      let closestPoint = 0;
      let minDistance = Number.MAX_VALUE;
      const currentScroll =
        window.scrollY || document.documentElement.scrollTop;

      for (let i = 0; i < this.points.length; i++) {
        const distance = Math.abs(this.points[i].pertence - currentScroll);
        if (distance < minDistance) {
          minDistance = distance;
          closestPoint = i;
        }
      }

      // En yakın noktanın animasyon indeksini al
      if (this.points[closestPoint] && this.points[closestPoint].animation) {
        animationToPlay = this.points[closestPoint].animation.index || 0;
      }
    } else if (
      this.guiParams &&
      this.guiParams.currentAnimation !== undefined
    ) {
      // Nokta yoksa GUI'den animasyon indeksini al
      animationToPlay = this.guiParams.currentAnimation;
    }

    // GUI'den animasyon kapatılmışsa, hiçbir şey yapma
    if (this.guiParams && this.guiParams.animationEnabled === false) {
      return;
    }

    // Hiçbir animasyon çalışmıyorsa veya mevcut animasyon duraklatılmışsa başlat
    if (this.currentAnimationIndex === -1) {
      this.playAnimation(animationToPlay, 1.0);
    } else if (
      this.animationActions[this.currentAnimationIndex] &&
      this.animationActions[this.currentAnimationIndex].paused
    ) {
      // Mevcut animasyon duraklatılmışsa, devam ettir
      this.animationActions[this.currentAnimationIndex].paused = false;
    } else if (this.currentAnimationIndex !== animationToPlay) {
      // Farklı bir animasyona geçiş yapılması gerekiyorsa
      this.playAnimation(animationToPlay, 1.0);
    }
  }

  /**
   * 1. stopAnimation fonksiyonunu değiştir
   *
   * Bu fonksiyon animasyonları durdurmak yerine, sadece animasyonlar arası geçiş yapacak şekilde değiştirilmelidir.
   */

  // Orijinal stopAnimation fonksiyonu:
  stopAnimation(index, fadeOutDuration = 0) {
    if (!this.hasAnimations || !this.animationActions) return;

    if (index === undefined) {
      // Tüm animasyonları durdur
      this.animationActions.forEach((action) => {
        action.stop();
      });
      this.currentAnimationIndex = -1;
      console.log("Tüm animasyonlar durduruldu.");
    } else if (index >= 0 && index < this.animationActions.length) {
      // Belirli bir animasyonu durdur
      this.animationActions[index].stop();
      if (this.currentAnimationIndex === index) {
        this.currentAnimationIndex = -1;
      }
      console.log(`'${this.animationNames[index]}' animasyonu durduruldu.`);
    }
  }

  // Yeni switchAnimation fonksiyonu:
  switchAnimation(index, fadeOutDuration = 0) {
    if (!this.hasAnimations || !this.animationActions) return;

    // Mevcut animasyonu değiştir
    if (index >= 0 && index < this.animationActions.length) {
      // Önceki animasyonu durdur
      if (this.currentAnimationIndex !== -1) {
        this.animationActions[this.currentAnimationIndex].stop();
      }

      // Yeni animasyonu başlat
      const action = this.animationActions[index];
      action.reset();
      action.setEffectiveWeight(1.0);
      action.play();
      this.currentAnimationIndex = index;

      console.log(`Animasyon '${this.animationNames[index]}' geçildi.`);
    }
  }


  // setupAnimationGUI fonksiyonunu düzeltme - destroy yerine removeFolder kullan

  /**
   * 3. setupAnimations fonksiyonunu düzeltin
   */
  setupAnimations(animationClips) {
    if (!animationClips || animationClips.length === 0) {
      this.hasAnimations = false;
      return;
    }

    this.hasAnimations = true;
    this.animations = animationClips;
    this.mixer = new THREE.AnimationMixer(this.model);

    // Tüm animasyonları dizide sakla ama başlatma
    this.animationActions = [];
    this.animationNames = [];

    animationClips.forEach((clip, index) => {
      const action = this.mixer.clipAction(clip);
      action.clampWhenFinished = true; // Animasyon bittiğinde son karede kal
      action.setLoop(THREE.LoopRepeat); // Varsayılan olarak döngüye al
      this.animationActions.push(action);
      this.animationNames.push(clip.name || `Animasyon ${index}`);

      // Animasyonları başlatma, sadece hazırla
      action.setEffectiveWeight(0); // Ağırlığı sıfır yap
      action.paused = true; // Duraklatılmış olarak başlat
    });

    // Tüm animasyon kontrolleri için GUI'yi oluştur
    this.setupAnimationGUI();

    // Animasyon verilerini noktalara ekle
    this.initializePointAnimationData();

    console.log(
      `${this.animationNames.length} animasyon yüklendi:`,
      this.animationNames
    );
  }

  updateCurrentPointAnimationData() {
    if (!this.hasAnimations) return;

    // Nokta yoksa sadece firstPointAnimation'ı güncelle
    if (!this.points || this.points.length === 0) {
      this.firstPointAnimation.enabled = this.guiParams.animationEnabled;
      this.firstPointAnimation.index = this.guiParams.currentAnimation;
      this.firstPointAnimation.speed = this.guiParams.animationSpeed || 1.0;
      this.firstPointAnimation.loop = this.guiParams.loop;

      // Animasyonu hemen uygula
      if (this.firstPointAnimation.enabled) {
        this.playAnimation(
          this.firstPointAnimation.index,
          this.firstPointAnimation.speed
        );

        // Döngü ayarını da uygula
        if (this.animationActions[this.firstPointAnimation.index]) {
          this.animationActions[this.firstPointAnimation.index].setLoop(
            this.firstPointAnimation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }
      } else {
        // Animasyon devre dışıysa, çalışan animasyonu durdur
        if (this.currentAnimationIndex !== -1) {
          this.stopAnimation(this.currentAnimationIndex);
        }
      }

      console.log("firstPointAnimation güncellendi:", this.firstPointAnimation);
      return; // Erken çık, setAnimationForPoint çağırma!
    }

    // Mevcut scroll pozisyonuna göre aktif noktayı bul
    let activePointIndex = -1;

    // Eğer GUI'de nokta seçici varsa, seçili noktayı kullan
    if (this.guiParams && this.guiParams.selectedPoint !== undefined) {
      activePointIndex = this.guiParams.selectedPoint;
    } else {
      // Aksi halde mevcut scroll pozisyonuna en yakın noktayı bul
      for (let i = 0; i < this.points.length; i++) {
        const point = this.points[i];
        if (Math.abs(point.pertence - scrollPertence) <= 10) {
          activePointIndex = i;
          break;
        }
      }
    }

    if (activePointIndex >= 0 && activePointIndex < this.points.length) {
      // İlk noktanın animasyon ayarlarını güncelle
      if (activePointIndex === 0) {
        this.firstPointAnimation.enabled =
          this.guiParams.animationEnabled !== false;
        this.firstPointAnimation.index = this.guiParams.currentAnimation;
        this.firstPointAnimation.speed = this.guiParams.animationSpeed || 1.0;
        this.firstPointAnimation.loop = this.guiParams.loop !== false;
      }

      // Seçili noktanın animasyon verilerini güncelle
      if (!this.points[activePointIndex].animation) {
        this.points[activePointIndex].animation = {};
      }

      this.points[activePointIndex].animation = {
        enabled: this.guiParams.animationEnabled !== false,
        index: this.guiParams.currentAnimation,
        speed: this.guiParams.animationSpeed || 1.0,
        loop: this.guiParams.loop !== false,
        time: this.mixer ? this.mixer.time : 0,
      };

      this.updateData(); // Veritabanını güncelle
      console.log(
        `Nokta ${activePointIndex} animasyon verileri güncellendi:`,
        this.points[activePointIndex].animation
      );
    } else if (this.points.length > 0) {
      // Aktif nokta bulunamadıysa, ilk noktayı güncelle
      if (!this.points[0].animation) {
        this.points[0].animation = {};
      }

      this.points[0].animation = {
        enabled: this.guiParams.animationEnabled !== false,
        index: this.guiParams.currentAnimation,
        speed: this.guiParams.animationSpeed || 1.0,
        loop: this.guiParams.loop !== false,
        time: this.mixer ? this.mixer.time : 0,
      };

      // firstPointAnimation'ı da güncelle
      this.firstPointAnimation.enabled =
        this.guiParams.animationEnabled !== false;
      this.firstPointAnimation.index = this.guiParams.currentAnimation;
      this.firstPointAnimation.speed = this.guiParams.animationSpeed || 1.0;
      this.firstPointAnimation.loop = this.guiParams.loop !== false;

      this.updateData();
      console.log(
        "İlk nokta animasyon verileri güncellendi:",
        this.points[0].animation
      );
    }
  }

  updateAnimationGUIOnScroll() {
    if (
      this.hasAnimations &&
      this.gui &&
      $(this.element).hasClass("selected")
    ) {
      // Animasyon paneli açıksa kaydırma sırasında güncelle
      if (
        this.gui.__folders["Animasyonlar"] &&
        this.gui.__folders["Animasyonlar"].__ul.style.height !== "0px"
      ) {
        this.setupAnimationGUI();
      }
    }
  }

  /**
   * 9. updateSelectedPointAnimationData fonksiyonunu düzeltin
   */
  updateSelectedPointAnimationData() {
    if (!this.hasAnimations || !this.points || !this.selected) return;

    // Seçili noktayı bul
    let selectedPointIndex = -1;

    // Eğer GUI'de nokta seçici varsa, seçili noktayı kullan
    if (this.guiParams && this.guiParams.selectedPoint !== undefined) {
      selectedPointIndex = this.guiParams.selectedPoint;
    } else {
      // Aksi halde mevcut scroll pozisyonuna en yakın noktayı bul
      for (let i = 0; i < this.points.length; i++) {
        const point = this.points[i];
        if (Math.abs(point.pertence - scrollPertence) <= 10) {
          selectedPointIndex = i;
          break;
        }
      }
    }

    if (selectedPointIndex >= 0) {
      // İlk noktanın animasyon ayarlarını güncelle
      if (selectedPointIndex === 0) {
        this.firstPointAnimation.enabled =
          this.guiParams.animationEnabled !== false;
        this.firstPointAnimation.index = this.guiParams.currentAnimation;
        this.firstPointAnimation.speed = this.guiParams.animationSpeed || 1.0;
        this.firstPointAnimation.loop = this.guiParams.loop !== false;
      }

      // Seçili noktanın animasyon verilerini güncelle
      this.points[selectedPointIndex].animation = {
        enabled: this.guiParams.animationEnabled !== false,
        index: this.guiParams.currentAnimation,
        speed: this.guiParams.animationSpeed || 1.0,
        loop: this.guiParams.loop !== false,
        time: this.mixer ? this.mixer.time : 0,
      };

      this.updateData(); // Veritabanını güncelle
      console.log(
        `Nokta ${selectedPointIndex} animasyon verileri güncellendi.`
      );
    }
  }

  handleInitialDisplay() {
    if (this.points.length === 0) return;

    // İlk veya en yakın noktanın verilerini al
    let pointToUse;
    let currentScroll = window.scrollY || window.pageYOffset;

    // Mevcut scroll pozisyonuna en yakın noktayı bul
    let closestPointIndex = 0;
    let minDistance = Number.MAX_VALUE;

    for (let i = 0; i < this.points.length; i++) {
      const distance = Math.abs(this.points[i].pertence - currentScroll);
      if (distance < minDistance) {
        minDistance = distance;
        closestPointIndex = i;
      }
    }

    pointToUse = this.points[closestPointIndex];

    // Modeli göster
    gsap.set(this.element, {
      x: pointToUse.x,
      y: pointToUse.y,
      width: pointToUse.width,
      height: pointToUse.height,
      opacity: pointToUse.opacity,
      rotation: pointToUse.rotate,
    });

    // Kamera pozisyonunu ayarla
    this.camera.position.set(
      pointToUse.cameraX || 0,
      pointToUse.cameraY || 0,
      pointToUse.cameraZ || 5
    );

    // Kamera rotasyonunu ayarla
    if (pointToUse.cameraRotation) {
      this.camera.rotation.set(
        pointToUse.cameraRotation.x,
        pointToUse.cameraRotation.y,
        pointToUse.cameraRotation.z
      );
    }

    // Kamera quaternionu ayarla
    if (pointToUse.cameraQuaternion) {
      this.camera.quaternion.set(
        pointToUse.cameraQuaternion.x,
        pointToUse.cameraQuaternion.y,
        pointToUse.cameraQuaternion.z,
        pointToUse.cameraQuaternion.w
      );
    }

    // Orbit hedefini ayarla
    if (pointToUse.target) {
      this.orbit.target.set(
        pointToUse.target.x,
        pointToUse.target.y,
        pointToUse.target.z
      );
    }

    // Işıklandırma profilini ayarla
    if (pointToUse.lightingPreset) {
      this.currentLightingPreset = pointToUse.lightingPreset;
      this.applyLightingPreset(this.currentLightingPreset);
    }

    // Alt nesneleri ayarla
    if (pointToUse.subs && pointToUse.subs.length > 0) {
      pointToUse.subs.forEach((sub) => {
        this.setPositionByIdAndName(
          sub.id,
          sub.name,
          new THREE.Vector3(sub.position.x, sub.position.y, sub.position.z),
          sub.metalness || 0.5,
          sub.roughness || 0.5,
          sub.color ? `#${sub.color}` : "#ffffff",
          sub.link || "",
          sub.newTab === true
        );
      });
    }

    // Animasyonu başlat
    if (this.hasAnimations) {
      if (this.firstPointAnimation.enabled) {
        this.playAnimation(
          this.firstPointAnimation.index,
          this.firstPointAnimation.speed
        );

        const action = this.animationActions[this.firstPointAnimation.index];
        if (action) {
          action.setLoop(
            this.firstPointAnimation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }
      } else if (pointToUse.animation && pointToUse.animation.enabled) {
        this.playAnimation(
          pointToUse.animation.index,
          pointToUse.animation.speed
        );

        const action = this.animationActions[pointToUse.animation.index];
        if (action) {
          action.setLoop(
            pointToUse.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }
      }
    }

    // Kamerayı ve sahnedeki değişimleri güncelle
    this.orbit.update();
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);

    this._log("Model başlangıç ayarları yapıldı");
  }

  /**
   * 8. animateModelBetweenPoints fonksiyonunu düzeltin
   */
  animateModelBetweenPoints(startPoint, endPoint, progress) {
    if (!this.hasAnimations) return;

    // Animasyon nesnelerini kontrol et
    const startAnim = startPoint.animation;

    // Sadece başlangıç noktasının animasyonunu kullan
    if (startAnim && startAnim.enabled) {
      const animIndex = startAnim.index !== undefined ? startAnim.index : 0;

      // Eğer farklı bir animasyona geçiyorsak
      if (this.currentAnimationIndex !== animIndex) {
        console.log(
          "Animasyon değişiyor:",
          this.currentAnimationIndex,
          "->",
          animIndex
        );

        // Mevcut animasyonu durdur
        if (this.currentAnimationIndex !== -1) {
          this.animationActions[this.currentAnimationIndex].stop();
        }

        // Yeni animasyonu başlat
        if (this.animationActions[animIndex]) {
          const action = this.animationActions[animIndex];
          action.reset();
          action.setEffectiveTimeScale(startAnim.speed || 1.0);
          action.setEffectiveWeight(1.0);
          action.setLoop(startAnim.loop ? THREE.LoopRepeat : THREE.LoopOnce);
          action.play();

          this.currentAnimationIndex = animIndex;
        }
      }
      // Aynı animasyon zaten çalışıyorsa, sadece devam etmesine izin ver
      // Hiçbir şey yapmaya gerek yok
    }
  }

  //#endregion

  //#region 2d

  /**
   * 7. scrollAnimationControl fonksiyonunu düzeltin
   */
  scrollAnimationControl() {
    if (!this.hasAnimations || this.points.length === 0) return;

    // Throttling uygulayalım
    if (this._lastScrollCheck && Date.now() - this._lastScrollCheck < 100) {
      return; // 100ms içinde tekrar kontrol etme
    }
    this._lastScrollCheck = Date.now();

    // Mevcut scroll pozisyonunu al
    const currentScroll = window.scrollY || document.documentElement.scrollTop;

    // Hangi noktalar arasında olduğumuzu bul
    let currentIndex = -1;

    for (let i = 0; i < this.points.length - 1; i++) {
      if (
        currentScroll >= this.points[i].pertence &&
        currentScroll < this.points[i + 1].pertence
      ) {
        currentIndex = i;
        break;
      }
    }

    // Eğer hala bir aralık bulunamadıysa (son noktadan sonra veya ilk noktadan önce)
    if (currentIndex === -1) {
      // En yakın noktayı bul
      let closestPoint = 0;
      let minDistance = Number.MAX_VALUE;

      for (let i = 0; i < this.points.length; i++) {
        const distance = Math.abs(this.points[i].pertence - currentScroll);
        if (distance < minDistance) {
          minDistance = distance;
          closestPoint = i;
        }
      }

      // En yakın noktanın animasyonunu kontrol et
      const point = this.points[closestPoint];

      if (point.animation && point.animation.enabled) {
        // Animasyon indeksi değiştiyse yeni animasyonu başlat
        const animIndex = point.animation.index || 0;

        // Animasyon değiştiyse, yeni animasyonu sadece bir kez başlat
        if (
          this.currentAnimationIndex !== animIndex &&
          this._lastAnimIndex !== animIndex
        ) {
          this._lastAnimIndex = animIndex; // Son animasyon indeksini kaydet

          console.log(
            "En yakın nokta animasyonu değişiyor:",
            this.currentAnimationIndex,
            "->",
            animIndex
          );

          this.playAnimation(animIndex, point.animation.speed || 1.0);

          // Ayrıca döngü ayarını da uygula
          if (this.animationActions[animIndex]) {
            this.animationActions[animIndex].setLoop(
              point.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce
            );
          }
        }
      }

      return;
    }

    // Aralık bulunduysa, o noktanın animasyonunu oynat
    const pointToUse = this.points[currentIndex]; // Her zaman şu anki noktayı kullan

    if (pointToUse.animation && pointToUse.animation.enabled) {
      const animIndex = pointToUse.animation.index || 0;
      const animSpeed = pointToUse.animation.speed || 1.0;
      const animLoop = pointToUse.animation.loop !== false; // Açıkça false değilse true kabul et

      if (
        this.currentAnimationIndex !== animIndex &&
        this._lastAnimIndex !== animIndex
      ) {
        this._lastAnimIndex = animIndex;

        console.log(
          "Animasyon değişiyor:",
          this.currentAnimationIndex,
          "->",
          animIndex,
          "Hız:",
          animSpeed,
          "Döngü:",
          animLoop ? "Açık" : "Kapalı"
        );

        this.playAnimation(animIndex, animSpeed);

        // DÖNGÜ AYARINI UYGULA
        if (this.animationActions[animIndex]) {
          this.animationActions[animIndex].setLoop(
            animLoop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }
      }
      // Aynı animasyonda döngü/hız değişimi varsa güncelle
      else if (
        this.currentAnimationIndex === animIndex &&
        this.animationActions[animIndex]
      ) {
        const currentSpeed =
          this.animationActions[animIndex].getEffectiveTimeScale();
        const currentLoop = this.animationActions[animIndex]._loopCount !== 1; // LoopOnce = 1 kez çalma

        // Hız değişimini kontrol et
        if (Math.abs(currentSpeed - animSpeed) > 0.01) {
          this.animationActions[animIndex].setEffectiveTimeScale(animSpeed);
        }

        // Döngü değişimini kontrol et
        if (currentLoop !== animLoop) {
          this.animationActions[animIndex].setLoop(
            animLoop ? THREE.LoopRepeat : THREE.LoopOnce
          );
          console.log("Döngü ayarı güncellendi:", animLoop ? "Açık" : "Kapalı");
        }
      }
    }
  }

  pointMove(e) {
    var $rect = $("#points")[0].getBoundingClientRect();
    var x = e.clientX - $rect.left;

    var width = $rect.width;
    var xPercentage = Math.floor((x / width) * 100);
    var sliders = $(".points > input");
    sliders.each((si, se) => {
      if (Math.round(convertPercentageToPixel(xPercentage)) >= $(se).val()) {
        $(se).css("zIndex", 10);
        $(se).off("input");
        $(se).on("input", (e) => {
          let currentValue = parseFloat(e.target.value);
          switch (si) {
            case 0:
              let next = parseInt(sliders[si + 1].value) - 10;
              se.value = clamp(currentValue, 0, next);
              break;
            case sliders.length - 1:
              let prev = parseInt(sliders[si - 1].value) + 10;
              se.value = clamp(
                currentValue,
                prev,
                document.documentElement.scrollHeight
              );
              break;
            default:
              let previus = parseInt(sliders[si - 1].value) + 10;
              let nextValue = parseInt(sliders[si + 1].value) - 10;
              se.value = clamp(currentValue, previus, nextValue);
              break;
          }
        });
        if ($(this.element).hasClass("selected")) {
          this.points[si].pertence = parseFloat(se.value);
        }
      } else {
        se.style.zIndex = 0;
        se.classList.remove("active");
      }
    });
  }

  pointUp(e) {
    if ($(this.element).hasClass("selected")) {
      this.updateData();
      this.createGSAP();
    }
  }

  createGSAP(preserveAnimation = false, selectedPointIndex = -1) {
    $(this.element).css({
      left: 0 + "px",
      top: 0 + "px",
    });
    $(".points").empty();

    gsap.registerPlugin(ScrollTrigger);
    gsap.killTweensOf(this.element);

    // createGSAP fonksiyonunda, her nokta için animasyon koruma kodu

    if (preserveAnimation && selectedPointIndex !== -1 && this.hasAnimations) {
      // Seçilen noktanın animasyon ayarları
      const currentPoint = this.points[selectedPointIndex];

      if (currentPoint && currentPoint.animation) {
        const animIndex = currentPoint.animation.index;
        const animEnabled = currentPoint.animation.enabled;
        const animSpeed = currentPoint.animation.speed || 1.0;
        const animLoop = currentPoint.animation.loop !== false;
        const animTime = currentPoint.animation.time;

        // Eğer noktada animasyon etkinse, başlat
        if (animEnabled && this.animationActions[animIndex]) {
          const action = this.animationActions[animIndex];

          // Diğer animasyonların ağırlığını azalt
          this.animationActions.forEach((a, idx) => {
            if (idx !== animIndex) {
              a.setEffectiveWeight(0.1);
            }
          });

          // Bu noktanın animasyonunu tam ağırlıkla ayarla
          action.setEffectiveWeight(1.0);
          action.setEffectiveTimeScale(animSpeed);
          action.setLoop(animLoop ? THREE.LoopRepeat : THREE.LoopOnce);

          // Eğer animasyon daha önce başlatılmadıysa başlat
          if (!action.isRunning()) {
            action.play();
          }

          // Animasyonu kaldığı yerden devam ettir
          if (this.mixer && animTime > 0) {
            this.mixer.setTime(animTime);
          }

          this.currentAnimationIndex = animIndex;
        } else {
          // Animasyon devre dışıysa, mevcut animasyonu çok düşük hızda çalıştır (donmuş gibi)
          if (
            this.currentAnimationIndex !== -1 &&
            this.animationActions[this.currentAnimationIndex]
          ) {
            this.animationActions[
              this.currentAnimationIndex
            ].setEffectiveTimeScale(0.0001);
          }
        }

        // GUI'yi güncelle
        if (this.gui && this.guiParams) {
          this.guiParams.animationEnabled = animEnabled;
          this.guiParams.currentAnimation = animIndex;
          this.guiParams.animationSpeed = animSpeed;
          this.guiParams.loop = animLoop;

          // GUI kontrollerini güncelle
          this.updateGUIControllers();
        }
      }
    }

    // Orbit Controls için damping aktifleştirme
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.05; // Yumuşaklık faktörü

    // Her nokta için son animasyon kontrolü zamanını takip etmek için kullan
    if (!this._lastUpdateTimes) {
      this._lastUpdateTimes = new Map();
    }

    // Animasyon değişikliklerini takip etmek için
    if (this._prevAnimIndex === undefined) {
      this._prevAnimIndex = this.currentAnimationIndex;
    }

    this.points.forEach((e, i) => {
      if (i + 1 < this.points.length) {
        gsap.fromTo(
          this.element,
          {
            x: e.x,
            y: e.y,
            width: e.width + "px",
            height: e.height + "px",
            opacity: e.opacity,
            rotate: e.rotate,
          },
          {
            x: this.points[i + 1].x,
            y: this.points[i + 1].y,
            width: this.points[i + 1].width + "px",
            height: this.points[i + 1].height + "px",
            opacity: this.points[i + 1].opacity,
            rotate: this.points[i + 1].rotate,
            scrollTrigger: {
              scrub: true, // Yumuşak geçiş için scrub'ı true yaptık
              start: `${convertPixelToPercentage(
                e.pertence
              )}% ${convertPixelToPercentage(e.pertence)}%`,
              end: `${convertPixelToPercentage(
                this.points[i + 1].pertence
              )}% ${convertPixelToPercentage(this.points[i + 1].pertence)}%`,
              markers: false,
              onUpdate: ({ progress }) => {
                if ($(this.element).hasClass("selected")) {
                  this.getSelectedInformation();

                  if (this.hasAnimations) {
                    // şu anki ve bir sonraki noktayı al
                    const currentPoint = e;

                    // Animation status tracking for this point pair
                    const pointPairKey = `${i}-${i + 1}`;

                    // Throttling için
                    const now = Date.now();
                    const lastTime =
                      this._lastUpdateTimes.get(pointPairKey) || 0;

                    // Her noktanın kendi animasyonunu kullan
                    if (
                      currentPoint.animation &&
                      currentPoint.animation.enabled
                    ) {
                      // Throttling uygula - çok sık çağrılmaması için
                      if (now - lastTime > 200) {
                        // 200ms aralıklarla kontrol et
                        this._lastUpdateTimes.set(pointPairKey, now);

                        const animIndex = currentPoint.animation.index;
                        const animSpeed = currentPoint.animation.speed || 1.0;
                        const animLoop = currentPoint.animation.loop !== false;

                        // Mevcut animasyon durumunu kontrol et
                        const isCurrentAnimationPlaying =
                          this.currentAnimationIndex !== -1 &&
                          this.animationActions[this.currentAnimationIndex] &&
                          !this.animationActions[this.currentAnimationIndex]
                            .paused;

                        // Mevcut animasyon tamamlandı mı?
                        const isCurrentAnimationFinished =
                          this.currentAnimationIndex !== -1 &&
                          this.animationActions[this.currentAnimationIndex] &&
                          this.animationActions[this.currentAnimationIndex]
                            .paused &&
                          !this.animationActions[this.currentAnimationIndex]
                            ._looping;

                        // Aşağıdaki durumlardan biri oluştuğunda yeni animasyonu başlat:
                        // 1. Farklı bir animasyon seçilmişse
                        // 2. Mevcut animasyon tamamlanmışsa ve tekrar başlatılması gerekiyorsa
                        // 3. Şu anda hiç animasyon oynamıyorsa
                        if (
                          this._prevAnimIndex !== animIndex ||
                          isCurrentAnimationFinished ||
                          this.currentAnimationIndex === -1
                        ) {
                          this._prevAnimIndex = animIndex; // Yeni durumu kaydet

                          console.log(
                            "Animasyon değişiyor veya yeniden başlatılıyor:",
                            this.currentAnimationIndex,
                            "->",
                            animIndex,
                            "Hız:",
                            animSpeed,
                            "Döngü:",
                            animLoop ? "Açık" : "Kapalı"
                          );

                          // Yeni animasyonu başlat
                          this.playAnimation(animIndex, animSpeed, animLoop);
                        }
                        // Aynı animasyon devam ediyorsa, hız veya döngü değişikliği kontrolü
                        else if (
                          this.currentAnimationIndex === animIndex &&
                          isCurrentAnimationPlaying
                        ) {
                          const action = this.animationActions[animIndex];

                          // Hız değiştiyse güncelle
                          if (
                            Math.abs(
                              action.getEffectiveTimeScale() - animSpeed
                            ) > 0.01
                          ) {
                            action.setEffectiveTimeScale(animSpeed);
                            console.log(
                              "Animasyon hızı güncellendi:",
                              animSpeed
                            );
                          }

                          // Döngü modu için, ideal olarak yeni animasyon başlatmak gerekir
                          // ancak burada çalışan animasyonun döngü modunu değiştirelim (bazen beklenmedik davranışlara yol açabilir)
                          const currentLoopMode =
                            action.loop === THREE.LoopRepeat;
                          if (currentLoopMode !== animLoop) {
                            action.setLoop(
                              animLoop ? THREE.LoopRepeat : THREE.LoopOnce
                            );
                            console.log(
                              "Animasyon döngü modu değiştirildi:",
                              animLoop ? "Döngü Açık" : "Döngü Kapalı"
                            );
                          }
                        }
                      }
                    } else {
                      // Animasyon etkin değilse durdur
                      // Burada da throttling uygula
                      if (
                        now - lastTime > 200 &&
                        this.currentAnimationIndex !== -1
                      ) {
                        this._lastUpdateTimes.set(pointPairKey, now);

                        // Animasyonu durdur
                        this.stopAnimation(this.currentAnimationIndex);

                        // Animasyon durduktan sonra, çok kısa bir süre bekleyip başka bir nokta animasyonu kontrol et
                        setTimeout(() => {
                          // Mevcut scroll pozisyonuna en yakın noktayı bul
                          const currentScroll =
                            window.scrollY ||
                            document.documentElement.scrollTop;
                          let closestPointIndex = -1;
                          let minDistance = Number.MAX_VALUE;

                          for (let j = 0; j < this.points.length; j++) {
                            const distance = Math.abs(
                              this.points[j].pertence - currentScroll
                            );
                            if (distance < minDistance) {
                              minDistance = distance;
                              closestPointIndex = j;
                            }
                          }

                          // Eğer aktif bir nokta bulunursa ve animasyonu varsa kontrol et
                          if (closestPointIndex !== -1) {
                            const point = this.points[closestPointIndex];
                            if (
                              point.animation &&
                              point.animation.enabled &&
                              this._prevAnimIndex !== point.animation.index
                            ) {
                              // Yeni animasyonu başlat
                              this._prevAnimIndex = point.animation.index;
                              this.playAnimation(
                                point.animation.index,
                                point.animation.speed || 1.0,
                                point.animation.loop !== false
                              );
                              console.log(
                                "Sonraki nokta animasyonu başlatıldı:",
                                point.animation.index
                              );
                            }
                          }
                        }, 100);
                      }
                    }
                  }

                  // createGSAP fonksiyonundaki GUI güncelleme kısmı
                  if (
                    this.hasAnimations &&
                    this.gui &&
                    this.gui.__folders["Animasyonlar"] &&
                    this.gui.__folders["Animasyonlar"].__ul.style.height !==
                      "0px"
                  ) {
                    // GUI'yi yavaş güncelleme için basit throttling uygula
                    const now = Date.now();
                    if (
                      !this._lastGuiUpdateTime ||
                      now - this._lastGuiUpdateTime > 1000
                    ) {
                      // 1 saniyede bir güncelle (daha uzun süre)
                      this._lastGuiUpdateTime = now; // Farklı bir zamanlayıcı kullan

                      // GUI'yi komple yeniden oluşturmak yerine, sadece kontrol değerlerini güncelle
                      if (this.guiParams && this.gui) {
                        // Güncel animasyon değerlerini GUI parametrelerine uygula
                        if (
                          this.currentAnimationIndex !== -1 &&
                          this.points.length > 0
                        ) {
                          // Mevcut scroll pozisyonunu bul
                          const currentScroll =
                            window.scrollY ||
                            document.documentElement.scrollTop;

                          // Kendinden önceki (aktif) noktayı bul
                          let activePointIndex = -1;

                          // Noktaları tersine sırala ve ilk mevcut scroll'dan küçük olanı bul
                          for (let i = this.points.length - 1; i >= 0; i--) {
                            if (this.points[i].pertence <= currentScroll) {
                              activePointIndex = i;
                              break;
                            }
                          }

                          // Eğer hiçbir nokta bulunamazsa, ilk noktayı kullan
                          if (
                            activePointIndex === -1 &&
                            this.points.length > 0
                          ) {
                            activePointIndex = 0;
                          }

                          const closestPoint = this.points[activePointIndex];

                          if (closestPoint.animation) {
                            // GUI parametrelerini güncelle
                            this.guiParams.animationEnabled =
                              closestPoint.animation.enabled;
                            this.guiParams.currentAnimation =
                              closestPoint.animation.index;
                            this.guiParams.animationSpeed =
                              closestPoint.animation.speed || 1.0;
                            this.guiParams.loop =
                              closestPoint.animation.loop !== false;

                            // Sadece görüntülenen değerleri güncelle, tam olarak yeniden oluşturma
                            this.updateGUIControllers();
                          }
                        }
                      }
                    }
                  }

                  let cameraX = e.cameraX || 0;
                  let cameraY = e.cameraY || 0;
                  let cameraZ = e.cameraZ || 5;

                  let cameraX2 = this.points[i + 1].cameraX;
                  let cameraY2 = this.points[i + 1].cameraY;
                  let cameraZ2 = this.points[i + 1].cameraZ;

                  let nCAMX = THREE.MathUtils.lerp(cameraX, cameraX2, progress);
                  let nCAMY = THREE.MathUtils.lerp(cameraY, cameraY2, progress);
                  let nCAMZ = THREE.MathUtils.lerp(cameraZ, cameraZ2, progress);

                  let cameraMatrix1 = e.cameraMatrix;
                  let cameraMatrix2 = this.points[i + 1].cameraMatrix;
                  let orbitMatrix1 = e.orbitMatrix;
                  let orbitMatrix2 = this.points[i + 1].orbitMatrix;

                  // Matris interpolasyonu için güvenli kontrol
                  const interpolatedCameraMatrix =
                    cameraMatrix1.length === cameraMatrix2.length
                      ? cameraMatrix1.map((val, index) =>
                          THREE.MathUtils.lerp(
                            val,
                            cameraMatrix2[index],
                            progress
                          )
                        )
                      : cameraMatrix1;

                  const interpolatedOrbitMatrix =
                    orbitMatrix1.length === orbitMatrix2.length
                      ? orbitMatrix1.map((val, index) =>
                          THREE.MathUtils.lerp(
                            val,
                            orbitMatrix2[index],
                            progress
                          )
                        )
                      : orbitMatrix1;

                  this.camera.matrix.set(...interpolatedCameraMatrix);
                  this.orbit.object.matrix.set(...interpolatedOrbitMatrix);
                  this.camera.matrixWorldNeedsUpdate = true;
                  this.orbit.object.matrixWorldNeedsUpdate = true;

                  const startPointSubs = JSON.parse(JSON.stringify(e.subs));
                  const endPointSubs = JSON.parse(
                    JSON.stringify(this.points[i + 1].subs)
                  );

                  e.subs.forEach((e, x) => {
                    let subx = e.position.x;
                    let suby = e.position.y;
                    let subz = e.position.z;

                    let sub2x = this.points[i + 1].subs[x].position.x;
                    let sub2y = this.points[i + 1].subs[x].position.y;
                    let sub2z = this.points[i + 1].subs[x].position.z;

                    let nsubx = THREE.MathUtils.lerp(subx, sub2x, progress);
                    let nsuby = THREE.MathUtils.lerp(suby, sub2y, progress);
                    let nsubz = THREE.MathUtils.lerp(subz, sub2z, progress);

                    let submetal = this.points[i + 1].subs[x].metalness;
                    let nsubmetal = THREE.MathUtils.lerp(
                      e.metalness,
                      submetal,
                      progress
                    );

                    let subrough = this.points[i + 1].subs[x].roughness;
                    let nsubrough = THREE.MathUtils.lerp(
                      e.roughness,
                      subrough,
                      progress
                    );

                    let subcolor = this.points[i + 1].subs[x].color;
                    let nsubColor = this.lerpHexColor(
                      `#${e.color}`,
                      `#${subcolor}`,
                      progress
                    );

                    const newPosition = new THREE.Vector3(nsubx, nsuby, nsubz);
                    let linkToUse =
                      progress < 0.95
                        ? startPointSubs[x].link
                        : endPointSubs[x].link;
                    let newTabToUse =
                      progress < 0.95
                        ? startPointSubs[x].newTab
                        : endPointSubs[x].newTab;

                    // Make sure newTab is explicitly a boolean when setting it
                    this.setPositionByIdAndName(
                      e.id,
                      e.name,
                      newPosition,
                      nsubmetal,
                      nsubrough,
                      nsubColor,
                      linkToUse,
                      newTabToUse === true
                    );
                  });

                  this.camera.position.set(nCAMX, nCAMY, nCAMZ);

                  let eRotation = e.cameraRotation;
                  let eQuaternion = e.cameraQuaternion;
                  let eAspectRatio = e.cameraAspectRatio;

                  let eRotation2 = this.points[i + 1].cameraRotation;
                  let eQuaternion2 = this.points[i + 1].cameraQuaternion;
                  let eAspectRatio2 = this.points[i + 1].cameraAspectRatio;

                  let nRotationX = THREE.MathUtils.lerp(
                    eRotation.x,
                    eRotation2.x,
                    progress
                  );
                  let nRotationY = THREE.MathUtils.lerp(
                    eRotation.y,
                    eRotation2.y,
                    progress
                  );
                  let nRotationZ = THREE.MathUtils.lerp(
                    eRotation.z,
                    eRotation2.z,
                    progress
                  );

                  let nQuaternionX = THREE.MathUtils.lerp(
                    eQuaternion.x,
                    eQuaternion2.x,
                    progress
                  );
                  let nQuaternionY = THREE.MathUtils.lerp(
                    eQuaternion.y,
                    eQuaternion2.y,
                    progress
                  );
                  let nQuaternionZ = THREE.MathUtils.lerp(
                    eQuaternion.z,
                    eQuaternion2.z,
                    progress
                  );
                  let nQuaternionW = THREE.MathUtils.lerp(
                    eQuaternion.w,
                    eQuaternion2.w,
                    progress
                  );

                  let nAspectRatio = THREE.MathUtils.lerp(
                    eAspectRatio,
                    eAspectRatio2,
                    progress
                  );

                  let targetX = THREE.MathUtils.lerp(
                    e.target.x,
                    this.points[i + 1].target.x,
                    progress
                  );
                  let targetY = THREE.MathUtils.lerp(
                    e.target.y,
                    this.points[i + 1].target.y,
                    progress
                  );
                  let targetZ = THREE.MathUtils.lerp(
                    e.target.z,
                    this.points[i + 1].target.z,
                    progress
                  );

                  this.orbit.target.set(targetX, targetY, targetZ);

                  this.camera.rotation.set(nRotationX, nRotationY, nRotationZ);
                  this.camera.quaternion.set(
                    nQuaternionX,
                    nQuaternionY,
                    nQuaternionZ,
                    nQuaternionW
                  );

                  this.renderer.setSize(
                    this.element.clientWidth,
                    this.element.clientHeight
                  );

                  this.camera.aspect = nAspectRatio;
                  this.camera.updateProjectionMatrix();

                  $("#rotate").val(this.points[i + 1].rotate);

                  // Her karede orbit controls'u güncelle
                  this.orbit.update();

                  this.renderer.render(this.scene, this.camera);

                  if (e.lightingPreset && this.points[i + 1].lightingPreset) {
                    // Her zaman şu anki noktanın ışıklandırma profilini kullan
                    if (e.lightingPreset !== this.currentLightingPreset) {
                      this.currentLightingPreset = e.lightingPreset;
                      this.applyLightingPreset(this.currentLightingPreset);

                      // GUI'yi güncelle
                      if (this.guiParams) {
                        this.guiParams.lightPreset = this.currentLightingPreset;
                        this.updateGUIControllers();
                      }
                    }
                  }

                  if (this.guiParams) {
                    // x, y, width, height, opacity, angle gibi değerleri güncelle
                    let currentX = THREE.MathUtils.lerp(
                      e.x,
                      this.points[i + 1].x,
                      progress
                    );
                    let currentY = THREE.MathUtils.lerp(
                      e.y,
                      this.points[i + 1].y,
                      progress
                    );
                    let currentWidth = THREE.MathUtils.lerp(
                      e.width,
                      this.points[i + 1].width,
                      progress
                    );
                    let currentHeight = THREE.MathUtils.lerp(
                      e.height,
                      this.points[i + 1].height,
                      progress
                    );
                    let currentOpacity = THREE.MathUtils.lerp(
                      e.opacity,
                      this.points[i + 1].opacity,
                      progress
                    );
                    let currentRotate = THREE.MathUtils.lerp(
                      e.rotate,
                      this.points[i + 1].rotate,
                      progress
                    );

                    this.guiParams.x = currentX;
                    this.guiParams.y = currentY;
                    this.guiParams.width = currentWidth;
                    this.guiParams.height = currentHeight;
                    this.guiParams.opacity = currentOpacity;
                    this.guiParams.angle = currentRotate;

                    // GUI kontrollerini güncelle
                    this.updateGUIControllers();
                  }

                  if (this.lock == false) {
                    this.orbit.enabled = false;
                    $(this.element).draggable({
                      start: (e) => this.dragStart(e),
                      drag: (event, ui) => {
                        var scrollTop = $(window).scrollTop(); // Sayfa kaydırma miktarını al
                        ui.position.top += scrollTop; // Yükseklik değerine kaydırma ekle
                        this.getSelectedInformation();
                      },
                      stop: (e) => this.dragEnd(e),
                    });
                    $(this.element).resizable({
                      resize: () => {
                        this.getSelectedInformation();
                      },
                      stop: (e) => {
                        this.dragEnd(e);
                      },
                    });
                  }
                }
              },
            },
          }
        );
      } else {
        gsap.set(this.element, {
          x: e.x,
          y: e.y,
          width: e.width,
          height: e.height,
          opacity: e.opacity,
          rotation: e.rotate,
        });
      }
      this.createPoint(e.pertence);
    });

    // Sayfa açıldığında veya güncelleme sonrası mevcut noktanın animasyonunu başlat
    if (preserveAnimation && selectedPointIndex !== -1 && this.hasAnimations) {
      // Mevcut noktayı bul
      const currentPoint = this.points[selectedPointIndex];

      if (
        currentPoint &&
        currentPoint.animation &&
        currentPoint.animation.enabled
      ) {
        // Önceki tüm animasyonları durdur
        this.animationActions.forEach((action) => action.stop());

        // Bu noktanın animasyonunu başlat
        const animIndex = currentPoint.animation.index;
        const animSpeed = currentPoint.animation.speed;
        const animLoop = currentPoint.animation.loop;
        const animTime = currentPoint.animation.time;

        if (this.animationActions[animIndex]) {
          const action = this.animationActions[animIndex];
          action.setEffectiveTimeScale(animSpeed);
          action.setLoop(animLoop ? THREE.LoopRepeat : THREE.LoopOnce);
          action.play();

          // Animasyonu kaldığı yerden devam ettir
          if (this.mixer && animTime > 0) {
            this.mixer.setTime(animTime);
          }

          this.currentAnimationIndex = animIndex;
          this._prevAnimIndex = animIndex; // Önceki durumu da güncelle
          console.log(
            `Nokta ${selectedPointIndex} için animasyon kaldığı yerden devam ediyor:`,
            currentPoint.animation
          );
        }
      } else {
        // Bu noktada animasyon yoksa durdur
        this.stopAnimation(undefined);
      }
    } else if (this.points.length > 0 && this.hasAnimations) {
      // Mevcut scroll pozisyonunu bul
      const currentScroll =
        window.scrollY || document.documentElement.scrollTop;

      // En yakın noktayı bul
      let closestPointIndex = 0;
      let minDistance = Number.MAX_VALUE;

      for (let i = 0; i < this.points.length; i++) {
        const distance = Math.abs(this.points[i].pertence - currentScroll);
        if (distance < minDistance) {
          minDistance = distance;
          closestPointIndex = i;
        }
      }

      // En yakın noktanın animasyon ayarlarını kullan
      const closestPoint = this.points[closestPointIndex];

      if (closestPoint.animation && closestPoint.animation.enabled) {
        this.playAnimation(
          closestPoint.animation.index,
          closestPoint.animation.speed
        );
        const action = this.animationActions[closestPoint.animation.index];
        if (action) {
          action.setLoop(
            closestPoint.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );

          // Animasyonu kaldığı yerden devam ettir
          if (this.mixer && closestPoint.animation.time > 0) {
            this.mixer.setTime(closestPoint.animation.time);
          }
        }

        // Önceki durumu güncelle
        this._prevAnimIndex = closestPoint.animation.index;

        console.log(
          `En yakın nokta (${closestPointIndex}) için animasyon başlatıldı:`,
          closestPoint.animation
        );
      } else if (this.firstPointAnimation.enabled) {
        // Eğer en yakın noktanın animasyonu yoksa ve ilk nokta animasyonu etkinse
        this.playAnimation(
          this.firstPointAnimation.index,
          this.firstPointAnimation.speed
        );
        const action = this.animationActions[this.firstPointAnimation.index];
        if (action) {
          action.setLoop(
            this.firstPointAnimation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }

        // Önceki durumu güncelle
        this._prevAnimIndex = this.firstPointAnimation.index;

        console.log(
          "İlk nokta animasyonu başlatıldı:",
          this.firstPointAnimation
        );
      } else {
        // Hiçbir animasyon yoksa durdur
        this.stopAnimation(undefined);
      }
    }

    // Şu anki pozisyona en yakın noktayı bul ve ayarları uygula
    let foundPointIndex = this.points.findIndex(
      (point) =>
        Math.round(scrollPertence) >= Math.round(point.pertence) - 10 &&
        Math.round(scrollPertence) <= Math.round(point.pertence) + 10
    );

    if (foundPointIndex !== -1) {
      let currentPointData = this.points[foundPointIndex];
      gsap.set(this.element, {
        x: currentPointData.x,
        y: currentPointData.y,
        width: currentPointData.width,
        height: currentPointData.height,
        opacity: currentPointData.opacity,
        rotation: currentPointData.rotate,
      });
    } else if (this.points.length > 0 && this.hasAnimations) {
      // Mevcut scroll pozisyonunu bul
      const currentScroll =
        window.scrollY || document.documentElement.scrollTop;

      // En yakın noktayı bul
      let closestPointIndex = 0;
      let minDistance = Number.MAX_VALUE;

      for (let i = 0; i < this.points.length; i++) {
        const distance = Math.abs(this.points[i].pertence - currentScroll);
        if (distance < minDistance) {
          minDistance = distance;
          closestPointIndex = i;
        }
      }

      // En yakın noktanın animasyon ayarlarını kullan
      const closestPoint = this.points[closestPointIndex];

      if (closestPoint.animation && closestPoint.animation.enabled) {
        this.playAnimation(
          closestPoint.animation.index,
          closestPoint.animation.speed
        );
        const action = this.animationActions[closestPoint.animation.index];
        if (action) {
          action.setLoop(
            closestPoint.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }

        // Önceki durumu güncelle
        this._prevAnimIndex = closestPoint.animation.index;

        console.log(
          `En yakın nokta (${closestPointIndex}) için animasyon başlatıldı:`,
          closestPoint.animation
        );
      } else if (this.firstPointAnimation.enabled) {
        // Eğer en yakın noktanın animasyonu yoksa ve ilk nokta animasyonu etkinse
        this.playAnimation(
          this.firstPointAnimation.index,
          this.firstPointAnimation.speed
        );
        const action = this.animationActions[this.firstPointAnimation.index];
        if (action) {
          action.setLoop(
            this.firstPointAnimation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }

        // Önceki durumu güncelle
        this._prevAnimIndex = this.firstPointAnimation.index;

        console.log(
          "İlk nokta animasyonu başlatıldı:",
          this.firstPointAnimation
        );
      } else {
        // Animasyon devre dışıysa, varsayılan animasyonu çok düşük hızda oynat
        if (this.animationActions.length > 0) {
          const action = this.animationActions[0];
          action.setEffectiveTimeScale(0.0001); // Çok düşük hız
          action.setEffectiveWeight(1.0);
          if (!action.isRunning()) {
            action.play();
          }
          this.currentAnimationIndex = 0;
          this._prevAnimIndex = 0;
        }
      }
    }

    if (this.hasAnimations && this.gui) {
      this.setupAnimationGUI();
    }
  }

  updateGUIControllers() {
    if (!this.gui || !this.gui.__controllers) return;

    // Ana kontrolcüleri güncelle
    this.gui.__controllers.forEach((controller) => {
      controller.updateDisplay();
    });

    // Klasörlerdeki kontrolcüleri güncelle
    Object.keys(this.gui.__folders).forEach((folderName) => {
      const folder = this.gui.__folders[folderName];
      if (folder.__controllers) {
        folder.__controllers.forEach((controller) => {
          controller.updateDisplay();
        });
      }
    });

    this._log("GUI kontrolleri güncellendi");
  }

  setAnimationForPoint(pointIndex, animationParams) {
    // Daha sıkı kontroller
    if (!this.hasAnimations) {
      console.warn("Bu modelde animasyon yok.");
      return false;
    }

    if (!this.points || this.points.length === 0) {
      console.warn("Hiç nokta yok, firstPointAnimation güncelleniyor.");

      // firstPointAnimation'ı güncelle
      if (animationParams.enabled !== undefined) {
        this.firstPointAnimation.enabled = animationParams.enabled;
      }
      if (animationParams.index !== undefined) {
        this.firstPointAnimation.index = animationParams.index;
      }
      if (animationParams.speed !== undefined) {
        this.firstPointAnimation.speed = animationParams.speed;
      }
      if (animationParams.loop !== undefined) {
        this.firstPointAnimation.loop = animationParams.loop;
      }
      if (animationParams.time !== undefined) {
        this.firstPointAnimation.time = animationParams.time;
      }

      // Animasyonu hemen uygula
      if (this.firstPointAnimation.enabled) {
        this.playAnimation(
          this.firstPointAnimation.index,
          this.firstPointAnimation.speed
        );

        // Döngü ayarını da uygula
        if (this.animationActions[this.firstPointAnimation.index]) {
          this.animationActions[this.firstPointAnimation.index].setLoop(
            this.firstPointAnimation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }
      } else {
        // Animasyon devre dışıysa durdur
        if (this.currentAnimationIndex !== -1) {
          this.stopAnimation(this.currentAnimationIndex);
        }
      }

      console.log("firstPointAnimation güncellendi:", this.firstPointAnimation);
      return true;
    }

    if (pointIndex < 0 || pointIndex >= this.points.length) {
      console.warn(
        `Geçersiz nokta indeksi: ${pointIndex}, maksimum: ${
          this.points.length - 1
        }`
      );
      return false;
    }

    const point = this.points[pointIndex];

    // Animasyon parametrelerini güncelle
    if (!point.animation) {
      point.animation = {};
    }

    point.animation = {
      enabled:
        animationParams.enabled !== undefined
          ? animationParams.enabled
          : point.animation.enabled || false,
      index:
        animationParams.index !== undefined
          ? animationParams.index
          : point.animation.index || 0,
      speed:
        animationParams.speed !== undefined
          ? animationParams.speed
          : point.animation.speed || 1.0,
      loop:
        animationParams.loop !== undefined
          ? animationParams.loop
          : point.animation.loop !== false,
      time:
        animationParams.time !== undefined
          ? animationParams.time
          : point.animation.time || 0,
    };

    // İlk nokta ise firstPointAnimation'ı da güncelle
    if (pointIndex === 0) {
      this.firstPointAnimation.enabled = point.animation.enabled;
      this.firstPointAnimation.index = point.animation.index;
      this.firstPointAnimation.speed = point.animation.speed;
      this.firstPointAnimation.loop = point.animation.loop;
    }

    this.updateData(); // Veritabanını güncelle
    console.log(
      `Nokta ${pointIndex} için animasyon ayarları güncellendi:`,
      point.animation
    );

    // Eğer bu nokta şu an görüntüleniyorsa, animasyonu hemen uygula
    const currentScrollPosition =
      window.scrollY || document.documentElement.scrollTop;
    if (Math.abs(point.pertence - currentScrollPosition) <= 10) {
      if (point.animation.enabled) {
        this.playAnimation(point.animation.index, point.animation.speed);

        const action = this.animationActions[point.animation.index];
        if (action) {
          // Döngü ayarını uygula
          action.setLoop(
            point.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce
          );
        }

        console.log(
          `Nokta ${pointIndex} animasyonu başlatıldı:`,
          point.animation
        );
      } else {
        this.stopAnimation(undefined);
        console.log(`Nokta ${pointIndex} animasyonu durduruldu`);
      }
    }

    return true;
  }

  getAnimationForPoint(pointIndex) {
    if (!this.points || pointIndex >= this.points.length) {
      return null;
    }

    const point = this.points[pointIndex];

    // Eğer nokta animasyon verisi içermiyorsa, varsayılan değerleri kullan
    if (!point.animation) {
      return {
        enabled: false,
        index: 0,
        speed: 1.0,
        loop: true,
        time: 0,
      };
    }

    return point.animation;
  }

  addAnimationControlsToPointGUI(pointIndex, pointGUI) {
    if (
      !this.hasAnimations ||
      !this.points ||
      pointIndex >= this.points.length ||
      !pointGUI
    ) {
      return false;
    }

    const point = this.points[pointIndex];
    const animData = point.animation || {
      enabled: false,
      index: 0,
      speed: 1.0,
      loop: true,
      time: 0,
    };

    // Nokta animasyon parametrelerini oluştur
    const pointAnimParams = {
      enabled: animData.enabled,
      index: animData.index,
      speed: animData.speed || 1.0,
      loop: animData.loop !== false, // Eğer undefined ise true kabul et
    };

    // Animasyon seçeneklerini oluştur
    const animationOptions = {};
    this.animationNames.forEach((name, index) => {
      animationOptions[name] = index;
    });

    // Animasyon klasörü oluştur
    const animFolder = pointGUI.addFolder(`Nokta ${pointIndex} Animasyon`);

    // Animasyonu etkinleştir/devre dışı bırak
    animFolder
      .add(pointAnimParams, "enabled")
      .name("Animasyon Etkin")
      .onChange((value) => {
        this.setAnimationForPoint(pointIndex, { enabled: value });
      });

    // Animasyon seçimi
    animFolder
      .add(pointAnimParams, "index", animationOptions)
      .name("Animasyon")
      .onChange((value) => {
        this.setAnimationForPoint(pointIndex, { index: value });
      });

    // Animasyon hızı
    // Animasyon hızı
    animFolder
      .add(pointAnimParams, "speed", 0.1, 2.0)
      .name("Hız")
      .onChange((value) => {
        // Nokta verisini güncelle
        this.setAnimationForPoint(pointIndex, { speed: value });

        // Eğer bu nokta şu anda aktifse, animasyon hızını hemen değiştir
        if (
          this.currentAnimationIndex !== -1 &&
          this.points[pointIndex].animation &&
          this.points[pointIndex].animation.index === this.currentAnimationIndex
        ) {
          this.animationActions[
            this.currentAnimationIndex
          ].setEffectiveTimeScale(value);
        }
      });

    // Animasyon döngüsü
    animFolder
      .add(pointAnimParams, "loop")
      .name("Döngü")
      .onChange((value) => {
        this.setAnimationForPoint(pointIndex, { loop: value });

        // Eğer bu nokta şu anda aktifse, döngü ayarını hemen değiştir
        if (
          this.currentAnimationIndex !== -1 &&
          this.points[pointIndex].animation &&
          this.points[pointIndex].animation.index === this.currentAnimationIndex
        ) {
          const loopType = value ? THREE.LoopRepeat : THREE.LoopOnce;
          this.animationActions[this.currentAnimationIndex].setLoop(loopType);
        }
      });

    animFolder.open();
    return true;
  }

  createPoint(value) {
    let input = document.createElement("input");
    input.type = "range";
    input.style.width = pageHeight + "px";
    input.max = `${pageHeight}`;
    input.value = value;
    $("#points").append(input);

    // Yeni nokta eklendiğinde GUI'yi güncelle ve animasyon klasörünü göster
    if (this.hasAnimations && this.gui) {
      // İlk nokta bayrağını güncelle ama Animasyonlar klasörünü kaldırma
      if (this.isFirstPoint && this.points.length > 0) {
        this.isFirstPoint = false;
      }
    }
  }

  handleClick() {
    $(".layers span").removeClass("selected");
    $(".draggable").removeClass("selected");
    $(`#layer${this.id}`).addClass("selected");
    $(`#${this.id}`).addClass("selected");
    this.getSelectedInformation();
    $("#points").empty();
    this.points.forEach((e, i) => {
      this.createPoint(e.pertence);
    });

    // Animasyon GUI'sini güncelle
    if (this.hasAnimations && this.gui) {
      // Mevcut scroll pozisyonuna en yakın noktayı bul
      let closestPointIndex = 0;
      let minDistance = Number.MAX_VALUE;

      for (let i = 0; i < this.points.length; i++) {
        const distance = Math.abs(this.points[i].pertence - scrollPertence);
        if (distance < minDistance) {
          minDistance = distance;
          closestPointIndex = i;
        }
      }

      // GUI'de seçili noktayı güncelle
      if (this.guiParams) {
        this.guiParams.selectedPoint = closestPointIndex;

        // Noktanın animasyon verilerini GUI'ye aktar
        const point = this.points[closestPointIndex];
        if (point && point.animation) {
          this.guiParams.animationEnabled = point.animation.enabled;
          this.guiParams.currentAnimation = point.animation.index;
          this.guiParams.animationSpeed = point.animation.speed;
          this.guiParams.loop = point.animation.loop;
        } else if (closestPointIndex === 0) {
          // İlk nokta için firstPointAnimation verilerini kullan
          this.guiParams.animationEnabled = this.firstPointAnimation.enabled;
          this.guiParams.currentAnimation = this.firstPointAnimation.index;
          this.guiParams.animationSpeed = this.firstPointAnimation.speed;
          this.guiParams.loop = this.firstPointAnimation.loop;
        }

        // GUI kontrollerini güncelle
        this.updateGUIControllers();
      }
    }
  }

  elementClick(e) {
    this.handleClick();

    // Animasyon klasörünü açık tut
    if (this.hasAnimations && this.gui && this.gui.__folders["Animasyonlar"]) {
      this.gui.__folders["Animasyonlar"].open();
      this.gui.__folders["Animasyonlar"].__ul.style.height = "auto";
    }
  }

  layerClick(e) {
    this.handleClick();
    if ($(this.element).hasClass("selected") && this.selected) {
      let index =
        this.getInsertIndex() == this.points.length
          ? this.getInsertIndex() - 1
          : this.getInsertIndex();
      $("#rotate").val(`${this.points[index].rotate}`);
    } else {
      $("#rotate").val(0);
    }

    // Animasyon klasörünü açık tut
    if (this.hasAnimations && this.gui && this.gui.__folders["Animasyonlar"]) {
      this.gui.__folders["Animasyonlar"].open();
      this.gui.__folders["Animasyonlar"].__ul.style.height = "auto";
    }
  }

  dragStart(e) {
    let data = this.getSelectedInformation(true);
    gsap.set(this.element, {
      x: 0,
      y: 0,
      width: data.width,
      height: data.height,
      opacity: data.opacity,
      rotate: data.rotate,
    });
  }

  dragEnd(e) {
    let isSamePoint = false;
    if (this.selected) {
      $(".points > input").each((i, e) => {
        if (
          Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
          Math.round(scrollPertence) <= Math.round($(e).val()) + 10
        ) {
          isSamePoint = true;

          // Mevcut animasyon bilgilerini sakla
          const currentAnimation = this.points[i].animation
            ? { ...this.points[i].animation }
            : null;

          // Nokta bilgisini güncelle
          this.points[i] = this.getSelectedInformation(true);

          // Önceki animasyon ayarlarını geri yükle
          if (currentAnimation) {
            this.points[i].animation = currentAnimation;

            // Zaman bilgisini güncelle
            if (this.mixer) {
              this.points[i].animation.time = this.mixer.time;
            }
          }

          this.updateData();

          // Animasyonu koruyarak GSAP'ı güncelle
          this.createGSAP(true, i);
        }
      });

      if (isSamePoint == false) {
        // Araya nokta eklemek için doğru indeksi hesapla (orijinal kodda olduğu gibi)
        let insertIndex = this.getInsertIndex();

        // Yeni nokta bilgisini al
        const newPoint = this.getSelectedInformation(true);

        if (newPoint.subs && newPoint.subs.length > 0) {
          newPoint.subs = JSON.parse(JSON.stringify(newPoint.subs));
        }

        // Animasyon bilgilerini kopyala
        if (this.hasAnimations) {
          // En yakın noktayı bul
          let closestPointIndex = -1;
          let minDistance = Number.MAX_VALUE;

          for (let i = 0; i < this.points.length; i++) {
            const distance = Math.abs(this.points[i].pertence - scrollPertence);
            if (distance < minDistance) {
              minDistance = distance;
              closestPointIndex = i;
            }
          }

          // Eğer en yakın nokta varsa, onun animasyon ayarlarını kullan
          if (
            closestPointIndex !== -1 &&
            this.points[closestPointIndex].animation
          ) {
            newPoint.animation = {
              ...this.points[closestPointIndex].animation,
            };
            newPoint.animation.time = this.mixer ? this.mixer.time : 0;
          }
          // Yoksa, mevcut GUI ayarlarını kullan
          else if (this.guiParams) {
            newPoint.animation = {
              enabled: this.guiParams.animationEnabled,
              index: this.guiParams.currentAnimation || 0,
              speed: this.guiParams.animationSpeed || 1.0,
              loop: this.guiParams.loop !== false,
              time: this.mixer ? this.mixer.time : 0,
            };
          }
          // Ne GUI ne de en yakın nokta varsa, varsayılan değerleri kullan
          else {
            newPoint.animation = {
              enabled: true,
              index: 0,
              speed: 1.0,
              loop: true,
              time: 0,
            };
          }
        }

        // Yeni noktayı doğru indekse ekle
        this.points.splice(insertIndex, 0, newPoint);
        this.createPoint(scrollPertence);
        this.updateData();

        // Animasyonu koruyarak GSAP'ı güncelle
        this.createGSAP(true, insertIndex);

        // GUI'yi güncelle
        if (this.hasAnimations && this.gui) {
          this.setupAnimationGUI();

          // Animasyon klasörünü açık tut
          if (this.gui.__folders["Animasyonlar"]) {
            this.gui.__folders["Animasyonlar"].open();
            this.gui.__folders["Animasyonlar"].__ul.style.height = "auto";
          }
        }
      }
    }
  }

  //#endregion

  //#region panel buttons
  add() {
    if ($(this.element).hasClass("selected")) {
      // Yeni nokta bilgisini oluştur
      // Yeni nokta bilgisini oluştur
      const newPoint = this.getSelectedInformation(true);

      // İlk noktaya sağ tık döndürme ayarını ekle
      newPoint.rightClickRotationEnabled = this.rightClickRotationEnabled;

      // Eğer animasyonlar varsa ve mevcut noktalar da varsa
      if (this.hasAnimations && this.points.length > 0) {
        // Son noktanın animasyon ayarlarını kopyala
        const lastPoint = this.points[this.points.length - 1];
        if (lastPoint.animation) {
          newPoint.animation = { ...lastPoint.animation };

          // Zaman bilgisini güncelle (anlık kareden başlasın)
          newPoint.animation.time = this.mixer ? this.mixer.time : 0;
        }
      } else if (this.hasAnimations) {
        // Hiç nokta yoksa, mevcut GUI ayarlarını kullan
        newPoint.animation = {
          enabled: this.guiParams.animationEnabled,
          index: this.guiParams.currentAnimation || 0,
          speed: this.guiParams.animationSpeed || 1.0, // Hız değerini kaydet
          loop: this.guiParams.loop !== false, // Döngü değerini kaydet
          time: this.mixer ? this.mixer.time : 0,
        };
      }

      // Noktayı dizinin sonuna ekle
      this.points.push(newPoint);
      this.createPoint(scrollPertence);
      this.selected = true;
      this.updateData();

      // Animasyonu koruyarak GSAP'ı güncelle
      this.createGSAP(true, this.points.length - 1);

      // GUI'yi güncelle
      if (this.hasAnimations && this.gui) {
        this.setupAnimationGUI();

        // Animasyon klasörünü açık tut
        if (this.gui.__folders["Animasyonlar"]) {
          this.gui.__folders["Animasyonlar"].open();
          this.gui.__folders["Animasyonlar"].__ul.style.height = "auto";
        }
      }
    }
  }

  panelUpdate(e) {
    var value = $(e.target).val();
    var numericValue = value.replace(/[^0-9.]/g, "");
    var dotCount = (numericValue.match(/\./g) || []).length;

    if (dotCount > 1) {
      numericValue = numericValue.substring(0, numericValue.lastIndexOf("."));
    }

    $(this).val(numericValue);
    this.updateSelectedElement();
  }

  panelBlur(e) {
    if ($(this.element).hasClass("selected") && this.selected) {
      let isSamePoint = false;

      $(".points > input").each((i, e) => {
        if (
          Math.round(scrollPertence) >= Math.round($(e).val()) - 10 &&
          Math.round(scrollPertence) <= Math.round($(e).val()) + 10
        ) {
          isSamePoint = true;
          this.points[i] = this.getSelectedInformation(true);
          this.updateData();
          this.createGSAP();
        }
      });
      if (isSamePoint == false) {
        let insertIndex = this.getInsertIndex();
        this.points.splice(insertIndex, 0, this.getSelectedInformation(true));
        this.createPoint(scrollPertence);
        this.updateData();
        this.createGSAP();
      }
    }
  }

  clear() {
    if ($(this.element).hasClass("selected")) {
      gsap.registerPlugin(ScrollTrigger);
      gsap.killTweensOf(this.element);
      this.selected = false;
      this.points = [];
      $("#points").empty();
      this.updateData();
      this.getSelectedInformation();
    }
  }

  removePoint() {
    if ($(this.element).hasClass("selected")) {
      let index = this.getInsertIndex() - 1;
      this.points.splice(index, 1);
      $("#points > input").eq(index).remove();
      this.updateData();
      this.createGSAP();
    }
  }

  //#endregion

  //#region data functions
  getInsertIndex() {
    const points = $(".points > input");

    // EÄŸer hiÃ§ nokta yoksa
    if (points.length === 0) {
      return 0;
    }

    // Mevcut scroll pozisyonuna gÃ¶re doÄŸru index'i bul
    for (let i = 0; i < points.length; i++) {
      const currentPointValue = parseFloat($(points[i]).val());
      const nextPointValue =
        i < points.length - 1 ? parseFloat($(points[i + 1]).val()) : Infinity;

      if (
        scrollPertence >= currentPointValue &&
        scrollPertence < nextPointValue
      ) {
        return i + 1;
      }
    }

    // EÄŸer tÃ¼m noktalardan sonraysa, son index'e ekle
    return points.length;
  }

  updateSelectedElement() {
    if ($(this.element).hasClass("selected")) {
      var selectedElement = $(this.element);
      var x = parseFloat($("#x").val());
      var y = parseFloat($("#y").val());
      var width = parseFloat($("#width").val());
      var height = parseFloat($("#height").val());
      var opacity = parseFloat($("#opacity").val());
      var rotate = parseFloat($("#rotate").val());

      selectedElement.css({
        left: x + "px",
        top: y + "px",
        width: width + "px",
        height: height + "px",
        opacity: opacity,
      });

      selectedElement.css("transform", "rotate(" + rotate + "deg)");
    }
  }

  initializePointAnimationData() {
    if (!this.hasAnimations || !this.points || this.points.length === 0) return;

    let anyPointUpdated = false;

    // Her nokta için animasyon verisini ekle/güncelle
    this.points.forEach((point) => {
      // Eğer nokta animasyon verisi içermiyorsa, varsayılan değerleri ekle
      if (!point.animation) {
        point.animation = {
          enabled: true, // Varsayılan olarak etkin
          index: 0, // İlk animasyon
          speed: 1.0, // Varsayılan hız
          loop: true, // Varsayılan döngü durumu
          time: 0,
        };
        anyPointUpdated = true;
      }
      // Buradaki zorlamaları kaldırıyoruz
      // else {
      //  point.animation.speed = 1.0; // BU SATIRI KALDIRIN
      //  point.animation.loop = true; // BU SATIRI KALDIRIN
      //  anyPointUpdated = true;
      // }
    });

    if (anyPointUpdated) {
      this.updateData(); // Veritabanını güncelle
    }
  }

  getSelectedInformation(get = false) {
    var selectedElement = $(this.element);

    if (selectedElement.length) {
      var offset = selectedElement.offset();
      var x = offset.left;
      var y = offset.top;

      var width = selectedElement.outerWidth();
      var height = selectedElement.outerHeight();

      var opacity = selectedElement.css("opacity");

      var transform = selectedElement.css("transform");
      var rotate = 0;

      // transform matrisinden rotasyon açısını hesapla
      if (transform && transform !== "none") {
        const values = transform.split("(")[1].split(")")[0].split(",");
        const a = values[0];
        const b = values[1];
        rotate = Math.round(Math.atan2(b, a) * (180 / Math.PI));
      }

      var cameraRotation = {
        x: parseFloat(this.camera.rotation.x.toFixed(4)),
        y: parseFloat(this.camera.rotation.y.toFixed(4)),
        z: parseFloat(this.camera.rotation.z.toFixed(4)),
      };

      var cameraQuaternion = {
        x: parseFloat(this.camera.quaternion.x.toFixed(4)),
        y: parseFloat(this.camera.quaternion.y.toFixed(4)),
        z: parseFloat(this.camera.quaternion.z.toFixed(4)),
        w: parseFloat(this.camera.quaternion.w.toFixed(4)),
      };

      var cameraMatrix = this.camera.matrix.elements.map((val) =>
        parseFloat(val.toFixed(4))
      );
      var orbitMatrix = this.orbit.object.matrix.elements.map((val) =>
        parseFloat(val.toFixed(4))
      );

      var cameraAspectRatio = parseFloat(this.camera.aspect.toFixed(4));
      var target = this.orbit.target;

      if (get) {
        return {
          pertence: parseFloat(scrollPertence),
          x: x,
          y: y,
          cameraX: parseFloat(this.camera.position.x.toFixed(2)),
          cameraY: parseFloat(this.camera.position.y.toFixed(2)),
          cameraZ: parseFloat(this.camera.position.z.toFixed(2)),
          cameraRotation: cameraRotation,
          cameraQuaternion: cameraQuaternion,
          cameraMatrix: cameraMatrix,
          orbitMatrix: orbitMatrix,
          cameraAspectRatio: cameraAspectRatio,
          target: target,
          subs: this.getChildPositions(),
          width: width,
          height: height,
          opacity: opacity,
          rotate: rotate,
          // Işıklandırma profilini kaydet
          lightingPreset: this.currentLightingPreset,
        };
      }

      // GUI değerlerini güncelle
      if (this.guiParams) {
        this.guiParams.x = x;
        this.guiParams.y = y;
        this.guiParams.width = width;
        this.guiParams.height = height;
        this.guiParams.opacity = opacity;
        this.guiParams.angle = rotate;
        this.guiParams.lightPreset = this.currentLightingPreset;

        // GUI kontrollerini güncelle
        if (this.updateGUIControllers) {
          this.updateGUIControllers();
        }
      }
    } else {
      this._log("No selected element found.");
    }
  }

  //#endregion

  //#region Database

  async loadData() {
    try {
      const data       = await this.adapter.load(this.id);
      this.id          = data.bls_id;
      this.no          = data.site_no;
      this.title       = data.baslik;
      this.selected    = data.selected == "1" || data.selected === true;
      this.points      = data.points ?? [];
      this.response    = data;
      this.fileUrl     = new URL(data.path, import.meta.url);
      this.orginalPath = data.path;
      this.orginalHDRI = data.hdriPath;
    } catch (error) {
      if (this.debug) console.error("[AllInOne3d] loadData error:", error);
    }
  }

  async updateData() {
    try {
      const updated = await this.adapter.update({
        bls_id:   this.id,
        site_no:  `${this.no}`,
        baslik:   this.title,
        selected: this.selected,
        points:   this.points,
        path:     this.orginalPath,
        hdriPath: this.orginalHDRI,
      });
      if (updated) {
        this.id       = updated.bls_id;
        this.no       = updated.site_no;
        this.title    = updated.baslik;
        this.selected = updated.selected == "1";
        this.points   = updated.points ?? this.points;
      }
    } catch (error) {
      if (this.debug) console.error("[AllInOne3d] updateData error:", error);
    }
  }

  //#endregion
}

// ============================================================
// EXPORTS
// ============================================================
// ES module:
//   import { AllInOne3d, LocalStorageAdapter, FetchAdapter } from "./main3_clean.js";
//
// Global script (no bundler):
//   window.AllInOne3d        = AllInOne3d;
//   window.LocalStorageAdapter = LocalStorageAdapter;
//   window.FetchAdapter      = FetchAdapter;

export { AllInOne3d, LocalStorageAdapter, FetchAdapter };

// ============================================================
// USAGE EXAMPLE
// ============================================================
/*
  // Default (localStorage):
  const el = new AllInOne3d(
    "7293659",
    "8793629",
    "./ey-glasses.gltf",
    "./MR_INT-003_Kitchen_Pierre.hdr",
    new URL("./textures/texture.jpg", import.meta.url),
    false,           // isNew — true creates a new localStorage record
    { debug: false } // options — set debug:true for verbose logging
  );

  */

  // With your PHP/REST backend (same JSON contract as database3d.php):
  const el = new AllInOne3d(
    "7293659", "8793629",
    "./ey-glasses.gltf", "./MR_INT-003_Kitchen_Pierre.hdr",
    null, false,
    { adapter: new FetchAdapter("database3d.php") }
  );
