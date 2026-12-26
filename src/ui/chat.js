// Chat with the other people in an online room. One box, moved to wherever it is wanted: over the table,
// into the waiting room, or onto the ending. What others write is only ever put on the page as text.
import { PICKER } from './emotes.js';

const KEPT = 60;
const SHOWN_MS = 7000; // for a line that arrives while the box is shut
const BURST = 5; // lines in...
const BURST_MS = 9000; // ...this long: a little stricter than the server, so nothing typed is lost there

/** `send(text)` returns false if it could not be sent. */
export function createChat({ said, settings, send, changed }) {
  const box = document.createElement('section');
  box.className = 'chat';
  box.setAttribute('aria-label', 'Chat');
  box.innerHTML = `
    <header><h3>Chat</h3><details hidden><summary>Mute</summary><div role="group" aria-label="Mute a player"></div></details><button type="button" data-shut>Close</button></header>
    <ol role="log" aria-label="Messages" tabindex="0"></ol>
    <div class="picker" role="group" aria-label="Emoji" hidden></div>
    <form><button type="button" data-pick aria-label="Emoji" title="Emoji" aria-expanded="false">😀</button><input type="text" maxlength="160" aria-label="Message to everyone in the room" placeholder="Write to the table" autocomplete="off" enterkeyhint="send"><button type="submit">Send</button></form>
    <p class="note" role="status"></p>`;
  const q = (s) => box.querySelector(s);
  const log = q('ol');
  const input = q('input');
  const mutes = q('details');
  let me = null; // your seat
  let lines = [];
  let others = [];
  let muted = new Set();
  let unread = 0;
  let sent = [];
  let noteTimer = 0;

  const mine = (seat) => seat === me;
  const who = (m) => `${m.seat}:${m.name}`;
  const hidden = (m) => !mine(m.seat) && muted.has(who(m));
  /** On screen now, and not behind a menu. */
  const visible = () => box.isConnected && !box.closest('[hidden], [inert]');

  function row(m) {
    const li = document.createElement('li');
    const name = document.createElement('b');
    const text = document.createElement('span');
    name.textContent = mine(m.seat) ? 'You' : m.name;
    text.textContent = m.text;
    li.className = `${mine(m.seat) ? 'mine' : ''} ${m.emote ? 'emote' : ''}`;
    li.append(name, ' ', text);
    return li;
  }
  function draw() {
    log.replaceChildren(...lines.filter((m) => !hidden(m)).map(row));
    log.scrollTop = log.scrollHeight;
  }
  function note(text) {
    q('.note').textContent = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { q('.note').textContent = ''; }, 3500);
  }
  function read() {
    unread = 0;
    said.replaceChildren();
    changed();
  }

  function add(m) {
    if (m.id && lines.some((x) => x.id === m.id)) return;
    lines.push(m);
    if (lines.length > KEPT) lines.shift();
    if (!settings.chat && !m.emote) return;
    if (hidden(m)) return;
    const end = log.scrollHeight - log.scrollTop - log.clientHeight < 30; // do not pull away somebody reading back
    log.append(row(m));
    while (log.children.length > KEPT) log.firstElementChild.remove();
    if (end || mine(m.seat)) log.scrollTop = log.scrollHeight;
    if (visible()) return;
    if (m.shown) return; // over their head already
    const li = row(m);
    said.append(li);
    while (said.children.length > 2) said.firstElementChild.remove();
    setTimeout(() => li.remove(), SHOWN_MS);
    if (!mine(m.seat) && !m.emote) { unread += 1; changed(); }
  }

  q('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const now = Date.now();
    sent = sent.filter((at) => now - at < BURST_MS);
    if (sent.length >= BURST) return note('One moment. You are writing too fast.');
    if (send(text) === false) return note('Not connected. Your message was not sent.');
    sent.push(now);
    input.value = '';
    pick(false);
  });
  const picker = q('.picker');
  const pick = (open) => { picker.hidden = !open; q('[data-pick]').setAttribute('aria-expanded', String(open)); };
  picker.append(...PICKER.map((face) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = face;
    return b;
  }));
  picker.addEventListener('click', (e) => {
    const face = e.target.closest('button')?.textContent;
    if (!face || input.value.length + face.length > input.maxLength) return;
    input.setRangeText(face, input.selectionStart, input.selectionEnd, 'end');
    input.focus({ preventScroll: true });
  });
  q('[data-pick]').addEventListener('click', () => { pick(picker.hidden); input.focus({ preventScroll: true }); });
  // keys typed here are words, not moves
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!picker.hidden) pick(false);
      else if (q('[data-shut]').hidden) input.blur();
      else q('[data-shut]').click();
    }
    if (e.key === 'Escape' || e.target === input) {
      if (e.key !== 'Tab') e.stopPropagation(); // the menus look after Tab
    }
  });

  return {
    box,
    add,
    read,
    visible,
    muted: (seat, name) => hidden({ seat, name }),
    get unread() { return unread; },
    get typing() { return document.activeElement === input; },
    focus() { input.focus({ preventScroll: true }); },
    /** Move the box. `shut`: it can be closed there. */
    place(slot, shut) {
      if (box.parentElement !== slot) {
        slot.append(box);
        log.scrollTop = log.scrollHeight;
      }
      q('[data-shut]').hidden = !shut;
      if (visible()) read();
    },
    /** What was said before you came, or while you were away. */
    load(list) {
      lines = [...list];
      draw();
    },
    /** The people in the room and which of them you are. The others can each be muted. */
    people(list, seat) {
      me = seat;
      others = list.filter((p) => p.seat !== seat);
      muted = new Set([...muted].filter((key) => others.some((p) => who(p) === key)));
      mutes.hidden = !others.length;
      q('details div').replaceChildren(...others.map((p) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = p.name;
        b.setAttribute('aria-pressed', String(muted.has(who(p))));
        b.addEventListener('click', () => {
          if (!muted.delete(who(p))) muted.add(who(p));
          b.setAttribute('aria-pressed', String(muted.has(who(p))));
          draw();
        });
        return b;
      }));
    },
    clear() {
      lines = [];
      sent = [];
      muted.clear();
      input.value = '';
      mutes.open = false;
      draw();
      read();
    },
  };
}
