// The HUD: what every seat has, what you may do, and what just happened.
import './style.css';
import { line } from './lines.js';
import { MARK } from './marks.js';
import { ICON } from './icons.js';
import { createScreens } from './screens.js';
import { createChat } from './chat.js';
import { EMOTES, FACES, PLEAS, emoteOf } from './emotes.js';

const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const ORDER = { solo: ['p1', 'con'], duel: ['p1', 'p2'], coop: ['p1', 'con', 'p2'], last: ['p1', 'p2', 'p3', 'p4'] };
const CASE_KEYS = ['Q', 'W', 'E', 'R'];
const FOE_KEYS = 'DFGJKLP'; // clockwise from your left
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const POP_MS = 2600; // an emote over a head
const faces = (list) => list.map(([id, face, name]) => `<button type="button" data-emote="${id}" aria-label="${name}" title="${name}">${face}</button>`).join('');
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const lives = (n) => plural(n, 'life', 'lives');

export function createUI(root, { items, rounds, settings, on, speed = 1 }) {
  root.innerHTML = `
  <div id="hud" hidden>
    <section class="ammo panel" aria-label="Shells left in the gun">
      <p class="over" data-round></p>
      <div class="counts"><p class="live"><b data-live>0</b> live</p><p class="blank"><b data-blank>0</b> blank</p><p class="dmg" data-damage></p></div>
      <div class="odds" data-assist hidden><i></i><span></span></div>
      <ol class="shells" data-shells aria-label="Shells in this load, as far as you know"></ol>
      <p class="score" data-score hidden></p>
    </section>
    <nav class="corner">
      <button type="button" class="round" data-cmd="rules" aria-label="How it works" title="How it works (H)" aria-keyshortcuts="H">${ICON.help}</button>
      <button type="button" class="round" data-cmd="pause" aria-label="Menu" title="Menu (Esc)" aria-keyshortcuts="Escape">${ICON.menu}</button>
    </nav>
    <div class="news">
      <p class="net" data-net role="status"></p>
      <ul class="feed" data-feed aria-live="polite" aria-relevant="additions"></ul>
      <p class="caption" data-caption aria-live="polite"></p>
      <ul class="said" data-said aria-live="polite" aria-relevant="additions"></ul>
    </div>
    <div class="plates" data-foes></div>
    <div class="pops" data-pops aria-live="polite" aria-relevant="additions"></div>
    <p class="splash" data-splash aria-hidden="true"><b></b><span></span></p>
    <div class="prompt">
      <div class="hint panel" data-hint hidden><p></p><button type="button" data-cmd="skip">Got it, no more tips</button></div>
      <div class="spectate" data-spectate hidden><p role="status"></p><button type="button" data-cmd="ahead">Skip to the end</button><button type="button" data-cmd="another">Find another game</button></div>
      <p class="turn" data-turn></p>
      <button type="button" class="self" data-target="" data-self aria-keyshortcuts="S">${ICON.aim}<span><b></b><small></small></span><kbd>S</kbd></button>
    </div>
    <div class="chooser panel" data-chooser hidden role="group"></div>
    <div class="plead" data-plead hidden role="group" aria-label="Answer the gun">${faces(PLEAS)}</div>
    <div class="emotes faced" data-emotes hidden role="group" aria-label="Emotes"><div class="faces">${faces(FACES)}</div>${EMOTES.map(([id, text, key]) => `<button type="button" data-emote="${id}" aria-keyshortcuts="${key}">${text}</button>`).join('')}<button type="button" class="swap" data-cmd="swap" aria-label="Emoji or words"><span>Abc</span><span>😀</span></button><button type="button" class="talk" data-cmd="chat" aria-expanded="false" aria-keyshortcuts="T" title="Chat (T)">${ICON.chat}<span>Chat</span><b data-unread hidden></b></button></div>
    <div class="chatbox panel" data-chatbox hidden></div>
    <div class="tray">
      <div class="mine" data-mine></div>
      <section class="group case" aria-labelledby="case-h">
        <h2 id="case-h">Your items <small>use them before you shoot</small></h2>
        <div class="slots" data-case></div>
      </section>
      <section class="group rack" aria-labelledby="rack-h">
        <h2 id="rack-h">Shop <small>shared by the whole table</small></h2>
        <div class="slots" data-rack></div>
      </section>
    </div>
  </div>
  <div class="tip panel" role="tooltip" id="tip" hidden></div>
  <div class="intro" data-intro hidden><div class="sign"><p></p><h2></h2></div></div>
  <div class="veil" data-veil hidden><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="dlg-title"></div></div>`;

  const q = (s, from = root) => from.querySelector(s);
  const hud = q('#hud');
  const tip = q('#tip');
  const intro = q('[data-intro]');
  let table = { mode: 'solo', seat: 'p1', names: {}, online: false };
  let disp = null; // what the table shows; it follows events, then snaps to the view
  let legal = null;
  let ready = false;
  let armed = null; // seat awaiting a second confirmation
  let armTimer = 0;
  let finishIntro = null;
  let guiding = false;
  const seenHints = new Set();
  let lastFire = null;
  let skipping = false;
  let clockAt = 0; // when the present turn runs out, online
  let warned = false;
  let outs = []; // seats in the order they ran out of tickets
  let asked = ''; // who wants to skip to the end, online
  let talking = false; // the chat is open over the table
  let wasTyping = false;

  const screens = createScreens(root, {
    settings,
    items,
    hud,
    on: {
      ...on,
      hideHud() { hud.hidden = true; document.documentElement.classList.remove('playing'); },
      opening() { wasTyping = chat.typing; hideTip(); disarm(); closeChooser(); on.opened(); },
      hiding() { wasTyping ||= chat.typing; },
      changed() { placeChat(); on.changed?.(); },
    },
  });

  // ---------- chat ----------
  const chat = createChat({ said: q('[data-said]'), settings, send: (text) => on.chat(text), changed: () => chatButton() });
  /** The box goes to the open menu if that has room for it, or else stays over the table. */
  function placeChat() {
    const slot = screens.name ? q('.sheet [data-chat]:not([hidden])') : null;
    const possible = table.online && settings.chat;
    // the game starts while you are in the middle of a word: the rest of it must not fall on the keys of the game
    if (!slot && wasTyping && possible) talking = true;
    q('[data-chatbox]').hidden = !(talking && possible);
    chat.place(slot ?? q('[data-chatbox]'), !slot);
    if (wasTyping && (slot || possible)) {
      chat.focus();
      wasTyping = !chat.typing; // not yet, if the table is still hidden or behind a menu
    }
    chatButton();
  }
  function chatButton() {
    const b = q('[data-cmd="chat"]');
    b.hidden = !settings.chat;
    b.setAttribute('aria-expanded', String(talking));
    const n = q('[data-unread]');
    const { unread } = chat;
    n.hidden = !unread;
    n.textContent = unread > 9 ? '9+' : unread;
    b.setAttribute('aria-label', unread ? `Chat, ${plural(unread, 'new message')}` : 'Chat');
    q('[data-emotes]').hidden = !table.online || talking;
  }
  function talk(open = !talking) {
    if (open === talking || (open && !(table.online && settings.chat))) return false;
    const inside = chat.box.contains(document.activeElement);
    talking = open;
    placeChat();
    // a touch keyboard only comes up when the line itself is touched
    if (open && matchMedia('(pointer: fine)').matches) chat.focus();
    else if (!open && inside) q('[data-cmd="chat"]').focus({ preventScroll: true });
    return true;
  }
  chat.box.querySelector('[data-shut]').addEventListener('click', () => talk(false));

  // ---------- names ----------
  const mine = (seat) => seat === table.seat;
  const nameOf = (seat) => (mine(seat) ? 'You' : seat === 'con' ? 'The Conductor' : table.names[seat] || (table.mode === 'coop' ? 'Your partner' : table.mode === 'last' ? 'A passenger' : 'Your rival'));
  const obj = (seat) => (mine(seat) ? 'you' : seat === 'con' ? 'the Conductor' : nameOf(seat));
  const verb = (seat, you, they) => `${nameOf(seat)} ${mine(seat) ? you : they}`;
  const teamOf = (seat) => {
    if (table.mode === 'last') return 'ABCDEFGH'[seat[1] - 1];
    return seat === 'con' || (table.mode === 'duel' && seat === 'p2') ? 'B' : 'A';
  };
  const partner = () => (table.mode === 'coop' ? (table.seat === 'p1' ? 'p2' : 'p1') : null);
  const rival = () => (table.mode === 'duel' ? (table.seat === 'p1' ? 'p2' : 'p1') : 'con');
  const seats = () => disp?.seats ?? table.seats ?? ORDER[table.mode];
  // the others, clockwise from your own chair
  const others = () => {
    const all = table.seats ?? ORDER.last;
    const i = all.indexOf(table.seat);
    return all.slice(1).map((_, n) => all[(i + n + 1) % all.length]);
  };
  const targets = () => (table.mode === 'last' ? [table.seat, ...others()] : [table.seat, rival(), partner()].filter(Boolean));
  const alive = (seat) => !!seat && (disp?.lives?.[seat] ?? 0) > 0;
  const myTurn = () => !!disp && ready && disp.phase === 'play' && disp.turn === table.seat;
  const allowed = (test) => !legal || legal.some(test);

  // ---------- tooltip ----------
  function showTip(id, anchor) {
    const c = items[id];
    if (!c) return hideTip();
    tip.innerHTML = `<strong>${c.name}</strong> <span class="price">${ICON.coin}${c.cost}</span><p>${c.blurb}</p>`;
    place(anchor);
  }
  function place(anchor) {
    tip.hidden = false;
    const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, width: 0, top: anchor.y, bottom: anchor.y };
    const t = tip.getBoundingClientRect();
    const x = Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    let y = r.top - t.height - 10;
    if (y < 8) y = Math.min(innerHeight - t.height - 8, r.bottom + 14);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  }
  function hideTip() { tip.hidden = true; }
  /** Tooltip for objects picked in the 3D scene. */
  function hover(target, point) {
    // a person: their plate lights up. A label at the pointer would cover the face
    for (const [seat, b] of plates) b.classList.toggle('over', target?.kind === 'seat' && target.seat === seat);
    if (!target || target.kind === 'seat' || !disp || screens.name) return hideTip();
    const id = target.kind === 'rack' ? disp.rack[target.slot] : target.kind === 'case' ? disp.bag[table.seat]?.[target.index] : null;
    if (id) return showTip(id, point);
    if (target.kind !== 'self') return hideTip();
    tip.innerHTML = '<strong>Shoot yourself</strong>';
    place(point);
  }

  // ---------- item slots ----------
  const slotButtons = (box, keys, kind) => keys.map((key, i) => {
    const b = el(`<button type="button" class="slot" aria-describedby="tip" aria-keyshortcuts="${key}"><span class="pic"></span><span class="nm"></span><span class="fx"></span><span class="cost"></span><kbd>${key}</kbd></button>`);
    box.append(b);
    let timer = 0;
    let held = false;
    const id = () => (kind === 'rack' ? disp?.rack[i] : disp?.bag[table.seat]?.[i]);
    const open = () => id() && showTip(id(), b);
    b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && open());
    b.addEventListener('pointerleave', () => { clearTimeout(timer); hideTip(); });
    b.addEventListener('focus', () => b.matches(':focus-visible') && open());
    b.addEventListener('blur', hideTip);
    b.addEventListener('pointerdown', (e) => {
      held = false;
      if (e.pointerType !== 'mouse') timer = setTimeout(() => { held = true; open(); }, 450);
    });
    b.addEventListener('pointerup', () => clearTimeout(timer));
    b.addEventListener('pointercancel', () => clearTimeout(timer));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      on.gesture();
      if (held) { held = false; return; } // a long press only reads the label
      hideTip();
      if (kind === 'rack') buy(i);
      else useItem(i);
    });
    return b;
  });
  const rackButtons = slotButtons(q('[data-rack]'), ['1', '2', '3', '4'], 'rack');
  const caseButtons = slotButtons(q('[data-case]'), CASE_KEYS, 'case');

  // ---------- intents ----------
  function buy(slot) {
    disarm();
    closeChooser();
    if (disp?.rack[slot]) on.action({ type: 'buy', slot });
  }
  function useItem(index) {
    disarm();
    const id = disp?.bag[table.seat]?.[index];
    if (!id) return closeChooser();
    const mate = partner();
    const deafen = id === 'whistle' && table.mode === 'last' ? others().filter((seat) => alive(seat) && allowed((a) => a.type === 'use' && a.index === index && a.target === seat)) : [];
    if (!myTurn() || (deafen.length < 2 && (!mate || !alive(mate)))) return on.action({ type: 'use', index, ...(deafen.length ? { target: deafen[0] } : {}) });
    const box = q('[data-chooser]');
    // only what is legal now: a whistled seat may still hand things over
    const options = deafen.map((seat) => [nameOf(seat), { type: 'use', index, target: seat }]);
    if (!deafen.length && allowed((a) => a.type === 'use' && a.index === index && a.target !== mate)) options.push(['Use it', { type: 'use', index }]);
    if (id === 'thermos' && allowed((a) => a.type === 'use' && a.index === index && a.target === mate)) options.push([`Pour for ${nameOf(mate)}`, { type: 'use', index, target: mate }]);
    if (allowed((a) => a.type === 'give' && a.index === index)) options.push([`Give to ${nameOf(mate)}`, { type: 'give', index, to: mate }]);
    if (!options.length) return on.action({ type: 'use', index }); // the loop says why not
    box.innerHTML = `<p><b>${items[id].name}.</b> ${items[id].blurb}</p>`;
    box.setAttribute('aria-label', items[id].name);
    for (const [text, action] of options) {
      const b = el('<button type="button"></button>');
      b.textContent = text;
      b.addEventListener('click', () => { closeChooser(); on.action(action); });
      box.append(b);
    }
    const cancel = el('<button type="button">Cancel</button>');
    cancel.addEventListener('click', () => { closeChooser(); caseButtons[index].focus(); });
    box.append(cancel);
    box.hidden = false;
    box.querySelector('button').focus({ preventScroll: true });
  }
  function closeChooser() {
    const box = q('[data-chooser]');
    if (box.hidden) return false;
    box.hidden = true;
    return true;
  }

  const shootLabel = (seat) => (mine(seat) ? 'Shoot yourself' : seat === 'con' ? 'Shoot the Conductor' : `Shoot ${nameOf(seat)}`);
  /** `via` is 'button', 'key' or 'scene'. Your partner always needs two steps; the 3D table does unless turned off. */
  function aim(seat, via = 'button') {
    closeChooser();
    if (!myTurn()) return on.action({ type: 'shoot', target: seat }); // the loop explains why not
    if (!alive(seat)) return undefined;
    const two = seat === partner() || (via === 'scene' && settings.confirm3d);
    if (armed === seat || !two) {
      disarm();
      return on.action({ type: 'shoot', target: seat });
    }
    armed = seat;
    on.armed?.(seat);
    clearTimeout(armTimer);
    armTimer = setTimeout(disarm, 7000);
    hud.classList.add('arming');
    render();
    return undefined;
  }
  function disarm() {
    clearTimeout(armTimer);
    const was = armed;
    armed = null;
    hud.classList.remove('arming');
    if (was) { on.armed?.(null); render(); }
    return !!was;
  }

  // ---------- render ----------
  const hearts = (n, max) => `<span class="hearts" role="img" aria-label="${n} of ${max} lives">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">${ICON.heart}</i>`).join('')}</span>`;
  // a name plate has no room for a long row
  const fewHearts = (n, max) => (max <= 5 ? hearts(n, max) : `<span class="hearts" role="img" aria-label="${n} of ${max} lives"><i class="on">${ICON.heart}</i><b>${n}</b></span>`);
  function facts(seat) {
    const s = disp;
    const n = s.lives[seat] ?? 0;
    const tags = [];
    if (table.offline?.[seat]) tags.push(['bad', 'Reconnecting']);
    if (s.badge?.[seat]) tags.push(['good', 'Shielded']);
    if (s.silenced?.[seat]) tags.push(['bad', 'No items']);
    if (n > 0 && s.nerve?.[seat]) tags.push(['hot', `Hits for ${1 + s.nerve[seat]}`]);
    return { n, max: Math.max(n, s.maxLives?.[seat] ?? n), tags, active: s.turn === seat && s.phase === 'play' };
  }
  const tagHtml = (tags) => tags.map(([k, t]) => `<em class="${k}">${t}</em>`).join('');

  /** You: always in the same corner. */
  function mineCard() {
    const { n, max, tags, active } = facts(table.seat);
    q('[data-mine]').innerHTML = `<section class="${active ? 'active' : ''} ${n <= 0 ? 'gone' : ''}" data-seat="${table.seat}" aria-label="You">
      <p class="who">You ${tagHtml(tags)}</p>
      ${hearts(n, max)}
      <p class="coins">${ICON.coin}<b>${disp.fare[table.seat] ?? 0}</b> coins</p></section>`;
  }

  // Everyone else wears their plate over their head, and on your turn the plate is the trigger.
  const plates = new Map(); // seat -> button
  function buildPlates() {
    const box = q('[data-foes]');
    const list = targets().filter((seat) => !mine(seat));
    const key = `${table.mode}:${table.seat}:${list.map(nameOf).join()}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    plates.clear();
    box.replaceChildren();
    list.forEach((seat, n) => {
      const k = table.mode === 'last' ? FOE_KEYS[n] : seat === partner() ? 'F' : 'D';
      const b = el(`<button type="button" class="plate ${seat === partner() ? 'mate' : ''}" data-target="${seat}" data-seat="${seat}" aria-keyshortcuts="${k}">
        <span class="who"></span><span class="life"></span><span class="holds"></span><span class="go">${ICON.aim}<span></span><kbd>${k}</kbd></span></button>`);
      box.append(b);
      plates.set(seat, b);
    });
  }
  function foePlates() {
    buildPlates();
    for (const [seat, b] of plates) {
      const { n, max, tags, active } = facts(seat);
      const can = myTurn() && n > 0;
      const bot = table.mode === 'last' && table.bots?.includes(seat);
      q('.who', b).innerHTML = `<b>${escape(nameOf(seat))}</b>${bot ? '<small>AI</small>' : ''}${tagHtml(tags)}`;
      q('.life', b).innerHTML = n > 0 ? `${fewHearts(n, max)}<span class="coins">${ICON.coin}<b>${disp.fare[seat] ?? 0}</b></span>` : '<span class="dead">Out</span>';
      const bag = n > 0 ? disp.bag?.[seat] ?? [] : [];
      q('.holds', b).innerHTML = bag.map((id) => `<i title="${escape(items[id]?.name ?? id)}">${ICON[id] ?? ''}</i>`).join('');
      q('.go span', b).textContent = armed === seat ? 'Confirm' : 'Shoot';
      b.setAttribute('aria-label', `${can ? shootLabel(seat) : nameOf(seat)}: ${n} of ${max} lives, ${disp.fare[seat] ?? 0} coins${bag.length ? `, holds ${bag.map((id) => items[id]?.name ?? id).join(', ')}` : ''}`);
      b.classList.toggle('can', can);
      b.classList.toggle('active', active);
      b.classList.toggle('gone', n <= 0);
      b.classList.toggle('armed', armed === seat);
      b.setAttribute('aria-disabled', String(!can));
    }
  }
  /** Where each head is on the screen, every frame. `busy`: someone is holding the gun. */
  function anchor(points, busy) {
    hud.classList.toggle('shooting', !!busy);
    const W = innerWidth;
    heads = points;
    for (const [seat, pop] of pops) hang(seat, pop);
    const upright = W <= 700 && innerHeight >= W; // the strip across the top, as in style.css
    ammoBox ||= q('.ammo').getBoundingClientRect();
    if (listed()) return; // the plates stand in rows instead
    const at = [];
    for (const [seat, b] of plates) {
      const p = points[seat];
      if (!p) continue;
      const w = (b._w ||= b.offsetWidth) + 12;
      const h = (b._h ||= b.offsetHeight);
      const top = p.side ? p.y - h / 2 : p.y - h;
      const min = top < ammoBox.bottom + 6 && !upright ? ammoBox.right + 8 : 6;
      const max = W - w + 6 - (top < 66 && !upright ? 112 : 0); // clear of the corner buttons
      const fit = (x) => Math.max(6, Math.min(max, Math.max(min, x)));
      at.push({ b, p, w, h, top, fit, left: fit(p.side ? p.x : p.x - w / 2 + 6) });
    }
    if (at.length > 3) spread(at);
    for (const { b, p, w, top, left } of at) {
      const move = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      if (b._at !== move) b.style.transform = b._at = move;
      if (b._side !== p.side) b.classList.toggle('side', b._side = p.side);
      const tip = at.length > 3 ? `${Math.max(14, Math.min(w - 26, p.x - left)).toFixed(0)}px` : ''; // still points at its head
      if (b._tip !== tip) b.style.setProperty('--tip', b._tip = tip);
    }
  }
  // ---------- emotes over heads ----------
  let heads = {}; // where each one is on the screen
  const pops = new Map(); // seat -> what hangs there now
  /** Beside the head, or over your own card: you do not see your own. */
  function hang(seat, pop) {
    const p = heads[seat];
    let x, y;
    const w = (pop._w ||= pop.offsetWidth);
    if (mine(seat) || !p) {
      if (pop._at) return;
      const r = q('[data-mine]').getBoundingClientRect();
      x = r.left + 14;
      y = r.top - 62;
    } else {
      const off = innerWidth <= 700 ? 15 : Math.max(24, innerHeight * 0.038);
      const left = p.x + off + w > innerWidth - 6;
      x = left ? p.x - off - w : p.x + off;
      y = Math.max(6, p.y + 6);
      if (pop._left !== left) pop.classList.toggle('left', pop._left = left);
    }
    const move = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (pop._at !== move) pop.style.transform = pop._at = move;
  }
  /** Somebody shows an emoji or says one of the ready lines. */
  function pop(seat, id) {
    const e = emoteOf(id);
    if (!e || !disp || (!mine(seat) && chat.muted(seat, table.names[seat]))) return;
    pops.get(seat)?.remove();
    const b = el('<div class="pop"><span class="from"></span><b></b></div>');
    q('.from', b).textContent = `${nameOf(seat)}: `;
    const said = q('b', b);
    said.textContent = e.face ?? e.text;
    if (e.face) { said.setAttribute('role', 'img'); said.setAttribute('aria-label', e.name); }
    b.classList.toggle('words', !e.face);
    q('[data-pops]').append(b);
    pops.set(seat, b);
    hang(seat, b);
    setTimeout(() => { b.remove(); if (pops.get(seat) === b) pops.delete(seat); }, POP_MS);
  }
  // ---------- the gun, in somebody else's hands ----------
  let aimed = null; // { by, seat }: who they have turned it toward
  let pleadTimer = 0;
  /** Online: offer an answer while the gun is on you, and a moment longer. */
  function plead(on_) {
    clearTimeout(pleadTimer);
    const box = q('[data-plead]');
    if (on_) box.hidden = !table.online;
    else if (!box.hidden) pleadTimer = setTimeout(() => { box.hidden = true; }, 1400);
  }
  function pointed(by, seat) {
    aimed = by && seat ? { by, seat } : null;
    plead(!!aimed && mine(seat) && !mine(by));
    render();
  }

  // Many heads side by side: nudge neighbouring plates apart until none covers another.
  function spread(at) {
    at.sort((a, b) => a.p.x - b.p.x);
    for (let pass = 0; pass < 24; pass++) {
      let clash = false;
      for (let i = 1; i < at.length; i++) {
        for (let j = 0; j < i; j++) {
          const a = at[j];
          const b = at[i];
          const over = a.left + a.w - 6 - b.left;
          if (over < 1 || a.top + a.h + 4 < b.top || b.top + b.h + 4 < a.top) continue;
          clash = true;
          a.left = a.fit(a.left - over / 2);
          b.left = b.fit(b.left + over / 2);
        }
      }
      if (!clash) return;
    }
  }
  let ammoBox = null;
  // five or more at the table on a small screen: no room over the heads
  const listed = () => hud.classList.contains('rows');
  function rows() {
    const on = plates.size > 3 && (innerWidth < (plates.size > 5 ? 1240 : 1000) || innerHeight < 600);
    hud.classList.toggle('crowd', plates.size > 4);
    if (on) hud.style.setProperty('--under', `${Math.round(Math.max(q('.ammo').getBoundingClientRect().bottom, q('.corner').getBoundingClientRect().bottom) + 5)}px`);
    if (on === listed()) return;
    hud.classList.toggle('rows', on);
    for (const b of plates.values()) { b.style.transform = b._at = ''; b.classList.remove('side'); b._side = false; }
  }
  const remeasure = () => { rows(); ammoBox = null; for (const b of plates.values()) b._w = b._h = 0; };
  addEventListener('resize', remeasure);

  const escape = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function liveChance(s) {
    const known = s.known || [];
    if (known[s.shellIndex]) return known[s.shellIndex] === 'live' ? 1 : 0;
    let live = s.liveLeft;
    let unknown = 0;
    for (let i = s.shellIndex; i < s.loadSize; i++) {
      if (known[i] === 'live') live--;
      else if (!known[i]) unknown++;
    }
    return unknown ? Math.max(0, Math.min(1, live / unknown)) : 0;
  }

  function selfButton() {
    const b = q('[data-self]');
    const can = myTurn() && alive(table.seat);
    b.dataset.target = table.seat;
    b.hidden = !can;
    b.classList.toggle('armed', armed === table.seat);
    q('b', b).textContent = armed === table.seat ? 'Confirm: shoot yourself' : 'Shoot yourself';
    q('small', b).textContent = (disp?.damage ?? 1) < 3 ? 'You keep the gun. Blank: your next hit takes 1 more' : 'Your hits are as hard as they get. Only a coin to gain';
  }

  function render() {
    const s = disp;
    if (!s) return;
    const round = rounds[s.round] ?? { name: '' };
    const last = table.mode === 'last';
    q('[data-round]').textContent = last ? 'Full Carriage' : `${round.name} · part ${s.round + 1} of 3`;
    q('[data-live]').textContent = s.liveLeft;
    q('[data-blank]').textContent = s.blankLeft;
    const known = s.known || [];
    q('[data-shells]').innerHTML = Array.from({ length: s.loadSize }, (_, i) => {
      const gone = i < s.shellIndex;
      const k = known[i];
      const what = k || 'unknown';
      return `<li class="${gone ? 'gone' : ''} ${i === s.shellIndex ? 'now' : ''}" aria-label="Shell ${i + 1}${i === s.shellIndex ? ', chambered' : ''}${gone ? ', spent' : ''}: ${what}">${MARK[what]}</li>`;
    }).join('');
    const damage = (s.damage ?? 1) + (s.coal ? 1 : 0);
    const dmg = q('[data-damage]');
    dmg.innerHTML = `<b>−${damage}</b> per hit`;
    dmg.classList.toggle('hot', damage > 1);
    dmg.title = (s.damage ?? 1) >= 3 ? 'As hard as it gets' : 'Every blank fired at yourself makes your next hit take 1 more life';
    const assist = q('[data-assist]');
    assist.hidden = !settings.assist || !s.loadSize;
    if (!assist.hidden) {
      const chance = Math.round(100 * liveChance(s));
      q('i', assist).style.width = `${chance}%`;
      q('span', assist).dataset.short = `${chance}% live`;
      q('span', assist).textContent = chance === 100 ? 'Next shell is LIVE' : chance === 0 ? 'Next shell is BLANK' : `${chance}% chance the next is live`;
    }
    const score = q('[data-score]');
    score.hidden = table.mode !== 'duel' || !s.score;
    if (!score.hidden) score.textContent = `Score: you ${s.score[teamOf(table.seat)] ?? 0}, them ${s.score[teamOf(rival())] ?? 0}`;

    foePlates();
    remeasure();
    mineCard();
    selfButton();
    const out = last && s.lives[table.seat] <= 0;
    q('[data-spectate]').hidden = !(out && s.phase === 'play');
    // online the rest can only be skipped once nobody but AI passengers is still in
    const canSkip = !table.online || seats().every((id) => s.lives[id] <= 0 || table.bots?.includes(id));
    q('[data-cmd="ahead"]').hidden = skipping || !canSkip;
    q('[data-cmd="another"]').hidden = !table.online;
    const watching = canSkip && asked ? asked : 'You are out. Watching the rest.';
    if (q('[data-spectate] p').textContent !== watching) q('[data-spectate] p').textContent = watching;
    hud.classList.toggle('my-turn', myTurn());
    const turn = q('[data-turn]');
    turn.classList.toggle('me', myTurn());
    turn.textContent = s.phase !== 'play' || !s.loadSize ? '' : myTurn() ? (armed ? `Aiming at ${mine(armed) ? 'yourself' : obj(armed)}. Choose again to fire.` : 'Your turn. Who do you shoot?')
      : mine(s.turn) ? '' : aimed?.by === s.turn ? `${nameOf(s.turn)} points the gun at ${aimed.seat === s.turn ? 'their own head' : obj(aimed.seat)}`
        : `${s.turn === 'con' ? 'The Conductor' : nameOf(s.turn)} is deciding…`;
    turn.classList.toggle('threat', aimed?.by === s.turn && mine(aimed.seat) && !mine(s.turn));

    const bag = s.bag?.[table.seat] ?? [];
    const fill = (b, id, usable, shop) => {
      const c = id && items[id];
      const poor = !!c && shop && c.cost > (s.fare[table.seat] ?? 0);
      q('.pic', b).innerHTML = c ? ICON[id] ?? '' : '';
      q('.nm', b).textContent = c ? c.name : shop ? 'Sold' : '';
      q('.cost', b).innerHTML = c && shop ? `${ICON.coin}${c.cost}` : '';
      q('.fx', b).textContent = c ? c.short : '';
      b.classList.toggle('empty', !c);
      b.classList.toggle('poor', poor);
      b.setAttribute('aria-label', !c ? (shop ? 'Sold' : 'Empty slot') : shop ? `Buy ${c.name} for ${plural(c.cost, 'coin')}. ${c.short}` : `Use ${c.name}. ${c.short}`);
      b.setAttribute('aria-disabled', String(!c || !usable));
    };
    rackButtons.forEach((b, i) => fill(b, s.rack?.[i], myTurn() && allowed((a) => a.type === 'buy' && a.slot === i), true));
    caseButtons.forEach((b, i) => fill(b, bag[i], myTurn() && allowed((a) => (a.type === 'use' || a.type === 'give') && a.index === i), false));
    q('.group.case').classList.toggle('none', !bag.length);
    chatButton();
  }

  // The last seconds of a turn are counted down beside the words that say whose it is.
  function tick() {
    const left = clockAt && disp?.phase === 'play' ? Math.max(0, Math.ceil((clockAt - Date.now()) / 1000)) : Infinity;
    const box = q('[data-turn]');
    const text = left <= 20 ? `0:${String(left).padStart(2, '0')}` : '';
    if ((box.dataset.left ?? '') !== text) {
      if (text) box.dataset.left = text;
      else delete box.dataset.left;
    }
    box.classList.toggle('hurry', left <= 10 && myTurn());
    if (left <= 10 && left > 0 && !warned && myTurn()) { warned = true; notice('Ten seconds left for your move.'); on.click(); }
  }
  setInterval(tick, 250);

  // ---------- words ----------
  function say(key) {
    const text = line(key);
    const c = q('[data-caption]');
    c.textContent = text ? `“${text}”` : '';
    c.classList.toggle('muted', !settings.captions);
    c.setAttribute('aria-live', settings.captions ? 'polite' : 'off');
  }
  /** The plain record of what happened: the last three entries stay up. */
  function notice(text, mark) {
    const feed = q('[data-feed]');
    if (!text) return;
    const li = el(`<li>${mark ? MARK[mark] : ''}<span></span></li>`);
    q('span', li).textContent = text;
    feed.append(li);
    while (feed.children.length > 2) feed.firstElementChild.remove();
  }
  const clearFeed = () => { q('[data-feed]').replaceChildren(); q('[data-caption]').textContent = ''; };
  function net(text) { q('[data-net]').textContent = text || ''; }

  function setGuiding(value) {
    guiding = value;
    if (value) seenHints.clear();
    else q('[data-hint]').hidden = true;
  }
  function hint(key, text) {
    if (!guiding || seenHints.has(key)) return false;
    seenHints.add(key);
    q('[data-hint] p').textContent = text;
    q('[data-hint]').hidden = false;
    return true;
  }
  function contextHint() {
    const s = disp;
    if (!guiding || !s || !myTurn()) return;
    if (hint('first', 'More live shells left than blanks? Shoot someone else. More blanks? Shoot yourself: you keep the gun, and a blank makes your next hit stronger, up to 3 lives.')) return;
    if (partner() && hint('mate', 'You and your partner win or lose together. You can hand them your items.')) return;
    if (s.damage >= 3 && hint('full', 'Your next hit takes 3 lives, and that is the most. Another shot at yourself can only cost you: shoot someone else now.')) return;
    if (s.damage > 1 && hint('nerve', `You held your nerve. Your next hit on someone else takes ${s.damage} lives, whenever it lands.`)) return;
    if (s.lives?.[table.seat] === 1 && hint('low', 'One life left: a live shell fired at yourself would put you out.')) return;
    if (s.bag?.[table.seat]?.length && hint('use', 'Use your items before you shoot. Using one does not end your turn.')) return;
    if (s.rack?.some((id) => id && items[id]?.cost <= s.fare[table.seat])) hint('buy', 'You have enough coins to buy something from the shop. Hover or hold an item to read what it does.');
    else q('[data-hint]').hidden = true;
  }

  // ---------- the result, large ----------
  let splashTimer = 0;
  function splash(kind, big, small) {
    const box = q('[data-splash]');
    q('b', box).textContent = big;
    q('span', box).textContent = small;
    box.className = 'splash';
    void box.offsetWidth; // restart the animation
    box.className = `splash on ${kind}`;
    clearTimeout(splashTimer);
    splashTimer = setTimeout(() => { box.className = 'splash'; }, 1500);
  }

  // ---------- event playback ----------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * speed));

  async function showIntro(e) {
    q('h2', intro).textContent = e.name ?? rounds[e.round]?.name ?? '';
    if (table.mode === 'last') q('h2', intro).textContent = 'Full Carriage';
    q('p', intro).textContent = table.mode === 'last' ? `${COUNT[seats().length]} seats, one return` : `Part ${e.round + 1} of 3`;
    intro.hidden = false;
    await new Promise((resolve) => {
      let timer = 0;
      const done = () => { clearTimeout(timer); intro.removeEventListener('click', done); intro.hidden = true; finishIntro = null; resolve(); };
      timer = setTimeout(done, 1800 * speed);
      intro.addEventListener('click', done);
      finishIntro = done;
    });
  }

  /** Update the HUD for one event. `view` is where the batch ends; `quick` skips the pauses. */
  async function play(e, view, quick = false) {
    const s = disp;
    if (!s) return;
    let pause = 120;
    switch (e.type) {
      case 'roundStart': {
        if (view.seats) s.seats = [...view.seats];
        const max = typeof e.lives === 'object' ? { ...e.lives } : view.maxLives;
        Object.assign(s, {
          round: e.round, phase: 'play', lives: { ...max }, maxLives: max, nerve: {}, damage: 1, coal: false, known: [], loadSize: 0, shellIndex: 0, liveLeft: 0, blankLeft: 0,
          bag: Object.fromEntries(seats().map((id) => [id, []])), badge: {}, silenced: {}, rack: [null, null, null, null],
          fare: Object.fromEntries(seats().map((id) => [id, 2])),
        });
        outs = [];
        skipping = false;
        asked = '';
        clearFeed();
        render();
        say(table.mode === 'last' ? 'lastStart' : ['depart', 'tunnel', 'terminus'][e.round] ?? 'depart');
        if (!quick) await showIntro(e);
        return;
      }
      case 'loaded':
        Object.assign(s, { loadSize: e.size, liveLeft: e.live, blankLeft: e.blank, rack: [...e.rack], shellIndex: 0, known: [], coal: false });
        notice(`Loaded: ${e.live} live, ${e.blank} blank.`);
        pause = 800;
        break;
      case 'restock':
        s.rack = [...e.rack];
        notice('Halfway through the load. The shop is restocked.');
        pause = 500;
        break;
      case 'turnStart':
        s.turn = e.seat;
        s.damage = e.damage ?? 1;
        s.silenced[e.seat] = !!e.blocked;
        if (!mine(e.seat)) { notice(`${nameOf(e.seat)} takes the gun.`); pause = 450; }
        break;
      case 'chamber': s.shellIndex = e.index; break;
      case 'buy':
        s.rack[e.slot] = null;
        s.bag[e.seat] = [...(s.bag[e.seat] ?? []), e.id];
        s.fare[e.seat] = Math.max(0, s.fare[e.seat] - e.cost);
        notice(`${verb(e.seat, 'take', 'takes')} the ${items[e.id]?.name}.`);
        if (Math.random() < 0.5) say('buy');
        pause = 500;
        break;
      case 'use':
        s.bag[e.seat]?.splice(e.index, 1);
        notice(`${verb(e.seat, 'use', 'uses')} the ${items[e.id]?.name}${e.target && e.target !== e.seat ? ` on ${obj(e.target)}` : ''}.`);
        say(e.id);
        pause = 600;
        break;
      case 'give': {
        const from = s.bag[e.seat] ?? [];
        const i = from.indexOf(e.id);
        if (i >= 0) from.splice(i, 1);
        s.bag[e.to] = [...(s.bag[e.to] ?? []), e.id];
        notice(`${verb(e.seat, 'hand', 'hands')} the ${items[e.id]?.name} to ${obj(e.to)}.`);
        pause = 600;
        break;
      }
      case 'reveal':
        if (mine(e.seat) && e.kind) {
          s.known[e.position] = e.kind;
          const which = e.position === s.shellIndex ? 'The chambered shell' : `Shell ${e.position + 1}`;
          notice(`${which} is ${e.kind.toUpperCase()}. Only you know.`, e.kind);
          pause = 900;
        } else {
          notice(`${nameOf(e.seat)} learns something, and keeps it.`);
          pause = 500;
        }
        break;
      case 'eject':
        s[e.kind === 'live' ? 'liveLeft' : 'blankLeft'] -= 1;
        s.known[s.shellIndex] = e.kind;
        s.shellIndex += 1;
        s.coal = false;
        notice(`Ejected: it was ${e.kind}.`, e.kind);
        pause = 700;
        break;
      case 'swap': {
        const i = s.shellIndex;
        const last = s.loadSize - 1;
        const known = Array.from({ length: s.loadSize }, (_, k) => s.known?.[k] ?? null);
        [known[i], known[last]] = [known[last], known[i]];
        s.known = known;
        s.coal = false;
        notice('The chambered shell and the last shell change places.');
        break;
      }
      case 'coal': s.coal = true; notice('The chambered shell will hit harder, if it is live.'); break;
      case 'badge': s.badge[e.seat] = true; notice(`${verb(e.seat, 'are', 'is')} behind the Brass Badge.`); break;
      case 'silenced':
        s.silenced[e.seat] = true;
        notice(`${verb(e.seat, 'are', 'is')} whistled: no items next turn.`);
        break;
      case 'heal':
        s.lives[e.seat] = (s.lives[e.seat] ?? 0) + e.amount;
        notice(`${verb(e.seat, 'regain', 'regains')} ${lives(e.amount)}.`);
        pause = 500;
        break;
      case 'fire': {
        lastFire = e;
        s[e.kind === 'live' ? 'liveLeft' : 'blankLeft'] -= 1;
        s.known[s.shellIndex] = e.kind;
        s.shellIndex += 1;
        s.coal = false;
        const at = e.target === e.by ? (mine(e.by) ? 'yourself' : e.by === 'con' ? 'himself' : 'their own seat') : obj(e.target);
        notice(`${verb(e.by, 'fire', 'fires')} at ${at}: ${e.kind.toUpperCase()}.`, e.kind);
        if (e.kind === 'blank') splash('blank', 'Blank', e.by === e.target ? (mine(e.by) ? 'You keep the gun, and your nerve.' : `${nameOf(e.by)} keeps the gun.`) : `${nameOf(e.target)} ${mine(e.target) ? 'are' : 'is'} safe.`);
        // never leave the line from an earlier shot standing over this one
        if (e.kind === 'blank') say(e.by === e.target ? (e.by === 'con' ? 'conClick' : 'selfClick') : 'click');
        else q('[data-caption]').textContent = '';
        pause = e.kind === 'blank' ? 650 : 200;
        break;
      }
      case 'fare': s.fare[e.seat] = Math.min(9, (s.fare[e.seat] ?? 0) + e.amount); break;
      case 'hurt': {
        s.lives[e.seat] = Math.max(0, (s.lives[e.seat] ?? 0) - e.amount);
        if (e.warded) s.badge[e.seat] = false;
        notice(e.amount === 0 ? 'The Brass Badge takes all of it. No lives lost.'
          : `${verb(e.seat, 'lose', 'loses')} ${lives(e.amount)}${e.warded ? ', softened by the badge' : ''}.`);
        splash('live', 'Live', e.amount === 0 ? 'The badge took all of it.' : `${verb(e.seat, 'lose', 'loses')} ${lives(e.amount)}.`);
        const by = lastFire?.by;
        if (e.amount === 0) say('absorbed');
        else if (e.seat === 'con') say(by === 'con' ? 'conSelfBang' : 'conBang');
        else if (s.lives[e.seat] === 1) say('low');
        else if (by === e.seat) say('selfBang');
        else say(by && by !== 'con' && table.mode === 'coop' ? 'friendly' : 'bang');
        pause = 600;
        break;
      }
      case 'out': s.lives[e.seat] = 0; outs.push(e.seat); notice(e.left ? `${nameOf(e.seat)} left the train, and is out.` : `${verb(e.seat, 'are', 'is')} out.`); if (e.seat !== 'con') say('out'); pause = 800; break;
      case 'nerve': {
        const rose = e.nerve > (s.nerve[e.seat] ?? 0);
        const broken = !rose && e.seat !== s.turn;
        s.nerve[e.seat] = e.nerve;
        if (e.seat === s.turn) s.damage = e.damage;
        if (rose) {
          notice(`${verb(e.seat, 'hold your', 'holds their')} nerve: the next hit takes ${e.damage}.`);
          if (Math.random() < 0.5) say('nerve');
        } else if (broken) notice(`${verb(e.seat, 'lose your', 'loses their')} nerve.`);
        pause = rose || broken ? 450 : 0;
        break;
      }
      case 'pass': notice(`${verb(e.seat, 'run', 'runs')} out of time. The gun moves on.`); pause = 500; break;
      case 'roundEnd': {
        s.phase = 'roundOver';
        const won = e.winner === teamOf(table.seat);
        const key = { last: ['lastWon', 'lastLost'], duel: ['duelWon', 'duelLost'] }[table.mode] ?? ['roundWon', 'roundLost'];
        say(key[won ? 0 : 1]);
        pause = 700;
        break;
      }
      case 'gameEnd':
        if (table.mode === 'solo' || table.mode === 'coop') say(e.winner === teamOf(table.seat) ? 'won' : 'lost');
        pause = 700;
        break;
    }
    render();
    if (!quick) await wait(pause);
  }

  // ---------- commands on the HUD ----------
  hud.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    on.gesture();
    if (b.dataset.target) return aim(b.dataset.target, 'button');
    if (b.dataset.emote) { if (b.closest('[data-plead]')) q('[data-plead]').hidden = true; return on.emote(b.dataset.emote); }
    const cmd = b.dataset.cmd;
    if (!cmd) return undefined;
    on.click();
    if (cmd === 'rules') screens.rules();
    else if (cmd === 'pause') screens.pause(table.online, table.mode);
    else if (cmd === 'ahead') { skipping = true; render(); on.skip(); }
    else if (cmd === 'another') on.another();
    else if (cmd === 'chat') talk();
    else if (cmd === 'swap') q('[data-emotes]').classList.toggle('faced');
    else if (cmd === 'skip') { setGuiding(false); on.skipGuide(); }
    return undefined;
  });

  // pointing at someone turns the gun on the table toward them
  hud.addEventListener('pointerover', (ev) => on.consider?.(ev.target.closest?.('[data-target]')?.dataset.target ?? null));
  hud.addEventListener('pointerleave', () => on.consider?.(null));

  return {
    screens,
    play,
    anchor,
    hover,
    notice,
    net,
    aim,
    buy,
    useItem,
    render,
    contextHint,
    chat,
    talk,
    pop,
    pointed,
    plead,
    chatSetting() { if (!settings.chat) talking = false; placeChat(); },
    /** Online: `n` of the `of` people watching want to skip to the end. */
    skipAsked(n, of) { asked = `${n} of ${of} want to skip to the end.`; render(); },
    setGuiding,
    clearFeed,
    /** Winner first, then the others from last out to first out. */
    standings(winnerSeat) {
      const out = [...outs].reverse();
      const rest = seats().filter((id) => id !== winnerSeat && !out.includes(id));
      return [winnerSeat, ...rest, ...out.filter((id) => id !== winnerSeat)].filter(Boolean).map((id) => (mine(id) ? 'You' : nameOf(id)));
    },
    rename(names, bots) {
      table.names = names;
      table.bots = bots;
      table.offline = Object.fromEntries(Object.entries(table.offline ?? {}).filter(([seat]) => !bots.includes(seat)));
      render();
    },
    setTable(next) {
      table = { offline: {}, ...next };
      if (!table.online) talking = wasTyping = false;
      skipping = false;
      asked = '';
      aimed = null;
      q('[data-plead]').hidden = true;
      for (const b of pops.values()) b.remove();
      pops.clear();
      placeChat();
      outs = [];
      document.documentElement.classList.toggle('four', table.mode === 'last');
      document.documentElement.classList.toggle('crowd', others().length > 3);
      disarm();
      closeChooser();
      render();
    },
    peer(seat, connected) {
      table.offline = { ...table.offline, [seat]: !connected };
      render();
    },
    /** Snap the HUD to a view. */
    sync(view, nextLegal) {
      disp = view ? structuredClone(view) : null;
      if (disp) {
        disp.known ??= [];
        disp.bag ??= {};
        disp.badge ??= {};
        disp.silenced ??= {};
        disp.nerve ??= {};
      }
      if (nextLegal !== undefined) legal = nextLegal;
      render();
    },
    /** Online: when the present turn runs out (0 for never). */
    clock(at) { clockAt = at || 0; warned = false; tick(); },
    get view() { return disp; },
    get caption() { return q('[data-caption]').textContent; },
    show(value) {
      hud.hidden = !value;
      placeChat();
      document.documentElement.classList.toggle('playing', value);
    },
    setReady(value) {
      ready = value;
      if (!value) { disarm(); closeChooser(); }
      render();
    },
    cancel: () => closeChooser() || disarm() || talk(false),
    skipIntro() { if (!finishIntro) return false; finishIntro(); return true; },
    /** The seat a shoot key aims at: s yourself, the others clockwise. */
    keyTarget(key) {
      const i = `S${FOE_KEYS}`.indexOf(key.toUpperCase());
      if (i < 0 || key.length > 1) return null;
      return (table.mode === 'last' ? targets() : [table.seat, rival(), partner()])[i] ?? null;
    },
  };
}
