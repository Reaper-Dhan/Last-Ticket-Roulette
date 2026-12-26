// Everything that opens over the table: notice, title, lobby, rules, settings, pause, endings.
import { THEMES } from '../themes.js';
import { MAX_LIVES } from '../engine.js';
import { MARK } from './marks.js';
import { ICON } from './icons.js';
import { STAMPS } from './record.js';
import { createFit } from './fit.js';
import { PROLOGUE, CHAPTERS, EPILOGUES, PREMISE } from './story.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MODE_TITLE = { coop: 'Co-op: two against the Conductor', duel: 'Duel: one against the other', last: '2 to 8 players · last one alive wins' };

export function createScreens(root, { settings, items, on, hud }) {
  const veil = root.querySelector('[data-veil]');
  const sheet = veil.querySelector('.sheet');
  const fit = createFit(sheet);
  let dialog = null;
  let returnFocus = null;

  function open(name, html, { onClose = null, focus } = {}) {
    on.opening();
    if (!dialog) returnFocus = document.activeElement;
    dialog = { name, onClose };
    sheet.innerHTML = `<div class="page">${html}</div>`;
    sheet.dataset.name = name;
    veil.hidden = false;
    veil.dataset.name = name;
    hud.inert = true;
    fit();
    sheet.scrollTop = 0;
    (sheet.querySelector(focus || '[data-focus]') || sheet.querySelector('button'))?.focus({ preventScroll: true });
    on.changed();
  }
  function hide() {
    if (!dialog) return;
    on.hiding();
    veil.hidden = true;
    hud.inert = false;
    dialog = null;
    if (returnFocus?.isConnected && returnFocus !== document.body) returnFocus.focus({ preventScroll: true });
    on.closed();
    on.changed();
  }
  /** Esc / Back. True if a dialog is open (screens without a way back stay). */
  function dismiss() {
    if (!dialog) return false;
    dialog.onClose?.();
    return true;
  }

  function contentNote(done) {
    open('note', `
      <p class="stamp-label">Notice to passengers</p>
      <h2 id="dlg-title">Before you board</h2>
      <p>This game has gun violence, blood, people dying, sudden loud reports and flashing light.</p>
      <label class="row"><span>Reduce flashes and motion</span><input type="checkbox" data-set="reducedMotion" ${on.reducedMotion() ? 'checked' : ''}></label>
      <label class="row"><span>Show blood</span><input type="checkbox" data-set="blood" ${settings.blood ? 'checked' : ''}></label>
      <p class="small">You can change this later in Settings.</p>
      <button type="button" class="primary" data-cmd="noted" data-focus>Board the train</button>`);
    sheet.querySelector('[data-cmd="noted"]').addEventListener('click', done);
  }

  /** Shares `text` the way the device does it, or copies it. `b` says what happened. */
  async function pass(b, text, share) {
    if (share && navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { return await navigator.share(share); } catch (err) { if (err?.name === 'AbortError') return undefined; }
    }
    const was = b.dataset.was ??= b.textContent;
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = 'Copied';
      setTimeout(() => { b.textContent = was; }, 2500);
    } catch {
      const box = sheet.querySelector('[data-byhand]');
      if (box) { box.hidden = false; box.value = text; box.focus(); box.select(); }
    }
    return undefined;
  }
  const byHand = '<textarea data-byhand rows="2" readonly hidden aria-label="Copy this by hand"></textarea>';

  function title() {
    on.hideHud();
    open('title', `
      <h1 id="dlg-title">Last Ticket <span>Roulette</span></h1>
      <p class="tagline">One 12-gauge. Six to twelve shells. Up to eight passengers, and one ticket home.</p>
      <div class="stack">
        <button type="button" class="primary" data-cmd="friends" data-focus>Play with friends <small>a room for 2 to 8, and a link to send</small></button>
        <button type="button" class="primary iron" data-cmd="join">Join a room <small>with a code, or from the public list</small></button>
        <div class="pair"><button type="button" class="primary iron" data-cmd="coop">Co-op <small>as a team of two</small></button>
        <button type="button" class="primary iron" data-cmd="duel">Duel <small>against one friend</small></button></div>
        <button type="button" class="primary iron" data-cmd="alone">Play alone <small>AI passengers, or the story</small></button>
        <div class="pair"><button type="button" data-cmd="record">Your record</button><button type="button" data-cmd="themes">Themes</button>
        <button type="button" data-cmd="rules">How it works</button><button type="button" data-cmd="settings">Settings</button></div>
      </div>`);
  }

  /** The solo story was left part of the way through. */
  function resume(name, part, go) {
    open('resume', `
      <p class="stamp-label">Solo story</p>
      <h2 id="dlg-title">Your seat is kept</h2>
      <p>You got as far as ${esc(name)}, part ${part} of 3.</p>
      <div class="stack">
        <button type="button" class="primary" data-go="on" data-focus>Go on from ${esc(name)}</button>
        <button type="button" data-go="over">Start again from part 1</button>
        <button type="button" data-cmd="quit">Back</button>
      </div>`, { onClose: () => on.quit() });
    for (const b of sheet.querySelectorAll('[data-go]')) b.addEventListener('click', () => { on.gesture(); on.click(); hide(); go(b.dataset.go === 'on'); });
  }

  function recordPage() {
    const { record } = settings;
    const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const rows = [['last', 'Full Carriage'], ['solo', 'Solo story'], ['coop', 'Co-op'], ['duel', 'Duel']].filter(([m]) => record.played[m])
      .map(([m, name]) => `<li><b>${name}</b><span>${record.won[m] ?? 0} won</span><span>${record.played[m] - (record.won[m] ?? 0)} lost</span></li>`).join('');
    open('record', `
      <h2 id="dlg-title">Your record</h2>
      ${rows ? `<ul class="tally">${rows}</ul>
      <p class="small">${sum(record.won)} of ${sum(record.played)} won. Best run: ${record.bestStreak} in a row${record.streak > 1 ? `, now ${record.streak}` : ''}.
        ${record.blanks} ${record.blanks === 1 ? 'blank' : 'blanks'} survived at your own hand, ${record.taken} ${record.taken === 1 ? 'life' : 'lives'} taken.</p>`
    : '<p>Nothing yet. It starts with your first finished game.</p>'}
      <ul class="stamps" aria-label="Stamps">${Object.entries(STAMPS).map(([id, [name, how]]) => {
    const has = record.stamps.includes(id);
    return `<li class="${has ? 'has' : ''}"><b>${name}</b><small>${how}</small><span class="sr-only">${has ? 'Earned' : 'Not yet'}</span></li>`;
  }).join('')}</ul>
      <p class="small">Kept in this browser only.</p>
      <button type="button" class="primary" data-cmd="close" data-focus>Close</button>`, { onClose: title });
  }

  /** Opened from an invite link. */
  function invited(code) {
    on.hideHud();
    open('invited', `
      <p class="stamp-label">You have been invited</p>
      <h2 id="dlg-title">Room ${esc(code)}</h2>
      <p>Somebody has kept a seat for you on the night train.</p>
      <p class="error" role="alert" data-error></p>
      <form class="stack" data-accept>
        <label class="field">Your name<input type="text" data-name-input maxlength="16" autocomplete="nickname" value="${esc(settings.name)}" placeholder="Passenger"></label>
        <button type="submit" class="primary">Join the room</button>
        <p class="small" data-busy aria-live="polite"></p>
        <button type="button" data-cmd="quit">Go to the title instead</button>
      </form>`, { onClose: () => on.quit(), focus: '[data-name-input]' });
    sheet.querySelector('[data-accept]').addEventListener('submit', (e) => {
      e.preventDefault();
      on.gesture();
      on.click();
      on.join(code, ownName());
    });
  }

  /** A private room straight away. Only somebody without a name is asked for one first. */
  function friends() {
    on.expect('last', 2);
    on.hideHud();
    open('friends', `
      <p class="stamp-label">${MODE_TITLE.last}</p>
      <h2 id="dlg-title">Play with friends</h2>
      <p class="premise">${PREMISE.last}</p>
      <p class="error" role="alert" data-error></p>
      <form class="stack" data-host>
        <label class="field">Your name<input type="text" data-name-input maxlength="16" autocomplete="nickname" value="${esc(settings.name)}" placeholder="Passenger"></label>
        <button type="submit" class="primary">Open the room <small>next you get a link to send</small></button>
        <p class="small" data-busy aria-live="polite"></p>
        <button type="button" data-cmd="quit">Back</button>
      </form>`, { onClose: () => on.quit(), focus: settings.name ? '[type="submit"]' : '[data-name-input]' });
    const host = () => on.create('last', ownName(), false);
    sheet.querySelector('[data-host]').addEventListener('submit', (e) => {
      e.preventDefault();
      on.gesture();
      on.click();
      host();
    });
    if (settings.name) host();
  }
  /** The name in the open form, kept for next time. */
  function ownName() {
    settings.name = sheet.querySelector('[data-name-input]').value.trim().slice(0, 16);
    on.saved();
    return settings.name || 'Passenger';
  }

  function alone() {
    on.expect('last', settings.rivals + 1);
    on.hideHud();
    open('alone', `
      <h2 id="dlg-title">Play alone</h2>
      <section class="alone">
        <button type="button" class="primary" data-cmd="lastsolo" data-focus>Against AI passengers <small>Full Carriage: last one alive wins</small></button>
        ${stepper('rivals', 'AI passengers', settings.rivals, 1, 7)}
      </section>
      <section class="alone">
        <button type="button" class="primary iron" data-cmd="solo">The story <small>you against the Conductor, in three parts</small></button>
        ${settings.best ? `<p class="small">Best journey so far: ${settings.best} of 3 parts.</p>` : ''}
        ${settings.prologue ? '<button type="button" data-cmd="story">Read the story so far</button>' : ''}
      </section>
      <button type="button" data-cmd="quit">Back</button>`, { onClose: () => on.quit() });
    step('rivals', (n) => { settings.rivals = n; on.saved(); on.expect('last', n + 1); });
  }

  /** A number with − and + beside it. */
  const stepper = (id, label, n, min, max) => `<div class="row stepper" data-step="${id}" data-min="${min}" data-max="${max}" role="group" aria-label="${label}"><span>${label}</span>
    <button type="button" data-by="-1" aria-label="Fewer" ${n <= min ? 'aria-disabled="true"' : ''}>−</button><output aria-live="polite">${n}</output><button type="button" data-by="1" aria-label="More" ${n >= max ? 'aria-disabled="true"' : ''}>+</button></div>`;
  function step(id, changed) {
    const box = sheet.querySelector(`[data-step="${id}"]`);
    const out = box?.querySelector('output');
    box?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-by]');
      const was = Number(out.textContent);
      const n = Math.max(Number(box.dataset.min), Math.min(Number(box.dataset.max), was + Number(b?.dataset.by ?? 0)));
      if (n === was) return;
      on.gesture();
      on.click();
      out.textContent = n;
      for (const x of box.querySelectorAll('[data-by]')) x.setAttribute('aria-disabled', String(n === Number(x.dataset.by < 0 ? box.dataset.min : box.dataset.max)));
      changed(n);
    });
  }

  function lobby(mode) {
    on.hideHud();
    const last = mode === 'last'; // its private rooms are opened by "Play with friends"
    const byCode = `<form class="joinrow" data-join>
        <label class="field">Have a code?<input type="text" data-code maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD"></label>
        <button type="submit" class="primary ${last ? '' : 'iron'}">Join</button>
      </form>`;
    open('lobby', `
      <p class="stamp-label">${MODE_TITLE[mode]}</p>
      <h2 id="dlg-title">${last ? 'Join a room' : 'Reserve a compartment'}</h2>
      <p class="premise">${PREMISE[mode]}</p>
      <p class="error" role="alert" data-error></p>
      <label class="field">Your name<input type="text" data-name-input maxlength="16" autocomplete="nickname" value="${esc(settings.name)}" placeholder="Passenger"></label>
      ${last ? byCode : `<button type="button" class="primary" data-create="private" data-focus>Room for a friend <small>private: next you get a link to send</small></button>${byCode}`}
      <section class="platform" aria-labelledby="open-rooms">
        <h3 id="open-rooms">Public rooms</h3>
        <ul class="rooms" data-rooms></ul>
        <p class="small" data-norooms role="status">Looking for open rooms…</p>
      </section>
      <button type="button" class="primary iron" data-create="public">Open a public room <small>listed here, anyone can join</small></button>
      <p class="small" data-busy aria-live="polite"></p>
      <button type="button" data-cmd="quit">Back</button>`, { onClose: () => on.quit(), focus: last ? '[data-code]' : undefined });
    for (const b of sheet.querySelectorAll('[data-create]')) {
      b.addEventListener('click', () => {
        on.gesture();
        on.click();
        on.create(mode, ownName(), b.dataset.create === 'public');
      });
    }
    sheet.querySelector('[data-rooms]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-room]');
      if (!b) return;
      on.gesture();
      on.click();
      on.join(b.dataset.room, ownName());
    });
    sheet.querySelector('[data-join]').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = sheet.querySelector('[data-code]').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return lobbyError('A room code is four letters.');
      on.join(code, ownName());
    });
    on.browse(mode);
  }
  /** The public rooms still waiting for players; `list` is null while the server cannot be heard. */
  function lobbyRooms(list, text = 'Looking for open rooms…') {
    const box = sheet.querySelector('[data-rooms]');
    if (!box) return;
    const held = document.activeElement?.dataset?.room;
    box.innerHTML = (list ?? []).map((r) => `<li><span><b>${esc(r.name)}</b> <small>${r.aboard} of ${r.max} aboard</small></span>
      <button type="button" data-room="${esc(r.code)}" aria-label="Join ${esc(r.name)}, ${r.aboard} of ${r.max} aboard">Join</button></li>`).join('');
    sheet.querySelector('[data-norooms]').textContent = !list ? text : list.length ? '' : 'Nobody is waiting right now. Open a public room and others can join you.';
    if (held) (box.querySelector(`[data-room="${held}"]`) ?? sheet.querySelector('[data-create]')).focus({ preventScroll: true });
  }
  function lobbyError(text) {
    const box = sheet.querySelector('[data-error]');
    if (box) box.textContent = text;
    lobbyBusy('');
  }
  function lobbyBusy(text) {
    const box = sheet.querySelector('[data-busy]');
    if (box) box.textContent = text;
  }

  let departAt = 0;
  setInterval(() => {
    const box = sheet.querySelector('[data-departs]');
    if (box && departAt) box.textContent = `Leaves in ${Math.max(0, Math.ceil((departAt - Date.now()) / 1000))} seconds. `;
  }, 500);
  function waiting({ code, mode, players, host, seat, max, ai = 0, public: listed, lives, departAt: at = 0 }) {
    on.hideHud();
    departAt = players.filter((p) => p.connected).length > 1 ? at : 0;
    const invite = `${location.origin}${location.pathname}?room=${code}`;
    const last = mode === 'last';
    const humans = players.length;
    const people = (n) => `${n} ${n === 1 ? 'player' : 'players'}`;
    const bots = (n) => `${n} AI ${n === 1 ? 'passenger' : 'passengers'}`;
    const free = max - humans - ai;
    const roster = [
      ...players.map((p) => `<li>${esc(p.name)}${p.seat === seat ? ' (you)' : ''}<small>${p.connected ? '' : 'stepped away'}</small>${seat === host && p.seat !== seat ? `<button type="button" data-kick="${p.seat}" aria-label="Remove ${esc(p.name)} from the room">Remove</button>` : ''}</li>`),
      ...Array.from({ length: ai }, () => '<li class="free">AI passenger</li>'),
      ...(last && free ? [`<li class="free">${free} ${free === 1 ? 'seat' : 'seats'} free</li>`] : []),
    ].join('');
    const mine = seat === (host ?? 'p1');
    const hosting = last && mine;
    const again = dialog?.name === 'waiting';
    const active = again && document.activeElement?.closest('[data-wait]') ? document.activeElement : null;
    const away = players.find((p) => !p.connected);
    const held = active?.dataset.cmd ? `[data-cmd="${active.dataset.cmd}"]` : active?.dataset.by ? `[data-step="${active.parentElement.dataset.step}"] [data-by="${active.dataset.by}"]` : null;
    const top = `
      <p class="stamp-label">${MODE_TITLE[mode]}</p>
      <h2 id="dlg-title">Your compartment</h2>
      <p class="code" aria-label="Room code ${[...code].join(' ')}">${[...code].map((c) => `<span aria-hidden="true">${esc(c)}</span>`).join('')}</p>
      <div class="pair"><button type="button" class="primary" data-cmd="invite" data-focus>Invite with a link</button><button type="button" class="primary iron" data-cmd="copy">Copy code</button></div>
      ${byHand}
      <p class="error" role="alert" data-error></p>
      <div class="row access"><p><b>${listed ? 'Public room' : 'Private room'}</b> <small>${listed ? 'On the list. Anyone can join.' : 'Only people with the code can join.'}</small></p>
        ${mine ? `<button type="button" data-cmd="listing" data-open="${!listed}">${listed ? 'Make it private' : 'Make it public'}</button>` : ''}</div>
      <ul class="roster ${last ? 'two' : ''}" aria-live="polite">${roster}</ul>
      ${hosting ? stepper('ai', 'AI passengers', ai, 0, max - humans) : ''}
      ${!last || listed || !lives ? '' : hosting ? stepper('lives', 'Lives each', lives, 1, MAX_LIVES) : `<p class="small">${lives} ${lives === 1 ? 'life' : 'lives'} each. The host can change it.</p>`}
      ${last ? `<p class="small">${ai ? 'If someone leaves, an AI passenger takes their seat.' : 'No AI at this table. Anyone who leaves is out.'}</p>` : ''}
      ${hosting && humans >= 2 ? `<button type="button" class="primary" data-cmd="begin">Start with ${people(humans)}${ai ? ` and ${bots(ai)}` : ''}</button>` : ''}`;
    const end = `
      <p><span data-departs></span><span data-busy aria-live="polite">${!last && away && humans === max ? `${esc(away.name)} stepped away. The game starts when they are back.` : !last ? `Waiting for your ${mode === 'duel' ? 'rival' : 'partner'} to join…`
    : humans < 2 ? 'Waiting for at least one more passenger…' : hosting ? 'Start now, or wait for more. With eight players it starts by itself.' : departAt ? 'The host can start it sooner.' : 'Waiting for the host to start…'}</span></p>
      <button type="button" data-cmd="quit">Leave the room</button>`;
    if (!again) open('waiting', '<div data-wait="top"></div><div data-chat hidden></div><div data-wait="end"></div>', { onClose: () => on.quit() });
    // only what changes is drawn again: somebody may be writing in the chat between the two
    sheet.querySelector('[data-wait="top"]').innerHTML = top;
    sheet.querySelector('[data-wait="end"]').innerHTML = end;
    sheet.querySelector('[data-chat]').hidden = !settings.chat || humans < 2;
    if (!again || active) ((held && sheet.querySelector(held)) ?? sheet.querySelector('[data-focus]')).focus({ preventScroll: true });
    if (!again) fit();
    on.changed();
    step('ai', on.fill);
    step('lives', on.lives);
    const button = (cmd) => sheet.querySelector(`[data-cmd="${cmd}"]`);
    button('copy').addEventListener('click', () => pass(button('copy'), code));
    button('invite').addEventListener('click', () => pass(button('invite'), invite, { title: 'Last Ticket Roulette', text: 'Shotgun roulette on a night train. There is a seat for you.', url: invite }));
    for (const b of sheet.querySelectorAll('[data-kick]')) b.addEventListener('click', () => { on.gesture(); on.click(); on.kick(b.dataset.kick); });
  }

  function rules(back) {
    const list = Object.values(items).map((c) => `<li>${ICON[c.id] ?? '<i></i>'}<b>${c.name}</b><span>${ICON.coin} ${c.cost}</span><p>${c.blurb}</p></li>`).join('');
    open('rules', `
      <h2 id="dlg-title">How it works</h2>
      <ol class="steps">
        <li><p>The shotgun is loaded with 6 to 12 shells, some ${MARK.live} <b>live</b> and some ${MARK.blank} <b>blank</b>. You know how many of each, but not the order.</p></li>
        <li><p>On your turn, <b>shoot someone</b>: pick the plate by their head. Live takes a life. Then the turn passes.</p></li>
        <li><p>Or <b>shoot yourself</b>, and keep the gun whatever happens. A blank pays a coin and makes your next hit take 1 more life. A live shell costs you 1 life.</p></li>
        <li><p>Spend coins in the <b>shop</b>, and use your items <b>before</b> you shoot. Last one alive wins.</p></li>
      </ol>
      <p class="advice">More live shells than blanks? Shoot someone else. More blanks? Shoot yourself, until your next hit takes 3. Then stop, and shoot someone else.</p>
      <ul class="items" aria-label="Items">${list}</ul>
      <details><summary>The finer points</summary><ul>
        <li><b>Nerve:</b> each blank you fire at yourself adds 1 life to your next hit on someone else, up to 3 in all. It waits for you until that hit lands, or a Whistle breaks it. A shot at yourself never takes more than 1 life, unless there is a coal on it.</li>
        <li><b>Coins:</b> a blank aimed at someone else pays <i>them</i> 1 coin. Everyone gets 1 whenever the shop is restocked: at each load, and again halfway through it.</li>
        <li><b>Items:</b> you can hold four.</li>
        <li><b>Solo and co-op:</b> three parts, with 3, 4, then 5 lives. Lose one and you can run it again.</li>
        <li><b>Co-op:</b> you can hand items to your partner, and you can shoot them. Don’t.</li>
        <li><b>Duel:</b> best of three. Whoever goes second starts behind a Brass Badge.</li>
        <li><b>Full Carriage:</b> two to eight players, one round. 4 lives each, or 3 with five or more; the host of a private room can change that. Turns go clockwise. AI passengers only come along if the host asks for them.</li>
        <li><b>Online:</b> you have 45 seconds for each move, and two minutes for the whole turn; then the gun goes on without you. Three turns missed in a row cost you your seat, except in co-op.</li>
        <li><b>Chat:</b> online you can write to your table, before, during and after the game. You can mute anyone, or turn chat off in Settings.</li>
        <li><b>Keys:</b> S yourself, the key on their plate for anyone else, 1–4 buy, Q W E R use, Z X C V ready lines, T chat, H this page, Esc menu.</li>
      </ul></details>
      <button type="button" class="primary" data-cmd="close" data-focus>Close</button>`, { onClose: back || hide });
  }

  function settingsPanel(back) {
    const range = (k, label) => `<label class="row">${label}<input type="range" min="0" max="1" step="0.05" data-set="${k}" value="${settings[k]}"></label>`;
    const check = (k, label, value) => `<label class="row"><span>${label}</span><input type="checkbox" data-set="${k}" ${value ? 'checked' : ''}></label>`;
    open('settings', `
      <h2 id="dlg-title">Settings</h2>
      ${range('master', 'Overall volume')}${range('music', 'Music')}${range('sfx', 'Sounds')}
      ${check('heart', 'Hear my heartbeat', settings.heart)}
      ${check('mute', 'Mute everything', settings.mute)}
      <label class="row">Quality<select data-set="quality"><option value="high">High</option><option value="low">Low</option></select></label>
      ${check('reducedMotion', 'Reduce flashes and motion', on.reducedMotion())}
      ${check('blood', 'Show blood', settings.blood)}
      ${check('captions', 'Conductor’s announcements', settings.captions)}
      ${check('confirm3d', 'Ask twice when I pick a person in the scene', settings.confirm3d)}
      ${check('chat', 'Chat with other players', settings.chat)}
      ${check('assist', 'Show the odds of the next shell', settings.assist)}
      <button type="button" class="primary" data-cmd="close" data-focus>Done</button>`, { onClose: back || hide, focus: 'input' });
    sheet.querySelector('select').value = settings.quality;
  }

  /** Pick how the train looks. The choice is applied behind the open list, so it can be seen at once. */
  function themes(back) {
    const now = Object.hasOwn(THEMES, settings.look) ? settings.look : 'random';
    const list = { random: { name: 'Random', blurb: 'A different one for every game. Press again to change it now.' }, ...THEMES };
    open('themes', `
      <h2 id="dlg-title">Themes</h2>
      <p class="small">Changes the look and sound of the train, for you only. The rules stay the same.</p>
      <div class="themes" role="radiogroup" aria-labelledby="dlg-title">${Object.entries(list).map(([id, t]) => `
        <button type="button" role="radio" aria-checked="${id === now}" data-look="${id}" ${id === now ? 'data-focus' : ''}><i class="look"></i><span><b>${t.name}</b><small>${t.blurb}</small></span></button>`).join('')}
      </div>
      <button type="button" class="primary" data-cmd="close">Done</button>`, { onClose: back || hide });
    const looks = [...sheet.querySelectorAll('[data-look]')];
    const choose = (b) => {
      if (b.getAttribute('aria-checked') === 'true' && b.dataset.look !== 'random') return;
      on.gesture();
      on.click();
      for (const x of looks) x.setAttribute('aria-checked', String(x === b));
      on.setting('look', b.dataset.look);
    };
    looks.forEach((b, i) => {
      b.addEventListener('click', () => choose(b));
      b.addEventListener('keydown', (e) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        looks[(i + step + looks.length) % looks.length].focus();
      });
    });
  }

  function pause(online, mode) {
    open('pause', `
      <p class="stamp-label">${online ? 'The train keeps moving' : 'Paused'}</p>
      <h2 id="dlg-title">${online ? 'Table menu' : 'Menu'}</h2>
      ${online ? `<p class="small">${mode === 'last' ? (on.ai() ? 'If you leave, an AI passenger takes your seat.' : 'If you leave, you are out.') : 'Leaving ends the room for both of you.'}</p>` : ''}
      <div class="stack">
        <button type="button" class="primary" data-cmd="close" data-focus>Return to the table</button>
        <button type="button" data-cmd="rules">How it works</button>
        <div class="pair"><button type="button" data-cmd="themes">Themes</button><button type="button" data-cmd="settings">Settings</button></div>
        <button type="button" data-cmd="quit">${online ? 'Leave the room' : 'Leave the train'}</button>
      </div>`, { onClose: hide });
  }

  /** Turns through story pages. `done` runs after the last page, or when skipped. */
  function story(pages, done, { last = 'Continue', skip = 'Skip story' } = {}) {
    let i = 0;
    const finish = () => { hide(); done(); };
    const show = () => {
      const { label, title: heading, text } = pages[i];
      const end = i === pages.length - 1;
      open('story', `
        <p class="stamp-label">${esc(label)}</p>
        <h2 id="dlg-title">${esc(heading)}</h2>
        <div class="tale" aria-live="polite">${text.map((t) => `<p>${esc(t)}</p>`).join('')}</div>
        <div class="stack">
          <button type="button" class="primary" data-turn="1" data-focus>${esc(end ? last : 'Next')}</button>
          ${pages.length > 1 ? `<div class="pair"><button type="button" data-turn="-1" ${i ? '' : 'disabled'}>Back</button><button type="button" data-turn="0">${esc(skip)}</button></div>` : ''}
        </div>`, { onClose: finish });
      for (const b of sheet.querySelectorAll('[data-turn]')) {
        b.addEventListener('click', () => {
          on.gesture();
          on.click();
          const step = Number(b.dataset.turn);
          if (!step || i + step >= pages.length) return finish();
          i = Math.max(0, i + step);
          show();
        });
      }
    };
    show();
  }

  /** Everything this player has uncovered, to read again. */
  function archive() {
    const pages = [...PROLOGUE, ...CHAPTERS.slice(0, settings.chapters)];
    if (settings.endRed) pages.push(EPILOGUES.red);
    if (settings.endDoor) pages.push(EPILOGUES.door);
    if (settings.chapters < CHAPTERS.length) {
      pages.push({ label: 'Not yet travelled', title: 'The rest is snow', text: ['Clear the next section against the Conductor to learn more.'] });
    } else if (!settings.endRed || !settings.endDoor) {
      pages.push({ label: 'Not yet travelled', title: 'The other answer', text: ['You asked the train for one thing. It would have listened to another.'] });
    }
    story(pages, alone, { last: 'Close', skip: 'Close' });
  }

  function choice({ label, title: heading, text }, choices, chosen) {
    open('story', `
      <p class="stamp-label">${esc(label)}</p>
      <h2 id="dlg-title">${esc(heading)}</h2>
      <div class="tale">${text.map((t) => `<p>${esc(t)}</p>`).join('')}</div>
      <div class="stack">${choices.map((c, n) => `<button type="button" class="primary ${n ? 'iron' : ''}" data-choice="${c.id}" ${n ? '' : 'data-focus'}>${esc(c.label)} <small>${esc(c.note)}</small></button>`).join('')}</div>`);
    for (const b of sheet.querySelectorAll('[data-choice]')) {
      b.addEventListener('click', () => { on.gesture(); on.click(); hide(); chosen(b.dataset.choice); });
    }
  }

  function ending({ heading, body, tale, quote, standings, cmd, go, stamps = [] }) {
    open('ending', `
      ${tale ? `<p class="stamp-label">${esc(tale.label)}</p>` : ''}
      <h2 id="dlg-title">${esc(heading)}</h2>
      ${body ? `<p>${esc(body)}</p>` : ''}
      ${tale ? `<div class="tale">${tale.text.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
      ${standings ? `<ol class="standings" aria-label="Final standings">${standings.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
      ${quote ? `<p class="quote">${esc(quote)}</p>` : ''}
      ${stamps.map((id) => `<p class="earned"><b>New stamp: ${STAMPS[id][0]}</b> ${STAMPS[id][1]}</p>`).join('')}
      <p class="small" data-rematch role="status"></p>
      <div class="stack">
        ${cmd ? `<button type="button" class="primary" data-cmd="${cmd}" data-focus>${esc(go)}</button>` : ''}
        <button type="button" data-cmd="quit" ${cmd ? '' : 'data-focus'}>Back to the title</button>
      </div>
      ${on.online() && settings.chat ? '<div data-chat></div>' : ''}`);
  }

  /** Online rematch: who has asked so far, or why it can no longer happen. */
  function rematchState(text, gone = false) {
    const box = sheet.querySelector('[data-rematch]');
    if (box) box.textContent = text;
    if (gone) sheet.querySelector('[data-cmd="rematch"]')?.remove();
  }

  function message(heading, body) {
    open('message', `<h2 id="dlg-title">${esc(heading)}</h2><p>${esc(body)}</p>
      <button type="button" class="primary" data-cmd="quit" data-focus>Back to the title</button>`);
  }

  sheet.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cmd]');
    if (!b) return;
    on.gesture();
    on.click();
    const cmd = b.dataset.cmd;
    const from = dialog?.name;
    const back = from === 'title' ? title : from === 'pause' ? () => pause(on.online(), on.mode()) : hide;
    if (cmd === 'rules') rules(back);
    else if (cmd === 'settings') settingsPanel(back);
    else if (cmd === 'themes') themes(back);
    else if (cmd === 'story') archive();
    else if (cmd === 'record') recordPage();
    else if (cmd === 'close') dismiss();
    else if (cmd === 'solo') { hide(); on.solo(); }
    else if (cmd === 'coop' || cmd === 'duel') lobby(cmd);
    else if (cmd === 'friends') friends();
    else if (cmd === 'join') lobby('last');
    else if (cmd === 'alone') alone();
    else if (cmd === 'lastsolo') { hide(); on.lastSolo(); }
    else if (cmd === 'begin') on.begin();
    else if (cmd === 'listing') on.listing(b.dataset.open === 'true');
    else if (cmd === 'rematch') {
      if (on.online()) { b.setAttribute('aria-disabled', 'true'); b.textContent = 'Rematch asked'; on.rematch(); }
      else { hide(); on.rematch(); }
    }
    else if (cmd === 'quit') on.quit();
    else if (cmd === 'next' || cmd === 'retry' || cmd === 'again') { hide(); on[cmd](); }
  });
  sheet.addEventListener('input', (ev) => {
    const input = ev.target.closest('[data-set]');
    if (!input) return;
    const value = input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
    on.setting(input.dataset.set, value);
  });
  veil.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Tab') return;
    const list = [...sheet.querySelectorAll('button, input, select, textarea, summary, [tabindex="0"]')].filter((x) => x.checkVisibility?.() ?? !x.hidden);
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const next = ev.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i === list.length - 1 ? 0 : i + 1);
    ev.preventDefault();
    list[next].focus();
  });

  return {
    title, resume, invited, rematchState, lobby, lobbyRooms, lobbyError, lobbyBusy, waiting, rules, settings: settingsPanel, themes, pause, ending, story, choice, message, contentNote, hide, dismiss,
    get name() { return dialog?.name ?? null; },
  };
}
