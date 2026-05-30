/* ==========================================================================
 *  共鸣星 · resonance-ui.js
 *  
 *  控制召唤按钮 / loading / 错误兜底的显示切换
 *  这一层在 resonance-hands.js 之上，负责跟用户对话
 * ========================================================================== */
(function () {
  'use strict';

  const $summon = document.getElementById('rs-summon');
  const $btn    = document.getElementById('rs-summon-btn');
  const $loader = document.getElementById('rs-loader');
  const $fallback = document.getElementById('rs-fallback');
  const $fallbackMsg = document.getElementById('rs-fallback-msg');
  const $fallbackBtn = document.getElementById('rs-fallback-btn');
  const $hint = document.getElementById('rs-hint');

  function hide(el) { el.classList.add('is-hidden'); el.setAttribute('aria-hidden', 'true'); }
  function show(el) { el.classList.remove('is-hidden'); el.setAttribute('aria-hidden', 'false'); }

  // 召唤按钮：点击 → 请求摄像头
  $btn.addEventListener('click', async () => {
    hide($summon);
    show($loader);

    try {
      await window.RS_HAND.start();
      // 模型就绪：loader 淡出，提示用户挥手
      hide($loader);
      // 顺手把"鼠标提示"也藏掉，换成手势提示
      $hint.querySelector('span').textContent = '挥动手 · 握拳积蓄 · 张开释放';
      $hint.style.animation = 'none';
      $hint.style.opacity = '1';
      setTimeout(() => {
        $hint.style.transition = 'opacity 1.2s ease';
        $hint.style.opacity = '0';
      }, 6000);
    } catch (err) {
      // 失败：显示鼠标兜底
      hide($loader);
      // 根据错误类型给不同文案
      const msg = err && err.message || '';
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('notallowed')) {
        $fallbackMsg.textContent = '没关系，你也可以用鼠标体验 ✨';
      } else if (msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('no camera')) {
        $fallbackMsg.textContent = '没找到摄像头，但你可以用鼠标试玩 ✨';
      } else {
        $fallbackMsg.textContent = '摄像头启动失败，鼠标也可以玩 ✨';
      }
      show($fallback);
    }
  });

  // 鼠标兜底按钮：直接进入鼠标模式
  $fallbackBtn.addEventListener('click', () => {
    hide($fallback);
  });

  // 监听就绪/错误事件（备用，主要逻辑已在 await 里处理）
  document.addEventListener('rs-hand-ready', () => {
    // 已在 click handler 里处理
  });
})();
