const MAX_VIEWERS = 6;
const ICE = { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
] };
const RATES = [1, 1.25, 1.5, 2, 0.75];
// Quality: h = chhoti side ki pixels (480 = 480p), kbps = max bitrate
const QUALITY = {
  low: { h: 360, kbps: 1000 },
  mid: { h: 480, kbps: 1800 },
  hd:  { h: 720, kbps: 3500 },
  fhd: { h: 1080, kbps: 6000 }
};
// Auto mode in 4 darjon (tier) ke beech net ke hisaab se upar-neeche hota hai
const TIERS = [QUALITY.low, QUALITY.mid, QUALITY.hd, QUALITY.fhd];
// Viewer buffer (milliseconds): zyada buffer = zyada smooth, thoda late
const BUFFER_MS = { low: 500, normal: 2000, high: 4000 };

const $ = id => document.getElementById(id);
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
function show(id) { document.querySelectorAll('.screen').forEach(s => s.hidden = s.id !== id); }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; setTimeout(() => t.hidden = true, 3000); }
function fmt(s) {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
}

/* ---------- screen on rakhna (phone so na jaye) ---------- */
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on) wakeLock = await navigator.wakeLock.request('screen');
    else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (peer)) keepAwake(true);
});

/* ---------- VLC jaisa player (host aur viewer dono ke liye) ---------- */
function makePlayer(box, mode, api) {
  box.innerHTML = `
  <div class="player">
    <video playsinline></video>
    <div class="flash"></div>
    <button class="bigplay" hidden>▶ Play dabayein</button>
    <div class="ctl">
      <div class="seekrow">
        <span class="tc">0:00</span>
        <input class="sk" type="range" min="0" max="1000" value="0">
        <span class="td">0:00</span>
      </div>
      <div class="btnrow">
        <button class="b-back">⏪ 10</button>
        <button class="b-play main">▶</button>
        <button class="b-fwd">10 ⏩</button>
        <button class="b-rate">1x</button>
        ${mode === 'viewer' ? '<button class="b-vol">🔊</button>' : ''}
        <button class="b-fs">⛶</button>
      </div>
    </div>
  </div>`;
  const el = box.firstElementChild;
  const q = s => el.querySelector(s);
  const video = q('video'), sk = q('.sk'), tc = q('.tc'), td = q('.td');
  const bp = q('.b-play'), br = q('.b-rate'), flash = q('.flash'), big = q('.bigplay');
  let st = { c: 0, d: 0, p: true, r: 1 }, dragging = false, hideT = null, tapT = null, lastTap = 0;
  if (mode === 'viewer') video.autoplay = true;

  function showCtl() {
    el.classList.remove('hide');
    clearTimeout(hideT);
    hideT = setTimeout(() => { if (!st.p) el.classList.add('hide'); }, 3500);
  }
  function say(t) { flash.textContent = t; flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 650); }

  function update(s) {
    st = s;
    bp.textContent = s.p ? '▶' : '⏸';
    br.textContent = s.r + 'x';
    td.textContent = fmt(s.d);
    if (!dragging) {
      tc.textContent = fmt(s.c);
      sk.value = s.d > 0 ? Math.round((s.c / s.d) * 1000) : 0;
    }
    el.classList.toggle('ro', s.a === false);
    if (s.p) el.classList.remove('hide');
  }

  async function setFs(on) {
    el.classList.toggle('fs', on);
    document.body.classList.toggle('lock', on);
    q('.b-fs').textContent = on ? '🗗' : '⛶';
    const P = (window.Capacitor && window.Capacitor.Plugins) || {};
    try { if (P.ScreenOrientation) { if (on) await P.ScreenOrientation.lock({ orientation: 'landscape' }); else await P.ScreenOrientation.unlock(); } } catch (e) {}
    try { if (P.StatusBar) { if (on) await P.StatusBar.hide(); else await P.StatusBar.show(); } } catch (e) {}
  }

  bp.onclick = () => { api.toggle(); showCtl(); };
  q('.b-back').onclick = () => { api.skip(-10); say('⏪ -10s'); showCtl(); };
  q('.b-fwd').onclick = () => { api.skip(10); say('+10s ⏩'); showCtl(); };
  br.onclick = () => { api.rate(); showCtl(); };
  q('.b-fs').onclick = () => setFs(!el.classList.contains('fs'));
  const vb = q('.b-vol');
  if (vb) vb.onclick = () => { video.muted = !video.muted; vb.textContent = video.muted ? '🔇' : '🔊'; showCtl(); };
  sk.oninput = () => { dragging = true; tc.textContent = fmt((sk.value / 1000) * st.d); showCtl(); };
  sk.onchange = () => { api.seek((sk.value / 1000) * st.d); dragging = false; };
  big.onclick = () => { video.muted = false; video.play().catch(() => {}); big.hidden = true; };

  el.addEventListener('click', e => {
    if (e.target.closest('.ctl') || e.target.closest('.bigplay')) return;
    const now = Date.now();
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (now - lastTap < 300) {
      clearTimeout(tapT); lastTap = 0;
      if (x < 0.33) { api.skip(-10); say('⏪ -10s'); }
      else if (x > 0.67) { api.skip(10); say('+10s ⏩'); }
      else api.toggle();
    } else {
      lastTap = now;
      tapT = setTimeout(() => { el.classList.contains('hide') ? showCtl() : el.classList.add('hide'); }, 300);
    }
  });

  return { video, update, exitFs: () => setFs(false), showBigPlay: () => { big.hidden = false; } };
}

/* ---------- video control helpers ---------- */
function doToggle(v) { v.paused ? v.play().catch(() => {}) : v.pause(); }
function doSeek(v, t) {
  if (!isFinite(t) || !v.duration) return;
  v.currentTime = Math.max(0, Math.min(v.duration - 0.1, t));
}
function doRate(v) {
  const i = RATES.indexOf(v.playbackRate);
  v.playbackRate = RATES[(i + 1) % RATES.length];
}
function hostState(v) {
  return { t: 'st', c: v.currentTime || 0, d: isFinite(v.duration) ? v.duration : 0, p: v.paused, r: v.playbackRate, a: $('allowCtl').checked };
}

let peer = null, secret = '', stream = null, hostP = null, viewerP = null, ticker = null, viewerConn = null, viewerCall = null, autoTimer = null;
let myLabel = '', hostLabel = '';
const viewers = new Map();

/* ---------- NAAM aur UNIQUE ID ---------- */
function cleanName(n) { return String(n || '').replace(/[#<>]/g, '').trim().slice(0, 16); }
function myName() {
  const n = cleanName($('myName').value);
  try { localStorage.setItem('sd_name', n); } catch (e) {}
  return n;
}
function makeUid(peerId) {
  const base = String(peerId).replace(/[^0-9a-z]/gi, '').toUpperCase();
  let len = 4, uid = base.slice(-len);
  const used = () => Array.from(viewers.values()).some(v => v.uid === uid);
  while (used() && len < base.length) { len++; uid = base.slice(-len); }
  return uid;
}

/* ---------- CHAT ---------- */
function placeChat(slotId) { $(slotId).appendChild($('chat')); }
function addMsg(from, text, mine, sys) {
  const box = $('msgs');
  const d = document.createElement('div');
  d.className = 'm' + (mine ? ' me' : '') + (sys ? ' sys' : '');
  if (sys) { d.textContent = text; }
  else {
    const b = document.createElement('b');
    b.textContent = (mine ? 'Aap' : from) + ': ';
    d.appendChild(b);
    d.appendChild(document.createTextNode(text));
  }
  box.appendChild(d);
  while (box.children.length > 150) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
  if (!sys && !mine && document.body.classList.contains('lock')) toast(from + ': ' + text);
}
function setRoster(list) {
  $('roster').textContent = 'Online (' + list.length + '): ' + list.join(', ');
}
function toAll(msg) { viewers.forEach(v => { if (v.conn.open) v.conn.send(msg); }); }
function sendRoster() {
  const list = [hostLabel + ' (Host)'].concat(Array.from(viewers.values()).map(v => v.label));
  setRoster(list);
  toAll({ t: 'roster', list });
}
function sysAll(text) { addMsg('', text, false, true); toAll({ t: 'sys', text }); }
function sendChat() {
  const inp = $('chatIn');
  const text = inp.value.trim().slice(0, 500);
  if (!text) return;
  inp.value = '';
  if (hostP) {
    addMsg(hostLabel + ' (Host)', text, true);
    toAll({ t: 'chat', from: hostLabel + ' (Host)', text });
  } else if (viewerConn && viewerConn.open) {
    viewerConn.send({ t: 'chat', text });
  }
}

/* ---------- MIC (aapas mein baat) ---------- */
let micStream = null, micOn = false;
const micOut = new Map();     // jise meri awaaz bhej raha hoon
const relays = new Map();     // host: kis viewer ki awaaz aage bhej raha hoon
const voiceEls = new Map();   // sunne wale audio elements

function playVoice(key, s) {
  stopVoice(key);
  const a = document.createElement('audio');
  a.autoplay = true; a.srcObject = s; a.style.display = 'none';
  document.body.appendChild(a);
  a.play().catch(() => {});
  voiceEls.set(key, a);
}
function stopVoice(key) {
  const a = voiceEls.get(key);
  if (a) { a.srcObject = null; a.remove(); voiceEls.delete(key); }
}
function callMic(dst) {
  if (!micStream || !peer) return;
  try { micOut.set(dst, peer.call(dst, micStream, { metadata: { type: 'mic' } })); } catch (e) {}
}
function setMicUi(on) {
  const b = $('btnMic');
  b.classList.toggle('on', on);
  b.textContent = on ? '🎙 ON' : '🎤';
}
function announceMic(on) {
  if (hostP) sysAll(hostLabel + ' (Host) ne mic ' + (on ? 'ON' : 'OFF') + ' kiya');
  else sendCmd({ t: 'mic', on });
}
async function toggleMic() {
  if (!peer) return;
  if (micOn) { stopMic(); return; }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    return toast('Mic ki permission chahiye: Settings > Apps > Spider Player > Permissions > Microphone');
  }
  micOn = true; setMicUi(true);
  if (hostP) viewers.forEach((_, id) => callMic(id));
  else if (viewerConn) callMic(viewerConn.peer);
  announceMic(true);
  toast('Mic ON. Earphone lagakar bolein, echo kam hoga');
}
function stopMic() {
  if (!micOn && !micStream) return;
  const was = micOn;
  micOn = false; setMicUi(false);
  micOut.forEach(c => { try { c.close(); } catch (e) {} });
  micOut.clear();
  if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  if (was && peer) announceMic(false);
}
function relayVoice(srcId, s) {
  stopRelay(srcId);
  const r = { stream: s, outs: new Map() };
  relays.set(srcId, r);
  viewers.forEach((_, id) => { if (id !== srcId) forwardVoice(r, srcId, id); });
}
function forwardVoice(r, srcId, dst) {
  try { r.outs.set(dst, peer.call(dst, r.stream, { metadata: { type: 'mic', src: srcId } })); } catch (e) {}
}
function stopRelay(srcId) {
  const r = relays.get(srcId);
  if (!r) return;
  r.outs.forEach(c => { try { c.close(); } catch (e) {} });
  relays.delete(srcId);
}
// Awaaz wali call (host aur viewer dono par). true = ye mic call thi
function onVoiceCall(call) {
  const md = call.metadata || {};
  if (md.type !== 'mic') return false;
  const key = call.peer + ':' + (md.src || 'direct');
  call.answer();
  call.on('stream', s => {
    playVoice(key, s);
    if (hostP) relayVoice(call.peer, s);
  });
  call.on('close', () => { stopVoice(key); if (hostP) stopRelay(call.peer); });
  return true;
}

/* ---------- AWAAZ: host ki awaaz ko pakka stream mein jodna ---------- */
let audioCtx = null, audioDest = null, audioHooked = null;
function ensureAudio(vid) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    if (audioHooked !== vid) {
      const src = audioCtx.createMediaElementSource(vid);
      if (!audioDest) audioDest = audioCtx.createMediaStreamDestination();
      src.connect(audioDest);              // dekhne walon ke liye
      src.connect(audioCtx.destination);   // host ko khud sunne ke liye
      audioHooked = vid;
    }
  } catch (e) { audioDest = null; }
}
function buildStream(vid) {
  const cap = vid.captureStream ? vid.captureStream() : vid.mozCaptureStream();
  const out = new MediaStream(cap.getVideoTracks());
  out.getVideoTracks().forEach(t => { try { t.contentHint = 'motion'; } catch (e) {} });
  let got = false;
  if (audioDest && audioHooked === vid) {
    audioDest.stream.getAudioTracks().forEach(t => { out.addTrack(t); got = true; });
  }
  if (!got) cap.getAudioTracks().forEach(t => out.addTrack(t));
  return out;
}
// Awaaz stereo + video ki shuruaati speed badhana (taaki shuru mein dhundhla na ho)
function tuneSdp(sdp) {
  try {
    sdp = sdp.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000');
    const X = 'x-google-start-bitrate=1500;x-google-min-bitrate=300';
    const lines = sdp.split('\r\n');
    const secOf = l => l.split(' ')[0].slice(2);
    let sec = '';
    const pts = new Set();
    lines.forEach(l => {
      if (l.startsWith('m=')) sec = secOf(l);
      const m = l.match(/^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\//i);
      if (sec === 'video' && m) pts.add(m[1]);
    });
    const have = new Set();
    const pass1 = [];
    sec = '';
    lines.forEach(l => {
      if (l.startsWith('m=')) sec = secOf(l);
      const f = l.match(/^a=fmtp:(\d+) /);
      if (sec === 'video' && f && pts.has(f[1])) { have.add(f[1]); pass1.push(l + ';' + X); }
      else pass1.push(l);
    });
    const pass2 = [];
    sec = '';
    pass1.forEach(l => {
      pass2.push(l);
      if (l.startsWith('m=')) sec = secOf(l);
      const m = l.match(/^a=rtpmap:(\d+) /);
      if (sec === 'video' && m && pts.has(m[1]) && !have.has(m[1])) pass2.push('a=fmtp:' + m[1] + ' ' + X);
    });
    return pass2.join('\r\n');
  } catch (e) { return sdp; }
}

/* ---------- quality (host) ---------- */
function specFor(call) {
  const val = $('quality').value;
  if (val !== 'auto') return QUALITY[val] || QUALITY.hd;
  const v = call && viewers.get(call.peer);
  return TIERS[v && v.tier !== undefined ? v.tier : 2];
}
async function tuneSender(call) {
  const pc = call && call.peerConnection;
  if (!pc) return;
  const q = specFor(call);
  const vid = hostP && hostP.video;
  const short = vid && vid.videoWidth ? Math.min(vid.videoWidth, vid.videoHeight) : q.h;
  const scale = Math.max(1, short / q.h);
  for (const s of pc.getSenders()) {
    if (!s.track) continue;
    const p = s.getParameters();
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    const e = p.encodings[0];
    if (s.track.kind === 'video') {
      e.maxBitrate = q.kbps * 1000;
      e.scaleResolutionDownBy = scale;
      e.maxFramerate = 30;
      try {
        const full = JSON.parse(JSON.stringify(p));
        full.encodings[0].networkPriority = 'high';
        full.encodings[0].priority = 'high';
        full.degradationPreference = 'balanced';
        await s.setParameters(full);
        continue;
      } catch (err) {}
    } else {
      e.maxBitrate = 128000;
    }
    try { await s.setParameters(p); } catch (err) {}
  }
}
function scheduleTune(call) { [300, 1500, 4000].forEach(ms => setTimeout(() => tuneSender(call), ms)); }

/* ---------- HOST ---------- */
function startHost() {
  const roomId = 'sd' + hex(12);
  secret = hex(8);
  hostLabel = myName() || 'Host';
  myLabel = hostLabel;
  keepAwake(true);
  placeChat('chatSlotHost');
  $('msgs').innerHTML = '';
  setRoster([hostLabel + ' (Host)']);

  hostP = makePlayer($('hostPlayer'), 'host', {
    toggle: () => doToggle(hostP.video),
    skip: s => doSeek(hostP.video, hostP.video.currentTime + s),
    seek: t => doSeek(hostP.video, t),
    rate: () => doRate(hostP.video)
  });
  const hv = hostP.video;
  ['timeupdate', 'play', 'pause', 'ratechange', 'loadedmetadata', 'durationchange'].forEach(ev =>
    hv.addEventListener(ev, () => hostP.update(hostState(hv))));
  hv.addEventListener('play', () => { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); });
  hv.addEventListener('playing', () => {
    if (stream) return;
    stream = buildStream(hv);
    viewers.forEach((_, id) => callViewer(id));
  });
  $('pick').onchange = e => {
    const f = e.target.files[0];
    if (!f) return;
    ensureAudio(hv);
    stream = null;
    viewers.forEach(v => v.call && v.call.close());
    hv.src = URL.createObjectURL(f);
    hv.play().catch(() => {});
  };
  $('quality').onchange = () => {
    viewers.forEach(v => { v.tier = 2; v.up = 0; if (v.call) tuneSender(v.call); });
    $('autoInfo').textContent = $('quality').value === 'auto' ? 'Auto: net ke hisaab se badlega' : '';
  };
  $('autoInfo').textContent = 'Auto: net ke hisaab se badlega';
  clearInterval(autoTimer);
  autoTimer = setInterval(autoTick, 2500);

  ticker = setInterval(() => {
    if (!hostP) return;
    const s = hostState(hostP.video);
    viewers.forEach(x => { if (x.conn.open) x.conn.send(s); });
  }, 500);

  peer = new Peer(roomId, { config: ICE });
  peer.on('open', () => { $('link').value = `SD-${roomId}-${secret}`; show('host'); });
  peer.on('error', e => toast('Error: ' + e.type));
  peer.on('call', call => { onVoiceCall(call); });
  peer.on('connection', conn => {
    let ok = false;
    conn.on('data', d => {
      if (ok) {
        const me = viewers.get(conn.peer);
        if (d && d.t === 'chat' && me && typeof d.text === 'string') {
          const text = d.text.trim().slice(0, 500);
          if (text) {
            addMsg(me.label, text, false);
            toAll({ t: 'chat', from: me.label, text });
          }
          return;
        }
        if (d && d.t === 'mic' && me) { sysAll(me.label + ' ne mic ' + (d.on ? 'ON' : 'OFF') + ' kiya'); return; }
        if (d && d.t === 'cmd' && $('allowCtl').checked && hostP) {
          const v = hostP.video;
          if (d.a === 'toggle') doToggle(v);
          else if (d.a === 'skip' && typeof d.v === 'number') doSeek(v, v.currentTime + d.v);
          else if (d.a === 'seek' && typeof d.v === 'number') doSeek(v, d.v);
          else if (d.a === 'rate') doRate(v);
        }
        return;
      }
      if (d && d.t === 'join' && d.s === secret && viewers.size < MAX_VIEWERS) {
        ok = true;
        const uid = makeUid(conn.peer);
        const label = (cleanName(d.name) || 'Dost') + '#' + uid;
        viewers.set(conn.peer, { conn, uid, label, tier: 2, up: 0 });
        $('count').textContent = viewers.size;
        conn.send({ t: 'ok', you: label, host: hostLabel + ' (Host)' });
        sysAll(label + ' judh gaya');
        sendRoster();
        if (stream) callViewer(conn.peer);
        if (micOn) callMic(conn.peer);
        relays.forEach((r, src) => forwardVoice(r, src, conn.peer));
      } else {
        conn.send({ t: 'no' });
        setTimeout(() => conn.close(), 300);
      }
    });
    conn.on('close', () => {
      const gone = viewers.get(conn.peer);
      stopRelay(conn.peer);
      stopVoice(conn.peer + ':direct');
      micOut.delete(conn.peer);
      viewers.delete(conn.peer);
      $('count').textContent = viewers.size;
      if (gone && ok) { sysAll(gone.label + ' chala gaya'); sendRoster(); }
    });
  });
}

// Auto quality: har viewer ke net ko dekhkar quality upar-neeche karna
async function autoTick() {
  if (!hostP) return;
  const auto = $('quality').value === 'auto';
  let lowest = 9999;
  for (const [, v] of viewers) {
    if (v.tier === undefined) v.tier = 2;
    lowest = Math.min(lowest, TIERS[v.tier].h);
    if (!auto || !v.call || !v.call.peerConnection) continue;
    try {
      const st = await v.call.peerConnection.getStats();
      let avail = null, loss = 0, cpu = false;
      st.forEach(r => {
        if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded') && typeof r.availableOutgoingBitrate === 'number') avail = r.availableOutgoingBitrate / 1000;
        if (r.type === 'remote-inbound-rtp' && r.kind === 'video' && typeof r.fractionLost === 'number') loss = r.fractionLost;
        if (r.type === 'outbound-rtp' && r.kind === 'video' && r.qualityLimitationReason === 'cpu') cpu = true;
      });
      let t = v.tier;
      if (cpu || loss > 0.08) { t = Math.max(0, t - 1); v.up = 0; }
      else if (avail !== null) {
        if (avail < TIERS[t].kbps * 0.85) {
          let k = 0;
          TIERS.forEach((x, i) => { if (x.kbps <= avail * 0.9) k = i; });
          t = Math.min(t, k); v.up = 0;
        } else if (avail >= TIERS[t].kbps * 1.1 && t < TIERS.length - 1) {
          v.up++;
          if (v.up >= 3) { t++; v.up = 0; }
        } else v.up = 0;
      }
      if (t !== v.tier) { v.tier = t; await tuneSender(v.call); }
      lowest = Math.min(lowest, TIERS[v.tier].h);
    } catch (e) {}
  }
  if (auto) $('autoInfo').textContent = 'Auto: abhi ' + (lowest === 9999 ? 'taiyar' : lowest + 'p') + ' (net ke hisaab se badalta hai)';
}

function callViewer(id) {
  const v = viewers.get(id);
  if (!v || !stream) return;
  if (v.call) v.call.close();
  const call = peer.call(id, stream, { sdpTransform: tuneSdp, metadata: { type: 'video' } });
  v.call = call;
  scheduleTune(call);
}

/* ---------- VIEWER ---------- */
function sendCmd(c) { if (viewerConn && viewerConn.open) viewerConn.send(c); }

// Jitter buffer: thoda peeche rehkar chalna taaki atke nahi
function tuneReceivers() {
  const pc = viewerCall && viewerCall.peerConnection;
  if (!pc) return;
  const ms = BUFFER_MS[$('bufSel').value] || BUFFER_MS.normal;
  pc.getReceivers().forEach(r => {
    try { if ('jitterBufferTarget' in r) r.jitterBufferTarget = ms; } catch (e) {}
    try { if ('playoutDelayHint' in r) r.playoutDelayHint = ms / 1000; } catch (e) {}
  });
}
function viewerInfo(s) {
  const v = viewerP && viewerP.video;
  if (!v) return;
  const a = s.getAudioTracks().length > 0;
  const size = v.videoWidth ? ` • ${v.videoWidth}×${v.videoHeight}` : '';
  $('vstatus').textContent = 'Live chal raha hai' + size + (a ? ' • 🔊' : ' • 🔇 awaaz nahi mili');
}

function join() {
  const m = $('pasted').value.trim().match(/^SD-(sd[0-9a-f]+)-([0-9a-f]+)$/i);
  if (!m) return toast('Link galat hai');
  const name = myName();
  keepAwake(true);
  placeChat('chatSlotViewer');
  $('msgs').innerHTML = '';

  viewerP = makePlayer($('viewerPlayer'), 'viewer', {
    toggle: () => sendCmd({ t: 'cmd', a: 'toggle' }),
    skip: s => sendCmd({ t: 'cmd', a: 'skip', v: s }),
    seek: t => sendCmd({ t: 'cmd', a: 'seek', v: t }),
    rate: () => sendCmd({ t: 'cmd', a: 'rate' })
  });
  $('bufSel').onchange = tuneReceivers;

  peer = new Peer({ config: ICE });
  peer.on('error', e => toast(e.type === 'peer-unavailable' ? 'Host online nahi hai' : 'Error: ' + e.type));
  peer.on('open', () => {
    const conn = peer.connect(m[1], { reliable: true });
    viewerConn = conn;
    conn.on('open', () => conn.send({ t: 'join', s: m[2], name }));
    conn.on('data', d => {
      if (d.t === 'ok') { myLabel = d.you; hostLabel = d.host; show('viewer'); addMsg('', 'Aapki ID: ' + d.you, false, true); }
      else if (d.t === 'no') { toast('Link galat ya room full hai'); leave(); }
      else if (d.t === 'st' && viewerP) viewerP.update(d);
      else if (d.t === 'chat') addMsg(d.from, String(d.text || ''), d.from === myLabel);
      else if (d.t === 'sys') addMsg('', String(d.text || ''), false, true);
      else if (d.t === 'roster' && Array.isArray(d.list)) setRoster(d.list.map(String));
    });
    conn.on('close', () => { $('vstatus').textContent = 'Host ne band kar diya'; });
  });
  peer.on('call', call => {
    if (onVoiceCall(call)) return;
    viewerCall = call;
    call.answer(undefined, { sdpTransform: tuneSdp });
    call.on('stream', s => {
      if (!viewerP) return;
      const v = viewerP.video;
      if (v.srcObject !== s) {
        v.srcObject = s;
        v.onresize = () => viewerInfo(s);
      }
      v.muted = false;
      v.volume = 1;
      tuneReceivers();
      setTimeout(tuneReceivers, 1000);
      setTimeout(() => viewerInfo(s), 1500);
      v.play().catch(() => viewerP.showBigPlay());
    });
  });
}

function leave() {
  clearInterval(ticker); ticker = null;
  clearInterval(autoTimer); autoTimer = null;
  keepAwake(false);
  stopMic();
  relays.forEach((_, k) => stopRelay(k));
  Array.from(voiceEls.keys()).forEach(stopVoice);
  placeChat('chatHolder');
  $('msgs').innerHTML = '';
  myLabel = ''; hostLabel = '';
  try { if (hostP) hostP.exitFs(); } catch (e) {}
  try { if (viewerP) viewerP.exitFs(); } catch (e) {}
  if (peer) peer.destroy();
  if (audioCtx) { try { audioCtx.close(); } catch (e) {} }
  audioCtx = null; audioDest = null; audioHooked = null;
  peer = null; stream = null; hostP = null; viewerP = null; viewerConn = null; viewerCall = null;
  viewers.clear();
  $('hostPlayer').innerHTML = '';
  $('viewerPlayer').innerHTML = '';
  $('pick').value = '';
  $('count').textContent = '0';
  $('vstatus').textContent = 'Host ke video shuru karne ka intezaar...';
  show('home');
}

try { $('myName').value = localStorage.getItem('sd_name') || ''; } catch (e) {}
$('btnSend').onclick = sendChat;
$('chatIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendChat(); } });
$('btnMic').onclick = toggleMic;
$('btnHost').onclick = startHost;
$('btnJoin').onclick = join;
$('btnStop').onclick = leave;
$('btnLeave').onclick = leave;
$('btnCopy').onclick = () => navigator.clipboard.writeText($('link').value).then(() => toast('Copy ho gaya'));
$('btnShare').onclick = () => {
  const text = $('link').value;
  if (navigator.share) navigator.share({ text }).catch(() => {});
  else navigator.clipboard.writeText(text).then(() => toast('Copy ho gaya'));
};
