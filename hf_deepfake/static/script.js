/* ═══════════════════════════════════════════════════════════════
   DeepScan — script.js
   Wires the redesigned UI to the existing Flask endpoints:
     POST /predict_image
     POST /predict_video
   Adds: multi-face display, frame timeline, chat assistant (Ollama).
═══════════════════════════════════════════════════════════════ */

'use strict';

// ── Helpers ─────────────────────────────────────────────────
const $  = id => document.getElementById(id);
const pct = v  => `${Math.round(v * 100)}%`;
const fmt = v  => (v * 100).toFixed(1) + '%';
function fmtBytes(b) {
    if (b < 1024)        return b + ' B';
    if (b < 1048576)     return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
}

// ── State ────────────────────────────────────────────────────
let currentFile   = null;
let lastResult    = null;   // last API response, used by chat
let ollamaOnline  = false;

// ════════════════════════════════════════════════════════════
//  MODEL HEALTH CHECK
// ════════════════════════════════════════════════════════════
async function checkModelHealth() {
    const dot  = $('model-status-dot');
    const text = $('model-status-text');
    dot.className  = 'status-dot loading';
    text.textContent = 'Connecting…';
    try {
        const r = await fetch('/health');
        if (r.ok) {
            const d = await r.json();
            dot.className    = 'status-dot online';
            text.textContent = `Model ready · ${d.device ?? 'cpu'}`;
        } else {
            throw new Error('non-ok');
        }
    } catch {
        dot.className    = 'status-dot offline';
        text.textContent = 'Model unavailable';
    }
}

// ════════════════════════════════════════════════════════════
//  OLLAMA HEALTH CHECK  (best-effort, no CORS error shown)
// ════════════════════════════════════════════════════════════
async function checkOllamaHealth() {
    const dot  = $('ollama-dot');
    const text = $('ollama-status-text');
    try {
        // Ollama exposes GET /api/tags at port 11434
        const r = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(2000) });
        if (r.ok) {
            ollamaOnline = true;
            dot.className    = 'status-dot online';
            text.textContent = 'Ollama online';
            // enable chat only after a result exists (enableChat checks lastResult)
            if (lastResult) enableChat();
        } else {
            throw new Error();
        }
    } catch {
        ollamaOnline = false;
        dot.className    = 'status-dot offline';
        text.textContent = 'Ollama offline';
    }
}

// ════════════════════════════════════════════════════════════
//  DROP ZONE
// ════════════════════════════════════════════════════════════
const uploadArea   = $('upload-area');
const fileInput    = $('file-upload');
const dzIdle       = $('dz-idle');
const dzReady      = $('dz-ready');
const dzFileName   = $('dz-file-name');
const dzFileSize   = $('dz-file-size');
const dzRemove     = $('dz-remove');
const mediaPreview = $('media-preview');
const imagePreview = $('image-preview');
const videoPreview = $('video-preview');
const videoOptions = $('video-options');

// Drag events
['dragenter','dragover','dragleave','drop'].forEach(evt =>
    uploadArea.addEventListener(evt, e => { e.preventDefault(); e.stopPropagation(); })
);
['dragenter','dragover'].forEach(evt =>
    uploadArea.addEventListener(evt, () => uploadArea.classList.add('drag-over'))
);
['dragleave','drop'].forEach(evt =>
    uploadArea.addEventListener(evt, () => uploadArea.classList.remove('drag-over'))
);
uploadArea.addEventListener('drop', e => acceptFiles(e.dataTransfer.files));
fileInput.addEventListener('change', function() { acceptFiles(this.files); });

function acceptFiles(files) {
    if (!files || files.length === 0) return;
    const f = files[0];
    if (!f.type.startsWith('image/') && !f.type.startsWith('video/')) {
        showError('Unsupported file type. Please upload an image or video.');
        return;
    }
    currentFile = f;
    showFileReady(f);
    showMediaPreview(f);
    videoOptions.classList.toggle('hidden', !f.type.startsWith('video/'));
    // Reset results area
    showIdleState();
    lastResult = null;
    disableChat();
    $('analyze-btn').disabled = false;
}

function showFileReady(f) {
    dzIdle.classList.add('hidden');
    dzReady.classList.remove('hidden');
    dzFileName.textContent = f.name.length > 28 ? f.name.slice(0, 25) + '…' : f.name;
    dzFileSize.textContent = fmtBytes(f.size);
}

function showMediaPreview(f) {
    const url = URL.createObjectURL(f);
    if (f.type.startsWith('video/')) {
        imagePreview.classList.add('hidden');
        imagePreview.src = '';
        videoPreview.classList.remove('hidden');
        videoPreview.src = url;
        videoPreview.load();
    } else {
        videoPreview.classList.add('hidden');
        videoPreview.src = '';
        imagePreview.classList.remove('hidden');
        imagePreview.src = url;
    }
    mediaPreview.classList.remove('hidden');
}

dzRemove.addEventListener('click', e => {
    e.stopPropagation();      // don't re-open file picker
    resetUpload();
});

function resetUpload() {
    currentFile = null;
    fileInput.value = '';
    dzReady.classList.add('hidden');
    dzIdle.classList.remove('hidden');
    imagePreview.src = '';
    videoPreview.src = '';
    mediaPreview.classList.add('hidden');
    videoOptions.classList.add('hidden');
    $('analyze-btn').disabled = true;
    showIdleState();
    lastResult = null;
    disableChat();
}

// ── Video option sliders ─────────────────────────────────────
function wireSlider(inputId, labelId, decimals = 0) {
    const inp = $(inputId);
    const lbl = $(labelId);
    inp.addEventListener('input', () => {
        lbl.textContent = decimals ? parseFloat(inp.value).toFixed(decimals) : inp.value;
    });
}
wireSlider('opt-sample', 'sample-val');
wireSlider('opt-max',    'max-val');
wireSlider('opt-thresh', 'thresh-val', 2);

// ════════════════════════════════════════════════════════════
//  ANALYZE BUTTON
// ════════════════════════════════════════════════════════════
$('analyze-btn').addEventListener('click', async () => {
    if (!currentFile) return;
    setAnalyzing(true);

    const isVideo  = currentFile.type.startsWith('video/');
    const endpoint = isVideo ? '/predict_video' : '/predict_image';
    const form     = new FormData();
    form.append('file', currentFile);

    if (isVideo) {
        form.append('sample_every_n', $('opt-sample').value || 15);
        form.append('max_samples',    $('opt-max').value    || 30);
        form.append('threshold',      $('opt-thresh').value || 0.5);
    }

    try {
        const res = await fetch(endpoint, { method: 'POST', body: form });
        if (!res.ok) {
            const msg = await res.text();
            throw new Error(msg || `HTTP ${res.status}`);
        }
        const data = await res.json();
        lastResult = { ...data, _isVideo: isVideo, _filename: currentFile.name };
        renderResults(data, isVideo);
        if (ollamaOnline) enableChat();
        postWelcomeMessage(data, isVideo);
    } catch (err) {
        showError('Analysis failed: ' + err.message);
    } finally {
        setAnalyzing(false);
    }
});

function setAnalyzing(on) {
    const btn     = $('analyze-btn');
    const btnText = btn.querySelector('.btn-text');
    const spinner = $('btn-spinner');
    btn.disabled        = on;
    btnText.textContent = on ? 'Analyzing…' : 'Run Analysis';
    spinner.classList.toggle('hidden', !on);
}

// ════════════════════════════════════════════════════════════
//  RESULTS RENDERING
// ════════════════════════════════════════════════════════════
function showIdleState() {
    $('idle-state').classList.remove('hidden');
    $('results-zone').classList.add('hidden');
}

function renderResults(data, isVideo) {
    $('idle-state').classList.add('hidden');
    const zone = $('results-zone');
    zone.classList.remove('hidden');

    // ── Score ──
    const score = isVideo
        ? (data.mean_smoothed ?? data.mean_raw ?? 0)
        : (data.fake_score ?? 0);
    const clamped = Math.min(Math.max(score, 0), 1);
    const isFake  = data.verdict === 'FAKE';

    // ── Verdict Banner ──
    const banner = $('verdict-banner');
    banner.className = 'verdict-banner ' + (isFake ? 'fake' : 'real');
    $('verdict-value').textContent = data.verdict ?? (isFake ? 'FAKE' : 'REAL');
    $('fake-pct').textContent = fmt(clamped);
    // needle: left% corresponds to fake score (0% = fully real, 100% = fully fake)
    $('verdict-needle').style.left = pct(clamped);

    // ── Stats Row ──
    const frames = Array.isArray(data.frames) ? data.frames : [];
    $('stat-faces-num').textContent  = deriveFaceCount(data, frames);
    $('stat-frames-num').textContent = data.sampled_frames ?? (isVideo ? frames.length : 1);
    $('stat-max-score').textContent  = data.max_raw != null
        ? fmt(data.max_raw) : fmt(clamped);
    $('stat-median').textContent     = data.median_raw != null
        ? fmt(data.median_raw) : fmt(clamped);

    // ── Per-Face Cards ──
    renderFaceCards(data, frames, isFake, clamped);

    // ── Frame Timeline ──
    if (isVideo && frames.length > 0) {
        renderTimeline(frames);
        $('frame-timeline-block').classList.remove('hidden');
    } else {
        $('frame-timeline-block').classList.add('hidden');
    }

    // ── Evidence note ──
    updateEvidenceNote(data, isFake, clamped, frames.length);

    // scroll into view smoothly
    zone.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ── Face count heuristic ─────────────────────────────────────
function deriveFaceCount(data, frames) {
    // If the backend ever returns face_count directly, use it
    if (typeof data.face_count === 'number') return data.face_count;
    // For current single-face backend: 1 if any frames sampled, else 0
    if (frames.length > 0) return 1;
    if (data.fake_score != null) return 1;
    return 0;
}

// ── Per-face cards ───────────────────────────────────────────
function renderFaceCards(data, frames, isFake, overallScore) {
    const grid = $('face-grid');
    const note = $('face-note');
    grid.innerHTML = '';

    // Check if backend sends per_faces array (future multi-face support)
    const faces = Array.isArray(data.per_faces) ? data.per_faces : null;

    if (faces && faces.length > 0) {
        note.textContent = `${faces.length} face${faces.length > 1 ? 's' : ''} found`;
        faces.forEach((face, i) => {
            grid.appendChild(buildFaceCard(i + 1, face.fake_score, face.verdict));
        });
    } else {
        // Current single-face backend: synthesize one card from overall score
        note.textContent = '1 face analysed (single-face mode)';
        grid.appendChild(buildFaceCard(1, overallScore, isFake ? 'FAKE' : 'REAL'));
    }
}

function buildFaceCard(index, fakeScore, verdict) {
    const isFake  = verdict === 'FAKE';
    const cls     = isFake ? 'fake' : 'real';
    const card    = document.createElement('div');
    card.className = `face-card ${cls}`;
    card.innerHTML = `
        <div class="face-card-header">
            <span class="face-id">Face #${index}</span>
            <span class="face-verdict-chip ${cls}">${verdict}</span>
        </div>
        <div class="face-score-bar-wrap">
            <div class="face-score-track">
                <div class="face-score-fill ${cls}" style="width:${pct(fakeScore)}"></div>
            </div>
        </div>
        <div>
            <div class="face-score-num">${fmt(fakeScore)}</div>
            <div class="face-score-sublabel">fake confidence</div>
        </div>`;
    return card;
}

// ── Frame timeline ───────────────────────────────────────────
function renderTimeline(frames) {
    const chart = $('timeline-chart');
    chart.innerHTML = '';

    // Find max for relative height scaling
    const maxScore = Math.max(...frames.map(f => f.fake_score), 0.001);

    frames.forEach(fr => {
        const bar = document.createElement('div');
        const heightPct = Math.max((fr.fake_score / maxScore) * 100, 4);
        const isFake = fr.fake_score >= 0.5;
        bar.className = `timeline-bar ${isFake ? 'fake' : 'real'}`;
        bar.style.height = heightPct + '%';
        bar.title = `Frame ${fr.frame_number}: ${fmt(fr.fake_score)}`;
        chart.appendChild(bar);
    });

    $('timeline-last-frame').textContent =
        'Frame ' + frames[frames.length - 1].frame_number;
}

// ── Evidence note ────────────────────────────────────────────
function updateEvidenceNote(data, isFake, score, frameCount) {
    const el = $('evidence-note-text');
    if (score > 0.4 && score < 0.6) {
        el.textContent = `Confidence is borderline (${fmt(score)}). The detector is uncertain — treat this result with extra caution and seek expert review.`;
    } else if (frameCount > 0 && frameCount < 5) {
        el.textContent = `Only ${frameCount} frame${frameCount > 1 ? 's' : ''} could be sampled. More frames would give a more reliable verdict.`;
    } else {
        el.textContent = 'Results represent model estimates for human review — not conclusive proof of authenticity or manipulation.';
    }
}

// ════════════════════════════════════════════════════════════
//  CHAT ASSISTANT
// ════════════════════════════════════════════════════════════
const chatWindow = $('chat-window');
const chatInput  = $('chat-input');
const chatSend   = $('chat-send');

function enableChat() {
    chatInput.disabled = false;
    chatSend.disabled  = false;
    chatInput.placeholder = 'Ask about the analysis…';
}
function disableChat() {
    chatInput.disabled = true;
    chatSend.disabled  = true;
    chatInput.placeholder = 'Run an analysis first…';
}

// Auto-resize textarea
chatInput.addEventListener('input', () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 100) + 'px';
});

// Send on Enter (Shift+Enter = newline)
chatInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChat();
    }
});
chatSend.addEventListener('click', sendChat);

async function sendChat() {
    const text = chatInput.value.trim();
    if (!text || chatInput.disabled) return;

    appendMessage('user', text);
    chatInput.value = '';
    chatInput.style.height = 'auto';

    const typingEl = appendTyping();

    try {
        const reply = await queryOllama(text);
        typingEl.remove();
        appendMessage('assistant', reply);
    } catch (err) {
        typingEl.remove();
        appendMessage('assistant', '⚠ Could not reach the assistant. ' + err.message);
    }
}

function appendMessage(role, text) {
    const wrap = document.createElement('div');
    wrap.className = `chat-msg ${role}`;
    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = text;
    wrap.appendChild(bubble);
    chatWindow.appendChild(wrap);
    chatWindow.scrollTop = chatWindow.scrollHeight;
    return wrap;
}

function appendTyping() {
    const wrap = document.createElement('div');
    wrap.className = 'chat-msg assistant msg-typing';
    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.innerHTML = '<div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>';
    wrap.appendChild(bubble);
    chatWindow.appendChild(wrap);
    chatWindow.scrollTop = chatWindow.scrollHeight;
    return wrap;
}

// ── Ollama API ───────────────────────────────────────────────
async function queryOllama(userQuestion) {
    // Build a context summary from the last result
    const ctx = buildResultContext(lastResult);

    const systemPrompt = `You are DeepScan Assistant, a helpful explainer for a deepfake detection tool.
You have access to the following detection result:

${ctx}

Your job is to explain the result clearly and answer user questions about it.
Rules:
- Do NOT change or second-guess the detector's verdict.
- Keep answers concise (2-4 sentences unless more detail is asked for).
- If asked something outside the detection result, say you can only discuss the analysis.
- Do not make up face counts or scores not present in the data.`;

    const payload = {
        model:  'llama3',       // user can change their local model name
        stream: false,
        messages: [
            { role: 'system',    content: systemPrompt },
            { role: 'user',      content: userQuestion }
        ]
    };

    const res = await fetch('http://localhost:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000)
    });

    if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);
    const data = await res.json();
    return data?.message?.content?.trim() ?? 'No response from model.';
}

function buildResultContext(r) {
    if (!r) return 'No analysis result available yet.';
    const lines = [
        `File: ${r._filename ?? 'unknown'}`,
        `Type: ${r._isVideo ? 'video' : 'image'}`,
        `Verdict: ${r.verdict}`,
        `Fake score: ${fmt(r.fake_score ?? r.mean_smoothed ?? r.mean_raw ?? 0)}`,
    ];
    if (r._isVideo) {
        lines.push(`Sampled frames: ${r.sampled_frames ?? '?'}`);
        lines.push(`Mean smoothed score: ${r.mean_smoothed != null ? fmt(r.mean_smoothed) : '?'}`);
        lines.push(`Median score: ${r.median_raw != null ? fmt(r.median_raw) : '?'}`);
        lines.push(`Max score: ${r.max_raw != null ? fmt(r.max_raw) : '?'}`);
        lines.push(`% frames above 0.5: ${r['percent_above_0.5_raw'] != null ? pct(r['percent_above_0.5_raw']) : '?'}`);
    }
    if (Array.isArray(r.per_faces) && r.per_faces.length > 0) {
        lines.push(`Faces detected: ${r.per_faces.length}`);
        r.per_faces.forEach((f, i) =>
            lines.push(`  Face ${i+1}: ${f.verdict} (${fmt(f.fake_score)})`));
    } else {
        lines.push('Faces detected: 1 (single-face mode)');
    }
    return lines.join('\n');
}

// ── Post-analysis welcome message ────────────────────────────
function postWelcomeMessage(data, isVideo) {
    const score   = isVideo
        ? (data.mean_smoothed ?? data.mean_raw ?? 0)
        : (data.fake_score ?? 0);
    const pctStr  = fmt(Math.min(Math.max(score, 0), 1));
    const verdict = data.verdict;
    const type    = isVideo ? 'video' : 'image';

    const msg = ollamaOnline
        ? `Analysis complete. The ${type} was classified as **${verdict}** with ${pctStr} fake confidence. Ask me anything about this result.`
        : `Analysis complete — ${verdict} (${pctStr} fake confidence). To ask questions, start Ollama locally and refresh.`;

    // Replace the welcome bubble with this result summary
    const welcome = $('chat-welcome');
    if (welcome) {
        welcome.querySelector('.msg-bubble').textContent = msg.replace(/\*\*/g, '');
        welcome.id = '';    // detach the id so it isn't replaced again
    } else {
        appendMessage('assistant', msg.replace(/\*\*/g, ''));
    }
    chatWindow.scrollTop = chatWindow.scrollHeight;
}

// ════════════════════════════════════════════════════════════
//  ERROR DISPLAY
// ════════════════════════════════════════════════════════════
function showError(msg) {
    // Show inside results zone as a plain evidence note
    $('idle-state').classList.add('hidden');
    const zone = $('results-zone');
    zone.classList.remove('hidden');
    // wipe previous content and show error note
    zone.innerHTML = `
        <div class="evidence-note" style="border-color:#ef4444">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <span>${msg}</span>
        </div>`;
}

// ════════════════════════════════════════════════════════════
//  INIT
// ════════════════════════════════════════════════════════════
checkModelHealth();
checkOllamaHealth();
