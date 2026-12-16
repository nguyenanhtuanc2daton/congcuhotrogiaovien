/* Máy chủ TURN Metered (đường dự phòng khi Wi‑Fi chặn kết nối trực tiếp) */
window.LAN_ICE_SERVERS=[
  {urls:'stun:stun.relay.metered.ca:80'},
  {urls:'stun:stun.l.google.com:19302'},
  {urls:['turn:global.relay.metered.ca:80','turn:global.relay.metered.ca:80?transport=tcp','turn:global.relay.metered.ca:443','turns:global.relay.metered.ca:443?transport=tcp'],
   username:'0ccafa74c05e5c196b10cdde',credential:'uOKN3eKQT/grMKNz'}
];
/* Chuyển file từ LAN — kéo file vào máy tính → hiện mã QR → điện thoại quét để tải về.
   Cách hoạt động: truyền thẳng giữa 2 thiết bị bằng WebRTC (PeerJS). Internet chỉ dùng để "bắt tay" ban đầu,
   dữ liệu file đi trực tiếp máy tính → điện thoại, không lưu lên máy chủ nào.
   Máy tính: công cụ nằm trong tab "Công cụ thường dùng" (#utLan).
   Điện thoại: mở link trong QR (?lan=MÃ) → tự hiện bảng nhận file. */
(function(){
'use strict';

var PEER_SRC=['https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js','https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
var QR_SRC=['https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js','https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'];
var CHUNK=64*1024, HIGH=8*1024*1024;

/* Máy chủ STUN + TURN. TURN rất quan trọng: khi Wi‑Fi/router chặn kết nối trực tiếp giữa 2 thiết bị
   (cách ly thiết bị, mDNS bị chặn, khác lớp mạng, trường học/cơ quan…), dữ liệu sẽ đi vòng qua TURN.
   Muốn dùng TURN riêng (ổn định hơn), khai báo TRƯỚC khi nạp file này:
   window.LAN_ICE_SERVERS=[{urls:'turn:ten-may-chu:3478',username:'...',credential:'...'}]; */
var ICE_DEFAULT=[
  {urls:'stun:stun.l.google.com:19302'},
  {urls:'stun:stun1.l.google.com:19302'},
  {urls:'stun:global.stun.twilio.com:3478'},
  {urls:['turn:openrelay.metered.ca:80','turn:openrelay.metered.ca:443','turn:openrelay.metered.ca:443?transport=tcp','turns:openrelay.metered.ca:443?transport=tcp'],username:'openrelayproject',credential:'openrelayproject'}
];
/* Cloudflare TURN: khai báo TRƯỚC khi nạp file này:  window.LAN_ICE_URL='https://ten-worker.ten-ban.workers.dev';
   Worker (file cloudflare-turn-worker.js) giữ bí mật API token và trả về thông tin TURN có hạn dùng ngắn.
   Hoặc dùng thẳng link của Metered (không cần thẻ): window.LAN_ICE_URL='https://TEN-APP.metered.live/api/v1/turn/credentials?apiKey=KHOA_CUA_CREDENTIAL'; */
var iceCache=null,iceAt=0;
function getIce(){
  if(window.LAN_ICE_SERVERS&&window.LAN_ICE_SERVERS.length)return Promise.resolve(window.LAN_ICE_SERVERS);
  if(!window.LAN_ICE_URL||typeof fetch!=='function')return Promise.resolve(ICE_DEFAULT);
  if(iceCache&&Date.now()-iceAt<30*60*1000)return Promise.resolve(iceCache);
  var ctl=typeof AbortController==='function'?new AbortController():null;
  var tm=setTimeout(function(){if(ctl)ctl.abort();},5000);
  return fetch(window.LAN_ICE_URL,{cache:'no-store',signal:ctl?ctl.signal:undefined}).then(function(r){
    if(!r.ok)throw new Error('HTTP '+r.status);return r.json();
  }).then(function(j){
    var a=Array.isArray(j)?j:(j&&j.iceServers);if(a&&!Array.isArray(a))a=[a];
    if(!a||!a.length)throw new Error('empty');
    /* cổng 53 bị trình duyệt chặn → bỏ để khỏi chờ timeout */
    a=a.map(function(o){
      var u=[].concat(o.urls||o.url||[]).filter(function(x){return !/:53(\?|$)/.test(x);});
      var c={urls:u};if(o.username)c.username=o.username;if(o.credential)c.credential=o.credential;return c;
    }).filter(function(o){return o.urls.length;});
    iceCache=a.concat(ICE_DEFAULT.slice(0,3));iceAt=Date.now();
    return iceCache;
  }).catch(function(){return ICE_DEFAULT;}).then(function(v){clearTimeout(tm);return v;});
}
function peerOpts(relay,servers){return {debug:0,config:{iceServers:servers||ICE_DEFAULT,iceTransportPolicy:relay?'relay':'all',iceCandidatePoolSize:2}};}
function pathInfo(pc){
  try{
    return pc.getStats().then(function(st){
      var map={},selId=null,pairs=[];
      st.forEach(function(r){
        map[r.id]=r;
        if(r.type==='transport'&&r.selectedCandidatePairId)selId=r.selectedCandidatePairId;
        if(r.type==='candidate-pair'&&(r.selected||(r.nominated&&r.state==='succeeded')))pairs.push(r);
      });
      var p=selId?map[selId]:pairs[0];if(!p)return '';
      var l=map[p.localCandidateId],r=map[p.remoteCandidateId];
      return ((l&&l.candidateType==='relay')||(r&&r.candidateType==='relay'))?'qua máy chủ trung gian':'trực tiếp';
    }).catch(function(){return '';});
  }catch(e){return Promise.resolve('');}
}

/* ---------- tiện ích ---------- */
function loadScript(list,check){
  return new Promise(function(res,rej){
    if(check())return res();
    var i=0;
    (function next(){
      if(i>=list.length)return rej(new Error('Không tải được thư viện (kiểm tra kết nối Internet).'));
      var s=document.createElement('script');
      s.src=list[i++];
      s.onload=function(){check()?res():next();};
      s.onerror=next;
      document.head.appendChild(s);
    })();
  });
}
var hasPeer=function(){return typeof window.Peer==='function';};
var hasQR=function(){return typeof window.qrcode==='function'&&!!window.qrcode.stringToBytes;};
function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
function fmt(n){
  if(n<1024)return n+' B';
  if(n<1048576)return (n/1024).toFixed(1)+' KB';
  if(n<1073741824)return (n/1048576).toFixed(1)+' MB';
  return (n/1073741824).toFixed(2)+' GB';
}
function el(tag,attrs,text){
  var e=document.createElement(tag);
  if(attrs)for(var k in attrs)e.setAttribute(k,attrs[k]);
  if(text!=null)e.textContent=text;
  return e;
}
var PREFIX='gvlan';
function newCode(){var a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',s='',i;for(i=0;i<6;i++)s+=a.charAt(Math.floor(Math.random()*a.length));return s;}
function parseCode(v){v=String(v||'');var m=/[?&]lan=([A-Za-z0-9_-]+)/.exec(v);if(m)v=m[1];return v.replace(/[^A-Za-z0-9]/g,'').toUpperCase();}
function saveBlob(blob,name){
  var a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},60000);
}
function injectCss(){
  if(document.getElementById('lan-css'))return;
  var s=document.createElement('style');
  s.id='lan-css';
  s.textContent=
  '.lan-drop{border:2px dashed rgba(120,160,255,.55);border-radius:14px;padding:26px 14px;text-align:center;cursor:pointer;background:rgba(120,160,255,.07);transition:.15s}'+
  '.lan-drop.over{background:rgba(120,160,255,.2);border-color:#7aa2ff}'+
  '.lan-drop b{display:block;font-size:17px;margin-bottom:4px}'+
  '.lan-files{margin:10px 0;display:flex;flex-direction:column;gap:6px}'+
  '.lan-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid rgba(255,255,255,.18);border-radius:10px;background:rgba(255,255,255,.05)}'+
  '.lan-row .nm{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}'+
  '.lan-row .sz{opacity:.7;font-size:13px;white-space:nowrap}'+
  '.lan-x{cursor:pointer;border:0;background:transparent;color:inherit;font-size:18px;padding:2px 6px;opacity:.7}'+
  '.lan-qrbox{text-align:center;margin:12px 0}'+
  '.lan-qr{display:inline-block;background:#fff;padding:10px;border-radius:14px;box-shadow:0 6px 18px rgba(0,0,0,.35);width:min(300px,86%)}'+
  '.lan-qr svg{display:block;width:100%;height:auto}'+
  '.lan-code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:32px;font-weight:800;letter-spacing:.22em;margin:10px 0 0;padding-left:.22em}'+
  '.lan-codeh{opacity:.75;font-size:13px;margin-top:8px}'+
  '.lan-inp{flex:1 1 140px;min-width:0;padding:12px;font-size:22px;letter-spacing:.2em;text-transform:uppercase;text-align:center;border-radius:10px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:inherit;font-family:ui-monospace,Menlo,Consolas,monospace}'+
  '.lan-link{word-break:break-all;font-size:12px;opacity:.75;margin:8px auto 0;max-width:420px}'+
  '.lan-bar{height:8px;border-radius:99px;background:rgba(255,255,255,.15);overflow:hidden;margin-top:6px}'+
  '.lan-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#4f8cff,#37d6a0);transition:width .1s}'+
  '#lanRecv{position:fixed;inset:0;z-index:99999;background:#0b1220;color:#fff;overflow:auto;padding:max(16px,env(safe-area-inset-top)) 16px 24px;font-family:inherit}'+
  '#lanRecv .in{max-width:520px;margin:0 auto}'+
  '#lanRecv h2{margin:6px 0 4px;font-size:21px}';
  document.head.appendChild(s);
}

/* =====================================================================
   PHẦN 1 — MÁY TÍNH (gửi)
   ===================================================================== */
function initSender(root){
  injectCss();
  var items=[],seq=0,peer=null,peerP=null,conns=[],peerId=null,peerCode=null;

  root.innerHTML='';
  var h=el('h3',{style:'margin:4px 0 8px'},'📡 Chuyển file từ LAN');
  var drop=el('div',{'class':'lan-drop',tabindex:'0'});
  drop.appendChild(el('b',null,'⬆ Kéo file vào đây hoặc bấm để chọn'));
  drop.appendChild(el('span',{'class':'note'},'Chọn được nhiều file. Mã QR và mã số hiện ngay, thiết bị kia quét QR hoặc nhập mã là tải về.'));
  var inp=el('input',{type:'file',multiple:'multiple',style:'display:none'});
  var stat=el('div',{'class':'status info'},'Chưa có file nào.');
  var list=el('div',{'class':'lan-files'});
  var qrWrap=el('div',{'class':'lan-qrbox',style:'display:none'});
  var qrBox=el('div',{'class':'lan-qr'});
  var linkTx=el('div',{'class':'lan-link'});
  var btns=el('div',{'class':'bar',style:'justify-content:center'});
  var bCopy=el('button',{'class':'ghost sm',type:'button'},'🔗 Sao chép link');
  var bStop=el('button',{'class':'sec sm',type:'button'},'⏹ Dừng chia sẻ');
  btns.appendChild(bCopy);btns.appendChild(bStop);
  var codeH=el('div',{'class':'lan-codeh'},'Không quét được QR? Nhập mã này ở thiết bị nhận:');
  var codeTx=el('div',{'class':'lan-code'});
  qrWrap.appendChild(qrBox);qrWrap.appendChild(codeH);qrWrap.appendChild(codeTx);qrWrap.appendChild(linkTx);qrWrap.appendChild(btns);
  var note=el('div',{'class':'note',style:'text-align:center'},
    'Giữ trang này mở trong lúc điện thoại tải. Cùng Wi‑Fi thì nhanh nhất; nếu Wi‑Fi chặn kết nối trực tiếp, công cụ tự đi vòng qua máy chủ trung gian. Giữ màn hình điện thoại sáng khi đang chia sẻ. File không lưu lên mạng.');
  var tabs=el('div',{'class':'bar',style:'margin:0 0 10px'});
  var tS=el('button',{type:'button','class':'sm'},'📤 Gửi file');
  var tR=el('button',{type:'button','class':'sec sm'},'📥 Nhận file bằng mã');
  tabs.appendChild(tS);tabs.appendChild(tR);
  var sendPane=el('div'),recvPane=el('div',{style:'display:none'});
  [drop,inp,stat,list,qrWrap,note].forEach(function(n){sendPane.appendChild(n);});

  /* --- Tab nhận file bằng mã (không cần camera) --- */
  recvPane.appendChild(el('div',{'class':'note',style:'margin-bottom:8px'},
    'Trên thiết bị đang gửi (điện thoại hoặc máy tính), mở công cụ này, thêm file rồi đọc mã 6 ký tự hiện ra. Nhập mã vào đây để tải file về máy này.'));
  var rrow=el('div',{'class':'bar'});
  var rin=el('input',{'class':'lan-inp',type:'text',maxlength:'120',placeholder:'MÃ',autocomplete:'off',autocapitalize:'characters',spellcheck:'false'});
  var rgo=el('button',{type:'button'},'Kết nối');
  rrow.appendChild(rin);rrow.appendChild(rgo);
  var rbox=el('div',{style:'margin-top:8px'});
  recvPane.appendChild(rrow);recvPane.appendChild(rbox);
  var rcv=null;
  function connectCode(){
    var code=parseCode(rin.value);
    if(code.length<4){rbox.innerHTML='';rbox.appendChild(el('div',{'class':'status err'},'Hãy nhập mã gồm 6 ký tự.'));return;}
    if(rcv)rcv.destroy();
    rbox.innerHTML='';
    rcv=buildReceiver(rbox,PREFIX+code);
  }
  rgo.onclick=connectCode;
  rin.onkeydown=function(e){if(e.key==='Enter')connectCode();};
  function showTab(r){
    sendPane.style.display=r?'none':'block';recvPane.style.display=r?'block':'none';
    tS.className=r?'sec sm':'sm';tR.className=r?'sm':'sec sm';
    if(r)setTimeout(function(){rin.focus();},50);
  }
  tS.onclick=function(){showTab(false);};
  tR.onclick=function(){showTab(true);};
  [h,tabs,sendPane,recvPane].forEach(function(n){root.appendChild(n);});

  function setStat(t,cls){stat.textContent=t;stat.className='status '+(cls||'info');}

  function shareUrl(){
    var u=location.origin+location.pathname+'?lan='+peerCode;
    return u;
  }

  function renderList(){
    list.innerHTML='';
    items.forEach(function(it){
      var r=el('div',{'class':'lan-row'});
      r.appendChild(el('span',null,'📄'));
      r.appendChild(el('span',{'class':'nm',title:it.file.name},it.file.name));
      r.appendChild(el('span',{'class':'sz'},fmt(it.file.size)));
      var x=el('button',{'class':'lan-x',type:'button',title:'Bỏ file này'},'✕');
      x.onclick=function(){
        items=items.filter(function(o){return o!==it;});
        renderList();broadcastList();
        if(!items.length)stopAll(); else refreshStat();
      };
      r.appendChild(x);
      list.appendChild(r);
    });
  }

  function refreshStat(){
    if(!items.length){setStat('Chưa có file nào.');return;}
    var n=conns.filter(function(c){return c.open;}).length;
    setStat(n?('✅ '+n+' thiết bị đang kết nối — '+items.length+' file sẵn sàng.'):
      ('⏳ '+items.length+' file sẵn sàng. Dùng điện thoại quét mã QR bên dưới.'),n?'ok':'info');
  }

  function listMsg(){
    return JSON.stringify({t:'list',files:items.map(function(it){return {id:it.id,name:it.file.name,size:it.file.size};})});
  }
  function broadcastList(){conns.forEach(function(c){if(c.open)try{c.send(listMsg());}catch(e){}});}

  function onConn(c){
    c.on('open',function(){
      conns.push(c);
      try{c.send(listMsg());}catch(e){}
      refreshStat();
    });
    c.on('data',function(d){
      if(typeof d!=='string')return;
      var m;try{m=JSON.parse(d);}catch(e){return;}
      if(m.t==='get')sendFile(c,m.id);
    });
    var gone=function(){conns=conns.filter(function(o){return o!==c;});refreshStat();};
    c.on('close',gone);c.on('error',gone);
  }

  async function sendFile(c,id){
    var it=items.filter(function(o){return o.id===id;})[0];
    if(!it){try{c.send(JSON.stringify({t:'err',id:id,msg:'File không còn tồn tại.'}));}catch(e){}return;}
    var f=it.file,dc=c.dataChannel,off=0;
    c.send(JSON.stringify({t:'start',id:id,name:f.name,size:f.size}));
    while(off<f.size){
      if(!c.open)return;
      while(dc&&dc.bufferedAmount>HIGH){await sleep(30);if(!c.open)return;}
      var buf=await f.slice(off,off+CHUNK).arrayBuffer();
      var out=new Uint8Array(4+buf.byteLength);
      new DataView(out.buffer).setUint32(0,id);
      out.set(new Uint8Array(buf),4);
      c.send(out.buffer);
      off+=buf.byteLength;
    }
    if(c.open)c.send(JSON.stringify({t:'end',id:id}));
  }

  /* --- Giữ kết nối máy chủ bắt tay luôn sống (điện thoại khoá màn hình/chuyển tab sẽ làm rớt) --- */
  var keepT=null,wl=null;
  function lockScreen(){
    try{
      if(navigator.wakeLock&&!wl)navigator.wakeLock.request('screen').then(function(l){
        wl=l;l.addEventListener('release',function(){wl=null;});
      }).catch(function(){});
    }catch(e){}
  }
  function ensureAlive(){
    if(!peer||peer.destroyed)return;
    if(peer.disconnected){try{peer.reconnect();}catch(e){}}
  }
  function onVis(){if(document.visibilityState==='visible'){ensureAlive();lockScreen();}}
  function startKeep(){
    lockScreen();
    if(keepT)return;
    keepT=setInterval(ensureAlive,3000);
    document.addEventListener('visibilitychange',onVis);
  }
  function stopKeep(){
    clearInterval(keepT);keepT=null;
    document.removeEventListener('visibilitychange',onVis);
    try{if(wl)wl.release();}catch(e){}
    wl=null;
  }

  function ensurePeer(){
    if(peerP)return peerP;
    peerP=Promise.all([loadScript(PEER_SRC,hasPeer),getIce()]).then(function(r){
      var ice=r[1];
      function tryOpen(n){
        return new Promise(function(res,rej){
          var code=newCode(),id=PREFIX+code,p=new window.Peer(id,peerOpts(false,ice)),opened=false;
          var to=setTimeout(function(){
            if(!opened){try{p.destroy();}catch(x){}rej(new Error('Không nối được máy chủ bắt tay (PeerJS). Mạng có thể đang chặn — thử đổi mạng hoặc tắt VPN'));}
          },15000);
          p.on('open',function(){opened=true;clearTimeout(to);peer=p;peerId=id;peerCode=code;res(p);});
          p.on('connection',onConn);
          p.on('disconnected',function(){
            if(opened){setStat('⚠ Mất liên lạc máy chủ bắt tay, đang tự nối lại… (giữ trang này mở)','err');}
            setTimeout(function(){try{if(!p.destroyed)p.reconnect();}catch(e){}},1000);
          });
          p.on('error',function(e){
            var t=e&&e.type;
            if(!opened){clearTimeout(to);try{p.destroy();}catch(x){}rej(e);}
            else if(t==='network'||t==='server-error'||t==='socket-error'||t==='socket-closed')setStat('⚠ Mạng không ổn định, đang tự nối lại…','err');
            else if(t!=='peer-unavailable')setStat('⚠ Lỗi kết nối: '+(t||e.message),'err');
          });
          /* khi nối lại được máy chủ → trả trạng thái bình thường */
          p.on('open',function(){if(opened)refreshStat();});
        }).catch(function(e){
          if(e&&e.type==='unavailable-id'&&n<4)return tryOpen(n+1);
          throw e;
        });
      }
      return tryOpen(0);
    }).then(function(p){startKeep();return p;}).catch(function(e){peerP=null;throw e;});
    return peerP;
  }

  function showQR(){
    var url=shareUrl();
    return loadScript(QR_SRC,hasQR).then(function(){
      var q=window.qrcode(0,'M');
      q.addData(url);q.make();
      qrBox.innerHTML=q.createSvgTag({cellSize:6,margin:0,scalable:true});
      linkTx.textContent=url;
      codeTx.textContent=peerCode;
      qrWrap.style.display='block';
      if(location.protocol==='file:'||/^(localhost|127\.|\[::1\])/.test(location.hostname))
        setStat('⚠ Trang đang mở bằng địa chỉ nội bộ ('+location.host+') nên điện thoại không mở được link. Hãy mở công cụ bằng địa chỉ web của trang.','err');
    });
  }

  function addFiles(fl){
    fl=Array.prototype.slice.call(fl||[]);
    if(!fl.length)return;
    fl.forEach(function(f){items.push({id:++seq,file:f});});
    renderList();
    setStat('⏳ Đang tạo mã QR…');
    ensurePeer().then(function(){return showQR();}).then(function(){
      broadcastList();
      if(stat.className.indexOf('err')<0)refreshStat();
    }).catch(function(e){
      setStat('⚠ Không tạo được kết nối: '+(e&&(e.message||e.type)||e)+'. Cần có Internet để khởi tạo.','err');
    });
  }

  function stopAll(){
    conns.forEach(function(c){try{c.close();}catch(e){}});
    conns=[];stopKeep();
    if(peer){try{peer.destroy();}catch(e){}}
    peer=null;peerP=null;peerId=null;peerCode=null;items=[];
    qrWrap.style.display='none';qrBox.innerHTML='';
    renderList();setStat('Đã dừng chia sẻ. Chọn file mới để tạo mã QR khác.');
  }

  drop.onclick=function(){inp.click();};
  drop.onkeydown=function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();inp.click();}};
  inp.onchange=function(){addFiles(inp.files);inp.value='';};
  ['dragenter','dragover'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.add('over');});});
  ['dragleave','drop'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.remove('over');});});
  drop.addEventListener('drop',function(e){addFiles(e.dataTransfer&&e.dataTransfer.files);});
  /* Cho phép kéo thả ở bất kỳ đâu trong khung công cụ */
  root.addEventListener('dragover',function(e){e.preventDefault();});
  root.addEventListener('drop',function(e){if(e.target!==drop&&!drop.contains(e.target)){e.preventDefault();addFiles(e.dataTransfer&&e.dataTransfer.files);}});
  bStop.onclick=stopAll;
  bCopy.onclick=function(){
    var u=shareUrl();
    var done=function(){bCopy.textContent='✅ Đã chép';setTimeout(function(){bCopy.textContent='🔗 Sao chép link';},1500);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(u).then(done,function(){});
    else{var t=el('textarea');t.value=u;document.body.appendChild(t);t.select();try{document.execCommand('copy');done();}catch(e){}t.remove();}
  };
}

/* =====================================================================
   PHẦN 2 — ĐIỆN THOẠI (nhận): mở link ?lan=MÃ
   ===================================================================== */
function buildReceiver(inn,id){
  injectCss();
  var stat=el('div',{'class':'status info',style:'margin:8px 0'},'⏳ Đang kết nối tới thiết bị gửi…');
  var retry=el('button',{type:'button','class':'sm',style:'display:none;margin:0 0 8px'},'🔄 Thử kết nối lại');
  var listEl=el('div',{'class':'lan-files'});
  var allBtn=el('button',{type:'button',style:'display:none;width:100%;padding:12px;font-size:16px'},'⬇ Tải tất cả');
  inn.appendChild(stat);inn.appendChild(retry);inn.appendChild(listEl);inn.appendChild(allBtn);

  var peer=null,conn=null,files=[],rows={},tr={},auto=true,timer=null,gen=0,dead=false,unavail=0;
  /* Lần 1: đường trực tiếp (nhanh, cùng Wi‑Fi). Lần 2: ép đi qua TURN (khi Wi‑Fi chặn kết nối trực tiếp). */
  var ATTEMPTS=[
    {relay:false,wait:12000,msg:'⏳ Đang kết nối tới thiết bị gửi…'},
    {relay:true,wait:25000,msg:'⏳ Đang thử đường truyền dự phòng (qua máy chủ trung gian)…'}
  ];
  function setStat(t,cls){stat.textContent=t;stat.className='status '+(cls||'info');}
  function clearT(){clearTimeout(timer);timer=null;}
  function killPeer(){clearT();try{if(peer)peer.destroy();}catch(e){}peer=null;conn=null;}
  function destroy(){dead=true;gen++;killPeer();}

  function render(){
    listEl.innerHTML='';rows={};
    files.forEach(function(f){
      var r=el('div',{'class':'lan-row',style:'flex-wrap:wrap'});
      r.appendChild(el('span',null,'📄'));
      r.appendChild(el('span',{'class':'nm',style:'white-space:normal;word-break:break-all'},f.name));
      r.appendChild(el('span',{'class':'sz'},fmt(f.size)));
      var b=el('button',{'class':'sm',type:'button'},'⬇ Tải');
      b.onclick=function(){return download(f.id);};
      r.appendChild(b);
      var bar=el('div',{'class':'lan-bar',style:'flex:1 1 100%;display:none'}),fill=el('i');
      bar.appendChild(fill);r.appendChild(bar);
      listEl.appendChild(r);
      rows[f.id]={btn:b,bar:bar,fill:fill};
    });
    allBtn.style.display=files.length>1?'block':'none';
  }

  function resetRow(fid,txt){
    var row=rows[fid];
    if(row){row.btn.disabled=false;row.btn.textContent=txt||'⬇ Tải';}
  }

  function download(fid){
    return new Promise(function(resolve){
      var f=files.filter(function(o){return o.id===fid;})[0];
      if(!f)return resolve();
      if(!conn||!conn.open){setStat('⚠ Chưa kết nối với thiết bị gửi. Bấm "Thử kết nối lại".','err');retry.style.display='inline-block';return resolve();}
      if(tr[fid])return resolve();
      var row=rows[fid];
      tr[fid]={name:f.name,size:f.size,chunks:[],got:0,done:function(){resolve();}};
      row.btn.disabled=true;row.btn.textContent='Đang tải…';
      row.bar.style.display='block';row.fill.style.width='0%';
      try{conn.send(JSON.stringify({t:'get',id:fid}));}
      catch(e){delete tr[fid];resetRow(fid);setStat('⚠ Không gửi được yêu cầu tải: '+(e&&e.message||e),'err');resolve();}
    });
  }

  function onData(d){
    if(typeof d==='string'){
      var m;try{m=JSON.parse(d);}catch(e){return;}
      if(m.t==='list'){
        files=m.files||[];render();
        setStat(files.length?('✅ Đã kết nối — '+files.length+' file.'):'✅ Đã kết nối. Thiết bị gửi chưa chọn file.','ok');
        if(auto&&files.length===1){auto=false;download(files[0].id);}
        else auto=false;
      }else if(m.t==='err'){
        setStat('⚠ '+m.msg,'err');
        var te=tr[m.id];if(te){delete tr[m.id];resetRow(m.id);te.done();}
      }else if(m.t==='end'){
        var t=tr[m.id];if(!t)return;
        delete tr[m.id];
        if(t.size&&t.got!==t.size){
          setStat('⚠ File "'+t.name+'" nhận thiếu dữ liệu ('+fmt(t.got)+'/'+fmt(t.size)+'). Bấm tải lại.','err');
          resetRow(m.id,'🔄 Tải lại');t.done();return;
        }
        saveBlob(new Blob(t.chunks,{type:'application/octet-stream'}),t.name);
        var row=rows[m.id];
        if(row){row.fill.style.width='100%';row.btn.disabled=false;row.btn.textContent='✅ Xong — tải lại';}
        t.done();
      }
    }else if(d&&typeof d==='object'&&d.byteLength!=null){
      /* ArrayBuffer (hoặc Uint8Array/Blob-like đã chuyển thành buffer) */
      var ab=d.buffer&&d.byteOffset!=null?d.buffer.slice(d.byteOffset,d.byteOffset+d.byteLength):d;
      if(ab.byteLength<4)return;
      var fid=new DataView(ab).getUint32(0),t2=tr[fid];
      if(!t2)return;
      var part=ab.slice(4);
      t2.chunks.push(part);t2.got+=part.byteLength;
      var rw=rows[fid];
      if(rw&&t2.size)rw.fill.style.width=Math.min(100,t2.got/t2.size*100).toFixed(1)+'%';
    }
  }

  function abortTransfers(txt){
    Object.keys(tr).forEach(function(k){
      var t=tr[k];delete tr[k];resetRow(+k,txt||'🔄 Tải lại');t.done();
    });
  }

  allBtn.onclick=function(){
    allBtn.disabled=true;
    var q=Promise.resolve();
    files.forEach(function(f){q=q.then(function(){return download(f.id);});});
    q.then(function(){allBtn.disabled=false;});
  };

  function giveUp(reason){
    var M={
      unavailable:'⚠ Không thấy thiết bị gửi với mã này. Kiểm tra: nhập đúng mã chưa; thiết bị gửi còn mở trang chia sẻ (đừng khoá màn hình, đừng tắt tab) và đã thêm file; chưa bấm "Dừng chia sẻ".',
      signal:'⚠ Không nối được máy chủ bắt tay (PeerJS). Mạng này có thể đang chặn: thử tắt VPN/DNS chặn, hoặc dùng 4G ở thiết bị này rồi bấm "Thử kết nối lại".',
      other:'⚠ Hai thiết bị đã tìm thấy nhau nhưng không mở được đường truyền, kể cả đường trung gian. Thử: tắt VPN/Private DNS, bật–tắt Wi‑Fi, hoặc chuyển 1 thiết bị sang 4G rồi bấm "Thử kết nối lại". (Mạng trường/cơ quan chặn UDP/WebRTC thì cần TURN riêng — xem ghi chú đầu file.)'
    };
    setStat(M[reason]||M.other,'err');
    retry.style.display='inline-block';
  }

  function start(n){
    if(dead)return;
    killPeer();
    retry.style.display='none';
    var g=++gen,A=ATTEMPTS[n],opened=false,sigOpen=false;
    setStat(A.msg,'info');
    function next(reason){
      if(g!==gen||dead)return;
      gen++;killPeer();
      if(n+1<ATTEMPTS.length)start(n+1);else giveUp(reason);
    }
    Promise.all([loadScript(PEER_SRC,hasPeer),getIce()]).then(function(r){
      if(g!==gen||dead)return;
      var p;
      try{p=new window.Peer(peerOpts(A.relay,r[1]));}catch(e){return next('other');}
      peer=p;
      timer=setTimeout(function(){next(sigOpen?'other':'signal');},A.wait);
      p.on('open',function(){
        if(g!==gen)return;
        sigOpen=true;
        var c=p.connect(id,{reliable:true,serialization:'raw'});
        conn=c;
        c.on('open',function(){
          if(g!==gen)return;
          opened=true;clearT();
          pathInfo(c.peerConnection).then(function(txt){
            if(g===gen&&txt&&stat.className.indexOf('ok')>=0&&stat.textContent.indexOf('(')<0)stat.textContent+=' ('+txt+')';
          });
        });
        c.on('data',function(d){if(g===gen)onData(d);});
        c.on('close',function(){
          if(g!==gen)return;
          if(!opened)return next('other');
          abortTransfers();
          setStat('⚠ Thiết bị gửi đã ngắt kết nối. Bấm "Thử kết nối lại" nếu cần tải tiếp.','err');
          retry.style.display='inline-block';
        });
        c.on('error',function(e){
          if(g!==gen)return;
          if(!opened)next('other');
          else setStat('⚠ Lỗi kết nối: '+(e&&e.message||e),'err');
        });
        var pc=c.peerConnection;
        if(pc&&pc.addEventListener)pc.addEventListener('iceconnectionstatechange',function(){
          if(g!==gen)return;
          if(pc.iceConnectionState==='failed'&&!opened)next('other');
        });
      });
      p.on('error',function(e){
        if(g!==gen)return;
        var t=e&&e.type;
        if(t==='peer-unavailable'){
          /* Có thể thiết bị gửi đang nối lại máy chủ → thử lại vài lần trước khi báo lỗi */
          gen++;killPeer();
          if(++unavail<=3){setStat('⏳ Chưa thấy thiết bị gửi, đang thử lại ('+unavail+'/3)…','info');setTimeout(function(){start(n);},2500);}
          else giveUp('unavailable');
          return;
        }
        if(!opened){
          next((t==='network'||t==='server-error'||t==='socket-error'||t==='socket-closed')?'signal':'other');
        }else setStat('⚠ Lỗi: '+(t||(e&&e.message)),'err');
      });
    }).catch(function(e){
      if(g===gen&&!dead)setStat('⚠ '+e.message,'err');
    });
  }

  retry.onclick=function(){unavail=0;auto=true;start(0);};
  start(0);
  return {destroy:destroy};
}

function initReceiver(code){
  injectCss();
  var ov=el('div',{id:'lanRecv'}),inn=el('div',{'class':'in'});
  ov.appendChild(inn);
  var top=el('div',{style:'display:flex;justify-content:space-between;align-items:center'});
  top.appendChild(el('h2',null,'📥 Nhận file'));
  var close=el('button',{'class':'lan-x',type:'button',title:'Đóng',style:'font-size:24px'},'✕');
  top.appendChild(close);
  var body=el('div');
  inn.appendChild(top);inn.appendChild(body);
  document.body.appendChild(ov);
  var r=buildReceiver(body,PREFIX+code);
  close.onclick=function(){
    r.destroy();ov.remove();
    try{history.replaceState(null,'',location.pathname);}catch(e){}
  };
}

/* =====================================================================
   KHỞI TẠO
   ===================================================================== */
function boot(){
  var root=document.getElementById('utLan');
  if(root)initSender(root);
  var m=/[?&]lan=([A-Za-z0-9_-]+)/.exec(location.search);
  if(m)initReceiver(parseCode(m[1]));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
