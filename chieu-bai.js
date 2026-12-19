/* chieu-bai.js — 📸 Chiếu bài học sinh (máy chiếu vật thể bằng điện thoại)
 * Gắn vào tab "Công cụ thường dùng", ngay dưới "Kéo co & Ôn tập kiến thức".
 * - Tivi/máy tính: tạo phòng (mật khẩu tự tạo hoặc tự đặt) + mã QR.
 * - Điện thoại: quét QR / nhập mật khẩu → chụp nhiều bài → chạm bài nào, bài đó hiện full màn tivi.
 * - Bút đỏ/xanh/lục, bút tô, dấu ✓ ✗, tẩy, hoàn tác — vẽ trên điện thoại HOẶC trên tivi cảm ứng, đồng bộ hai chiều.
 * Kết nối trực tiếp điện thoại ↔ tivi (WebRTC qua PeerJS), không cần máy chủ riêng; ảnh không lưu lên mạng.
 */
(function () {
  'use strict';

  var PFX = 'tuan-cb-', MAXPX = 1600;
  var PEER_URLS = ['https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'];
  var QR_URLS = ['https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js', 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'];
  var COL = { red: '#e11d48', blue: '#2563eb', green: '#16a34a', hl: 'rgba(250,204,21,.45)' };
  var TOOLS = [['red', '🖊 Đỏ'], ['blue', '🖊 Xanh'], ['green', '🖊 Lục'], ['hl', '🖍 Tô'], ['ok', '✓'], ['no', '✗'], ['erase', '🩹 Tẩy']];

  var root, peer = null, conns = [], hostConn = null, code = '', customPw = false;
  var photos = [];
  var S = { view: 'lobby', shownId: null, selId: null, pendShow: null, n: 0, exiting: false, retry: 0 };
  var board = null, tvBoard = null, wake = null;

  function $(s, r) { return (r || document).querySelector(s); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function findP(id) { for (var i = 0; i < photos.length; i++) if (photos[i].id === id) return photos[i]; return null; }
  function clean(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16); }
  function rnd6() { return String(Math.floor(100000 + Math.random() * 900000)); }

  /* ---------- nạp thư viện ---------- */
  function loadScript(urls) {
    return new Promise(function (res, rej) {
      var i = 0;
      (function next() {
        if (i >= urls.length) return rej(new Error('load'));
        var s = document.createElement('script');
        s.src = urls[i++];
        s.onload = function () { res(); };
        s.onerror = function () { s.remove(); next(); };
        document.head.appendChild(s);
      })();
    });
  }
  function needPeer() { return window.Peer ? Promise.resolve() : loadScript(PEER_URLS); }
  function needQR() { return window.QRCode ? Promise.resolve() : loadScript(QR_URLS); }

  /* ---------- gắn vào trang ---------- */
  function mount() {
    var sel = document.getElementById('utSel');
    if (sel && !sel.querySelector('option[value="utChieuBai"]')) {
      var o = document.createElement('option');
      o.value = 'utChieuBai'; o.textContent = '📸 Chiếu bài học sinh';
      var k = sel.querySelector('option[value="utKeoCo"]');
      if (k && k.nextSibling) sel.insertBefore(o, k.nextSibling); else sel.appendChild(o);
    }
    var p = document.getElementById('utChieuBai');
    if (!p) {
      p = document.createElement('div'); p.className = 'ut'; p.id = 'utChieuBai';
      var kc = document.getElementById('utKeoCo');
      if (kc && kc.parentNode) kc.parentNode.insertBefore(p, kc.nextSibling);
      else { var t8 = document.getElementById('t8'); if (!t8) return false; t8.appendChild(p); }
    }
    if (!p.querySelector('#cbRoot')) { var r = document.createElement('div'); r.id = 'cbRoot'; p.appendChild(r); }
    root = document.getElementById('cbRoot');
    return true;
  }

  function injectCss() {
    if (document.getElementById('cb-css')) return;
    var st = document.createElement('style'); st.id = 'cb-css';
    st.textContent =
      '#cbRoot .cb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin:10px 0}' +
      '#cbRoot .cb-card{border:1px solid var(--bd,rgba(127,127,127,.4));border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px}' +
      '#cbRoot .cb-card input{width:100%;font-size:18px;padding:10px;border-radius:10px;box-sizing:border-box}' +
      '#cbRoot .cb-code{font-size:clamp(34px,9vw,64px);font-weight:800;letter-spacing:.12em;word-break:break-all}' +
      '#cbRoot .cb-room{display:flex;flex-wrap:wrap;gap:18px;align-items:center;justify-content:center;margin:10px 0}' +
      '#cbRoot .cb-qrbox{background:#fff;padding:10px;border-radius:12px;min-width:120px;min-height:120px}' +
      '#cbRoot .cb-thumbs{display:flex;gap:8px;overflow-x:auto;padding:6px 2px;margin:8px 0}' +
      '#cbRoot .cb-th{flex:0 0 auto;width:92px;padding:4px;border-radius:10px;border:2px solid transparent;background:rgba(127,127,127,.2);position:relative;font-size:12px;color:inherit}' +
      '#cbRoot .cb-th.sel{border-color:#fbbf24}' +
      '#cbRoot .cb-th img{width:100%;height:72px;object-fit:cover;border-radius:6px;display:block}' +
      '#cbRoot .cb-th i{position:absolute;top:2px;right:4px;font-style:normal;font-size:14px}' +
      '.cb-tl.on{outline:3px solid #fbbf24}' +
      '#cbRoot canvas.cb-cv{display:block;margin:8px auto;max-width:100%;max-height:70vh;background:#fff;border-radius:8px;touch-action:none}' +
      '#cbTv{position:fixed;inset:0;z-index:2147483000;background:#000;display:none;align-items:center;justify-content:center}' +
      '#cbTv.on{display:flex}#cbTv canvas{display:block;touch-action:none}' +
      '#cbTvBar{position:fixed;left:50%;bottom:10px;transform:translateX(-50%);display:flex;flex-wrap:wrap;gap:6px;justify-content:center;max-width:96vw;padding:8px;border-radius:14px;background:rgba(20,25,40,.88)}' +
      '#cbTvBar.min .cb-tools{display:none}';
    document.head.appendChild(st);
  }

  function setSt(t, cls) { var e = $('#cbSt'); if (e) { e.textContent = t; e.className = 'status ' + (cls || 'info'); } }
  function msg(t) { var e = $('#cbMsg'); if (e) e.textContent = t; }

  /* ---------- bảng vẽ dùng chung (điện thoại & tivi) ---------- */
  function segDist(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy, t = l ? ((px - x1) * dx + (py - y1) * dy) / l : 0;
    t = Math.max(0, Math.min(1, t));
    var cx = x1 + t * dx, cy = y1 + t * dy;
    return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
  }
  function hit(s, q, R, k) {
    if (s.k === 's') return Math.sqrt((s.x - q[0]) * (s.x - q[0]) + (s.y - q[1]) * (s.y - q[1])) < R + 30 * k;
    var a = s.a;
    if (a.length < 4) return Math.sqrt((a[0] - q[0]) * (a[0] - q[0]) + (a[1] - q[1]) * (a[1] - q[1])) < R;
    for (var i = 0; i + 3 < a.length; i += 2) if (segDist(q[0], q[1], a[i], a[i + 1], a[i + 2], a[i + 3]) < R) return true;
    return false;
  }
  function drawS(c, s, k) {
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (s.k === 'p') {
      c.strokeStyle = COL[s.c] || COL.red; c.lineWidth = (s.c === 'hl' ? 30 : 6) * k;
      var a = s.a; c.beginPath(); c.moveTo(a[0], a[1]);
      if (a.length < 4) c.lineTo(a[0] + .1, a[1]);
      for (var i = 2; i < a.length; i += 2) c.lineTo(a[i], a[i + 1]);
      c.stroke();
    } else if (s.k === 's') {
      c.lineWidth = 12 * k; c.beginPath();
      if (s.s === 'ok') { c.strokeStyle = '#16a34a'; c.moveTo(s.x - 30 * k, s.y + 2 * k); c.lineTo(s.x - 8 * k, s.y + 26 * k); c.lineTo(s.x + 34 * k, s.y - 30 * k); }
      else { c.strokeStyle = '#dc2626'; c.moveTo(s.x - 26 * k, s.y - 26 * k); c.lineTo(s.x + 26 * k, s.y + 26 * k); c.moveTo(s.x + 26 * k, s.y - 26 * k); c.lineTo(s.x - 26 * k, s.y + 26 * k); }
      c.stroke();
    }
  }
  function createBoard(cv, onChange) {
    var b = { cv: cv, ctx: cv.getContext('2d'), p: null, tool: 'red', cur: null, erasing: false, t0: 0 };
    function u() { return b.p ? Math.max(b.p.w, b.p.h) / 1000 : 1; }
    function pt(e) { var r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * cv.width / r.width), Math.round((e.clientY - r.top) * cv.height / r.height)]; }
    function live() { var n = Date.now(); if (n - b.t0 > 80) { b.t0 = n; onChange(b.p, false); } }
    function erase(q) {
      var k = u(), R = 24 * k, ps = b.p.strokes, n = ps.length;
      b.p.strokes = ps.filter(function (s) { return !hit(s, q, R, k); });
      if (b.p.strokes.length !== n) { b.render(); live(); }
    }
    b.set = function (p) { b.p = p; if (p && p.img) { cv.width = p.w; cv.height = p.h; } else if (!p) { cv.width = 4; cv.height = 3; } b.render(); };
    b.render = function () {
      var c = b.ctx, p = b.p; c.clearRect(0, 0, cv.width, cv.height);
      if (!p || !p.img) return;
      c.drawImage(p.img, 0, 0, p.w, p.h);
      var k = u(); p.strokes.forEach(function (s) { drawS(c, s, k); });
    };
    b.undo = function () { if (b.p && b.p.strokes.length) { b.p.strokes.pop(); b.render(); onChange(b.p, true); } };
    b.clear = function () { if (b.p && b.p.strokes.length) { b.p.strokes = []; b.render(); onChange(b.p, true); } };
    cv.addEventListener('pointerdown', function (e) {
      if (!b.p || !b.p.img) return;
      e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (_) { }
      var q = pt(e), t = b.tool;
      if (t === 'ok' || t === 'no') { b.p.strokes.push({ k: 's', s: t, x: q[0], y: q[1] }); b.render(); onChange(b.p, true); return; }
      if (t === 'erase') { b.erasing = true; erase(q); return; }
      b.cur = { k: 'p', c: t, a: [q[0], q[1]] }; b.p.strokes.push(b.cur); b.render();
    });
    cv.addEventListener('pointermove', function (e) {
      if (b.cur) {
        var q = pt(e), a = b.cur.a, dx = q[0] - a[a.length - 2], dy = q[1] - a[a.length - 1], m = u() * 1.5;
        if (dx * dx + dy * dy >= m * m) { a.push(q[0], q[1]); b.render(); live(); }
      } else if (b.erasing) erase(pt(e));
    });
    function end() { if (b.cur || b.erasing) { b.cur = null; b.erasing = false; onChange(b.p, true); } }
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    return b;
  }
  function tbHTML() {
    return '<span class="cb-tools">' + TOOLS.map(function (t) {
      return '<button type="button" class="sm cb-tl' + (t[0] === 'red' ? ' on' : '') + '" data-tool="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '<button type="button" class="sm sec" data-act="undo">↩ Hoàn tác</button><button type="button" class="sm sec" data-act="clear">🧹 Xoá nét</button></span>';
  }
  function bindTb(el, getBoard) {
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return; var bd = getBoard();
      if (b.dataset.tool) { bd.tool = b.dataset.tool; el.querySelectorAll('.cb-tl').forEach(function (x) { x.classList.toggle('on', x === b); }); }
      else if (b.dataset.act === 'undo') bd.undo();
      else if (b.dataset.act === 'clear') bd.clear();
    });
  }

  /* ---------- dọn dẹp ---------- */
  function teardown() {
    S.exiting = true; clearTimeout(S.retryT); clearTimeout(S.connT);
    conns.forEach(function (c) { try { c.close(); } catch (_) { } });
    try { if (hostConn) hostConn.close(); } catch (_) { }
    try { if (peer) peer.destroy(); } catch (_) { }
    peer = null; conns = []; hostConn = null;
    hostHide(false);
    try { if (wake) wake.release(); } catch (_) { } wake = null;
    photos.forEach(function (p) { if (p.url) URL.revokeObjectURL(p.url); });
    photos = []; S.shownId = S.selId = S.pendShow = null; S.n = 0; S.retry = 0; board = null;
  }

  /* ================= MÀN HÌNH CHỌN VAI ================= */
  function viewLobby(note) {
    teardown(); S.view = 'lobby'; S.exiting = false;
    root.innerHTML =
      '<h3 style="margin:4px 0 8px">📸 Chiếu bài học sinh</h3>' +
      '<div class="note">Chụp bài học sinh bằng điện thoại → chạm chọn bài → bài hiện full màn hình tivi, có bút / dấu ✓ ✗ để nhận xét và sửa ngay.</div>' +
      '<div class="cb-grid">' +
      '<div class="cb-card"><b>📺 Bước 1 — Trên TIVI / máy tính nối tivi</b>' +
      '<label class="note">Mật khẩu phòng (để trống = tự tạo mã ngẫu nhiên)</label>' +
      '<input type="text" id="cbPw" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="16" placeholder="Ví dụ: toan8a">' +
      '<button type="button" id="cbHost">📺 Tạo phòng &amp; hiện mã QR</button></div>' +
      '<div class="cb-card"><b>📱 Bước 2 — Trên ĐIỆN THOẠI</b>' +
      '<label class="note">Nhập mật khẩu / mã phòng hiện trên tivi</label>' +
      '<input type="text" id="cbCode" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="16" placeholder="Mã phòng">' +
      '<button type="button" id="cbJoin">📱 Vào phòng</button>' +
      '<div class="note">Hoặc dùng camera điện thoại quét mã QR trên tivi — sẽ tự vào phòng.</div></div>' +
      '</div><div id="cbMsg" class="note"></div>';
    if (note) msg(note);
    $('#cbHost').onclick = function () {
      var pw = clean($('#cbPw').value);
      if ($('#cbPw').value.trim() && pw.length < 4) return msg('Mật khẩu cần ít nhất 4 ký tự (chữ không dấu hoặc số).');
      startHost(pw);
    };
    $('#cbJoin').onclick = function () {
      var c = clean($('#cbCode').value);
      if (c.length < 4) return msg('Hãy nhập mật khẩu / mã phòng (ít nhất 4 ký tự).');
      startCtl(c);
    };
    $('#cbCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#cbJoin').click(); });
  }

  /* ================= TIVI (chủ phòng) ================= */
  function startHost(pw) {
    msg('Đang tạo phòng...');
    customPw = !!pw; code = pw || rnd6();
    needPeer().then(openHostPeer).catch(function () { msg('Không tải được thư viện kết nối. Kiểm tra internet rồi thử lại.'); });
  }
  function openHostPeer() {
    try { if (peer) peer.destroy(); } catch (_) { }
    conns = [];
    peer = new Peer(PFX + code);
    peer.on('open', function () { if (S.view !== 'host') viewHost(); else renderRoomInfo(); });
    peer.on('connection', onHostConn);
    peer.on('disconnected', function () { try { peer.reconnect(); } catch (_) { } });
    peer.on('error', function (e) {
      if (e.type === 'unavailable-id') {
        if (customPw) { teardownKeepLobby('Mật khẩu "' + code + '" đang được dùng (có thể do phòng cũ chưa đóng). Hãy đổi mật khẩu khác hoặc để trống để tự tạo.'); }
        else { code = rnd6(); openHostPeer(); }
      } else if (e.type === 'peer-unavailable') { /* bỏ qua */ }
      else { if (S.view === 'host') setSt('⚠ Lỗi kết nối (' + e.type + ')', 'warn'); else msg('Lỗi kết nối (' + e.type + '). Kiểm tra internet.'); }
    });
  }
  function teardownKeepLobby(t) { viewLobby(t); }

  function viewHost() {
    S.view = 'host';
    root.innerHTML =
      '<h3 style="margin:4px 0 8px">📺 Phòng chiếu bài</h3>' +
      '<div class="cb-room"><div class="cb-qrbox" id="cbQr"></div><div style="text-align:center">' +
      '<div class="note">Mật khẩu / mã phòng</div><div class="cb-code" id="cbCodeBig"></div>' +
      '<div id="cbSt" class="status info">Đang chờ điện thoại...</div>' +
      '<div class="note">Điện thoại: quét QR hoặc vào trang này → Chiếu bài học sinh → nhập mã.</div></div></div>' +
      '<div class="bar" style="justify-content:center"><button type="button" id="cbFs">⛶ Bật toàn màn hình</button>' +
      '<button type="button" class="sec" id="cbNew">🔄 Đổi mã</button>' +
      '<button type="button" class="ghost" id="cbExit">⬅ Thoát phòng</button></div>' +
      '<div class="note" style="text-align:center">Khi giáo viên chọn bài trên điện thoại, bài sẽ hiện full màn hình ở đây. Nếu tivi cảm ứng, có thể vẽ trực tiếp. Nhấn Esc hoặc ✕ để đóng bài.</div>';
    $('#cbFs').onclick = function () {
      var d = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen(); else if (d.requestFullscreen) d.requestFullscreen().catch(function () { });
    };
    $('#cbNew').onclick = function () { customPw = false; code = rnd6(); openHostPeer(); setSt('Đang đổi mã...'); };
    $('#cbExit').onclick = function () { viewLobby(); };
    renderRoomInfo();
  }
  function renderRoomInfo() {
    var big = $('#cbCodeBig'); if (big) big.textContent = code;
    var url = location.origin + location.pathname + '?cb=' + encodeURIComponent(code);
    var q = $('#cbQr'); if (!q) return;
    q.textContent = 'Đang tạo QR...';
    needQR().then(function () {
      q.innerHTML = ''; new QRCode(q, { text: url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
    }).catch(function () { q.textContent = 'Không tạo được QR — hãy nhập mã bằng tay.'; });
    setSt(conns.some(function (c) { return c.open; }) ? '✅ Điện thoại đã kết nối' : 'Đang chờ điện thoại...');
  }
  function hostSend(m, except) { conns.forEach(function (c) { if (c.open && c !== except) { try { c.send(m); } catch (_) { } } }); }

  function onHostConn(c) {
    conns.push(c);
    c.on('open', function () {
      setSt('✅ Điện thoại đã kết nối', 'ok');
      try { if (!wake && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { wake = w; }).catch(function () { }); } catch (_) { }
    });
    c.on('data', function (d) { hostData(c, d); });
    c.on('close', function () {
      conns = conns.filter(function (x) { return x !== c; });
      if (!conns.some(function (x) { return x.open; })) setSt('Điện thoại đã ngắt — đang chờ kết nối lại...', 'warn');
    });
  }
  function hostData(c, d) {
    if (!d || !d.t) return;
    if (d.t === 'photo') {
      var p = findP(d.id); if (!p) { p = { id: d.id }; photos.push(p); }
      p.label = d.label; p.w = d.w; p.h = d.h; p.strokes = d.s || []; p.ready = false;
      var url = URL.createObjectURL(new Blob([d.buf], { type: 'image/jpeg' })), im = new Image();
      im.onload = function () {
        if (p.url) URL.revokeObjectURL(p.url);
        p.url = url; p.img = im; p.ready = true;
        if (S.shownId === p.id) { tvBoard.set(p); fitTv(); } else if (S.pendShow === p.id) hostShow(p.id);
      };
      im.src = url;
    } else if (d.t === 'show') {
      if (d.id) hostShow(d.id); else hostHide(false);
    } else if (d.t === 'strokes') {
      var q = findP(d.id); if (!q) return; q.strokes = d.s || [];
      if (S.shownId === q.id && tvBoard) tvBoard.render();
      hostSend(d, c);
    } else if (d.t === 'del') {
      var x = findP(d.id); if (!x) return;
      if (S.shownId === x.id) hostHide(false);
      if (x.url) URL.revokeObjectURL(x.url);
      photos = photos.filter(function (z) { return z !== x; });
    }
  }

  function ensureTv() {
    var tv = document.getElementById('cbTv');
    if (tv) return tv;
    tv = document.createElement('div'); tv.id = 'cbTv';
    tv.innerHTML = '<canvas id="cbTvCv"></canvas><div id="cbTvBar">' + tbHTML() +
      '<button type="button" class="sm sec" data-act="min">☰</button><button type="button" class="sm sec" data-act="fs">⛶</button><button type="button" class="sm" data-act="close">✕ Đóng</button></div>';
    document.body.appendChild(tv);
    tvBoard = createBoard($('#cbTvCv'), function (p) { hostSend({ t: 'strokes', id: p.id, s: p.strokes }); });
    var bar = $('#cbTvBar');
    bindTb(bar, function () { return tvBoard; });
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'min') bar.classList.toggle('min');
      else if (b.dataset.act === 'close') hostHide(true);
      else if (b.dataset.act === 'fs') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(function () { }); }
    });
    window.addEventListener('resize', fitTv);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.shownId) hostHide(true); });
    return tv;
  }
  function fitTv() {
    var p = tvBoard && tvBoard.p; if (!p || !p.img) return;
    var k = Math.min(window.innerWidth / p.w, window.innerHeight / p.h), cv = tvBoard.cv;
    cv.style.width = Math.floor(p.w * k) + 'px'; cv.style.height = Math.floor(p.h * k) + 'px';
  }
  function hostShow(id) {
    var p = findP(id);
    if (!p || !p.ready) { S.pendShow = id; return; }
    S.pendShow = null; S.shownId = id;
    ensureTv().classList.add('on'); tvBoard.set(p); fitTv();
  }
  function hostHide(notify) {
    S.shownId = null; S.pendShow = null;
    var tv = document.getElementById('cbTv'); if (tv) tv.classList.remove('on');
    if (notify) hostSend({ t: 'tvclose' });
  }

  /* ================= ĐIỆN THOẠI (điều khiển) ================= */
  function startCtl(c) {
    code = c; S.exiting = false; S.retry = 0;
    msg('Đang kết nối tới phòng "' + c + '"...');
    ctlConnect();
  }
  function ctlConnect() {
    clearTimeout(S.retryT); clearTimeout(S.connT);
    try { if (peer) peer.destroy(); } catch (_) { }
    peer = null; hostConn = null;
    needPeer().then(function () {
      peer = new Peer();
      S.connT = setTimeout(function () { if (!hostConn || !hostConn.open) ctlFail('Hết thời gian chờ. Kiểm tra tivi đã tạo phòng chưa và cả hai thiết bị đều có internet.'); }, 15000);
      peer.on('open', function () {
        var c = hostConn = peer.connect(PFX + code, { reliable: true });
        c.on('open', function () { clearTimeout(S.connT); S.retry = 0; onCtlOpen(); });
        c.on('data', onCtlData);
        c.on('close', function () { if (!S.exiting && S.view === 'ctl') { setSt('⚠ Mất kết nối với tivi', 'warn'); scheduleRetry(); } });
      });
      peer.on('error', function (e) {
        clearTimeout(S.connT);
        ctlFail(e.type === 'peer-unavailable' ? 'Không tìm thấy phòng "' + code + '". Kiểm tra tivi đã tạo phòng và mật khẩu nhập đúng chưa.' : 'Lỗi kết nối (' + e.type + ').');
      });
    }).catch(function () { ctlFail('Không tải được thư viện kết nối (cần internet).'); });
  }
  function ctlFail(t) {
    if (S.view === 'ctl') { setSt('⚠ ' + t, 'warn'); scheduleRetry(); }
    else msg(t);
  }
  function scheduleRetry() {
    clearTimeout(S.retryT);
    if (S.exiting || S.retry >= 6) return;
    S.retry++; S.retryT = setTimeout(function () { if (!S.exiting && !(hostConn && hostConn.open)) ctlConnect(); }, 2500);
  }
  function ctlSend(m) { if (hostConn && hostConn.open) { try { hostConn.send(m); } catch (_) { } } }

  function onCtlOpen() {
    if (S.view !== 'ctl') viewCtl();
    setSt('✅ Đã kết nối tivi', 'ok');
    photos.forEach(sendPhoto);
    if (S.shownId) ctlSend({ t: 'show', id: S.shownId });
  }
  function onCtlData(d) {
    if (!d || !d.t) return;
    if (d.t === 'strokes') {
      var p = findP(d.id); if (!p) return; p.strokes = d.s || [];
      if (S.selId === p.id && board) board.render();
    } else if (d.t === 'tvclose') {
      S.shownId = null; renderThumbs(); setSt('Tivi đã đóng bài', 'info');
    }
  }
  function sendPhoto(p) {
    p.blob.arrayBuffer().then(function (buf) { ctlSend({ t: 'photo', id: p.id, label: p.label, w: p.w, h: p.h, s: p.strokes, buf: buf }); });
  }

  function viewCtl() {
    S.view = 'ctl';
    root.innerHTML =
      '<h3 style="margin:4px 0 8px">📱 Chiếu bài học sinh — phòng <span id="cbRoomTag"></span></h3>' +
      '<div id="cbSt" class="status info">Đang kết nối...</div>' +
      '<div class="bar"><button type="button" id="cbSnap">📷 Chụp bài</button>' +
      '<button type="button" class="sec" id="cbPick">🖼 Chọn nhiều ảnh</button>' +
      '<button type="button" class="sec" id="cbOff">⏹ Tắt chiếu</button>' +
      '<button type="button" class="sec" id="cbRe">🔌 Kết nối lại</button>' +
      '<button type="button" class="ghost" id="cbExit">⬅ Thoát</button></div>' +
      '<input type="file" id="cbF1" accept="image/*" capture="environment" hidden>' +
      '<input type="file" id="cbF2" accept="image/*" multiple hidden>' +
      '<div id="cbNone" class="note">Bấm <b>Chụp bài</b> để chụp từng bài (chụp nhiều lần để có nhiều bài). Sau đó <b>chạm vào ảnh nhỏ</b> bài nào thì bài đó hiện lên tivi.</div>' +
      '<div id="cbThumbs" class="cb-thumbs"></div>' +
      '<div id="cbEd" style="display:none"><div class="bar" id="cbTb">' + tbHTML() + '</div>' +
      '<canvas id="cbCv" class="cb-cv" width="4" height="3"></canvas>' +
      '<div class="bar" style="justify-content:center"><button type="button" class="sec sm" id="cbRot">⟳ Xoay</button>' +
      '<button type="button" class="sec sm" id="cbName">✏ Đặt tên</button>' +
      '<button type="button" class="sec sm" id="cbDel">🗑 Xoá bài</button></div></div>';
    $('#cbRoomTag').textContent = code;
    board = createBoard($('#cbCv'), function (p) { ctlSend({ t: 'strokes', id: p.id, s: p.strokes }); });
    bindTb($('#cbTb'), function () { return board; });
    $('#cbSnap').onclick = function () { $('#cbF1').click(); };
    $('#cbPick').onclick = function () { $('#cbF2').click(); };
    $('#cbF1').onchange = $('#cbF2').onchange = function (e) { var f = e.target.files; if (f && f.length) addFiles(f); e.target.value = ''; };
    $('#cbOff').onclick = function () { S.shownId = null; ctlSend({ t: 'show', id: null }); renderThumbs(); setSt('Đã tắt chiếu', 'info'); };
    $('#cbRe').onclick = function () { S.retry = 0; setSt('Đang kết nối lại...'); ctlConnect(); };
    $('#cbExit').onclick = function () { viewLobby(); };
    $('#cbRot').onclick = function () { var p = findP(S.selId); if (p) rotate(p); };
    $('#cbName').onclick = function () {
      var p = findP(S.selId); if (!p) return;
      var n = prompt('Tên bài (ví dụ: tên học sinh):', p.label);
      if (n && n.trim()) { p.label = n.trim().slice(0, 30); renderThumbs(); }
    };
    $('#cbDel').onclick = function () {
      var p = findP(S.selId); if (!p || !confirm('Xoá "' + p.label + '" khỏi danh sách?')) return;
      ctlSend({ t: 'del', id: p.id });
      if (p.url) URL.revokeObjectURL(p.url);
      photos = photos.filter(function (z) { return z !== p; });
      if (S.shownId === p.id) S.shownId = null;
      S.selId = null; board.set(null); renderThumbs();
    };
    renderThumbs();
  }
  function renderThumbs() {
    var box = $('#cbThumbs'); if (!box) return;
    box.innerHTML = '';
    photos.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'cb-th' + (p.id === S.selId ? ' sel' : '');
      b.innerHTML = '<img alt=""><span></span>' + (p.id === S.shownId ? '<i>📺</i>' : '');
      b.querySelector('img').src = p.url; b.querySelector('span').textContent = p.label;
      b.onclick = function () { selectPhoto(p.id); };
      box.appendChild(b);
    });
    $('#cbEd').style.display = S.selId ? '' : 'none';
    $('#cbNone').style.display = photos.length ? 'none' : '';
  }
  function selectPhoto(id) {
    var p = findP(id); if (!p) return;
    S.selId = id; S.shownId = id;
    board.set(p); ctlSend({ t: 'show', id: id });
    renderThumbs(); setSt('📺 Đang chiếu: ' + p.label, 'ok');
  }

  /* ---------- xử lý ảnh ---------- */
  function prep(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var k = Math.min(1, MAXPX / Math.max(im.naturalWidth, im.naturalHeight));
        var w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(im, 0, 0, w, h); URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? res({ blob: b, w: w, h: h }) : rej(new Error('blob')); }, 'image/jpeg', 0.85);
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('img')); };
      im.src = url;
    });
  }
  function addFiles(files) {
    var arr = [].slice.call(files);
    (function next() {
      var f = arr.shift(); if (!f) return;
      prep(f).then(function (r) {
        var p = { id: uid(), label: 'Bài ' + (++S.n), blob: r.blob, w: r.w, h: r.h, strokes: [] };
        p.url = URL.createObjectURL(r.blob);
        var im = new Image();
        im.onload = function () {
          p.img = im; photos.push(p); sendPhoto(p); renderThumbs();
          setSt('Đã thêm ' + p.label + ' — chạm vào ảnh nhỏ để chiếu lên tivi', 'ok'); next();
        };
        im.src = p.url;
      }).catch(function () { setSt('Không đọc được ảnh này (hãy chụp lại hoặc chọn ảnh JPG/PNG)', 'warn'); next(); });
    })();
  }
  function rotate(p) {
    var c = document.createElement('canvas'); c.width = p.h; c.height = p.w;
    var x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(p.img, 0, 0);
    var H = p.h;
    p.strokes.forEach(function (s) {
      if (s.k === 's') { var nx = H - s.y, ny = s.x; s.x = nx; s.y = ny; }
      else for (var i = 0; i < s.a.length; i += 2) { var ax = H - s.a[i + 1], ay = s.a[i]; s.a[i] = ax; s.a[i + 1] = ay; }
    });
    c.toBlob(function (b) {
      if (!b) return;
      if (p.url) URL.revokeObjectURL(p.url);
      p.blob = b; p.w = c.width; p.h = c.height; p.url = URL.createObjectURL(b);
      var im = new Image();
      im.onload = function () { p.img = im; board.set(p); renderThumbs(); sendPhoto(p); };
      im.src = p.url;
    }, 'image/jpeg', 0.85);
  }

  /* ---------- tự vào phòng khi quét QR (?cb=MÃ) ---------- */
  function autoJoin() {
    var m = location.search.match(/[?&]cb=([^&]+)/); if (!m) return;
    var c = clean(decodeURIComponent(m[1])); if (c.length < 4) return;
    var tab = document.querySelector('.tabs .tab[data-tab="t8"]'); if (tab) tab.click();
    var s = document.getElementById('utSel');
    if (s) { s.value = 'utChieuBai'; s.dispatchEvent(new Event('change')); }
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) { }
    startCtl(c);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.view === 'ctl' && !S.exiting && !(hostConn && hostConn.open)) { S.retry = 0; ctlConnect(); }
  });

  function init() {
    if (!mount()) return;
    injectCss(); viewLobby();
    if (document.readyState === 'complete') setTimeout(autoJoin, 300);
    else window.addEventListener('load', function () { setTimeout(autoJoin, 400); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
