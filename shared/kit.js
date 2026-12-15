/* Bộ công cụ dùng chung: âm thanh, giọng đọc, camera bắt chuyển động, hiệu ứng.
   Camera chỉ được xử lý ngay trên máy, không gửi hình đi đâu cả. */
(function () {
  // ---------- Âm thanh (Web Audio, không cần file) ----------
  const Sfx = (() => {
    let ac;
    function ctx() {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      return ac;
    }
    function tone(freq, dur = 0.2, type = 'sine', vol = 0.25, when = 0) {
      const a = ctx(), t = a.currentTime + when;
      const o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(a.destination);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    return {
      unlock: ctx,
      tone,
      pop() { tone(620, 0.08, 'triangle', 0.3); tone(940, 0.1, 'sine', 0.2, 0.03); },
      ding() { [784, 988, 1319].forEach((f, i) => tone(f, 0.25, 'sine', 0.22, i * 0.08)); },
      buzz() { tone(170, 0.25, 'sawtooth', 0.1); },
      win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.2, i * 0.12)); },
      mallet(freq) {
        tone(freq, 1.3, 'sine', 0.35);
        tone(freq * 2, 0.5, 'triangle', 0.06);
        tone(freq * 4, 0.18, 'sine', 0.07);
      },
    };
  })();

  // ---------- Giọng đọc ----------
  function Say(text, lang = 'vi-VN', rate = 0.9) {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const v = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-').toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();

  // ---------- Mở camera, báo lỗi dễ hiểu ----------
  async function openCamera() {
    if (!window.isSecureContext) { const e = new Error('insecure'); e.name = 'InsecureContext'; throw e; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { const e = new Error('unsupported'); e.name = 'Unsupported'; throw e; }
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false,
      });
    } catch (e) {
      // Một số máy không nhận yêu cầu độ phân giải, thử lại kiểu đơn giản nhất
      if (e.name === 'OverconstrainedError' || e.name === 'NotReadableError') {
        return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      throw e;
    }
  }

  function cameraError(e) {
    const inFrame = window.top !== window.self;
    switch (e && e.name) {
      case 'InsecureContext':
        return 'Trình duyệt chỉ cho mở camera khi trang chạy ở localhost hoặc https. Hãy mở game bằng file "Mo-San-Choi.bat".';
      case 'Unsupported':
        return 'Trình duyệt này không hỗ trợ camera. Hãy dùng Chrome hoặc Edge bản mới.';
      case 'NotAllowedError':
      case 'SecurityError':
        return inFrame
          ? 'Trang xem thử này chặn camera. Hãy mở game trên máy bằng file "Mo-San-Choi.bat" để dùng camera.'
          : 'Camera đang bị chặn. Bấm biểu tượng 🔒 hoặc 📷 bên trái thanh địa chỉ, chọn "Cho phép" camera, rồi tải lại trang. Cũng kiểm tra Cài đặt Windows → Quyền riêng tư → Camera đã bật cho trình duyệt.';
      case 'NotFoundError':
      case 'OverconstrainedError':
        return 'Không tìm thấy camera. Kiểm tra camera đã cắm hoặc đã bật (một số laptop có phím tắt bật/tắt camera).';
      case 'NotReadableError':
      case 'AbortError':
        return 'Camera đang bị ứng dụng khác dùng (Zoom, Teams, Meet…). Tắt ứng dụng đó rồi thử lại.';
      default:
        return 'Không mở được camera (' + ((e && (e.name || e.message)) || 'lỗi lạ') + '). Bé vẫn chơi được bằng chuột hoặc chạm màn hình.';
    }
  }

  // ---------- Camera bắt chuyển động (so sánh khung hình, không cần thư viện) ----------
  const Motion = (() => {
    const GW = 64, GH = 48;
    let video = null, stream = null, cv, cx, prev = null, raf = 0, running = false;
    const act = new Float32Array(GW * GH);

    async function start() {
      if (running) return video;
      stream = await openCamera();
      video = document.createElement('video');
      video.className = 'cam-video';
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      document.body.prepend(video);
      await video.play();
      cv = document.createElement('canvas');
      cv.width = GW; cv.height = GH;
      cx = cv.getContext('2d', { willReadFrequently: true });
      prev = null;
      act.fill(0);
      running = true;
      tick();
      return video;
    }

    function tick() {
      if (!running) return;
      if (video.readyState >= 2) {
        cx.setTransform(-1, 0, 0, 1, GW, 0); // lật gương cho giống soi gương
        cx.drawImage(video, 0, 0, GW, GH);
        const d = cx.getImageData(0, 0, GW, GH).data;
        const g = new Float32Array(GW * GH);
        for (let i = 0; i < GW * GH; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
        if (prev) {
          for (let i = 0; i < GW * GH; i++) {
            const m = Math.abs(g[i] - prev[i]) > 22 ? 1 : 0;
            act[i] = act[i] * 0.55 + m * 0.45;
          }
        }
        prev = g;
      }
      raf = requestAnimationFrame(tick);
    }

    function stop() {
      running = false;
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (video) video.remove();
      video = null; stream = null;
      act.fill(0);
    }

    // Video hiển thị kiểu "cover": tính khung hiển thị để đổi toạ độ màn hình <-> camera
    function layout() {
      const sw = innerWidth, sh = innerHeight;
      const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
      const s = Math.max(sw / vw, sh / vh);
      const dw = vw * s, dh = vh * s;
      return { ox: (sw - dw) / 2, oy: (sh - dh) / 2, dw, dh };
    }

    // Mức chuyển động (0..1) trong một vùng màn hình tính bằng px
    function region(px, py, pw, ph) {
      if (!running) return 0;
      const L = layout();
      const x0 = Math.max(0, Math.floor((px - L.ox) / L.dw * GW));
      const y0 = Math.max(0, Math.floor((py - L.oy) / L.dh * GH));
      const x1 = Math.min(GW, Math.ceil((px + pw - L.ox) / L.dw * GW));
      const y1 = Math.min(GH, Math.ceil((py + ph - L.oy) / L.dh * GH));
      let s = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += act[y * GW + x]; n++; }
      return n ? s / n : 0;
    }

    // Tâm của vùng đang chuyển động (toạ độ màn hình), hoặc null nếu đứng yên
    function centroid(minFrac = 0.008) {
      if (!running) return null;
      let sx = 0, sy = 0, s = 0;
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
        const a = act[y * GW + x];
        if (a > 0.3) { sx += x * a; sy += y * a; s += a; }
      }
      if (s < GW * GH * minFrac) return null;
      const L = layout();
      return { x: L.ox + (sx / s + 0.5) / GW * L.dw, y: L.oy + (sy / s + 0.5) / GH * L.dh, amount: s / (GW * GH) };
    }

    return { start, stop, region, centroid, get on() { return running; } };
  })();

  // ---------- Giao diện ----------
  function toast(text, ms = 3200) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  function camButton(btn, onChange) {
    btn.addEventListener('click', async () => {
      Sfx.unlock();
      if (Motion.on) {
        Motion.stop();
        btn.textContent = '📷 Bật camera';
        btn.classList.remove('active');
        if (onChange) onChange(false);
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Đang mở camera…';
      try {
        await Motion.start();
        btn.textContent = '📷 Tắt camera';
        btn.classList.add('active');
        toast('Đứng lùi xa 1–2 mét, vẫy tay để chơi nhé!');
        if (onChange) onChange(true);
      } catch (e) {
        console.warn('Camera:', e);
        btn.textContent = '📷 Bật camera';
        toast(cameraError(e), 9000);
      }
      btn.disabled = false;
    });
  }

  // Canvas nét trên màn hình độ phân giải cao, vẽ theo đơn vị px CSS
  function fitCanvas(canvas) {
    const g = canvas.getContext('2d');
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(innerWidth * dpr);
      canvas.height = Math.round(innerHeight * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    addEventListener('resize', resize);
    return g;
  }

  // Pháo giấy
  class Particles {
    constructor() { this.list = []; }
    burst(x, y, color, n = 16) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 120 + Math.random() * 260;
        this.list.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, life: 1, color, size: 4 + Math.random() * 6 });
      }
    }
    update(dt) {
      for (const p of this.list) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt * 1.3; }
      this.list = this.list.filter(p => p.life > 0);
    }
    draw(g) {
      for (const p of this.list) {
        g.globalAlpha = Math.max(0, p.life);
        g.fillStyle = p.color;
        g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      g.globalAlpha = 1;
    }
  }

  function best(key, value) {
    const k = 'sanchoi:' + key;
    try {
      const old = Number(localStorage.getItem(k) || 0);
      if (value > old) { localStorage.setItem(k, String(value)); return { best: value, isNew: old > 0 }; }
      return { best: old, isNew: false };
    } catch (e) { return { best: value, isNew: false }; }
  }

  window.Kit = { Sfx, Say, Motion, toast, camButton, fitCanvas, Particles, best, openCamera, cameraError };
})();
