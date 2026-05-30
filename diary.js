/* ==========================================================================
 *  日记星 · diary.js (v530 - 流星 + 暖金色自生星 + 持久化)
 *
 *  规则：
 *    1. 流星佛系出现（15~40s 间隔，12~15s 慢飞）
 *    2. 接住流星 → 凝结临时星 → 弹出全屏写作框
 *    3. 关闭写作框：
 *       a. 内容存入 localStorage（key: diary_stars_v2）
 *       b. 临时星淡出消失（视觉归零）
 *       c. 在屏幕上方 0~35% 星空区随机点亮一颗暖金色"自生星"
 *    4. 自生星永久存在，可点击 → 重新打开对应日记继续编辑
 *    5. 内容为空（标题正文都没写）则不保存、不生成自生星
 * ========================================================================== */

(function () {
  'use strict';

  // -------------------- 常量 --------------------
  const STORAGE_KEY = 'diary_stars_v2';
  const SCHEMA_VERSION = 2;

  // 启动时清掉旧版本可能留下的存储（一次性迁移）
  try { localStorage.removeItem('diary_stars_v1'); } catch (_) {}

  // 流星参数
  const METEOR_INTERVAL_MIN_MS = 15 * 1000;
  const METEOR_INTERVAL_MAX_MS = 40 * 1000;
  const METEOR_DURATION_MIN_MS = 12000;
  const METEOR_DURATION_MAX_MS = 15000;
  const METEOR_FIRST_DELAY_MS = 4000;

  // 自生星出现的范围：九宫格的"中上格"（屏幕中列 × 最上排）
  // 中列 X: 33.33% ~ 66.66%；上排 Y: 0% ~ 33.33%；各加 4% 安全边
  const SKY_X_MIN = 1 / 3 + 0.04;  // ≈ 0.373
  const SKY_X_MAX = 2 / 3 - 0.04;  // ≈ 0.627
  const SKY_Y_MIN = 0.04;
  const SKY_Y_MAX = 1 / 3 - 0.04;  // ≈ 0.293
  const MIN_STAR_DISTANCE = 0.04;  // 自生星之间最小距离

  // -------------------- 工具 --------------------
  function uid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function randBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  // -------------------- 数据层 --------------------
  function loadStars() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { version: SCHEMA_VERSION, stars: [] };
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || !Array.isArray(data.stars)) {
        return { version: SCHEMA_VERSION, stars: [] };
      }
      data.stars = data.stars.filter(s =>
        s && typeof s.id === 'string'
          && typeof s.x === 'number' && typeof s.y === 'number'
          && s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1
      ).map(s => ({
        id: s.id,
        x: s.x,
        y: s.y,
        title: typeof s.title === 'string' ? s.title : '',
        content: typeof s.content === 'string' ? s.content : '',
        createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
        updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now()
      }));
      return data;
    } catch (e) {
      console.warn('[diary] localStorage 读取失败', e);
      return { version: SCHEMA_VERSION, stars: [] };
    }
  }
  function saveStars() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (e) { console.error('[diary] 保存失败', e); }
  }

  // -------------------- 应用状态 --------------------
  const state = loadStars();
  let editingId = null;     // 当前正在写作 / 编辑的星 id（null = 新接住的流星，尚未保存）
  let pendingMeteorPos = null; // { x, y } 接住流星时的临时落点（仅给临时星用）
  let meteorTimer = null;
  let activeMeteorEl = null;
  let pendingTempStarEl = null; // 临时星 DOM（接住瞬间凝结的，不持久化）

  // -------------------- DOM 引用 --------------------
  const $world = document.getElementById('ds-world');
  const $modal = document.getElementById('ds-modal');
  const $mask = document.getElementById('ds-modal-mask');
  const $close = document.getElementById('ds-modal-close');
  const $title = document.getElementById('ds-modal-title');
  const $content = document.getElementById('ds-modal-content');
  const $bg = document.getElementById('ds-bg');

  // 三个图层：自生星层（最底）/ 流星层 / 临时星层（最高）
  function ensureLayer(id, cls) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.className = cls;
      $world.appendChild(el);
    }
    return el;
  }
  const $stars = ensureLayer('ds-stars', 'ds-stars');
  const $meteors = ensureLayer('ds-meteors', 'ds-meteors');
  const $flash = ensureLayer('ds-flash', 'ds-flash');
  const $tempStarLayer = ensureLayer('ds-temp-star-layer', 'ds-temp-star-layer');

  // -------------------- 背景视频：放慢到 16 秒一循环 --------------------
  const BG_PLAYBACK_RATE = 0.5;
  if ($bg) {
    const applyRate = () => { try { $bg.playbackRate = BG_PLAYBACK_RATE; } catch (_) {} };
    applyRate();
    $bg.addEventListener('loadeddata', applyRate);
    $bg.addEventListener('play', applyRate);
    $bg.addEventListener('ratechange', () => {
      if (Math.abs($bg.playbackRate - BG_PLAYBACK_RATE) > 0.01) applyRate();
    });
  }

  // -------------------- 自生星渲染（暖金色光点） --------------------
  function renderStars() {
    $stars.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const s of state.stars) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ds-star';
      btn.dataset.id = s.id;
      btn.style.left = (s.x * 100) + '%';
      btn.style.top = (s.y * 100) + '%';
      // 每颗星独立的闪烁周期 + 起始相位，让一群星各自呼吸
      const dur = (3 + Math.random() * 3).toFixed(2);   // 3~6s
      const delay = (-Math.random() * 4).toFixed(2);    // 起始相位 -0~-4s
      btn.style.setProperty('--twinkle-dur', dur + 's');
      btn.style.animationDelay = `0s, ${delay}s`;
      btn.setAttribute('aria-label', s.title || '一颗未命名的星');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openModal(s.id);
      });
      frag.appendChild(btn);
    }
    $stars.appendChild(frag);
  }

  /**
   * 在星空区随机找一个不和已有星太靠近的位置
   */
  function pickSkyPosition() {
    const existing = state.stars;
    for (let i = 0; i < 30; i++) {
      const x = randBetween(SKY_X_MIN, SKY_X_MAX);
      const y = randBetween(SKY_Y_MIN, SKY_Y_MAX);
      const tooClose = existing.some(s => {
        const dx = s.x - x;
        const dy = s.y - y;
        return Math.hypot(dx, dy) < MIN_STAR_DISTANCE;
      });
      if (!tooClose) return { x, y };
    }
    // 30 次都没找到合适位置就直接返回最后一次
    return { x: randBetween(SKY_X_MIN, SKY_X_MAX), y: randBetween(SKY_Y_MIN, SKY_Y_MAX) };
  }

  // -------------------- 临时星（接住流星瞬间凝结） --------------------
  function spawnTempStar(x, y) {
    const el = document.createElement('div');
    el.className = 'ds-temp-star';
    el.style.left = (x * 100) + '%';
    el.style.top = (y * 100) + '%';
    // 视觉完全由 CSS ::before / ::after 控制（圆形光晕 + 十字光芒）
    $tempStarLayer.appendChild(el);
    return el;
  }
  function fadeOutTempStar() {
    if (!pendingTempStarEl) return;
    const el = pendingTempStarEl;
    pendingTempStarEl = null;
    el.classList.add('is-fading');
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 900);
  }

  // -------------------- 模态框 --------------------
  function openModal(starId) {
    if (starId) {
      const star = state.stars.find(s => s.id === starId);
      if (!star) return;
      editingId = starId;
      $title.value = star.title || '';
      $content.value = star.content || '';
    } else {
      // 新接住的流星，尚未生成 id，只在保存时才创建
      editingId = null;
      $title.value = '';
      $content.value = '';
    }
    $modal.classList.add('is-open');
    $modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => { $title.focus(); }, 80);
  }

  function closeModal() {
    if (!$modal.classList.contains('is-open')) return;
    $modal.classList.remove('is-open');
    $modal.setAttribute('aria-hidden', 'true');

    const title = ($title.value || '').trim();
    const content = ($content.value || '').trim();
    const hasContent = title.length > 0 || content.length > 0;

    if (editingId) {
      // 编辑已有星：更新（即使清空也保留，避免误删；可后续做删除入口）
      const star = state.stars.find(s => s.id === editingId);
      if (star) {
        star.title = title;
        star.content = content;
        star.updatedAt = Date.now();
        saveStars();
      }
      editingId = null;
      // 编辑已有星不涉及临时星
      return;
    }

    // 新接住的流星：
    // - 有内容 → 保存 + 在星空区生成自生星
    // - 没内容 → 不保存（流星算白接了，不留痕）
    if (hasContent) {
      const pos = pickSkyPosition();
      const now = Date.now();
      const star = {
        id: uid(),
        x: pos.x,
        y: pos.y,
        title,
        content,
        createdAt: now,
        updatedAt: now
      };
      state.stars.push(star);
      saveStars();
      renderStars();
    }

    // 无论保不保存，临时星都淡出（视觉归零）
    fadeOutTempStar();
    pendingMeteorPos = null;
  }

  // -------------------- 流星系统 --------------------
  function spawnMeteor() {
    if (activeMeteorEl) return;
    if ($modal.classList.contains('is-open')) return;

    const W = window.innerWidth;
    const H = window.innerHeight;

    const track = Math.random() < 0.6 ? 'high' : 'low';
    let startX, startY;
    if (track === 'high') {
      startX = W * (0.75 + Math.random() * 0.2);
      startY = H * (0.0  + Math.random() * 0.15);
    } else {
      startX = W * (0.6  + Math.random() * 0.3);
      startY = H * (0.30 + Math.random() * 0.20);
    }

    const dirDeg = 150 + Math.random() * 20;
    const dirRad = dirDeg * Math.PI / 180;
    const dist = Math.hypot(W, H) * 1.0;
    const tx = Math.cos(dirRad) * dist;
    const ty = Math.sin(dirRad) * dist;
    const duration = randBetween(METEOR_DURATION_MIN_MS, METEOR_DURATION_MAX_MS);

    const el = document.createElement('div');
    el.className = 'ds-meteor';
    el.style.left = startX + 'px';
    el.style.top  = startY + 'px';
    el.style.setProperty('--tx', tx + 'px');
    el.style.setProperty('--ty', ty + 'px');
    el.style.setProperty('--angle', dirDeg + 'deg');
    el.style.setProperty('--duration', duration + 'ms');

    const hit = document.createElement('button');
    hit.type = 'button';
    hit.className = 'ds-meteor__hit';
    hit.setAttribute('aria-label', '点击接住流星，许下一个愿望');
    el.appendChild(hit);

    let caught = false;
    hit.addEventListener('click', (e) => {
      if (caught) return;
      caught = true;
      e.stopPropagation();
      catchMeteor(el);
    });
    el.addEventListener('animationend', () => {
      if (caught) return;
      missMeteor(el);
    });

    $meteors.appendChild(el);
    activeMeteorEl = el;
  }

  function catchMeteor(el) {
    const hit = el.querySelector('.ds-meteor__hit');
    const hitRect = hit.getBoundingClientRect();
    const worldRect = $world.getBoundingClientRect();
    const cx = hitRect.left + hitRect.width / 2;
    const cy = hitRect.top + hitRect.height / 2;
    const x = (cx - worldRect.left) / worldRect.width;
    const y = (cy - worldRect.top) / worldRect.height;

    el.classList.add('is-caught');
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
      if (activeMeteorEl === el) activeMeteorEl = null;
    }, 600);

    if (pendingTempStarEl && pendingTempStarEl.parentNode) {
      pendingTempStarEl.parentNode.removeChild(pendingTempStarEl);
    }
    pendingMeteorPos = {
      x: Math.max(0.02, Math.min(0.98, x)),
      y: Math.max(0.02, Math.min(0.98, y))
    };
    pendingTempStarEl = spawnTempStar(pendingMeteorPos.x, pendingMeteorPos.y);

    setTimeout(() => openModal(null /* 新建 */), 320);
  }

  function missMeteor(el) {
    if (el.parentNode) el.parentNode.removeChild(el);
    if (activeMeteorEl === el) activeMeteorEl = null;
    $flash.classList.remove('is-on');
    void $flash.offsetWidth;
    $flash.classList.add('is-on');
    setTimeout(() => $flash.classList.remove('is-on'), 240);
  }

  function scheduleNextMeteor(initial) {
    if (meteorTimer) clearTimeout(meteorTimer);
    const wait = initial
      ? METEOR_FIRST_DELAY_MS
      : randBetween(METEOR_INTERVAL_MIN_MS, METEOR_INTERVAL_MAX_MS);
    meteorTimer = setTimeout(() => {
      if (document.visibilityState === 'visible' && !$modal.classList.contains('is-open')) {
        spawnMeteor();
      }
      scheduleNextMeteor(false);
    }, wait);
  }

  // -------------------- 事件绑定 --------------------
  function bindEvents() {
    $mask.addEventListener('click', closeModal);
    $close.addEventListener('click', (e) => { e.stopPropagation(); closeModal(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && $modal.classList.contains('is-open')) closeModal();
    });
  }

  // -------------------- 启动 --------------------
  function init() {
    try {
      renderStars();
      bindEvents();
      scheduleNextMeteor(true);
    } catch (e) {
      console.error('[diary] 初始化失败', e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
