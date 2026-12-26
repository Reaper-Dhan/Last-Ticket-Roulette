// Everything that opens over the table: notice, title, lobby, rules, settings, pause, endings.
import { THEMES } from '../themes.js';
import { MAX_LIVES } from '../engine.js';
import { MARK } from './marks.js';
import { ICON } from './icons.js';
import { PROLOGUE, CHAPTERS, EPILOGUES, PREMISE } from './story.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MODE_TITLE = { coop: 'Co-op: two against the Conductor', duel: 'Duel: one against the other', last: '2 to 8 players · last one alive wins' };

export function createScreens(root, { settings, items, on, hud }) {
  const veil = root.querySelector('[data-veil]');
  const sheet = veil.querySelector('.sheet');
  let dialog = null;
  let returnFocus = null;

  function open(name, html, { onClose = null, focus } = {}) {
    on.opening();
    if (!dialog) returnFocus = document.activeElement;
    dialog = { name, onClose };
    sheet.innerHTML = html;
    sheet.dataset.name = name;
    veil.hidden = false;
    veil.dataset.name = name;
    hud.inert = true;
    sheet.scrollTop = 0;
    (sheet.querySelector(focus || '[data-focus]') || sheet.querySelector('button'))?.focus({ preventScroll: true });
    on.changed();
  }
  function hide() {
    if (!dialog) return;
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

  function title() {
    on.hideHud();
    open('title', `
      <h1 id="dlg-title">Hollow Six</h1>
      <p class="tagline">One 12-gauge. Six to twelve shells. Up to eight passengers, and one ticket home.</p>
      <div class="stack">
        <button type="button" class="primary" data-cmd="last" data-focus>Last Ticket <small>2 to 8 players, one shotgun, last one alive wins</small></button>
        <button type="button" class="primary iron" data-cmd="solo">Solo story <small>you against the Conductor</small></button>
        <div class="pair"><button type="button" class="primary iron" data-cmd="coop">Co-op <small>with a friend, against him</small></button>
        <button type="button" class="primary iron" data-cmd="duel">Duel <small>against a friend</small></button></div>
        <div class="pair three"><button type="button" data-cmd="themes">Themes</button><button type="button" data-cmd="rules">How it works</button><button type="button" data-cmd="settings">Settings</button></div>
        ${settings.prologue ? '<button type="button" data-cmd="story">The story so far</button>' : ''}
      </div>
      ${settings.best ? `<p class="small">Best journey so far: ${settings.best} of 3 parts.</p>` : ''}`);
  }

  function lastMenu() {
    on.expectCrowd();
    on.hideHud();
    open('lastmenu', `
      <p class="stamp-label">${MODE_TITLE.last}</p>
      <h2 id="dlg-title">Last Ticket</h2>
      <p class="premise">${PREMISE.last}</p>
      <div class="stack">
        <button type="button" class="primary" data-cmd="lastroom" data-focus>Play with people <small>open or join a room, two to eight players</small></button>
        <section class="alone">
          ${stepper('rivals', 'AI passengers', settings.rivals, 1, 7)}
          <button type="button" class="primary iron" data-cmd="lastsolo">Play alone <small>you against the AI passengers</small></button>
        </section>
        <button type="button" data-cmd="quit">Back</button>
      </div>`, { onClose: () => on.quit() });
    step('rivals', (n) => { settings.rivals = n; on.saved(); });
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
    open('lobby', `
      <p class="stamp-label">${MODE_TITLE[mode]}</p>
      <h2 id="dlg-title">Reserve a compartment</h2>
      <p class="premise">${PREMISE[mode]}</p>
      <p class="error" role="alert" data-error></p>
      <label class="field">Your name<input type="text" data-name-input maxlength="16" autocomplete="nickname" value="${esc(settings.name)}" placeholder="Passenger"></label>
      <section class="platform" aria-labelledby="open-rooms">
        <h3 id="open-rooms">Public rooms</h3>
        <ul class="rooms" data-rooms></ul>
        <p class="small" data-norooms role="status">Looking for open rooms…</p>
      </section>
      <div class="pair">
        <button type="button" class="primary" data-create="public" data-focus>New public room <small>listed here, anyone can join</small></button>
        <button type="button" class="primary iron" data-create="private">New private room <small>only people with the code</small></button>
      </div>
      <form class="joinrow" data-join>
        <label class="field">Have a code?<input type="text" data-code maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD"></label>
        <button type="submit" class="primary iron">Join</button>
      </form>
      <p class="small" data-busy aria-live="polite"></p>
      <button type="button" data-cmd="quit">Back</button>`, { onClose: () => on.quit() });
    const name = () => {
      settings.name = sheet.querySelector('[data-name-input]').value.trim().slice(0, 16);
      on.saved();
      return settings.name || 'Passenger';
    };
    for (const b of sheet.querySelectorAll('[data-create]')) {
      b.addEventListener('click', () => {
        on.gesture();
        on.click();
        on.create(mode, name(), b.dataset.create === 'public');
      });
    }
    sheet.querySelector('[data-rooms]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-room]');
      if (!b) return;
      on.gesture();
      on.click();
      on.join(b.dataset.room, name());
    });
    sheet.querySelector('[data-join]').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = sheet.querySelector('[data-code]').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return lobbyError('A room code is four letters.');
      on.join(code, name());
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

  function waiting({ code, mode, players, host, seat, max, ai = 0, public: listed, lives }) {
    on.hideHud();
    const last = mode === 'last';
    const humans = players.length;
    const people = (n) => `${n} ${n === 1 ? 'player' : 'players'}`;
    const bots = (n) => `${n} AI ${n === 1 ? 'passenger' : 'passengers'}`;
    const free = max - humans - ai;
    const roster = [
      ...players.map((p) => `<li>${esc(p.name)}${p.seat === seat ? ' (you)' : ''}<small>${p.connected ? '' : 'reconnecting'}</small></li>`),
      ...Array.from({ length: ai }, () => '<li class="free">AI passenger</li>'),
      ...(last && free ? [`<li class="free">${free} ${free === 1 ? 'seat' : 'seats'} free</li>`] : []),
    ].join('');
    const mine = seat === (host ?? 'p1');
    const hosting = last && mine;
    const again = dialog?.name === 'waiting';
    const active = again ? document.activeElement?.dataset : null;
    const held = active?.cmd ? `[data-cmd="${active.cmd}"]` : active?.by ? `[data-step="${document.activeElement.parentElement.dataset.step}"] [data-by="${active.by}"]` : undefined;
    open('waiting', `
      <p class="stamp-label">${MODE_TITLE[mode]}</p>
      <h2 id="dlg-title">Your compartment</h2>
      <p class="code" aria-label="Room code ${[...code].join(' ')}">${[...code].map((c) => `<span aria-hidden="true">${esc(c)}</span>`).join('')}</p>
      <button type="button" class="primary iron" data-cmd="copy" data-focus>Copy code</button>
      <p class="error" role="alert" data-error></p>
      <div class="row access"><p><b>${listed ? 'Public room' : 'Private room'}</b> <small>${listed ? 'On the list. Anyone can join.' : 'Only people with the code can join.'}</small></p>
        ${mine ? `<button type="button" data-cmd="listing" data-open="${!listed}">${listed ? 'Make it private' : 'Make it public'}</button>` : ''}</div>
      <ul class="roster ${last ? 'two' : ''}" aria-live="polite">${roster}</ul>
      ${hosting ? stepper('ai', 'AI passengers', ai, 0, max - humans) : ''}
      ${!last || listed || !lives ? '' : hosting ? stepper('lives', 'Lives each', lives, 1, MAX_LIVES) : `<p class="small">${lives} ${lives === 1 ? 'life' : 'lives'} each. The host can change it.</p>`}
      ${last ? `<p class="small">${ai ? 'If someone leaves, an AI passenger takes their seat.' : 'No AI at this table. Anyone who leaves is out.'}</p>` : ''}
      ${hosting && humans >= 2 ? `<button type="button" class="primary" data-cmd="begin">Start with ${people(humans)}${ai ? ` and ${bots(ai)}` : ''}</button>` : ''}
      <p data-busy aria-live="polite">${!last ? `Waiting for your ${mode === 'duel' ? 'rival' : 'partner'} to join…`
    : humans < 2 ? 'Waiting for at least one more passenger…' : hosting ? 'Start now, or wait for more. With eight players it starts by itself.' : 'Waiting for the host to start…'}</p>
      <button type="button" data-cmd="quit">Leave the room</button>`, { onClose: () => on.quit(), focus: held });
    step('ai', on.fill);
    step('lives', on.lives);
    const copy = sheet.querySelector('[data-cmd="copy"]');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code);
        copy.textContent = 'Copied';
      } catch {
        copy.textContent = `Copy by hand: ${code}`;
      }
    });
  }

  function rules(back) {
    const list = Object.values(items).map((c) => `<li>${ICON[c.id] ?? '<i></i>'}<b>${c.name}</b><span>${ICON.coin} ${c.cost}</span><p>${c.blurb}</p></li>`).join('');
    open('rules', `
      <h2 id="dlg-title">How it works</h2>
      <ol class="steps">
        <li><p>The shotgun is loaded with 6 to 12 shells, some ${MARK.live} <b>live</b> and some ${MARK.blank} <b>blank</b>. You know how many of each, but not the order.</p></li>
        <li><p>On your turn, <b>shoot someone</b>: pick the plate by their head. Live takes a life. Then the turn passes.</p></li>
        <li><p>Or <b>shoot yourself</b>. If it is blank you earn a coin and go again. If it is live, you lose a life.</p></li>
        <li><p>Spend coins in the <b>shop</b>, and use your items <b>before</b> you shoot. Last one alive wins.</p></li>
      </ol>
      <p class="advice">More live shells than blanks? Shoot someone else. More blanks? Shoot yourself.</p>
      <ul class="items" aria-label="Items">${list}</ul>
      <details><summary>The finer points</summary><ul>
        <li><b>Heat:</b> every third blank makes live shells take 1 more life, up to 3. A live shot cools the barrel.</li>
        <li><b>Coins:</b> a blank aimed at someone else pays <i>them</i> 1 coin. Everyone gets 1 whenever the shop is restocked: at each load, and again halfway through it.</li>
        <li><b>Items:</b> you can hold four.</li>
        <li><b>Solo and co-op:</b> three parts, with 3, 4, then 5 lives. Lose one and you can run it again.</li>
        <li><b>Co-op:</b> you can hand items to your partner, and you can shoot them. Don’t.</li>
        <li><b>Duel:</b> best of three.</li>
        <li><b>Last Ticket:</b> two to eight players, one round. 4 lives each, or 3 with five or more; the host of a private room can change that. Turns go clockwise. AI passengers only come along if the host asks for them.</li>
        <li><b>Keys:</b> S yourself, the key on their plate for anyone else, 1–4 buy, Q W E R use, Z X C V emotes, H this page, Esc menu.</li>
      </ul></details>
      <button type="button" class="primary" data-cmd="close" data-focus>Close</button>`, { onClose: back || hide });
  }

  function settingsPanel(back) {
    const range = (k, label) => `<label class="row">${label}<input type="range" min="0" max="1" step="0.05" data-set="${k}" value="${settings[k]}"></label>`;
    const check = (k, label, value) => `<label class="row"><span>${label}</span><input type="checkbox" data-set="${k}" ${value ? 'checked' : ''}></label>`;
    open('settings', `
      <h2 id="dlg-title">Settings</h2>
      ${range('master', 'Overall volume')}${range('music', 'Music')}${range('sfx', 'Sounds')}
      ${check('mute', 'Mute everything', settings.mute)}
      <label class="row">Quality<select data-set="quality"><option value="high">High</option><option value="low">Low</option></select></label>
      ${check('reducedMotion', 'Reduce flashes and motion', on.reducedMotion())}
      ${check('blood', 'Show blood', settings.blood)}
      ${check('captions', 'Conductor’s announcements', settings.captions)}
      ${check('confirm3d', 'Ask twice when I pick a person in the scene', settings.confirm3d)}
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
    story(pages, title, { last: 'Close', skip: 'Close' });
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

  function ending({ heading, body, tale, quote, standings, cmd, go }) {
    open('ending', `
      ${tale ? `<p class="stamp-label">${esc(tale.label)}</p>` : ''}
      <h2 id="dlg-title">${esc(heading)}</h2>
      ${body ? `<p>${esc(body)}</p>` : ''}
      ${tale ? `<div class="tale">${tale.text.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
      ${standings ? `<ol class="standings" aria-label="Final standings">${standings.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
      ${quote ? `<p class="quote">${esc(quote)}</p>` : ''}
      <p class="small" data-rematch role="status"></p>
      <div class="stack">
        ${cmd ? `<button type="button" class="primary" data-cmd="${cmd}" data-focus>${esc(go)}</button>` : ''}
        <button type="button" data-cmd="quit" ${cmd ? '' : 'data-focus'}>Back to the title</button>
      </div>`);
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
    else if (cmd === 'close') dismiss();
    else if (cmd === 'solo') { hide(); on.solo(); }
    else if (cmd === 'coop' || cmd === 'duel') lobby(cmd);
    else if (cmd === 'last') lastMenu();
    else if (cmd === 'lastroom') lobby('last');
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
    const list = [...sheet.querySelectorAll('button, input, select, summary, [tabindex="0"]')];
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const next = ev.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i === list.length - 1 ? 0 : i + 1);
    ev.preventDefault();
    list[next].focus();
  });

  return {
    title, lastMenu, rematchState, lobby, lobbyRooms, lobbyError, lobbyBusy, waiting, rules, settings: settingsPanel, themes, pause, ending, story, choice, message, contentNote, hide, dismiss,
    get name() { return dialog?.name ?? null; },
  };
}
