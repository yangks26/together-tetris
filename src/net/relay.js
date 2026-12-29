// 같이 테트리스 — 중계(relay) 연결: WebRTC 가 막힐 때 쓰는 MQTT-over-WSS 중계
// 모바일 데이터·엄격한 공유기·방화벽에서는 UDP 가 막혀 P2P 데이터 채널이 열리지 않는다.
// 그럴 때만 방 메시지를 공개 MQTT 브로커(EMQX → HiveMQ → Eclipse)의 방 전용 주제(방 코드 + 방 열쇠)로 주고받는다.
// PeerJS 와 같은 최소 인터페이스만 흉내 낸다: on('open'|'connection'|'error'|'disconnected'), connect(), destroy(), conn.on/send/close.

export const RELAY_BROKERS = (function () {
  try { const q = new URLSearchParams(location.search).get('relay'); if (q && /^wss?:\/\//.test(q)) return [q]; } catch (e) {}
  // 443 포트는 HTTPS 처럼 보여 방화벽이 막는 경우가 적다 → Eclipse 공개 브로커를 마지막에 둠
  return ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://mqtt.eclipseprojects.io:443/mqtt'];
})();
let relayBrokerIdx = 0;

function mqttEncodeStr(s) {
  const b = new TextEncoder().encode(String(s));
  const out = new Uint8Array(2 + b.length);
  out[0] = (b.length >> 8) & 255; out[1] = b.length & 255; out.set(b, 2);
  return out;
}
function mqttPacket(typeByte, parts) {
  let len = 0; for (const p of parts) len += p.length;
  const rem = []; let n = len;
  do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; rem.push(d); } while (n > 0);
  const out = new Uint8Array(1 + rem.length + len);
  out[0] = typeByte; out.set(rem, 1);
  let o = 1 + rem.length; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function mqttConnectPacket(clientId, keepalive) {
  const vh = new Uint8Array([0, 4, 77, 81, 84, 84, 4, 2, (keepalive >> 8) & 255, keepalive & 255]); // "MQTT" v3.1.1, clean session
  return mqttPacket(0x10, [vh, mqttEncodeStr(clientId)]);
}
function mqttPublishPacket(topic, payloadStr, retain) {
  return mqttPacket(retain ? 0x31 : 0x30, [mqttEncodeStr(topic), new TextEncoder().encode(payloadStr)]);
}
function mqttSubscribePacket(topic, pid) {
  return mqttPacket(0x82, [new Uint8Array([(pid >> 8) & 255, pid & 255]), mqttEncodeStr(topic), new Uint8Array([0])]);
}
function mqttOpen(url, clientId, onMessage, onClose) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WebSocket(url, 'mqtt'); } catch (e) { reject(e); return; }
    ws.binaryType = 'arraybuffer';
    let settled = false, closed = false, buf = new Uint8Array(0), pingT = 0, pid = 1;
    const api = {
      publish(topic, payload, retain) { if (ws.readyState === 1) { try { ws.send(mqttPublishPacket(topic, payload, !!retain)); } catch (e) {} } },
      subscribe(topic) { if (ws.readyState === 1) { try { ws.send(mqttSubscribePacket(topic, ++pid)); } catch (e) {} } },
      close() { if (closed) return; closed = true; try { ws.send(new Uint8Array([0xE0, 0x00])); } catch (e) {} try { ws.close(); } catch (e) {} clearInterval(pingT); }
    };
    const to = setTimeout(() => { if (!settled) { settled = true; try { ws.close(); } catch (e) {} reject(new Error('relay_timeout')); } }, 6000);
    ws.onerror = () => { if (!settled) { settled = true; clearTimeout(to); reject(new Error('relay_error')); } };
    ws.onclose = () => {
      clearInterval(pingT);
      if (!settled) { settled = true; clearTimeout(to); reject(new Error('relay_closed')); return; }
      if (!closed) { closed = true; try { onClose && onClose(); } catch (e) {} }
    };
    ws.onopen = () => { try { ws.send(mqttConnectPacket(clientId, 30)); } catch (e) {} };
    ws.onmessage = (ev) => {
      const chunk = new Uint8Array(ev.data);
      const nb = new Uint8Array(buf.length + chunk.length); nb.set(buf); nb.set(chunk, buf.length); buf = nb;
      for (;;) {
        if (buf.length < 2) break;
        let mult = 1, len = 0, i = 1, d = 0;
        do {
          if (i >= buf.length) { i = -1; break; }
          d = buf[i++]; len += (d & 127) * mult; mult *= 128;
        } while (d & 128);
        if (i < 0 || buf.length < i + len) break;
        const type = buf[0] >> 4;
        const body = buf.subarray(i, i + len);
        buf = buf.subarray(i + len);
        if (type === 2) { // CONNACK
          if (body[1] !== 0) { settled = true; clearTimeout(to); reject(new Error('connack_' + body[1])); return; }
          settled = true; clearTimeout(to);
          pingT = setInterval(() => { if (ws.readyState === 1) { try { ws.send(new Uint8Array([0xC0, 0x00])); } catch (e) {} } }, 20000);
          resolve(api);
        } else if (type === 3) { // PUBLISH (QoS 0)
          const tl = (body[0] << 8) | body[1];
          const topic = new TextDecoder().decode(body.subarray(2, 2 + tl));
          const payload = new TextDecoder().decode(body.subarray(2 + tl));
          try { onMessage(topic, payload); } catch (e) {}
        }
      }
    };
  });
}

export function makeRelayPeerCtor(roomId, key) {
  const topic = 'together-tetris/v2/' + roomId + '/' + (key || 'x') + '/m';
  const beaconTopic = 'together-tetris/v2/' + roomId + '/' + (key || 'x') + '/h';

  function RelayConn(peerId, owner) {
    this.peer = peerId; this.open = false; this.closed = false; this._h = {}; this._owner = owner;
    this._pend = {}; this._pt = 0; this._jt = 0; this.__relay = true;
  }
  RelayConn.prototype.on = function (ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); return this; };
  RelayConn.prototype.emit = function (ev, a) { const l = this._h[ev]; if (l) for (const f of l.slice()) { try { f(a); } catch (e) {} } };
  RelayConn.prototype.send = function (m) {
    if (this.closed) return;
    // presence 패치는 350ms 동안 합쳐 보낸다(플레이 중 7Hz 패치를 공용 브로커로 그대로 흘리지 않게).
    if (m && typeof m === 'object' && (m.t === 'p' || m.t === 'u') && m.p && typeof m.p === 'object') {
      const k = m.t + '|' + (m.id || '');
      const slot = this._pend[k];
      if (slot) Object.assign(slot.p, m.p);
      else this._pend[k] = { t: m.t, id: m.id, p: Object.assign({}, m.p) };
      if (!this._pt) this._pt = setTimeout(() => this._flush(), 350);
      return;
    }
    this._owner._send(this.peer, 'm', m);
  };
  RelayConn.prototype._flush = function () {
    this._pt = 0;
    const keys = Object.keys(this._pend);
    if (!keys.length || this.closed) { this._pend = {}; return; }
    const items = keys.map((k) => this._pend[k]); this._pend = {};
    for (const it of items) {
      const m = { t: it.t, p: it.p };
      if (it.t === 'u' && it.id) m.id = it.id;
      this._owner._send(this.peer, 'm', m);
    }
  };
  RelayConn.prototype.close = function () {
    if (this.closed) return;
    clearTimeout(this._pt); clearTimeout(this._jt);
    this.closed = true; this.open = false;
    this._owner._send(this.peer, 'x', null);
    this.emit('close');
  };

  function RelayPeer(id) {
    this._h = {};
    this.destroyed = false;
    this._conns = new Map();
    this._seen = new Map();     // peerId -> 마지막으로 들은 시각
    this._pending = [];
    this._q = [];
    this._mq = null;
    this._open = false;
    this._opened = false;
    this._beacon = null;
    this._beaconT = 0;
    this._hbT = 0;
    this._reconT = 0;
    this._reconAttempt = 0;
    this._fixed = (typeof id === 'string' && id.length > 0);
    this.id = this._fixed ? id : ('v' + Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8));
    this._start(0);
  }
  RelayPeer.prototype.on = function (ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); return this; };
  RelayPeer.prototype.emit = function (ev, a) { const l = this._h[ev]; if (l) for (const f of l.slice()) { try { f(a); } catch (e) {} } };
  RelayPeer.prototype.reconnect = function () {};
  RelayPeer.prototype._start = function (attempt) {
    if (this.destroyed) return;
    const url = RELAY_BROKERS[(relayBrokerIdx + attempt) % RELAY_BROKERS.length];
    const cid = 'tt-' + Math.random().toString(36).slice(2, 10);
    mqttOpen(url, cid, (t, p) => this._onMsg(t, p), () => this._onWsClose())
      .then((mq) => {
        if (this.destroyed) { mq.close(); return; }
        relayBrokerIdx = (relayBrokerIdx + attempt) % RELAY_BROKERS.length;
        this._mq = mq;
        this._reconAttempt = 0;
        mq.subscribe(topic);
        if (this._fixed) mq.subscribe(beaconTopic);
        this._ready(mq);
      })
      .catch(() => {
        if (this.destroyed) return;
        if (attempt + 1 < RELAY_BROKERS.length) this._start(attempt + 1);
        else if (this._opened) this._scheduleReconnect();
        else this.emit('error', { type: 'server-error', message: 'relay_unavailable' });
      });
  };
  RelayPeer.prototype._ready = function (mq) {
    const go = () => {
      if (this.destroyed || this._mq !== mq) return;
      if (this._fixed && !this._opened) {
        const other = this._beacon && this._beacon.id !== this.id && (Date.now() - Number(this._beacon.at || 0)) < 90000;
        if (other) { this.emit('error', { type: 'unavailable-id' }); this.destroy(); return; }
      }
      if (this._fixed) {
        this._publishBeacon();
        if (!this._beaconT) this._beaconT = setInterval(() => { if (!this.destroyed) this._publishBeacon(); }, 20000);
      }
      if (!this._hbT) this._hbT = setInterval(() => this._hbCheck(), 5000);
      this._open = true;
      const first = !this._opened;
      this._opened = true;
      for (const p of this._q.splice(0)) { try { mq.publish(topic, p, false); } catch (e) {} }
      for (const f of this._pending.splice(0)) { try { f(); } catch (e) {} }
      if (first) this.emit('open', this.id);
    };
    if (this._fixed && !this._opened) setTimeout(go, 350); else setTimeout(go, 30);
  };
  RelayPeer.prototype._publishBeacon = function () {
    if (this._mq) this._mq.publish(beaconTopic, JSON.stringify({ id: this.id, at: Date.now() }), true);
  };
  RelayPeer.prototype._send = function (to, k, m) {
    const payload = JSON.stringify({ f: this.id, to, k, m });
    if (this._mq && this._open && !this.destroyed) { try { this._mq.publish(topic, payload, false); } catch (e) {} }
    else if (!this.destroyed) this._q.push(payload);
  };
  // 5초마다 살아 있음을 알리고, 75초 넘게 조용한 상대는 끊긴 것으로 정리한다(탭 닫힘·네트워크 끊김 대비).
  RelayPeer.prototype._hbCheck = function () {
    if (this.destroyed || !this._open) return;
    const now = Date.now();
    try { this._mq.publish(topic, JSON.stringify({ f: this.id, to: '*', k: 'hb', at: now }), false); } catch (e) {}
    for (const [pid, c] of Array.from(this._conns)) {
      if (c.closed) continue;
      const last = this._seen.get(pid) || 0;
      if (now - last > 75000) {
        c.closed = true; c.open = false;
        this._conns.delete(pid); this._seen.delete(pid);
        c.emit('close');
      }
    }
  };
  RelayPeer.prototype._onMsg = function (t, payload) {
    if (this.destroyed) return;
    if (t === beaconTopic) {
      try { this._beacon = payload ? JSON.parse(payload) : null; } catch (e) { this._beacon = null; }
      return;
    }
    if (t !== topic) return;
    let e; try { e = JSON.parse(payload); } catch (x) { return; }
    if (!e || typeof e !== 'object' || e.f === this.id) return;
    if (e.to && e.to !== this.id && e.to !== '*') return;
    this._seen.set(e.f, Date.now());
    if (e.k === 'hb') return;
    if (e.k === 'j') {
      if (!this._fixed || e.to !== this.id) return;      // 방장(고정 id)만 응답한다
      let c = this._conns.get(e.f);
      if (!c) {
        c = new RelayConn(e.f, this); c.open = false; this._conns.set(e.f, c);
        this.emit('connection', c);
        if (!c.closed) { c.open = true; setTimeout(() => { if (!c.closed) c.emit('open'); }, 0); }
      }
      this._send(e.f, 'w', null);
    } else if (e.k === 'w') {
      const c = this._conns.get(e.f);
      if (c && !c.open) { clearTimeout(c._jt); c.open = true; c.emit('open'); }
    } else if (e.k === 'm') {
      const c = this._conns.get(e.f);
      if (c && !c.closed) c.emit('data', e.m);
    } else if (e.k === 'x') {
      const c = this._conns.get(e.f);
      if (c && !c.closed) { clearTimeout(c._jt); c.closed = true; c.open = false; this._conns.delete(e.f); this._seen.delete(e.f); c.emit('close'); }
    }
  };
  RelayPeer.prototype.connect = function (peerId) {
    const c = new RelayConn(peerId, this);
    this._conns.set(peerId, c);
    this._seen.set(peerId, Date.now());
    const fire = () => {
      if (this.destroyed || c.closed) return;
      this._send(peerId, 'j', null);
      c._jt = setTimeout(() => {
        if (!c.open && !c.closed) {
          c.closed = true; this._conns.delete(peerId); this._seen.delete(peerId);
          this.emit('error', { type: 'peer-unavailable' });
        }
      }, 7000);
    };
    if (this._open) fire(); else this._pending.push(fire);
    return c;
  };
  RelayPeer.prototype._scheduleReconnect = function () {
    if (this.destroyed || this._reconT) return;
    if (this._reconAttempt >= 5) {
      for (const c of this._conns.values()) { if (!c.closed) { clearTimeout(c._jt); c.closed = true; c.open = false; c.emit('close'); } }
      this._conns.clear(); this._seen.clear();
      this.emit('error', { type: 'network', message: 'relay_closed' });
      return;
    }
    const wait = 600 + this._reconAttempt * 1500;
    this._reconAttempt++;
    this._reconT = setTimeout(() => { this._reconT = 0; if (!this.destroyed) this._start(0); }, wait);
  };
  RelayPeer.prototype._onWsClose = function () {
    if (this.destroyed) return;
    this._mq = null; this._open = false;
    if (this._opened) this._scheduleReconnect();
    else this.emit('error', { type: 'network', message: 'relay_closed' });
  };
  RelayPeer.prototype.destroy = function () {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this._beaconT); clearInterval(this._hbT); clearTimeout(this._reconT);
    for (const c of this._conns.values()) { clearTimeout(c._pt); clearTimeout(c._jt); }
    this._conns.clear(); this._seen.clear();
    if (this._mq) {
      try { this._mq.publish(topic, JSON.stringify({ f: this.id, to: '*', k: 'x' }), false); } catch (e) {}
      if (this._fixed) { try { this._mq.publish(beaconTopic, '', true); } catch (e) {} }
      this._mq.close();
    }
    this.emit('close');
  };
  return RelayPeer;
}
