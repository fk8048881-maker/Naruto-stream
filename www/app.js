const MAX_VIEWERS = 6;
const ICE = { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
] };
const RATES = [1, 1.25, 1.5, 2, 0.75];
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
  sk.oninput = () => { dragging = true; tc.textContent = fmt((sk.value / 1000) * st.d); showCtl(); };
  sk.onchange = () => { api.seek((sk.value / 1000) * st.d); dragging = false; };
  big.onclick = () => { video.play().catch(() => {}); big.hidden = true; };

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

let peer = null, secret = '', stream = null, hostP = null, viewerP = null, ticker = null, viewerConn = null;
const viewers = new Map();

/* ---------- HOST ---------- */
function startHost() {
  const roomId = 'sd' + hex(12);
  secret = hex(8);

  hostP = makePlayer($('hostPlayer'), 'host', {
    toggle: () => doToggle(hostP.video),
    skip: s => doSeek(hostP.video, hostP.video.currentTime + s),
    seek: t => doSeek(hostP.video, t),
    rate: () => doRate(hostP.video)
  });
  const hv = hostP.video;
  ['timeupdate', 'play', 'pause', 'ratechange', 'loadedmetadata', 'durationchange'].forEach(ev =>
    hv.addEventListener(ev, () => hostP.update(hostState(hv))));
  hv.addEventListener('playing', () => {
    if (stream) return;
    stream = hv.captureStream ? hv.captureStream() : hv.mozCaptureStream();
    viewers.forEach((_, id) => callViewer(id));
  });
  $('pick').onchange = e => {
    const f = e.target.files[0];
    if (!f) return;
    stream = null;
    viewers.forEach(v => v.call && v.call.close());
    hv.src = URL.createObjectURL(f);
    hv.play().catch(() => {});
  };

  ticker = setInterval(() => {
    if (!hostP) return;
    const s = hostState(hostP.video);
    viewers.forEach(x => { if (x.conn.open) x.conn.send(s); });
  }, 500);

  peer = new Peer(roomId, { config: ICE });
  peer.on('open', () => { $('link').value = `SD-${roomId}-${secret}`; show('host'); });
  peer.on('error', e => toast('Error: ' + e.type));
  peer.on('connection', conn => {
    let ok = false;
    conn.on('data', d => {
      if (ok) {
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
        viewers.set(conn.peer, { conn });
        $('count').textContent = viewers.size;
        conn.send({ t: 'ok' });
        if (stream) callViewer(conn.peer);
      } else {
        conn.send({ t: 'no' });
        setTimeout(() => conn.close(), 300);
      }
    });
    conn.on('close', () => { viewers.delete(conn.peer); $('count').textContent = viewers.size; });
  });
}

function callViewer(id) {
  const v = viewers.get(id);
  if (!v || !stream) return;
  if (v.call) v.call.close();
  const call = peer.call(id, stream);
  v.call = call;
  setTimeout(() => {
    try {
      call.peerConnection.getSenders().forEach(s => {
        if (s.track && s.track.kind === 'video') {
          const p = s.getParameters();
          if (!p.encodings || !p.encodings.length) p.encodings = [{}];
          p.encodings[0].maxBitrate = 2500000;
          s.setParameters(p);
        }
      });
    } catch (e) {}
  }, 1000);
}

/* ---------- VIEWER ---------- */
function sendCmd(c) { if (viewerConn && viewerConn.open) viewerConn.send(c); }

function join() {
  const m = $('pasted').value.trim().match(/^SD-(sd[0-9a-f]+)-([0-9a-f]+)$/i);
  if (!m) return toast('Link galat hai');

  viewerP = makePlayer($('viewerPlayer'), 'viewer', {
    toggle: () => sendCmd({ t: 'cmd', a: 'toggle' }),
    skip: s => sendCmd({ t: 'cmd', a: 'skip', v: s }),
    seek: t => sendCmd({ t: 'cmd', a: 'seek', v: t }),
    rate: () => sendCmd({ t: 'cmd', a: 'rate' })
  });

  peer = new Peer({ config: ICE });
  peer.on('error', e => toast(e.type === 'peer-unavailable' ? 'Host online nahi hai' : 'Error: ' + e.type));
  peer.on('open', () => {
    const conn = peer.connect(m[1], { reliable: true });
    viewerConn = conn;
    conn.on('open', () => conn.send({ t: 'join', s: m[2] }));
    conn.on('data', d => {
      if (d.t === 'ok') show('viewer');
      else if (d.t === 'no') { toast('Link galat ya room full hai'); leave(); }
      else if (d.t === 'st' && viewerP) viewerP.update(d);
    });
    conn.on('close', () => { $('vstatus').textContent = 'Host ne band kar diya'; });
  });
  peer.on('call', call => {
    call.answer();
    call.on('stream', s => {
      if (!viewerP) return;
      viewerP.video.srcObject = s;
      $('vstatus').textContent = 'Live chal raha hai';
      viewerP.video.play().catch(() => viewerP.showBigPlay());
    });
  });
}

function leave() {
  clearInterval(ticker); ticker = null;
  try { if (hostP) hostP.exitFs(); } catch (e) {}
  try { if (viewerP) viewerP.exitFs(); } catch (e) {}
  if (peer) peer.destroy();
  peer = null; stream = null; hostP = null; viewerP = null; viewerConn = null;
  viewers.clear();
  $('hostPlayer').innerHTML = '';
  $('viewerPlayer').innerHTML = '';
  $('pick').value = '';
  $('count').textContent = '0';
  $('vstatus').textContent = 'Host ke video shuru karne ka intezaar...';
  show('home');
}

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
