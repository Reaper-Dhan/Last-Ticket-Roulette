// WebSocket client for online play. Reconnects with backoff and reclaims its seat on its own.
//
// const net = connect();            // url defaults to `ws` beside the page
// net.on('events', ({ events, view, legal, seq }) => ...)
// Events: every server message type (rooms room start events error peer emote point chat chats skip rematch closed pong), receiving the
// whole message, plus 'status' -> { status: 'connecting'|'open'|'reconnecting'|'closed' }.
// on() returns an unsubscribe function.

const SESSION_KEY = 'last-ticket:seat';

function defaultUrl() {
  const url = new URL('ws', globalThis.location.href); // the game may live in a folder of a larger site
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = url.hash = '';
  return url.href;
}

function defaultStorage() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function connect({
  url,
  WebSocket: Socket = globalThis.WebSocket,
  storage = defaultStorage(),
  heartbeatMs = 10000,
  backoffMs = 500,
  maxBackoffMs = 8000,
} = {}) {
  const address = url ?? defaultUrl();
  const listeners = new Map();
  const state = { status: 'connecting', code: null, seat: null, mode: null, players: [], host: null, max: 0, public: false, ai: 0, lives: 0, ready: [], view: null, legal: [], seq: 0 };
  let session = null; // { code, token }
  let wanted = null; // a create/join waiting for the socket
  let browsing = null; // the mode whose public rooms are being read
  let socket = null;
  let attempts = 0;
  let retryTimer = null;
  let beat = null;
  let awaitingPong = false;
  let closed = false;

  try {
    const saved = JSON.parse(storage?.getItem(SESSION_KEY) ?? 'null');
    if (typeof saved?.code === 'string' && typeof saved?.token === 'string') session = saved;
  } catch { /* no storage, or nonsense in it */ }

  function remember(next) {
    session = next;
    try {
      if (next) storage?.setItem(SESSION_KEY, JSON.stringify(next));
      else storage?.removeItem(SESSION_KEY);
    } catch { /* private mode: the token lives in memory only */ }
  }

  function emit(type, payload) {
    for (const fn of [...(listeners.get(type) ?? [])]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(err);
      }
    }
  }

  function setStatus(status) {
    if (state.status === status) return;
    state.status = status;
    emit('status', { status });
  }

  function forgetRoom() {
    remember(null);
    Object.assign(state, { code: null, seat: null, mode: null, players: [], host: null, max: 0, public: false, ai: 0, lives: 0, ready: [], view: null, legal: [], seq: 0 });
  }

  const isOpen = () => socket?.readyState === 1;
  const raw = (message) => socket.send(JSON.stringify(message));

  function receive(data) {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (!message || typeof message.t !== 'string') return;
    awaitingPong = false;
    switch (message.t) {
      case 'room':
        wanted = browsing = null;
        remember({ code: message.code, token: message.token });
        Object.assign(state, { code: message.code, seat: message.seat, mode: message.mode, players: message.players, host: message.host, max: message.max, public: message.public, ai: message.ai ?? 0, lives: message.lives ?? 0 });
        break;
      case 'start':
        state.view = message.view;
        break;
      case 'events':
        Object.assign(state, { view: message.view, legal: message.legal, seq: message.seq });
        if (message.view.phase !== 'over') state.ready = [];
        break;
      case 'rematch':
        state.ready = message.ready;
        break;
      case 'peer':
        state.players = state.players.map((p) => (p.seat === message.seat ? { ...p, connected: message.connected } : p));
        break;
      case 'closed':
        forgetRoom();
        break;
      case 'error':
        wanted = null;
        break;
    }
    emit(message.t, message);
  }

  function open() {
    retryTimer = null;
    let ws;
    try {
      ws = new Socket(address);
    } catch (err) {
      console.error(err);
      return lost();
    }
    socket = ws;
    ws.onopen = () => {
      if (ws !== socket) return;
      attempts = 0;
      awaitingPong = false;
      // Missing the answer to the previous ping means the link is dead. Counting ticks, not
      // seconds, keeps a throttled background tab from hanging up on a healthy server.
      beat = setInterval(() => {
        if (awaitingPong) return drop();
        awaitingPong = true;
        if (isOpen()) raw({ t: 'ping' });
      }, heartbeatMs);
      if (wanted) raw(wanted);
      else if (session) raw({ t: 'rejoin', code: session.code, token: session.token });
      else if (browsing) raw({ t: 'rooms', mode: browsing });
      setStatus('open');
    };
    ws.onmessage = (event) => { if (ws === socket) receive(event.data); };
    ws.onerror = () => {}; // 'close' follows
    ws.onclose = () => { if (ws === socket) lost(); };
  }

  function lost() {
    clearInterval(beat);
    socket = null;
    if (closed) return;
    setStatus('reconnecting');
    const wait = Math.min(maxBackoffMs, backoffMs * 2 ** attempts++);
    retryTimer = setTimeout(open, wait * (0.75 + Math.random() * 0.25));
  }

  // Abandon a socket that has stopped answering, without waiting for its close handshake.
  function drop() {
    const dead = socket;
    lost();
    try {
      dead?.close();
    } catch { /* already gone */ }
  }

  function enter(message) {
    const hadSeat = !!session;
    forgetRoom();
    wanted = message;
    if (!isOpen()) return;
    if (hadSeat) raw({ t: 'leave' });
    raw(message);
  }

  function deliver(message) {
    if (isOpen()) raw(message);
    else emit('error', { t: 'error', message: 'Not connected. Reconnecting to the train.' });
  }

  open();

  return {
    state,
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    /** Asks for the public rooms of a mode; 'rooms' messages follow now and whenever the list changes. */
    browse(mode) {
      browsing = mode;
      if (isOpen()) raw({ t: 'rooms', mode });
    },
    create(mode, name, open = false) { enter({ t: 'create', mode, name, public: open }); },
    fill(ai) { deliver({ t: 'fill', ai }); }, // host only, Full Carriage: how many AI passengers
    lives(n) { deliver({ t: 'lives', lives: n }); }, // host only, private Full Carriage: lives for everyone
    kick(seat) { deliver({ t: 'kick', seat }); }, // host only, before the game
    listing(open) { deliver({ t: 'listing', public: open }); }, // host only, before the game
    join(code, name) { enter({ t: 'join', code: String(code).trim().toUpperCase(), name }); },
    act(action) { deliver({ t: 'act', action }); },
    begin() { deliver({ t: 'begin' }); }, // host only, Full Carriage
    rematch() { deliver({ t: 'rematch' }); }, // once the game is over; in co-op, once it is won
    next() { deliver({ t: 'next' }); },
    retry() { deliver({ t: 'retry' }); },
    emote(id) { deliver({ t: 'emote', id }); },
    point(seat) { if (isOpen()) raw({ t: 'point', seat }); }, // on your turn: who the gun is turned toward, or null
    chat(text) { deliver({ t: 'chat', text }); }, // 160 characters at most
    skip() { deliver({ t: 'skip' }); }, // out, with only AI passengers still in
    leave() {
      wanted = null;
      if (isOpen()) raw({ t: 'leave' });
      forgetRoom();
    },
    // Stops reconnecting. The seat token stays, so a page reload can still come back.
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(beat);
      socket?.close();
      socket = null;
      setStatus('closed');
    },
  };
}
