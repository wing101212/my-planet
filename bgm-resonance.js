/* ==========================================================================
 *  共鸣星专属"音乐听感引擎"（5/30 v4 - 彻底根治版）
 *
 *  v3 → v4 的关键修复：
 *    1) 删除 audio.crossOrigin = 'anonymous'（这是 v2/v3 静音的元凶）
 *       原因：本地 server / 部分静态主机不发 CORS 头，crossOrigin 会导致
 *             createMediaElementSource 拿不到 PCM 数据 → Web Audio 静音
 *    2) 增加详细 console.log，每一步都可追踪
 *    3) 任何一步失败都自动回退到"普通 audio 播放"——音乐绝不消失
 *    4) 双保险：用户交互后立即播 audio（不依赖 Web Audio 成功）
 *
 *  音效链路（成功时）：
 *    audio → lowpass → lowshelf → panner → [dry / echo / reverb] → master → out
 *  失败时：直接 audio.play()，至少有声
 * ========================================================================== */
(function () {
  'use strict';

  const STORE_KEY_MUTED   = 'bgm:muted';
  const STORE_KEY_VOLUME  = 'bgm:volume';
  const STORE_KEY_UNLOCKED = 'bgm:unlocked';

  let audio = null;
  let ctx = null;
  let source = null;
  let lowpass, lowshelf, panner, dryGain, wetGain, reverbNode;
  let echoDelay, echoFeedback, echoSend, masterGain;
  let started = false;
  let webAudioOK = false;  // Web Audio 是否成功接入；false 时退化为纯 audio 播放
  let desiredVolume = 0.50;

  let smooth = {
    lowpassFreq: 22000,
    lowshelfGain: 0,
    panX: 0,
    wetMix: 0.05,
    echoSendVal: 0,
    detune: 0,
  };

  function log(...args)  { console.log('[RS_BGM]', ...args); }
  function warn(...args) { console.warn('[RS_BGM]', ...args); }

  // 调试框已禁用——之前每 2 秒打印一次 DOM 更新会引发 reflow，影响手势识别
  // 留下空的占位函数，防止旧代码报错
  function _showDebug(_msg) { /* no-op */ }

  function makeReverbIR(audioCtx, durationSec, decay) {
    const rate = audioCtx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const ir = audioCtx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return ir;
  }

  /**
   * 接管初始化
   */
  function takeOver(opt) {
    log('takeOver called, src=' + (opt && opt.src));
    desiredVolume = parseFloat(localStorage.getItem(STORE_KEY_VOLUME));
    if (isNaN(desiredVolume)) desiredVolume = (opt && opt.volume != null) ? opt.volume : 0.50;
    const muted = localStorage.getItem(STORE_KEY_MUTED) === '1';
    log('muted=' + muted + ' vol=' + desiredVolume);

    audio = document.createElement('audio');
    audio.src = (opt && opt.src) || 'assets/audio/bgm-resonance.mp3';
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 1; // 始终 1.0——音量控制由 Web Audio 的 masterGain 负责
    // 注意：audio.volume = 0 在被 createMediaElementSource 接走后会被某些浏览器截断信号，
    //       即使后面改回非零，输出仍是寂静。所以这里永远保持 1。
    document.body.appendChild(audio);
    log('audio element created');

    // 加事件监听帮助诊断
    audio.addEventListener('canplay',   () => log('audio canplay (ready=' + audio.readyState + ')'));
    audio.addEventListener('playing',   () => log('audio playing'));
    audio.addEventListener('pause',     () => log('audio paused'));
    audio.addEventListener('error',     () => warn('audio error: ' + (audio.error && audio.error.code)));
    audio.addEventListener('stalled',   () => warn('audio stalled'));

    // 同步给 BGM 全局，让音符按钮 + 静音逻辑能控制
    if (window.BGM) {
      window.BGM.audio = audio;
      window.BGM.desiredVolume = desiredVolume;
      window.BGM.muted = muted;
      window.BGM.initialized = true;
    }

    // 等待用户首次交互后启动一切
    function startEverything() {
      if (started) return;
      started = true;
      log('user gesture received, starting...');

      // ============ 第一步：先无脑播 audio，保证有声 ============
      if (!muted) {
        audio.play()
          .then(() => {
            log('audio.play() OK');
            fadeTo(desiredVolume, 1500);
            sessionStorage.setItem(STORE_KEY_UNLOCKED, '1');
          })
          .catch((e) => warn('audio.play() failed:', e));
      }

      // ============ 第二步：尝试接入 Web Audio（失败也无所谓） ============
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        warn('AudioContext not supported, skipping Web Audio FX');
        return;
      }
      try {
        ctx = new AC();
        log('AudioContext created, state=' + ctx.state);

        source = ctx.createMediaElementSource(audio);
        buildAudioGraph();
        webAudioOK = true;
        log('Web Audio graph connected');

        if (ctx.state === 'suspended') {
          ctx.resume().then(() => log('AudioContext resumed, state=' + ctx.state)).catch(warn);
        }
      } catch (err) {
        warn('Web Audio setup failed (audio still plays normally):', err);
        webAudioOK = false;
        // 不影响 audio 元素的常规播放
      }
    }

    // 监听首次用户交互
    function onFirstGesture() {
      document.removeEventListener('pointerdown', onFirstGesture, { capture: true });
      document.removeEventListener('keydown',     onFirstGesture, { capture: true });
      document.removeEventListener('touchstart',  onFirstGesture, { capture: true });
      startEverything();
    }
    document.addEventListener('pointerdown', onFirstGesture, { capture: true });
    document.addEventListener('keydown',     onFirstGesture, { capture: true });
    document.addEventListener('touchstart',  onFirstGesture, { capture: true });
    log('waiting for first user gesture...');
  }

  function buildAudioGraph() {
    lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 22000;
    lowpass.Q.value = 0.7;

    lowshelf = ctx.createBiquadFilter();
    lowshelf.type = 'lowshelf';
    lowshelf.frequency.value = 200;
    lowshelf.gain.value = 0;

    panner = ctx.createStereoPanner();
    panner.pan.value = 0;

    echoDelay = ctx.createDelay(1.2);
    echoDelay.delayTime.value = 0.32;
    echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.35;
    echoSend = ctx.createGain();
    echoSend.gain.value = 0;
    echoDelay.connect(echoFeedback);
    echoFeedback.connect(echoDelay);

    reverbNode = ctx.createConvolver();
    reverbNode.buffer = makeReverbIR(ctx, 2.5, 2.2);
    dryGain = ctx.createGain();
    dryGain.gain.value = 0.95;
    wetGain = ctx.createGain();
    wetGain.gain.value = 0.05;

    masterGain = ctx.createGain();
    masterGain.gain.value = 0;  // 从 0 起步，由 fadeTo 渐入

    source.connect(lowpass);
    lowpass.connect(lowshelf);
    lowshelf.connect(panner);
    panner.connect(dryGain);
    dryGain.connect(masterGain);
    panner.connect(echoSend);
    echoSend.connect(echoDelay);
    echoDelay.connect(masterGain);
    panner.connect(reverbNode);
    reverbNode.connect(wetGain);
    wetGain.connect(masterGain);
    masterGain.connect(ctx.destination);
    log('graph: source→lowpass→lowshelf→panner→[dry+echo+wet]→master→destination');
  }

  // 渐入/渐出——通过 Web Audio 的 masterGain 节点做（不靠 audio.volume，因为 Web Audio 接管后它不可靠）
  function fadeTo(target, duration) {
    if (!masterGain || !ctx) {
      // 如果 Web Audio 还没建好，回退到 audio.volume（普通模式）
      if (!audio) return;
      const start = audio.volume;
      const t0 = performance.now();
      function step(now) {
        const k = Math.min(1, (now - t0) / duration);
        const eased = 1 - Math.pow(1 - k, 2);
        audio.volume = start + (target - start) * eased;
        if (k < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
      return;
    }
    // Web Audio 模式：用 masterGain 平滑过渡
    const now = ctx.currentTime;
    const targetGain = target * 1.4; // 1.4 是原 masterGain 的基础值
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(targetGain, now + duration / 1000);
  }

  function lerp(a, b, alpha) {
    return a + (b - a) * alpha;
  }

  // 限频：每秒最多 15 次音效更新（约 67ms 一次）——避免每帧 60 次 setTargetAtTime 压榨主线程
  // 同时只在状态真的有显著变化时才调用，无变化时直接跳过
  let _lastApplyTime = 0;
  let _lastState = { fistAmount: -1, openAmount: -1, handX: -1, handY: -1, fingerCount: -1, handPresent: false };
  function applyGestureToAudio(state) {
    // 全局开关：window.RS_BGM_DISABLE_FX = true 可以临时关闭音效跟随
    // 如果手势依然不准 → 说明是手势识别本身的问题；如果关掉后准了 → 说明是音效引擎在压榨主线程
    if (window.RS_BGM_DISABLE_FX) return;
    // Web Audio 没接成功就直接跳过——音乐照样响，只是没特效
    if (!webAudioOK || !ctx || ctx.state !== 'running' || !lowpass) return;
    const nowMs = performance.now();
    if (nowMs - _lastApplyTime < 67) return; // 限频：约 15Hz
    // 状态没显著变化就完全跳过——不消耗任何资源
    if (state && _lastState) {
      const changed =
        state.handPresent !== _lastState.handPresent ||
        Math.abs((state.fistAmount || 0) - _lastState.fistAmount) > 0.04 ||
        Math.abs((state.openAmount || 0) - _lastState.openAmount) > 0.04 ||
        Math.abs((state.handX || 0) - _lastState.handX) > 8 ||
        Math.abs((state.handY || 0) - _lastState.handY) > 8 ||
        state.fingerCount !== _lastState.fingerCount ||
        (state.burstFlash > 0.5);
      if (!changed) return;
      _lastState.handPresent = state.handPresent;
      _lastState.fistAmount  = state.fistAmount || 0;
      _lastState.openAmount  = state.openAmount || 0;
      _lastState.handX       = state.handX || 0;
      _lastState.handY       = state.handY || 0;
      _lastState.fingerCount = state.fingerCount;
    }
    _lastApplyTime = nowMs;
    const now = ctx.currentTime;
    const ramp = 0.05;

    if (!state || !state.handPresent) {
      smooth.lowpassFreq  = lerp(smooth.lowpassFreq, 22000, 0.05);
      smooth.lowshelfGain = lerp(smooth.lowshelfGain, 0, 0.05);
      smooth.panX         = lerp(smooth.panX, 0, 0.05);
      smooth.wetMix       = lerp(smooth.wetMix, 0.05, 0.05);
      smooth.echoSendVal  = lerp(smooth.echoSendVal, 0, 0.05);
      smooth.detune       = lerp(smooth.detune, 0, 0.05);
    } else {
      const targetLow = 22000 - 21400 * (state.fistAmount || 0);
      smooth.lowpassFreq = lerp(smooth.lowpassFreq, targetLow, 0.18);

      const targetWet = 0.05 + 0.35 * (state.openAmount || 0);
      smooth.wetMix = lerp(smooth.wetMix, targetWet, 0.10);

      const W = window.innerWidth || 1;
      const targetPan = ((state.handX || W / 2) / W) * 2 - 1;
      smooth.panX = lerp(smooth.panX, targetPan, 0.20);

      const H = window.innerHeight || 1;
      const yNorm = ((state.handY || H / 2) / H);
      const targetDetune = (0.5 - yNorm) * 200;
      smooth.detune = lerp(smooth.detune, targetDetune, 0.10);

      let targetEcho = 0;
      let targetLowshelf = 0;
      if (state.fingerCount === 1)      targetEcho = 0.45;
      else if (state.fingerCount === 3) targetLowshelf = 6;

      smooth.echoSendVal  = lerp(smooth.echoSendVal, targetEcho, 0.08);
      smooth.lowshelfGain = lerp(smooth.lowshelfGain, targetLowshelf, 0.08);
    }

    lowpass.frequency.setTargetAtTime(smooth.lowpassFreq, now, ramp);
    lowshelf.gain.setTargetAtTime(smooth.lowshelfGain, now, ramp);
    panner.pan.setTargetAtTime(smooth.panX, now, ramp);
    wetGain.gain.setTargetAtTime(smooth.wetMix, now, ramp);
    dryGain.gain.setTargetAtTime(0.95 - smooth.wetMix * 0.6, now, ramp);
    echoSend.gain.setTargetAtTime(smooth.echoSendVal, now, ramp);
    lowpass.detune.setTargetAtTime(smooth.detune, now, ramp);

    if (state && state.burstFlash > 0.5) {
      const peak = Math.min(0.6, smooth.wetMix + 0.4);
      wetGain.gain.cancelScheduledValues(now);
      wetGain.gain.setValueAtTime(peak, now);
      wetGain.gain.exponentialRampToValueAtTime(Math.max(0.05, smooth.wetMix), now + 0.45);
    }
  }

  // 暴露 API
  window.RS_BGM = {
    apply: applyGestureToAudio,
    isReady: () => started,
    isWebAudioOK: () => webAudioOK,
  };

  // 接管 BGM.init —— 共鸣星走自己的初始化路径
  function setupHook() {
    if (window.BGM) {
      window.BGM.init = function (opt) { takeOver(opt); };
      log('hooked into BGM.init');
      return true;
    }
    return false;
  }
  log('script loaded, BGM=' + (typeof window.BGM));
  if (!setupHook()) {
    let waited = 0;
    const wait = setInterval(() => {
      waited++;
      if (setupHook() || waited > 50) clearInterval(wait);
    }, 100);
  }

})();
