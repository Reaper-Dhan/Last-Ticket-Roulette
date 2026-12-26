// Everything that opens over the table: notice, title, lobby, rules, settings, pause, endings.
import { MARK } from './marks.js';
import { ICON } from './icons.js';
import { PROLOGUE, CHAPTERS, EPILOGUES, PREMISE } from './story.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MODE_TITLE = { coop: 'Co-op: two against the Conductor', duel: 'Duel: one against the other', last: '4 players · last one alive wins' };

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
      <p class="tagline">One 12-gauge. Twelve shells. Four passengers, and one ticket home.</p>
      <div class="stack">
        <button type="button" class="primary" data-cmd="last" data-focus>Last Ticket <small>4 players, one shotgun, last one alive wins</small></button>
        <button type="button" class="primary iron" data-cmd="solo">Solo story <small>you against the Conductor</small></button>
        <div class="pair"><button type="button" class="primary iron" data-cmd="coop">Co-op <small>with a friend, against him</small></button>
        <button type="button" class="primary iron" data-cmd="duel">Duel <small>against a friend</small></button></div>
        <div class="pair"><button type="button" data-cmd="rules">How it works</button><button type="button" data-cmd="settings">Settings</button></div>
        ${settings.prologue ? '<button type="button" data-cmd="story">The story so far</button>' : ''}
      </div>
      ${settings.best ? `<p class="small">Best journey so far: ${settings.best} of 3 parts.</p>` : ''}`);
  }

  function lastMenu() {
    on.hideHud();
    open('lastmenu', `
      <p class="stamp-label">${MODE_TITLE.last}</p>
      <h2 id="dlg-title">Last Ticket</h2>
      <p class="premise">${PREMISE.last}</p>
      <div class="stack">
        <button type="button" class="primary" data-cmd="lastsolo" data-focus>Play now <small>against three AI passengers</small></button>
        <button type="button" class="primary iron" data-cmd="lastroom">Open or join a room <small>two to four people</small></button>
        <button type="button" data-cmd="quit">Back</button>
      </div>`, { onClose: () => on.quit() });
  }

  function lobby(mode) {
    on.hideHud();
    open('lobby', `
      <p class="stamp-label">${MODE_TITLE[mode]}</p>
      <h2 id="dlg-title">Reserve a compartment</h2>
      <p class="premise">${PREMISE[mode]}</p>
      <p class="error" role="alert" data-error></p>
      <label class="field">Your name<input type="text" data-name-input maxlength="16" autocomplete="nickname" value="${esc(settings.name)}" placeholder="Passenger"></label>
      <button type="button" class="primary" data-cmd="create" data-focus>Create a room</button>
      <form class="joinrow" data-join>
        <label class="field">Or join with a code<input type="text" data-code maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD"></label>
        <button type="submit" class="primary iron">Join</button>
      </form>
      <p class="small" data-busy aria-live="polite"></p>
      <button type="button" data-cmd="quit">Back</button>`, { onClose: () => on.quit() });
    const name = () => {
      settings.name = sheet.querySelector('[data-name-input]').value.trim().slice(0, 16);
      on.saved();
      return settings.name || 'Passenger';
    };
    sheet.querySelector('[data-cmd="create"]').addEventListener('click', () => on.create(mode, name()));
    sheet.querySelector('[data-join]').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = sheet.querySelector('[data-code]').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return lobbyError('A room code is four letters.');
      on.join(code, name());
    });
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

  function waiting({ code, mode, players, host, seat }) {
    on.hideHud();
    const four = mode === 'last';
    const slots = four ? ['p1', 'p2', 'p3', 'p4'] : players.map((p) => p.seat);
    const row = (id, n) => {
      const p = players.find((x) => x.seat === id);
      const text = p ? `${p.name}${p.seat === seat ? ' (you)' : ''}${p.bot ? ' · AI' : p.connected ? ' · aboard' : ' · reconnecting'}` : 'Empty seat';
      return `<li class="${p ? '' : 'free'}">${four ? `Seat ${n + 1}: ` : ''}${esc(text)}</li>`;
    };
    const humans = players.filter((p) => !p.bot).length;
    const hosting = four && seat === (host ?? 'p1');
    const again = dialog?.name === 'waiting';
    const held = again ? document.activeElement?.dataset?.cmd : null;
    open('waiting', `
      <p class="stamp-label">${MODE_TITLE[mode]}</p>
      <h2 id="dlg-title">Your compartment</h2>
      <p class="code" aria-label="Room code ${[...code].join(' ')}">${[...code].map((c) => `<span aria-hidden="true">${esc(c)}</span>`).join('')}</p>
      <button type="button" class="primary iron" data-cmd="copy" data-focus>Copy code</button>
      <p class="error" role="alert" data-error></p>
      <ul class="roster" aria-live="polite">${slots.map(row).join('')}</ul>
      ${hosting && humans >= 2 && humans < 4 ? `<button type="button" class="primary" data-cmd="begin">Start with ${humans}, fill the rest</button>` : ''}
      <p data-busy aria-live="polite">${!four ? `Waiting for your ${mode === 'duel' ? 'rival' : 'partner'} to join…`
    : humans < 2 ? 'Waiting for at least one more passenger…' : hosting ? 'Start now, or wait: the game begins when all four seats are taken.' : 'Waiting for the host to start…'}</p>
      <button type="button" data-cmd="quit">Leave the room</button>`, { onClose: () => on.quit(), focus: held ? `[data-cmd="${held}"]` : undefined });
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
        <li><p>The shotgun is loaded with some ${MARK.live} <b>live</b> and some ${MARK.blank} <b>blank</b> shells. You know how many of each, but not the order.</p></li>
        <li><p>On your turn, <b>shoot someone</b>: pick the plate by their head. Live takes a life. Then the turn passes.</p></li>
        <li><p>Or <b>shoot yourself</b>. If it is blank you earn a coin and go again. If it is live, you lose a life.</p></li>
        <li><p>Spend coins in the <b>shop</b>, and use your items <b>before</b> you shoot. Last one alive wins.</p></li>
      </ol>
      <p class="advice">More live shells than blanks? Shoot someone else. More blanks? Shoot yourself.</p>
      <ul class="items" aria-label="Items">${list}</ul>
      <details><summary>The finer points</summary><ul>
        <li><b>Heat:</b> every third blank makes live shells take 1 more life, up to 3. A live shot cools the barrel.</li>
        <li><b>Coins:</b> a blank aimed at someone else pays <i>them</i> 1 coin. Everyone gets 1 whenever the shop is restocked: at each load, and after six shells.</li>
        <li><b>Items:</b> you can hold four.</li>
        <li><b>Solo and co-op:</b> three parts, with 3, 4, then 5 lives. Lose one and you can run it again.</li>
        <li><b>Co-op:</b> you can hand items to your partner, and you can shoot them. Don’t.</li>
        <li><b>Duel:</b> best of three.</li>
        <li><b>Last Ticket:</b> four players, 4 lives each, one round. Turns go clockwise.</li>
        <li><b>Keys:</b> S yourself, D F G the others, 1–4 buy, Q W E R use, Z X C V emotes, H this page, Esc menu.</li>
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

  function pause(online, mode) {
    open('pause', `
      <p class="stamp-label">${online ? 'The train keeps moving' : 'Paused'}</p>
      <h2 id="dlg-title">${online ? 'Table menu' : 'Menu'}</h2>
      ${online ? `<p class="small">${mode === 'last' ? 'If you leave, an AI passenger takes your seat.' : 'Leaving ends the room for both of you.'}</p>` : ''}
      <div class="stack">
        <button type="button" class="primary" data-cmd="close" data-focus>Return to the table</button>
        <button type="button" data-cmd="rules">How it works</button>
        <button type="button" data-cmd="settings">Settings</button>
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
    else if (cmd === 'story') archive();
    else if (cmd === 'close') dismiss();
    else if (cmd === 'solo') { hide(); on.solo(); }
    else if (cmd === 'coop' || cmd === 'duel') lobby(cmd);
    else if (cmd === 'last') lastMenu();
    else if (cmd === 'lastroom') lobby('last');
    else if (cmd === 'lastsolo') { hide(); on.lastSolo(); }
    else if (cmd === 'begin') on.begin();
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
    title, lastMenu, rematchState, lobby, lobbyError, lobbyBusy, waiting, rules, settings: settingsPanel, pause, ending, story, choice, message, contentNote, hide, dismiss,
    get name() { return dialog?.name ?? null; },
  };
}
