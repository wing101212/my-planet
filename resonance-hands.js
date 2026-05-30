/* ==========================================================================
 *  共鸣星 · resonance-hands.js  v2（性能 + 准度 + 同步 三合一优化）
 *
 *  暴露：window.RS_HAND
 *    .ready          : 模型已加载并在跑
 *    .handPresent    : 当前帧是否检测到手
 *    .handX, .handY  : 手心屏幕坐标（已镜像）
 *    .fistAmount     : 0~1，握拳程度
 *    .openAmount     : 0~1，张开程度
 *    .fingerCount    : 0~5，当前伸出的手指数（已平滑、已去抖）
 *    .fingersUp      : [thumb,index,middle,ring,pinky] 每根手指是否伸直 (0/1)
 *    .pinchAmount    : 0~1，拇指食指捏合程度（1=完全捏合，0=分开）
 *    .pinchX, .pinchY: 捏合中点屏幕坐标（已镜像）
 *    .fps            : 实际手势识别帧率（调试用）
 *
 *  v2 主要改动：
 *    1. 不再用 MediaPipe 自带 Camera（每帧 await 卡主线程），
 *       改成自己用 setTimeout 节流 + 异步 send（不等返回就开下一帧）。
 *    2. 视频源降到 320x240，模型推理压力减半。
 *    3. 握拳判定改用"四指弯曲度"（指尖与手腕距 vs 指根与手腕距），
 *       彻底避开拇指带来的均值噪声。
 *    4. 位置平滑系数降到 0.25（保留极轻防抖，绝大多数滞后消除）。
 *    5. 增加 _busy 队列锁，避免推理积压。
 * ========================================================================== */
(function () {
  'use strict';

  const RS_HAND = window.RS_HAND = {
    ready: false,
    loading: false,
    error: null,
    handPresent: false,
    handX: 0,
    handY: 0,
    fistAmount: 0,
    openAmount: 0,
    fingerCount: 0,
    fingersUp: [0, 0, 0, 0, 0],
    pinchAmount: 0,
    pinchX: 0,
    pinchY: 0,
    fps: 0,
    _videoEl: null,
    _hands: null,
    _busy: false,
    _stopFlag: false,
  };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('failed to load: ' + src));
      document.head.appendChild(s);
    });
  }

  RS_HAND.start = async function () {
    if (RS_HAND.ready || RS_HAND.loading) return RS_HAND.ready;
    RS_HAND.loading = true;
    RS_HAND.error = null;
    RS_HAND._stopFlag = false;

    try {
      // 1) 只加载 hands.js（已本地化到 vendor，避免依赖 jsdelivr CDN）
      await loadScript('vendor/mediapipe-hands/hands.js');
      if (typeof window.Hands !== 'function') {
        throw new Error('MediaPipe Hands 加载成功但全局 Hands 缺失');
      }

      // 2) 隐藏 video（轻量分辨率）
      const video = document.createElement('video');
      video.id = 'rs-hand-video';
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-10px;top:-10px;';
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      document.body.appendChild(video);
      RS_HAND._videoEl = video;

      // 3) 自己拿 user media（用更小分辨率减少推理时间）
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: 'user', frameRate: { ideal: 30, max: 30 } },
        audio: false,
      });
      video.srcObject = stream;
      await new Promise((res) => {
        if (video.readyState >= 2) res();
        else video.onloadedmetadata = () => res();
      });
      await video.play().catch(() => {});

      // 4) 配置 Hands
      const hands = new window.Hands({
        locateFile: (file) => 'vendor/mediapipe-hands/' + file,
      });
      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 0,
        minDetectionConfidence: 0.55,
        minTrackingConfidence: 0.5,
        selfieMode: true,        // 让 MediaPipe 自己镜像，无需手动 1-x
      });
      hands.onResults(onResults);
      RS_HAND._hands = hands;

      RS_HAND.ready = true;
      RS_HAND.loading = false;
      document.dispatchEvent(new Event('rs-hand-ready'));

      // 5) 自驱动循环：~30fps，但 send 不阻塞，用 _busy 跳帧
      pumpLoop();

      return true;
    } catch (err) {
      RS_HAND.error = err && err.message ? err.message : String(err);
      RS_HAND.loading = false;
      console.error('[RS_HAND] 启动失败：', err);
      document.dispatchEvent(new Event('rs-hand-error'));
      throw err;
    }
  };

  // ---------------- 自驱动推理循环 ----------------
  let frameCount = 0, fpsT0 = performance.now();
  function pumpLoop() {
    if (RS_HAND._stopFlag || !RS_HAND._hands || !RS_HAND._videoEl) return;

    if (!RS_HAND._busy && RS_HAND._videoEl.readyState >= 2) {
      RS_HAND._busy = true;
      // 不 await：异步触发，结果通过 onResults 回调；新一帧到点照样发新的（_busy 防积压）
      RS_HAND._hands.send({ image: RS_HAND._videoEl })
        .catch(() => {})
        .finally(() => { RS_HAND._busy = false; });
    }

    // 大约每 35ms 触发一次（≈28-30fps），降低 CPU 占用
    setTimeout(pumpLoop, 35);
  }

  // ---------------- 平滑 + 几何分析 ----------------
  function dist2D(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // 极轻平滑（位置）
  let smoothX = 0.5, smoothY = 0.5;
  let smoothFist = 0;
  let posInited = false;
  // 手指数判定的滑动窗口（5 帧多数表决，去抖）
  const fingerHistory = [];
  // 捏合状态平滑
  let smoothPinch = 0;
  let smoothPinchX = 0.5, smoothPinchY = 0.5;
  let pinchInited = false;

  function onResults(results) {
    // FPS 统计
    frameCount++;
    const tNow = performance.now();
    if (tNow - fpsT0 > 1000) {
      RS_HAND.fps = Math.round(frameCount * 1000 / (tNow - fpsT0));
      frameCount = 0;
      fpsT0 = tNow;
    }

    const lm = results.multiHandLandmarks && results.multiHandLandmarks[0];
    if (!lm) {
      RS_HAND.handPresent = false;
      smoothFist *= 0.8;
      RS_HAND.fistAmount = smoothFist;
      RS_HAND.openAmount = 1 - smoothFist;
      // 手离开画面：清空手指历史，避免残留
      fingerHistory.length = 0;
      RS_HAND.fingersUp = [0, 0, 0, 0, 0];
      RS_HAND.fingerCount = 0;
      // 捏合状态也淡出（不要瞬间归零，避免画面跳）
      smoothPinch *= 0.7;
      RS_HAND.pinchAmount = smoothPinch;
      return;
    }

    RS_HAND.handPresent = true;

    // —— 手心位置 = 中指根(9) 与手腕(0) 的中点
    const wrist = lm[0];
    const midKn = lm[9];
    const palmU = (wrist.x + midKn.x) * 0.5;
    const palmV = (wrist.y + midKn.y) * 0.5;

    // selfieMode=true，已经镜像，直接用
    if (!posInited) {
      smoothX = palmU; smoothY = palmV; posInited = true;
    } else {
      // 极轻平滑：0.75 新值 + 0.25 旧值 → 几乎跟手
      smoothX = smoothX * 0.25 + palmU * 0.75;
      smoothY = smoothY * 0.25 + palmV * 0.75;
    }

    RS_HAND.handX = smoothX * window.innerWidth;
    RS_HAND.handY = smoothY * window.innerHeight;

    // —— 握拳判定：四指弯曲度（跳过拇指）
    //   原理：手张开时，指尖到手腕的距离 > 指根到手腕的距离（指头伸直了）；
    //         握拳时，指尖被卷回来，指尖到手腕的距离 ≈ 甚至 < 指根距离。
    //   对每根指头算 ratio = dist(tip,wrist) / dist(mcp,wrist)，
    //     ratio ≥ ~1.7 → 完全张开
    //     ratio ≤ ~1.0 → 完全弯曲
    //   取平均更稳定。
    const fingers = [
      [8, 5],   // 食指
      [12, 9],  // 中指
      [16, 13], // 无名指
      [20, 17], // 小指
    ];
    let avgRatio = 0;
    for (let k = 0; k < fingers.length; k++) {
      const tip = lm[fingers[k][0]];
      const mcp = lm[fingers[k][1]];
      const tipDist = dist2D(tip, wrist);
      const mcpDist = dist2D(mcp, wrist) || 0.01;
      avgRatio += tipDist / mcpDist;
    }
    avgRatio /= fingers.length;

    // 映射：ratio 1.0(握) → fist=1，ratio 1.8(开) → fist=0
    let fist = (1.8 - avgRatio) / (1.8 - 1.0);
    fist = Math.max(0, Math.min(1, fist));

    // 握拳信号轻平滑（避免抖动误触发）
    smoothFist = smoothFist * 0.55 + fist * 0.45;
    RS_HAND.fistAmount = smoothFist;
    RS_HAND.openAmount = 1 - smoothFist;

    // —— 手指数判定（每根手指独立）——————————————
    //   食指/中指/无名指/小指：用 ratio = dist(tip,wrist)/dist(mcp,wrist)；ratio > 1.5 视为伸直
    //   拇指：横向伸出，用 dist(tip,wrist)/dist(ip,wrist) 判定（拇指 ip = lm[3]，tip = lm[4]）
    const fingersDef = [
      { tip: 4,  base: 2,  thresh: 1.35 },  // 拇指（用 mcp=2 做基准；阈值放低，因为拇指本身短）
      { tip: 8,  base: 5,  thresh: 1.55 },  // 食指
      { tip: 12, base: 9,  thresh: 1.55 },  // 中指
      { tip: 16, base: 13, thresh: 1.55 },  // 无名指
      { tip: 20, base: 17, thresh: 1.50 },  // 小指（小指本身略短）
    ];
    const upRaw = [0, 0, 0, 0, 0];
    for (let k = 0; k < fingersDef.length; k++) {
      const def = fingersDef[k];
      const tip = lm[def.tip];
      const base = lm[def.base];
      const tipDist = dist2D(tip, wrist);
      const baseDist = dist2D(base, wrist) || 0.01;
      const ratio = tipDist / baseDist;
      upRaw[k] = ratio > def.thresh ? 1 : 0;
    }
    // 平滑：用滑动窗口去抖动（2 帧多数 ≈ 70ms 反应——主程序状态机会再做主导值反抖）
    fingerHistory.push(upRaw);
    if (fingerHistory.length > 2) fingerHistory.shift();
    const stable = [0, 0, 0, 0, 0];
    for (let k = 0; k < 5; k++) {
      let s = 0;
      for (let h = 0; h < fingerHistory.length; h++) s += fingerHistory[h][k];
      stable[k] = (s / fingerHistory.length) >= 0.6 ? 1 : 0;
    }
    RS_HAND.fingersUp = stable;
    RS_HAND.fingerCount = stable[0] + stable[1] + stable[2] + stable[3] + stable[4];

    // —— 捏合判定（拇指尖 lm[4] 与食指尖 lm[8] 的距离）——————————————
    //   归一化坐标系下，距离需用"手掌大小"做基准（不同人手大小不同、远近不同）
    //   基准 = 食指根(lm[5]) 到 小指根(lm[17]) 的距离 ≈ 手掌宽度
    //   pinchAmount = 1 - clamp(thumbIndexDist / palmWidth / 0.45)，>0.45 倍掌宽视为完全分开
    //   阈值 0.45 是经验值：食指拇指完全张开时大约是 0.6~0.8 掌宽，捏合时 < 0.15 掌宽
    const thumbTip = lm[4];
    const indexTip = lm[8];
    const palmA = lm[5];
    const palmB = lm[17];
    const palmWidth = dist2D(palmA, palmB) || 0.0001;
    const tiDist = dist2D(thumbTip, indexTip);
    const ratio = tiDist / palmWidth;            // 大约 0.05（紧捏）~ 0.8（完全张开）
    let pinch = 1 - Math.min(1, ratio / 0.45);   // 0.45 = 完全分开
    pinch = Math.max(0, Math.min(1, pinch));

    // 捏合中点（屏幕坐标）
    const pinchU = (thumbTip.x + indexTip.x) * 0.5;
    const pinchV = (thumbTip.y + indexTip.y) * 0.5;

    if (!pinchInited) {
      smoothPinch = pinch;
      smoothPinchX = pinchU;
      smoothPinchY = pinchV;
      pinchInited = true;
    } else {
      // 强度用较强平滑（避免抖动），位置用较弱平滑（跟手）
      smoothPinch  = smoothPinch  * 0.55 + pinch  * 0.45;
      smoothPinchX = smoothPinchX * 0.30 + pinchU * 0.70;
      smoothPinchY = smoothPinchY * 0.30 + pinchV * 0.70;
    }
    RS_HAND.pinchAmount = smoothPinch;
    RS_HAND.pinchX = smoothPinchX * window.innerWidth;
    RS_HAND.pinchY = smoothPinchY * window.innerHeight;
  }

  // ---------------- 停止 ----------------
  RS_HAND.stop = function () {
    RS_HAND._stopFlag = true;
    if (RS_HAND._videoEl) {
      try {
        const stream = RS_HAND._videoEl.srcObject;
        if (stream) stream.getTracks().forEach(t => t.stop());
      } catch (_) {}
      RS_HAND._videoEl.remove();
      RS_HAND._videoEl = null;
    }
    if (RS_HAND._hands) {
      try { RS_HAND._hands.close && RS_HAND._hands.close(); } catch (_) {}
      RS_HAND._hands = null;
    }
    RS_HAND.ready = false;
  };
  window.addEventListener('beforeunload', RS_HAND.stop);
})();
