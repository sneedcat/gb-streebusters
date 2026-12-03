import { Desk, type Settings } from './desk';
import { Game, STEP } from './game';
import type { BuildKind, Input, Phase, Point } from './model';
import { Sound } from './sound';
import { Streets } from './view';
import './style.css';
import './bonglandia.css';

const DEFAULT_SETTINGS: Settings = {
  volume: 0.6,
  sensitivity: 1,
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  subtitles: true,
};
const STORAGE = 'streetbusters.v1';
const COMMENDATION_NEIGHBORS = 5;
const BINDINGS: Record<string, BuildKind | undefined> = {
  Digit1: 'planter',
  Digit2: 'barrier',
  Digit3: 'sprinkler',
  Digit4: 'tap',
};
const MOVEMENT: Readonly<Record<string, true | undefined>> = {
  KeyW: true,
  KeyA: true,
  KeyS: true,
  KeyD: true,
  ArrowUp: true,
  ArrowLeft: true,
  ArrowDown: true,
  ArrowRight: true,
};
const LIVE: Readonly<Partial<Record<Phase, true>>> = {
  prep: true,
  combat: true,
  resolution: true,
  upgrade: true,
};

function load<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`${STORAGE}.${key}`);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

function save(key: string, value: Settings | number | boolean) {
  try {
    localStorage.setItem(`${STORAGE}.${key}`, JSON.stringify(value));
  } catch {
    // The shift remains playable when browser storage is disabled.
  }
}

function startStreet(canvas: HTMLCanvasElement, streets: Streets, shortRequested: boolean) {
  const sound = new Sound();
  const preview = new Game();
  const settings = { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) };
  const best = { normal: load('best', 0), short: load('shortBest', 0) };
  let challengeUnlocked = load<boolean>('bonglandiaUnlocked', false);
  let commendation = load('neighborDistinction', 0);
  let game: Game | null = null;
  let paused = false;
  let helper = false;
  let endingRecorded = false;
  let lastShort = false;
  let pointer: Point | null = null;
  let aimAt: Point | null = null;
  let elapsed = 0;
  let previous = performance.now();
  const keys = new Set<string>();
  const input: Input = {
    x: 0,
    z: 0,
    aim: { x: 0.5, z: 4.5 },
    spray: false,
    refill: false,
    burst: false,
    pulse: false,
  };

  function clearInput() {
    keys.clear();
    input.spray = false;
    input.burst = false;
    input.pulse = false;
    elapsed = 0;
    if (game) game.player.spraying = false;
  }

  function focusStreet() {
    canvas.focus({ preventScroll: true });
  }

  function begin(short: boolean) {
    clearInput();
    game = new Game(short);
    aimAt = null;
    pointer = null;
    Object.assign(input.aim, game.player.aim);
    paused = false;
    helper = false;
    lastShort = short;
    endingRecorded = false;
    if (navigator.userActivation?.hasBeenActive) sound.unlock();
    focusStreet();
  }

  function pause() {
    if (!game || !LIVE[game.phase]) return;
    clearInput();
    paused = true;
  }

  function resume() {
    paused = false;
    sound.unlock();
    focusStreet();
  }

  function skip() {
    if (paused || helper) return;
    game?.skip();
    focusStreet();
  }

  function closeHelper() {
    helper = false;
    focusStreet();
  }

  const desk = new Desk(
    {
      start: begin,
      resume,
      pause,
      menu: () => {
        clearInput();
        game = null;
        helper = false;
        paused = false;
      },
      restart: () => begin(lastShort),
      skip,
      select: (kind) => {
        if (!paused && !helper) game?.select(kind);
        focusStreet();
      },
      upgrade: (id) => {
        if (!paused && game?.buyUpgrade(id)) focusStreet();
      },
      settings: (patch) => {
        Object.assign(settings, patch);
        save('settings', settings);
      },
      closeHelper,
    },
    settings,
    COMMENDATION_NEIGHBORS,
  );

  desk.drawProgress(challengeUnlocked, commendation);

  function recordEnding(run: Game) {
    endingRecorded = true;
    const mode = run.short ? 'short' : 'normal';
    const total = run.score.total;
    if (total > best[mode]) {
      best[mode] = total;
      save(run.short ? 'shortBest' : 'best', total);
    }

    if (run.evicted && !challengeUnlocked) {
      challengeUnlocked = true;
      save('bonglandiaUnlocked', challengeUnlocked);
    }
    if (run.evicted && run.helped >= COMMENDATION_NEIGHBORS && run.helped > commendation) {
      commendation = run.helped;
      save('neighborDistinction', commendation);
    }
    desk.drawProgress(challengeUnlocked, commendation);
  }

  function aimPointer(event: PointerEvent) {
    if (event.pointerType === 'touch') return;
    if (pointer === null) pointer = { x: event.clientX, z: event.clientY };
    else {
      pointer.x = event.clientX;
      pointer.z = event.clientY;
    }
    aimAt = streets.aim(pointer.x, pointer.z);
  }

  window.addEventListener('pointermove', aimPointer);
  window.addEventListener('resize', () => {
    if (pointer) aimAt = streets.aim(pointer.x, pointer.z);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (!game || paused || helper || event.pointerType === 'touch') return;
    aimPointer(event);
    focusStreet();
    sound.unlock();
    if (game.phase === 'prep' && event.button === 0 && aimAt) game.place(aimAt);
    if (game.phase !== 'combat') return;
    if (event.button === 0) {
      input.spray = true;
      canvas.setPointerCapture(event.pointerId);
    }
    if (event.button === 2) input.burst = true;
  });
  window.addEventListener('pointerup', (event) => {
    if (event.button === 0) input.spray = false;
  });
  window.addEventListener('pointercancel', clearInput);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('keydown', (event) => {
    if (!game) return;
    if (event.code === 'Escape' && !event.repeat) {
      event.preventDefault();
      if (helper) closeHelper();
      else if (paused) resume();
      else pause();
      return;
    }
    if (paused || helper || event.altKey || event.ctrlKey || event.metaKey) return;
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('button, input, select, textarea, a[href]')
    )
      return;
    const { code } = event;
    sound.unlock();
    if (MOVEMENT[code] || code === 'KeyE' || code === 'Space') {
      event.preventDefault();
      keys.add(code);
    }
    if (event.repeat) return;
    if (game.phase === 'upgrade' && /^Digit[123]$/.test(code)) {
      const choice = game.choices[Number(code.at(-1)) - 1];
      if (choice && game.buyUpgrade(choice)) focusStreet();
      return;
    }
    if (code === 'KeyE' && game.interact()) {
      clearInput();
      helper = true;
    }
    if (code === 'Space' && game.phase === 'combat') input.pulse = true;
    const kind = BINDINGS[code];
    if (kind) game.select(kind);
    if (code === 'Enter' && (game.phase === 'prep' || game.phase === 'resolution')) skip();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !helper) pause();
  });
  window.addEventListener('blur', clearInput);

  function update(now: number) {
    const dt = Math.min(0.1, (now - previous) / 1000);
    previous = now;
    if (game && !paused && !helper) {
      const dx =
        +Boolean(keys.has('KeyD') || keys.has('ArrowRight')) -
        +Boolean(keys.has('KeyA') || keys.has('ArrowLeft'));
      const dz =
        +Boolean(keys.has('KeyS') || keys.has('ArrowDown')) -
        +Boolean(keys.has('KeyW') || keys.has('ArrowUp'));
      input.x = dx;
      input.z = dz;
      input.refill = keys.has('KeyE');
      if (aimAt) {
        const snap = game.phase === 'prep' ? 1 : 1 - Math.exp(-dt * 38 * settings.sensitivity);
        input.aim.x += (aimAt.x - input.aim.x) * snap;
        input.aim.z += (aimAt.z - input.aim.z) * snap;
      }
      elapsed += dt;
      while (elapsed >= STEP) {
        const phase = game.phase;
        game.step(STEP, input);
        input.burst = false;
        input.pulse = false;
        elapsed -= STEP;
        if (phase !== game.phase) clearInput();
      }
    }
    if (game && !endingRecorded && (game.evicted || game.phase === 'defeat')) recordEnding(game);
    desk.draw(game, paused, helper, game?.short ? best.short : best.normal);
    streets.draw(game ?? preview, dt, settings.reduced);
    if (game) {
      sound.render(
        game.events,
        !paused && !helper && game.player.spraying,
        game.player.water,
        settings.volume,
        !paused && !helper && Boolean(LIVE[game.phase]),
      );
      game.events.length = 0;
    } else {
      sound.render(preview.events, false, preview.player.water, settings.volume, false);
    }
    requestAnimationFrame(update);
  }

  const touchOnly =
    matchMedia('(any-pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  if (!touchOnly && shortRequested) begin(true);
  requestAnimationFrame(update);
}

const canvas = document.querySelector<HTMLCanvasElement>('#street');
if (!canvas) throw new Error('Missing street canvas');
canvas.tabIndex = -1;
void launch(canvas);

async function launch(street: HTMLCanvasElement): Promise<void> {
  const query = new URLSearchParams(location.search);
  try {
    // Load the separate challenge only when its mode is selected.
    if (query.get('bonglandia') === '1') {
      const { startBonglandia } = await import('./bonglandia');
      startBonglandia(street);
    } else {
      startStreet(street, new Streets(street), query.get('short') === '1');
    }
  } catch (error) {
    const alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    alert.className = 'startup-error';
    alert.textContent =
      'Streetbusters could not open the street. Use a desktop browser with WebGL enabled and reload.';
    document.body.append(alert);
    console.error(error);
  }
}
