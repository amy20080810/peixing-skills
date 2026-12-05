/**
 * chem-viewer.js — 化学分子结构交互查看器
 *
 * 依赖:three.js (CDN, ES Module importmap)
 * 数据:与 GLB 同目录的 <name>.spec.json (由 chem_molecule.py write_spec 生成)
 *
 * 单分子与多分子共用同一套渲染路径 —— scene spec 的 molecules 数组长度为 1 或 N，
 * 其余逻辑完全一致。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export class ChemViewer {
  /**
   * @param {object} opt
   * @param {string} opt.glb        GLB 相对路径
   * @param {string} opt.spec      spec JSON 相对路径
   * @param {HTMLElement} opt.container
   */
  constructor(opt) {
    this.opt = opt;
    this.spec = null;
    this.pickables = [];      // 可拾取对象 [{mesh, atom}]
    this.hbondObjs = [];      // 氢键线段
    this.molObjs = [];// 分子组
    this.hoverAtom = null;
    this.clock = new THREE.Clock();
    this.pointer = new THREE.Vector2(-2, -2);
    this.parallax = { x: 0, y: 0, tx: 0, ty: 0 };
    this.audio = { ctx: null, analyser: null, data: null, level: 0 };
    this.vibration = { enabled: false, amp: 0, freq: 1 };
    this._init();
  }

  async _init() {
    const c = this.opt.container;
    const W = c.clientWidth || 800;
    const H = c.clientHeight || 600;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(W, H);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // 曝光压到 1.0: ACES 本身会提亮中间调, 1.15 叠上浅色玻璃后整体发白
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    c.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const pal = (this.spec && this.spec.palette) || {};
    this.bgTop = new THREE.Color(pal.background_top || '#F2F7FA');
    this.bgBottom = new THREE.Color(pal.background_bottom || '#DCE9F1');
    this.scene.background = null;

    this.camera = new THREE.PerspectiveCamera(38, W / H, 0.1, 2000);
    // 注意: _init() 在构造时就跑完了, 此时 this.spec 还是 null,
    // 所以包围球半径/机位/光源一律用占位值, 由 load() 拿到 spec 后
    // 调 _frameScene() 按真实 bounds 重算。别在这里读 spec。
    this.camRadius = 3;
    this.camera.position.set(3.9, 2.85, 5.55);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;

    // 环境光照 + 三点布光(强度在此定, 位置在 _frameScene 里按场景尺寸摆)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    this.keyLight.castShadow = true;
    this.scene.add(this.keyLight);
    this.fillLight = new THREE.DirectionalLight(this.bgBottom, 1.0);
    this.scene.add(this.fillLight);
    this.rimLight = new THREE.DirectionalLight(0xbfe6f5, 1.4);
    this.scene.add(this.rimLight);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    this.raycaster = new THREE.Raycaster();
    this._bindEvents();
    this._loop();
  }

  /**
   * 按 spec.bounds 把相机与布光摆到位。load() 拿到 spec 后必须调一次。
   * 单分子/多分子共用这一套, 只是 bounds 大小不同。
   */
  _frameScene() {
    const b = this.spec.bounds;
    const r = Math.max(b.radius, 0.5);
    this.camRadius = r;
    this.bounds = b;

    // 机位: 等轴方向, 距离按包围球半径比例
    this.camera.position.set(
      b.center[0] + r * 1.30, b.center[1] + r * 0.95, b.center[2] + r * 1.85);
    this.controls.target.set(b.center[0], b.center[1], b.center[2]);
    this.controls.minDistance = r * 0.35;
    this.controls.maxDistance = r * 12;
    this.controls.update();

    // 布光跟着场景尺寸走, 否则大场景会欠曝、小场景会过曝
    this.keyLight.position.set(r * 3, r * 4, r * 3);
    this.fillLight.position.set(-r * 3, r * 1.2, -r * 2);
    this.rimLight.position.set(0, -r * 2, -r * 3);

    // 阴影相机范围必须覆盖整个场景, 否则远处物体不进阴影贴图, 出现硬边
    const sc = this.keyLight.shadow.camera;
    sc.left = -r * 1.6; sc.right = r * 1.6;
    sc.top = r * 1.6; sc.bottom = -r * 1.6;
    sc.near = r * 0.5; sc.far = r * 12;
    sc.updateProjectionMatrix();
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0012;
    this.keyLight.shadow.normalBias = 0.02;

    // 地面阴影承接面: 只给多分子大场景用(单分子悬空展示更好看)。
    // 由 spec.ground 决定, 默认关。
    if (this.spec.ground && !this._ground) {
      const g = new THREE.Mesh(
        new THREE.CircleGeometry(r * 2.2, 64),
        new THREE.ShadowMaterial({ opacity: 0.10 })
      );
      g.rotation.x = -Math.PI / 2;
      g.position.y = b.min[1] - r * 0.28;
      g.receiveShadow = true;
      this.scene.add(g);
      this._ground = g;
    }
  }

  /**
   * 材质增强。
   *
   * 两套体系:
   *  · CPK(晶体) —— 哑光, 让固有色忠实还原, 与教科书插图一致
   *  · 氧红+青珠白 —— 玻璃感, 靠 clearcoat 表层高光而非 transmission,
   *    因为高 transmission 会连同高环境光与 ACES 把固有色冲淡。
   *
   * 浅色球的可见性由 `_addEdgeShells()` 的几何描边壳保证。
   */
  _enhanceMaterials(root) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const src = o.material;
      // 直接复用 GLTFLoader 已解出的 Color(它已完成 sRGB->Linear 转换)。
      const base = src.color ? src.color.clone() : new THREE.Color(0xffffff);

      // CPK 体系走哑光: CPK 是实体物理模型的配色, 目的是让颜色与教科书插图
      // 一致, 不是追求通透感。玻璃 transmission 会把纯白氢球洗成透明、
      // 把红色氧球冲淡, 违背"保持原始颜色"的要求。
      const isCpk = this.spec.palette && this.spec.palette.scheme === 'cpk-rasmol';
      if (isCpk) {
        o.material = new THREE.MeshPhysicalMaterial({
          color: base,
          metalness: 0.0,
          roughness: 0.42,
          clearcoat: 0.25,
          clearcoatRoughness: 0.30,
          envMapIntensity: 0.60,
          specularIntensity: 0.50,
          side: THREE.FrontSide,
        });
        return;
      }

      // 玻璃感靠 clearcoat(表层高光)+ 低粗糙度实现, 不靠 transmission。
      // transmission 过高会连同高环境光与 ACES 把固有色冲淡,
      // 所以只留一点点做"通透感", 主体色靠 baseColor 撑住。
      o.material = new THREE.MeshPhysicalMaterial({
        color: base,
        metalness: 0.0,
        roughness: src.roughnessFactor !== undefined ? Math.max(src.roughnessFactor, 0.12) : 0.16,
        transmission: 0.16,
        thickness: 0.4,
        ior: 1.42,
        clearcoat: 0.75,
        clearcoatRoughness: 0.10,
        // 环境光强度压到0.55: 玻璃要靠clearcoat 的边缘高光出彩,
        // 而不是靠整球泛白。固有色必须守住。
        envMapIntensity: 0.55,
        specularIntensity: 0.85,
        side: THREE.FrontSide,
      });
    });
  }

  /**
   * 边缘描边壳: 给浅色球加一层极薄的反面壳, 只勾出一圈轮廓。
   * 壳必须很薄(radius ×1.04)且透明度低, 否则会把球本身糊住。
   * 氧红饱和度高, 自动跳过。
   */
  _addEdgeShells() {
    const shells = new THREE.Group();
    // CPK 体系: 氢是纯白 #FFFFFF, 亮度接近 1, 在深色背景上不需要描边壳;
    // 套壳反而会把白球染成灰蓝, 违背"保持 CPK 原始颜色"的要求。
    const isCpk = this.spec.palette && this.spec.palette.scheme === 'cpk-rasmol';
    this.spec.molecules.forEach((mol, mi) => {
      for (const a of mol.atoms) {
        const c = new THREE.Color(a.color);
        const lum = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
        if (isCpk) continue;          // CPK: 不加描边壳
        if (lum < 0.68) continue;     // 氧红体系: 只给浅色球加
        const edge = c.clone().lerp(new THREE.Color(0x0f3a49), 0.55);
        const s = new THREE.Mesh(
          new THREE.SphereGeometry(a.radius * 1.045, 30, 22),
          new THREE.MeshBasicMaterial({
            color: edge, side: THREE.BackSide,
            transparent: true, opacity: 0.42, depthWrite: false,
          })
        );
        s.position.set(a.world[0], a.world[1], a.world[2]);
        s.renderOrder = 1;
        s.userData = { molIndex: mi, base: a.world.slice() };
        shells.add(s);
      }
    });
    this.scene.add(shells);
    this.edgeShells = shells;
  }

  /**
   * 晶胞框线(仅晶体场景)。
   * spec.cell_edges 是一组 [起点, 终点] 的笛卡尔坐标, 来自 crystal_scene.py
   * 按真实晶格常数算出 —— 框的边长就是晶格常数, 可以直接当"晶格参数可视化"
   * 的核对依据(肉眼量一下框边长是否等于 spec.lattice.a / .c)。
   */
  _addCellEdges() {
    const edges = this.spec && this.spec.cell_edges;
    if (!edges || !edges.length) return;
    const pts = [];
    for (const [p0, p1] of edges) {
      pts.push(new THREE.Vector3(p0[0], p0[1], p0[2]));
      pts.push(new THREE.Vector3(p1[0], p1[1], p1[2]));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: 0x7FE3E3, transparent: true, opacity: 0.85, depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.renderOrder = 3;
    this.scene.add(lines);
    this.cellBox = lines;
  }

  async load(specUrl, glbUrl) {
    this.specUrl = specUrl;
    this.glbUrl = glbUrl;
    this.spec = await (await fetch(specUrl)).json();

    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(glbUrl);
    this.model = gltf.scene;
    this._enhanceMaterials(this.model);
    this.scene.add(this.model);

    // 为每个分子建一个 Group,便于整体高亮/联动
    // GLB 已按颜色合并网格,这里只做"逻辑分组"用于振动/联动。
    // 注意: 模型顶点已用世界坐标(导出时就写进去了), 整个 model 不能再平移,
    // 否则 model 和描边壳/拾取代理(都用 a.world)会错位。
    const nMol = this.spec.molecules.length;
    this.molObjs = [];
    for (let i = 0; i < nMol; i++) {
      const g = new THREE.Group();
      this.scene.add(g);
      this.molObjs.push(g);
    }

    // 拾取代理:每个原子一个不可见小球,比直接拾取大网格更准
    // 悬停高亮用独立的可见高亮壳(代理本身不可见,不能承担视觉反馈)
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.spec.molecules.forEach((mol, mi) => {
      mol.atoms.forEach(a => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(a.radius * 1.25, 16, 12), proxyMat);
        m.position.fromArray(a.world);
        m.userData = { molIndex: mi, atom: a };
        this.scene.add(m);
        this.pickables.push(m);
      });
    });

    // 悬停高亮壳: 正面 + 背面双层, 形成清晰亮环
    this.halo = new THREE.Group();
    const mk = (side, scl, op) => new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 24),
      new THREE.MeshBasicMaterial({
        color: 0x1a5f78, transparent: true, opacity: op,
        side, depthWrite: false,
      })
    );
    this.halo.add(mk(THREE.BackSide, 1.28, 0.42));
    this.halo.add(mk(THREE.FrontSide, 1.05, 0.12));
    this.halo.visible = false;
    this.halo.renderOrder = 2;
    this.scene.add(this.halo);

    // 浅色球的边缘描边壳(氧红饱和度高, 自动跳过)
    this._addEdgeShells();

    // 晶胞框线(仅晶体场景有 cell_edges)
    this._addCellEdges();

    // 按真实 bounds 摆相机与布光
    this._frameScene();
    return this;
  }

  _bindEvents() {
    const el = this.renderer.domElement;

    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      // 视差目标(指针追踪)
      this.parallax.tx = this.pointer.x;
      this.parallax.ty = this.pointer.y;
    });

    el.addEventListener('pointerleave', () => {
      this.pointer.set(-2, -2);
      this.parallax.tx = this.parallax.ty = 0;
      this._setHover(null);
    });

    el.addEventListener('click', () => {
      if (this.hoverAtom) this._focusAtom(this.hoverAtom);
    });

    addEventListener('resize', () => this._resize());
  }

  _setHover(obj) {
    if (this.hoverAtom === obj) return;
    this.hoverAtom = obj;
    if (obj) {
      const a = obj.userData.atom;
      this.halo.visible = true;
      this.halo.position.set(a.world[0], a.world[1], a.world[2]);
      this.halo.scale.setScalar(a.radius);
      this.opt.onHover && this.opt.onHover(obj.userData);
    } else {
      this.halo.visible = false;
      this.opt.onHover && this.opt.onHover(null);
    }
  }

  _focusAtom(proxy) {
    const t = new THREE.Vector3().fromArray(proxy.userData.atom.world);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(t);
    this.camera.position.copy(t).add(dir.multiplyScalar(this.camRadius * 1.4));
    this.controls.update();
  }

  /** 时间驱动:分子振动(单分子时对整体轻微摆动,多分子时每个分子相位错开) */
  setVibration(on, freq = 1, amp = 0.03) {
    this.vibration = { enabled: on, freq, amp };
  }

  /** 音频驱动:接HTMLAudioElement 或 MediaStream,取频段能量驱动振动幅度 */
  attachAudio(node) {
    const ctx = this.audio.ctx || new (window.AudioContext || window.webkitAudioContext)();
    this.audio.ctx = ctx;
    const src = ctx.createMediaElementSource(node);
    const an = ctx.createAnalyser();
    an.fftSize = 256;
    src.connect(an);
    an.connect(ctx.destination);
    this.audio.analyser = an;
    this.audio.data = new Uint8Array(an.frequencyBinCount);
    return this;
  }

  _updateAudio() {
    if (!this.audio.analyser) return 0;
    this.audio.analyser.getByteFrequencyData(this.audio.data);
    let sum = 0;
    for (let i = 0; i < this.audio.data.length; i++) sum += this.audio.data[i];
    const lvl = sum / this.audio.data.length / 255;
    this.audio.level += (lvl - this.audio.level) * 0.25;
    return this.audio.level;
  }

  /**
   * 让描边壳、拾取代理、高亮壳跟随所属分子的振动位移。
   * 单分子时 molObjs 长度为 1,多分子时按 molIndex 索引,两种情况都成立。
   */
  _syncFollowers() {
    const g = (i) => this.molObjs[Math.min(i, this.molObjs.length - 1)];
    for (const s of this.edgeShells ? this.edgeShells.children : []) {
      const g2 = g(s.userData.molIndex || 0);
      s.position.set(
        s.userData.base[0] + g2.position.x,
        s.userData.base[1] + g2.position.y,
        s.userData.base[2]);
    }
    for (const p of this.pickables) {
      const g2 = g(p.userData.molIndex);
      p.position.set(
        p.userData.atom.world[0] + g2.position.x,
        p.userData.atom.world[1] + g2.position.y,
        p.userData.atom.world[2]);
    }
    if (this.halo.visible && this.hoverAtom) {
      const g2 = g(this.hoverAtom.userData.molIndex);
      const w = this.hoverAtom.userData.atom.world;
      this.halo.position.set(w[0] + g2.position.x, w[1] + g2.position.y, w[2]);
    }
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const t = this.clock.getElapsedTime();

    // 视差:模型随指针轻微反向倾斜
    this.parallax.x += (this.parallax.tx - this.parallax.x) * 0.06;
    this.parallax.y += (this.parallax.ty - this.parallax.y) * 0.06;

    // 音频能量 → 振动幅度
    const lvl = this._updateAudio();
    const v = this.vibration;
    if (v.enabled) {
      const boost = 1 + lvl * 5;
      this.molObjs.forEach((g, i) => {
        const ph = t * v.freq * Math.PI * 2 + i * 0.7;
        g.position.x = Math.sin(ph) * v.amp * boost;
        g.position.y = Math.sin(ph * 1.3) * v.amp * 0.6 * boost;
        g.rotation.z = Math.sin(ph * 0.8) * v.amp * 0.5 * boost;
      });
      // 描边壳 / 拾取代理 / 高亮壳必须跟着分子同步, 否则动画时与球脱节
      this._syncFollowers();
    }

    if (this.model) {
      this.model.rotation.y = this.parallax.x * 0.16;
      this.model.rotation.x = -this.parallax.y * 0.12;
    }

    // 拾取
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    this._setHover(hit ? hit.object : null);

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  _resize() {
    const c = this.opt.container;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(W, H);
  }

  /** 视角预设(按包围球半径的比例,单分子多分子自动适配) */
  setView(name) {
    const r = this.camRadius;
    const t = this.controls.target;
    const V = {
      front: [0, 0, 1.85],
      top: [0, 2.4, 0.01],
      side: [2.1, 0, 0],
      iso: [1.30, 0.95, 1.85],
      bond: [0.45, 0.45, 1.75],
    };
    const v = V[name] || V.iso;
    this.camera.position.set(t.x + v[0] * r, t.y + v[1] * r, t.z + v[2] * r);
    this.controls.update();
  }

  /** 截图导出 PNG */
  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }
}