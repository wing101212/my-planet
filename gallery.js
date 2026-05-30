/* ==========================================================================
 *  画廊星 · gallery.js (v7 手电筒探索版)
 *
 *  - 12 张画散布全屏，默认隐藏（opacity 0）
 *  - 鼠标 = 手电筒：跟随鼠标的柔和白光晕；鼠标慢→光圈大、快→光圈小
 *  - 画作可见度 = "凝视进度" gaze（0~1）：
 *      在光圈范围内每帧累加（停留 ≥ 1s 累满 → 完全清晰）
 *      离开光圈每帧衰减
 *  - 点击画 → 进入锁定态：光圈消失、其它画隐藏、被点的画放大 1.7×、眼珠盯着
 *    再次点击 / Esc / 点空白 → 解锁
 * ========================================================================== */

(function () {
  'use strict';

  // ==========================================================================
  //  画作数据
  // ==========================================================================
  const GALLERY_DATA = [
    { src: 'assets/gallery/art-1.jpg' },
    { src: 'assets/gallery/art-3.jpg' },
    { src: 'assets/gallery/art-4.jpg' },
    { src: 'assets/gallery/art-7.jpg' },
    { src: 'assets/gallery/art-8.jpg' },
    { src: 'assets/gallery/art-10.jpg' },
    { src: 'assets/gallery/art-12.jpg' },
    { src: 'assets/gallery/art-13.jpg' },
    { src: 'assets/gallery/art-15.jpg' },
    { src: 'assets/gallery/art-17.jpg' },
    { src: 'assets/gallery/art-18.jpg' },
    { src: 'assets/gallery/art-19.jpg' }
  ];

  // ==========================================================================
  //  常量参数（可调旋钮）
  // ==========================================================================
  const FILL_TIME_MS    = 2000;   // 凝视累满需要的时长（≥2s 才完全清晰）
  const FADE_TIME_MS    = 350;    // 离开光圈后从满到 0 的时长（更快 → 一移开就消失）
  const FLASH_R_MIN     = 35;     // 光圈最小半径（px，鼠标快时）
  const FLASH_R_MAX     = 80;     // 光圈最大半径（px，鼠标慢/不动时）
  const SPEED_TO_SMALL  = 1.2;    // 鼠标"快"的阈值（px/ms 的倒数，越大越敏感）
  const EYE_AVOID_R     = 180;    // 中央眼睛区域的避让半径（px）
  const ART_MIN_GAP_PX  = 30;     // 两幅画之间最少留的距离（px）
  const FLOAT_NAMES     = ['g-float-a','g-float-b','g-float-c','g-float-d','g-float-e','g-float-f'];

  // ==========================================================================
  //  画作整屏散布（避开中央眼睛 + 互不重叠）
  // ==========================================================================
  const scatterEl = document.getElementById('g-scatter');
  const arts      = [];   // [{ el, cx, cy, sizePx }]，cx/cy 为屏幕像素中心点

  function layoutPaintings() {
    if (!scatterEl) return;
    scatterEl.innerHTML = '';
    arts.length = 0;

    const W = window.innerWidth;
    const H = window.innerHeight;
    const cxScreen = W / 2;
    const cyScreen = H / 2;

    // 画的尺寸（vw -> px），并做 80~160 的硬夹紧
    function pickSize() {
      const vw = 9 + Math.random() * 4;        // 9~13vw
      let px = (vw / 100) * W;
      px = Math.max(80, Math.min(160, px));
      return px;
    }

    // 给每张画找一个不撞中央眼睛区、也不撞其它画的位置（最多 80 次试错）
    GALLERY_DATA.forEach((art, i) => {
      const sizePx = pickSize();
      const half = sizePx / 2;
      let placed = null;

      for (let tries = 0; tries < 80; tries++) {
        // 安全边距：画完整在屏幕里（左右上下都留 4% 安全区）
        const x = half + 12 + Math.random() * (W - sizePx - 24);
        const y = half + 12 + Math.random() * (H - sizePx - 24);

        // 距中央眼睛区域太近？跳过
        const dEye = Math.hypot(x - cxScreen, y - cyScreen);
        if (dEye < EYE_AVOID_R + half * 0.6) continue;

        // 与已放画太近？跳过
        let bad = false;
        for (const a of arts) {
          const d = Math.hypot(x - a.cx, y - a.cy);
          if (d < (sizePx / 2 + a.sizePx / 2 + ART_MIN_GAP_PX)) { bad = true; break; }
        }
        if (bad) continue;

        placed = { x, y };
        break;
      }

      // 兜底：实在找不到（屏幕太小），允许跟眼睛区重叠，仅保证不出屏
      if (!placed) {
        placed = {
          x: half + 12 + Math.random() * (W - sizePx - 24),
          y: half + 12 + Math.random() * (H - sizePx - 24)
        };
      }

      const el = document.createElement('div');
      el.className = 'g-art';
      el.style.setProperty('--x', placed.x + 'px');
      el.style.setProperty('--y', placed.y + 'px');
      el.style.setProperty('--size', sizePx + 'px');
      el.style.setProperty('--visible', '0');
      el.dataset.index = i;

      const floater = document.createElement('div');
      floater.className = 'g-art-floater';
      floater.style.setProperty('--float-name',  FLOAT_NAMES[Math.floor(Math.random()*FLOAT_NAMES.length)]);
      floater.style.setProperty('--float-dur',   (6 + Math.random()*4).toFixed(2) + 's');
      floater.style.setProperty('--float-delay', (-Math.random()*5).toFixed(2) + 's');

      const img = document.createElement('img');
      img.src = art.src;
      img.draggable = false;
      floater.appendChild(img);
      el.appendChild(floater);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleLock(el);
      });

      scatterEl.appendChild(el);
      arts.push({ el, cx: placed.x, cy: placed.y, sizePx, gaze: 0 });
    });
  }

  // ==========================================================================
  //  鼠标位置 + 速度（指数平滑，避免抖动）
  // ==========================================================================
  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let lastX = mouseX, lastY = mouseY, lastT = performance.now();
  let smoothedSpeed = 0;        // px/ms

  document.addEventListener('mousemove', (e) => {
    const now = performance.now();
    const dt = Math.max(1, now - lastT);
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    const v = Math.hypot(dx, dy) / dt;     // px/ms

    smoothedSpeed = smoothedSpeed * 0.7 + v * 0.3;

    lastX = e.clientX;
    lastY = e.clientY;
    lastT = now;

    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  // ==========================================================================
  //  手电筒光圈
  // ==========================================================================
  const flashEl = document.getElementById('g-flashlight');
  let currentR = FLASH_R_MAX;

  function updateFlashlight() {
    if (!flashEl) return;
    // 速度越大 → 光圈越小：在 0 ~ SPEED_TO_SMALL 速度区间映射 R_MAX → R_MIN
    const t = Math.min(1, smoothedSpeed / SPEED_TO_SMALL);
    const targetR = FLASH_R_MAX - (FLASH_R_MAX - FLASH_R_MIN) * t;
    // 自身平滑（避免突兀）
    currentR = currentR * 0.85 + targetR * 0.15;

    flashEl.style.setProperty('--x', mouseX + 'px');
    flashEl.style.setProperty('--y', mouseY + 'px');
    flashEl.style.setProperty('--r', currentR.toFixed(1) + 'px');
  }

  // ==========================================================================
  //  画的"凝视进度" gaze（0~1）
  //
  //  每帧：
  //    - 画到鼠标的距离 d
  //    - 若 d < currentR + sizePx*0.4 → 在光圈内 → gaze 累加 dt/FILL_TIME_MS
  //    - 否则 → gaze 衰减 dt/FADE_TIME_MS
  //  visible = gaze（夹到 0~1）
  // ==========================================================================
  let lastFrame = performance.now();

  function tick() {
    const now = performance.now();
    const dt  = now - lastFrame;
    lastFrame = now;

    if (!locked) {
      // 鼠标长时间不动时 smoothedSpeed 衰减 → 光圈逐渐变大
      smoothedSpeed *= Math.pow(0.9, dt / 16);

      updateFlashlight();

      const inFill = dt / FILL_TIME_MS;
      const inFade = dt / FADE_TIME_MS;

      for (const a of arts) {
        const d = Math.hypot(mouseX - a.cx, mouseY - a.cy);
        // "在光圈内"：光圈半径 + 画自身半径的 20%（光要更准地对准画心，更难找）
        const reach = currentR + a.sizePx * 0.2;

        if (d < reach) {
          a.gaze = Math.min(1, a.gaze + inFill);
        } else {
          a.gaze = Math.max(0, a.gaze - inFade);
        }

        // 把线性 gaze 映射成 ease-out 曲线（前期快显轮廓，后期慢慢清晰）
        // 曲线：1 - (1 - g)^2.2，前 30% 时间已能看到 ~50%，避免最后一刻才"啪"地变清楚
        const g = a.gaze;
        const visible = 1 - Math.pow(1 - g, 2.2);
        a.el.style.setProperty('--visible', visible.toFixed(3));
      }
    }

    updatePupils();
    requestAnimationFrame(tick);
  }

  // ==========================================================================
  //  眼珠追鼠标 / 锁定
  // ==========================================================================
  const eyesEl   = document.getElementById('g-eyes');
  const pupilL   = document.getElementById('g-pupil-left');
  const pupilR   = document.getElementById('g-pupil-right');
  const eyeLeft  = pupilL && pupilL.parentElement;
  const eyeRight = pupilR && pupilR.parentElement;

  let locked = false;
  let lockedTarget = null;

  function updatePupils() {
    let tx, ty;
    if (locked && lockedTarget) {
      const r = lockedTarget.getBoundingClientRect();
      tx = r.left + r.width  / 2;
      ty = r.top  + r.height / 2;
    } else {
      tx = mouseX;
      ty = mouseY;
    }
    aimPupil(eyeLeft,  pupilL, tx, ty);
    aimPupil(eyeRight, pupilR, tx, ty);
  }

  function aimPupil(eye, pupil, tx, ty) {
    if (!eye || !pupil) return;
    const er = eye.getBoundingClientRect();
    const cx = er.left + er.width  / 2;
    const cy = er.top  + er.height / 2;
    const R = er.width / 2;
    const r = R * 0.46;
    const maxOffset = R - r - 2;

    let dx = tx - cx;
    let dy = ty - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxOffset) {
      const s = maxOffset / dist;
      dx *= s; dy *= s;
    }
    pupil.style.setProperty('--px', dx.toFixed(2) + 'px');
    pupil.style.setProperty('--py', dy.toFixed(2) + 'px');
  }

  // ==========================================================================
  //  锁定 / 解锁
  // ==========================================================================
  function toggleLock(artEl) {
    if (locked && lockedTarget === artEl) unlock();
    else                                   lock(artEl);
  }

  function lock(artEl) {
    locked = true;
    lockedTarget = artEl;
    scatterEl.classList.add('locked');
    eyesEl.classList.add('locked');
    flashEl.classList.add('hidden');
    arts.forEach(a => a.el.classList.remove('g-art-active'));
    artEl.classList.add('g-art-active');
  }

  function unlock() {
    locked = false;
    lockedTarget = null;
    scatterEl.classList.remove('locked');
    eyesEl.classList.remove('locked');
    flashEl.classList.remove('hidden');
    arts.forEach(a => a.el.classList.remove('g-art-active'));
  }

  // 点空白 / Esc 解锁
  document.addEventListener('click', (e) => {
    if (!locked) return;
    if (!e.target.closest('.g-art')) unlock();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && locked) unlock();
  });

  // 窗口尺寸变了 → 重新散布画作
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      layoutPaintings();
      if (locked) unlock();   // 重排后旧的 lockedTarget 失效
    }, 250);
  });

  // ==========================================================================
  //  拉灯：双向开关（默认关灯 → 拉灯开 → 再拉关）
  //  - 整屏暖白闪 180ms 模拟通电
  //  - 切换 .gallery.is-lights-off
  // ==========================================================================
  const stageEl  = document.getElementById('g-stage');
  const pullEl   = document.getElementById('g-pull');
  const flashEl2 = document.getElementById('g-flash');
  let lightsOn   = false;

  function toggleLights() {
    // 拉绳的"被拉下"动画
    pullEl.classList.remove('is-pulled');
    void pullEl.offsetWidth;
    pullEl.classList.add('is-pulled');

    // 整屏闪光（开灯时才闪，关灯不闪）
    if (!lightsOn && flashEl2) {
      flashEl2.classList.remove('is-on');
      void flashEl2.offsetWidth;
      flashEl2.classList.add('is-on');
      setTimeout(() => flashEl2.classList.remove('is-on'), 450);
    }

    lightsOn = !lightsOn;
    if (lightsOn) {
      stageEl.classList.remove('is-lights-off');
    } else {
      stageEl.classList.add('is-lights-off');
      // 关灯时若有锁定，自动解锁
      if (locked) unlock();
    }
  }

  if (pullEl) {
    pullEl.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLights();
    });
  }

  // ==========================================================================
  //  眨眼：8~12 秒随机一次
  //  - 灯关着不眨（节省）
  //  - 锁定态依然眨（眨眼是"它活着"的标志，不影响盯着画）
  // ==========================================================================
  function scheduleBlink() {
    const wait = 8000 + Math.random() * 4000;
    setTimeout(() => {
      if (lightsOn && document.visibilityState === 'visible') {
        if (eyeLeft)  triggerBlink(eyeLeft);
        if (eyeRight) triggerBlink(eyeRight);
      }
      scheduleBlink();
    }, wait);
  }
  function triggerBlink(eyeEl) {
    eyeEl.classList.remove('is-blinking');
    void eyeEl.offsetWidth;
    eyeEl.classList.add('is-blinking');
    setTimeout(() => eyeEl.classList.remove('is-blinking'), 220);
  }

  // ==========================================================================
  //  启动
  // ==========================================================================
  layoutPaintings();
  requestAnimationFrame(tick);
  scheduleBlink();

})();
