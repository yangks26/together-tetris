// 같이 테트리스 — 방 어댑터: PeerJS(WebRTC P2P) 우선 + 중계(RelayPeer) 폴백, 방장 이어받기(migrate)
// 게임이 쓰는 최소 인터페이스: join(name, opts) -> { presence, peers, onPeers, connected, onConnection, leave, isHost }
// opts: { mode: 'auto' | 'create' | 'join', pw, max, migrate, k }
import { el, net } from '../state.js';
import { makeRelayPeerCtor } from './relay.js';

// ICE 설정 — 살아 있는 무료 공용 STUN 만 사용한다(죽은 turn.peerjs.com 도메인은 제거).
// STUN 으로 뚫리지 않는 네트워크(대칭 NAT·CGNAT·엄격한 방화벽)는 중계(RelayPeer) 폴백이 이어받는다.
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302', 'stun:stun3.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:global.stun.twilio.com:3478'] }
];
export const PEER_OPTS = { config: { iceServers: ICE_SERVERS, iceCandidatePoolSize: 2, sdpSemantics: 'unified-plan' }, debug: 0 };

export function makeRoomNS(PeerCtor) {
  // PeerJS 가 없어도(CDN 차단 등) 중계 폴백으로 방을 만들고 들어갈 수 있다.
  return { join: (name, opts) => joinRoom(PeerCtor || null, name, opts || {}) };
}
const BAD_KEYS = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };
const MAX_PLAYERS = 8;
function safeDestroy(p) { try { p.destroy(); } catch (e) {} }

function makeCore(myId) {
  const store = new Map();
  const peerHs = new Set(), connHs = new Set(), peerErr = new Set(), connErr = new Set();
  let connected = false, closed = false, queued = false;
  const roleHs = new Set();
  let apiObj = null;
  const snapshot = () => Array.from(store, ([id, presence]) => ({
    peer: id, by: null, isMe: id === myId, sameTab: id === myId, kind: 'viewer', guest: false, presence, updatedAt: Date.now()
  }));
  function notify() {
    if (queued || closed) return;
    queued = true;
    Promise.resolve().then(() => {
      queued = false; if (closed) return;
      const peers = snapshot();
      peerHs.forEach((h) => { try { h({ peers, joined: [], left: [], updated: [] }); } catch (e) {} });
    });
  }
  function merge(id, patch) {
    if (!patch || typeof patch !== 'object') return;
    const cur = Object.assign({}, store.get(id) || {});
    for (const k of Object.keys(patch)) {
      if (BAD_KEYS[k]) continue;
      if (patch[k] === null) delete cur[k]; else cur[k] = patch[k];
    }
    store.set(id, cur);
  }
  function setConnected(c) {
    if (connected === c) return;
    connected = c;
    connHs.forEach((h) => { try { h(c); } catch (e) {} });
  }
  function fail(code) {
    if (closed) return;
    const e = { code: code || 'upstream_error', message: 'connection lost' };
    peerErr.forEach((f) => { try { f(e); } catch (x) {} });
    connErr.forEach((f) => { try { f(e); } catch (x) {} });
  }
  // the transport (host relay or guest link) can be swapped later when the room changes hands
  const core = { store, t: { send() {}, leave() {}, isHost: false } };
  function api() {
    if (apiObj) return apiObj;
    apiObj = {
      get isHost() { return !!core.t.isHost; },
      presence(patch) { merge(myId, patch); notify(); try { core.t.send(patch); } catch (e) {} return Promise.resolve(); },
      peers: snapshot,
      onPeers(h, err) {
        peerHs.add(h); if (err) peerErr.add(err); notify();
        return () => { peerHs.delete(h); if (err) peerErr.delete(err); };
      },
      connected: () => connected,
      onConnection(h, err) {
        connHs.add(h); if (err) connErr.add(err);
        Promise.resolve().then(() => { if (!closed) h(connected); });
        return () => { connHs.delete(h); if (err) connErr.delete(err); };
      },
      onRole(h) { roleHs.add(h); return () => { roleHs.delete(h); }; },
      setMax(n) { return core.t.setMax ? core.t.setMax(n) : undefined; },
      emit: () => Promise.resolve(),
      on: () => () => {},
      leave() { closed = true; try { core.t.leave(); } catch (e) {} peerHs.clear(); connHs.clear(); roleHs.clear(); return Promise.resolve(); }
    };
    return apiObj;
  }
  function roleEv(ev) { roleHs.forEach((h) => { try { h(ev); } catch (e) {} }); }
  Object.assign(core, { merge, notify, setConnected, fail, api, roleEv, isClosed: () => closed, isConnected: () => connected, hostKey: 'host' });
  return core;
}

function makeHost(peer, opts, resume) {
  const myId = resume ? resume.myId : 'host';
  const state = {
    myId,
    cap: Math.max(2, Math.min(Number(opts.max) || MAX_PLAYERS, 80)),
    pw: typeof opts.pw === 'string' && opts.pw ? opts.pw.slice(0, 16) : '',
    conns: new Map(),
    core: resume ? resume.core : makeCore(myId),
    relayPeers: [],
    staleT: 0
  };
  const core = state.core;
  if (!resume) core.store.set(myId, {});
  core.hostKey = myId;
  core.setConnected(true);
  state.send = (c, m) => { try { if (c && c.open) c.send(m); } catch (e) {} };
  state.broadcast = (m, except) => { state.conns.forEach((c, id) => { if (id !== except) state.send(c, m); }); };

  function attachPeer(p, isPrimary) {
    // a host whose phone slept may find that somebody else already took over its room id
    p.on('error', (e) => { if (isPrimary && e && e.type === 'unavailable-id') core.fail('replaced'); });
    p.on('disconnected', () => { if (!core.isClosed()) { try { p.reconnect(); } catch (e) {} } });
    p.on('connection', (conn) => hostAccept(state, conn));
  }
  attachPeer(peer, true);

  // 중계(relay) 보조 리스너: P2P(WebRTC)가 막힌 친구도 같은 방으로 들어올 수 있게 호스트는 항상 중계도 연다.
  if (opts && opts._room && opts._room.k) {
    try {
      const RP = makeRelayPeerCtor(opts._room.id, opts._room.k);
      const rp = new RP('jt-' + opts._room.id);
      state.relayPeers.push(rp);
      attachPeer(rp, false);
    } catch (e) {}
  }

  if (resume) {
    // people who never found the new host drop out of the room after a short grace period
    state.staleT = setTimeout(() => {
      Array.from(core.store.keys()).forEach((k) => {
        if (k !== myId && !state.conns.has(k)) { core.store.delete(k); state.broadcast({ t: 'l', id: k }); }
      });
      core.notify();
    }, 15000);
  }
  core.t = {
    isHost: true,
    send: (patch) => state.broadcast({ t: 'u', id: myId, p: patch }),
    leave: () => {
      clearTimeout(state.staleT);
      state.conns.forEach((c) => { try { c.close(); } catch (e) {} });
      state.conns.clear();
      safeDestroy(peer);
      state.relayPeers.forEach((rp) => safeDestroy(rp));
    },
    // the host can raise or lower the cap later (never below the people already inside)
    setMax: (n) => { state.cap = Math.max(state.conns.size + 1, 2, Math.min(Number(n) || state.cap, 80)); return state.cap; }
  };
  core.notify();
  return core.api();
}

// 방 하나의 접속(PeerJS DataConnection 이든 중계 RelayConn 이든 같은 프로토콜)을 방장 상태에 붙인다.
function hostAccept(state, conn) {
  const core = state.core;
  const conns = state.conns;
  const id = conn.peer;
  let admitted = false, helloT = null;
  const closeLater = () => setTimeout(() => { try { conn.close(); } catch (e) {} }, 150);
  const deny = (why) => { state.send(conn, { t: 'deny', why }); closeLater(); };
  conn.on('open', () => {
    helloT = setTimeout(() => { if (!admitted) { try { conn.close(); } catch (e) {} } }, 8000);
  });
  conn.on('data', (m) => {
    if (!m || typeof m !== 'object') return;
    if (!admitted) {
      // nobody gets in (or sees anything) before saying hello with the right password
      if (m.t !== 'hello') return;
      clearTimeout(helloT);
      if (core.isClosed()) { try { conn.close(); } catch (e) {} return; }
      if (state.pw && m.pw !== state.pw) { deny('pw'); return; }
      if (!conns.has(id) && conns.size + 1 >= state.cap) { deny('full'); return; }
      admitted = true;
      const old = conns.get(id);
      conns.set(id, conn);
      if (old && old !== conn) { try { old.close(); } catch (e) {} }
      if (!core.store.has(id)) core.store.set(id, {});
      // a guest coming back after the room changed hands brings its whole state with it
      if (m.p && typeof m.p === 'object') core.merge(id, m.p);
      const all = {}; core.store.forEach((v, k) => { all[k] = v; });
      state.send(conn, { t: 's', you: id, all, host: state.myId });
      state.broadcast({ t: 'u', id, p: core.store.get(id) || {} }, id);
      core.notify();
      return;
    }
    if (m.t !== 'p' || !m.p || typeof m.p !== 'object' || conns.get(id) !== conn) return;
    core.merge(id, m.p);
    state.broadcast({ t: 'u', id, p: m.p }, id);
    core.notify();
  });
  const gone = () => {
    clearTimeout(helloT);
    if (conns.get(id) !== conn) return;
    conns.delete(id); core.store.delete(id);
    state.broadcast({ t: 'l', id }, id);
    core.notify();
  };
  conn.on('close', gone); conn.on('error', gone);
}

function makeClient(peer, conn0, myId, hooks, opts) {
  opts = opts || {};
  const core = makeCore(myId);
  core.store.set(myId, {});
  const errHooks = new Set();
  peer.on('error', (e) => { errHooks.forEach((f) => { try { f(e); } catch (x) {} }); });
  let ready = false, curConn = conn0, migrating = false, hostPeer = null;
  const api = core.api();
  const hostId = opts.hostId;

  function applySnapshot(m) {
    const mine = core.store.get(myId) || {};
    core.store.clear();
    for (const k of Object.keys(m.all)) {
      if (BAD_KEYS[k] || k === myId) continue;
      const v = m.all[k];
      if (v && typeof v === 'object') core.store.set(k, v);
    }
    core.store.set(myId, mine);
    core.hostKey = typeof m.host === 'string' && !BAD_KEYS[m.host] ? m.host : 'host';
    core.notify();
  }
  function onData(conn, m) {
    if (!m || typeof m !== 'object') return;
    const trial = conn.__trial || null;
    if (m.t === 'deny') {
      if (trial) trial.fin(false, m.why);
      else if (conn === curConn && !ready) hooks.deny(m.why === 'pw' ? 'pw' : m.why === 'full' ? 'full' : 'denied');
      return;
    }
    if (trial) {
      if (m.t === 's' && m.all && typeof m.all === 'object') { applySnapshot(m); curConn = conn; conn.__trial = null; trial.fin(true); }
      return;
    }
    if (conn !== curConn) return;
    if (!ready && m.t !== 's') return;
    if (m.t === 's' && m.all && typeof m.all === 'object') {
      applySnapshot(m);
      if (!ready) { ready = true; core.setConnected(true); hooks.ready(api); }
    } else if (m.t === 'u' && typeof m.id === 'string' && m.id !== myId && !BAD_KEYS[m.id]) {
      if (!core.store.has(m.id)) core.store.set(m.id, {});
      core.merge(m.id, m.p); core.notify();
    } else if (m.t === 'l' && typeof m.id === 'string' && m.id !== myId) {
      core.store.delete(m.id); core.notify();
    }
  }
  function lost(conn) {
    if (core.isClosed()) return;
    if (conn.__trial) { conn.__trial.fin(false, 'closed'); return; }
    if (conn !== curConn) return;
    if (!ready) { hooks.deny('closed'); return; }
    if (opts.migrate && opts.Peer && hostId) { startMigration(); return; }
    if (!core.isConnected()) return;
    core.setConnected(false);
    Array.from(core.store.keys()).forEach((k) => { if (k !== myId) core.store.delete(k); });
    core.notify(); core.fail();
  }
  function bind(conn) {
    conn.on('data', (m) => onData(conn, m));
    conn.on('close', () => lost(conn));
    conn.on('error', () => lost(conn));
  }
  bind(conn0);

  // ---- the host vanished: the guests agree on a new one without anybody being told who ----
  function tryJoin() {
    return new Promise((resolve) => {
      let settled = false, conn = null, tm = 0;
      const fin = (okv) => {
        if (settled) return; settled = true; clearTimeout(tm); errHooks.delete(onErr);
        if (!okv && conn) { conn.__trial = null; try { conn.close(); } catch (e) {} }
        resolve(okv);
      };
      const onErr = (e) => { if (e && e.type === 'peer-unavailable') fin(false); };
      errHooks.add(onErr);
      tm = setTimeout(() => fin(false), 7000);
      try {
        conn = peer.connect(hostId, { reliable: true, serialization: 'json' });
        conn.__trial = { fin };
        bind(conn);
        conn.on('open', () => { try { conn.send({ t: 'hello', pw: opts.pw ? String(opts.pw).slice(0, 16) : '', p: core.store.get(myId) || {} }); } catch (e) {} });
      } catch (e) { fin(false); }
    });
  }
  function tryHost() {
    return new Promise((resolve) => {
      let settled = false, hp = null, tm = 0;
      const fin = (okv) => {
        if (settled) return; settled = true; clearTimeout(tm);
        if (!okv && hp) safeDestroy(hp);
        resolve(okv ? hp : null);
      };
      try {
        hp = new opts.Peer(hostId, PEER_OPTS);
        tm = setTimeout(() => fin(false), 9000);
        hp.on('open', () => fin(true));
        hp.on('error', () => fin(false));
      } catch (e) { fin(false); }
    });
  }
  function startMigration() {
    if (migrating) return;
    migrating = true;
    core.setConnected(false);
    core.store.delete(core.hostKey);
    const cands = Array.from(core.store.keys()).sort();
    const rank = Math.max(0, cands.indexOf(myId));
    core.notify();
    core.roleEv({ type: 'migrating' });
    const t0 = Date.now();
    const attempt = async () => {
      if (core.isClosed() || !migrating) return;
      if (Date.now() - t0 > 45000) { migrating = false; core.fail(); return; }
      const mayHost = Date.now() - t0 >= rank * 3500;
      if (mayHost) {
        const hp = await tryHost();
        if (core.isClosed()) { if (hp) safeDestroy(hp); return; }
        if (hp) {
          migrating = false; hostPeer = hp;
          try { if (curConn) curConn.close(); } catch (e) {}
          safeDestroy(peer);
          makeHost(hp, { pw: opts.pw, max: opts.max, _room: opts.room }, { core, myId });
          core.roleEv({ type: 'host' });
          return;
        }
      }
      if (await tryJoin()) {
        if (core.isClosed()) return;
        migrating = false; core.setConnected(true);
        core.roleEv({ type: 'rejoined' });
        return;
      }
      setTimeout(attempt, 1200);
    };
    attempt();
  }

  core.t = {
    isHost: false,
    send: (patch) => { if (curConn && curConn.open) curConn.send({ t: 'p', p: patch }); },
    leave: () => { try { curConn.close(); } catch (e) {} safeDestroy(peer); }
  };
  return api;
}

function joinRoom(Peer, name, opts) {
  const hostId = 'jt-' + name;
  const code = name.indexOf('tetris-') === 0 ? name.slice(7) : name;
  const mode = opts.mode === 'create' || opts.mode === 'join' ? opts.mode : 'auto';
  const givenK = typeof opts.k === 'string' ? opts.k : '';
  const genKey = () => { let s = ''; const A = 'abcdefghjkmnpqrstuvwxyz23456789'; for (let i = 0; i < 10; i++) s += A[Math.floor(Math.random() * A.length)]; return s; };
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; fn(v); };
    const fail = (code2) => { const e = new Error(code2); e.code = code2; finish(reject, e); };

    // 방 열쇠(중계 주제용): 호스트는 새로 만들고, 게스트는 목록에서 받거나 대기실 API 에서 찾는다.
    const hostKey = givenK || genKey();
    let keyLooked = !!givenK;
    const lookupKey = () => {
      if (keyLooked) return Promise.resolve(givenK || '');
      keyLooked = true;
      if (!net.lookupRoomKey) return Promise.resolve('');
      return net.lookupRoomKey(code).catch(() => '');
    };

    // ---- PeerJS(WebRTC) 게스트: 4.2초 안에 데이터 채널이 열리면 성공, 아니면 중계로 넘어간다 ----
    function p2pClient(onGiveUp) {
      let tries = 0;
      const attempt = () => {
        tries++;
        const me = new Peer(undefined, PEER_OPTS);
        let conn = null, settled = false, t2 = 0;
        const cleanup = () => { clearTimeout(t2); try { if (conn) conn.close(); } catch (e) {} };
        const giveUp = () => { if (done || settled) return; settled = true; cleanup(); safeDestroy(me); onGiveUp(); };
        const retryOrGiveUp = (code2) => {
          if (done || settled) return; settled = true; cleanup(); safeDestroy(me);
          if (code2 === 'pw' || code2 === 'full' || code2 === 'busy') { fail(code2); return; }
          if (tries < 2) { el.btnJoin.textContent = '다시 연결하는 중… (' + tries + '/2)'; setTimeout(attempt, 500); }
          else onGiveUp();
        };
        const bail = (code2) => { if (done || settled) return; settled = true; cleanup(); safeDestroy(me); fail(code2 || 'failed'); };
        t2 = setTimeout(() => retryOrGiveUp('timeout'), 4200);
        me.on('error', (err) => {
          const t = err && err.type;
          if (t === 'peer-unavailable') giveUp();          // PeerJS 에 방장이 없음 → 중계로 시도
          else retryOrGiveUp('failed');
        });
        me.on('open', (myId) => {
          try { conn = me.connect(hostId, { reliable: true, serialization: 'json' }); } catch (e) { retryOrGiveUp('failed'); return; }
          makeClient(me, conn, myId, {
            ready: (a) => { if (settled) return; settled = true; clearTimeout(t2); a.__relay = false; a.__k = givenK; finish(resolve, a); },
            deny: (why) => { if (why === 'pw' || why === 'full') bail(why); else retryOrGiveUp(why === 'closed' ? 'timeout' : 'failed'); }
          }, { migrate: !!opts.migrate, Peer, hostId, pw: opts.pw, max: opts.max, room: { id: name, k: givenK } });
          conn.on('open', () => {
            try { conn.send({ t: 'hello', pw: opts.pw ? String(opts.pw).slice(0, 16) : '' }); } catch (e) {}
            el.btnJoin.textContent = '방에 연결됐어요…';
          });
        });
      };
      attempt();
    }

    // ---- 중계(MQTT-over-WSS) 게스트 ----
    function relayClient(relayK) {
      let tries = 0;
      const attempt = () => {
        tries++;
        const RP = makeRelayPeerCtor(name, relayK);
        const me = new RP(undefined);
        let conn = null, settled = false, t3 = 0;
        const finishFail = (code2) => { if (done || settled) return; settled = true; clearTimeout(t3); safeDestroy(me); fail(code2 || 'failed'); };
        const retryOrFail = (code2) => {
          if (done || settled) return; settled = true; clearTimeout(t3);
          try { if (conn) conn.close(); } catch (e) {}
          safeDestroy(me);
          if (code2 === 'pw' || code2 === 'full') { fail(code2); return; }
          if (tries < 2) { el.btnJoin.textContent = '중계로 다시 연결하는 중…'; setTimeout(attempt, 700); }
          else fail(code2 || 'failed');
        };
        me.on('error', (err) => {
          const t = err && err.type;
          if (t === 'peer-unavailable') { finishFail('gone'); return; }
          retryOrFail('failed');
        });
        me.on('open', (myId) => {
          conn = me.connect(hostId);
          makeClient(me, conn, myId, {
            ready: (a) => { if (settled) return; settled = true; clearTimeout(t3); a.__relay = true; a.__k = relayK; finish(resolve, a); },
            deny: (why) => { if (why === 'pw' || why === 'full') finishFail(why); else retryOrFail(why === 'closed' ? 'timeout' : 'failed'); }
          }, { migrate: false, Peer: null, hostId, pw: opts.pw, max: opts.max, room: { id: name, k: relayK } });
          conn.on('open', () => {
            try { conn.send({ t: 'hello', pw: opts.pw ? String(opts.pw).slice(0, 16) : '' }); } catch (e) {}
            el.btnJoin.textContent = '방에 연결됐어요…';
          });
        });
        t3 = setTimeout(() => retryOrFail('timeout'), 13000);
      };
      attempt();
    }

    function startRelayClient() {
      if (done) return;
      lookupKey().then((k) => {
        if (done) return;
        if (!k) { fail('gone'); return; }
        el.btnJoin.textContent = '중계 서버로 연결하는 중…';
        relayClient(k);
      });
    }

    // ---- 중계(MQTT-over-WSS) 호스트 ----
    function relayHost() {
      if (done) return;
      let RP;
      try { RP = makeRelayPeerCtor(name, hostKey); } catch (e) { fail('failed'); return; }
      const hp = new RP(hostId);
      let handled = false;
      hp.on('open', () => {
        if (handled) return; handled = true;
        const a = makeHost(hp, Object.assign({}, opts, { _room: { id: name, k: hostKey } }), null);
        a.__relay = true; a.__k = hostKey; finish(resolve, a);
      });
      hp.on('error', (err) => {
        if (handled) return; handled = true; safeDestroy(hp);
        const type = err && err.type;
        if (type === 'unavailable-id') {
          if (mode === 'create') fail('exists');
          else if (Peer) p2pClient(startRelayClient); else startRelayClient();
          return;
        }
        fail('failed');
      });
    }

    if (mode === 'join') {
      if (Peer) p2pClient(startRelayClient); else startRelayClient();
      return;
    }

    // ---- 방장(create) / 자동(auto: 코드로 들어가기) ----
    if (!Peer) { relayHost(); return; }
    let tries = 0;
    const openHost = () => {
      tries++;
      const hostPeer = new Peer(hostId, PEER_OPTS);
      let handled = false;
      const t1 = setTimeout(() => {
        if (handled) return; handled = true; safeDestroy(hostPeer);
        if (tries < 2) setTimeout(openHost, 700); else relayHost();
      }, 5000);
      hostPeer.on('open', () => {
        if (handled) return; handled = true; clearTimeout(t1);
        const a = makeHost(hostPeer, Object.assign({}, opts, { _room: { id: name, k: hostKey } }), null);
        a.__relay = false; a.__k = hostKey; finish(resolve, a);
      });
      hostPeer.on('error', (err) => {
        if (handled) return; handled = true; clearTimeout(t1); safeDestroy(hostPeer);
        const type = err && err.type;
        if (type === 'unavailable-id') {
          if (mode === 'create') { fail('exists'); return; }
          if (Peer) p2pClient(startRelayClient); else startRelayClient();
          return;
        }
        if (tries < 2) setTimeout(openHost, 700); else relayHost();
      });
    };
    openHost();
  });
}
