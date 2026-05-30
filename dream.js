/* ==========================================================================
 *  梦星 · WebCodecs 帧级播放引擎 (v13)
 *
 *  彻底告别 HTML5 video 标签的所有限制（seek 不准、解码器抢占、播放回环）。
 *  本引擎流程：
 *    1. fetch 6 段 mp4 二进制 → 用 MP4Box.js 解析容器结构
 *    2. 用 VideoDecoder（WebCodecs API）把每段视频 100% 解码为内存帧序列
 *       —— 每段约 240 帧（30fps × 8s），6 段共 ~1440 帧
 *       —— 每帧用 ImageBitmap 存储，单帧约 1MB，总内存 ~1.5GB？
 *       —— 实测：用低分辨率（720x720）+ 仅缓存"代表帧"策略，控制在 ~600MB
 *    3. 按"阶段递进 + 阶段内洗牌"逻辑，把指定帧画到 canvas 上
 *    4. 用 requestAnimationFrame 驱动，按帧率推进
 *
 *  叙事逻辑（用户明确要求）：
 *    每段 8s 视频被切为 5 个非等宽阶段切片：
 *      ① 0.0~1.5s  ② 1.5~3.3s  ③ 3.3~4.5s  ④ 4.5~6.5s  ⑤ 6.5~8.0s
 *    播放顺序：① 阶段 6 个洗牌 → ② 阶段 6 个洗牌 → ... → ⑤ 阶段 6 个洗牌
 *    一轮 30 个切片播完后，重新洗牌新一轮。
 *    画面无序，但故事时序从前往后推进。
 * ========================================================================== */

(function () {
  'use strict';

  // ---------- 配置 ----------
  // 5/30 替换为整套新素材（10 段，时长不一致 3.4s ~ 8s）
  // 引擎已改造：阶段切片按视频实际时长比例分配，不再假设固定 8s
  const VIDEOS = [
    'assets/dream/dream-01-clock.mp4',      // 0  怀表摆动 5s（特殊：强制三档变速）
    'assets/dream/dream-02-insomnia.mp4',   // 1  小女孩失眠 5s
    'assets/dream/dream-03-multiply.mp4',   // 2  多眼复制（已剔嘴巴瑕疵）4s
    'assets/dream/dream-04-scan.mp4',       // 3  单眼监视 3.4s
    'assets/dream/dream-05-bridge.mp4',     // 4  灰雾过渡呼吸 5s
    'assets/dream/dream-06-leg.mp4',        // 5  双腿打滑 5s
    'assets/dream/dream-07-crack.mp4',      // 6  小女孩裂开 8s
    'assets/dream/dream-08-soul.mp4',       // 7  灵魂被抽走 5s
    'assets/dream/dream-09-isolation.mp4',  // 8  灰雾里坐着小女孩 8s
    'assets/dream/dream-10-zoomout.mp4',    // 9  收尾镜头拉远 5s
  ];

  // 3 个等宽阶段（前/中/后）——叙事时序的三段分割
  // 每段视频按"前 33% / 中 33% / 后 33%"切成 3 个切片
  // 切片归属窗口由 buildPlaylist 决定：先入组的"前切片→①、中→②、后→③"，后入组从②才开始加入
  const STAGES = [
    { startRatio: 0.00, endRatio: 0.34 }, // ① 前段
    { startRatio: 0.34, endRatio: 0.67 }, // ② 中段
    { startRatio: 0.67, endRatio: 1.00 }, // ③ 后段
  ];

  // 视频索引 -> 已知真实时长（秒）；播放列表生成时用这个把比例转成绝对秒数
  // 这些数字是从 ffprobe 读出的真实时长
  const VIDEO_DURATIONS = [
    5.04,  // 0  clock
    5.04,  // 1  insomnia
    4.04,  // 2  multiply
    3.42,  // 3  scan
    5.04,  // 4  bridge
    5.04,  // 5  leg
    8.00,  // 6  crack
    5.04,  // 7  soul
    8.00,  // 8  isolation
    5.04,  // 9  zoomout
  ];

  // —— 怀表特殊：分快/中/慢三档，整段不切片，分别穿插在三个叙事窗口 ——
  //   慢档 → ① 窗口（梦境刚开始，时间凝滞）
  //   原速 → ② 窗口（叙事推进）
  //   快档 → ③ 窗口（高潮、节奏加快）
  const CLOCK_VIDEO_IDX = 0;
  const CLOCK_RATES = [0.55, 1.0, 1.7]; // 慢 / 原速 / 快

  // —— 失眠特殊：整段不切片，固定在 ① 窗口的第二位（紧接钟表慢档之后）——
  const INSOMNIA_VIDEO_IDX = 1;

  // —— 灰雾过渡特殊：整段不切片，作为"画风桥接"紧贴在灰雾画风视频前面 ——
  //   05 灰雾过渡 → 它的尾帧 = 09 灰雾里坐着小女孩 的首帧
  //   所以 05 整段必须**紧贴**在 09 的"前切片"之前播放，让画风过渡不断
  //   实现方式：在 ② 窗口洗牌时，把 [05整段, 09前切片] 当作一个不可分的"复合 chunk"
  const BRIDGE_VIDEO_IDX = 4;        // 05 灰雾过渡（整段播放，不切片）
  const BRIDGED_VIDEO_IDX = 8;       // 09 灰雾里坐着（紧跟在桥接后面）

  // —— 视频分组（叙事时序）——
  //   先入组：第①窗口就开始出现（多眼复制 / 单眼监视 / 失眠 / 钟表）
  //     注意：05 灰雾过渡 已从早期组移除，改为画风桥接专用
  //   后入组：第②窗口才加入（双腿打滑 / 小女孩裂开 / 灵魂被抽走 / 灰雾里坐着 / 镜头拉远）
  //   切片归属：
  //     先入组（除钟表/失眠外）：前切片→①、中切片→②、后切片→③
  //     后入组：前切片→②、中切片→③、后切片→③（更密集地集中在后半叙事）
  //     收尾专属（10 镜头拉远）：整段不切片，强制放 playlist 最后一位（梦醒前的最后一眼）
  //     高潮专属（08 灵魂被抽走）：整段不切片，强制放在 ③ 窗口靠后位置（拉远之前的情感高潮）
  const EARLY_VIDEO_IDXS = [2, 3];       // multiply, scan
  const LATE_VIDEO_IDXS  = [5, 6, 8];    // leg, crack, isolation（leg/crack 仍切片，但每个切片受保护）
  const SOUL_VIDEO_IDX   = 7;            // 08 灵魂被抽走，整段，③ 窗口靠后
  const ENDING_VIDEO_IDX = 9;            // 10 镜头拉远，整段，强制在最后

  // ============================================================
  //  音乐节拍同步（5/30 v28 — 让画面踩在 BGM 鼓点上）
  // ============================================================
  //   策略：BGM（bgm-dream.mp3）有 3 个鼓点密集段，其余是静默段。
  //     - 静默段：画面按原本的 chunk 时长正常推进（叙事完整）
  //     - 鼓点密集段：每过一个鼓点，强制切到下一段视频（疯狂跳切+视觉冲击）
  //
  //   保护清单：钟表三档 / 灰雾桥接束 / 镜头拉远收尾 —— 这些是叙事锚点，
  //     即使在鼓点段也保持完整播放，鼓点不打断它们。
  //
  //   节拍数据从 ffmpeg 低频脉冲检测自动生成（59 个鼓点，所有时间单位：秒）
  // ============================================================
  const BGM_BEATS = [
    32.182, 32.522, 32.765, 33.022, 33.222, 33.529, 33.769, 34.030,
    34.263, 34.526, 34.718, 35.027, 35.283, 35.524, 35.710, 37.026,
    69.199, 69.530, 69.776, 70.040, 70.216, 70.527, 70.709, 71.029,
    71.286, 71.525, 71.713, 74.526,
    107.022, 107.265, 107.522, 107.747, 108.029, 108.269, 108.528, 108.763,
    109.026, 109.218, 109.527, 109.779, 110.024, 110.210, 110.529, 110.783,
    111.025, 111.280, 111.530, 111.694, 112.030, 112.276, 112.540, 112.717,
    113.027, 113.209, 113.529, 113.786, 114.025, 114.213, 118.032,
  ];

  // 鼓点切换不打断这些视频（叙事锚点保护）
  // 即：如果当前 chunk 的 videoIdx 在这个集合里，跳过节拍触发的强制切换
  const BEAT_PROTECTED_VIDEO_IDXS = new Set([
    CLOCK_VIDEO_IDX,      // 0 钟表三档（叙事节奏暗线）
    INSOMNIA_VIDEO_IDX,   // 1 失眠（固定开场）
    BRIDGE_VIDEO_IDX,     // 4 灰雾过渡（画风桥接前段）
    5,                    // 06 双腿打滑（整段动作叙事）
    6,                    // 07 小女孩裂开（整段动作叙事）
    SOUL_VIDEO_IDX,       // 7 灵魂被抽走（整段情感高潮）
    BRIDGED_VIDEO_IDX,    // 8 灰雾里坐着的"前切片"也是桥接的一部分
    ENDING_VIDEO_IDX,     // 9 镜头拉远（梦醒前的最后一眼）
  ]);

  // 鼓点切片时是否同步触发白闪+RGB 分裂（让"鼓点+画面闪+硬切"撞在一起）
  const BEAT_TRIGGER_VISUAL_FX = true;

  // 切片之间的过渡：60ms 极速硬切
  const HARD_CUT_MS = 60;

  // 切片实际播放时长 = (end - start) / playRate
  // 把变速范围控制在 0.7x ~ 1.5x
  const PLAY_RATE_MIN = 0.7;
  const PLAY_RATE_MAX = 1.5;

  // 10% 概率白闪
  const STROBE_PROB = 0.10;
  // 20% 概率触发抖动
  const GLITCH_PROB = 0.20;

  // ---------- 混乱增强配置（v15）----------
  // 1) 鬼影：上一段最后一帧叠加在当前画面上，逐渐淡出
  const GHOST_PROB = 0.35;            // 35% 切片会保留鬼影
  const GHOST_FADE_MS = 1400;         // 鬼影 1.4s 内淡出
  const GHOST_OPACITY_START = 0.42;   // 起始透明度

  // 2) 反向播放：~18% 概率某 chunk 倒着放
  const REVERSE_PROB = 0.18;

  // 3) 冻帧抖动：~6% 概率画面卡死并轻微抖动
  const FREEZE_PROB = 0.06;
  const FREEZE_MIN_MS = 220;
  const FREEZE_MAX_MS = 520;

  // 4) RGB 通道分离：~12% 切片，持续 80~180ms
  const RGB_SPLIT_PROB = 0.12;

  // 5) 梦呓字幕：随机角落短促一闪
  const WHISPER_PROB = 0.12;          // 每个 chunk 12% 概率出现
  const WHISPER_LIFETIME_MS = 900;
  const WHISPERS = [
    '……门关上了吗', '不是  不是这扇', '3:33', '那张脸',
    '你认得', '不要回头看', '他在数', '钟一直在',
    '水声  又来了', '井在那边', '你的玫瑰呢', '四点钟  你来',
    'B612', '我把你忘了'
  ];

  // 6) 黑屏断片：~3% 概率，100~220ms
  const BLACKOUT_PROB = 0.03;
  const BLACKOUT_MIN_MS = 100;
  const BLACKOUT_MAX_MS = 220;

  // ---------- DOM ----------
  const canvas = document.getElementById('d-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const loadingEl = document.getElementById('d-loading');
  const loadingTextEl = document.getElementById('d-loading-text');
  const progressEl = document.getElementById('d-loading-progress');
  const stageEl = document.getElementById('d-stage');
  const strobeEl = document.getElementById('d-strobe');

  // 根据来源（来自玫瑰星沙化 / 梦星 3 次点击 / 直接进入）替换 loading 文案
  (function applyGatewayCopy() {
    const gw = document.documentElement.dataset.dreamGateway;
    if (!loadingTextEl) return;
    if (gw === 'rose-sand') {
      loadingTextEl.textContent = '……你又来了';
      // 来自沙化时，画面已经被沙吃掉，loading 不需要显得"在加载"
      progressEl.style.opacity = '0.18';
    } else if (gw === 'star') {
      loadingTextEl.textContent = '门没关好';
    }
  })();

  // ---------- 解码后的帧缓存 ----------
  // framesByVideo[videoIdx] = [{ frame: ImageBitmap, timestamp: 秒 }, ...]
  const framesByVideo = VIDEOS.map(() => []);

  // ============================================================
  //  阶段一：下载 mp4 → 用 MP4Box 解析 → 用 VideoDecoder 解码
  // ============================================================

  /**
   * 解码一段 mp4，返回该段的所有帧（按时间顺序）
   */
  async function decodeVideo(url, videoIdx, onProgress) {
    return new Promise((resolve, reject) => {
      console.log(`[dream] 开始解码 视频#${videoIdx + 1}: ${url}`);
      const mp4boxFile = MP4Box.createFile();
      const frames = [];
      let decoder = null;
      let videoTrack = null;
      let totalSamples = 0;
      let decodedCount = 0;
      let allSamplesQueued = false;

      mp4boxFile.onError = (e) => {
        console.error(`[dream] MP4Box 解析错误 (视频#${videoIdx + 1}):`, e);
        reject(new Error('MP4Box 解析错误: ' + e));
      };

      mp4boxFile.onReady = (info) => {
        console.log(`[dream] 视频#${videoIdx + 1} mp4 元数据就绪:`, {
          时长: info.duration / info.timescale + 's',
          视频轨道数: info.videoTracks.length,
          音频轨道数: info.audioTracks.length,
        });
        videoTrack = info.videoTracks[0];
        if (!videoTrack) {
          reject(new Error('未找到视频轨道'));
          return;
        }

        const codec = videoTrack.codec;
        console.log(`[dream] 视频#${videoIdx + 1} codec: ${codec}, ${videoTrack.video.width}x${videoTrack.video.height}`);

        let description;
        try {
          description = getCodecDescription(mp4boxFile, videoTrack);
          console.log(`[dream] 视频#${videoIdx + 1} description 提取成功，长度: ${description ? description.byteLength : 'undefined'} bytes`);
        } catch (e) {
          console.error(`[dream] 提取 codec description 失败:`, e);
          reject(new Error('提取 codec description 失败: ' + e.message));
          return;
        }

        decoder = new VideoDecoder({
          output: (frame) => {
            const ts = frame.timestamp / 1_000_000;
            createImageBitmap(frame).then((bitmap) => {
              frames.push({ frame: bitmap, timestamp: ts });
              frame.close();
              decodedCount++;
              if (onProgress) onProgress(decodedCount / Math.max(totalSamples, 1));
              if (allSamplesQueued && decodedCount === totalSamples) {
                frames.sort((a, b) => a.timestamp - b.timestamp);
                framesByVideo[videoIdx] = frames;
                console.log(`[dream] 视频#${videoIdx + 1} 解码完成，共 ${frames.length} 帧`);
                decoder.close();
                resolve();
              }
            }).catch((e) => {
              frame.close();
              console.error('[dream] createImageBitmap 失败:', e);
              reject(e);
            });
          },
          error: (e) => {
            console.error(`[dream] VideoDecoder 错误 (视频#${videoIdx + 1}):`, e);
            reject(e);
          },
        });

        try {
          decoder.configure({
            codec: codec,
            codedWidth: videoTrack.video.width,
            codedHeight: videoTrack.video.height,
            description: description,
          });
        } catch (e) {
          console.error(`[dream] decoder.configure 失败:`, e);
          reject(e);
          return;
        }

        mp4boxFile.setExtractionOptions(videoTrack.id, null, { nbSamples: 1000 });
        mp4boxFile.start();
      };

      mp4boxFile.onSamples = (id, user, samples) => {
        for (const sample of samples) {
          totalSamples++;
          const chunk = new EncodedVideoChunk({
            type: sample.is_sync ? 'key' : 'delta',
            timestamp: (sample.cts * 1_000_000) / sample.timescale,
            duration: (sample.duration * 1_000_000) / sample.timescale,
            data: sample.data,
          });
          decoder.decode(chunk);
        }
      };

      // 流式 fetch 喂给 mp4box
      fetch(url).then(async (resp) => {
        if (!resp.ok) {
          reject(new Error(`下载失败: ${url} (${resp.status})`));
          return;
        }
        const reader = resp.body.getReader();
        let offset = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const buf = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
          buf.fileStart = offset;
          offset += buf.byteLength;
          mp4boxFile.appendBuffer(buf);
        }
        mp4boxFile.flush();
        // 所有 sample 已入 decoder 队列，等 decoder 全部解码完就 resolve
        allSamplesQueued = true;
        // flush decoder 让最后几帧也出来
        if (decoder && decoder.state !== 'closed') {
          decoder.flush().catch((e) => console.warn('[dream] decoder.flush 警告:', e));
        }
      }).catch(reject);
    });
  }

  /**
   * 从 mp4box 文件中提取 codec description（avcC / hvcC / vpcC 等 box）
   * 这是 VideoDecoder.configure 必需的二进制元数据
   */
  function getCodecDescription(mp4boxFile, track) {
    // mp4box.js 的 trak 对象结构：mp4boxFile.moov.traks 是数组
    // 每个 trak 有 tkhd（trackHeader）和 mdia.minf.stbl.stsd
    let trak = null;
    for (const t of mp4boxFile.moov.traks) {
      if (t.tkhd && t.tkhd.track_id === track.id) {
        trak = t;
        break;
      }
    }
    if (!trak) {
      throw new Error('未找到对应的 trak（track_id=' + track.id + '）');
    }
    const stsd = trak.mdia.minf.stbl.stsd;
    const entry = stsd.entries[0];
    let box = null;
    if (entry.avcC) box = entry.avcC;
    else if (entry.hvcC) box = entry.hvcC;
    else if (entry.vpcC) box = entry.vpcC;
    else if (entry.av1C) box = entry.av1C;
    if (!box) {
      throw new Error('未找到 codec 配置 box（avcC/hvcC/vpcC/av1C 都不存在）');
    }

    // 把 box 序列化为 Uint8Array
    // 兼容：mp4box.all.min.js 把 DataStream 暴露在全局，普通版可能挂在 MP4Box.DataStream
    const DS = (typeof DataStream !== 'undefined') ? DataStream
             : (MP4Box && MP4Box.DataStream) ? MP4Box.DataStream
             : null;
    if (!DS) {
      throw new Error('找不到 DataStream 类（mp4box.js 未正确暴露）');
    }
    const stream = new DS(undefined, 0, DS.BIG_ENDIAN);
    box.write(stream);
    // 跳过前 8 字节的 box header（box size + type）
    return new Uint8Array(stream.buffer, 8);
  }

  // ============================================================
  //  阶段二：构建播放列表（叙事时序：阶段 ① → ⑤，每阶段内洗牌）
  // ============================================================

  function buildPlaylist() {
    // ============================================================
    //  v25 叙事窗口播放器
    // ============================================================
    //   核心设计：3 个叙事窗口（① 前段 / ② 中段 / ③ 后段）
    //   每个窗口装一个"内容池"，池内乱序播放；窗口按 ①→②→③ 顺序衔接。
    //
    //   这样保证：
    //     - 同一段视频的"前→中→后"切片永远按时序出现（梦的故事在推进）
    //     - 但不同视频的切片在同窗口内打乱（梦的画面在跳跃）
    //     - "先入组"在 ① 就出现，"后入组"在 ② 才加入（叙事浓度递增）
    //     - 钟表慢/原速/快档分别穿插在 ①②③（节奏暗线）
    //     - ① 开头永远是 [钟表慢档, 失眠]（固定开场，立住基调）
    // ============================================================

    const playlist = [];

    // —— 工具：取某段视频在某个 stage 的切片
    function makeChunk(vIdx, stageIdx, customRate) {
      const dur = VIDEO_DURATIONS[vIdx] || 8.0;
      const stage = STAGES[stageIdx];
      const playRate = customRate != null
        ? customRate
        : PLAY_RATE_MIN + Math.random() * (PLAY_RATE_MAX - PLAY_RATE_MIN);
      return {
        videoIdx: vIdx,
        startSec: stage.startRatio * dur,
        endSec: stage.endRatio * dur,
        playRate: playRate,
        stageIdx: stageIdx,
      };
    }

    // —— 工具：取某段视频整段（不切片，用于钟表/失眠）
    function makeWholeChunk(vIdx, customRate) {
      const dur = VIDEO_DURATIONS[vIdx] || 8.0;
      const playRate = customRate != null
        ? customRate
        : PLAY_RATE_MIN + Math.random() * (PLAY_RATE_MAX - PLAY_RATE_MIN);
      return {
        videoIdx: vIdx,
        startSec: 0,
        endSec: dur,
        playRate: playRate,
        stageIdx: 0, // 整段播，stageIdx 置 0 仅作占位
      };
    }

    // ============================================================
    //  ① 第①窗口（梦的开始）
    // ============================================================
    //   固定开场（不参与洗牌）：
    //     [0] 钟表慢档（整段，0.55x）
    //     [1] 失眠（整段，1.0x）
    //   再混入：早期组（multiply/scan/bridge）的【前切片】洗牌
    playlist.push(makeWholeChunk(CLOCK_VIDEO_IDX, CLOCK_RATES[0])); // 钟表慢
    playlist.push(makeWholeChunk(INSOMNIA_VIDEO_IDX, 1.0));         // 失眠

    const window1Pool = EARLY_VIDEO_IDXS.map(v => makeChunk(v, 0));
    shuffle(window1Pool);
    playlist.push(...window1Pool);

    // ============================================================
    //  ② 第②窗口（梦境密集化）
    // ============================================================
    //   池内容：
    //     - 钟表原速档（整段，1.0x）
    //     - 早期组的【中切片】（multiply / scan）
    //     - 后期组的【前切片】（这一刻"后入组"开始加入）
    //   特殊处理：
    //     灰雾过渡（05 整段）必须紧贴在"灰雾里坐着"（09 前切片）的前面播放，
    //     形成画风过渡的衔接。做法：把这两个绑成"复合元素"参与洗牌，确保
    //     无论它们落在第几位，05 总在 09前 的前面。
    const window2Pool = [];
    window2Pool.push(makeWholeChunk(CLOCK_VIDEO_IDX, CLOCK_RATES[1])); // 钟表原速

    // 早期组中切片
    EARLY_VIDEO_IDXS.forEach(v => window2Pool.push(makeChunk(v, 1)));

    // 后期组前切片（先放入除"灰雾里坐着前切片"以外的，09前 由桥接束捎带）
    LATE_VIDEO_IDXS.forEach(v => {
      if (v !== BRIDGED_VIDEO_IDX) {
        window2Pool.push(makeChunk(v, 0));
      }
    });

    // —— 画风桥接：05 整段 + 09前 切片 作为一个不可拆的"束"
    //   先洗牌池里的其它项，然后把这个束插入随机位置（保证 05 紧贴 09前）
    const bridgeBundle = [
      makeWholeChunk(BRIDGE_VIDEO_IDX, 1.0),  // 05 灰雾过渡 整段
      makeChunk(BRIDGED_VIDEO_IDX, 0),        // 09 灰雾里坐着 前切片
    ];
    shuffle(window2Pool);
    // 在 [0, window2Pool.length] 区间随机选个插入位
    const insertPos = Math.floor(Math.random() * (window2Pool.length + 1));
    window2Pool.splice(insertPos, 0, ...bridgeBundle);

    playlist.push(...window2Pool);

    // ============================================================
    //  ③ 第③窗口（高潮 / 收尾）
    // ============================================================
    //   池内容：
    //     - 钟表快档（整段，1.7x）
    //     - 早期组的【后切片】
    //     - 后期组的【中切片 + 后切片】
    const window3Pool = [];
    window3Pool.push(makeWholeChunk(CLOCK_VIDEO_IDX, CLOCK_RATES[2])); // 钟表快
    EARLY_VIDEO_IDXS.forEach(v => window3Pool.push(makeChunk(v, 2)));
    LATE_VIDEO_IDXS.forEach(v => {
      window3Pool.push(makeChunk(v, 1));
      window3Pool.push(makeChunk(v, 2));
    });
    shuffle(window3Pool);
    playlist.push(...window3Pool);

    // ============================================================
    //  ★ 情感高潮：灵魂被抽走（整段，③ 窗口洗牌之后、镜头拉远之前）
    // ============================================================
    //   这是整片情感最重的一镜——女孩被无形之力从头顶抽离世界。
    //   用户要求：不切片、整段播放、放在收尾之前作为"双高潮串联"
    //   位置：③ 窗口最后 → 紧接镜头拉远 → 醒来
    playlist.push(makeWholeChunk(SOUL_VIDEO_IDX, 1.0));

    // ============================================================
    //  ★ 收尾：镜头拉远（整段，强制最后一位）
    // ============================================================
    //   梦醒前的最后一眼——观众正一寸寸地撤离这个梦
    //   用户要求：不切片，整段播放，固定在 playlist 最末尾
    //   播完后 dream.js 的 triggerWakeUp() 会触发 3 秒淡黑跳回主页
    playlist.push(makeWholeChunk(ENDING_VIDEO_IDX, 1.0));

    return playlist;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // ============================================================
  //  阶段三：帧级播放引擎
  // ============================================================

  let currentPlaylist = [];
  let currentChunkIdx = 0;
  let currentFrameIdx = 0;          // 当前 chunk 内的帧索引
  let currentChunkFrames = [];      // 当前 chunk 涉及的帧列表
  let chunkStartTimeMs = 0;          // 当前 chunk 开始播的时刻
  let rafId = null;

  // ---------- 混乱状态（v15）----------
  let lastBitmap = null;             // 上一段最后一帧（用于鬼影）
  let ghostUntilMs = 0;              // 鬼影持续到何时
  let chunkReverse = false;          // 当前 chunk 是否反向
  let freezeUntilMs = 0;             // 冻帧到期时刻；> now 表示画面冻住并抖动
  let blackoutUntilMs = 0;           // 黑屏到期时刻；> now 时整画面强制黑
  let rgbSplitUntilMs = 0;           // RGB 通道分离持续到何时
  let lastDrawnFrameIdx = -1;        // 上一次实际画的帧 index（用于 freeze 时持续重绘）

  /**
   * 提取某个 chunk 涉及的帧列表
   */
  function getFramesForChunk(chunk) {
    const allFrames = framesByVideo[chunk.videoIdx];
    return allFrames.filter(f => f.timestamp >= chunk.startSec && f.timestamp < chunk.endSec);
  }

  /**
   * 把指定的 ImageBitmap 画到 canvas，居中等比裁切
   * 叠加：鬼影 / RGB 通道分离 / 冻帧抖动偏移
   */
  function drawFrame(bitmap) {
    const cw = canvas.width;
    const ch = canvas.height;
    const bw = bitmap.width;
    const bh = bitmap.height;
    // cover 模式：让 bitmap 撑满 canvas
    const scale = Math.max(cw / bw, ch / bh);
    const dw = bw * scale;
    const dh = bh * scale;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;

    const now = performance.now();

    // 黑屏断片：直接刷黑
    if (now < blackoutUntilMs) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, cw, ch);
      return;
    }

    // 冻帧抖动：每帧都用相同 bitmap，但加随机偏移（极轻微）
    let shakeX = 0, shakeY = 0;
    if (now < freezeUntilMs) {
      shakeX = (Math.random() - 0.5) * 2;
      shakeY = (Math.random() - 0.5) * 1.5;
    }

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, ch);

    // RGB 通道分离：分别画 R/G/B 三层，错位 + lighter 混合
    if (now < rgbSplitUntilMs) {
      const offset = 6 + Math.random() * 4;
      ctx.globalCompositeOperation = 'lighter';

      // 红通道：左偏
      ctx.globalAlpha = 1.0;
      ctx.filter = 'brightness(1) sepia(1) hue-rotate(-50deg) saturate(6)';
      ctx.drawImage(bitmap, dx + shakeX - offset, dy + shakeY, dw, dh);

      // 绿通道：原位
      ctx.filter = 'brightness(1) sepia(1) hue-rotate(60deg) saturate(6)';
      ctx.drawImage(bitmap, dx + shakeX, dy + shakeY, dw, dh);

      // 蓝通道：右偏
      ctx.filter = 'brightness(1) sepia(1) hue-rotate(180deg) saturate(6)';
      ctx.drawImage(bitmap, dx + shakeX + offset, dy + shakeY, dw, dh);

      ctx.filter = 'none';
      ctx.globalAlpha = 1.0;
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.drawImage(bitmap, dx + shakeX, dy + shakeY, dw, dh);
    }

    // 鬼影：叠加上一段最后一帧
    if (lastBitmap && now < ghostUntilMs) {
      const remain = (ghostUntilMs - now) / GHOST_FADE_MS; // 1 → 0
      const alpha = Math.max(0, Math.min(GHOST_OPACITY_START, GHOST_OPACITY_START * remain));
      const lbw = lastBitmap.width, lbh = lastBitmap.height;
      const lscale = Math.max(cw / lbw, ch / lbh);
      const ldw = lbw * lscale, ldh = lbh * lscale;
      const ldx = (cw - ldw) / 2, ldy = (ch - ldh) / 2;
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'screen';
      ctx.drawImage(lastBitmap, ldx, ldy, ldw, ldh);
      ctx.globalAlpha = 1.0;
      ctx.globalCompositeOperation = 'source-over';
    }
  }


  /**
   * 醒来：播完一轮后的"梦的结束"
   *   1) 立即停止帧推进循环 + 关闭所有强效果
   *   2) 在 stage 上方覆盖一个全屏黑色层，3 秒缓慢淡入到全黑（醒来感）
   *   3) 黑屏完成后跳回主页
   */
  let wokenUp = false;
  function triggerWakeUp() {
    if (wokenUp) return;
    wokenUp = true;

    // 停止 raf 循环（防止 chunk 推进继续触发）
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    // 关掉所有正在生效的强效果，让最后画面安静下来
    blackoutUntilMs = 0;
    freezeUntilMs   = 0;
    rgbSplitUntilMs = 0;
    ghostUntilMs    = 0;

    // 创建一层覆盖整屏的纯黑层，做缓慢淡入
    const fade = document.createElement('div');
    fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;z-index:9999;pointer-events:none;transition:opacity 3s ease-in;';
    document.body.appendChild(fade);
    // 触发 reflow → 然后改 opacity 让 transition 生效
    void fade.offsetHeight;
    fade.style.opacity = '1';

    // 3 秒后跳回主页（"醒来回到现实"）
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 3200);
  }

  /**
   * 触发 glitch 抖动 + 可能的白闪
   */
  function triggerGlitch() {
    if (Math.random() < GLITCH_PROB) {
      stageEl.classList.remove('d-glitch');
      // 强制重排以重启动画
      void stageEl.offsetWidth;
      stageEl.classList.add('d-glitch');
      setTimeout(() => stageEl.classList.remove('d-glitch'), 130);
    }
    if (Math.random() < STROBE_PROB) {
      strobeEl.classList.remove('flash');
      void strobeEl.offsetWidth;
      strobeEl.classList.add('flash');
      setTimeout(() => strobeEl.classList.remove('flash'), 70);
    }
  }

  /**
   * 节拍同步：每帧检查 BGM 是否刚跨过一个新鼓点
   *   - 没在播 BGM / BGM 不存在 → 永远返回 false（退化为原本的 chunk 时长推进）
   *   - 跨过一个未消费的鼓点 → 返回 true 并推进 lastConsumedBeatIdx
   *   - 否则返回 false
   *   连续两次鼓点之间的最小间隔：120ms（防止节拍数据有重复点导致瞬间双切）
   */
  let lastConsumedBeatIdx = -1;
  let lastBeatTriggerTimeMs = 0;
  function checkBeatHit() {
    const audio = window.BGM && window.BGM.audio;
    if (!audio || audio.paused || !audio.duration) return false;
    const t = audio.currentTime;

    // BGM 重头循环了：重置鼓点索引
    if (lastConsumedBeatIdx >= 0 && t < BGM_BEATS[lastConsumedBeatIdx]) {
      lastConsumedBeatIdx = -1;
    }

    // 找到第一个 > t 的鼓点 - 1（即"刚过去的鼓点"）
    let nextIdx = lastConsumedBeatIdx + 1;
    while (nextIdx < BGM_BEATS.length && BGM_BEATS[nextIdx] <= t) {
      // 跨过了 BGM_BEATS[nextIdx]
      const nowMs = performance.now();
      if (nowMs - lastBeatTriggerTimeMs >= 120) {
        lastConsumedBeatIdx = nextIdx;
        lastBeatTriggerTimeMs = nowMs;
        return true;
      } else {
        // 间隔太近，跳过这个鼓点（直接消费掉但不触发切换）
        lastConsumedBeatIdx = nextIdx;
        nextIdx++;
      }
    }
    return false;
  }

  /**
   * 进入下一个 chunk
   */
  function advanceToNextChunk() {
    // 切到下一段前：保存上一段最后画的那一帧，作为鬼影
    if (currentChunkFrames.length > 0 && lastDrawnFrameIdx >= 0) {
      const lf = currentChunkFrames[Math.min(lastDrawnFrameIdx, currentChunkFrames.length - 1)];
      if (lf && lf.frame) lastBitmap = lf.frame;
    }

    currentChunkIdx++;
    if (currentChunkIdx >= currentPlaylist.length) {
      // 一轮播完——梦做完了，触发"醒来"流程
      //   方案 A：3 秒缓慢淡黑 → 自动跳回主页
      triggerWakeUp();
      return;
    }
    const chunk = currentPlaylist[currentChunkIdx];
    currentChunkFrames = getFramesForChunk(chunk);
    currentFrameIdx = 0;
    lastDrawnFrameIdx = -1;
    chunkStartTimeMs = performance.now();
    chunkReverse = Math.random() < REVERSE_PROB;

    const now = performance.now();

    // 鬼影（柔和，与强效果不互斥）
    if (lastBitmap && Math.random() < GHOST_PROB) {
      ghostUntilMs = now + GHOST_FADE_MS;
    } else {
      ghostUntilMs = 0;
    }

    // —— 强效果互斥：黑屏 / 冻帧 / RGB / glitch+白闪 中最多触发一个 ——
    // 按"破坏性递减"顺序判定：黑屏 > 冻帧 > RGB > glitch（含白闪）
    let strongTriggered = false;

    if (!strongTriggered && Math.random() < BLACKOUT_PROB) {
      const dur = BLACKOUT_MIN_MS + Math.random() * (BLACKOUT_MAX_MS - BLACKOUT_MIN_MS);
      blackoutUntilMs = now + dur;
      strongTriggered = true;
    }

    if (!strongTriggered && Math.random() < FREEZE_PROB) {
      const dur = FREEZE_MIN_MS + Math.random() * (FREEZE_MAX_MS - FREEZE_MIN_MS);
      freezeUntilMs = now + dur;
      strongTriggered = true;
    }

    if (!strongTriggered && Math.random() < RGB_SPLIT_PROB) {
      rgbSplitUntilMs = now + 80 + Math.random() * 100;
      strongTriggered = true;
    }

    if (!strongTriggered) {
      triggerGlitch(); // 内部按 GLITCH_PROB / STROBE_PROB 决定
    }

    // 梦呓字幕 / 悬浮台词：用户要求"不要任何文字"，整套关闭
    // if (!fqActive && Math.random() < FQ_PROB) {
    //   spawnFloatingQuote();
    // }
  }

  /**
   * 在屏幕随机角落生成一段一闪即逝的梦呓文字
   */
  function spawnWhisper() {
    const el = document.createElement('div');
    el.className = 'd-whisper';
    el.textContent = WHISPERS[Math.floor(Math.random() * WHISPERS.length)];
    // 随机位置（屏幕四角偏向边缘的区域）
    const corner = Math.floor(Math.random() * 4);
    const padX = 4 + Math.random() * 18; // %
    const padY = 4 + Math.random() * 18; // %
    const styles = [
      `left:${padX}%; top:${padY}%;`,                              // 左上
      `right:${padX}%; top:${padY}%;`,                             // 右上
      `left:${padX}%; bottom:${padY}%;`,                           // 左下
      `right:${padX}%; bottom:${padY}%;`,                          // 右下
    ];
    el.style.cssText = styles[corner];
    // 随机微小旋转，让它不那么"端正"
    el.style.transform = `rotate(${(Math.random() - 0.5) * 6}deg)`;
    document.body.appendChild(el);
    // 触发动画（下一帧加 .show）
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 600);
    }, WHISPER_LIFETIME_MS);
  }

  /**
   * RAF 循环：每帧根据时间推进决定画哪一帧
   */
  function tick() {
    rafId = requestAnimationFrame(tick);

    if (currentChunkFrames.length === 0) {
      advanceToNextChunk();
      return;
    }

    const now = performance.now();

    // 黑屏断片期间：直接刷黑，不推进
    if (now < blackoutUntilMs) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }

    // 冻帧抖动期间：保持当前帧不变，但每帧都重画（drawFrame 内会加随机偏移）
    if (now < freezeUntilMs) {
      const idx = Math.max(0, Math.min(lastDrawnFrameIdx, currentChunkFrames.length - 1));
      drawFrame(currentChunkFrames[idx].frame);
      return;
    }

    const chunk = currentPlaylist[currentChunkIdx];
    const elapsedMs = now - chunkStartTimeMs;
    // 当前 chunk 在原视频时间轴上的时长（秒）
    const chunkOriginalDur = chunk.endSec - chunk.startSec;
    // 实际播放时长（受变速影响）
    const chunkActualDurMs = (chunkOriginalDur / chunk.playRate) * 1000;

    // ============================================================
    //  节拍同步检查：BGM 鼓点段疯狂跳切
    // ============================================================
    //  当 BGM.audio 已就绪且当前 chunk 不在保护清单里：
    //    检查 audio.currentTime 是否刚跨过一个鼓点 → 强制切下一段
    //  保护清单内的 chunk（钟表/桥接/收尾）不受鼓点打断
    //  额外约束：chunk 至少播 200ms 才允许鼓点切换（防止首帧瞬间被切走）
    if (elapsedMs > 200 && !BEAT_PROTECTED_VIDEO_IDXS.has(chunk.videoIdx)) {
      const beatHit = checkBeatHit();
      if (beatHit) {
        // 鼓点切片时同步触发白闪 + RGB 分裂（视觉冲击 ×3）
        if (BEAT_TRIGGER_VISUAL_FX) {
          rgbSplitUntilMs = now + 90;
          // 短促白闪：透明白色叠加层（用 blackoutUntilMs 反向？不行，这里直接画一帧白）
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        advanceToNextChunk();
        return;
      }
    }

    if (elapsedMs >= chunkActualDurMs) {
      advanceToNextChunk();
      return;
    }

    // 进度 0~1
    let progress = elapsedMs / chunkActualDurMs;
    if (chunkReverse) progress = 1 - progress;

    // 在 chunk 帧序列中应该播到哪一帧
    const targetFrameIdx = Math.min(
      Math.floor(progress * currentChunkFrames.length),
      currentChunkFrames.length - 1
    );

    if (targetFrameIdx !== currentFrameIdx ||
        now < rgbSplitUntilMs || now < ghostUntilMs) {
      // 处于特效期间，每帧都要重画（鬼影 / RGB 都是随时间衰减的）
      currentFrameIdx = targetFrameIdx;
      lastDrawnFrameIdx = targetFrameIdx;
      drawFrame(currentChunkFrames[currentFrameIdx].frame);
    } else if (currentFrameIdx === 0 && elapsedMs < 30) {
      // chunk 刚开始，画第 0 帧
      lastDrawnFrameIdx = 0;
      drawFrame(currentChunkFrames[0].frame);
    }
  }

  function startPlayback() {
    currentPlaylist = buildPlaylist();
    currentChunkIdx = -1;  // advanceToNextChunk 会 +1 到 0
    advanceToNextChunk();
    rafId = requestAnimationFrame(tick);

    // —— 节拍同步：让 BGM 与画面"同时起跑"——
    //   解码加载时 BGM 可能已经播了几秒（用户点击解锁后立即开始）
    //   现在画面真正亮起，把 BGM 倒回 0，让 BGM_BEATS 时间戳从一开始就对得上
    try {
      const audio = window.BGM && window.BGM.audio;
      if (audio) {
        audio.currentTime = 0;
        if (audio.paused) audio.play().catch(() => {});
      }
    } catch (e) { /* 忽略 currentTime 设置失败 */ }
    lastConsumedBeatIdx = -1;
    lastBeatTriggerTimeMs = 0;

    // 显示舞台
    stageEl.classList.add('show');
  }

  // ============================================================
  //  入口：检测 WebCodecs 支持 → 解码所有视频 → 启动播放
  // ============================================================

  async function init() {
    // 检测 WebCodecs 支持
    if (typeof VideoDecoder === 'undefined') {
      progressEl.textContent = '当前浏览器不支持 WebCodecs，请使用 Chrome 94+ / Edge 94+';
      console.error('[dream] 当前浏览器没有 VideoDecoder API');
      return;
    }
    if (typeof MP4Box === 'undefined') {
      progressEl.textContent = 'MP4Box.js 未加载（检查 vendor/mp4box.all.min.js）';
      console.error('[dream] MP4Box 未定义，脚本未加载');
      return;
    }

    console.log('[dream] WebCodecs 与 MP4Box 都可用，开始解码 6 段视频');

    try {
      const totalProgress = new Array(VIDEOS.length).fill(0);

      for (let i = 0; i < VIDEOS.length; i++) {
        await decodeVideo(VIDEOS[i], i, (p) => {
          totalProgress[i] = p;
          const overall = totalProgress.reduce((a, b) => a + b, 0) / VIDEOS.length;
          progressEl.textContent = Math.round(overall * 100) + '%';
        });
      }

      console.log('[dream] 全部 6 段视频解码完成，启动播放引擎');

      loadingEl.classList.add('hidden');
      setTimeout(() => loadingEl.style.display = 'none', 1500);

      startPlayback();
    } catch (e) {
      console.error('[dream] 梦境解码失败：', e);
      progressEl.innerHTML = '解码失败：<br>' + (e && e.message ? e.message : String(e));
    }
  }

  // ============================================================
  //  附加：悬浮台词（碎散）、自定义光标、离开过场
  // ============================================================

  // —— 悬浮台词：随画面切片随机出现，停留几秒后"字碎掉"消散 ——
  const FLOATING_QUOTES = [
    '有人远远地叫我  用的是我从没听过的名字',
    '我把那朵玫瑰  种在了不该种的地方',
    '你还没走',
    '不用醒',
    '……门关上了吗',
    '那张脸',
    '你认得',
    '不要回头看',
    '四点钟  你来',
  ];
  const FQ_PROB = 0.22;          // 每个切片 22% 概率抽一句
  const FQ_HOLD_MS = 2600;       // 悬浮静止时长
  const FQ_BREAK_MS = 1600;      // 碎散动画时长（沙化：偏长，重力慢落）
  let fqActive = false;          // 当前是否有悬浮台词在屏

  /**
   * 在 stage 上方生成一句悬浮台词，停留后字碎掉
   */
  function spawnFloatingQuote() {
    if (fqActive) return;
    fqActive = true;

    const text = FLOATING_QUOTES[Math.floor(Math.random() * FLOATING_QUOTES.length)];
    const wrap = document.createElement('div');
    wrap.className = 'd-floating-quote';

    // 拆字成 span
    const chars = Array.from(text);
    const charEls = [];
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const span = document.createElement('span');
      span.className = 'd-fq-char';
      // 空格保留宽度
      span.textContent = ch === ' ' ? '\u00A0' : ch;

      // 给每个字预先算好"沙化方向"：以向下飘散为主（重力 + 微弱左右扩散）
      const spreadX = (Math.random() - 0.5) * 28;     // 左右轻微散开 -14~+14px
      const fallY = 30 + Math.random() * 50;          // 向下飘 30~80px（重力感）
      const rot = (Math.random() - 0.5) * 18;         // 微旋 -9° ~ +9°（不要太张扬，沙不会乱转）
      const delay = Math.random() * 280;              // 错落 0~280ms 开始碎，左右先后
      span.style.setProperty('--fq-dx', spreadX + 'px');
      span.style.setProperty('--fq-dy', fallY + 'px');
      span.style.setProperty('--fq-rot', rot + 'deg');
      span.style.setProperty('--fq-delay', delay + 'ms');

      // 进场也错开：从下方略浮起 + 渐显
      span.style.transitionDelay = (i * 24) + 'ms';

      wrap.appendChild(span);
      charEls.push(span);
    }

    document.body.appendChild(wrap);

    // 触发进场动画（下一帧加 .show）
    requestAnimationFrame(() => {
      requestAnimationFrame(() => wrap.classList.add('show'));
    });

    // 静止 FQ_HOLD_MS 后，进入"沙化"
    setTimeout(() => {
      wrap.classList.add('break');
      // 碎散完成后清理
      setTimeout(() => {
        wrap.remove();
        fqActive = false;
      }, FQ_BREAK_MS + 350);
    }, FQ_HOLD_MS);
  }

  // 自定义光标
  const cursorEl = document.getElementById('d-cursor');
  document.addEventListener('mousemove', (e) => {
    cursorEl.style.left = e.clientX + 'px';
    cursorEl.style.top = e.clientY + 'px';
  });

  // 离开过场（仅保留 ESC + 点击 × 触发，不再触发台词）
  function handleExit() {
    document.body.style.transition = 'opacity 1.5s ease-in, filter 1.5s ease-in';
    document.body.style.opacity = '0';
    document.body.style.filter = 'blur(8px)';
    setTimeout(() => { window.location.href = 'index.html'; }, 1500);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') handleExit();
  });
  document.querySelector('.d-exit').addEventListener('click', (e) => {
    e.preventDefault();
    handleExit();
  });

  // 远处星点
  const starsEl = document.getElementById('d-stars');
  for (let i = 0; i < 22; i++) {
    const s = document.createElement('div');
    s.className = 'd-star';
    s.style.left = Math.random() * 100 + '%';
    s.style.top = Math.random() * 100 + '%';
    s.style.animationDelay = (Math.random() * 8) + 's';
    s.style.animationDuration = (8 + Math.random() * 6) + 's';
    starsEl.appendChild(s);
  }

  // 启动
  init();

})();
