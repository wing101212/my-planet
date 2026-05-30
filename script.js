/* ===========================================================
 *  封面动效：鼠标视差（轻微）+ 流星（自然柔和）
 * =========================================================== */

/* —— 1. 鼠标视差：已关闭 —— */
// (function initParallax() { ... })();

/* —— 1.4 星球点击：中央月球 + 4 颗小星球，分别跳到各自子页 —— */
(function initPlanetNavigation() {
  // 子页面映射（路径之后想换名字直接改这里）
  const SECTION_TO_URL = {
    rose:      'rose-planet.html',  // 中央大月球：玫瑰星（核心入口，自我/思考）
    dream:     'dream.html',        // 左上 土星 → 梦星（B 路·明面入口，需连点 3 次）
    resonance: 'resonance.html',    // 右上 木星 → 共鸣星（手势驱动星尘）
    projects:  'projects.html',     // 备用：项目（已被 resonance 替换）
    hobbies:   'gallery.html',      // 左下 月狐 → 画廊星（夜画廊：梵高 + 莫奈）
    contact:   'diary.html',        // 右下 玫瑰星小图 → 日记星（星空 + 可写日记）
  };

  /** 直接整页淡出 → 跳转 */
  function flyTo(url) {
    document.body.style.transition = 'opacity 0.5s ease';
    document.body.style.opacity    = '0';
    setTimeout(() => { window.location.href = url; }, 480);
  }

  // 中央大月球：通过 .planet-hover-zone 接收点击
  const centerZone = document.querySelector('.planet-hover-zone[data-section]');
  if (centerZone) {
    centerZone.addEventListener('click', () => {
      const sec = centerZone.dataset.section;
      flyTo(SECTION_TO_URL[sec] || 'rose-planet.html');
    });
  }

  // 4 颗小星球
  document.querySelectorAll('.mini-planet').forEach(p => {
    // —— 梦星·特殊处理：连点 3 次才进入；前两次只是"门挡了一下" ——
    if (p.classList.contains('dream-star')) {
      let dreamClicks = 0;
      let dreamLastClickMs = 0;
      const DREAM_RESET_MS = 1800; // 1.8s 内的点击算连击，超时清零

      p.addEventListener('click', () => {
        const now = performance.now();
        if (now - dreamLastClickMs > DREAM_RESET_MS) dreamClicks = 0;
        dreamLastClickMs = now;
        dreamClicks++;

        if (dreamClicks >= 3) {
          // 第 3 次：标记 sessionStorage（dream.html 据此调整 loading 文案）
          try { sessionStorage.setItem('dream:gateway', 'star'); } catch (err) {}
          // 屏幕缓慢暗化 + 模糊，然后跳转
          document.body.style.transition = 'opacity 1.4s ease-in, filter 1.4s ease-in';
          document.body.style.opacity = '0';
          document.body.style.filter = 'brightness(0.2) blur(4px)';
          setTimeout(() => { window.location.href = SECTION_TO_URL.dream; }, 1380);
          return;
        }

        // 第 1 / 第 2 次：触发"门挡了一下"——整页瞬间一暗，星身震一下
        document.documentElement.classList.add('dream-blocked');
        p.classList.remove('dream-shake');
        void p.offsetWidth;          // 强制重排，重启动画
        p.classList.add('dream-shake');
        setTimeout(() => {
          document.documentElement.classList.remove('dream-blocked');
        }, 480);
      });
      return; // 跳过下面通用 click
    }

    // —— 其它星球：直接淡出跳转 ——
    p.addEventListener('click', () => {
      const sec = p.dataset.section;
      const url = SECTION_TO_URL[sec];
      if (!url) return;
      flyTo(url);
    });
  });
})();

/* —— 1.5 动态闪烁星：在屏幕里随机撒星，避开中央星球区域 —— */
(function initTwinkleStars() {
  const layer = document.querySelector('.twinkle-stars');
  if (!layer) return;

  const COUNT = 180;                   // 星星数量
  const W = window.innerWidth;
  const H = window.innerHeight;
  // 中心星球大约占据屏幕宽 50%，纵向也差不多 → 给中央留一个椭圆"禁区"
  const cx = W / 2, cy = H / 2;
  const exRx = W * 0.28;               // 禁区椭圆半径 X
  const exRy = H * 0.32;               // 禁区椭圆半径 Y

  function isInsideExclusion(x, y) {
    const dx = (x - cx) / exRx;
    const dy = (y - cy) / exRy;
    return dx * dx + dy * dy < 1;
  }

  for (let i = 0; i < COUNT; i++) {
    let x, y, tries = 0;
    // 随机找一个不在中央禁区的位置
    do {
      x = Math.random() * W;
      y = Math.random() * H;
      tries++;
    } while (isInsideExclusion(x, y) && tries < 20);
    if (isInsideExclusion(x, y)) continue;

    const star = document.createElement('div');
    star.className = 'ts';

    // 随机大小：1~2.5px
    const size = 1 + Math.random() * 1.5;
    // 随机闪烁周期：2~6 秒
    const dur = 2 + Math.random() * 4;
    // 随机延迟：让每颗星不同步
    const delay = -Math.random() * dur;
    // 随机最亮值：0.5~1
    const peak = 0.5 + Math.random() * 0.5;

    star.style.left = x + 'px';
    star.style.top  = y + 'px';
    star.style.width  = size + 'px';
    star.style.height = size + 'px';
    star.style.setProperty('--dur', dur + 's');
    star.style.setProperty('--delay', delay + 's');
    star.style.setProperty('--peak', peak);

    // 让稍大的星星带一点光晕
    if (size > 1.7) {
      star.style.boxShadow = `0 0 ${size * 2}px ${size * 0.6}px rgba(255,255,255,0.5)`;
    }

    layer.appendChild(star);
  }
})();

/* —— 2. 流星：CSS 关键帧驱动，更自然的淡入淡出 —— */
(function initMeteors() {
  const layer = document.querySelector('.meteor-layer');
  if (!layer) return;

  /**
   * 生成一颗流星
   * @param {'high'|'low'} track 走"靠上"轨道还是"靠下"轨道
   */
  function spawnMeteor(track = 'high') {
    const W = window.innerWidth;
    const H = window.innerHeight;

    let startX, startY;
    if (track === 'high') {
      // 靠上的轨道：起点紧贴屏幕右上角
      startX = W * (0.75 + Math.random() * 0.2);   // 75%~95%
      startY = H * (0.0  + Math.random() * 0.15);  // 0%~15%
    } else {
      // 靠下的轨道：起点在右侧中部偏下
      startX = W * (0.6  + Math.random() * 0.3);   // 60%~90%
      startY = H * (0.35 + Math.random() * 0.25);  // 35%~60%
    }

    // 飞行方向：朝左下方（屏幕坐标，y 向下为正）
    const dirDeg = 150 + Math.random() * 20;
    const dirRad = dirDeg * Math.PI / 180;

    const dist = Math.hypot(W, H) * 1.0;
    const tx = Math.cos(dirRad) * dist;
    const ty = Math.sin(dirRad) * dist;

    const tailAngleDeg = dirDeg;
    const duration = 4000 + Math.random() * 1500;

    const m = document.createElement('div');
    m.className = 'meteor';
    m.style.left = startX + 'px';
    m.style.top  = startY + 'px';
    m.style.setProperty('--tx', tx + 'px');
    m.style.setProperty('--ty', ty + 'px');
    m.style.setProperty('--angle', tailAngleDeg + 'deg');
    m.style.setProperty('--duration', duration + 'ms');

    layer.appendChild(m);
    setTimeout(() => m.remove(), duration + 200);
    return duration;
  }

  // 两条独立的轨道循环：一颗在"高轨"，一颗在"低轨"，互不干扰
  function loopTrack(track) {
    const duration = spawnMeteor(track);
    // 同一轨道内：上一颗划完才放下一颗（避免同轨道两颗叠一起）
    const next = duration * (0.85 + Math.random() * 0.2);
    setTimeout(() => loopTrack(track), next);
  }

  // 高轨先发一颗，低轨稍微延后一点（视觉上更错落）
  setTimeout(() => loopTrack('high'), 600);
  setTimeout(() => loopTrack('low'),  1800);

  // 调试用
  window.__shootMeteor = spawnMeteor;
})();
