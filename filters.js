// Camera filters. Everything runs on the person's own device; no image is
// uploaded for face tracking. face.json is OpenCV's LBP frontal-face model.
const Fx = (() => {
  const LIST = [
    ['none', 'None'], ['cat', 'Cat'], ['bunny', 'Bunny'], ['shades', 'Shades'], ['crown', 'Crown'],
    ['tache', 'Moustache'], ['hearts', 'Hearts'], ['alien', 'Alien'],
    ['mono', 'Mono'], ['gold', 'Golden'], ['duo', 'Duo'], ['mirror', 'Mirror'], ['pixel', 'Pixel'],
  ];
  const FACE = new Set(['cat', 'bunny', 'shades', 'crown', 'tache', 'hearts', 'alien']);
  const small = document.createElement('canvas'), sg = small.getContext('2d', { willReadFrequently: true });
  let model, loading, video, canvas, g, timer, id = 'none', face = null, seen = 0, lastScan = 0;

  function load() {
    loading = loading || fetch('/face.json').then(r => r.json()).then(m => { model = m; }).catch(() => { loading = null; });
    return loading;
  }

  // Sliding-window detector over a shrinking copy of the frame.
  function detect(gray, W, H) {
    const hits = [];
    for (let k = 1.3; W / k >= 26 && H / k >= 26; k *= 1.15) {
      const w = Math.floor(W / k), h = Math.floor(H / k), s = w + 1, I = new Int32Array(s * (h + 1));
      for (let y = 0; y < h; y++) {
        const fy = Math.min(H - 1.001, y * k), y0 = fy | 0, b = fy - y0;
        for (let x = 0, row = 0; x < w; x++) {
          const fx = Math.min(W - 1.001, x * k), x0 = fx | 0, a = fx - x0, i = y0 * W + x0;
          row += ((gray[i] * (1 - a) + gray[i + 1] * a) * (1 - b) + (gray[i + W] * (1 - a) + gray[i + W + 1] * a) * b) | 0;
          I[(y + 1) * s + x + 1] = I[y * s + x + 1] + row;
        }
      }
      for (let y = 0; y + 24 <= h; y++) for (let x = 0; x + 24 <= w; x++) if (pass(I, s, y * s + x)) hits.push([x * k, y * k, 24 * k]);
    }
    let best = null;
    for (const a of hits) {
      const near = hits.filter(b => Math.abs(a[0] + a[2] / 2 - b[0] - b[2] / 2) < a[2] * .2 && Math.abs(a[1] + a[2] / 2 - b[1] - b[2] / 2) < a[2] * .2 && b[2] / a[2] < 1.5 && a[2] / b[2] < 1.5);
      if (near.length >= 3 && (!best || near.length > best.length)) best = near;
    }
    if (!best) return null;
    const avg = i => best.reduce((t, b) => t + b[i], 0) / best.length;
    return [avg(0), avg(1), avg(2)];
  }
  function pass(I, s, o) {
    for (const [limit, weak] of model) {
      let sum = 0;
      for (const f of weak) {
        const w = f[2], h = f[3] * s, p = o + f[1] * s + f[0];
        const c = (x, y) => { const q = p + y * h + x * w; return I[q] - I[q + w] - I[q + h] + I[q + h + w]; };
        const m = c(1, 1);
        const code = (c(0, 0) >= m) << 7 | (c(1, 0) >= m) << 6 | (c(2, 0) >= m) << 5 | (c(2, 1) >= m) << 4 | (c(2, 2) >= m) << 3 | (c(1, 2) >= m) << 2 | (c(0, 2) >= m) << 1 | (c(0, 1) >= m);
        sum += f[4 + (code >> 5)] & (1 << (code & 31)) ? f[12] : f[13];
      }
      if (sum < limit - 1e-4) return false;
    }
    return true;
  }
  function track(now) {
    if (!model || now - lastScan < 80) return;
    lastScan = now;
    const k = 150 / Math.max(canvas.width, canvas.height);
    const w = small.width = Math.round(canvas.width * k), h = small.height = Math.round(canvas.height * k);
    sg.drawImage(video, 0, 0, w, h);
    const d = sg.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    const hit = detect(gray, w, h);
    if (!hit) { if (now - seen > 800) face = null; return; }
    seen = now;
    const n = { x: (hit[0] + hit[2] / 2) / k, y: (hit[1] + hit[2] / 2) / k, s: hit[2] / k };
    if (!face || Math.hypot(n.x - face.x, n.y - face.y) > n.s) face = { ...n };
    face.to = n;
  }

  // Shapes are drawn with the face box as one unit, centred on 0,0.
  const path = (fill, d, line) => {
    const p = new Path2D(d);
    if (fill) { g.fillStyle = fill; g.fill(p); }
    if (line) { g.strokeStyle = line; g.lineWidth = .025; g.lineCap = g.lineJoin = 'round'; g.stroke(p); }
  };
  const oval = (fill, x, y, rx, ry, rot = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 7); g.fill(); };
  const both = fn => { fn(); g.save(); g.scale(-1, 1); fn(); g.restore(); };
  const DRAW = {
    cat() {
      both(() => {
        path('#33304a', 'M-.52-.38Q-.6-.86-.5-.98Q-.24-.84-.1-.62Z');
        path('#ff9dbf', 'M-.44-.5Q-.49-.76-.45-.85Q-.3-.76-.21-.63Z');
        path(null, 'M-.17.14L-.55.06M-.17.18L-.57.19M-.17.22L-.54.31', '#fffdf7');
      });
      path('#ff7aa8', 'M-.075.06Q0 .02 .075 .06Q.06 .13 0 .15Q-.06 .13-.075 .06Z');
    },
    bunny() {
      both(() => { oval('#fffdf7', -.23, -.98, .13, .42, -.12); oval('#ffb3cc', -.23, -.95, .065, .31, -.12); oval('#ff7aa866', -.33, .14, .1, .07); });
      oval('#ff7aa8', 0, .09, .06, .042);
      path('#fff', 'M-.075.3H-.004V.43Q-.04.45-.075.43ZM.004.3H.075V.43Q.04.45.004.43Z', '#c9c2b2');
    },
    shades() {
      path('#14172b', 'M-.47-.23Q-.24-.27-.04-.21Q0-.19.04-.21Q.24-.27.47-.23L.45-.1Q.4.07.22.06Q.07.05.04-.1Q0-.14-.04-.1Q-.07.05-.22.06Q-.4.07-.45-.1Z');
      both(() => path('#ffffff40', 'M-.38-.18L-.28-.19L-.36-.02L-.41-.08Z'));
    },
    crown() {
      path('#ffc531', 'M-.44-.52L-.52-.98L-.24-.77L0-1.08L.24-.77L.52-.98L.44-.52Q0-.42-.44-.52Z', '#c98a00');
      oval('#ff7aa8', 0, -.64, .06, .07); both(() => { oval('#2b4bd8', -.25, -.63, .045, .055); oval('#fff3c4', -.52, -.98, .045, .045); });
      oval('#fff3c4', 0, -1.08, .05, .05);
    },
    tache() { both(() => path('#33221c', 'M0 .19Q-.1 .12-.2 .19Q-.32 .28-.42 .15Q-.42 .36-.22 .34Q-.07 .33 0 .24Z')); },
    hearts(t) {
      for (let i = 0; i < 7; i++) {
        const a = t / 900 + i * Math.PI * 2 / 7, k = .09 + .03 * Math.sin(t / 250 + i);
        g.save(); g.translate(Math.cos(a) * .68, -.6 + Math.sin(a) * .2); g.scale(k, k);
        path(i % 2 ? '#ff7aa8' : '#e5305f', 'M0 .9C-1.5-.1-.8-1.1 0-.45C.8-1.1 1.5-.1 0 .9Z'); g.restore();
      }
      both(() => oval('#ff7aa870', -.29, .13, .11, .08));
    },
    alien() {
      g.globalCompositeOperation = 'color'; oval('#4fd66b', 0, -.02, .56, .72); g.globalCompositeOperation = 'source-over';
      both(() => { oval('#10131f', -.2, -.12, .16, .105, .35); oval('#ffffffd0', -.25, -.16, .035, .028); path(null, 'M-.18-.62Q-.24-.85-.36-.95', '#4fd66b'); oval('#c5ff5c', -.37, -.97, .06, .06); });
    },
  };
  const tint = (mode, color) => { g.globalCompositeOperation = mode; g.fillStyle = color; g.fillRect(0, 0, canvas.width, canvas.height); g.globalCompositeOperation = 'source-over'; };
  const LOOK = {
    mono() { tint('saturation', '#808080'); },
    gold() { tint('multiply', '#ffdca6'); tint('screen', '#3a1500'); },
    duo() { tint('saturation', '#808080'); tint('multiply', '#ff9dbf'); tint('screen', '#1d34a8'); },
    mirror() { const w = canvas.width; g.save(); g.translate(w, 0); g.scale(-1, 1); g.drawImage(video, 0, 0, video.videoWidth / 2, video.videoHeight, 0, 0, w / 2, canvas.height); g.restore(); },
    pixel() {
      const w = small.width = Math.round(canvas.width / 13), h = small.height = Math.round(canvas.height / 13);
      sg.drawImage(video, 0, 0, w, h); g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, canvas.width, canvas.height); g.imageSmoothingEnabled = true;
    },
  };
  function frame() {
    const w = video.videoWidth, h = video.videoHeight, now = performance.now();
    if (!w) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; face = null; }
    if (api.hidden) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return; }
    g.drawImage(video, 0, 0, w, h);
    if (LOOK[id]) return LOOK[id]();
    track(now);
    if (!face) return;
    for (const k of ['x', 'y', 's']) face[k] += (face.to[k] - face[k]) * .45;
    g.save(); g.translate(face.x, face.y); g.scale(face.s, face.s); DRAW[id](now); g.restore();
  }
  const api = {
    LIST, hidden: false,
    isFace: x => FACE.has(x),
    get face() { return face; },
    // Returns the video track to send for the chosen filter.
    set(next, cam, v, c) {
      clearInterval(timer);
      id = next; video = v; canvas = c; g = c.getContext('2d'); face = null;
      if (id === 'none') return cam;
      if (FACE.has(id)) load();
      frame();
      timer = setInterval(frame, 40);
      api.out = api.out && api.out.readyState === 'live' ? api.out : c.captureStream(25).getVideoTracks()[0];
      return api.out;
    },
    stop() { clearInterval(timer); if (api.out) { api.out.stop(); api.out = null; } id = 'none'; face = null; },
  };
  return api;
})();
