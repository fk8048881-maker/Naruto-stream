const MAX_VIEWERS = 6;
const ICE = { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
] };
const $ = id => document.getElementById(id);
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
function show(id) { document.querySelectorAll('.screen').forEach(s => s.hidden = s.id !== id); }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; setTimeout(() => t.hidden = true, 3000); }

let peer = null, secret = '', stream = null;
const viewers = new Map();

/* ---------- HOST ---------- */
function startHost() {
  const roomId = 'sd' + hex(12);
  secret = hex(8);
  peer = new Peer(roomId, { config: ICE });
  peer.on('open', () => { $('link').value = `SD-${roomId}-${secret}`; show('host'); });
  peer.on('error', e => toast('Error: ' + e.type));
  peer.on('connection', conn => {
    let ok = false;
    conn.on('data', d => {
      if (ok) return;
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
          p.encodings[0].maxBitrate = 1500000;
          s.setParameters(p);
        }
      });
    } catch (e) {}
  }, 1000);
}

$('pick').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  stream = null;
  viewers.forEach(v => v.call && v.call.close());
  const vid = $('hostVideo');
  vid.src = URL.createObjectURL(f);
  vid.play().catch(() => {});
};
$('hostVideo').addEventListener('playing', () => {
  if (stream) return;
  const vid = $('hostVideo');
  stream = vid.captureStream ? vid.captureStream() : vid.mozCaptureStream();
  viewers.forEach((_, id) => callViewer(id));
});

/* ---------- VIEWER ---------- */
function join() {
  const m = $('pasted').value.trim().match(/^SD-(sd[0-9a-f]+)-([0-9a-f]+)$/i);
  if (!m) return toast('Link galat hai');
  peer = new Peer({ config: ICE });
  peer.on('error', e => toast(e.type === 'peer-unavailable' ? 'Host online nahi hai' : 'Error: ' + e.type));
  peer.on('open', () => {
    const conn = peer.connect(m[1], { reliable: true });
    conn.on('open', () => conn.send({ t: 'join', s: m[2] }));
    conn.on('data', d => {
      if (d.t === 'ok') show('viewer');
      else if (d.t === 'no') { toast('Link galat ya room full hai'); leave(); }
    });
    conn.on('close', () => { $('vstatus').textContent = 'Host ne band kar diya'; });
  });
  peer.on('call', call => {
    call.answer();
    call.on('stream', s => {
      const v = $('remote');
      v.srcObject = s;
      $('vstatus').textContent = 'Live chal raha hai';
      v.play().catch(() => { $('tapplay').hidden = false; });
    });
  });
}
$('tapplay').onclick = () => { $('remote').play(); $('tapplay').hidden = true; };

function leave() {
  if (peer) peer.destroy();
  peer = null; stream = null; viewers.clear();
  $('remote').srcObject = null;
  $('hostVideo').removeAttribute('src');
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
