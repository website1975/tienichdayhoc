/**
 * Plickers Dual-Screen Live Sync (Laptop Projector <-> Phone Camera Scanner)
 * Pure Browser WebRTC via PeerJS — ZERO custom backend server needed!
 * Works directly on GitHub Pages (HTTPS) across Wi-Fi OR 4G/5G!
 */
(function (global) {
  'use strict';

  const PEER_PREFIX = 'gdpt2018-plk-';

  function makeRoomCode() {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  function cleanCode(raw) {
    return String(raw || '').replace(/\D+/g, '').slice(0, 6);
  }

  function createHost(onEvent, opts = {}) {
    if (!global.Peer) {
      throw new Error('Chưa tải được thư viện PeerJS (cần kết nối Internet để đồng bộ Laptop ↔ Điện thoại).');
    }
    let code = cleanCode(opts.code) || makeRoomCode();
    let peer = null;
    const conns = new Map();
    let destroyed = false;
    let retries = 0;

    const emit = (type, payload) => { if (onEvent) onEvent(type, payload); };

    function boot(useCode) {
      code = useCode;
      const peerId = PEER_PREFIX + code;
      peer = new global.Peer(peerId);

      peer.on('open', () => emit('ready', { code, peerId, role: 'host' }));
      peer.on('error', (err) => {
        if (!destroyed && err && err.type === 'unavailable-id' && retries < 3) {
          retries++;
          try { peer.destroy(); } catch {}
          boot(makeRoomCode());
          return;
        }
        emit('error', { message: err?.message || err?.type || 'Lỗi kết nối đồng bộ.' });
      });

      peer.on('connection', (conn) => {
        conns.set(conn.peer, conn);
        conn.on('open', () => emit('peer-open', { peerId: conn.peer, count: conns.size }));
        conn.on('data', (msg) => {
          if (msg && typeof msg === 'object') emit('message', { from: conn.peer, msg });
        });
        conn.on('close', () => {
          conns.delete(conn.peer);
          emit('peer-close', { peerId: conn.peer, count: conns.size });
        });
        conn.on('error', () => {
          conns.delete(conn.peer);
          emit('peer-close', { peerId: conn.peer, count: conns.size });
        });
      });
    }

    boot(code);

    return {
      role: 'host',
      getCode: () => code,
      getPeerCount: () => conns.size,
      broadcast(msg) {
        for (const conn of conns.values()) {
          if (conn.open) try { conn.send(msg); } catch {}
        }
      },
      sendTo(peerId, msg) {
        const c = conns.get(peerId);
        if (c && c.open) try { c.send(msg); } catch {}
      },
      destroy() {
        destroyed = true;
        for (const c of conns.values()) try { c.close(); } catch {}
        conns.clear();
        try { if (peer) peer.destroy(); } catch {}
      }
    };
  }

  function createRemote(rawCode, onEvent) {
    if (!global.Peer) {
      throw new Error('Chưa tải được thư viện PeerJS (cần kết nối Internet để đồng bộ).');
    }
    const code = cleanCode(rawCode);
    if (code.length < 4) throw new Error('Mã phòng phải gồm 4 chữ số.');
    const targetId = PEER_PREFIX + code;
    const peer = new global.Peer();
    let conn = null;
    let destroyed = false;

    const emit = (type, payload) => { if (onEvent) onEvent(type, payload); };

    const connectToHost = () => {
      if (destroyed) return;
      conn = peer.connect(targetId, { reliable: true });
      conn.on('open', () => emit('connected', { code, role: 'remote' }));
      conn.on('data', (msg) => {
        if (msg && typeof msg === 'object') emit('message', { msg });
      });
      conn.on('close', () => {
        emit('disconnected', { code });
      });
      conn.on('error', (err) => {
        emit('error', { message: err?.message || 'Không kết nối được tới máy tính.' });
      });
    };

    peer.on('open', () => {
      emit('connecting', { code });
      connectToHost();
    });
    peer.on('error', (err) => {
      emit('error', { message: err?.type === 'peer-unavailable' ? `Không tìm thấy phòng ${code}. Hãy kiểm tra màn hình Laptop đã bật chế độ Chiếu chưa.` : (err?.message || err?.type || 'Lỗi kết nối.') });
    });

    return {
      role: 'remote',
      code,
      isConnected: () => Boolean(conn && conn.open),
      send(msg) {
        if (conn && conn.open) {
          try { conn.send(msg); return true; } catch {}
        }
        return false;
      },
      reconnect() {
        if (conn) try { conn.close(); } catch {}
        connectToHost();
      },
      destroy() {
        destroyed = true;
        if (conn) try { conn.close(); } catch {}
        try { peer.destroy(); } catch {}
      }
    };
  }

  global.PlickersSync = {
    makeRoomCode,
    cleanCode,
    createHost,
    createRemote
  };
})(window);
