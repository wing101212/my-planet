# 玫瑰星项目 · 进度存档

**最后更新**：2026-05-27 22:20
**状态**：5/27 一天做了三件大事 ——
（1）画廊星整体推翻重做，从透视隧道改为"眼睛 + 手电筒探索"，已定稿（详见 §十二）；
（2）日记星推翻重启，从最小骨架开始，先解决背景视频铺满问题；
（3）成功安装 ffmpeg（winget 装的 Gyan.FFmpeg 8.1.1，到 PATH），用 ffprobe + cropdetect 自动测出原 `diary-bg.mp4` 中间内容范围 `crop=360:720:460:0`，裁出 `diary-bg-vertical.mp4` 真竖屏版（4.45MB），铺满全屏无黑边。**当前停在：日记星视频背景已铺满，但还没开始做"自由落星 + 写日记"的核心交互**。详见 §十一（旧版双拼方案存档）+ §十三（5/27 重启进度）。
梦星仍暂停在 ffmpeg —— 但**ffmpeg 现在已经可用**了，明天可以顺手把梦星 `build-dream.js` 跑通（详见 §十）。

---

## 零、上次的待办（已完成 ✅）

### 中央月球缩小（2026-05-23 完成）

**最终值**：4 个月球图层 `width: 18%`，hover-zone `left:41% top:45.2% width:18% height:15.4%`

**演进过程**：
1. 初版：80% → 月球占屏宽 ~73vw，太大
2. 60% → 仍太大
3. 50% → 仍太大
4. **18%**（当前）→ 约屏宽 16vw，是小星球（~5vw）的 ~3 倍

**踩坑记录**：
- 老 `server.js` 没加 `Cache-Control` 头，浏览器一直用旧 CSS，导致连续 2 轮"改完没变化"被错误归因为参数还不够小。已修复：server.js 现在返回 `no-store, no-cache`；同时 `index.html` 引用 CSS 时挂 `?v=3` 版本号双保险。下次改 CSS 想立刻见效，把 `?v=3` 改成 `?v=4` 即可。
- replace_in_file 改 4 个图层时，因为多个图层的 `width: 60%` 上下文很相似，单纯靠 `width: 60%; aspect-ratio: 488/597` 作锚点会全文匹配多次而失败。最稳妥的方式是把 old_str 扩到包含选择器名（`.planet-spin-glow {` / `.planet-glow {` 等），保证唯一定位。

**当前几何**（元素 `width: 18%, aspect-ratio: 488/597`，容器 `.planet-image` 是 `92vw × 92vw`）：
- 月球元素宽 = 18% × 92vw ≈ **16.6vw**
- 月球元素高 = 16.6vw / 0.817 ≈ **20.3vw**
- 月球本体直径 ≈ 元素宽 ≈ **16~17vw**
- hover-zone（容器内坐标）：`left:41% top:45.2% width:18% height:15.4%`
  - 推导：H% = 18%/0.817 ≈ 22%，垂直边距 = 39%
  - top = 39% + 22%×28% ≈ 45.2%
  - height = 22%×70% ≈ 15.4%
  - left = (100−18)/2 = 41%

**下次再调大小的方法**（一行套公式）：
1. 把 4 个图层（`.planet-moon` / `.planet-spin-shade` / `.planet-spin-glow` / `.planet-glow`）的 `width` 一起改成 **W%**
2. 重算 hover-zone（W = 你想要的 width 百分比）：
   ```
   H = W / 0.817               # 元素高占容器的百分比
   margin = (100 - H) / 2      # 元素上下边距
   top    = margin + H * 0.28
   height = H * 0.70
   left   = (100 - W) / 2
   width  = W
   ```
3. 视觉对照：`W=18%` 月球直径 ≈ 16vw，是小星球（~5vw）的 3 倍。每 +/-2% 大致对应屏宽 ±2vw。
4. 改完把 `index.html` 里的 `style.css?v=3` 版本号 +1（改成 `?v=4`），刷新立即见效。

**辅助文件**：`measure-moon-hd.js`（保留，再次需要的时候 `node measure-moon-hd.js > log.txt` 重新分析）

---

## 一、整个项目的当前状态

### 主页（index.html）

**视觉构成**（从底到顶）：
1. 全屏深色星空背景（`assets/starfield-bg.png`）
2. 旋转的多色星云（暖黄主层 + 紫光晕 + 蓝光晕，3 层都用 `nebula-swirl@2x.png`，80s 同步旋转）
3. **中央月球+玫瑰玻璃罩**（**已换新图 `planet-moon-hd-trim.png`，但尺寸还在调**）
4. 月球本体上的"伪自转"光影：spin-shade（45s）+ spin-glow（60s）
5. 4 颗小星球漂浮（错落分布，各自浮动节奏不同）
6. 流星 + 闪烁星点

**交互/跳转**：
- **中央大月球**：hover 月球内变亮 + 暖色发光 + 浮出"玫瑰星 · 我的内心宇宙"标签 → **点击跳 `rose-planet.html`**
- **4 颗小星球**（hover 整体变亮 + drop-shadow 暖色发光）→ 点击各自跳子页：
  - mini-1 土星  → `about.html`     关于我
  - mini-2 木星  → `projects.html`  我的项目
  - mini-3 月狐  → `hobbies.html`   兴趣爱好
  - mini-4 玫瑰星 → `contact.html`  联系我

**核心代码**：
- `script.js` 第 9~37 行 `initPlanetNavigation`：所有星球点击 + 整页淡出 0.5s 跳转
- `style.css` `.planet-hover-zone::after`：中央月球的"玫瑰星"hover tooltip

### 玫瑰星页面（rose-planet.html，已完成本轮迭代）

**视觉构成**：
1. 月表实拍图全屏背景（`assets/moon-surface.jpg`，远处弯月 + 嶙峋月表）
2. 暖色 soft-light 微调层 + 顶部冷夜空叠加
3. 极轻量的随机闪烁星点（90 颗，仅画面上半）
4. 地平线暖橘黄辉光（`bottom: 28vh; height: 28vh`，screen 混合 + blur）
5. 玫瑰花田（点气泡时随机种植）：
   - 图：`assets/rose-only.png`（红玫瑰长茎，275×539）
   - 宽度 30~90px（整体小巧密集，刻意不追求大小差异）
   - **种植算法**：找到第一个与已有玫瑰间距 ≥ 5% 的位置就用，不再追求"最远空隙" → 自然密集
   - **随机倾斜**：80% 概率 ±12°，20% 概率 ±18°
   - 每朵围绕自身倾斜角再做 ±1.5° 摇摆
   - 旧存档 localStorage 自动补 tilt 字段
6. 漂浮玻璃气泡（5 颗，44~78px）：
   - 两层结构 `.rp-bubble > .rp-bubble-body`
   - 5 层叠加渐变（顶部高光 + 副高光 + 底部暖反射 + 边缘虹彩 + 玻璃球本体）
   - ::before 眼神光、::after 月牙弧光
   - drop-shadow 双层暖晕、独立漂浮+呼吸动画
7. **小王子**（左下、180px、`assets/prince-watercolor-trim.png`）：
   - 水彩坐姿仰望
   - 7s 极轻微呼吸（上浮 1.5px + 缩放 1.012）
   - hover 浮出台词："如果你驯养我，我们就互相需要了。"
8. 台词浮现层（屏幕中央，1s 淡入，4.5s 停留，1s 淡出）
9. "回到星空"按钮（左上角）
10. "Rose Planet"标题（**右下角**，避开左下小王子）

**交互流程**：
- 入场 → 撒星点 + 撒 5 颗气泡 + 恢复历史玫瑰
- 点击气泡 → 抽台词 → 台词浮现 + 气泡破灭 + 长玫瑰（含随机倾斜）
- 5.5s 后从画面外飘进新气泡补位

**台词数据**（10 句，写在 `rose-planet.js` 的 `QUOTES` 数组）

### 4 个子页（about / projects / hobbies / contact，已完成占位）

文件：`about.html`、`projects.html`、`hobbies.html`、`contact.html`，共用 `subpage.css`

每页结构：
- 深空渐变背景 + 闪烁星点
- 居中：emoji 图标 + 英文小字 + 中文大标题 + 副文案 + "这颗星球还在形成中"状态徽章
- 左上"回到星空"按钮（沿用 rp-back 视觉）

---

## 二、本轮（5/22）改了什么

**玫瑰星视觉迭代**：
- ✅ 背景：手画弧形地面 → 月表实拍图
- ✅ 气泡：单层渐变 → 多层玻璃质感（虹彩边缘 + 月牙弧光 + 眼神光）
- ✅ 小王子：从无到有（最初版本：右下旧 prince.png 站姿；当前版本：左下水彩坐姿仰望）
- ✅ 玫瑰：随机倾斜 ±12°/±18° + 大小差异拉到 3x

**网站跳转闭环**：
- ✅ 中央大月球：新增点击跳玫瑰星 + hover 标签提示
- ✅ 4 颗小星球：从都跳玫瑰星 → 各自跳到 about/projects/hobbies/contact
- ✅ 创建 4 个占位子页（统一深空风格 + 回到星空按钮）

---

## 三、玫瑰星核心可调参数

文件：`rose-planet.js`

```js
const BUBBLE_COUNT      = 8;            // 场上气泡数量
const QUOTE_HOLD_MS     = 4500;         // 台词停留时长（普通台词）
const QUOTE_FADE_MS     = 1000;         // 台词淡入淡出
const BUBBLE_REFILL_MS  = 5500;         // 气泡破灭后多久补位

const ROSE_W_MIN = 22;   ROSE_W_MAX = 70;   // 玫瑰宽度（px）
const BUBBLE_SIZE_MIN = 20; BUBBLE_SIZE_MAX = 38;
// 倾斜：80% 概率 ±12°，20% 概率 ±18°
// 玫瑰避让：花头中心像素距离 ≥ 双方平均宽度 × 0.7
// 小王子禁区：x: 0~22%, bottom: 0~50%（容器内坐标）
// 重复点击限制 ROSE_REPEAT_LIMIT = 3 次 → 触发宇宙反弹
```

### "宇宙反弹"机制（核心彩蛋）

**触发条件**：连续点同一朵玫瑰 ≥ 3 次（按 flower.id 计数，存在内存 Map 里，刷新即清零）

**反弹序列**：

| 时刻 (ms) | 事件 |
|---|---|
| 0       | 玫瑰从中央向两侧错落凋零（向下倒伏 90°、缩小、渐隐、模糊）|
| 1200    | 气泡开始震动（每颗 25ms 错开）|
| 1800    | 气泡接连破碎（震动 0.6s 后转 popping）|
| 2200    | 背景暗化（rgba(0,0,0,0.55) + 1.5px blur）|
| 3200    | 训诫词在画面正中横版浮现：<br>"当你过早的确定某件事时，<br>就像给自己树立了一堵无声的墙。"（两行）|
| 7200    | 屏幕底部浮出退出提示："—— 触屏幕任何处，回到星空"|
| 之后    | **任意点击 / 按键** → 清空 localStorage 玫瑰 → 整页淡出 → 跳回 `index.html` |

**惩罚效果**：用户从主页再次点击中央月球进入玫瑰星，**所有积累的玫瑰都没了**，只剩 8 颗冷色彩虹小泡 + 小王子。

**训诫词样式**：
- 位置：画面正中（top 50%, translate -50%/-50%, width 92vw）
- 字号 `clamp(2rem, 4.2vw, 3.6rem)`
- 颜色 `#e8eeff` 银白 + font-weight 300
- 字距 0.12em，行高 1.85（两行不挤）
- 三层冷蓝白光晕 text-shadow
- 句子里的 `\n` 会被 showQuote 渲染成 `<br>` 实现强制两行
- CSS 选择器 `.rose-planet.rp-darken .rp-quote.visible .rp-q-char` 覆盖默认 `rp-q-out` 退场动画 → 永不消失

**实现入口**：`triggerCosmicRebuke()`（rose-planet.js 中段）

---

## 四、文件结构

```
20260521175222/
├── PROGRESS.md
├── server.js                     ← 本地静态服务器
├── package.json
│
├── index.html                    ← 主页（封面）
├── style.css                     ← 主页样式
├── script.js                     ← 主页脚本（含星球跳转）
│
├── rose-planet.html              ← 玫瑰星
├── rose-planet.css               ← 玫瑰星样式
├── rose-planet.js                ← 玫瑰星脚本
│
├── about.html                    ← 子页：关于我
├── projects.html                 ← 子页：我的项目
├── hobbies.html                  ← 子页：兴趣爱好
├── contact.html                  ← 子页：联系我
├── subpage.css                   ← 4 个子页共用样式
│
├── split-planets.js              ← 工具：切 4 球总图
├── upscale-images.js             ← 工具：图片 2x 高清化
├── measure-moon.js               ← 工具：测月球本体在图中的位置
│
└── assets/
    ├── moon-surface.jpg          ← 玫瑰星实拍背景
    ├── rose-only.png             ← 玫瑰（长茎红玫瑰，本轮使用）
    ├── prince-watercolor-trim.png ← 小王子（水彩坐姿仰望，本轮使用）
    │
    ├── rose-bud.png              ← 备用：含苞短茎玫瑰
    ├── rose-bud-trim.png
    ├── prince.png                ← 旧版小王子（蓝衣站姿，已不用）
    ├── 1779428556392_rembg.png   ← 旧版"玫瑰+小王子"原图
    │
    ├── planet-moon.png           ← 中央月球
    ├── planet-moon@2x.png        ← 月球 2x（主页用）
    ├── nebula-swirl.png/.@2x.png ← 旋转星云
    ├── p-saturn.png / p-jupiter.png / p-moon-fox.png / p-rose-planet.png ← 4 颗小星球
    ├── starfield-bg.png          ← 全屏星空底图
    └── （其它备用图）
```

---

## 五、本地开发命令

```bash
cd c:/Users/linlijiang/CodeBuddy/20260521175222
npm start             # 启动本地服务器（端口 5173）

# 浏览器访问：
#   主页：       http://localhost:5173/
#   玫瑰星：     http://localhost:5173/rose-planet.html
#   子页：       /about.html /projects.html /hobbies.html /contact.html
```

后台启动（PowerShell，关闭终端不会停）：
```powershell
Start-Process -FilePath 'node' -ArgumentList 'server.js' \
  -WorkingDirectory 'c:\Users\linlijiang\CodeBuddy\20260521175222' \
  -WindowStyle Minimized
```

调试快捷键：
- 玫瑰星页 `Shift + R`：清空所有玫瑰（仅本机 localStorage）

---

## 六、下一步路线图

- [ ] 4 个子页填实际内容（关于我 / 项目展示 / 联系方式）
- [x] **画廊星**（gallery.html）—— 暗夜画廊，入口为 mini-3 月狐（详见 §八）
- [x] 画廊星：把占位渐变换成真画作图（5/24 完成，详见 §九）
- [ ] **梦星**（dream.html）—— mini-1 土星入口，黑白意识流（详见 §十，暂停在 ffmpeg）
- [ ] 月亮星（每日心情记录，年底连成个人星图）
- [ ] 荒原星（吐槽释怀，文字化成星云气体飘散）
- [ ] 玫瑰星：BGM、花瓣飘落、空气透视（远处玫瑰褪色）
- [ ] 全站数据导入/导出 JSON

---

## 七、明天打开第一句话

> 「读一下 PROGRESS.md §十一，确认日记星左右双拼接通后视觉是否在中线对称，如果对称感不够，按 §十一 6) 的旋钮微调；之后回到梦星 §十.2 解决 ffmpeg。」

---

## 八、画廊星（gallery.html）— 5/23 新增（v2 透视隧道版）

> **⚠️ 5/27 推翻重做存档** —— 本节内容已被新版替代（透视隧道整套机制不再使用），仅作历史参考保留。新版方案见 §十二。

**主题**：暗夜美术馆。一片全黑中，左右两侧排列着画作，越远越模糊；最近的一对画微微闪光指引点击；点了之后，看过的画"向后退"消失，下一对画从远处推近到眼前。

**入口**：主页 mini-3 月狐（hover 标签 "画廊星"）。`script.js` 的 `SECTION_TO_URL.hobbies` 改为 `gallery.html`。`hobbies.html` 文件保留未删。

**文件**：
- `gallery.html` —— 结构（黑底 / 环境光 / 星点 / 透视隧道 / 入场提示 / 详情浮层 / 进度文案 / 回到星空 / 标题）
- `gallery.css` —— 透视纵深、画作按 `--depth` 自动算 blur/亮度/位置，1.4s 平滑过渡
- `gallery.js` —— `GALLERY_DATA`（8 幅，每幅有 `pair`/`side`/`yOffset`）+ step 状态机 + 详情浮层

**核心机制 —— 步进式透视隧道**：

1. **不是横向滚动，是站在原地的透视看墙**
   - `.g-tunnel { perspective: 1400px }` 提供"摄像机焦距"
   - `.g-stage { transform-style: preserve-3d }` 让子元素能在 Z 轴排布
   - 8 幅画分 4 对（左 + 右），每对 `pair: 0|1|2|3`

2. **画作几何**（每幅画的 `transform`）：
   ```
   translate(-50%, -50%)                          ← 自身中心对准容器中心
   translateX(side-sign × x-offset)               ← 贴左墙（-）或右墙（+）32vw
   translateY(y-offset)                           ← 上下抖一点点（每幅画 -3~+3vh）
   translateZ(-depth × step-distance)             ← depth=0 在眼前；depth=3 推到 -1440px 远
   rotateY(side-sign × 12deg)                     ← 画微微朝向消失点，更有"墙"感
   ```

3. **`--depth` 自动驱动视觉**：
   ```css
   filter:
     blur(depth × 1.6px)
     brightness(1.05 - depth × 0.18)
     saturate(1 - depth × 0.15);
   opacity: 1 - depth × 0.18;
   ```
   - `depth=0`：清晰、亮、饱和、不模糊（最近一对）
   - `depth=1`：blur 1.6px，brightness 0.87，opacity 0.82
   - `depth=2`：blur 3.2px，brightness 0.69，opacity 0.64
   - `depth=3`：blur 4.8px，brightness 0.51，opacity 0.46

4. **闪光指引**：`.g-active`（即 depth=0 的画）的 `.g-frame` 跑 2.6s 呼吸 box-shadow，从冷暗 18% 暖光 → 50% 暖光 → 18% 暖光。Hover 时呼吸加速到 1.6s，整画 +5% 缩放且 translateZ +60px（视觉上"凑近"）。

5. **步进式前进**：
   - 维护 `let step = 0`（已走步数）
   - 每幅画的 `--depth = pair - step`
   - 点最近的画（depth=0）→ 弹出详情浮层
   - 关闭浮层时 `step += 1` → `updateDepths()` 重排所有画的 depth：
     - 原 depth=0 的画变成 depth=-1 → 加 `.g-passed` 类（opacity 0、blur 8px、brightness 0）→ 1s 后从 DOM 移除
     - 原 depth=1 的画变成 depth=0 → 自动获得清晰、闪光、可点
     - 远处的对依次推近一格
   - CSS `transition: transform/filter/opacity 1.4s` 让整体过渡丝滑，视觉上是"画整体向你身后退去"
   - 走完 4 步 → `step = TOTAL_PAIRS = 4` → 浮出"看过了，也走过了 — 画廊到此结束 —"

6. **键盘**：Esc 关详情，→ / Space / Enter = 等同点击当前 active 画作（无障碍/无鼠标场景）

**8 幅作品（4 步节奏）**：
| 步 | 左墙 | 右墙 |
|---|---|---|
| 1 | 梵高 · 罗讷河上的星夜 (1888) | 梵高 · 夜晚露天咖啡馆 (1888) |
| 2 | 梵高 · 星夜 (1889) | 莫奈 · 印象·日出 (1872) |
| 3 | 莫奈 · 睡莲 (1916) | 梵高 · 麦田与柏树 (1889) |
| 4 | 莫奈 · 干草堆·黄昏 (1890) | 梵高 · 向日葵 (1888) |

**当前状态：占位渐变**

每幅画用 CSS `radial-gradient` + `linear-gradient` 模拟主色调（在 `GALLERY_DATA[i].swatch`），中央叠"画名 + 作者"占位文字。氛围成立，但不是真画。

**下一步：替换真图**

1. 建 `assets/gallery/` 目录，按画作 id 命名：
   - `starry-night-rhone.jpg` / `cafe-terrace.jpg` / `starry-night.jpg`
   - `impression-sunrise.jpg` / `water-lilies.jpg` / `wheatfield-cypresses.jpg`
   - `haystacks.jpg` / `sunflowers.jpg`
2. `GALLERY_DATA` 每条加 `image: 'assets/gallery/xxx.jpg'`
3. `renderGallery()` 里：`if (art.image) canvas.style.backgroundImage = `url(${art.image})``，并把 `placeholder` 改成只在 hover 时显示

**可调参数**：
- 透视强度：`gallery.css` `.g-tunnel { perspective: 1400px }`（值越小透视越夸张）
- 每步深度：`.g-item { --step: 480px }`（值越大画作之间纵深感越强）
- 墙距：`renderGallery()` 里 `--x-offset: 32vw`
- 画作朝向：`.g-item` `rotateY(... × 12deg)` 这个 12 度
- 闪光呼吸：`@keyframes g-active-glow` 的两个 box-shadow 值
- 过渡时长：`.g-item { transition: ... 1.4s }` 决定"向后退"那一步的快慢
- 步数：4 对 8 幅写死在 `TOTAL_PAIRS = 4`，加新画作时同步改


---

## 九、画廊星 5/24 完成（v3 真画版）

> **⚠️ 5/27 推翻重做存档** —— 本节描述的透视隧道 + 真画填充 + 小王子彩蛋 + 跨页"睁眼"过场，整套机制已被新版替代。`assets/gallery/art-1.jpg ~ art-20.jpg` 仍保留并被新版复用；`prepare-gallery.js` 仍保留。`rose-planet.html` 中的 `.rp-eyelid-*` 睁眼过场代码也保留，但由于新版画廊星不再写 sessionStorage 的 wakeup 标记，过场不会再被触发；以后如果再需要从画廊跳玫瑰星，恢复 sessionStorage 写入即可激活。新方案见 §十二。

**改动概览**：从 v2 的占位渐变 → 真画作图 + 闪烁星点 + 漂浮 + 小王子彩蛋

### 9.1 真画填充
- 编写 `prepare-gallery.js`：把 `assets/gallery-raw/` 下 20 张哈希命名图按文件名排序，
  压缩为长边 1400px 的 JPEG（mozjpeg quality 86），输出 `art-1.jpg ~ art-20.jpg` 到 `assets/gallery/`
- 修改 `gallery.js`：占位文字（标题/作者）和焦点态 meta 全隐藏（用户先看图片填充效果）
- 当前用户不需要标题/作者，但 GALLERY_DATA 里的元数据仍保留，方便以后想加回

### 9.2 闪烁星点（gallery.css + gallery.js renderStars()）
- 80 颗细星（56% tiny + 31% small + 13% medium）
- 85% 散在画面上半（y 2~62vh），15% 在下半空隙
- 30% 暖白色，70% 冷白；5 颗 flare 带十字光芒
- 自动避开右上角"消失光点"半径 8vw 的圈
- 每颗 duration 2.4~6.5s + delay 0~5s 错峰，不同步闪

### 9.3 画作漂浮（gallery.css .g-frame animation）
- **关键技巧**：动画放在 `.g-frame` 而不是 `.g-item`，避免与 `.g-item` 自身的
  `translate(-50%) translateZ() rotate()` 冲突
- 6 套 keyframes（g-float-a ~ f），位移 ±5~14px、旋转 ±0.6°~1.2°
- JS 给每幅画随机分配一套，duration `7s + depth*2 + 随机(0~2)` —— 远档画飘得更慢
- delay 是 -8~0s 随机负值，加载时立即处于不同相位
- 焦点态 `.g-item.g-focused .g-frame { animation: none }` —— 飞到中心后停住

### 9.4 小王子彩蛋（gallery.js LITTLE_PRINCE_ID = 'art-1'）

**位置**：`cxVw=52, cyVh=42, depth=1.0, width=11vw, angle=-3°`（屏幕**正中略偏上**，中等尺寸轻度模糊，藏深但能找到）

**触发流程**（共 ~7.6s）：

| 时刻 | 事件 |
|---|---|
| 0.0s | 画飞到中央（焦点态） |
| 0.8s | 黑屏开始缓缓加深（1.6s 缓入，cubic-bezier(0.55, 0, 0.6, 1)）|
| 2.2s | 台词逐字浮现：「我等了你很久，你终于找到我了」（每字 260ms × 13 字） |
| 5.6s | 整句完成清晰 |
| 6.6s | 停留 1s 后整体淡出（1.0s）|
| 7.6s | 跳转 rose-planet.html，写入 sessionStorage['rose-planet:wakeup']='1' |

**跨页协作**：玫瑰星侧加了"睁眼"过场（rose-planet.html `<head>` inline 脚本检测 wakeup 标记，给 `<html>` 加 `.rp-wakeup` 类）：
- 上下两条黑眼睑（`.rp-eyelid-top` / `.rp-eyelid-bottom` 默认 display:none）
- 启动时立即覆盖屏幕，2.6s 内向上下滑出（动画 `rp-wakeup-top` / `rp-wakeup-bottom`）
- 同时整页 `body` 跑 `rp-wakeup-focus`：blur 8px→0、scale 1.05→1、brightness 0.7→1（瞳孔聚焦感）
- inline 脚本在 head 里，DOM 解析早期就生效 —— **不会先看到玫瑰星画面再被遮住**
- 用过 wakeup 标记后立即 removeItem，刷新页面不会再触发

### 9.5 调彩蛋时改了什么
- 试过 art-1 在屏幕中央最大那幅（22vw, depth=0）→ 太显眼
- 试过左上角 8vw, depth=2.2 → 太隐蔽，连用户自己都找不到
- **当前 (52, 42, 1.0, 11vw)** 是甜蜜点：耐心看几秒能找到，不是第一眼就发现

### 9.6 文件版本号
- gallery.html: gallery.css?v=19, gallery.js?v=30
- rose-planet.html: rose-planet.css?v=2

---

## 十、梦星（dream.html）— 5/24 开始，进行中

**主题**：意识流碎片 / 黑白 / 极简压抑（参考 Maya Deren、David Lynch、Bill Viola）
**入口**：mini-1 土星（替换原 about.html）
**视觉风格纪律**：
- 纯黑或近黑（`#000` / `#0a0a0c`），完全无暖色
- 衬线字体 + 大量留白
- 所有动效极慢（4s+）、ease 偏柔，无 spring/bounce
- 无任何按钮（除了半透明的关闭×）
- 入场至少 3s 渐显，离开整页缓慢黑屏
- 无 BGM，视频静音

### 10.1 已完成
- ✅ 用户生成 3 段 8s 黑白意识流视频，放在 `assets/dream/dream-1.mp4` `dream-2.mp4` `dream-3.mp4`
- ✅ 用户用 `dream-preview.html`（项目根目录）预览过素材
- ✅ 写好 ffmpeg 合成脚本 `build-dream.js`：
  - 时间轴（共 42s）：题字 DREAM(3s) → 黑场(2s) → 段①(8s 黑白颗粒淡入淡出) → 字幕"我又回到了那里"(3s) → 段②(8s) → 字幕"眼睛 手 破碎的脸 都是我"(3s) → 段③(8s) → 字幕"醒来之前 我数到了三百"(3s) → 落款"— 梦星 · Dream —"(4s)
  - filter_complex：每段视频 `hue=s=0` 强制黑白 + `eq=contrast=1.18:brightness=-0.05` + `noise=alls=10:allf=t` 时域颗粒 + `fade in/out 1.5s`
  - 字体优先用系统宋体（`C:/Windows/Fonts/STSONG.TTF` 等）
  - 输出 `assets/dream/dream-final.mp4`，1280x720 30fps，libx264 crf 20

### 10.2 ⚠️ 阻塞点：ffmpeg 下载

**问题历史**：
1. 第一次下载 gyan.dev essentials zip（100MB）—— 下载完了但被 IDE 工具调用超时打断在解压前
2. 第二次解压时报"找不到中央目录结尾记录"—— zip 已损坏
3. 重新下时 IDE 又超时，留下了一个 34MB 的部分文件
4. 5/25 早上检查：`tools/ffmpeg.zip` 是 34MB 的损坏残骸（用户拒绝了我的清理命令，可能想自己处理）

**下一步两条路**：
- **A. 用户用浏览器自己下**（推荐）：
  打开 `https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip`
  下载完解压，把 `bin/ffmpeg.exe` 复制到项目的 `tools/ffmpeg.exe`
  然后 `node build-dream.js` 一键合成
- **B. 改用剪映剪**：
  按 §10.1 的时间轴在剪映里手动拖时间轴 —— 视频(8s) + 黑场(2s) + 字幕轨 + 黑白滤镜（强度 60%）+ 颗粒滤镜（强度 30%）

### 10.3 视频片合成完成后的下一步

合成出 `dream-final.mp4` 之后，开始做 dream.html 页面：

**方向 A 单视频呼吸圆**（推荐做法，与用户已讨论过）：
- 纯黑屏 + 中央 30vw 黑色羽化圆，里面循环播 `dream-final.mp4`
- 圆缓慢一吸一呼（8s/周期）
- 鼠标移动：光标变小变暗（"在这里你的存在被吞没"）
- 按任意键 / 点击：屏幕中央随机浮一句意识流台词（4s 渐入 + 6s 停留 + 4s 渐出）
  - 候选台词：
    - "我好像在哪里见过这个画面"
    - "这不是我想做的梦"
    - "时间在这里没有刻度"
    - "醒来之前 我数到了三百"
    - "记不起来了 但我记得这种感觉"
- 离开：左上角极小的 ×（hover 才清晰）→ 渐黑回主页

**还可以加的图片素材**（用户手里已有，可放到 dream-still 目录作为视频片之间的静帧）：
- 碎片化（红泪 + "All that is left is fragmented"）
- 黑白树木水中倒影
- 眼睛 + 梯子 + 小女孩

### 10.4 提示词积累

为了用户后续生成更多素材，已经给过的体系：
- **视频提示词模板**：5 段式 [镜头] + [画面] + [氛围] + [光线] + [节奏]
  - 关键词：black and white, 16mm grain, almost no motion, frozen time, monochrome, no people
- **图片提示词 6 套**（已发给用户）：抽象黑暗形态 / 身体碎片 / 空荡房间 / 水面 / 几何重复 / 记忆故障
- 万能强化词：`shot on expired Tri-X 400, push-processed to ISO 1600`


---

## 十一、日记星 · 左右双拼方案（5/26 接通）

> **⚠️ 5/27 推翻重启存档** —— 5/27 用户反馈"什么都没看到"。复盘原因：原视频 `diary-bg.mp4` 是 1280×720 横屏画布，竖屏内容只占中间 360px 宽（左右各有 460px 黑边），双拼方案放两路视频拼接后实际是"黑边×内容×黑边×内容×黑边"，根本不解决黑边问题。本节存档作为踩坑参考。新方案见 §十三（先把视频用 ffmpeg 裁成真正的竖屏 360×720）。

**主题**：30 颗藏在等高线星谷里的隐形热点 —— 写过日记的星会亮起暖金四角星，构成一张专属于"被书写过"的私人星图。
**入口**：暂未挂入主页 4 颗小星（保留 hobbies 给画廊星，contact/about 占位仍在）。`diary.html` 单独可访问 `/diary.html`，后续考虑在主页找一个新的小星挂载点。

### 11.1 为什么要左右双拼

素材 `assets/dream/diary-bg.mp4`（5.79 MB，慢速等高线流体星谷）原片是**竖屏**。在常见 16:9 / 21:9 宽屏窗口下：

- 单视频 `object-fit: cover` → 上下被裁掉巨大一块，中央稀疏，四周空荡
- 单视频 `object-fit: contain` → 左右两条死黑边，画面只剩中间一条窄竖

**双拼的核心思路**：把素材摆两次，左半屏正常 + 右半屏水平镜像。两半的"靠近中线那一侧"刚好都是原片的同一边，于是等高线自然在中线对称衔接，像一张被对折画在两页上的星图。整体视觉横向充满，竖向也完整，密度还翻倍。

### 11.2 实现要点

**HTML 结构**（`diary.html`）：

```html
<div class="ds-sky" id="ds-sky">
  <video class="ds-video-bg ds-video-left"  id="ds-video-left"
         src="assets/dream/diary-bg.mp4" autoplay loop muted playsinline></video>
  <video class="ds-video-bg ds-video-right" id="ds-video-right"
         src="assets/dream/diary-bg.mp4" autoplay loop muted playsinline></video>
  <div class="ds-drift" id="ds-drift">
    <div class="ds-main-stars" id="ds-main-stars"></div>
  </div>
</div>
```

**CSS 关键**（`diary.css`）：

```css
.ds-video-bg {
  position: absolute; top: 0;
  width: 50vw; height: 100vh;
  object-fit: cover;          /* 关键：cover 让半屏被画面完全填满，不留黑边 */
  filter: grayscale(1) contrast(1.15) brightness(0.95);
  opacity: 0.92;
  background: #03040a;        /* 极端比例兜底色 */
}
.ds-video-left  { left: 0;     object-position: right center; }
.ds-video-right { left: 50vw;  object-position: right center; transform: scaleX(-1); }
```

要点解释：
- 两片都用 `object-position: right center`：左片让画面"右边缘"对到中线；右片 `scaleX(-1)` 之后，原片右边缘在视觉上同样落到中线侧 —— 于是两半在屏幕正中线对称无缝衔接。
- **必须用 `cover` 而不是 `contain`**：竖屏素材在 50vw 半屏宽度下，contain 会上下大量留黑（截图就是这种 fail 状态），cover 会把画面填满，竖向多出的部分上下小幅裁切 —— 抽象等高线裁切肉眼无感。
- `background: #03040a` 是极端窗口比例下的兜底色，和 `body` 同色，看不出。
- 不再用 `mix-blend-mode: screen`（旧版残留），那个在某些 GPU 层叠环境下会直接整片渲染成黑屏。

**JS 关键**（`diary.js` 启动段）：

```js
const vL = document.getElementById('ds-video-left');
const vR = document.getElementById('ds-video-right');
vL.playbackRate = 0.4;        // 0.4× 慢放，把 8s 素材延展到 20s 的流沙节奏
vR.playbackRate = 0.4;

// 同步：两路解码器开机有时差，loop 边界也有微小漂移，需要兜底拉齐
function syncVideos() {
  if (Math.abs(vR.currentTime - vL.currentTime) > 0.08)
    vR.currentTime = vL.currentTime;
}
[ 'loadedmetadata', 'seeked' ].forEach(ev => {
  vL.addEventListener(ev, syncVideos);
  vR.addEventListener(ev, syncVideos);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncVideos(); });
setInterval(syncVideos, 4000);  // 4s 巡检一次，兜底防漂

// autoplay 拦截兜底：首次 click/touch 唤起播放
const tryPlay = () => { vL.play().catch(()=>{}); vR.play().catch(()=>{}); syncVideos(); };
tryPlay();
document.addEventListener('click',      tryPlay);
document.addEventListener('touchstart', tryPlay);
```

去掉了旧版的 crossfade 双轨调度（A 卡 / B 卡 错半周期 + opacity 渐变 + 末尾 seek 回 0）。原因：双拼方案下两片始终等比并排显示，不需要 opacity 切换；用浏览器原生 `loop` 即可，避免 seek 抖动。

### 11.3 踩坑记录

1. **HTML 已切，但 CSS/JS 没跟上**（本轮病根）
   `diary.html` 早就把 `<video>` 改成了 `id="ds-video-left/right"` 和 `class="ds-video-left/right"`，但：
   - `diary.css` 里的具体定位规则还是 `.ds-video-a` / `.ds-video-b`（旧 crossfade 双轨），没有任何针对 left/right 的样式 → 两个视频默认都吃 `.ds-video-bg` 的 `width:100vw; height:100vh`，**完全重叠在全屏**，根本看不出双拼。
   - `diary.js` 里 `getElementById('ds-video-a')` 返回 `null`，整段播放/同步逻辑被 `if (vA && vB)` 静默跳过 → 没有 0.4× 慢放、没有 autoplay 兜底、没有任何调度。

   **教训**：以后改 HTML 选择器命名时，务必同步改 CSS / JS 的引用，三方任何一方落下都会导致整段功能"看上去存在、其实静默死亡"。

2. **不要再用 `mix-blend-mode: screen`**
   旧版试过让两路视频用 screen 叠加，但在 Windows / 某些集成显卡环境下会直接渲染成全黑屏（之前梦星视频也踩过同样的坑）。**结论：背景视频的 filter 用 `grayscale + contrast + brightness` 就够，混合模式留给真正需要"光相加"的场景**。

3. **竖屏素材在半屏宽度下，必须用 `cover` 不能用 `contain`**
   第一版图省事用了 `object-fit: contain` —— 结果两片只在各自半屏中央窄窄一条占着，上下大片黑、中间也大片黑（用户实拍截图佐证）。改 `cover` 之后两片各自在 50vw × 100vh 区域完全填满，竖向多出的部分上下小幅裁切 —— 抽象等高线裁切肉眼无感。
   **判定法则**：背景视频要"占满"屏幕区域 → 一律 `cover`；只有当视频内容是"一个不能裁的主体"（人物正面、文字、构图严格的画面）时才考虑 `contain`。

4. **`object-position` 的方向一开始反过了**
   双拼的中线对称要求："左片画面靠右、右片画面靠左"。但右片做了 `scaleX(-1)` 之后坐标会被翻转 —— 此时**两片的 `object-position` 写法实际上是一致的**（都写 `right center`）：左片直接生效贴右；右片镜像后原片右边缘视觉上落到了左侧（即中线侧）。
   第一版以为两片要写"反"的方向，结果两片都贴向各自外侧，中间空一大块。**结论：双拼镜像方案下，两片 `object-position` 写一样的 `right center` 就对了**。

### 11.4 可调参数（一眼看完）

| 想调什么 | 改哪里 | 默认值 |
|---|---|---|
| 慢放速度 | `diary.js` 中 `vL/vR.playbackRate` | `0.4` （0.3 更梦境，0.6 更清醒）|
| 视频偏冷 / 偏暖 | `.ds-video-bg { filter: ... }` 里的 `brightness/contrast` | `contrast(1.15) brightness(0.95)`|
| 整体半透 | `.ds-video-bg { opacity }` | `0.92` |
| 中线缝感强弱 | `.ds-video-left/right` 的 `object-position` | `right center` |
| 同步漂移阈值 | `syncVideos()` 里 `0.08`（秒） | `0.08`|
| 巡检频率 | `setInterval(syncVideos, 4000)` | `4000ms`|
| 主星热点数量 | `diary.js` 顶部 `MAIN_COUNT = 30` + `EXACT_STARS` 数组长度需对齐 | `30` |

### 11.5 文件版本号

- `diary.html`：`diary.css?v=15`、`diary.js?v=12`（5/26 21:25 二次 bump，配 cover 修复）
- 调试快捷键：`Shift + R` 清空所有日记（仅本机 localStorage）

### 11.6 下一步候选

- [ ] 找一颗主页小星挂"日记星"入口（候选：让 `mini-2 木星` 兼任 → 但这会挤占"我的项目"）；或者在主页底部加一行"更多星球"小入口
- [ ] 中线极轻度的暖金垂直竖光带（衬合两半"对称"成立时的中轴），目前是纯黑过渡
- [ ] 主星热点 hover 时，附近 2~3 颗等高线"画里的星"也跟着轻微亮一下（呼应感）
- [ ] 写过的日记积累到一定数量后，30 颗连成隐藏星座线（非常细的金线）


---

## 十二、画廊星 v4 · 眼睛 + 手电筒探索版（5/27 重做完成）

**主题**：黑暗中央两只大白眼盯着观众，鼠标变成一束柔和的白光，画作散落在屏幕各处的黑暗里，要用"目光"耐心凝视才会浮现。完全推翻 v2/v3 的透视隧道方案。

**入口**：保持 `mini-3 月狐 → gallery.html` 不变。

### 12.1 视觉构成（从底到顶）

1. 纯黑全屏 `#000`
2. **画作散布层 `.g-scatter`**：12 张画整屏散落，默认 `opacity: 0` 完全隐藏
3. **手电筒光圈 `.g-flashlight`**：跟随鼠标的柔和白光晕（`mix-blend-mode: screen`，中心暖白 0.28 → 边缘透明）
4. **中央双眼 `.g-eyes`**：两只白圆 + 黑眼珠（眼白 14vw / max 200px，眼珠 46%），眼珠在白圆内追随鼠标，永远盯着观众
5. 左上"回到星空"按钮（沿用 `g-back`）

### 12.2 核心交互

**鼠标 = 手电筒**：
- 半径 `R_MIN=35px ~ R_MAX=80px`
- 鼠标速度（指数平滑）越大光圈越小（鼠标快移时只剩一颗豆大的光点）
- 鼠标静止 → 光圈缓慢长大到 80px

**画的"凝视进度" gaze（0~1）**，每帧：
- 距离 `d < currentR + sizePx*0.2` → `gaze += dt/FILL_TIME_MS`
- 否则 → `gaze -= dt/FADE_TIME_MS`
- `FILL_TIME_MS = 2000`（凝视 2 秒才完全清晰）
- `FADE_TIME_MS = 350`（一移开 0.35s 立刻淡回黑暗）
- **可见度曲线 ease-out**：`visible = 1 - (1 - gaze)^2.2` —— 前 1 秒就能看到 ~78%，后 1 秒慢慢"晕"出最后那 20%，避免最后一刻"啪"地变清楚

**点击锁定**：
- 点击已显形的画 → `.g-scatter.locked` + `.g-eyes.locked` + `.g-flashlight.hidden`
- 被点的 `.g-art-active` 放大 `scale(1.7)` + `brightness(1.45) drop-shadow(暖金光晕)`
- 其它画 `opacity: 0` 隐藏，环上漂浮动画 paused
- 眼珠每帧重算转向 lockedTarget 中心
- 点空白 / `Esc` / 再次点击同一张 → 解锁

### 12.3 画作布局（`layoutPaintings()`）

12 张画整屏散布，三层约束：
1. 完整在屏内（左右上下都留 12px 安全区）
2. 避开中央眼睛区：到屏幕中心距离 ≥ `EYE_AVOID_R(180px) + sizePx*0.6`
3. 互不重叠：与已放置画的中心距 ≥ 双方半径之和 + `ART_MIN_GAP_PX(30px)`

每张画最多试 80 次找位置，找不到则兜底（仅保不出屏）。
画作尺寸 9~13vw 随机，硬夹紧 `[80, 160]px`。
窗口 resize → debounce 250ms 重排（同时若处于 locked 态会自动 unlock）。

### 12.4 漂浮（保留之前版本）

每张画结构：`.g-art > .g-art-floater > <img>`。`.g-art-floater` 跑随机一套 `g-float-a ~ f`（6 套不同 translate + scale keyframe），周期 6~10s，起始相位 -5~0s 随机。
`.g-art-floater` 还套了径向遮罩 mask-image，让圆形画的边缘羽化到黑底里：
```
radial-gradient(circle at 50% 50%,
  black 0% → black 55% → black 0.7 80% → transparent 100%)
```

### 12.5 当前用的 12 张画

`art-1, 3, 4, 7, 8, 10, 12, 13, 15, 17, 18, 19`（间隔取，避免相邻撞色）。

### 12.6 文件版本号

- `gallery.html`：`gallery.css?v=9`、`gallery.js?v=10`
- 旧版 v3 留下的 `assets/gallery/art-1.jpg ~ art-20.jpg` 完整保留并被新版复用
- 旧版 `prepare-gallery.js`（图片压缩脚本）保留
- 旧版 `rose-planet.html` 中的 `.rp-eyelid-*` 睁眼过场代码保留 —— 由于新版画廊星不再写 sessionStorage `rose-planet:wakeup`，过场不会被触发；以后想恢复随时可激活

### 12.7 可调旋钮（`gallery.js` 顶部）

```js
const FILL_TIME_MS    = 2000;   // 凝视累满需要的时长
const FADE_TIME_MS    = 350;    // 离开后淡出时长
const FLASH_R_MIN     = 35;     // 鼠标快时光圈最小半径
const FLASH_R_MAX     = 80;     // 鼠标慢/不动时最大半径
const SPEED_TO_SMALL  = 1.2;    // 鼠标"快"的阈值
const EYE_AVOID_R     = 180;    // 中央眼睛避让半径
const ART_MIN_GAP_PX  = 30;     // 画与画最小间距
```


---

## 十三、日记星 · 重启（5/27 进行中）

**起因**：用户 5/27 打开旧版 `diary.html` 反馈"什么都没看到"。复盘 §十一 旧版双拼方案 —— 视频文件本身是 1280×720 横屏画布、竖屏内容只占中间 360px 宽（左右各 460px 黑边），双拼也无法消黑边。

**新设定（用户已确认）**：完全推翻旧的"30 颗固定隐形热点"机制，改为**完全自由 · 屏幕任意位置点击落星 · 星图自己生长**。

### 13.1 当前进度（5/27 22:20 收工时）

✅ **已完成**：
1. 清掉旧版 `diary.html / diary.css / diary.js`，重写为最小骨架（黑底 + 单视频 cover 铺满 + 返回按钮 + 0.4× 慢放 + autoplay 兜底）
2. 探明黑边来源：原视频 1280×720 横屏画布
3. 安装 ffmpeg：`winget install ffmpeg` 一键完成（`Gyan.FFmpeg 8.1.1 full_build`，已加 PATH）
   - winget 安装路径：`C:\Users\linlijiang\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-8.1.1-full_build\bin\ffmpeg.exe`
   - 注意：当前 shell（PowerShell 已开的窗口、本工具的子进程）需要重启才能用 PATH 里的 `ffmpeg`，未重启时用绝对路径调用
4. 用 cropdetect 自动测出原视频中间内容范围：`crop=360:720:460:0`
5. ffmpeg 裁出新视频 `assets/dream/diary-bg-vertical.mp4`（4.45MB，360×720 真竖屏，无黑边）
6. `diary.html` 切换到新视频，CSS object-fit cover 完美铺满全屏
7. 用户确认效果"完美"

⏸️ **未做**：核心交互（自由落星 + 写日记 + 星图持久化）一行都还没写。

### 13.2 当前文件结构

```
diary.html         ← 最小骨架：<video> + 返回按钮
diary.css?v=200    ← 黑底 + 视频 cover 铺满 + 黑白滤镜 grayscale(1) contrast(1.15) brightness(0.95)
diary.js?v=200     ← 0.4× 慢放 + autoplay 兜底
assets/dream/
  ├── diary-bg.mp4              ← 原文件，1280×720 横屏带黑边，5.79MB（保留作备份）
  └── diary-bg-vertical.mp4     ← ffmpeg 裁好的新文件，360×720 真竖屏，4.45MB（当前在用）
```

### 13.3 ffmpeg 复用指令（明天/以后再裁视频时直接抄）

```powershell
# 1) 测内容边界（采样 6 秒，cropdetect 阈值 24）
ffmpeg -hide_banner -ss 1 -t 6 -i input.mp4 -vf "cropdetect=24:2:0" -f null NUL 2>&1 | findstr "crop="

# 2) 按上面给出的 crop=W:H:X:Y 真正裁剪
ffmpeg -y -i input.mp4 -vf "crop=360:720:460:0" -c:v libx264 -crf 20 -preset medium -an output.mp4
```

### 13.4 明天的下一步（**用户开工第一句话直接照这个走**）

> 「读 §十三，背景视频已 OK；现在开始做核心交互 —— 用户在 `diary.html` 任意位置点击 → 落下一颗暖金小星 + 弹出日记本写文字 → 文字保存到 localStorage → 这颗星永久亮起在该位置。多次点击不同位置 → 星图自己生长。需要一起讨论的：星的视觉（小芒/纯点/带光晕？）、日记本面板（沿用旧版的毛玻璃浮层还是新做？）、`localStorage` 存储结构（`diary.<id>` ? 还是一个 JSON 数组？）、清空快捷键（沿用 `Shift+R`？）。」

### 13.5 顺便记一下：梦星可以解锁了

§10.2 梦星卡在 ffmpeg —— 现在 ffmpeg 已可用，明天若日记星告一段落，可以**先用 PATH 重启过的 shell** 跑：
```powershell
cd c:\Users\linlijiang\CodeBuddy\20260521175222
node build-dream.js
```
应能直接合成 `assets/dream/dream-final.mp4`（详见 §十.1 的时间轴）。





---

## 十四、5/28 进度（共鸣星 v0.1 阶段 0 完成 + 日记星收尾 + 画廊星拉灯入场）

**最后更新**：2026-05-28 18:27（下班存档）

### 1. 日记星 v530 已定稿 ✨

**最终形态**：流星许愿 + 自生星持久化

- **流星**：右上→左下经典轨迹，飞行 12~15s（佛系），间隔 15~40s 随机；判定圈 110px（鼠标靠近就能接），未接住时整屏暖白闪 180ms
- **接住流星** → 凝结临时白星 → 弹全屏写作框 → 关闭即保存到 `localStorage`（key: `diary_stars_v2`）+ 临时星淡出 + **在屏幕上方九宫格"中上格"（X 37.3%~62.7%、Y 4%~29.3%）随机点亮一颗暖金色"自生星"**
- **自生星**：6px 圆形径向渐变 + 双层 box-shadow 暖色光晕（参考流星头同款配方），每颗独立闪烁周期 3~6s，鼠标悬停变大变亮
- **点击自生星** → 重新打开日记可继续编辑
- **空内容关闭**不保存、不生成自生星
- **视频背景**：`assets/dream/dream-bg.mp4`（17.2MB，16:9 完美版），0.5x 慢放（16s 一循环），下半部分用 CSS 渐变蒙版（35% 透明 → 88% 黑）压暗，让线条沉到暗处突出星空

**关键文件**：
- `diary.html`（v=530）
- `diary.css`（v=530）
- `diary.js`（v=530）

**localStorage 数据格式**（以后做"日记本回看"页时直接读这个）：
```js
{
  version: 2,
  stars: [
    { id, x, y, title, content, createdAt, updatedAt }
  ]
}
```

### 2. 画廊星拉灯入场 + 眨眼 已上线

- 进页面**全黑**，只有右上角一根 1px 极简白线 + 末端 14×18px 圆角白方框（极简开关），轻微摆动召唤
- 点击 → 整屏暖白闪 180ms（顶部辐射状）+ 拉绳下沉回弹动画 + 眼睛/画作/手电筒/返回按钮一起淡入
- **再次点击 = 关灯**（双向开关），关灯不闪、自动解锁锁定的画
- **眨眼**：左右眼同步，每 8~12 秒随机眨一次（180ms 一开一合），眼皮带圆角下沿（像真眼皮），关灯/后台不眨节省性能
- 之前生成的手绘麻绳图（`assets/gallery-ui/pull-cord.png` 1MB）**没用上**，可保留也可删，CSS 里的 `<img>` 引用已彻底改为代码绳

**关键文件**：
- `gallery.html`（CSS v=13、JS v=12）
- `gallery.css`（v=13，新增 `.g-pull` / `.g-pull__line` / `.g-pull__box` / `.g-flash` / `.g-lid` / `.is-lights-off` 等样式段）
- `gallery.js`（v=12，新增 `toggleLights()` / `scheduleBlink()` / `triggerBlink()`）

### 3. ⭐ 共鸣星 v0.1 阶段 0 完成（待视觉微调）

**已敲定的产品决策**：
- 主题：**共鸣星（Resonance）**——心动便会发光；星尘=能量，握拳积蓄、张开释放
- 摄像头画面：**不显示**（最魔法）
- 拒绝授权：提示 + "鼠标试玩"按钮兜底
- 视觉参考：小红书视频（蓝色像素粒子球 + 土星环 + 远景星点 + Cyber Heart 风），已让用户截 4 张图入档
- 默认形态：**球体 + 一条经典土星环**（半径 200px）
- 配色：冷蓝主调，按住时蓝→紫→红 HSL 渐变
- 粒子形状：**圆点**（不是方块）

**当前已实现的内容**（rs-stage 单 canvas 全靠 sprite 缓存）：
- 22500 颗粒子（核心 16000 + 土星环 6500 + 远景星点 200，已通过 sprite 缓存达成性能稳态）
- **关键性能技巧 — Sprite 缓存**：启动时预渲染 24 张不同情绪色（蓝→紫→红）的 32×32 发光小光斑 + 2 张远景星 sprite，每帧仅 `ctx.drawImage()`（比 `ctx.arc + fill` 快 3~5 倍）；这是从"卡顿"到"流畅"的根本转折点
- **混合模式**：`globalCompositeOperation = 'lighter'` 让粒子叠加自然发光（球心因密度变亮）
- **球体 SHELL_BIAS = 0.18**（粒子向中心集中，让球心更"实"）
- **土星环 RING_THICKNESS = 75**（带状云感）
- **鼠标交互**：
  - 悬浮 → 附近粒子被轻拉
  - 按住（1.5s 充满）→ 粒子聚拢到鼠标 + 颜色蓝→紫→红渐变（emotionT 0~1）
  - 松开 → 爆发性散开（releaseEcho）+ 颜色复位
- **常量旋钮**（在 `resonance.js` 顶部）：CORE_COUNT、RING_COUNT、RING_THICKNESS、CORE_SHELL_BIAS、PRESS_PULL_STRENGTH、RELEASE_KICK_SPEED 等都是单点可调
- **HTML 强制 nocache**：`resonance.html` 不直接引用 `resonance.js`，而是动态创建 `<script src="resonance.js?nocache=Date.now()">`，永远绕过浏览器/预览面板的 JS 缓存

**未完成 / 待下次**：

#### 视觉细节微调（用户要求："视觉效果还需要调"）
- 用户最喜欢的效果阶段：**v=100 的纯均匀星尘版**（中心因 lighter 自然发光，无任何亮星打断），下次以这个为基线再调
- 历次试错总结（避免回头）：
  - ❌ 粒子大（1.4~3.2px）+ 数量少（5000）= "撒盐感"
  - ❌ 大小两极分化（亮星 1.2~3.6 + 细雾 0.2~0.8）+ shadowBlur = 卡到不行
  - ❌ 双层叠加发光（亮星画 3 圈）= 视觉打断质感、用户不喜欢
  - ✅ 均匀小尺寸（0.35~1.15）+ 大量（22500）+ sprite 贴图 + lighter 叠加 = 当前最佳
- 用户没有明确指出"需要调什么"，下次见面**先问他具体不满意哪里**再动手；可能的方向：
  - 中心是不是再实心一点？（再降 SHELL_BIAS 到 0.12）
  - 土星环是不是再粗 / 再清晰一点？
  - 颜色是不是太单调？（加微量金色点缀？）
  - 想要"心跳呼吸"的整体节奏？

#### 阶段 1：摄像头手心追踪
- 计划用 **MediaPipe Hands**（约 3MB 模型）替代鼠标
- 申请摄像头权限 → 失败时显示"鼠标试玩"按钮兜底
- 用手心 (x, y) 替代 mouseX/mouseY 驱动现有粒子逻辑

#### 阶段 2：识别 5 种简单手势
- 张开手 → 粒子被推开（散成漩涡）
- 握拳 → 粒子向手心聚拢（同时颜色蓄能渐变）
- 食指点 → 在指向位置画"星尘轨迹"
- 比心 → 粒子重组成 ❤ 形状，颜色冷蓝→玫红
- 双手张开 → 粒子在双手之间形成桥梁

#### 主页入口
- 还没在 `index.html` 加共鸣星的入口（之前的 4 颗小星球分别是 about/projects/gallery/diary，**第 5 颗共鸣星需要新增一个图标**或挑一颗替换）
- 用户没说替换哪颗，下次一起决定

**关键文件**：
- `resonance.html`（CSS v=100，JS 用 nocache 时间戳）
- `resonance.css`（v=100）
- `resonance.js`（无版本号，动态加载）

### 4. 主页 3D 效果讨论（已搁置）

用户问过"主页能不能做 3D 缩放旋转"，我列了 4 个方案（鼠标视差 / 悬停微倾 / 真 3D 行星 / 整页可缩放），用户表示"太麻烦先不改"，**已搁置**。如果以后想做，最小成本是 A+B（鼠标视差 + 悬停微倾），完全保留现有 PNG 拼贴美感。

---

## 待办（按优先级）

1. **共鸣星视觉微调**（用户主动提出，下次第一件事）
2. **共鸣星阶段 1**：MediaPipe 摄像头接入
3. **共鸣星阶段 2**：5 种手势识别
4. **主页加共鸣星入口**（替换 / 新增第 5 颗小星球）
5. （远期）梦星 build-dream.js 跑通（ffmpeg 已就绪）
6. （远期）主页 A+B 视差 / 微倾效果

---


---

## 2026/5/30 — 整片宇宙正式收官

### 共鸣星
- 摄像头 + MediaPipe 手势识别全链路通了（解决了 NotReadableError 摄像头被占用问题，办法是禁用并重新启用摄像头驱动）
- 星尘亮度调到位（主体 2.20 / 远景 1.95）
- 形状切换响应窗口压到 30ms（极速档）、张开/握拳过渡 180ms（更跟手）

### 梦星 — 全套素材重做 + 引擎重构（v23 → v27）
**素材**：用可灵 Kling 重生了一整套，统一画风（黑底油画棒涂鸦+朱红+白线小女孩，灰雾段是铅笔素描）：
- dream-01-clock（怀表摆动 5s）
- dream-02-insomnia（小女孩失眠 5s）
- dream-03-multiply（多眼复制 4s，已剪掉嘴巴瑕疵）
- dream-04-scan（单眼监视 3.4s）
- dream-05-bridge（灰雾过渡呼吸 5s — 画风桥接专用）
- dream-06-leg（双腿打滑 5s）
- dream-07-crack（小女孩裂开 8s）
- dream-08-soul（灵魂被向上抽走 5s）
- dream-09-isolation（灰雾里坐着小女孩 8s）
- dream-10-zoomout（镜头拉远收尾 5s）
- 全部统一编码到 1280x720 H.264 Baseline，WebCodecs 100% 兼容

**引擎重构**（v25 三窗口播放器）：
- 抛弃旧的"5 阶段切片洗牌 = 50 切片随机重复"模型
- 改成"3 个叙事窗口"：① 前段 / ② 中段 / ③ 后段
- 视频分组：先入组（multiply / scan）从 ① 开始；后入组（leg/crack/soul/isolation/zoomout）② 才加入
- 钟表特殊：分慢/原速/快三档整段穿插到 ①②③，做节奏暗线
- 失眠特殊：整段固定在 ① 窗口第二位（playlist[1]）
- 灰雾过渡（05）特殊："画风桥接"——整段不切片，强制紧贴 09 前切片之前播放
- 同段视频【前→中→后】切片永远按时序出现（叙事推进），不同视频间在窗口内乱序（梦境碎片感）

**v27 收尾**：
- 关掉所有文字浮层（梦呓字幕/悬浮台词都注释了）
- 画面尺寸 32vw → 55vw（移动端 90vw）
- 播完一轮自动 3 秒淡黑 → 跳回主页（"梦醒"）

### BGM 系统（5/30 新增）
- 6 颗星球各自独立 BGM，统一控制器 gm.js
- ssets/audio/bgm-{home,rose,gallery,diary,resonance,dream}.mp3
- 首次进站需点击解锁（浏览器 autoplay 政策铁律），有右下角极小音符按钮（hover 才显现）
- 静音偏好持久化（localStorage）
- 跨页面切换音乐渐入（1.5s）渐出（0.6s）

**共鸣星专属"音乐听感引擎"**（gm-resonance.js v3）：
- 用 Web Audio API 在 BGM 播放过程中实时改变听感，不替换音乐
- 链路：audio → lowpass → lowshelf → panner → [dry / echo / reverb] → master
- 手势映射：
  - 握拳 → 低通频率（22000Hz → 600Hz，越握越闷）
  - 张开手 → 混响湿度（5% → 40%）
  - 手 X 位置 → 立体声左右
  - 手 Y 位置 → 主调上下偏移
  - 比 1（樱花）→ 延迟回声 0.45（叮叮当当）
  - 比 3（爱心）→ 低频提升 +6dB（温暖）
  - 粒子爆裂瞬间 → 混响爆发 0.45s
- v3 版彻底接管 BGM.init，避免和 bgm.js 的 race condition

### 其他优化
- bgm-home.mp3 从 13.95 MB 压缩到 5.23 MB（96kbps mono，听感几乎无损）

### 状态
**整套\"个人星球宇宙\"功能完工** ✅
