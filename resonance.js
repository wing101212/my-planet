/* ==========================================================================
 *  共鸣星 · resonance.js (v1 阶段 0：粒子球体 + 土星环 + 鼠标交互)
 *
 *  核心结构：
 *    1. 粒子系统（Canvas 2D）：3 个集合
 *       - core 球体粒子（约 5000）
 *       - ring 土星环粒子（约 1500，沿椭圆轨道流动）
 *       - bg 远景星点（约 220，静态闪烁）
 *    2. 每个粒子都有 home 位置（默认形态时它"应该在"哪），
 *       每帧从当前 (x, y) 朝 home 缓慢回弹。
 *    3. 鼠标交互：
 *       - 鼠标悬浮：附近粒子被"轻拉"向鼠标偏移
 *       - 鼠标按住：粒子向鼠标位置汇聚（积蓄），颜色蓝→紫→红渐变
 *       - 鼠标松开：粒子爆发性散开 + 颜色复位
 *       - 鼠标快速移动：附加一道"风力"
 * ========================================================================== */

(function () {
  'use strict';

  // ------------------------------------------------------------------ 常量
  const CORE_COUNT      = 16000;    // 球体星尘
  const RING_COUNT      = 12000;    // 土星环星尘（大幅加密 6500→12000，让环明显成形）
  const BG_COUNT        = 200;
  const CORE_RADIUS     = 130;
  const RING_RADIUS_X   = 360;
  const RING_RADIUS_Y   = 110;
  const RING_TILT_DEG   = 18;
  const RING_THICKNESS  = 45;       // 环带收窄 75→45，单位面积密度提升 67%
  const CORE_SHELL_BIAS = 0.55;     // 0.55：粒子明显向中心集中（中心实，外缘渐稀）

  const MOUSE_INFLUENCE_R = 280;
  const MOUSE_PUSH_STRENGTH = 1.6;     // 悬浮时推开粒子（让粒子让开鼠标，像水雾被拨开）
  const MOUSE_WIND_STRENGTH = 0.18;    // 鼠标移动产生的"风"力（沿移动方向吹飞粒子）
  const PRESS_PULL_STRENGTH = 0.12;    // 按住时向鼠标聚拢
  const RELEASE_KICK_SPEED  = 7;

  // 星尘整体亮度系数：只乘 alpha，不改尺寸、不改颜色、不改运动 → 飘逸感不变，只是更明显
  // 1.0 = 原始亮度；1.35 ≈ 提亮一档；1.6 ≈ 偏亮（接近过曝阈值）
  const STARDUST_BRIGHTNESS    = 2.20;  // core / ring 主体粒子（再亮一档：1.80 → 2.20）
  const BG_STARDUST_BRIGHTNESS = 1.95;  // 远景星点（同步提亮，但仍弱于主体不抢戏）

  // ============================== 形状模式（手指数 1/2/3 切换） ==============================
  //   shapeMode: null | 'flower' | 'star' | 'heart'
  //   切换由 hand.fingerCount 触发：滑动窗口"主导值"稳定保持 SHAPE_HOLD_MS 视为有效手势
  //   关键反抖思路（解决"手势做完半天不出来"）：
  //     - 不再用瞬时 fingerCount，而是看最近 INTENT_WIN_MS 内出现最多的值（majority）
  //     - 即使中间有 1~2 帧识别错（如把"伸 1 根"看成 0 或 2），主导值不变 → pending 不清零
  //     - 这样既能 250ms 快速切换，又不被抖动打断 → 跟手快 + 不误切
  const SHAPE_HOLD_MS    = 30;    // 闪电档：30ms 主导值稳定 = 几乎瞬时切换（原 60ms）
  const INTENT_WIN_MS    = 30;    // 主导值窗口同 30ms（约 1 个手势识别帧）
  const SHAPE_SCALE      = 320;   // 形状大小（屏幕像素，参考图星球+环约占屏幕宽 1/3）
  let shapeMode          = null;  // 当前形状
  let shapeMappingDirty  = true;  // 形状切换后需要重新分配粒子→采样点的映射
  let pendingFingerCount = -1;    // 待确认的手指数（主导值）
  let pendingFingerSince = 0;     // 该主导值从何时开始稳定
  // 滑动窗口：保存最近一段时间内每帧的"原始 intent"
  const intentHistory = [];       // 每项：{ t: 时间戳, v: intent 值 }

  // 颜色：蓝 → 紫 → 红（HSL 平滑过渡）
  // h=210（蓝）→ h=280（紫）→ h=345（红）
  function emotionColor(t /* 0~1 */, alpha = 1) {
    // 0 ~ 0.5: 蓝 → 紫，0.5 ~ 1: 紫 → 红
    const h = 210 + 135 * t;        // 210 → 345
    const s = 80 + 15 * t;           // 蓝低饱和、红高饱和
    const l = 62 - 7 * t;            // 蓝亮一点、红深一点
    return `hsla(${h.toFixed(1)}, ${s.toFixed(0)}%, ${l.toFixed(0)}%, ${alpha})`;
  }

  // ------------------------------------------------------------------ DOM
  const canvas = document.getElementById('rs-canvas');
  if (!canvas) {
    document.body.innerHTML = '<div style="color:red;padding:40px;font-size:20px;">致命：找不到 <canvas id="rs-canvas">！</div>';
    return;
  }
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    document.body.innerHTML = '<div style="color:red;padding:40px;font-size:20px;">致命：浏览器不支持 Canvas 2D 上下文！</div>';
    return;
  }
  let W = 0, H = 0, cx = 0, cy = 0, dpr = 1;

  // ============================== Sprite 缓存（性能关键） ==============================
  // 改用"硬亮点"风格：中心实心方块 + 极小光晕，模拟图2 中清晰锐利的星点
  // 一共三类 sprite：
  //   - 普通星尘（小硬亮点 + 微光晕，占多数）
  //   - 亮方块（占 ~7%，图2 中那些显眼的方块亮点）
  //   - 金色亮方块（占 ~2%，暖色点缀）
  // 每类按情绪色（蓝→紫→红）生成 12 个变体
  const SPRITE_SIZE = 16;
  const SPRITE_VARIANTS = 12;
  const sprites = [];          // 普通星尘
  const spritesBig = [];       // 亮方块
  const spriteGold = (() => {  // 金色亮方块（单张，不随情绪变色）
    const c = document.createElement('canvas'); c.width = SPRITE_SIZE; c.height = SPRITE_SIZE;
    const o = c.getContext('2d');
    // 极淡光晕
    const g = o.createRadialGradient(8, 8, 0, 8, 8, 7);
    g.addColorStop(0,    'hsla(48, 95%, 78%, 0.55)');
    g.addColorStop(0.45, 'hsla(48, 95%, 70%, 0.18)');
    g.addColorStop(1,    'hsla(48, 95%, 70%, 0)');
    o.fillStyle = g;
    o.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    // 中心实心圆点（半径 1.6px，比之前的方块更柔和）
    o.fillStyle = 'hsla(48, 100%, 88%, 1)';
    o.beginPath();
    o.arc(8, 8, 1.6, 0, Math.PI * 2);
    o.fill();
    return c;
  })();

  function buildSprites() {
    for (let i = 0; i < SPRITE_VARIANTS; i++) {
      const t = i / (SPRITE_VARIANTS - 1);
      const h = 210 + 135 * t;
      const s = 85 + 10 * t;
      const l = 62 - 4 * t;

      // ---- 普通星尘：圆点中心 + 极小光晕（半径 3px 内）
      const off = document.createElement('canvas');
      off.width = SPRITE_SIZE; off.height = SPRITE_SIZE;
      const oc = off.getContext('2d');
      const grad = oc.createRadialGradient(8, 8, 0, 8, 8, 4);
      grad.addColorStop(0,    `hsla(${h}, ${s}%, ${l + 18}%, 0.95)`);
      grad.addColorStop(0.35, `hsla(${h}, ${s}%, ${l + 5}%, 0.30)`);
      grad.addColorStop(1,    `hsla(${h}, ${s}%, ${l}%, 0)`);
      oc.fillStyle = grad;
      oc.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      // 中心圆点（半径 0.8px，几乎像素级，但形状是圆的，聚集时不会显方）
      oc.fillStyle = `hsla(${h}, ${s}%, ${Math.min(95, l + 30)}%, 1)`;
      oc.beginPath();
      oc.arc(8, 8, 0.9, 0, Math.PI * 2);
      oc.fill();
      sprites.push(off);

      // ---- 亮方块（实际改成圆点，但保留"big"角色名）：圆心 + 中等光晕
      const offB = document.createElement('canvas');
      offB.width = SPRITE_SIZE; offB.height = SPRITE_SIZE;
      const ocB = offB.getContext('2d');
      const gradB = ocB.createRadialGradient(8, 8, 0, 8, 8, 6);
      gradB.addColorStop(0,    `hsla(${h}, ${s}%, ${l + 22}%, 0.85)`);
      gradB.addColorStop(0.4,  `hsla(${h}, ${s}%, ${l + 8}%, 0.30)`);
      gradB.addColorStop(1,    `hsla(${h}, ${s}%, ${l}%, 0)`);
      ocB.fillStyle = gradB;
      ocB.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      // 中心圆点（半径 1.3px，比普通粒子略大，对应"big"亮点）
      ocB.fillStyle = `hsla(${h}, ${s}%, ${Math.min(95, l + 32)}%, 1)`;
      ocB.beginPath();
      ocB.arc(8, 8, 1.3, 0, Math.PI * 2);
      ocB.fill();
      spritesBig.push(offB);
    }
  }
  buildSprites();

  // ============================== 形状采样点生成 ==============================
  // 每种形状返回一个数组：[{x, y}, ...]，相对于形状中心（0,0）的局部坐标
  // 数量 = SHAPE_POINT_COUNT，主循环里映射时会按"粒子索引 % 点数"取点 → 22500 颗粒子分布在采样点上
  const SHAPE_POINT_COUNT = 1200;   // 形状轮廓的离散点数，1200 足够轮廓清晰

  // —— 1) 5 瓣樱花（手势 1）——
  //   视觉：5 个胖椭圆"花瓣"绕中心 72° 一瓣 + 圆形花心
  //   轮廓清晰技巧：每瓣的粒子分两层
  //     - 70% 沿椭圆轮廓采样（边缘加密带轻微抖动）→ 清晰的瓣边线
  //     - 30% 在椭圆内部填充（柔和体积感）→ 不空心
  //   占比：花瓣 90% / 花心 10%
  function genShapeFlower(scale) {
    const pts = [];
    const petalLen        = scale * 0.55;   // 花瓣最远端到原点的距离
    const petalWidth      = scale * 0.26;   // 花瓣短轴半径（稍收窄，更像花瓣）
    const petalCenterDist = scale * 0.32;   // 瓣根距原点（分得更开，瓣之间空隙明显但仍连得上）
    const heartR          = scale * 0.10;   // 花心半径

    const heartCount = Math.floor(SHAPE_POINT_COUNT * 0.10);
    const petalTotal = SHAPE_POINT_COUNT - heartCount;
    const perPetal = Math.floor(petalTotal / 5);
    const perEdge = Math.floor(perPetal * 0.80);   // 80% 在轮廓（更亮的瓣边线）
    const perFill = perPetal - perEdge;             // 20% 在内部（柔和体积感）

    // 5 瓣
    for (let k = 0; k < 5; k++) {
      const ang = -Math.PI / 2 + k * (Math.PI * 2 / 5);
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      const ecx = cosA * petalCenterDist;
      const ecy = sinA * petalCenterDist;
      const a = petalLen - petalCenterDist;   // 长轴半径
      const b = petalWidth;                   // 短轴半径

      // —— 轮廓层：沿椭圆周长均匀采样，加微抖动让边线有"星尘"质感
      for (let i = 0; i < perEdge; i++) {
        const t = (i / perEdge) * Math.PI * 2;
        // 椭圆参数方程
        let lx = Math.cos(t) * a;
        let ly = Math.sin(t) * b;
        // 沿法向加一点抖动（约 ±2.5% scale），让边线不死板
        const nLen = Math.hypot(lx / a / a, ly / b / b);
        const nx = (lx / a / a) / nLen;
        const ny = (ly / b / b) / nLen;
        const off = (Math.random() - 0.5) * scale * 0.03;
        lx += nx * off;
        ly += ny * off;
        // 旋转到瓣方向 + 平移到椭圆中心
        const wx = lx * cosA - ly * sinA + ecx;
        const wy = lx * sinA + ly * cosA + ecy;
        pts.push({ x: wx, y: wy });
      }

      // —— 内部填充层：椭圆内部 0.70 倍区域（缩到瓣中心，让边缘轮廓独立突出）
      for (let i = 0; i < perFill; i++) {
        const u = Math.random();
        const r = Math.sqrt(u);
        const phi = Math.random() * Math.PI * 2;
        const lx = Math.cos(phi) * r * a * 0.70;
        const ly = Math.sin(phi) * r * b * 0.70;
        const wx = lx * cosA - ly * sinA + ecx;
        const wy = lx * sinA + ly * cosA + ecy;
        pts.push({ x: wx, y: wy });
      }
    }

    // 花心：圆形密集填充
    for (let i = 0; i < heartCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.5) * heartR;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }

    return pts;
  }

  // —— 2) 五角星：完全均匀实心填充（方案 B）——
  function genShapeStar(scale) {
    const pts = [];
    const Rout = scale * 0.55;
    const Rin  = Rout * 0.382;   // 黄金比例（标准五角星）
    // 10 个角（外/内交替），起点向上（-π/2）
    const angles = [];
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + i * (Math.PI / 5);
      const r = (i % 2 === 0) ? Rout : Rin;
      angles.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
    }
    // 100% 点拒绝采样填充内部（方案 B：完全均匀实心，无轮廓优势）
    let placed = 0, tries = 0;
    while (placed < SHAPE_POINT_COUNT && tries < SHAPE_POINT_COUNT * 10) {
      tries++;
      const x = (Math.random() - 0.5) * Rout * 2;
      const y = (Math.random() - 0.5) * Rout * 2;
      if (pointInPolygon(x, y, angles)) {
        pts.push({ x, y });
        placed++;
      }
    }
    return pts;
  }

  // 工具：点是否在多边形内（射线法）
  function pointInPolygon(x, y, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].x, yi = polygon[i].y;
      const xj = polygon[j].x, yj = polygon[j].y;
      const intersect = ((yi > y) !== (yj > y)) &&
        (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // —— 3) 爱心：完全均匀实心填充（方案 B）——
  //     x = 16 sin³t,  y = -(13 cos t − 5 cos 2t − 2 cos 3t − cos 4t)
  function genShapeHeart(scale) {
    const pts = [];
    const k = scale / 32;
    // 先采样心形轮廓多边形，用于内部判定
    const polygon = [];
    const segments = 240;
    for (let i = 0; i < segments; i++) {
      const t = (i / segments) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      polygon.push({ x: x * k, y: y * k });
    }
    // 100% 点均匀填充内部
    const half = scale * 0.55;
    let placed = 0, tries = 0;
    while (placed < SHAPE_POINT_COUNT && tries < SHAPE_POINT_COUNT * 10) {
      tries++;
      const x = (Math.random() - 0.5) * half * 2;
      const y = (Math.random() - 0.5) * half * 2;
      if (pointInPolygon(x, y, polygon)) {
        pts.push({ x, y });
        placed++;
      }
    }
    return pts;
  }

  // —— 4) [已移除] 火柴人形状

  // 形状缓存：scale 不变就不重算（每次切换都重算其实也很快）
  let shapeCache = { mode: null, points: null, scale: 0 };
  function getShapePoints(mode, scale) {
    if (shapeCache.mode === mode && shapeCache.scale === scale) return shapeCache.points;
    let pts;
    if (mode === 'flower')        pts = genShapeFlower(scale);
    else if (mode === 'star')     pts = genShapeStar(scale);
    else if (mode === 'heart')    pts = genShapeHeart(scale);
    else pts = [];
    shapeCache = { mode, points: pts, scale };
    return pts;
  }


  function pickSprite(emotionT, p) {
    const i = Math.min(SPRITE_VARIANTS - 1, Math.max(0, Math.floor(emotionT * SPRITE_VARIANTS)));
    // 根据粒子 spriteRole 选不同贴图
    if (p && p.spriteRole === 'gold') return spriteGold;
    if (p && p.spriteRole === 'big')  return spritesBig[i];
    return sprites[i];
  }

  // 远景星点专用 sprite（冷白 + 金色两张）
  const bgSpriteWhite = (() => {
    const c = document.createElement('canvas'); c.width = 16; c.height = 16;
    const o = c.getContext('2d');
    const g = o.createRadialGradient(8, 8, 0, 8, 8, 8);
    g.addColorStop(0, 'hsla(220, 60%, 95%, 1)');
    g.addColorStop(0.4, 'hsla(220, 60%, 85%, 0.5)');
    g.addColorStop(1, 'hsla(220, 60%, 85%, 0)');
    o.fillStyle = g;
    o.fillRect(0, 0, 16, 16);
    return c;
  })();
  const bgSpriteGold = (() => {
    const c = document.createElement('canvas'); c.width = 16; c.height = 16;
    const o = c.getContext('2d');
    const g = o.createRadialGradient(8, 8, 0, 8, 8, 8);
    g.addColorStop(0, 'hsla(45, 80%, 80%, 1)');
    g.addColorStop(0.4, 'hsla(45, 80%, 70%, 0.5)');
    g.addColorStop(1, 'hsla(45, 80%, 70%, 0)');
    o.fillStyle = g;
    o.fillRect(0, 0, 16, 16);
    return c;
  })();

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    // 用 window.innerWidth/Height 直接拿可视区，最稳
    W = window.innerWidth  || document.documentElement.clientWidth  || 800;
    H = window.innerHeight || document.documentElement.clientHeight || 600;
    canvas.style.width  = W + 'px';
    canvas.style.height = H + 'px';
    canvas.width  = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = W / 2;
    cy = H / 2;
    rebuildHomes();
  }

  // ------------------------------------------------------------------ 粒子集合
  // 每个粒子：{ x, y, vx, vy, hx, hy, baseR, baseAlpha, baseHue, kind, ringT }
  //   - hx/hy：默认形态下的家位置（绝对像素坐标）
  //   - kind：'core' | 'ring' | 'bg'
  //   - ringT：环粒子专用，0~1 的相位（用来沿轨道流动）
  const particles = [];

  function buildParticles() {
    particles.length = 0;

    // 把所有 core+ring 粒子均匀分到一个网格（蓝噪声近似），消除"扎堆"
    // 网格数应略多于粒子数，以便每格只放一颗 → 严格不重叠
    const farTotal = CORE_COUNT + RING_COUNT;
    // 接近 16:9 的网格比例
    const gridCols = Math.ceil(Math.sqrt(farTotal * 16 / 9));
    const gridRows = Math.ceil(farTotal / gridCols);
    // 给所有 far 槽位生成乱序数组
    const farSlots = new Array(gridCols * gridRows);
    for (let k = 0; k < farSlots.length; k++) farSlots[k] = k;
    // Fisher-Yates 洗牌
    for (let k = farSlots.length - 1; k > 0; k--) {
      const j = (Math.random() * (k + 1)) | 0;
      const tmp = farSlots[k]; farSlots[k] = farSlots[j]; farSlots[j] = tmp;
    }
    let farIdx = 0;
    function nextFar() {
      const slot = farSlots[farIdx++];
      const col = slot % gridCols;
      const row = (slot / gridCols) | 0;
      // 在格子内部偏移 0.2~0.8（避开格边，避免出现网格线感）
      const u = (col + 0.2 + Math.random() * 0.6) / gridCols;
      const v = (row + 0.2 + Math.random() * 0.6) / gridRows;
      return [u, v];
    }

    // 球体：所有粒子均匀小尺寸（纯星尘感，无大颗粒打断）
    for (let i = 0; i < CORE_COUNT; i++) {
      let ux, uy, uz, m;
      do {
        ux = Math.random() * 2 - 1;
        uy = Math.random() * 2 - 1;
        uz = Math.random() * 2 - 1;
        m = ux * ux + uy * uy + uz * uz;
      } while (m === 0 || m > 1);
      const r = Math.pow(Math.random(), Math.max(0.15, 1 - CORE_SHELL_BIAS));
      const len = Math.sqrt(m) || 1;
      ux = ux / len * r;
      uy = uy / len * r;
      uz = uz / len * r;
      const depth = (uz + 1) / 2;
      const [fU, fV] = nextFar();

      // 角色分配：7% 大方块、2% 金色、其余普通
      const roll = Math.random();
      const role = roll < 0.02 ? 'gold' : (roll < 0.09 ? 'big' : 'normal');

      particles.push({
        kind: 'core',
        sx: ux, sy: uy, sz: uz,
        // 全屏分布的"远方家"（网格洗牌得来，避免扎堆）
        farU: fU,
        farV: fV,
        x: 0, y: 0, vx: 0, vy: 0,
        hx: 0, hy: 0,
        farX: 0, farY: 0,
        spriteRole: role,
        baseR: 0.35 + Math.random() * 0.55 + depth * 0.25,    // 0.35 ~ 1.15（均匀小）
        baseAlpha: 0.40 + Math.random() * 0.30 + depth * 0.20, // 0.40 ~ 0.90（抬下限，让暗粒子也明显）
        baseHue: 210 + (Math.random() - 0.5) * 8
      });
    }

    // 土星环：均匀小粒子（纯星尘环带）
    for (let i = 0; i < RING_COUNT; i++) {
      const t = Math.random();
      const thicknessOffset = (Math.random() - 0.5) * RING_THICKNESS;
      const verticalOffset  = (Math.random() - 0.5) * 8;
      const sizeJitter = Math.random();
      const [fU, fV] = nextFar();
      const roll = Math.random();
      const role = roll < 0.015 ? 'gold' : (roll < 0.07 ? 'big' : 'normal');
      particles.push({
        kind: 'ring',
        ringT: t,
        ringSpeed: 0.00005 + Math.random() * 0.00012,
        ringDelta: thicknessOffset,
        ringDy: verticalOffset,
        farU: fU,
        farV: fV,
        x: 0, y: 0, vx: 0, vy: 0,
        hx: 0, hy: 0,
        farX: 0, farY: 0,
        spriteRole: role,
        baseR: 0.30 + sizeJitter * 0.55,                // 0.3 ~ 0.85
        baseAlpha: 0.35 + Math.random() * 0.35,         // 0.35 ~ 0.70（抬下限）
        baseHue: 205 + (Math.random() - 0.5) * 10
      });
    }

    // 远景星点：均匀撒在屏幕上
    for (let i = 0; i < BG_COUNT; i++) {
      particles.push({
        kind: 'bg',
        sx: Math.random(),  // 0~1 屏幕比例
        sy: Math.random(),
        x: 0, y: 0, vx: 0, vy: 0,
        hx: 0, hy: 0,
        baseR: 0.5 + Math.random() * 0.9,
        baseAlpha: 0.25 + Math.random() * 0.55,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.0005 + Math.random() * 0.0015,
        baseHue: Math.random() < 0.92 ? 220 : 45      // 92% 冷白偏蓝，8% 金色点缀
      });
    }
  }

  // 把每颗粒子的 home 重新算出来（屏幕变化时）
  function rebuildHomes() {
    const tilt = RING_TILT_DEG * Math.PI / 180;
    const cosT = Math.cos(tilt), sinT = Math.sin(tilt);

    for (const p of particles) {
      if (p.kind === 'core') {
        const px = p.sx * CORE_RADIUS;
        const py = p.sy * CORE_RADIUS + p.sz * 6;
        p.hx = cx + px;
        p.hy = cy + py;
        // 全屏远方家位置（覆盖整个可视区域）
        p.farX = p.farU * W;
        p.farY = p.farV * H;
      } else if (p.kind === 'bg') {
        p.hx = p.sx * W;
        p.hy = p.sy * H;
      } else if (p.kind === 'ring') {
        // ring 也先算一次初始 home（每帧主循环里再用 ringHome 推进相位）
        const ang = p.ringT * Math.PI * 2;
        const rx = (RING_RADIUS_X + p.ringDelta);
        const ry = (RING_RADIUS_Y + p.ringDelta * 0.3);
        const ex = Math.cos(ang) * rx;
        const ey = Math.sin(ang) * ry;
        const rxr = ex * cosT - ey * sinT;
        const ryr = ex * sinT + ey * cosT;
        p.hx = cx + rxr;
        p.hy = cy + ryr + p.ringDy;
        p.ringFront = Math.sin(ang);
        p.farX = p.farU * W;
        p.farY = p.farV * H;
      }

      // 所有粒子：如果还没"出生"过（x===0 且 y===0），就把它们放到 home 附近的随机位置
      if (!p._spawned) {
        p._spawned = true;
        p.x = p.hx + (Math.random() - 0.5) * 60;
        p.y = p.hy + (Math.random() - 0.5) * 60;
      }
    }
  }

  // 计算环粒子当前帧的 home 位置（沿椭圆 + 倾斜）
  function ringHome(p, now) {
    p.ringT += p.ringSpeed * 16;          // 推进相位（约按 60fps 节拍）
    if (p.ringT > 1) p.ringT -= 1;
    const ang = p.ringT * Math.PI * 2;
    // 椭圆轨道（在屏幕平面内）
    const rx = (RING_RADIUS_X + p.ringDelta);
    const ry = (RING_RADIUS_Y + p.ringDelta * 0.3);
    const ex = Math.cos(ang) * rx;
    const ey = Math.sin(ang) * ry;
    // 旋转倾斜
    const tilt = RING_TILT_DEG * Math.PI / 180;
    const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
    const rxr =  ex * cosT - ey * sinT;
    const ryr =  ex * sinT + ey * cosT;
    p.hx = cx + rxr;
    p.hy = cy + ryr + p.ringDy;
    // ring 粒子的"远近"：当 sin(ang) > 0 表示在前面（更亮），< 0 在后面（更暗）
    p.ringFront = Math.sin(ang); // -1~1
  }

  // ------------------------------------------------------------------ 鼠标
  let mx = -9999, my = -9999;
  let lastMx = mx, lastMy = my;
  let mousePresent = false;
  let pressed = false;
  let pressStartT = 0;     // 按下的时间戳
  let pressIntensity = 0;  // 0~1，按住时间转化的"积蓄强度"
  let releaseEcho = 0;     // 松开后的爆发回响（0~1，逐帧衰减）
  let spreadAmount = 0;    // 0~1：星尘扩散到全屏的程度（张开手时→1，握拳时→0）
  let prevSpreadAmount = 0; // 上一帧的扩散程度（用于检测"张开五指"边沿，触发爆裂）
  let burstCooldownUntil = 0; // 爆裂节流：在此时间戳之前不再触发新的爆裂
  let burstFlash = 0;      // 爆裂亮度脉冲（0~1，逐帧衰减），用于散开过程中"亮起→渐淡"
  // ============================== 爆裂参数（效果 ①）==============================
  //   触发：spreadAmount 从 < 0.1 跨越到 ≥ 0.1 的瞬间（即"刚开始张开五指"）
  //   节流：1.2 秒内不会重复触发
  //   做法：给每颗 core/ring 粒子一个朝外的速度脉冲；离心力越强，距中心越近的粒子炸得越猛
  const BURST_TRIGGER_THRESHOLD = 0.1;
  const BURST_COOLDOWN_MS = 1200;
  const BURST_BASE_SPEED = 14;   // 基础爆裂速度（接近 vmax 上限，会立刻被限速截但保留方向）
  const BURST_RANDOM     = 6;    // 每颗粒子的随机额外速度
  const BURST_FLASH_DECAY_MS = 1100; // 亮度脉冲衰减时长（从 1.0 → 0 用多久）

  document.addEventListener('mousemove', (e) => {
    lastMx = mx; lastMy = my;
    mx = e.clientX; my = e.clientY;
    mousePresent = true;
  });
  document.addEventListener('mouseleave', () => { mousePresent = false; });
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    pressed = true;
    pressStartT = performance.now();
  });
  document.addEventListener('mouseup', () => {
    if (!pressed) return;
    pressed = false;
    // 松开时，把积蓄强度变成"回响"
    releaseEcho = Math.min(1, pressIntensity);
  });

  // ------------------------------------------------------------------ 主循环
  let lastFrame = performance.now();

  function frame(now) {
    const dt = Math.min(40, now - lastFrame);
    lastFrame = now;

    // —— 手势优先：如果摄像头检测到手，用手的位置 / 握拳程度替代鼠标输入 —— //
    // 关键：手势数据 ~30fps，粒子 60fps，直接每帧赋值会让"中间帧"风力=0；
    // 改成 mx/my 用 lerp 方式追赶 HAND 目标，每个粒子帧 mx 都在持续移动，
    // 风力 = 当前帧位移，自然连续。
    const HAND = window.RS_HAND;
    let targetSpread = 0;       // 这一帧"应该"的扩散程度
    if (HAND && HAND.ready && HAND.handPresent) {
      lastMx = mx; lastMy = my;
      // dt≈16ms 时 lerp ≈ 0.32；越大 dt 越靠近目标，整体平滑且跟手
      const lerpK = Math.min(1, dt / 50);
      mx += (HAND.handX - mx) * lerpK;
      my += (HAND.handY - my) * lerpK;
      mousePresent = true;
      // 滞回阈值：握拳要 >0.65 才进入 pressed，要 <0.45 才退出，避免抖动反复触发释放爆发
      const wasPressed = pressed;
      if (!pressed && HAND.fistAmount > 0.65) pressed = true;
      else if (pressed && HAND.fistAmount < 0.45) pressed = false;
      if (wasPressed && !pressed) {
        releaseEcho = Math.min(1, pressIntensity);
      }
      pressIntensity = HAND.fistAmount;

      // 张开程度 → 扩散：openAmount > 0.55 才开始扩散，>0.85 全扩散
      // 这样轻微张开（自然摊手）不会触发，必须明显伸出五指
      const openA = HAND.openAmount;
      targetSpread = Math.max(0, Math.min(1, (openA - 0.55) / 0.30));
    } else {
      if (pressed) {
        pressIntensity = Math.min(1, pressIntensity + dt / 1500);
      } else {
        pressIntensity = Math.max(0, pressIntensity - dt / 800);
      }
      // 没有手势时不扩散
      targetSpread = 0;
    }
    // 平滑过渡 spreadAmount（180ms 完成切换，散开/聚拢更跟手）
    const spreadStep = Math.min(1, dt / 180);
    spreadAmount += (targetSpread - spreadAmount) * spreadStep;
    // 回响（松开瞬间的爆发波纹）随时间衰减
    if (releaseEcho > 0) {
      releaseEcho = Math.max(0, releaseEcho - dt / 600);
    }

    // —— 爆裂触发（效果 ①）：spreadAmount 跨越 0.1 阈值的瞬间，且不在冷却期内 ——
    if (prevSpreadAmount < BURST_TRIGGER_THRESHOLD &&
        spreadAmount   >= BURST_TRIGGER_THRESHOLD &&
        now >= burstCooldownUntil) {
      burstCooldownUntil = now + BURST_COOLDOWN_MS;
      burstFlash = 1;   // 亮度脉冲拉到最大，之后逐帧衰减
      // 爆裂中心：用屏幕中心（形状所在位置），避免被远家位置带偏
      const bx = cx, by = cy;
      // 给所有 core/ring 粒子一个朝外的速度脉冲
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.kind === 'bg') continue;
        const dx = p.x - bx;
        const dy = p.y - by;
        const d = Math.hypot(dx, dy) || 1;
        // 离中心越近的粒子炸得越猛（更有"中心爆开"的能量集中感）
        const proximity = Math.max(0.4, 1 - d / 600);
        const speed = (BURST_BASE_SPEED + Math.random() * BURST_RANDOM) * proximity;
        p.vx = (dx / d) * speed;   // 注意：直接覆盖 vx/vy，不是叠加 → 让爆裂瞬间清晰
        p.vy = (dy / d) * speed;
      }
    }
    prevSpreadAmount = spreadAmount;
    // 亮度脉冲衰减（每帧逼近 0）
    if (burstFlash > 0) {
      burstFlash = Math.max(0, burstFlash - dt / BURST_FLASH_DECAY_MS);
    }

    // ============================== 形状模式状态机 ==============================
    //   依据：手势就绪且检测到手时，读 HAND.fingerCount
    //     1 → flower（5 瓣樱花）
    //     2 → star  （五角星）
    //     3 → heart （爱心）
    //     0/4/5 → 退出形状（回到默认球+环 + 鼠标交互）
    //   反抖核心：用滑动窗口主导值，而非瞬时值——单帧抖动不影响 pending 累计
    if (HAND && HAND.ready && HAND.handPresent) {
      // 1) 拇指容易误判 → 只用四指（食/中/无名/小）来判定形状
      const fc4 = (HAND.fingersUp[1] | 0) + (HAND.fingersUp[2] | 0) + (HAND.fingersUp[3] | 0) + (HAND.fingersUp[4] | 0);
      // 形状只接受 1/2/3；其他（0、4、5）一律视为"退出形状"
      let rawIntent;
      if (fc4 === 1)      rawIntent = 1;
      else if (fc4 === 2) rawIntent = 2;
      else if (fc4 === 3) rawIntent = 3;
      else                rawIntent = 0;   // 0、4 都映射成退出

      // 2) 推入滑动窗口
      intentHistory.push({ t: now, v: rawIntent });
      // 丢弃过期项（窗口外）
      while (intentHistory.length > 0 && now - intentHistory[0].t > INTENT_WIN_MS) {
        intentHistory.shift();
      }

      // 3) 计算窗口内的主导值（出现次数最多的 intent）
      let counts = [0, 0, 0, 0];   // 索引 = intent 值（0/1/2/3）
      for (let k = 0; k < intentHistory.length; k++) {
        counts[intentHistory[k].v]++;
      }
      let dominant = 0, bestC = -1;
      for (let v = 0; v < 4; v++) {
        if (counts[v] > bestC) { bestC = counts[v]; dominant = v; }
      }
      // 主导值至少要在窗口里出现 50% 以上才作数；否则保留上一帧的 pending 不变
      const majorityRatio = bestC / Math.max(1, intentHistory.length);
      if (majorityRatio >= 0.5) {
        // 4) 主导值变了才重置 pending 计时；这是反抖的关键
        if (dominant !== pendingFingerCount) {
          pendingFingerCount = dominant;
          pendingFingerSince = now;
        }
        // 5) 主导值稳定足够久 → 切换 / 退出
        if (now - pendingFingerSince >= SHAPE_HOLD_MS) {
          let newMode = shapeMode;
          if (dominant === 1)      newMode = 'flower';
          else if (dominant === 2) newMode = 'star';
          else if (dominant === 3) newMode = 'heart';
          else                     newMode = null;   // 0 → 退出形状
          if (newMode !== shapeMode) {
            shapeMode = newMode;
            shapeMappingDirty = true;
          }
        }
      }
      // majorityRatio < 0.5：当前帧手势在两个值之间剧烈摇摆 → 不动作，pending 保持
    } else {
      // 手离开画面：保留当前形状；清 pending + 清窗口避免下一次干扰
      pendingFingerCount = -1;
      intentHistory.length = 0;
    }

    // 形状采样点（每帧拿，缓存命中很快）
    let shapePoints = null;
    if (shapeMode) {
      shapePoints = getShapePoints(shapeMode, SHAPE_SCALE);
      if (shapeMappingDirty) {
        // 给每个 core/ring 粒子分配一个采样点索引（一次性映射，之后稳定）
        // 用粒子自己的索引模点数 + 一个轻随机偏移，避免重映射时画面跳一下
        let idx = 0;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (p.kind === 'bg') continue;
          p.shapeIdx = idx % shapePoints.length;
          // 给每颗粒子一个"个人邻域半径"——它的家不是精确点，而是该点周围一个小圆
          // 这样粒子永远停留在"快到位但还在飘"的那一帧（均匀、飘逸、不死板）
          // 半径 6~14px，每颗都不同，整体感觉像星尘自然凝聚而不是贴图
          p.shapeNbR = 6 + Math.random() * 8;
          // 邻域内的相位（用于慢漂，每颗粒子有自己的小圆周轨迹）
          p.shapePhase = Math.random() * Math.PI * 2;
          p.shapePhaseSpeed = 0.0006 + Math.random() * 0.0010;   // 极慢漂
          idx++;
        }
        shapeMappingDirty = false;
      }
    }
    // 形状中心：固定在屏幕中央 + 极轻微全局漂浮（让形状"活着"）
    // 漂浮幅度：水平 ±10px、垂直 ±6px，周期 ~7~9 秒，慢得几乎察觉不到但能让画面不死
    // 形状中心：固定在屏幕中央（不漂浮，符合"手不动画面不变"原则）
    const shapeCx = cx;
    const shapeCy = cy;


    // 清屏：alpha 0.85 → 上一帧迅速衰减，消除拖尾（图1 棉絮感的元凶）
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.fillRect(0, 0, W, H);

    // 切换到 lighter 模式：粒子叠加时自然发光（关键技巧！）
    ctx.globalCompositeOperation = 'lighter';

    // 鼠标速度（用于"风力"）
    const mvDx = mx - lastMx;
    const mvDy = my - lastMy;
    const mvSpeed = Math.hypot(mvDx, mvDy);

    // 当前情绪 t（0=蓝、1=红）：以 pressIntensity 为主，回响轻微回落
    // 但当 spreadAmount > 0（张开手）时，强制压回蓝色（星海效果不掺红紫）
    // 形状模式：强制保持蓝色，让图案干净不被情绪色干扰
    let emotionT = Math.max(0, Math.min(1, pressIntensity));
    emotionT *= (1 - spreadAmount);
    if (shapeMode) emotionT = 0;

    // 渲染所有粒子
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];

      // ring 粒子的 home 是动态的（每帧推进相位让环转起来）
      if (p.kind === 'ring') ringHome(p, now);

      // —— 扩散模式：把 core/ring 粒子的 home 在"原home"与"全屏远家"间插值
      let targetHx = p.hx, targetHy = p.hy;
      // 形状模式：把 core/ring 粒子的 home 锁到"采样点 + 邻域慢漂偏移"
      // 这样粒子永远停在"快到位但还在飘"的那一帧——均匀分布、飘逸、不死板
      if (shapeMode && shapePoints && p.kind !== 'bg' && typeof p.shapeIdx === 'number') {
        const sp = shapePoints[p.shapeIdx];
        // 慢漂：每颗粒子绕自己的采样点画一个微型 Lissajous 路径
        p.shapePhase += p.shapePhaseSpeed * dt;
        const phx = Math.cos(p.shapePhase) * p.shapeNbR;
        const phy = Math.sin(p.shapePhase * 1.3) * p.shapeNbR * 0.7;
        targetHx = shapeCx + sp.x + phx;
        targetHy = shapeCy + sp.y + phy;
      } else if (spreadAmount > 0.001 && p.kind !== 'bg') {
        targetHx = p.hx + (p.farX - p.hx) * spreadAmount;
        targetHy = p.hy + (p.farY - p.hy) * spreadAmount;
      }

      // —— 鼠标作用力（仅 core 和 ring）
      // 悬浮：粒子被推开（不是吸引！）+ 沿鼠标移动方向被"吹"飞 → 像拨开水雾的轻盈感
      // 扩散模式（张开手）下：跳过鼠标力，让 22500 粒子安静归位 → 流畅
      // 形状模式 / 捏合模式：跳过鼠标力，让粒子安静凝固成图案
      if (p.kind !== 'bg' && mousePresent && spreadAmount < 0.4 && !shapeMode) {
        // 扩散程度越高，鼠标影响越弱
        const mouseFade = 1 - spreadAmount / 0.4;
        const ddx = mx - p.x;
        const ddy = my - p.y;
        const dist = Math.hypot(ddx, ddy);

        if (pressed) {
          // 按住：粒子被强力拉向鼠标（汇聚）
          if (dist > 0.5) {
            const f = PRESS_PULL_STRENGTH * mouseFade;
            p.vx += (ddx / dist) * f * Math.min(20, dist) * 0.04;
            p.vy += (ddy / dist) * f * Math.min(20, dist) * 0.04;
          }
        } else if (dist < MOUSE_INFLUENCE_R) {
          // 悬浮 / 划过：推开 + 风力（关键改动！）
          const t = 1 - dist / MOUSE_INFLUENCE_R;
          // 推开力：方向是"远离鼠标"（负向），距离越近推得越猛
          const pushStrength = MOUSE_PUSH_STRENGTH * t * t * mouseFade;
          if (dist > 0.5) {
            p.vx -= (ddx / dist) * pushStrength;
            p.vy -= (ddy / dist) * pushStrength;
          }

          // 风力：沿鼠标移动方向把粒子"吹"走（鼠标越快、越近，吹得越猛）
          if (mvSpeed > 1) {
            const wind = Math.min(1, mvSpeed / 25);
            p.vx += mvDx * MOUSE_WIND_STRENGTH * wind * t * mouseFade;
            p.vy += mvDy * MOUSE_WIND_STRENGTH * wind * t * mouseFade;
          }
        }

        // 松开瞬间的爆发波纹：把所有粒子从鼠标处往外踢一脚
        if (releaseEcho > 0.6 && dist < 360 && dist > 0.5) {
          const power = (releaseEcho - 0.6) / 0.4 * RELEASE_KICK_SPEED;
          p.vx += (ddx / dist) * -power * 0.8;
          p.vy += (ddy / dist) * -power * 0.8;
        }
      }

      // —— 回家力：朝 home（已含扩散插值）靠拢
      // 扩散时反而加强回家力，让粒子稳定停在远家 → 干净星海，不漂
      // 形状模式：适度加强回家力，让粒子能聚拢成形 —— 但不能太强（太强会"钉死"，失去飘逸感）
      const homeDx = targetHx - p.x;
      const homeDy = targetHy - p.y;
      let homeStrength = p.kind === 'bg' ? 0.06 : 0.140;   // 极速档：拉力大幅加强
      if (p.kind !== 'bg' && spreadAmount > 0.001) {
        homeStrength *= (1 + spreadAmount * 1.5);   // 扩散时回家力 ×2.5
      }
      if (p.kind !== 'bg' && shapeMode) {
        homeStrength *= 2.5;                        // 形状模式：再加力（×2.5），让粒子更快归位
      }
      p.vx += homeDx * homeStrength * 0.18;
      p.vy += homeDy * homeStrength * 0.18;

      // —— 阻尼（极速档：0.86 → 0.82，更狠的刹车配合 ×4.0 拉力，避免过冲抖动）
      p.vx *= 0.82;
      p.vy *= 0.82;

      // —— 飞行限速：避免单帧位移过大形成"流星轨迹"（拖尾元凶之一）
      // 扩散过程中粒子要飞很远，但每帧最多 6px 内 → 拖影自然消失
      // 形状模式：限速适度（8），保留飘逸感，又不会冲过形状轮廓
      // 爆裂窗口（触发后 350ms 内）：临时把限速放到 18，让爆裂有"猛劲"
      // 捏合模式：限速很紧（6），让球形紧实
      // 捏合弹起期：放宽到 16，让"弹"的劲道出来
      let vmax = spreadAmount > 0.05 ? 10 : 40;
      if (p.kind !== 'bg' && shapeMode) vmax = 38;
      // burstCooldownUntil 减去 BURST_COOLDOWN_MS 是触发时刻；触发后 350ms 内为爆裂窗口
      const burstStartedAt = burstCooldownUntil - BURST_COOLDOWN_MS;
      const inBurstWindow = (now >= burstStartedAt) && (now < burstStartedAt + 350);
      if (p.kind !== 'bg' && inBurstWindow) vmax = 45;
      if (p.vx > vmax) p.vx = vmax; else if (p.vx < -vmax) p.vx = -vmax;
      if (p.vy > vmax) p.vy = vmax; else if (p.vy < -vmax) p.vy = -vmax;

      // —— 微小布朗运动（飘逸感的核心来源）
      //   默认形态：开启（让球+环看起来有"星尘"质感）
      //   扩散模式：关闭让画面安静
      //   形状模式：关闭！形状内部的"漂浮"由 Lissajous 慢漂提供（连续、有方向），
      //            布朗噪声只会让形状显得抖动神经质，不要它
      if (p.kind === 'core' && (i & 1) && spreadAmount < 0.3 && !shapeMode) {
        p.x += (Math.random() - 0.5) * 0.5;
        p.y += (Math.random() - 0.5) * 0.5;
      }
      // ring 粒子在形状模式下也不再抖动（保持和 core 一致的稳定）

      // —— 位置更新
      p.x += p.vx;
      p.y += p.vy;

      // —— 渲染
      let r = p.baseR;
      let alpha = p.baseAlpha;

      // 闪烁（仅 bg）
      if (p.kind === 'bg') {
        const tw = Math.sin(p.twinklePhase + now * p.twinkleSpeed);
        alpha = p.baseAlpha * (0.55 + 0.45 * (tw * 0.5 + 0.5));
      }

      // ring 前/后景深变化（环整体提亮：背面 0.45→0.65，让"环"轮廓更连贯）
      if (p.kind === 'ring' && typeof p.ringFront === 'number') {
        const front = (p.ringFront + 1) / 2;     // 0(后) ~ 1(前)
        r = p.baseR * (0.8 + 0.5 * front);       // 尺寸：背面也大一点
        alpha = p.baseAlpha * (0.65 + 0.35 * front);  // alpha：背面也亮一截
      }

      // 渲染：用 sprite 贴图（drawImage 比 arc+fill 快 3-5 倍）
      let sprite;
      if (p.kind === 'bg') {
        sprite = (p.baseHue === 45) ? bgSpriteGold : bgSpriteWhite;
        const size = r * 5;
        ctx.globalAlpha = Math.min(1, alpha * BG_STARDUST_BRIGHTNESS);
        ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
      } else {
        // —— 颜色层次（散开过程）：让 emotionT 因粒子距中心距离而异，形成"中心暖→外冷"的渐变
        // 仅在散开有进展（spreadAmount > 0.05）且非形状模式下生效；不打扰其他状态
        let pEmotion = emotionT;
        if (spreadAmount > 0.05 && !shapeMode) {
          const ddx = p.x - cx;
          const ddy = p.y - cy;
          const dCenter = Math.hypot(ddx, ddy);
          // 离中心 0~400px 映射到 emotionT 0.55~0.0：近处暖色（紫粉），远处冷色（蓝）
          // 0.55 对应 hsl(~285,...)的紫色，做出"核心暖→外缘蓝"的层次
          const centerWarmth = Math.max(0, 1 - dCenter / 400);
          // 散开时把 pEmotion 推向 0.55*centerWarmth；散开越深、距中心越近越暖
          pEmotion = 0.55 * centerWarmth * Math.min(1, spreadAmount * 1.5);
        }
        sprite = pickSprite(pEmotion, p);
        // 不同角色不同尺寸：normal 极小、big 中等、gold 中等
        let sizeMul = 3.0;
        if (p.spriteRole === 'big')  sizeMul = 3.8;
        if (p.spriteRole === 'gold') sizeMul = 3.6;
        // 扩散时尺寸轻微提升 + 爆裂期尺寸再放大（亮度脉冲的视觉一部分）
        const size = r * sizeMul * (1 + spreadAmount * 0.10) * (1 + burstFlash * 0.35);
        // 亮度：基础 × 全局亮度系数 ×（1 + burstFlash×0.7）→ 爆裂瞬间最亮 1.7 倍，渐淡
        ctx.globalAlpha = Math.min(1, alpha * STARDUST_BRIGHTNESS * (1 + burstFlash * 0.7));
        ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1; // 复位

    // —— 把当前手势状态喂给音效引擎，让 BGM 的听感跟着手变 ——
    if (window.RS_BGM) {
      const HAND2 = window.RS_HAND;
      window.RS_BGM.apply({
        handPresent : !!(HAND2 && HAND2.handPresent),
        fistAmount  : HAND2 ? HAND2.fistAmount : 0,
        openAmount  : HAND2 ? HAND2.openAmount : 0,
        handX       : HAND2 ? HAND2.handX : 0,
        handY       : HAND2 ? HAND2.handY : 0,
        fingerCount : HAND2 ? HAND2.fingerCount : 0,
        burstFlash  : burstFlash,
      });
    }

    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ 启动
  buildParticles();
  resize();
  window.addEventListener('resize', () => {
    clearTimeout(window.__rsResizeT);
    window.__rsResizeT = setTimeout(resize, 120);
  });
  // 直接进入粒子动画（不再走调试帧）
  requestAnimationFrame(frame);

  window.__rsDebug = () => console.log({
    total: particles.length,
    pressed, pressIntensity: pressIntensity.toFixed(2),
    releaseEcho: releaseEcho.toFixed(2),
    canvasSize: { w: canvas.width, h: canvas.height, cssW: canvas.clientWidth, cssH: canvas.clientHeight },
    sample: particles.slice(0, 3).map(p => ({ kind: p.kind, x: p.x, y: p.y, hx: p.hx, hy: p.hy }))
  });
})();
