/* ==========================================================================
 *  统一 BGM 控制器（5/30）
 *
 *  设计目标：
 *    - 6 颗星球各自播放独立 BGM，进站即播（首次需要用户点击解锁，浏览器铁律）
 *    - 极小的"音符开关"在右下角，hover 才显现，平时几乎看不见
 *    - 跨页面切换时音乐不会硬切——通过 sessionStorage 记录状态实现"无缝感"
 *    - 全局静音偏好持久化（用户一次关闭，所有页面都安静）
 *
 *  使用方式（在每个 html 里）：
 *    <script src="bgm.js?v=1"></script>
 *    <script>
 *      BGM.init({ src: 'assets/audio/bgm-home.mp3', volume: 0.55 });
 *    </script>
 *
 *  共鸣星可以通过 BGM.getAudioElement() 拿到 <audio> 元素，
 *  自己接到 Web Audio Context 上做实时音效处理。
 * ========================================================================== */
(function () {
  'use strict';

  const STORE_KEY_MUTED   = 'bgm:muted';     // '1' | '0'
  const STORE_KEY_VOLUME  = 'bgm:volume';    // '0' ~ '1'
  const STORE_KEY_UNLOCKED = 'bgm:unlocked'; // '1' = 用户已经在本会话首次点击过

  const FADE_IN_MS  = 1500;   // 进站后渐入
  const FADE_OUT_MS = 600;    // 静音/切页淡出

  const BGM = window.BGM = {
    audio: null,
    desiredVolume: 0.55,   // 默认目标音量
    muted: false,
    initialized: false,
  };

  // 工具：把音量从当前 a 平滑过渡到 b
  function fadeAudioTo(target, duration, onDone) {
    if (!BGM.audio) return;
    const start = BGM.audio.volume;
    const t0 = performance.now();
    function step(now) {
      const k = Math.min(1, (now - t0) / duration);
      // 使用 ease-out（指数曲线，听感更舒服）
      const eased = 1 - Math.pow(1 - k, 2);
      BGM.audio.volume = start + (target - start) * eased;
      if (k < 1) requestAnimationFrame(step);
      else if (onDone) onDone();
    }
    requestAnimationFrame(step);
  }

  // 创建右下角的极小切换按钮
  function createToggleButton() {
    if (document.getElementById('bgm-toggle')) return;
    const btn = document.createElement('button');
    btn.id = 'bgm-toggle';
    btn.setAttribute('aria-label', '音乐开关');
    btn.style.cssText = [
      'position:fixed',
      'right:14px',
      'bottom:14px',
      'width:30px',
      'height:30px',
      'border:none',
      'border-radius:50%',
      'background:rgba(255,255,255,0.05)',
      'color:rgba(255,255,255,0.45)',
      'font-size:14px',
      'cursor:pointer',
      'z-index:9998',
      'opacity:0.18',
      'transition:opacity 0.4s ease, background 0.3s ease, color 0.3s ease',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'backdrop-filter:blur(6px)',
      '-webkit-backdrop-filter:blur(6px)',
      'user-select:none',
      'pointer-events:auto',
    ].join(';');
    btn.addEventListener('mouseenter', () => { btn.style.opacity = '0.95'; btn.style.background = 'rgba(255,255,255,0.12)'; btn.style.color = 'rgba(255,255,255,0.95)'; });
    btn.addEventListener('mouseleave', () => { btn.style.opacity = '0.18'; btn.style.background = 'rgba(255,255,255,0.05)'; btn.style.color = 'rgba(255,255,255,0.45)'; });
    btn.addEventListener('click', () => BGM.toggleMute());
    document.body.appendChild(btn);
    refreshToggleIcon();
  }

  function refreshToggleIcon() {
    const btn = document.getElementById('bgm-toggle');
    if (!btn) return;
    btn.textContent = BGM.muted ? '🔇' : '♪';
  }

  // 创建首次解锁提示（极淡）
  function createUnlockHint() {
    if (sessionStorage.getItem(STORE_KEY_UNLOCKED) === '1') return null;
    const hint = document.createElement('div');
    hint.id = 'bgm-unlock-hint';
    hint.style.cssText = [
      'position:fixed',
      'right:50px',
      'bottom:18px',
      'padding:5px 12px',
      'border-radius:14px',
      'background:rgba(0,0,0,0.55)',
      'color:rgba(255,255,255,0.78)',
      'font-size:11px',
      'letter-spacing:0.06em',
      'z-index:9997',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.6s ease',
      'backdrop-filter:blur(8px)',
      '-webkit-backdrop-filter:blur(8px)',
      'white-space:nowrap',
    ].join(';');
    hint.textContent = '点击任意处开启音乐 ♪';
    document.body.appendChild(hint);
    requestAnimationFrame(() => { hint.style.opacity = '1'; });
    return hint;
  }

  function removeUnlockHint() {
    const hint = document.getElementById('bgm-unlock-hint');
    if (hint) {
      hint.style.opacity = '0';
      setTimeout(() => hint.remove(), 600);
    }
  }

  /**
   * 初始化（每个页面调用一次）
   * @param {object} opt
   * @param {string} opt.src    音乐文件路径
   * @param {number} opt.volume 默认音量 0~1（用户偏好优先）
   * @param {boolean} [opt.loop=true]
   */
  BGM.init = function (opt) {
    if (BGM.initialized) return;
    BGM.initialized = true;

    const savedVolume = parseFloat(localStorage.getItem(STORE_KEY_VOLUME));
    BGM.desiredVolume = !isNaN(savedVolume) ? savedVolume : (opt.volume != null ? opt.volume : 0.55);
    BGM.muted = localStorage.getItem(STORE_KEY_MUTED) === '1';

    const audio = document.createElement('audio');
    audio.src = opt.src;
    audio.loop = opt.loop !== false;
    audio.preload = 'auto';
    audio.volume = 0; // 0 起步，渐入时拉起来
    // 注意：故意不设 crossOrigin，避免无 CORS 头的服务器导致 Web Audio 静音
    document.body.appendChild(audio);
    BGM.audio = audio;

    // 监听音量变化偏好
    audio.addEventListener('volumechange', () => {
      // 仅在非过渡状态时同步——简化处理：每次结束都同步
    });

    // UI
    function ensureUI() {
      if (document.body) {
        createToggleButton();
        createUnlockHint();
      } else {
        document.addEventListener('DOMContentLoaded', ensureUI, { once: true });
      }
    }
    ensureUI();

    // 尝试自动播放
    function tryPlay() {
      if (BGM.muted) return;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          // 自动播放成功（用户在其他标签页已经允许过，或者从已有交互的页面跳转过来）
          fadeAudioTo(BGM.desiredVolume, FADE_IN_MS);
          sessionStorage.setItem(STORE_KEY_UNLOCKED, '1');
          removeUnlockHint();
        }).catch(() => {
          // 自动播放被拦截：等首次用户交互再播
          waitForUserGesture();
        });
      }
    }

    function waitForUserGesture() {
      const handler = () => {
        document.removeEventListener('pointerdown', handler);
        document.removeEventListener('keydown', handler);
        document.removeEventListener('touchstart', handler);
        if (BGM.muted) {
          sessionStorage.setItem(STORE_KEY_UNLOCKED, '1');
          removeUnlockHint();
          return;
        }
        audio.play().then(() => {
          fadeAudioTo(BGM.desiredVolume, FADE_IN_MS);
          sessionStorage.setItem(STORE_KEY_UNLOCKED, '1');
          removeUnlockHint();
        }).catch(() => {/* 极少数情况仍失败，无视 */});
      };
      document.addEventListener('pointerdown', handler);
      document.addEventListener('keydown',     handler);
      document.addEventListener('touchstart',  handler);
    }

    tryPlay();
  };

  /** 切换静音 */
  BGM.toggleMute = function () {
    if (!BGM.audio) return;
    BGM.muted = !BGM.muted;
    localStorage.setItem(STORE_KEY_MUTED, BGM.muted ? '1' : '0');
    if (BGM.muted) {
      fadeAudioTo(0, FADE_OUT_MS, () => {
        try { BGM.audio.pause(); } catch (_) {}
      });
    } else {
      try {
        BGM.audio.play().catch(() => {});
      } catch (_) {}
      fadeAudioTo(BGM.desiredVolume, FADE_IN_MS);
    }
    refreshToggleIcon();
  };

  /** 设置音量 */
  BGM.setVolume = function (v) {
    BGM.desiredVolume = Math.max(0, Math.min(1, v));
    localStorage.setItem(STORE_KEY_VOLUME, String(BGM.desiredVolume));
    if (!BGM.muted && BGM.audio) {
      fadeAudioTo(BGM.desiredVolume, 300);
    }
  };

  /** 给共鸣星等需要 Web Audio 处理的页面用 */
  BGM.getAudioElement = function () {
    return BGM.audio;
  };

})();
