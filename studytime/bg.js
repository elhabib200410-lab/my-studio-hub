window.StudyBG = (function() {
    // ============================================================
    // Configuration
    // ============================================================
    const BG_FRAME_INTERVAL = 1000 / 30;      // 30 FPS cap
    const BG_MAX_DPR = 1.5;                    // Cap device pixel ratio

    // ============================================================
    // State (populated by app.js via initBackground)
    // ============================================================
    let bgCtx = null;
    let bgRafId = null;
    let bgLastFrame = 0;
    let bgClock = 0;
    let bgW = 0, bgH = 0;
    let bgDpr = 1;
    let bgMouse = { x: 0, y: 0 };
    let bgSmooth = { x: 0, y: 0 };
    let bgStars = [];
    let bgDrops = [];
    let bgClouds = [];

    // ============================================================
    // Icosahedron Geometry (for 3D orb mode)
    // ============================================================
    const ICOS_T = (1 + Math.sqrt(5)) / 2;
    const ICOS_VERTS = [
        [-1, ICOS_T, 0], [1, ICOS_T, 0], [-1, -ICOS_T, 0], [1, -ICOS_T, 0],
        [0, -1, ICOS_T], [0, 1, ICOS_T], [0, -1, -ICOS_T], [0, 1, -ICOS_T],
        [ICOS_T, 0, -1], [ICOS_T, 0, 1], [-ICOS_T, 0, -1], [-ICOS_T, 0, 1]
    ].map(v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; });

    const ICOS_FACES = [
        [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
        [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]
    ];

    const ICOS_EDGES = (() => {
        const set = new Set();
        ICOS_FACES.forEach(f => {
            for (let i = 0; i < 3; i++) {
                const a = f[i], b = f[(i + 1) % 3];
                const key = a < b ? a + '-' + b : b + '-' + a;
                set.add(key);
            }
        });
        return [...set].map(k => k.split('-').map(Number));
    })();

    // ============================================================
    // Internal API functions
    // ============================================================

    function handleBgVisibility() {
        if (document.hidden) {
            if (bgRafId) { cancelAnimationFrame(bgRafId); bgRafId = null; }
            if (window.bgState?.bg?.customType === 'video') window.bgElements['bg-video'].pause();
        } else {
            if (window.bgState?.bg?.mode === 'custom' && window.bgState?.bg?.customType === 'video') {
                window.bgElements['bg-video'].play().catch(() => {});
            }
            startBgLoop();
        }
    }

    function applyBgMode() {
        const elements = window.bgElements;
        const state = window.bgState;
        const mode = state.bg.mode;

        document.querySelectorAll('.bg-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.bg === mode));
        elements['bg-opt-intensity'].classList.toggle('hidden', mode !== 'orb' && mode !== 'rain');
        elements['bg-opt-custom'].classList.toggle('hidden', mode !== 'custom');
        elements['bg-intensity'].value = Math.round(state.bg.intensity * 100);
        elements['bg-intensity-val'].textContent = Math.round(state.bg.intensity * 100) + '%';

        elements['bg-canvas'].style.display = 'none';
        elements['bg-image'].style.display = 'none';
        elements['bg-video'].style.display = 'none';

        if (mode === 'orb' || mode === 'rain') {
            elements['bg-canvas'].style.display = 'block';
        } else if (mode === 'custom' && state.bg.customSrc) {
            elements['bg-dim-overlay'].style.opacity = state.bg.dim / 100;
            if (state.bg.customType === 'video') {
                const v = elements['bg-video'];
                if (v.src !== state.bg.customSrc) { v.src = state.bg.customSrc; v.load(); }
                v.style.display = 'block';
                v.play().catch(() => {});
                applyCustomFilter();
            } else {
                const img = elements['bg-image'];
                if (img.src !== state.bg.customSrc) img.src = state.bg.customSrc;
                img.style.display = 'block';
                applyCustomFilter();
            }
        }
    }

    function applyCustomFilter() {
        const elements = window.bgElements;
        const state = window.bgState;
        const f = `blur(${state.bg.blur}px)`;
        elements['bg-image'].style.filter = f;
        elements['bg-video'].style.filter = f;
    }

    function resizeBgCanvas() {
        bgDpr = Math.min(window.devicePixelRatio || 1, BG_MAX_DPR);
        bgW = window.innerWidth;
        bgH = window.innerHeight;
        const canvas = window.bgElements['bg-canvas'];
        canvas.width = Math.floor(bgW * bgDpr);
        canvas.height = Math.floor(bgH * bgDpr);
        canvas.style.width = bgW + 'px';
        canvas.style.height = bgH + 'px';
        if (bgCtx) bgCtx.setTransform(bgDpr, 0, 0, bgDpr, 0, 0);
        seedScene();
    }

    function seedScene() {
        bgStars = Array.from({ length: 90 }, () => ({
            x: Math.random() * bgW,
            y: Math.random() * bgH * 0.7,
            r: Math.random() * 1.4 + 0.3,
            tw: Math.random() * Math.PI * 2
        }));
        bgDrops = Array.from({ length: 140 }, () => ({
            x: Math.random() * bgW,
            y: Math.random() * bgH,
            len: Math.random() * 16 + 8,
            spd: Math.random() * 6 + 6
        }));
        bgClouds = Array.from({ length: 5 }, () => ({
            x: Math.random() * bgW,
            y: Math.random() * bgH * 0.45 + 20,
            s: Math.random() * 0.5 + 0.6,
            spd: Math.random() * 0.15 + 0.05
        }));
    }

    function startBgLoop() {
        if (bgRafId) return;
        bgLastFrame = 0;
        bgRafId = requestAnimationFrame(bgLoop);
    }

    function bgLoop(ts) {
        bgRafId = requestAnimationFrame(bgLoop);
        if (document.hidden) return;
        if (!bgLastFrame) bgLastFrame = ts;
        const delta = ts - bgLastFrame;
        if (delta < BG_FRAME_INTERVAL) return;
        bgLastFrame = ts - (delta % BG_FRAME_INTERVAL);
        bgClock += delta / 1000;

        const mode = window.bgState?.bg?.mode;
        if (mode !== 'orb' && mode !== 'rain') return;

        bgSmooth.x += (bgMouse.x - bgSmooth.x) * 0.05;
        bgSmooth.y += (bgMouse.y - bgSmooth.y) * 0.05;
        bgCtx.clearRect(0, 0, bgW, bgH);
        if (mode === 'orb') drawOrb();
        else drawRainScene();
    }

    function bgColors() {
        const cs = getComputedStyle(document.body);
        const read = (n, fb) => (cs.getPropertyValue(n).trim() || fb);
        return {
            primary: read('--primary', '#38bdf8'),
            accent: read('--accent', '#818cf8'),
            text: read('--text', '#f8fafc')
        };
    }

    function hexToRgb(h) {
        h = h.replace('#', '');
        if (h.length === 3) h = h.split('').map(c => c + c).join('');
        const n = parseInt(h, 16);
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
    function rgba(c, a) { return `rgba(${c.r},${c.g},${c.b},${a})`; }
    function shade(c, f) {
        return {
            r: Math.max(0, Math.min(255, Math.round(c.r * f))),
            g: Math.max(0, Math.min(255, Math.round(c.g * f))),
            b: Math.max(0, Math.min(255, Math.round(c.b * f)))
        };
    }

    function drawOrb() {
        const ctx = bgCtx;
        const col = bgColors();
        const base = hexToRgb(col.primary);
        const accent = hexToRgb(col.accent);
        const state = window.bgState;
        const active = state.isRunning;
        const energetic = active && (state.currentPomoPhase === 'break' || state.activeMilestone > 0);
        const inten = state.bg.intensity;
        const rotSpeed = energetic ? 0.5 : 0.18;
        const ay = bgClock * rotSpeed;
        const ax = bgClock * rotSpeed * 0.6 + bgSmooth.y * 0.4;
        const az = bgSmooth.x * 0.4;

        const cx = bgW / 2 + bgSmooth.x * 30;
        const cy = bgH / 2 + bgSmooth.y * 30;
        const scale = Math.min(bgW, bgH) * 0.28;

        const cosY = Math.cos(ay), sinY = Math.sin(ay);
        const cosX = Math.cos(ax), sinX = Math.sin(ax);
        const cosZ = Math.cos(az), sinZ = Math.sin(az);

        const pts = ICOS_VERTS.map(v => {
            let [x, y, z] = v;
            let x1 = x * cosY + z * sinY, z1 = -x * sinY + z * cosY;
            let y1 = y * cosX - z1 * sinX, z2 = y * sinX + z1 * cosX;
            let x2 = x1 * cosZ - y1 * sinZ, y2 = x1 * sinZ + y1 * cosZ;
            const persp = 3 / (3 + z2);
            return { x: cx + x2 * scale * persp, y: cy + y2 * scale * persp, z: z2, s: persp };
        });

        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 1.6);
        glow.addColorStop(0, rgba(energetic ? accent : base, 0.28 * inten));
        glow.addColorStop(1, rgba(base, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, scale * 1.6, 0, Math.PI * 2);
        ctx.fill();

        const faces = ICOS_FACES.map(f => ({ f, z: (pts[f[0]].z + pts[f[1]].z + pts[f[2]].z) / 3 }));
        faces.sort((a, b) => b.z - a.z);
        faces.forEach(({ f, z }) => {
            const a = pts[f[0]], b = pts[f[1]], c = pts[f[2]];
            const shadeF = Math.max(0.35, Math.min(1.25, 0.85 - z * 0.45));
            const colr = shade(base, shadeF);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.closePath();
            ctx.fillStyle = rgba(colr, 0.5 * inten + 0.15);
            ctx.fill();
        });

        ctx.lineWidth = 1;
        ICOS_EDGES.forEach(e => {
            const a = pts[e[0]], b = pts[e[1]];
            const depth = (a.z + b.z) / 2;
            const alpha = Math.max(0.08, Math.min(0.7, 0.4 - depth * 0.25)) * inten;
            ctx.strokeStyle = rgba(energetic ? accent : base, alpha);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        });

        pts.forEach(p => {
            const rr = Math.max(1, p.s * 2.2);
            const a = Math.max(0.1, Math.min(0.9, 0.6 - p.z * 0.3)) * inten;
            ctx.beginPath();
            ctx.fillStyle = rgba(accent, a);
            ctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
            ctx.fill();
        });
    }

    function rainSpeed() {
        const state = window.bgState;
        return state.prefs.soundMaster && state.prefs.volRain > 0 ? 2.2 : 1;
    }

    function drawRainScene() {
        const ctx = bgCtx;
        const col = bgColors();
        const moon = hexToRgb(col.text);
        const accent = hexToRgb(col.accent);
        const state = window.bgState;
        const inten = state.bg.intensity;
        const speed = rainSpeed();

        const sky = ctx.createLinearGradient(0, 0, 0, bgH);
        sky.addColorStop(0, 'rgba(8,12,28,' + (0.55 * inten + 0.2) + ')');
        sky.addColorStop(1, 'rgba(16,22,44,' + (0.35 * inten + 0.1) + ')');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, bgW, bgH);

        bgStars.forEach(s => {
            const tw = 0.5 + 0.5 * Math.sin(bgClock * 2 + s.tw);
            ctx.beginPath();
            ctx.fillStyle = rgba(moon, tw * 0.8 * inten);
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fill();
        });

        const mx = bgW * 0.78, my = bgH * 0.2, mr = Math.min(bgW, bgH) * 0.07;
        const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr * 3);
        mg.addColorStop(0, rgba(moon, 0.5 * inten));
        mg.addColorStop(0.3, rgba(moon, 0.15 * inten));
        mg.addColorStop(1, rgba(moon, 0));
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(mx, my, mr * 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = rgba(moon, 0.9 * inten);
        ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();

        bgClouds.forEach(c => {
            c.x += c.spd * speed;
            if (c.x - 160 * c.s > bgW) c.x = -160 * c.s;
            ctx.fillStyle = 'rgba(200,210,235,' + (0.06 * inten) + ')';
            for (let i = 0; i < 5; i++) {
                ctx.beginPath();
                ctx.ellipse(c.x + i * 30 * c.s, c.y + Math.sin(i) * 8, 42 * c.s, 22 * c.s, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        });

        const lamp = ctx.createRadialGradient(bgW * 0.5, bgH * 1.05, 0, bgW * 0.5, bgH * 1.05, bgH * 0.6);
        lamp.addColorStop(0, rgba(accent, 0.35 * inten));
        lamp.addColorStop(1, rgba(accent, 0));
        ctx.fillStyle = lamp;
        ctx.fillRect(0, bgH * 0.5, bgW, bgH * 0.5);

        ctx.lineWidth = 1.2;
        ctx.strokeStyle = rgba(moon, 0.28 * inten);
        ctx.beginPath();
        bgDrops.forEach(d => {
            d.y += d.spd * speed;
            d.x += d.spd * speed * 0.35;
            if (d.y > bgH) { d.y = -d.len; d.x = Math.random() * bgW; }
            if (d.x > bgW) d.x = 0;
            ctx.moveTo(d.x, d.y);
            ctx.lineTo(d.x - d.len * 0.35, d.y - d.len);
        });
        ctx.stroke();
    }

    // ============================================================
    // Public API
    // ============================================================
    return {
        init: function(elements, state, saveState) {
            window.bgElements = elements;
            window.bgState = state;
            window.bgSaveState = saveState;
            bgCtx = elements['bg-canvas'].getContext('2d');
            window.addEventListener('resize', resizeBgCanvas);
            document.addEventListener('visibilitychange', handleBgVisibility);
            window.addEventListener('mousemove', e => {
                bgMouse.x = (e.clientX / window.innerWidth) * 2 - 1;
                bgMouse.y = (e.clientY / window.innerHeight) * 2 - 1;
            }, { passive: true });
            applyBgMode();
            resizeBgCanvas();
            startBgLoop();
        },
        bind: function(elements) {
            window.bgElements = elements;
            elements['btn-bg'].addEventListener('click', (e) => {
                e.stopPropagation();
                elements['bg-popover'].classList.toggle('hidden');
            });
            document.addEventListener('click', (e) => {
                if (!elements['bg-popover'].contains(e.target) && e.target !== elements['btn-bg']) {
                    elements['bg-popover'].classList.add('hidden');
                }
            });
            document.querySelectorAll('.bg-mode-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    window.bgState.bg.mode = btn.dataset.bg;
                    window.bgSaveState();
                    applyBgMode();
                });
            });
            elements['bg-intensity'].addEventListener('input', e => {
                window.bgState.bg.intensity = parseInt(e.target.value) / 100;
                elements['bg-intensity-val'].textContent = e.target.value + '%';
                window.bgSaveState();
            });
            elements['bg-blur'].addEventListener('input', e => {
                window.bgState.bg.blur = parseInt(e.target.value);
                elements['bg-blur-val'].textContent = e.target.value + 'px';
                applyCustomFilter();
                window.bgSaveState();
            });
            elements['bg-dim'].addEventListener('input', e => {
                window.bgState.bg.dim = parseInt(e.target.value);
                elements['bg-dim-val'].textContent = e.target.value + '%';
                elements['bg-dim-overlay'].style.opacity = window.bgState.bg.dim / 100;
                window.bgSaveState();
            });
            elements['bg-file'].addEventListener('change', e => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const url = URL.createObjectURL(file);
                window.bgState.bg.customSrc = url;
                window.bgState.bg.customType = file.type.startsWith('video') ? 'video' : 'image';
                applyBgMode();
                window.bgSaveState();
            });
        }
    };
})();