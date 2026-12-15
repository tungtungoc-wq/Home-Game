/* Nhận diện bàn tay bằng MediaPipe Hand Landmarker, chạy ngay trên máy.
   Cần kit.js nạp trước. Cung cấp Kit.Hands và Kit.handButton. */
(function () {
  const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const LOCAL_MODEL = new URL('models/hand_landmarker.task', document.currentScript.src).href;
  const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const CHAINS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]];
  const TIPS = [4, 8, 12, 16, 20];
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  let video = null, stream = null, landmarker = null, loading = null, on = false, lastVideoTime = -1, nextId = 1;
  let hands = [];

  async function loadLandmarker() {
    const { FilesetResolver, HandLandmarker } = await import(MP + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
    let err;
    for (const model of [LOCAL_MODEL, REMOTE_MODEL]) for (const delegate of ['GPU', 'CPU']) {
      try {
        return await HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4,
        });
      } catch (e) { err = e; }
    }
    throw err;
  }

  async function start() {
    if (on) return true;
    stream = await Kit.openCamera();
    video = document.createElement('video');
    video.className = 'cam-video';
    video.playsInline = true; video.muted = true; video.srcObject = stream;
    document.body.prepend(video);
    await video.play();
    on = true;
    if (!landmarker) {
      loading = loading || loadLandmarker();
      try { landmarker = await loading; } catch (e) { loading = null; throw Object.assign(e, { name: 'ModelLoad' }); }
    }
    return true;
  }

  function stop() {
    on = false; hands = [];
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (video) video.remove();
    video = null; stream = null;
  }

  function mapper() {
    const W = innerWidth, H = innerHeight, vw = video.videoWidth || 640, vh = video.videoHeight || 480;
    const s = Math.max(W / vw, H / vh), dw = vw * s, dh = vh * s, ox = (W - dw) / 2, oy = (H - dh) / 2;
    return p => ({ x: ox + (1 - p.x) * dw, y: oy + p.y * dh }); // lật gương
  }

  // Gọi mỗi khung hình. Trả về danh sách bàn tay đã làm mượt, toạ độ màn hình.
  function update(now = performance.now()) {
    if (!on || !landmarker || !video || video.readyState < 2) return hands;
    if (video.currentTime === lastVideoTime) {
      for (const h of hands) { h.thrust = false; h.signStart = false; }
      return hands;
    }
    lastVideoTime = video.currentTime;
    let res;
    try { res = landmarker.detectForVideo(video, now); } catch (e) { return hands; }
    const map = mapper();
    const found = (res.landmarks || []).map(lms => lms.map(map));
    const next = [];
    for (const raw of found) {
      // ghép với bàn tay cũ gần nhất để giữ trạng thái
      let old = null, bestD = Infinity;
      for (const h of hands) { if (next.includes(h)) continue; const dd = d(h.pts[0], raw[0]); if (dd < bestD) { bestD = dd; old = h; } }
      const size0 = d(raw[0], raw[9]) || 1;
      if (!old || bestD > size0 * 3 || now - old.t > 400) {
        old = { id: nextId++, pts: raw, hist: [], signSince: 0, sign: false, lastTip: null, vel: { x: 0, y: 0 } };
      } else {
        const k = .65; // làm mượt nhưng vẫn bám nhanh
        old.pts = raw.map((p, j) => ({ x: old.pts[j].x + (p.x - old.pts[j].x) * k, y: old.pts[j].y + (p.y - old.pts[j].y) * k }));
      }
      const h = old, P = h.pts, dtS = h.t ? Math.max(.016, (now - h.t) / 1000) : .033;
      h.t = now;
      h.size = d(P[0], P[9]) || 1;
      h.palm = { x: (P[0].x + P[9].x) / 2, y: (P[0].y + P[9].y) / 2 };
      h.tip = P[8];
      h.tips = TIPS.map(i => P[i]);
      if (h.lastTip) h.vel = { x: (P[8].x - h.lastTip.x) / dtS, y: (P[8].y - h.lastTip.y) / dtS };
      h.lastTip = { x: P[8].x, y: P[8].y };
      let dir = { x: P[8].x - h.palm.x, y: P[8].y - h.palm.y };
      if (Math.hypot(dir.x, dir.y) < h.size * .4) dir = { x: P[9].x - P[0].x, y: P[9].y - P[0].y };
      const L = Math.hypot(dir.x, dir.y) || 1;
      h.dir = { x: dir.x / L, y: dir.y / L };
      // ngón duỗi / gập (so khoảng cách tới cổ tay)
      const ext = (tip, pip, f = 1.1) => d(P[tip], P[0]) > d(P[pip], P[0]) * f;
      h.fingers = { index: ext(8, 6), middle: ext(12, 10), ring: ext(16, 14), pinky: ext(20, 18, 1.02) };
      const sign = h.fingers.index && h.fingers.pinky && !ext(12, 10, 1.08) && !ext(16, 14, 1.08);
      if (sign && !h.sign) h.signSince = now;
      h.signStart = sign && !h.sign;
      h.sign = sign;
      h.open = h.fingers.index && h.fingers.middle && h.fingers.ring && h.fingers.pinky;
      // đẩy bàn tay về phía màn hình: bàn tay to lên nhanh
      h.hist.push({ t: now, s: h.size });
      while (h.hist.length && now - h.hist[0].t > 340) h.hist.shift();
      let mn = h.hist[0];
      for (const q of h.hist) if (q.s < mn.s) mn = q;
      h.thrust = now - mn.t > 60 && h.size > mn.s * 1.1;
      if (h.thrust) h.hist.length = 0;
      next.push(h);
    }
    hands = next;
    return hands;
  }

  function drawSkeleton(g, h, color = 'rgba(255,255,255,.7)', width = 4) {
    const P = h.pts;
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = width + 3;
    for (const ch of CHAINS) { g.beginPath(); ch.forEach((j, i) => i ? g.lineTo(P[j].x, P[j].y) : g.moveTo(P[j].x, P[j].y)); g.stroke(); }
    g.strokeStyle = color; g.lineWidth = width;
    for (const ch of CHAINS) { g.beginPath(); ch.forEach((j, i) => i ? g.lineTo(P[j].x, P[j].y) : g.moveTo(P[j].x, P[j].y)); g.stroke(); }
    g.restore();
  }

  function drawTips(g, h, color = '#fff', r = 10, which = [8]) {
    g.save();
    for (const i of which) {
      const p = h.pts[i];
      g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3;
      g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.restore();
  }

  Kit.Hands = {
    start, stop, update, drawSkeleton, drawTips,
    get on() { return on; }, get ready() { return on && !!landmarker; }, get list() { return hands; },
  };

  // Nút camera dùng chung: ưu tiên nhận diện bàn tay, lỗi tải bộ nhận diện thì chuyển sang dò chuyển động.
  Kit.handButton = function (btn, opts = {}) {
    const { onChange, hint = 'Giơ tay lên, chạm đầu ngón trỏ vào đồ vật để chơi!' } = opts;
    const set = (t, act) => { btn.textContent = t; btn.classList.toggle('active', act); };
    btn.addEventListener('click', async () => {
      Kit.Sfx.unlock();
      if (Kit.Hands.on || Kit.Motion.on) {
        Kit.Hands.stop(); Kit.Motion.stop();
        set('📷 Bật camera', false);
        if (onChange) onChange(null);
        return;
      }
      btn.disabled = true; set('⏳ Đang mở camera…', false);
      try {
        await Kit.Hands.start();
        set('📷 Tắt camera', true);
        Kit.toast('🖐️ ' + hint, 5000);
        if (onChange) onChange('hands');
      } catch (e) {
        console.warn('Camera / bàn tay:', e);
        if (e.name === 'ModelLoad') {
          Kit.Hands.stop();
          try {
            await Kit.Motion.start();
            set('📷 Tắt camera', true);
            Kit.toast('Không tải được bộ nhận diện bàn tay (cần Internet), chuyển sang chế độ vẫy tay.', 7000);
            if (onChange) onChange('motion');
          } catch (e2) { set('📷 Bật camera', false); Kit.toast(Kit.cameraError(e2), 9000); }
        } else {
          set('📷 Bật camera', false);
          Kit.toast(Kit.cameraError(e), 9000);
        }
      }
      btn.disabled = false;
    });
  };
})();
