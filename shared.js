(() => {
  'use strict';

  const MSH = {};

  // ── Store: prefix all localStorage keys with in-memory fallback for file:// ────────
  MSH.store = (prefix) => {
    const p = `${prefix}_`;
    const memory = new Map();
    let lsAvailable = null;
    const checkLS = () => {
      if (lsAvailable !== null) return lsAvailable;
      try { localStorage.setItem('__ls_test', '1'); localStorage.removeItem('__ls_test'); lsAvailable = true; }
      catch { lsAvailable = false; }
      return lsAvailable;
    };
    return {
      get: (k, def = null) => {
        if (checkLS()) {
          try { const v = localStorage.getItem(p + k); return v ? JSON.parse(v) : def; }
          catch { return def; }
        }
        return memory.has(p + k) ? JSON.parse(memory.get(p + k)) : def;
      },
      set: (k, v) => {
        const key = p + k, val = JSON.stringify(v);
        if (checkLS()) { try { localStorage.setItem(key, val); } catch {} }
        else { memory.set(key, val); }
      },
      del: (k) => {
        const key = p + k;
        if (checkLS()) { try { localStorage.removeItem(key); } catch {} }
        else { memory.delete(key); }
      },
      keys: () => {
        if (checkLS()) { return Object.keys(localStorage).filter(k => k.startsWith(p)).map(k => k.slice(p.length)); }
        return [...memory.keys()].filter(k => k.startsWith(p)).map(k => k.slice(p.length));
      },
      clear: () => { MSH.store(prefix).keys().forEach(k => MSH.store(prefix).del(k)); }
    };
  };

  // ── Audio: lazy AudioContext + clickless beep ──────────────────────────────
  MSH.audio = (() => {
    let ctx = null, unlocked = false;
    const ensure = () => {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (!unlocked && ctx.state === 'suspended') {
        const unlock = () => { ctx.resume(); unlocked = true; document.removeEventListener('pointerdown', unlock); document.removeEventListener('keydown', unlock); };
        document.addEventListener('pointerdown', unlock, { once: true, passive: true });
        document.addEventListener('keydown', unlock, { once: true, passive: true });
      }
      return ctx;
    };
    return {
      ctx: () => ensure(),
      beep: (freq = 880, dur = 0.08, type = 'sine', vol = 0.12) => {
        const c = ensure(); if (!c) return;
        const t = c.currentTime;
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = type; o.frequency.value = freq;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(c.destination);
        o.start(t); o.stop(t + dur + 0.02);
      },
      chime: () => { MSH.audio.beep(880, 0.15, 'sine', 0.15); setTimeout(() => MSH.audio.beep(1320, 0.15, 'sine', 0.12), 120); },
      buzzer: () => { MSH.audio.beep(220, 0.4, 'square', 0.18); }
    };
  })();

  // ── Canvas: responsive, DPR-capped, ~30 FPS, hidden-pause, hit-testing ────
  MSH.canvas = (canvasEl, onDraw) => {
    if (typeof canvasEl === 'string') canvasEl = document.getElementById(canvasEl);
    if (!(canvasEl instanceof Element)) canvasEl = document.createElement('canvas');
    let raf = 0, last = 0, paused = false;
    const resize = () => {
      const r = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvasEl.getBoundingClientRect();
      canvasEl.width = Math.max(1, Math.floor(rect.width * r));
      canvasEl.height = Math.max(1, Math.floor(rect.height * r));
      canvasEl.style.width = rect.width + 'px';
      canvasEl.style.height = rect.height + 'px';
    };
    const loop = (now) => {
      if (!paused && now - last >= 33) { last = now; onDraw(canvasEl.getContext('2d')); }
      raf = requestAnimationFrame(loop);
    };
    const ro = new ResizeObserver(resize);
    if (canvasEl instanceof Element) ro.observe(canvasEl);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => { paused = document.hidden; });
    resize(); raf = requestAnimationFrame(loop);
    return {
      init: (drawFn) => { onDraw = drawFn; },
      destroy: () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('resize', resize); },
      getPoint: (e) => {
        const rect = canvasEl.getBoundingClientRect();
        const r = Math.min(window.devicePixelRatio || 1, 1.5);
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return { x: (clientX - rect.left) * r, y: (clientY - rect.top) * r, rawX: clientX - rect.left, rawY: clientY - rect.top };
      },
      pause: () => { paused = true; },
      resume: () => { paused = false; }
    };
  };

  // ── Toast: floating Arabic notification ───────────────────────────────────
  MSH.toast = (text) => {
    let el = document.querySelector('.msh-toast');
    if (!el) { el = document.createElement('div'); el.className = 'msh-toast'; document.body.appendChild(el); }
    el.textContent = text;
    el.classList.add('msh-toast--show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('msh-toast--show'), 2500);
  };

  // ── Copy: Clipboard API with execCommand fallback for file:// ─────────────
  MSH.copy = async (text) => {
    try { await navigator.clipboard.writeText(text); MSH.toast('✅ نُسخ إلى الحافظة'); return true; }
    catch {
      try {
        const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        MSH.toast('✅ نُسخ إلى الحافظة'); return true;
      } catch { MSH.toast('❌ فشل النسخ'); return false; }
    }
  };

  window.MSH = MSH;
})();