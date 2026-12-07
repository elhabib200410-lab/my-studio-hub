// State
const state = {
    mode: 'continuous', // continuous | pomodoro
    subject: '',
    reward: 'جائزتي بعد 4 ساعات',
    theme: 'midnight',
    isRunning: false,
    startTimestamp: null,
    focusedTodayMs: 0,
    lastTickTimestamp: null,
    activeMilestone: 0, // 0..4
    pomodorosCompleted: 0,
    waterCount: 0,
    lastWaterTime: 0,
    history: {}, // key YYYY-MM-DD -> { ms: number }
    brainDump: [], // {id, text, done}
    bg: {
        mode: 'orb', // orb | rain | custom | none
        intensity: 0.7,
        blur: 4,
        dim: 30,
        customSrc: null,
        customType: null // image | video
    },
    prefs: {
        soundMaster: false,
        autoFade: true,
        volRain: 0,
        volBrown: 0,
        volAmbient: 0,
        pomoStudy: 25,
        pomoBreak: 5
    }
};

// Audio Contexts & Nodes
let audioCtx = null;
let gainNodes = {};
let soundNodes = {};
let isAudioInitialized = false;

// DOM Elements cache
const el = {};

document.addEventListener('DOMContentLoaded', () => {
    cacheElements();
    loadState();
    initUI();
    requestAnimationFrame(loop);
    requestNotificationPermission();
});

function cacheElements() {
    const ids = [
        'btn-stats', 'btn-brain-dump', 'btn-settings', 'mode-continuous', 'mode-pomodoro',
        'water-tracker', 'water-count', 'btn-zen', 'current-subject', 'roadmap-progress',
        'timer-val', 'progress-bar', 'pomodoro-badge', 'pomo-count', 'btn-toggle', 'btn-reset',
        'reward-input', 'mixer-bar', 'mixer-toggle', 'audio-master-toggle', 'auto-fade-check',
        'vol-rain', 'vol-brown', 'vol-ambient', 'modal-overlay',
        'm1-modal', 'm1-timer', 'm1-done',
        'm2-modal', 'tasbeeh-val', 'tasbeeh-progress', 'btn-tasbeeh', 'm2-done',
        'm3-modal', 'm3-timer', 'm3-done',
        'm4-modal', 'reward-display', 'm4-close', 'confetti-canvas',
        'stats-modal', 'streak-val', 'today-total', 'heatmap', 'btn-copy-obsidian', 'stats-close',
        'brain-dump-modal', 'dump-text', 'btn-add-dump', 'dump-list', 'btn-clear-dump', 'dump-close',
        'settings-modal', 'theme-select', 'pomo-study', 'pomo-break', 'btn-test-menu', 'settings-close',
        'test-menu-modal', 'test-menu-close',
        'bg-container', 'bg-canvas', 'bg-image', 'bg-video', 'bg-dim-overlay',
        'btn-bg', 'bg-popover', 'bg-intensity', 'bg-intensity-val',
        'bg-file', 'bg-blur', 'bg-blur-val', 'bg-dim', 'bg-dim-val',
        'bg-opt-intensity', 'bg-opt-custom'
    ];
    ids.forEach(id => { const elem = document.getElementById(id); if (elem) el[id] = elem; else console.warn(`Missing element: ${id}`); });
}

function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
}

function loadState() {
    const saved = localStorage.getItem('studyTimerState');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            Object.assign(state, parsed);
            if (state.isRunning && state.startTimestamp) {
                // Recovered active session - use Date.now() delta to catch up
                const now = Date.now();
                const elapsed = now - state.lastTickTimestamp;
                if (elapsed > 0 && elapsed < 86400000) { // max 24h
                    state.focusedTodayMs += elapsed;
                }
                state.lastTickTimestamp = now;
            } else {
                state.startTimestamp = null;
            }
        } catch (e) {
            console.warn('localStorage load failed:', e);
        }
    }
}

function saveState() {
    try {
        localStorage.setItem('studyTimerState', JSON.stringify(state));
    } catch (e) {
        console.warn('localStorage save failed:', e);
    }
}

function initUI() {
    document.body.className = `theme-${state.theme}`;
    el['theme-select'].value = state.theme;
    el['current-subject'].value = state.subject;
    el['reward-input'].value = state.reward;
    el['auto-fade-check'].checked = state.prefs.autoFade;
    el['vol-rain'].value = state.prefs.volRain;
    el['vol-brown'].value = state.prefs.volBrown;
    el['vol-ambient'].value = state.prefs.volAmbient;
    el['pomo-study'].value = state.prefs.pomoStudy;
    el['pomo-break'].value = state.prefs.pomoBreak;
    el['water-count'].textContent = state.waterCount;
    el['pomo-count'].textContent = state.pomodorosCompleted;
    el['pomodoro-badge'].classList.toggle('hidden', state.mode !== 'pomodoro');

    setMode(state.mode);
    updateTimerUI();
    renderBrainDump();
    bindEvents();
    window.StudyBG.init(el, state, saveState);
}

function bindEvents() {
    window.StudyBG.bind(el);
    el['current-subject'].addEventListener('input', e => { state.subject = e.target.value; saveState(); });
    el['reward-input'].addEventListener('input', e => { state.reward = e.target.value; saveState(); });
    el['btn-toggle'].addEventListener('click', toggleTimer);
    el['btn-reset'].addEventListener('click', resetTimer);
    el['mode-continuous'].addEventListener('click', () => setMode('continuous'));
    el['mode-pomodoro'].addEventListener('click', () => setMode('pomodoro'));

    el['water-tracker'].addEventListener('click', () => {
        state.waterCount++;
        state.lastWaterTime = Date.now();
        el['water-count'].textContent = state.waterCount;
        el['water-tracker'].classList.remove('pulse');
        saveState();
    });

    el['btn-zen'].addEventListener('click', toggleZen);
    el['mixer-toggle'].addEventListener('click', () => el['mixer-bar'].classList.toggle('collapsed'));
    el['audio-master-toggle'].addEventListener('click', toggleAudioMaster);
    el['auto-fade-check'].addEventListener('change', e => { state.prefs.autoFade = e.target.checked; saveState(); });

    ['vol-rain', 'vol-brown', 'vol-ambient'].forEach(id => {
        el[id].addEventListener('input', e => {
            ensureAudioContext();
            const val = parseFloat(e.target.value);
            const map = { 'vol-rain': 'volRain', 'vol-brown': 'volBrown', 'vol-ambient': 'volAmbient' };
            state.prefs[map[id]] = val;
            updateAudioGain(id.replace('vol-', ''), val);
            saveState();
        });
    });

    // Modals buttons
    el['btn-stats'].addEventListener('click', openStats);
    el['stats-close'].addEventListener('click', closeModal);
    el['btn-copy-obsidian'].addEventListener('click', copyObsidianSummary);

    el['btn-brain-dump'].addEventListener('click', openBrainDump);
    el['dump-close'].addEventListener('click', closeModal);
    el['btn-add-dump'].addEventListener('click', addDumpItem);
    el['btn-clear-dump'].addEventListener('click', clearCompletedDumps);

    el['btn-settings'].addEventListener('click', openSettings);
    el['settings-close'].addEventListener('click', () => {
        state.theme = el['theme-select'].value;
        state.prefs.pomoStudy = parseInt(el['pomo-study'].value) || 25;
        state.prefs.pomoBreak = parseInt(el['pomo-break'].value) || 5;
        document.body.className = `theme-${state.theme}`;
        saveState();
        closeModal();
    });
    el['theme-select'].addEventListener('change', e => {
        document.body.className = `theme-${e.target.value}`;
    });

    el['btn-test-menu'].addEventListener('click', () => openModal('test-menu-modal'));
    el['test-menu-close'].addEventListener('click', () => openModal('settings-modal'));

    // Milestone done buttons
    el['m1-done'].addEventListener('click', () => closeModal(true));
    el['m2-done'].addEventListener('click', () => closeModal(true));
    el['m3-done'].addEventListener('click', () => closeModal(true));
    el['m4-close'].addEventListener('click', () => closeModal(false));

    el['btn-tasbeeh'].addEventListener('click', incrementTasbeeh);
    document.addEventListener('keydown', e => {
        if (e.code === 'Space' && !el['m2-modal'].classList.contains('hidden')) {
            e.preventDefault();
            incrementTasbeeh();
        }
        if (e.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
            toggleZen();
        }
    });

    document.querySelectorAll('.break-presets button').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.break-presets button').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            state.activeBreakMins = parseInt(e.target.dataset.time);
            el['m3-timer'].textContent = formatTime(state.activeBreakMins * 60, false);
            state.breakEndTime = Date.now() + state.activeBreakMins * 60000;
        });
    });
}

function setMode(newMode) {
    state.mode = newMode;
    el['mode-continuous'].classList.toggle('active', newMode === 'continuous');
    el['mode-pomodoro'].classList.toggle('active', newMode === 'pomodoro');
    el['pomodoro-badge'].classList.toggle('hidden', newMode !== 'pomodoro');
    state.currentPomoPhase = 'study';
    state.pomoEndTime = null;
    resetTimer();
}

function toggleTimer() {
    state.isRunning = !state.isRunning;
    if (state.isRunning) {
        state.startTimestamp = Date.now();
        state.lastTickTimestamp = Date.now();
        el['btn-toggle'].textContent = 'إيقاف مؤقت';
        setAudioFade(1);
    } else {
        el['btn-toggle'].textContent = 'استئناف';
        setAudioFade(0.3);
    }
    saveState();
}

function resetTimer() {
    state.isRunning = false;
    state.startTimestamp = null;
    state.focusedTodayMs = 0;
    state.activeMilestone = 0;
    state.currentPomoPhase = 'study';
    state.pomoEndTime = null;
    state.lastTickTimestamp = null;
    el['btn-toggle'].textContent = 'ابدأ التركيز';
    saveState();
    updateTimerUI();
}

function loop() {
    if (state.isRunning) {
        const now = Date.now();
        const delta = now - state.lastTickTimestamp;
        state.lastTickTimestamp = now;
        state.focusedTodayMs += delta;

        const todayKey = getTodayKey();
        if (!state.history[todayKey]) state.history[todayKey] = { ms: 0 };
        state.history[todayKey].ms = state.focusedTodayMs;

        // Pomodoro logic check
        if (state.mode === 'pomodoro' && state.pomoEndTime && now >= state.pomoEndTime) {
            handlePomodoroEnd();
        }

        // Milestone logic check
        checkMilestones();

        // Hydration check (40 mins = 2400000 ms)
        if (now - state.lastWaterTime >= 2400000) {
            el['water-tracker'].classList.add('pulse');
        }

        updateTimerUI();
        saveState();
    }
    requestAnimationFrame(loop);
}

function handlePomodoroEnd() {
    if (state.currentPomoPhase === 'study') {
        state.pomodorosCompleted++;
        el['pomo-count'].textContent = state.pomodorosCompleted;
        state.currentPomoPhase = 'break';
        state.pomoEndTime = Date.now() + state.prefs.pomoBreak * 60000;
        playChime();
        showNotification('انتهى وقت التركيز!', 'حان وقت البريك ☕');
        if (state.prefs.autoFade) setAudioFade(0.3);
    } else {
        state.currentPomoPhase = 'study';
        state.pomoEndTime = Date.now() + state.prefs.pomoStudy * 60000;
        playChime();
        showNotification('انتهى البريك!', 'حان وقت العودة للمذاكرة 💪');
        if (state.prefs.autoFade) setAudioFade(1);
    }
}

function checkMilestones() {
    const hours = state.focusedTodayMs / 3600000;
    let triggered = false;

    // Check all milestones and catch up if multiple were passed
    for (let i = state.activeMilestone + 1; i <= 4; i++) {
        if (hours >= i) {
            state.activeMilestone = i;
            triggerMilestone(i);
            triggered = true;
            // If multiple milestones passed, trigger them sequentially
            // The first one shows modal, subsequent ones will be queued
            if (i < 4) {
                // For non-final milestones, we pause and show modal
                break;
            }
        }
    }
}

function triggerMilestone(num) {
    // Pause study time immediately
    const wasRunning = state.isRunning;
    state.isRunning = false;
    el['btn-toggle'].textContent = 'استئناف';
    if (state.prefs.autoFade) setAudioFade(0.3);

    playChime();
    const titles = {
        1: 'وقت الحركة والتمطّع 🚶‍♂️🧘‍♂️',
        2: 'الصلاة على النبي ﷺ (100 مرة) 📿',
        3: 'بريك طويل مستحق ☕🔋',
        4: 'مبروك! وقت الجائزة 🏆🎉'
    };
    showNotification(titles[num], 'اضغط للعودة للتطبيق');

    // Hide all modals first
    hideAllModals();

    if (num === 1) {
        state.m1EndTime = Date.now() + 300000; // 5 min
        el['m1-timer'].textContent = '05:00';
        openModal('m1-modal');
    } else if (num === 2) {
        state.tasbeehCount = 0;
        el['tasbeeh-val'].textContent = '0';
        el['tasbeeh-progress'].style.strokeDashoffset = 314;
        el['m2-done'].classList.add('hidden');
        openModal('m2-modal');
    } else if (num === 3) {
        state.activeBreakMins = 20;
        state.breakEndTime = Date.now() + 20 * 60000;
        el['m3-timer'].textContent = '20:00';
        openModal('m3-modal');
    } else if (num === 4) {
        el['reward-display'].textContent = state.reward;
        openModal('m4-modal');
        startConfetti();
    }
}

function closeModal(resume = true) {
    el['modal-overlay'].classList.add('hidden');
    hideAllModals();
    if (resume) {
        state.isRunning = true;
        state.startTimestamp = Date.now();
        state.lastTickTimestamp = Date.now();
        el['btn-toggle'].textContent = 'إيقاف مؤقت';
        if (state.mode === 'pomodoro') {
            state.currentPomoPhase = 'study';
            state.pomoEndTime = Date.now() + state.prefs.pomoStudy * 60000;
        }
        if (state.prefs.autoFade) setAudioFade(1);
    } else {
        if (state.activeMilestone === 4) {
            state.focusedTodayMs = 4 * 3600000;
        }
    }
}

function hideAllModals() {
    document.querySelectorAll('.modal-content').forEach(m => m.classList.add('hidden'));
}

function updateTimerUI() {
    const ms = state.focusedTodayMs;
    let displayMs = ms;
    let progressRatio = 0;

    if (state.mode === 'continuous') {
        displayMs = ms; // Show total elapsed time
        progressRatio = (ms % 3600000) / 3600000; // Progress within current hour
    } else {
        if (state.currentPomoPhase === 'study') {
            const rem = Math.max(0, state.pomoEndTime ? state.pomoEndTime - Date.now() : state.prefs.pomoStudy * 60000);
            displayMs = rem;
            progressRatio = 1 - (rem / (state.prefs.pomoStudy * 60000));
        } else {
            const rem = Math.max(0, state.pomoEndTime ? state.pomoEndTime - Date.now() : state.prefs.pomoBreak * 60000);
            displayMs = rem;
            progressRatio = 1 - (rem / (state.prefs.pomoBreak * 60000));
        }
    }

    if (!el['m1-modal'].classList.contains('hidden') && state.m1EndTime) {
        const rem = Math.max(0, state.m1EndTime - Date.now());
        el['m1-timer'].textContent = formatTime(rem / 1000, false);
        if (rem <= 0) el['m1-done'].focus();
    }
    if (!el['m3-modal'].classList.contains('hidden') && state.breakEndTime) {
        const rem = Math.max(0, state.breakEndTime - Date.now());
        el['m3-timer'].textContent = formatTime(rem / 1000, false);
    }

    el['timer-val'].textContent = formatTime(displayMs / 1000, state.mode === 'continuous');
    el['progress-bar'].style.strokeDashoffset = 754 * (1 - Math.min(1, Math.max(0, progressRatio)));

    const totalHours = ms / 3600000;
    el['roadmap-progress'].style.width = `${Math.min(100, (totalHours / 4) * 100)}%`;
    document.querySelectorAll('.roadmap-step').forEach((step, idx) => {
        const stepNum = idx + 1;
        step.classList.toggle('active', Math.floor(totalHours) + 1 === stepNum && totalHours < 4);
        step.classList.toggle('completed', totalHours >= stepNum);
    });
}

function formatTime(totalSeconds, showHours) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = Math.floor(totalSeconds % 60);
    if (showHours || h > 0) {
        return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function toggleZen() {
    document.body.classList.toggle('zen-mode');
}

function openModal(id) {
    hideAllModals();
    el[id].classList.remove('hidden');
    el['modal-overlay'].classList.remove('hidden');
}

function openStats() {
    el['streak-val'].textContent = `🔥 ${calculateStreak()}`;
    el['today-total'].textContent = `${(state.focusedTodayMs / 3600000).toFixed(1)}h`;
    renderHeatmap();
    openModal('stats-modal');
}

function calculateStreak() {
    let streak = 0;
    let d = new Date();
    while (true) {
        const key = d.toISOString().slice(0, 10);
        if (state.history[key] && state.history[key].ms > 0) {
            streak++;
            d.setDate(d.getDate() - 1);
        } else break;
    }
    return streak;
}

function renderHeatmap() {
    el['heatmap'].innerHTML = '';
    for (let i = 55; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const cell = document.createElement('div');
        cell.className = 'heat-cell';
        if (state.history[key] && state.history[key].ms > 0) {
            const hrs = state.history[key].ms / 3600000;
            if (hrs >= 3) cell.classList.add('heat-3');
            else if (hrs >= 2) cell.classList.add('heat-2');
            else cell.classList.add('heat-1');
        }
        el['heatmap'].appendChild(cell);
    }
}

function copyObsidianSummary() {
    const todayKey = getTodayKey();
    const totalHrs = (state.focusedTodayMs / 3600000).toFixed(2);
    const notes = state.brainDump.filter(n => !n.done).map(n => `- [ ] ${n.text}`).join('\n');
    const md = `# مذكرة المذاكرة - ${todayKey}\n\n- **المادة:** ${state.subject || 'غير محددة'}\n- **وقت التركيز:** ${totalHrs} ساعة\n- **الميلستones:** ${state.activeMilestone}/4\n- **بومودورو:** ${state.pomodorosCompleted}\n- **أكواب الماء:** ${state.waterCount}\n\n## ملاحظات (Brain Dump)\n${notes}\n`;
    navigator.clipboard.writeText(md).then(() => {
        el['btn-copy-obsidian'].textContent = 'تم النسخ بنجاح!';
        setTimeout(() => el['btn-copy-obsidian'].textContent = 'نسخ ملخص اليوم (Markdown)', 2000);
    });
}

function openBrainDump() {
    renderBrainDump();
    openModal('brain-dump-modal');
}

function renderBrainDump() {
    el['dump-list'].innerHTML = '';
    state.brainDump.forEach(item => {
        const li = document.createElement('li');
        if (item.done) li.classList.add('done');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = item.done;
        checkbox.onchange = () => { item.done = checkbox.checked; saveState(); renderBrainDump(); };
        const span = document.createElement('span');
        span.textContent = item.text;
        const del = document.createElement('button');
        del.textContent = '❌';
        del.className = 'icon-btn';
        del.onclick = () => { state.brainDump = state.brainDump.filter(i => i.id !== item.id); saveState(); renderBrainDump(); };
        li.append(checkbox, span, del);
        el['dump-list'].appendChild(li);
    });
}

function addDumpItem() {
    const txt = el['dump-text'].value.trim();
    if (txt) {
        state.brainDump.push({ id: Date.now(), text: txt, done: false });
        el['dump-text'].value = '';
        saveState();
        renderBrainDump();
    }
}

function clearCompletedDumps() {
    state.brainDump = state.brainDump.filter(i => !i.done);
    saveState();
    renderBrainDump();
}

function openSettings() {
    openModal('settings-modal');
}

function incrementTasbeeh() {
    if (state.tasbeehCount < 100) {
        state.tasbeehCount++;
        el['tasbeeh-val'].textContent = state.tasbeehCount;
        el['tasbeeh-progress'].style.strokeDashoffset = 314 * (1 - state.tasbeehCount / 100);
        if (state.tasbeehCount === 100) {
            playChime();
            el['m2-done'].classList.remove('hidden');
        }
    }
}

// --- Audio & Chimes ---
function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
    }
}
function showNotification(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body });
    }
}

function initAudio() {
    if (isAudioInitialized) return;
    window.AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!window.AudioContext) return;
    audioCtx = new AudioContext();
    isAudioInitialized = true;

    // Master Gain
    gainNodes.master = audioCtx.createGain();
    gainNodes.master.gain.value = state.prefs.soundMaster ? 1 : 0;
    gainNodes.master.connect(audioCtx.destination);

    // Rain (Noise)
    createNoise('rain', 'lowpass', 400);
    // Brown Noise
    createNoise('brown', 'lowpass', 120);
    // Ambient Pad (Oscillators)
    createAmbient();

    updateAudioGain('rain', state.prefs.volRain);
    updateAudioGain('brown', state.prefs.volBrown);
    updateAudioGain('ambient', state.prefs.volAmbient);
}

function ensureAudioContext() {
    if (!isAudioInitialized) initAudio();
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function createNoise(type, filterType, freq) {
    const bufferSize = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (type === 'brown') {
            lastOut = (lastOut + 0.02 * white) / 1.02;
            data[i] = lastOut * 3.5;
        } else {
            data[i] = white * 0.5;
        }
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = audioCtx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    const gain = audioCtx.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(gainNodes.master);
    src.start();
    gainNodes[type] = gain;
}

function createAmbient() {
    const freqs = [130.81, 164.81, 196.00]; // C3 E3 G3
    const gain = audioCtx.createGain();
    gain.gain.value = 0;
    gain.connect(gainNodes.master);
    freqs.forEach(f => {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.connect(gain);
        osc.start();
    });
    gainNodes.ambient = gain;
}

function toggleAudioMaster() {
    ensureAudioContext();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();
    state.prefs.soundMaster = !state.prefs.soundMaster;
    el['audio-master-toggle'].textContent = state.prefs.soundMaster ? '⏸️' : '▶️';
    gainNodes.master.gain.setTargetAtTime(state.prefs.soundMaster ? 1 : 0, audioCtx.currentTime, 0.5);
    saveState();
}

function updateAudioGain(type, val) {
    if (!isAudioInitialized) return;
    if (gainNodes[type]) {
        gainNodes[type].gain.setTargetAtTime(val, audioCtx.currentTime, 0.5);
    }
}

function setAudioFade(multiplier) {
    if (!isAudioInitialized) return;
    const vol = state.prefs.soundMaster ? 1 : 0;
    gainNodes.master.gain.setTargetAtTime(vol * multiplier, audioCtx.currentTime, 1.5);
}

function playChime() {
    try {
        ensureAudioContext();
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, audioCtx.currentTime); // C5
        osc.frequency.exponentialRampToValueAtTime(659.25, audioCtx.currentTime + 0.2); // E5
        gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 1.5);
        osc.start();
        osc.stop(audioCtx.currentTime + 1.5);
    } catch (e) {}
}

// --- Confetti ---
function startConfetti() {
    const canvas = el['confetti-canvas'];
    const ctx = canvas.getContext('2d');
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    const pieces = Array.from({ length: 150 }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height - canvas.height,
        r: Math.random() * 6 + 2,
        d: Math.random() * 5 + 2,
        color: `hsl(${Math.random() * 360}, 80%, 60%)`,
        tilt: Math.random() * 10 - 5
    }));
    let frame = 0;
    function draw() {
        frame++;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        pieces.forEach(p => {
            p.y += p.d;
            p.x += Math.sin(frame / 20 + p.tilt) * 1.5;
            if (p.y > canvas.height) p.y = -10;
            ctx.beginPath();
            ctx.fillStyle = p.color;
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
        });
        if (!el['m4-modal'].classList.contains('hidden') && frame < 600) {
            requestAnimationFrame(draw);
        } else {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
    }
    draw();
}

// --- Testing Functions (Global) ---
window.testMilestone = (n) => triggerMilestone(n);
window.testHydration = () => { el['water-tracker'].classList.add('pulse'); setTimeout(() => el['water-tracker'].classList.remove('pulse'), 5000); };
window.testPomoDone = () => handlePomodoroEnd();
