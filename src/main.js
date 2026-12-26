import { THEMES, themeOf, anotherTheme } from './themes.js';
import { PROLOGUE, CHAPTERS, CHOICES, EPILOGUES, DEFEATS, DUEL_END, LAST_END } from './ui/story.js';
import { createUI } from './ui/index.js';
import { DREAD, EMOTES, emoteOf } from './ui/emotes.js';
import { load, save, prefersReducedMotion } from './ui/store.js';
import { itemTable } from './ui/items.js';
import { result, stamp, watch } from './ui/record.js';
import { createLocalSession, createNetSession, hasSavedSeat } from './ui/session.js';
import * as engine from './engine.js';
import * as ai from './ai.js';
import * as netModule from './net.js';

// The big parts come by themselves, so that the menu does not wait for them. One that is missing or broken
// does not take the page down.
const optional = (path, module) => module.catch((err) => {
  console.warn(`Could not load ${path}`, err);
  return undefined;
});
const sceneComing = optional('the scene', import('./scene/index.js'));
const audioComing = optional('the sound', import('./audio/index.js'));

const params = new URLSearchParams(location.search);
const fast = params.has('fast');
const speed = fast ? 0.1 : 1;
const seedParam = params.has('seed') ? Number(params.get('seed')) : null;

const settings = load();
const reducedMotion = () => settings.reducedMotion ?? prefersReducedMotion();

// Never let one broken or silent module stall the turn loop.
async function safe(fn, limit = 4000) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((r) => { timer = setTimeout(r, limit); })]);
  } catch (err) {
    console.warn(err);
  } finally {
    clearTimeout(timer);
  }
}
const attempt = (fn) => {
  try { return fn(); } catch (err) { console.warn(err); return undefined; }
};

function hasWebGL() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

async function boot() {
  const root = document.getElementById('ui');
  let canvas = document.getElementById('stage');

  let session = null;
  let scene = null;
  let audio = null;
  let epoch = 0; // bumps whenever the current table is abandoned
  let queue = [];
  let running = false;
  let legal = null;
  let paused = false;
  let resume = [];
  let guided = false;
  let endPending = false;
  let sceneSeats = null;
  let gone = ''; // why the room closed after the last shot
  let earned = []; // stamps to announce at the next ending
  let onShot = null; // waiting for the trigger to be pulled

  const sfx = (name, opts) => attempt(() => audio?.play(name, opts));
  const applyVolume = () => {
    attempt(() => audio?.setVolume({ master: settings.master, music: settings.music, sfx: settings.sfx }));
    attempt(() => audio?.mute(settings.mute));
  };
  const applyMotion = () => {
    document.documentElement.classList.toggle('reduced', reducedMotion());
    attempt(() => scene?.setReducedMotion(reducedMotion()));
    attempt(() => scene?.setBlood(settings.blood));
  };
  // the theme on show: the one picked, or with 'random' a different one for every game
  let theme = null, themePlayed = false;
  const applyTheme = () => {
    theme = Object.hasOwn(THEMES, settings.look) ? settings.look : anotherTheme(theme);
    themePlayed = false;
    document.documentElement.dataset.theme = theme; // the menus' colours: see style.css
    attempt(() => audio?.setWeather(themeOf(theme).weather));
  };
  /** Once a game has been played with a random theme, the next one gets another. */
  const nextTheme = () => {
    if (!themePlayed || Object.hasOwn(THEMES, settings.look)) return;
    applyTheme();
    rebuildScene();
  };
  let sceneMode = 'title';
  const setMode = (mode) => {
    sceneMode = mode;
    attempt(() => scene?.setMode(mode));
    attempt(() => audio?.setMode(mode));
  };

  let unlocked = false;
  function gesture() {
    if (unlocked) return;
    unlocked = true;
    attempt(() => audio?.unlock()?.catch?.((e) => console.warn(e)));
    applyVolume();
    attempt(() => audio?.setMode(sceneMode));
  }

  const ui = createUI(root, {
    items: itemTable(engine.ITEMS),
    rounds: engine.ROUNDS,
    settings,
    speed,
    on: {
      gesture,
      consider: (seat) => turnGun({ plate: seat }),
      armed: (seat) => turnGun({ armed: seat }),
      click: () => sfx('click'),
      reducedMotion,
      online: () => !!session?.online,
      mode: () => session?.mode,
      expect,
      lastSolo: startLast,
      skip: () => session?.skip?.(),
      kick: (seat) => session?.kick?.(seat),
      begin: () => session?.begin?.(),
      rematch: () => advance('rematch'),
      action: (action) => perform(action),
      emote: (id) => sendEmote(id),
      chat(text) {
        if (!session?.online || !session.connected || gone) return false;
        session.chat(text);
        return true;
      },
      another() { quit(); screens.lobby('last'); },
      solo: startSolo,
      again: startSolo,
      browse,
      create: (mode, name, open) => goOnline((s) => s.create(mode, name, open)),
      fill: (n) => session?.fill?.(n),
      lives: (n) => session?.lives?.(n),
      ai: () => session?.ai > 0,
      listing: (open) => session?.listing?.(open),
      join: (code, name) => goOnline((s) => s.join(code, name)),
      next: () => advance('next'),
      retry: () => advance('retry'),
      quit,
      saved: () => save(settings),
      opened() { if (session && !session.online) paused = true; },
      closed() {
        paused = false;
        resume.splice(0).forEach((r) => r());
      },
      changed: () => queueMicrotask(() => { refreshReady(); showEnding(); }),
      skipGuide: endGuide,
      setting(key, value) {
        settings[key] = value;
        save(settings);
        if (['master', 'music', 'sfx', 'mute'].includes(key)) applyVolume();
        if (key === 'reducedMotion' || key === 'blood') applyMotion();
        if (key === 'look') applyTheme();
        if (key === 'quality' || key === 'look') rebuildScene();
        if (key === 'assist') ui.render();
        if (key === 'chat') ui.chatSetting();
        if (key === 'heart') heart({});
      },
    },
  });
  const { screens } = ui;
  /** Tips stop for good after one whole game, or when they are waved away. */
  function endGuide() {
    if (!guided) return;
    guided = false;
    settings.guided = true;
    save(settings);
    ui.setGuiding(false);
  }
  /** A table for `n` may be next: fetch the people who would sit at it. */
  function expect(mode, n) {
    expected = [mode, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].slice(0, n)];
    attempt(() => scene?.expect(...expected));
  }
  let expected = null;

  const failed = (heading, body) => {
    ui.show(false);
    screens.message(heading, body);
  };
  const noWebGL = () => failed(
    'The dining car is dark',
    'This game needs WebGL 2 to draw its 3D table. Turn on hardware acceleration or try a current version of Firefox, Chrome, Edge or Safari.',
  );
  if (!hasWebGL()) return noWebGL();

  applyTheme();
  audioComing.then((audioModule) => {
    audio = attempt(() => audioModule?.createAudio()) ?? null;
    attempt(() => audio?.setWeather(themeOf(theme).weather));
    heart({});
    if (!unlocked) return;
    unlocked = false; // the first touch came before there was anything to hear
    gesture();
  });

  // ---------- scene ----------
  const look = () => `${settings.quality} ${theme}`;
  let built = null; // the look the present scene was built with
  async function buildScene(from = null) {
    const sceneModule = await sceneComing;
    if (!sceneModule) throw new Error('scene module unavailable');
    const wanted = look(); // the choice may change again while this one is being built
    scene = await sceneModule.createScene(canvas, {
      onPick: pick,
      onHover: hover,
      onFrame: (points, busy) => ui.anchor(points, busy),
      // the scene times its own sounds: a shot is heard on the exact flash or click
      onCue: (name, opts) => {
        attempt(() => audio?.play(name, opts));
        if (name === 'aim') { heart({ danger: threat(opts) }); if (opts.by !== opts.target) dread(opts.target); ui.plead(session?.seat === opts.target && opts.by !== opts.target); }
        if (name === 'fire') { heart({ danger: 0 }); ui.plead(false); onShot?.(); }
      },
      quality: settings.quality,
      theme,
      from,
    });
    built = wanted;
    applyMotion();
    if (from) return;
    canvas.addEventListener('webglcontextlost', ({ target }) => {
      if (target !== canvas || !scene || building) return; // one we threw away ourselves
      console.warn('The graphics context was lost; building the scene again.');
      if (++losses > 1) settings.quality = 'low'; // too much for this device
      ui.net('The graphics stopped. Bringing them back…');
      built = '';
      setTimeout(() => rebuildScene()?.then(() => ui.net('')), 600);
    });
  }
  let losses = 0;
  let building = null;
  /** Swap the scene for one with the present look. One at a time: a choice made meanwhile is built next. */
  function rebuildScene() {
    if (!building && built === look()) return;
    building ??= (async () => {
      try {
        while (built !== look()) {
          await new Promise((r) => setTimeout(r, 40)); // let the menu show the choice first
          const old = scene;
          scene = null;
          if (old && built.split(' ')[0] === settings.quality) { await buildScene(old); continue; }
          if (built !== null) {
            attempt(() => old?.dispose());
            const fresh = canvas.cloneNode(false);
            canvas.replaceWith(fresh);
            canvas = fresh;
          }
          await buildScene();
        }
        if (expected && !session) attempt(() => scene.expect(...expected));
        if (sceneSeats) attempt(() => scene.setSeats(sceneSeats));
        if (session && ui.view) attempt(() => scene.sync(ui.view));
        setMode(sceneMode);
        refreshReady();
      } catch (err) {
        console.warn(err);
        noWebGL();
      } finally {
        building = null;
      }
    })();
    return building;
  }
  rebuildScene(); // the menu is up meanwhile, and whoever is quick waits at the table

  // ---------- turn loop ----------
  const canAct = () => !!session && !running && !screens.name && !(session.online && (!session.connected || session.pending))
    && ui.view?.phase === 'play' && ui.view.turn === session.seat;

  function refreshReady() {
    const ready = canAct();
    ui.setReady(ready);
    attempt(() => scene?.setInteractive(ready));
    turnGun({});
  }

  // Before a shot the gun can be turned toward anybody. The one it points at is frightened, and online everybody sees it.
  const over = { armed: null, plate: null, figure: null }; // where you have it from
  let toward = null; // whom you turn it toward,
  let told = null; // what the others know of that,
  let toldAt = 0, tellTimer = 0;
  let theirs = null; // and whom somebody else does: { by, seat }
  function turnGun(change) {
    Object.assign(over, change);
    const seat = canAct() ? over.armed ?? over.plate ?? over.figure : null;
    if (seat === toward) return;
    toward = seat;
    attempt(() => scene?.consider(seat));
    clearTimeout(tellTimer);
    if (!session || session.pending || running) return;
    // a pointer only passing over somebody is not pointing at them
    tellTimer = setTimeout(tell, Math.max(180, toldAt + 350 - Date.now()));
  }
  function tell() {
    if (toward && toward !== session?.seat) dread(toward);
    if (!session?.online || !session.connected || told === toward) return;
    told = toward;
    toldAt = Date.now();
    session.point(toward);
  }
  /** Somebody else's gun, once everything before it has been played. */
  function showTheirs() {
    const now = !running && ui.view?.phase === 'play' && theirs?.by === ui.view.turn && ui.view.lives[theirs.seat] > 0 ? theirs : null;
    attempt(() => scene?.point(now?.seat ?? null));
    ui.pointed(now?.by, now?.seat);
    heart({ danger: now && now.by !== session.seat ? 0.7 * threat({ target: now.seat }) : 0 });
    if (now && now.by !== now.seat) dread(now.seat);
  }
  /** An AI passenger with the gun on them has something to say about it, though not every time. */
  const dreaded = {};
  function dread(seat) {
    if (session?.mode !== 'last' || !session.bots?.includes(seat) || Date.now() - (dreaded[seat] ?? 0) < 5000) return;
    dreaded[seat] = Date.now();
    if (Math.random() < 0.75) ui.pop(seat, DREAD[Math.floor(Math.random() * DREAD.length)][0]);
  }

  const gate = async () => {
    while (paused) await new Promise((r) => resume.push(r));
  };

  function tension(view) {
    const values = Object.values(view.lives ?? {}).filter((n) => n > 0);
    const low = values.includes(1) ? 0.6 : values.includes(2) ? 0.35 : 0.1;
    attempt(() => audio?.setTension(Math.min(1, low + ((view.damage ?? 1) - 1) * 0.15 + view.round * 0.1)));
  }

  // the player's own heart: how many lives are left to them, and whether the gun is on them
  let mine = null;
  function heart(change) {
    mine = change && session && (mine || change.lives !== undefined) ? { ...mine, ...change } : null;
    attempt(() => audio?.setHeart(settings.heart ? mine : null));
  }
  /** What everybody can count: the share of live shells left. It must not tell what is really in the chamber. */
  function threat({ target }) {
    if (!session || target !== session.seat) return 0;
    const { liveLeft = 1, blankLeft = 1 } = ui.view ?? {};
    return 0.4 + 0.6 * (liveLeft / Math.max(1, liveLeft + blankLeft));
  }
  function feel(e) {
    const { seat } = session ?? {};
    if (e.type === 'roundStart') heart({ lives: e.lives[seat], max: e.lives[seat], danger: 0 });
    else if (!mine || e.seat !== seat) return;
    else if (e.type === 'hurt') heart({ lives: Math.max(0, mine.lives - e.amount), danger: 0 });
    else if (e.type === 'heal') heart({ lives: Math.min(mine.max, mine.lives + e.amount) });
    else if (e.type === 'out') heart({ lives: 0 });
  }

  async function playEvent(e, view) {
    feel(e);
    const animate = () => safe(() => scene?.play(e, view), fast ? 500 : 4000);
    const words = () => safe(() => ui.play(e, view), 8000);
    if (e.type === 'fire' && scene?.cues) {
      // nothing may say live or blank before the trigger is pulled
      const pulled = new Promise((resolve) => { onShot = resolve; });
      const shown = animate().then(() => onShot?.());
      await pulled;
      onShot = null;
      await Promise.all([shown, words()]);
      return;
    }
    await Promise.all([animate(), safe(() => audio?.play(e.type, e), 1200), words()]);
  }

  /** Both kinds of session feed this. */
  function emit(batch) {
    told = theirs = null; // the table forgets where the gun was turned with every move
    ui.pointed(null);
    queue.push(batch);
    pump();
  }

  async function pump() {
    if (running) return;
    const mine = epoch;
    running = true;
    refreshReady();
    for (;;) {
      while (queue.length) {
        await gate();
        if (queue[0]?.events.some((e) => e.type === 'roundStart' && (e.round === 0 || queue[0].fresh))) { nextTheme(); themePlayed = true; }
        if (building) { // nothing is played to a scene that is about to go
          if (!scene) ui.net('Setting the table…');
          await building;
          if (mine !== epoch) return;
          ui.net('');
        }
        const batch = queue.shift();
        await playBatch(batch, mine);
        if (mine !== epoch) return;
      }
      if (!session?.aiTurn()) break;
      await session.drive(gate);
      if (mine !== epoch) return;
    }
    running = false;
    settle();
  }

  async function playBatch({ events, view, legal: nextLegal, fresh, quick: hurry }, mine) {
    const first = !ui.view;
    earned.push(...watch(settings.record, events, session.seat));
    // a rejoin arrives as a view with nothing to play
    if (first || !events.length) {
      ui.sync(view, nextLegal);
      if (!fresh && !events.length) attempt(() => scene?.sync(view));
    }
    if (events.length) {
      endPending = false;
      if (screens.name === 'ending') { screens.hide(); setMode('play'); }
      // far behind (hidden tab, slow machine): record what happened without animating it
      const quick = hurry || queue.length >= 2 || document.hidden;
      for (const e of events) {
        await gate();
        if (mine !== epoch) return;
        if (quick) await ui.play(e, view, true);
        else await playEvent(e, view);
        if (mine !== epoch) return;
      }
    }
    legal = nextLegal;
    ui.sync(view, nextLegal);
    attempt(() => scene?.sync(view));
    tension(view);
    heart({ lives: view.lives[session.seat], max: view.maxLives[session.seat], danger: 0 });
  }

  function settle() {
    const view = ui.view;
    if (!view) return;
    refreshReady();
    if (view.phase === 'play') {
      ui.contextHint();
      if (theirs) showTheirs();
      return;
    }
    endPending = true;
    showEnding();
  }

  function showEnding() {
    if (!endPending || running || !session || !ui.view || (screens.name && screens.name !== 'pause')) return;
    endPending = false;
    finish(ui.view);
  }

  function finishLast(view) {
    const { seat } = session;
    const won = view.winnerSeat === seat;
    endGuide();
    earned.push(...result(settings.record, { mode: 'last', won, lives: view.lives[seat], maxLives: view.maxLives[seat], seats: view.seats.length }));
    const standings = ui.standings(view.winnerSeat);
    save(settings);
    attempt(() => scene?.setInteractive(false));
    setMode(won ? 'win' : 'lose');
    const { title: heading, ...tale } = won ? LAST_END.won : LAST_END.lost;
    end({ heading, tale, standings, cmd: 'rematch', go: 'Rematch' });
  }

  /** The ending screen, with the stamps earned on the way, and why there is no rematch if the room is gone. */
  function end(what) {
    screens.ending({ ...what, stamps: earned.splice(0) });
    if (gone) screens.rematchState(gone, true);
  }

  function finish(view) {
    if (session.mode === 'last') return finishLast(view);
    const team = session.seat === 'p2' && session.mode === 'duel' ? 'B' : 'A';
    const winner = view.winner ?? (view.phase === 'won' ? 'A' : view.phase === 'lost' ? 'B' : null);
    const won = winner === team;
    const final = view.phase === 'won' || view.phase === 'over';
    const duel = session.mode === 'duel';
    const section = engine.ROUNDS[view.round]?.name ?? '';
    if (!duel) settings.best = Math.max(settings.best, won ? view.round + 1 : view.round);
    if (session.mode === 'solo') settings.run = won ? (final ? 0 : view.round + 1) : view.round; // where the story goes on
    if (final || view.phase === 'lost') {
      earned.push(...result(settings.record, { mode: session.mode, won, lives: view.lives[session.seat], maxLives: view.maxLives[session.seat] }));
    }
    endGuide();
    save(settings);
    attempt(() => scene?.setInteractive(false));
    setMode(final || view.phase === 'lost' ? (won ? 'win' : 'lose') : 'play');

    const score = duel && view.score ? ` Sections ${view.score[team] ?? 0} to ${view.score[team === 'A' ? 'B' : 'A'] ?? 0}.` : '';
    // the story moves on with every section won against the Conductor
    const chapter = !duel && won ? CHAPTERS[view.round] : null;
    if (chapter) {
      settings.chapters = Math.max(settings.chapters, view.round + 1);
      save(settings);
    }
    if (chapter && final) return screens.choice(chapter, CHOICES, epilogue);
    let what;
    if (view.phase === 'roundOver' && chapter) {
      what = { heading: chapter.title, tale: chapter, cmd: 'next', go: 'Next section' };
    } else if (view.phase === 'roundOver') {
      what = {
        heading: duel ? (won ? `${section} is yours` : `${section} goes to your rival`) : `${section} is behind you`,
        body: `The train runs on.${score}`,
        cmd: 'next',
        go: 'Next section',
      };
    } else if (view.phase === 'lost') {
      what = { heading: `Stopped at ${section}`, body: DEFEATS[view.round] ?? DEFEATS[0], cmd: 'retry', go: 'Run this section again' };
    } else if (duel) {
      what = { heading: won ? 'You keep your seat' : 'Your rival keeps their seat', body: `${won ? DUEL_END.won : DUEL_END.lost}${score}`, cmd: 'rematch', go: 'Rematch' };
    } else {
      what = { heading: 'The end of the line', body: 'The Conductor has your seat now.', cmd: session.online ? null : 'again', go: 'Board again' };
    }
    end({ ...what, quote: settings.captions ? ui.caption.replace(/[“”]/g, '') : '' });
  }

  function epilogue(id) {
    settings[id === 'red' ? 'endRed' : 'endDoor'] = true;
    settings.prologue = true;
    if (settings.endRed && settings.endDoor) earned.push(...stamp(settings.record, 'answers'));
    save(settings);
    // red: his lamp finally shows stop. green: nothing has changed for him.
    attempt(() => scene?.setLamp?.(id === 'red' ? 'angry' : 'calm'));
    const { title: heading, ...tale } = EPILOGUES[id];
    end({ heading, tale, cmd: session?.online ? 'rematch' : 'again', go: session?.online ? 'Play again together' : 'Board again' });
  }

  function refuse(reason) {
    sfx('deny');
    ui.notice(reason);
  }

  function perform(action) {
    if (!session || screens.name) return;
    if (ui.skipIntro()) return;
    const view = ui.view;
    if (!view || view.phase !== 'play') return;
    if (session.online && !session.connected) return refuse('Not connected. Reconnecting to the train.');
    if (running || session.pending) return refuse('One moment.');
    if (view.turn !== session.seat) return refuse('It is not your turn.');
    try {
      session.act(action);
      if (session.online) refreshReady();
    } catch (err) {
      refuse(err.message);
    }
  }

  function pick(target) {
    gesture();
    if (!target || !canAct()) return;
    if (ui.skipIntro()) return;
    if (target.kind === 'self') ui.aim(session.seat, 'scene');
    else if (target.kind === 'seat') ui.aim(target.seat, 'scene');
    else if (target.kind === 'rack') ui.buy(target.slot);
    else if (target.kind === 'case') ui.useItem(target.index);
  }
  let lastHover = '';
  function hover(target, point) {
    const key = target ? `${target.kind}:${target.seat ?? target.slot ?? target.index ?? ''}` : '';
    if (key && key !== lastHover) sfx('hover');
    lastHover = key;
    ui.hover(canAct() ? target : null, point);
    turnGun({ figure: target?.kind === 'seat' ? target.seat : target?.kind === 'self' ? session?.seat ?? null : null });
    canvas.style.cursor = target && canAct() ? 'pointer' : '';
  }

  // ---------- tables ----------
  function abandon() {
    epoch++;
    queue = [];
    running = false;
    endPending = false;
    legal = null;
    paused = false;
    resume.splice(0).forEach((r) => r());
    ui.sync(null, null);
    ui.clearFeed();
    ui.chat.clear();
    ui.net('');
    ui.clock(0);
    gone = '';
    earned = [];
    theirs = told = null;
    ui.pointed(null);
    heart(null);
  }

  function seatTable() {
    const { mode, seat, names, online, bots } = session;
    const seats = session.view?.seats;
    ui.setTable({ mode, seat, seats, names, online, bots });
    sceneSeats = { mine: seat, mode, seats, names, bots };
    attempt(() => scene?.setSeats(sceneSeats));
    ui.show(true);
    setMode('play');
  }

  function startSolo() {
    const { name } = engine.ROUNDS[settings.run] ?? {};
    if (settings.run > 0 && name) return screens.resume(name, settings.run + 1, (go) => boardLocal('solo', { round: go ? settings.run : 0 }));
    if (settings.prologue) return boardLocal('solo');
    screens.story(PROLOGUE, () => {
      settings.prologue = true;
      save(settings);
      boardLocal('solo');
    }, { last: 'Sit down' });
  }
  function startLast() { boardLocal('last'); }

  function boardLocal(mode, more = {}) {
    abandon();
    session?.leave();
    const seed = seedParam ?? Math.floor(Math.random() * 2 ** 31);
    try {
      session = createLocalSession({ engine, ai, mode, rivals: settings.rivals, seed, speed, emit, ...more });
      guided = !settings.guided;
      ui.setGuiding(guided);
      seatTable();
      session.start();
    } catch (err) {
      console.warn(err);
      failed('The train is not running', 'The game could not start. Reload the page to try again.');
    }
  }

  const NO_SERVER = 'No game server can be reached. Online play needs the Last Ticket Roulette server (npm start). Solo works without it.';
  let seated = false;
  let everJoined = false;

  function netSession() {
    abandon();
    seated = false;
    everJoined = false;
    let room = null; // the waiting room, until the game starts
    const created = createNetSession({
      net: netModule,
      emit(batch) {
        if (session !== created) return;
        if (!seated) {
          seated = true;
          screens.hide();
          seatTable();
          guided = !settings.guided;
          ui.setGuiding(guided);
        }
        else if (String(batch.view.seats) !== String(sceneSeats?.seats)) seatTable(); // a rematch without those who left
        emit(batch);
        ui.clock(created.clockAt);
      },
      hooks: {
        rooms(mode, list) {
          if (session === created) screens.lobbyRooms(list);
        },
        room(info) {
          if (session !== created) return;
          everJoined = true;
          for (const p of info.players) ui.peer(p.seat, p.connected);
          ui.chat.people(info.players.filter((p) => !p.bot), info.seat);
          if (seated) {
            // a seat can change hands mid-game: an AI passenger sits in
            const bots = created.bots ?? [];
            const before = sceneSeats?.bots ?? [];
            ui.rename(created.names, bots);
            if (String(bots) !== String(before)) {
              for (const seat of bots.filter((s) => !before.includes(s))) ui.notice(`${created.names[seat]} is an AI passenger, and has taken that seat.`);
              ui.net('');
              sceneSeats = { ...sceneSeats, names: created.names, bots };
              attempt(() => scene?.setSeats(sceneSeats));
              if (ui.view) attempt(() => scene?.sync(ui.view));
            }
            return;
          }
          room = info;
          expect(info.mode, info.players.length + (info.ai ?? 0));
          if (info.mode === 'last' || info.players.length < 2 || info.players.some((p) => !p.connected)) screens.waiting(info);
          else screens.lobbyBusy('Boarding…');
        },
        peer(seat, connected) {
          const name = created.names[seat] ?? 'Your partner';
          ui.peer(seat, connected);
          if (!connected && theirs?.by === seat) { theirs = null; showTheirs(); }
          if (!seated) {
            if (room && screens.name === 'waiting') screens.waiting(room = { ...room, players: created.players });
            return;
          }
          ui.notice(connected ? `${name} is back.` : `${name} lost the connection.`);
          const held = created.mode === 'last' ? `Their turn ${created.ai ? 'is played by an AI' : 'is skipped'} after 12 seconds; the seat is theirs for 60.` : 'Their seat is held for 60 seconds.';
          ui.net(connected ? '' : `${name} is reconnecting. ${held}`);
        },
        rematch(ready) {
          if (!ready.length) return;
          const who = ready.map((s) => (s === created.seat ? 'you' : created.names[s] ?? s));
          screens.rematchState(`Asking for a rematch: ${who.join(', ')}.`);
        },
        emote(seat, id) {
          if (session !== created) return;
          ui.pop(seat, id);
          const text = emoteOf(id)?.text;
          if (text) ui.chat.add({ seat, name: created.names[seat] ?? 'Somebody', text, emote: true, shown: true });
        },
        point(by, seat) {
          if (session !== created || !seated) return;
          theirs = seat ? { by, seat } : null;
          if (!running) showTheirs();
        },
        chat(line) { if (session === created) ui.chat.add(line); },
        chats(lines) { if (session === created) ui.chat.load(lines); },
        skip(n, of) { if (session === created) ui.skipAsked(n, of); },
        error(message) {
          if (seated && screens.name === 'ending') screens.rematchState(message, true);
          else if (seated) refuse(message);
          else screens.lobbyError(message);
          refreshReady();
        },
        status(status) {
          if (status === 'open') ui.net('');
          else if (status === 'reconnecting' && everJoined) ui.net('Connection lost. Reconnecting…');
          else if (status === 'reconnecting') screens.lobbyRooms(null);
          refreshReady();
        },
        unreachable() {
          if (session !== created) return;
          session = null;
          // the saved seat stays, so another reload can still take it back
          if (screens.name === 'message') return failed('Your compartment is out of reach', 'The game server did not answer. Reload the page to try for your seat again.');
          screens.lobbyError(NO_SERVER);
          screens.lobbyRooms(null, 'The list of rooms cannot be reached.');
        },
        closed(reason) {
          if (session !== created) return;
          // the other player leaving after the last shot must not wipe the ending
          if (['won', 'over'].includes(created.view?.phase)) {
            gone = reason || 'The room was closed.'; // the last shot may still be playing
            screens.rematchState(gone, true);
            return;
          }
          session = null;
          abandon();
          setMode('title');
          failed('The compartment is closed', reason || 'The room was closed.');
        },
      },
    });
    return created;
  }

  function goOnline(command, busy = 'Contacting the station…') {
    if (!netModule || !/^https?:$/.test(location.protocol)) {
      screens.lobbyRooms(null, 'The list of rooms cannot be reached.');
      return screens.lobbyError(NO_SERVER);
    }
    screens.lobbyError('');
    screens.lobbyBusy(busy);
    if (!session?.online) {
      session?.leave();
      try {
        session = netSession();
      } catch (err) {
        console.warn(err);
        session = null;
        return screens.lobbyError(NO_SERVER);
      }
    }
    command(session);
  }

  /** Keeps the lobby's list of public rooms up to date until a room is joined or the lobby is left. */
  function browse(mode) {
    goOnline((s) => s.browse(mode), '');
  }

  let emoteAt = 0;
  function sendEmote(id) {
    if (!session?.online || Date.now() - emoteAt < 1000) return;
    emoteAt = Date.now();
    session.emote(id);
  }

  function advance(method) {
    if (!session) return;
    setMode('play');
    try {
      session[method]();
    } catch (err) {
      console.warn(err);
      startSolo();
    }
  }

  function quit() {
    abandon();
    session?.leave();
    session = null;
    setMode('title');
    attempt(() => scene?.setInteractive(false));
    screens.title();
    nextTheme();
  }

  // ---------- input ----------
  addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
    gesture();
    const key = ev.key.toLowerCase();
    if (key === 'escape') {
      ev.preventDefault();
      if (screens.name) screens.dismiss();
      else if (!ui.cancel() && session) screens.pause(session.online, session.mode);
      return;
    }
    if (ev.target.matches?.('input, select, textarea')) return;
    if (key === 'h') {
      ev.preventDefault();
      if (screens.name === 'rules') screens.dismiss();
      else if (!screens.name) screens.rules();
      else if (screens.name === 'title') screens.rules(screens.title);
      else if (screens.name === 'pause') screens.rules(() => screens.pause(session?.online, session?.mode));
      return;
    }
    if (screens.name || !session) return;
    const emote = EMOTES.find((e) => e[2].toLowerCase() === key);
    const target = ui.keyTarget(key);
    const slot = ['1', '2', '3', '4'].indexOf(key);
    const index = ['q', 'w', 'e', 'r'].indexOf(key);
    if (key === 't' && session.online) ui.talk(true);
    else if (emote) sendEmote(emote[0]);
    else if (target) ui.aim(target, 'key');
    else if (slot >= 0) ui.buy(slot);
    else if (index >= 0) ui.useItem(index);
    else return;
    ev.preventDefault();
  });
  addEventListener('pointerdown', gesture, { capture: true });
  addEventListener('resize', () => attempt(() => scene?.resize()));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session && !session.online && !screens.name && ui.view?.phase === 'play') screens.pause(false, session.mode);
  });
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', applyMotion);

  applyMotion();
  applyVolume();
  setMode('title');
  if (hasSavedSeat() && netModule && /^https?:$/.test(location.protocol)) {
    // a reload mid-game: take the seat back
    session = netSession();
    screens.title();
    screens.message('Finding your seat', 'Reconnecting to your compartment…');
  } else {
    const code = params.get('room')?.toUpperCase();
    if (code) history.replaceState(null, '', location.pathname); // the invitation is used once
    const begin = () => (/^[A-Z]{4}$/.test(code ?? '') ? screens.invited(code) : screens.title());
    if (settings.noticed) begin();
    else {
      screens.contentNote(() => {
        settings.noticed = true;
        save(settings);
        begin();
      });
    }
  }

  if (params.has('debug')) {
    window.__h6 = {
      get session() { return session; },
      get scene() { return scene; },
      get look() { return building ? null : built; },
      get view() { return ui.view; },
      get legal() { return legal; },
      get heart() { return settings.heart ? mine : null; },
      step: (action) => perform(action),
      get busy() { return running || !!session?.pending; },
    };
  }
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('ui').textContent = 'Something went wrong while setting the table. Please reload.';
});
