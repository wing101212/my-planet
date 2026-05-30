/* ===== 玫瑰星 · Rose Planet · 交互逻辑 =====
 *
 * 数据：
 *   localStorage["rosePlanet.flowers"] = [
 *     { id, quote, x, y, w, scale, time }   // 已开出的玫瑰
 *   ]
 *
 * 流程：
 *   入场 → 撒星点 + 撒 5 颗气泡 + 恢复历史玫瑰
 *   点击气泡 → 抽台词 → 台词浮现 + 气泡破灭 + 地里长出一朵玫瑰
 *   ~ 6s 后画面外飘进一颗新气泡补位（始终保持 BUBBLE_COUNT 个）
 *
 * 后续：你可以随时编辑下面 QUOTES 数组添加/修改台词。
 */

// ============================================================
// 1) 配置
// ============================================================
const QUOTES = [
  "玫瑰之所以重要，是因为我为它浪费的时间。",
  "我童年的梦境，锈迹斑斑，我所罗门式的痛苦，曾经钻透月亮。",
  "梦境的语言具有永恒性，只要你有呼吸、有思维，它就无休止地出现。",
  "今晚的宇宙具有遗忘的浩渺和狂热的精确。",
  "对称、镜子、漫长的岁月——我的不熟悉和孤寂。",
  "命运喜欢重复、推演、偶合。",
  "世界，很不幸，是真实的。",
  "思想产生时是温柔的，衰老时是残暴的。",
  "不要回应宇宙的轰鸣，自由从茫茫黑暗中诞生。",
  "当我跨过沉沦的一切，向着永恒开战的时候，你是我的军旗。",
  "我感到宇宙正在流动，在你的眼睛和我之间。",
  "成千次我的灵魂潜返你的身边，像水流归向大海之渊。",
  "我们的爱里面有一种痛苦，与灵魂相仿佛。",
  "去爱永远不会看到第二次的东西，人们就在这一瞬间活着。",
  "我给你一个久久地，望着孤月的人的悲哀。",
  "和你在一起，不和你在一起，这便是我时间的尺度。",
  "你像我心中一棵枝繁叶茂的树，停留在最好的光阴里，开花结果都不是它的宿命，唯有长青。",
  "如果要建立羁绊，就得冒流泪的风险。",
  "你还会有很多个夏天，不必在记忆的长河里刻舟求剑。",
  "我崇尚流浪、变化和幻想。不愿将我的爱钉在某处。",
  "你没有如期归来，而这正是离别的意义。"
];

const BUBBLE_COUNT      = 8;            // 场上保持的气泡数量
const QUOTE_HOLD_MS     = 4500;         // 台词在屏幕上停留的总时长
const QUOTE_FADE_MS     = 1000;         // 台词淡入/淡出过渡时长（与 CSS 同步）
const BUBBLE_REFILL_MS  = 5500;         // 一颗气泡破灭后多久补位
const STORAGE_KEY       = "rosePlanet.flowers";
const ROSE_IMG          = "assets/rose-only.png";

// 玫瑰种植区域（百分比，相对于 .rp-flowers 容器）
// 容器在屏幕底部 55vh 高、占满全宽，玫瑰在它内部分布
const ROSE_X_MIN = 4;     // 最左 4%
const ROSE_X_MAX = 96;    // 最右 96%
const ROSE_Y_MIN = 0;     // 最近根部贴底（容器内 bottom 0%）
const ROSE_Y_MAX = 55;    // 最远不超过容器高度 55%（避免到天上）
const ROSE_W_MIN = 22;    // 最小宽度（远处的小玫瑰）
const ROSE_W_MAX = 70;    // 最大宽度（近处的大玫瑰）—— 整体小巧

// 气泡漂浮区域（百分比，相对于 .rp-bubbles 容器）
// 气泡只在画面中部及上半区出现，不和地面/玫瑰重叠
const BUBBLE_X_MIN = 5;
const BUBBLE_X_MAX = 95;
const BUBBLE_Y_MIN = 5;
const BUBBLE_Y_MAX = 60;
const BUBBLE_SIZE_MIN = 20;
const BUBBLE_SIZE_MAX = 38;

// ============================================================
// 2) 工具函数
// ============================================================
const $  = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const rand    = (min, max) => Math.random() * (max - min) + min;
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const choice  = (arr) => arr[Math.floor(Math.random() * arr.length)];
const uid     = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

function loadFlowers() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.warn("读取玫瑰存档失败：", e);
    return [];
  }
}

function saveFlowers(flowers) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(flowers));
  } catch (e) {
    console.warn("保存玫瑰存档失败：", e);
  }
}

// ============================================================
// 3) 撒星点（远处密集闪烁）
// ============================================================
function sprinkleStars() {
  const layer = $(".rp-twinkle");
  if (!layer) return;
  const N = 90;     // 星点数量
  const frag = document.createDocumentFragment();
  for (let i = 0; i < N; i++) {
    const s = document.createElement("div");
    s.className = "rp-ts";
    const size = rand(0.8, 2.2);
    s.style.width  = `${size}px`;
    s.style.height = `${size}px`;
    s.style.left   = `${rand(0, 100)}%`;
    // 星点只在画面上半（地面之上）
    s.style.top    = `${rand(0, 60)}%`;
    s.style.setProperty("--dur",   `${rand(2, 6).toFixed(2)}s`);
    s.style.setProperty("--delay", `${rand(0, 4).toFixed(2)}s`);
    s.style.setProperty("--peak",  rand(0.5, 1).toFixed(2));
    frag.appendChild(s);
  }
  layer.appendChild(frag);
}

// ============================================================
// 4) 玫瑰：恢复 + 新增
// ============================================================
let flowersState = [];     // 内存中的玫瑰列表

function renderRose(flower, withGrowAnim = true) {
  const container = $("#flowers");
  if (!container) return;

  const el = document.createElement("div");
  el.className = "rp-rose";
  el.dataset.id = flower.id;
  el.dataset.quote = flower.quote || "";

  // 位置 / 大小 / 倾斜（来自存档）
  el.style.setProperty("--left",   `${flower.x}%`);
  el.style.setProperty("--bottom", `${flower.y}%`);
  el.style.setProperty("--w",      `${flower.w}px`);
  el.style.setProperty("--scale",  flower.scale.toFixed(2));
  // 兼容旧存档（没有 tilt 字段的玫瑰，给 0）
  const tilt = (typeof flower.tilt === "number") ? flower.tilt : 0;
  el.style.setProperty("--tilt",   `${tilt.toFixed(1)}deg`);
  // 让每朵玫瑰摇摆周期略不同，避免整齐划一
  el.style.setProperty("--sway-dur", `${rand(5.5, 9).toFixed(2)}s`);

  // 不要生长动画（用于刷新页面恢复）
  if (!withGrowAnim) {
    el.style.animation = "none";
  }

  const img = document.createElement("img");
  img.src = ROSE_IMG;
  img.alt = "rose";
  img.draggable = false;
  el.appendChild(img);

  // 点击玫瑰：重新呈现这句台词；连续点同一朵 3 次触发"宇宙反弹"
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    onRoseClick(flower, el);
  });

  container.appendChild(el);
  return el;
}

// 玫瑰点击次数计数（id → 累计次数），重置时机：触发反弹后清零
const roseClickCount = new Map();
const ROSE_REPEAT_LIMIT = 3;     // 同一朵被点击达到此次数 → 触发宇宙反弹
let cosmicRebukeRunning = false; // 防止反弹动画期间被重复触发

function onRoseClick(flower, el) {
  // 反弹动画期间，所有点击全部忽略
  if (cosmicRebukeRunning) return;

  // 1) 重新显示这句台词（用现有的逐字浮现）
  if (flower.quote) showQuote(flower.quote);

  // 2) 计数 + 检测触发
  const cur = (roseClickCount.get(flower.id) || 0) + 1;
  roseClickCount.set(flower.id, cur);

  if (cur >= ROSE_REPEAT_LIMIT) {
    // 触发宇宙反弹（短暂延迟，让最后一次台词先显出来再开始）
    setTimeout(() => triggerCosmicRebuke(), 600);
  }
}

function addRose(quote) {
  // 选位置：避免和已有玫瑰花头重叠 + 避开小王子区域
  //
  // 重叠判定：用"花头中心点"的真实像素距离 < 两朵花头平均宽度 * 0.7 视为遮挡
  // 花头位置 ≈ 玫瑰图片顶部，玫瑰用 bottom 定位且高度 ≈ 宽度 * 1.96（rose-only.png 比例 275×539）
  const ROSE_H_RATIO = 539 / 275;   // 玫瑰图高/宽 ≈ 1.96
  const HEAD_OVERLAP = 0.7;         // 花头距离 < 平均宽度 * 0.7 视为遮挡

  // 小王子禁区
  const PRINCE_X_MAX = 22;
  const PRINCE_Y_MAX = 50;
  const inPrinceZone = (cx, cy) => cx < PRINCE_X_MAX && cy < PRINCE_Y_MAX;

  // 容器实际像素尺寸（用于把 % 换算成 px）
  const flowersEl = $("#flowers");
  const cw = flowersEl ? flowersEl.clientWidth  : window.innerWidth;
  const ch = flowersEl ? flowersEl.clientHeight : window.innerHeight * 0.38;

  // 给定一朵花（含 x%, y%, w 像素）→ 返回花头中心的像素坐标
  const headPx = (f) => {
    const headHeight = f.w * ROSE_H_RATIO;       // 玫瑰整体高度
    return {
      px: f.x / 100 * cw,
      // y 是 bottom%（容器内），转 top px = ch - bottom% * ch + 高度
      // 花头在图顶部，所以花头 y = ch - (y% * ch) - headHeight
      py: ch - (f.y / 100) * ch - headHeight,
    };
  };

  // 工具：候选位置 + 候选宽度 → 是否与已有玫瑰花头重叠
  const wouldOverlap = (cand, candW) => {
    const cHead = headPx({ x: cand.x, y: cand.y, w: candW });
    for (const f of flowersState) {
      const fHead = headPx(f);
      const dist  = Math.hypot(cHead.px - fHead.px, cHead.py - fHead.py);
      const minD  = (candW + f.w) / 2 * HEAD_OVERLAP;
      if (dist < minD) return true;
    }
    return false;
  };

  // 按候选 y 计算它会有的宽度（与最终公式保持一致）
  const widthAt = (cy) => {
    const farRatio = cy / ROSE_Y_MAX;
    return ROSE_W_MAX - (ROSE_W_MAX - ROSE_W_MIN) * farRatio;
  };

  // 找位置：循环 30 次，第一个不与已有花头重叠 + 不在小王子身上的就用
  let best = null;
  for (let i = 0; i < 30; i++) {
    const cand = {
      x: rand(ROSE_X_MIN, ROSE_X_MAX),
      y: rand(ROSE_Y_MIN, ROSE_Y_MAX),
    };
    if (inPrinceZone(cand.x, cand.y)) continue;
    if (!wouldOverlap(cand, widthAt(cand.y))) {
      best = cand;
      break;
    }
    // 兜底：记录"已有玫瑰最近距离最大"的候选，万一 30 次都失败用它
    if (!best) best = cand;
  }
  if (!best) best = { x: rand(ROSE_X_MIN, ROSE_X_MAX), y: rand(ROSE_Y_MIN, ROSE_Y_MAX) };

  // y 越小（越靠地平线，画面下方）→ 越大；越大（远）→ 越小（近大远小）
  const farRatio = best.y / ROSE_Y_MAX;        // 0 近 → 1 远
  const w     = ROSE_W_MAX - (ROSE_W_MAX - ROSE_W_MIN) * farRatio + rand(-8, 8);
  const scale = 1 - 0.1 * farRatio + rand(-0.05, 0.05);
  // 随机倾斜：±18°，并加一点偏置让花田整体有一点不对称
  // 80% 在 ±12° 内（自然摇曳），20% 在 ±18° 内（个别歪得明显，更有野生感）
  const tilt  = (Math.random() < 0.8 ? rand(-12, 12) : rand(-18, 18));

  const flower = {
    id: uid(),
    quote,
    x: best.x,
    y: best.y,
    w: Math.round(w),
    scale,
    tilt,
    time: Date.now(),
  };
  flowersState.push(flower);
  saveFlowers(flowersState);
  renderRose(flower, true);
}

// ============================================================
// 5) 气泡：创建 + 漂浮 + 点击破灭
// ============================================================
function createBubble({ enterFromOutside = false } = {}) {
  const layer = $("#bubbles");
  if (!layer) return null;

  const bubble = document.createElement("div");
  bubble.className = "rp-bubble";

  // 内部球体（承担玻璃质感的多层渐变 + 高光伪元素）
  const body = document.createElement("div");
  body.className = "rp-bubble-body";
  bubble.appendChild(body);

  const size = rand(BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX);
  // 位置：从已有气泡里挑出"离它们最远"的一个候选（Poisson 风格的均匀撒点）
  // 不追求绝对最优，找一个不太挤的就行，避免循环过长
  let x, y, bestDist = -1;
  const existing = $$(".rp-bubble").map(b => ({
    cx: parseFloat(b.style.left) || 0,
    cy: parseFloat(b.style.top)  || 0,
  }));
  // 注意：existing 的 cx/cy 是 px 不是百分比，转换不便
  // 改用容器的实际像素来比较间距更准
  const layerRect = layer.getBoundingClientRect();
  const W = layerRect.width || window.innerWidth;
  const H = layerRect.height || window.innerHeight;
  const MIN_GAP = 60; // 期望气泡之间至少间隔 60px（含半径）
  for (let i = 0; i < 18; i++) {
    const tx = rand(BUBBLE_X_MIN, BUBBLE_X_MAX);
    const ty = rand(BUBBLE_Y_MIN, BUBBLE_Y_MAX);
    const px = tx / 100 * W;
    const py = ty / 100 * H;
    let minDist = Infinity;
    for (const e of existing) {
      const d = Math.hypot(e.cx - px, e.cy - py);
      if (d < minDist) minDist = d;
    }
    // 第一个间距足够的位置就直接用，否则记录最远的兜底
    if (minDist >= MIN_GAP) { x = tx; y = ty; bestDist = minDist; break; }
    if (minDist > bestDist) { x = tx; y = ty; bestDist = minDist; }
  }
  // 漂浮动画的目标偏移（每个气泡随机不同方向）
  const fx = rand(-12, 12).toFixed(1) + "px";
  const fy = rand(-18, 18).toFixed(1) + "px";

  bubble.style.setProperty("--size", `${size}px`);
  bubble.style.setProperty("--float-x", fx);
  bubble.style.setProperty("--float-y", fy);
  bubble.style.setProperty("--float-dur", `${rand(8, 14).toFixed(2)}s`);
  bubble.style.setProperty("--pulse-dur", `${rand(2.6, 4.4).toFixed(2)}s`);
  // 彩虹层：随机起始角 + 随机旋转周期，让每个气泡彩虹相位不同
  bubble.querySelector(".rp-bubble-body")
        .style.setProperty("--r-start", `${rand(0, 360).toFixed(0)}deg`);
  bubble.style.setProperty("--rainbow-dur", `${rand(10, 22).toFixed(1)}s`);

  bubble.style.left = `calc(${x}% - ${size / 2}px)`;
  bubble.style.top  = `calc(${y}% - ${size / 2}px)`;

  // 从画面外飘入（补位时使用）
  if (enterFromOutside) {
    bubble.style.opacity = "0";
    bubble.style.transition = "opacity 1.4s ease";
    setTimeout(() => { bubble.style.opacity = ""; }, 30);
  }

  bubble.addEventListener("click", () => popBubble(bubble), { once: true });

  layer.appendChild(bubble);
  return bubble;
}

function popBubble(bubble) {
  if (!bubble || bubble.classList.contains("popping")) return;

  // 1) 抽一句台词（未在屏幕上的）
  const quote = pickQuote();
  if (!quote) return;

  // 2) 显示台词
  showQuote(quote);

  // 3) 气泡破灭动画
  bubble.classList.add("popping");
  setTimeout(() => bubble.remove(), 700);

  // 4) 长一朵玫瑰（稍微延迟一下，让台词先浮上来再看见花生长）
  setTimeout(() => addRose(quote), 600);

  // 5) 一段时间后从画面外飘进新气泡补位
  setTimeout(() => createBubble({ enterFromOutside: true }), BUBBLE_REFILL_MS);

  // 6) C 路：累计气泡点击次数（用于"沙化掉进梦境"的触发判定）
  bubbleClickCount++;
  checkDreamSummon();
}

// ============================================================
// 6) 台词浮现 / 淡出
// ============================================================
let quoteHideTimer = null;

function pickQuote() {
  if (!QUOTES.length) return null;
  return choice(QUOTES);
}

function showQuote(text) {
  const el = $("#quote");
  if (!el) return;

  // 取消上一个隐藏定时器
  if (quoteHideTimer) {
    clearTimeout(quoteHideTimer);
    quoteHideTimer = null;
  }

  // 清空旧内容，让新句重头开始
  el.innerHTML = "";
  el.classList.remove("visible");

  // 把整句拆成字（包括标点和空格），每个字一个 span
  // 空格用 &nbsp; 占位（保留排版），换行符（极少出现）当一般字处理
  const chars = Array.from(text);                    // 兼容 emoji / 代理对
  const total = chars.length;

  // 每个字的入场 delay：基础线性 + 正态扰动 → 错落感
  //   - 平均每字 60ms 间隔（整句铺开时长 ≈ total * 60ms）
  //   - 加 ±80ms 随机扰动，让字跳着出现而不是严格左到右
  const STEP_MS    = 60;
  const JITTER_MS  = 80;
  // 退场（淡出）的整体起点：入场全部完成后，再 hold 一段时间
  const HOLD = (typeof window.__rpQuoteHoldOverride === "number")
                 ? window.__rpQuoteHoldOverride
                 : QUOTE_HOLD_MS;
  const LAST_IN_MS  = (total - 1) * STEP_MS + JITTER_MS;
  const HOLD_AFTER  = HOLD - LAST_IN_MS;
  const OUT_BASE_MS = LAST_IN_MS + Math.max(800, HOLD_AFTER);

  const frag = document.createDocumentFragment();
  chars.forEach((ch, i) => {
    // 显式换行符：插入 <br>，不参与字符动画也不计入索引扰动
    if (ch === "\n") {
      frag.appendChild(document.createElement("br"));
      return;
    }
    const span = document.createElement("span");
    span.className = "rp-q-char";
    span.textContent = ch === " " ? "\u00a0" : ch;
    // 入场延迟：linear 主导 + 抖动
    const inDelay  = i * STEP_MS + (Math.random() - 0.5) * 2 * JITTER_MS;
    // 退场延迟：每个字也错落退场，但更紧凑（大约 30ms 间隔）
    const outDelay = OUT_BASE_MS + i * 30 + Math.random() * 80;
    span.style.setProperty("--in-delay",  `${Math.max(0, inDelay).toFixed(0)}ms`);
    span.style.setProperty("--out-delay", `${outDelay.toFixed(0)}ms`);
    frag.appendChild(span);
  });
  el.appendChild(frag);

  // 触发动画
  void el.offsetWidth;
  el.classList.add("visible");

  // 整个台词周期结束后清空（避免占位）
  const TOTAL_LIFE = OUT_BASE_MS + total * 30 + 1000;     // 含字的退场动画
  quoteHideTimer = setTimeout(() => {
    el.classList.remove("visible");
    el.innerHTML = "";
  }, TOTAL_LIFE);
}

// ============================================================
// 6.5) 宇宙反弹：连续点同一朵玫瑰 3 次 → 全场凋零 + 训诫
// ============================================================
const REBUKE_QUOTE = "当你过早的确定某件事时，\n就像给自己树立了一堵无声的墙。";

function triggerCosmicRebuke() {
  if (cosmicRebukeRunning) return;
  cosmicRebukeRunning = true;

  // 阶段时间表
  const T_FLOWER_START = 0;       // 玫瑰开始凋零
  const T_BUBBLE_START = 1200;    // 气泡开始震动 → 破碎
  const T_DARKEN       = 2200;    // 背景暗化
  const T_QUOTE        = 3200;    // 训诫词浮现

  // 1) 玫瑰错落凋零（从中间向两侧）
  const roses = $$(".rp-rose");
  roses.sort((a, b) => {
    const ax = parseFloat(a.style.getPropertyValue("--left")) || 50;
    const bx = parseFloat(b.style.getPropertyValue("--left")) || 50;
    return Math.abs(50 - ax) - Math.abs(50 - bx);
  });
  roses.forEach((r, i) => {
    const delay = T_FLOWER_START + i * 80 + Math.random() * 60;
    setTimeout(() => r.classList.add("rp-wilt"), delay);
  });

  // 2) 气泡先震动后破碎
  const bubbles = $$(".rp-bubble");
  bubbles.forEach((b, i) => {
    setTimeout(() => b.classList.add("rp-shake"), T_BUBBLE_START + i * 25);
    setTimeout(() => {
      b.classList.remove("rp-shake");
      b.classList.add("popping");
      setTimeout(() => b.remove(), 700);
    }, T_BUBBLE_START + 600 + i * 40);
  });

  // 3) 背景暗化
  setTimeout(() => {
    document.querySelector(".rose-planet")?.classList.add("rp-darken");
  }, T_DARKEN);

  // 4) 训诫词永久浮现（CSS 已覆盖默认退场动画）
  //    用一个超大的 hold 让 showQuote 内部不安排退场（即使 CSS 没拦住也兜底）
  window.__rpQuoteHoldOverride = 9_999_999;
  setTimeout(() => showQuote(REBUKE_QUOTE), T_QUOTE);

  // 5) 训诫词全部出现后（约 4s 留白），开放"任意点击/按键回首页"
  //    回首页前清空 localStorage 里的玫瑰 → 下次进玫瑰星就是初始状态
  //    再加一行小提示，暗示用户"可以离开了"
  const T_EXIT_READY = T_QUOTE + 4000;
  setTimeout(() => {
    // 屏幕底部加一行隐约的提示
    const hint = document.createElement("div");
    hint.className = "rp-rebuke-hint";
    hint.textContent = "—— 触屏幕任何处，回到星空";
    document.querySelector(".rose-planet")?.appendChild(hint);

    const exitToCover = () => {
      // 清空 localStorage 里的玫瑰，下次进来就是初始状态
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      // 整页淡出后跳回首页
      document.body.style.transition = "opacity 0.6s ease";
      document.body.style.opacity = "0";
      setTimeout(() => { window.location.href = "index.html"; }, 580);
    };
    // 任意点击 / 任意按键都能离开
    window.addEventListener("click",   exitToCover, { once: true, capture: true });
    window.addEventListener("keydown", exitToCover, { once: true, capture: true });
  }, T_EXIT_READY);
}

// ============================================================
// 6.6) C 路·梦境召唤：在玫瑰星停留太久 + 触动气泡足够多 → 沙化掉入梦星
//
// 触发条件（必须同时满足，且只触发一次）：
//   1) 页面停留 ≥ DREAM_SUMMON_MIN_STAY_MS（90s）
//   2) 气泡被点击次数 ≥ DREAM_SUMMON_MIN_BUBBLES（7）
//
// 触发后流程：
//   阶段 A·召唤：右下角浮现"……四点钟  你来"（持续 4s 缓慢淡出）
//                同时整页边缘出现极淡的"暗角脉动"，鼠标光标变成可点击
//                此时点击屏幕任意位置 → 进入阶段 B
//   阶段 B·沙化：整个玫瑰星画面缓慢向下沉、模糊、变暗（约 2s）
//                同时叠加"沙粒颗粒"层（300 个白点向下飘散）
//                结束后跳转 dream.html，并写入 sessionStorage 标记从玫瑰星沙化进来
// ============================================================
let pageEnterMs = 0;                        // 进玫瑰星的时间
let bubbleClickCount = 0;                   // 已点破的气泡数（含玫瑰被点击不算）
let dreamSummoned = false;                  // 是否已进入"召唤期"
let dreamSandRunning = false;               // 是否已进入"沙化期"
const DREAM_SUMMON_MIN_STAY_MS = 90_000;    // 90 秒
const DREAM_SUMMON_MIN_BUBBLES = 7;         // 7 个气泡

function checkDreamSummon() {
  if (dreamSummoned) return;
  if (cosmicRebukeRunning) return;          // 反弹动画期间不抢戏
  const stay = performance.now() - pageEnterMs;
  if (stay < DREAM_SUMMON_MIN_STAY_MS) return;
  if (bubbleClickCount < DREAM_SUMMON_MIN_BUBBLES) return;
  startDreamSummon();
}

function startDreamSummon() {
  if (dreamSummoned) return;
  dreamSummoned = true;

  const root = document.querySelector(".rose-planet");
  if (!root) return;

  // 1) 整页加 .rp-summoning：触发暗角脉动
  root.classList.add("rp-summoning");

  // 2) 右下角浮字"……四点钟  你来"
  const lure = document.createElement("div");
  lure.className = "rp-dream-lure";
  lure.textContent = "……四点钟  你来";
  root.appendChild(lure);
  // 触发淡入
  requestAnimationFrame(() => requestAnimationFrame(() => lure.classList.add("show")));
  // 4s 后慢慢淡出（但页面仍然可点击，召唤状态不解除）
  setTimeout(() => lure.classList.remove("show"), 5800);
  setTimeout(() => lure.remove(), 8200);

  // 2.5) 召唤之星·指引玩家"该点哪里"
  //     在画面上方正中央生成一颗冷月白色的脉动之星；
  //     点它会触发沙化；点别处也能触发（它只是"指引"）
  const star = document.createElement("div");
  star.className = "rp-dream-star";
  // 给脉动添加细小的相位扰动，避免反复触发出现在同一节奏
  star.style.setProperty("--star-phase", (Math.random() * 2).toFixed(2) + "s");
  root.appendChild(star);
  // 1.5s 内慢慢现身
  requestAnimationFrame(() => requestAnimationFrame(() => star.classList.add("show")));

  // 3) 整页变可点：监听一次任意位置点击 → 启动沙化
  //    用 capture + once 抢在所有元素之前；包括点到玫瑰/气泡也照样触发
  const onClickAnywhere = (e) => {
    // 排除点击"返回首页"按钮
    if (e.target.closest(".rp-back")) return;
    e.preventDefault();
    e.stopPropagation();
    // 解绑（before sand 跑起来再解，避免 sand 跑的时候用户又点一次重复触发）
    window.removeEventListener("click", onClickAnywhere, true);
    startDreamSand();
  };
  // 等召唤词浮现 0.5s 后再开始监听点击，避免用户"刚好正在点气泡"被秒触发
  setTimeout(() => {
    window.addEventListener("click", onClickAnywhere, true);
  }, 500);
}

function startDreamSand() {
  if (dreamSandRunning) return;
  dreamSandRunning = true;

  const root = document.querySelector(".rose-planet");
  if (!root) return;

  // 1) 整页"沙化"：加 .rp-sand-out 类，CSS 处理沉降 + 模糊 + 变暗
  root.classList.add("rp-sand-out");

  // 2) 注入沙粒颗粒层（300 个小亮点向下飘）
  const sandLayer = document.createElement("div");
  sandLayer.className = "rp-sand-layer";
  const W = window.innerWidth;
  const H = window.innerHeight;
  for (let i = 0; i < 300; i++) {
    const grain = document.createElement("div");
    grain.className = "rp-sand-grain";
    const size = 1 + Math.random() * 2;          // 1~3 px
    const startX = Math.random() * W;
    const startY = Math.random() * H * 0.85;     // 基本从上 85% 范围出发
    const dy = (H - startY) + 80 + Math.random() * 120; // 飘到底再多 80~200
    const dx = (Math.random() - 0.5) * 80;       // 水平轻微散开 ±40
    const dur = 1400 + Math.random() * 1400;     // 1.4~2.8s
    const delay = Math.random() * 600;            // 错落 0~600ms
    grain.style.cssText = `
      width:${size}px; height:${size}px;
      left:${startX}px; top:${startY}px;
      --sand-dx:${dx}px; --sand-dy:${dy}px;
      animation-duration:${dur}ms;
      animation-delay:${delay}ms;
    `;
    sandLayer.appendChild(grain);
  }
  document.body.appendChild(sandLayer);

  // 3) 标记 dream.html 知道是从玫瑰星沙化进来的（让 dream 可以省掉 loading 文字、无缝接上）
  try { sessionStorage.setItem("dream:gateway", "rose-sand"); } catch (e) {}

  // 4) 整页沙化 ~2.6s 后跳转
  setTimeout(() => {
    window.location.href = "dream.html";
  }, 2600);
}


function init() {
  sprinkleStars();

  // 恢复历史玫瑰（不带生长动画，瞬间显示）
  flowersState = loadFlowers();
  // 数据迁移：
  //  1) 旧版玫瑰没有 tilt 字段 → 补一个随机倾斜
  //  2) 旧版玫瑰宽度大于当前 ROSE_W_MAX（之前是 70~150）→ 按新公式重算 w & scale
  let needSave = false;
  flowersState.forEach((f) => {
    if (typeof f.tilt !== "number") {
      f.tilt = (Math.random() < 0.8 ? rand(-12, 12) : rand(-18, 18));
      needSave = true;
    }
    if (typeof f.w !== "number" || f.w > ROSE_W_MAX + 1) {
      const farRatio = (f.y || 0) / ROSE_Y_MAX;        // 0 近 → 1 远
      f.w     = Math.round(ROSE_W_MAX - (ROSE_W_MAX - ROSE_W_MIN) * farRatio + rand(-6, 6));
      f.scale = 1 - 0.1 * farRatio + rand(-0.05, 0.05);
      needSave = true;
    }
  });
  if (needSave) saveFlowers(flowersState);
  flowersState.forEach((f) => renderRose(f, false));

  // 初始撒气泡
  for (let i = 0; i < BUBBLE_COUNT; i++) {
    createBubble({ enterFromOutside: false });
  }

  // 调试快捷键：按 R 清空所有玫瑰（仅本地，方便预览测试）
  document.addEventListener("keydown", (e) => {
    if (e.key === "R" && e.shiftKey) {
      if (confirm("清空玫瑰星上所有玫瑰？此操作仅限本机。")) {
        flowersState = [];
        saveFlowers(flowersState);
        $$(".rp-rose").forEach((el) => el.remove());
      }
    }
    // 调试快捷键：按 D 立即触发"梦境召唤"（仅 Dev 用，不影响正式触发）
    if (e.key === "D" && e.shiftKey) {
      bubbleClickCount = DREAM_SUMMON_MIN_BUBBLES;
      pageEnterMs = performance.now() - DREAM_SUMMON_MIN_STAY_MS - 1000;
      checkDreamSummon();
    }
  });

  // C 路·梦境召唤监视器：每 5s 检查一次（处理"用户只停留不点气泡"的情况；
  // 实际上召唤需要点过 7 个气泡，所以这个监视器主要是兜底，确保条件一旦满足就触发）
  setInterval(checkDreamSummon, 5000);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
