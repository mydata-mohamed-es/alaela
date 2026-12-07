/* لمتنا calls: loaded only when a call starts or arrives. Never at boot. */
(function () {
  if (window.__ltc) return;
  window.__ltc = 1;
  var B = window.__lt;
  var STUN = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];
  var T = {
    ring: "جاري الاتصال",
    incoming: "مكالمة واردة",
    connecting: "جاري الاتصال",
    failed: "مش قادر أوصل بالمكالمة",
    declined: "المكالمة اترفضت",
    ended: "المكالمة انتهت",
    micAsk: "لازم تسمح بالمايك عشان المكالمة تشتغل",
    back: "رجوع للدردشة",
    reconnecting: "الاتصال ضعيف…",
    end: "إنهاء"
  };
  var pc = null, local = null, remote = null, row = null, ch = null, ring = null, tick = null;
  var muted = false, camOn = true, startedAt = 0, listenOnly = false, applied = {}, pollTimer = null, deadTimer = null;

  function sb() { return B.sb(); }
  function uid() { return B.me(); }
  function $(id) { return document.getElementById(id); }
  function toast(m) { try { B.toast(m); } catch (e) {} }

  function css() {
    if ($("callCss")) return;
    var s = document.createElement("style");
    s.id = "callCss";
    s.textContent = [
      "#callOv{position:fixed;inset:0;z-index:9999;background:#0b141a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-family:inherit}",
      "#callOv.hidden{display:none}",
      "#callOv .call-av{font-size:64px;line-height:1}",
      "#callOv .call-name{font-size:22px;font-weight:600}",
      "#callOv .call-state{font-size:15px;opacity:.8;direction:rtl}",
      "#callOv .call-hint{font-size:13px;opacity:.65;max-width:80%;text-align:center;direction:rtl}",
      "#callOv .call-row{display:flex;gap:18px;margin-top:10px}",
      "#callOv .call-btn{width:56px;height:56px;border-radius:50%;border:0;font-size:22px;background:#2a3942;color:#fff}",
      "#callOv .call-btn.end{background:#ea4335}",
      "#callOv .call-btn.ok{background:#00a884}",
      "#callOv .call-btn.off{opacity:.45}",
      "#callOv video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
      "#callOv.video .call-av,#callOv.video .call-name{display:none}",
      "#callOv .call-body{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:12px}",
      "#callOv.video .call-body{margin-top:auto;margin-bottom:28px}",
      "#callBtn{background:none;border:0;font-size:20px;padding:6px 8px;color:inherit}"
    ].join("");
    document.head.appendChild(s);
  }

  function overlay() {
    var ov = $("callOv");
    if (ov) return ov;
    css();
    ov = document.createElement("div");
    ov.id = "callOv";
    ov.className = "hidden";
    ov.innerHTML =
      '<video id="callVideo" class="hidden" playsinline autoplay></video>' +
      '<audio id="callAudio" autoplay></audio>' +
      '<div class="call-body">' +
      '<div id="callAv" class="call-av">📞</div>' +
      '<div id="callName" class="call-name"></div>' +
      '<div id="callState" class="call-state"></div>' +
      '<div id="callHint" class="call-hint hidden"></div>' +
      '<div class="call-row">' +
      '<button id="callMute" class="call-btn" type="button" aria-label="كتم">🎙️</button>' +
      '<button id="callCam" class="call-btn" type="button" aria-label="كاميرا">🎥</button>' +
      '<button id="callAccept" class="call-btn ok hidden" type="button" aria-label="رد">✓</button>' +
      '<button id="callEnd" class="call-btn end" type="button" aria-label="إنهاء">✕</button>' +
      '</div></div>';
    document.body.appendChild(ov);
    $("callEnd").onclick = function () { hangup(); };
    $("callAccept").onclick = function () { accept(); };
    $("callMute").onclick = function () {
      muted = !muted;
      if (local) local.getAudioTracks().forEach(function (tr) { tr.enabled = !muted; });
      $("callMute").classList.toggle("off", muted);
    };
    $("callCam").onclick = function () {
      camOn = !camOn;
      if (local) local.getVideoTracks().forEach(function (tr) { tr.enabled = camOn; });
      $("callCam").classList.toggle("off", !camOn);
    };
    return ov;
  }

  function show(state, name, incoming, kind) {
    var ov = overlay();
    ov.classList.remove("hidden");
    ov.classList.toggle("video", kind === "video");
    $("callName").textContent = name || "";
    $("callState").textContent = state || "";
    $("callAccept").classList.toggle("hidden", !incoming);
    $("callMute").classList.toggle("hidden", incoming || listenOnly);
    $("callCam").classList.toggle("hidden", incoming || kind !== "video" || listenOnly);
    $("callVideo").classList.toggle("hidden", kind !== "video");
  }

  function hint(msg) {
    var h = $("callHint");
    if (!h) return;
    h.textContent = msg || "";
    h.classList.toggle("hidden", !msg);
  }

  function hide() {
    var ov = $("callOv");
    if (ov) ov.classList.add("hidden");
    var v = $("callVideo"); if (v) v.srcObject = null;
    var a = $("callAudio"); if (a) a.srcObject = null;
    hint("");
    if (ring) { clearInterval(ring); ring = null; }
    if (tick) { clearInterval(tick); tick = null; }
    if (deadTimer) { clearTimeout(deadTimer); deadTimer = null; }
  }

  function beep(on) {
    if (ring) { clearInterval(ring); ring = null; }
    if (!on) return;
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      var tone = function () {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 480; g.gain.value = 0.08;
        o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.45);
      };
      tone(); ring = setInterval(tone, 1800);
    } catch (e) {}
  }

  function duration() {
    startedAt = Date.now();
    if (tick) clearInterval(tick);
    tick = setInterval(function () {
      var s = Math.floor((Date.now() - startedAt) / 1000), m = Math.floor(s / 60), st = $("callState");
      if (st) st.textContent = (m < 10 ? "0" : "") + m + ":" + ((s % 60) < 10 ? "0" : "") + (s % 60);
    }, 1000);
  }

  function dead() {
    if (deadTimer) clearTimeout(deadTimer);
    deadTimer = setTimeout(function () {
      if (!pc || pc.connectionState === "connected" || pc.connectionState === "completed") return;
      var st = $("callState");
      if (st) st.textContent = T.failed;
      hint(T.back);
    }, 20000);
  }

  async function media(kind) {
    if (local) return local;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { listenOnly = true; return null; }
    hint(T.micAsk);
    var gum = navigator.mediaDevices.getUserMedia({ audio: true, video: kind === "video" });
    var timeout = new Promise(function (_, rej) { setTimeout(function () { rej(new Error("media timeout")); }, 6000); });
    try {
      local = await Promise.race([gum, timeout]);
      hint("");
      var v = $("callVideo");
      if (v && kind === "video") { v.srcObject = local; v.muted = true; }
    } catch (e) {
      listenOnly = true;
      hint(T.micAsk);
      gum.then(function (st) { st.getTracks().forEach(function (tr) { tr.stop(); }); }).catch(function () {});
    }
    return local;
  }

  async function ice() {
    var servers = STUN;
    try {
      var r = await sb().rpc("turn_config");
      if (!r.error && Array.isArray(r.data) && r.data.length) servers = r.data.concat(STUN);
    } catch (e) {}
    return servers;
  }

  function startPoll(callId, kind) {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(function () { drain(callId, kind); }, 1500);
    drain(callId, kind);
  }

  async function peer(kind, callId) {
    pc = new RTCPeerConnection({ iceServers: await ice(), iceCandidatePoolSize: 2 });
    remote = new MediaStream();
    var a = $("callAudio");
    a.srcObject = remote;
    var v = $("callVideo");
    if (v && kind === "video") v.srcObject = remote;
    startPoll(callId, kind);
    dead();
    var st = await media(kind);
    if (st) { st.getTracks().forEach(function (tr) { pc.addTrack(tr, st); }); }
    else {
      pc.addTransceiver("audio", { direction: "recvonly" });
      if (kind === "video") pc.addTransceiver("video", { direction: "recvonly" });
    }
    pc.ontrack = function (e) {
      e.streams[0].getTracks().forEach(function (tr) {
        if (!remote.getTracks().some(function (x) { return x.id === tr.id; })) remote.addTrack(tr);
      });
      a.play().catch(function () {});
      if (v && kind === "video") v.play().catch(function () {});
    };
    pc.onicecandidate = function (e) { if (e.candidate) signal(callId, "ice", e.candidate.toJSON()); };
    pc.onconnectionstatechange = function () {
      if (!pc) return;
      if (pc.connectionState === "connected") { hint(""); if (deadTimer) { clearTimeout(deadTimer); deadTimer = null; } }
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        var s = $("callState"); if (s) s.textContent = T.reconnecting;
      }
    };
    return pc;
  }

  async function signal(callId, kind, payload) {
    try { await sb().from("call_signals").insert({ call_id: callId, from_user: uid(), to_user: null, kind: kind, payload: payload }); } catch (e) {}
  }

  async function drain(callId, kind) {
    var r = await sb().from("call_signals").select("id,from_user,kind,payload,created_at").eq("call_id", callId).order("id", { ascending: true });
    var rows = (r.data || []).filter(function (x) { return x.from_user !== uid(); });
    for (var i = 0; i < rows.length; i++) await apply(rows[i], kind);
  }

  async function apply(s, kind) {
    if (!pc || applied[s.id]) return;
    applied[s.id] = true;
    try {
      if (s.kind === "offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(s.payload));
        var ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await signal(s.call_id, "answer", ans);
      } else if (s.kind === "answer") {
        if (pc.signalingState !== "stable") await pc.setRemoteDescription(new RTCSessionDescription(s.payload));
      } else if (s.kind === "ice") {
        await pc.addIceCandidate(new RTCIceCandidate(s.payload));
      }
    } catch (e) {}
  }

  function watch(callId, kind, onStatus) {
    if (ch) { try { sb().removeChannel(ch); } catch (e) {} }
    ch = sb().channel("call-" + callId)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "calls", filter: "id=eq." + callId },
        function (p) { if (onStatus) onStatus(p.new); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_signals", filter: "call_id=eq." + callId },
        function (p) { var s = p.new; if (s.from_user !== uid()) apply(s, kind); })
      .subscribe();
  }

  async function start(kind) {
    var cur = B.cur();
    if (!cur || !cur.peer || !cur.peer.id) { toast(T.failed); return; }
    if (row) return;
    var me = uid(), other = cur.peer.id;
    var r = await sb().from("calls").insert({
      caller: me, callee: other, conversation_id: cur.id, kind: kind, status: "ringing", is_group: false
    }).select().single();
    if (r.error || !r.data) { toast(T.failed); return; }
    row = r.data;
    show(T.ring, cur.peer.nickname, false, kind);
    beep(true);
    watch(row.id, kind, async function (n) {
      if (n.status === "accepted" && row.status === "ringing") {
        row = n; beep(false); duration();
        try {
          await peer(kind, row.id);
          var offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await signal(row.id, "offer", offer);
          await drain(row.id, kind);
        } catch (e) { toast(T.failed); hangup(); }
      } else if (n.status === "declined" || n.status === "ended") {
        row = n; cleanup();
        toast(n.status === "declined" ? T.declined : T.ended);
      }
    });
  }

  async function incoming(c) {
    if (row || !c) return;
    row = c;
    var name = "";
    try {
      var p = await sb().from("profiles").select("nickname").eq("id", c.caller).single();
      if (p.data) name = p.data.nickname;
    } catch (e) {}
    show(T.incoming, name, true, c.kind);
    beep(true);
    watch(c.id, c.kind, function (n) {
      if (n.status === "ended" || n.status === "declined") { row = n; cleanup(); }
    });
  }

  async function accept() {
    if (!row) return;
    beep(false);
    var kind = row.kind;
    await sb().from("calls").update({ status: "accepted", answered_at: new Date().toISOString() }).eq("id", row.id);
    show(T.connecting, $("callName").textContent, false, kind);
    duration();
    await peer(kind, row.id);
    await drain(row.id, kind);
  }

  async function hangup() {
    if (row) {
      try {
        await sb().from("calls").update({ status: row.status === "ringing" ? "declined" : "ended", ended_at: new Date().toISOString() }).eq("id", row.id);
      } catch (e) {}
    }
    cleanup();
  }

  function cleanup() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    applied = {};
    if (pc) { try { pc.close(); } catch (e) {} pc = null; }
    if (local) { local.getTracks().forEach(function (tr) { tr.stop(); }); local = null; }
    remote = null;
    if (ch) { try { sb().removeChannel(ch); } catch (e) {} ch = null; }
    row = null; muted = false; camOn = true; startedAt = 0; listenOnly = false;
    hide();
  }

  window.__ltcStart = function (kind) { return start(kind || "audio"); };
  window.__ltcIncoming = function (c) { return incoming(c); };
})();
