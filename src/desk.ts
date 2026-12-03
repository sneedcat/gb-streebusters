import { BUILD, CLANKER, DISTRICTS, POLICY, UPGRADES } from './content';
import type { BuildKind, GameView, Phase, UpgradeId } from './model';

export type Settings = { volume: number; sensitivity: number; reduced: boolean; subtitles: boolean };
export type DeskActions = {
  start: (short: boolean) => void;
  resume: () => void;
  pause: () => void;
  menu: () => void;
  restart: () => void;
  skip: () => void;
  select: (kind: BuildKind) => void;
  upgrade: (id: UpgradeId) => void;
  settings: (patch: Partial<Settings>) => void;
  closeHelper: () => void;
};

type Overlay = 'settings' | 'helper' | 'upgrade' | 'stamp' | 'evacuation' | 'summary';
type Surface = Overlay | 'dispatch' | 'field';

const PHASE: Record<Phase, string> = {
  prep: 'Preparation',
  combat: 'Defense',
  resolution: 'Inspection',
  upgrade: 'Equipment',
  eviction: 'Rezoned',
  defeat: 'Evacuation',
  summary: 'Report',
};
const TOOLS = ['planter', 'barrier', 'sprinkler', 'tap'] as const;
const PLACEMENT = {
  closed: 'Build permits open during prep.',
  choose: 'Select a deployable to place.',
  ready: 'Aim at a tile and click to place.',
  invalid: 'This tile is unavailable.',
  costly: 'Not enough civic points.',
};
const numbers = new Intl.NumberFormat();
const formatNumber = (value: number) => numbers.format(Math.round(value));
const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function text(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

function hide(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}

function label<T = string>(id: string, render: (value: T) => string = String) {
  const node = el(id);
  let previous: T;
  return (value: T) => {
    if (value === previous) return;
    previous = value;
    text(node, render(value));
  };
}

function button(id: string, handler: () => void): void {
  el(id).addEventListener('click', handler);
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function meter(node: HTMLProgressElement, value: number, max: number): void {
  if (node.max !== max) node.max = max;
  if (node.value !== value) node.value = value;
}

function setPressed(node: HTMLButtonElement, pressed: boolean): void {
  const value = pressed ? 'true' : 'false';
  if (node.getAttribute('aria-pressed') !== value) node.setAttribute('aria-pressed', value);
}

function addText(parent: HTMLElement, tag: string, value: string, className = ''): HTMLElement {
  const child = document.createElement(tag);
  if (className) child.className = className;
  child.textContent = value;
  parent.append(child);
  return child;
}

function createButton(parent: HTMLElement, className = ''): HTMLButtonElement {
  const choice = document.createElement('button');
  choice.type = 'button';
  choice.className = className;
  parent.append(choice);
  return choice;
}

type ToolButton = { choice: HTMLButtonElement; kind: BuildKind; cost: number };

function mountTool(
  parent: HTMLElement,
  kind: BuildKind,
  index: number,
  select: DeskActions['select'],
): ToolButton {
  const tool = BUILD[kind];
  const choice = createButton(parent, 'build-button');
  choice.dataset.kind = kind;
  choice.title = `${tool.name} · ${tool.cost} civic points. ${tool.description}`;
  choice.setAttribute('aria-label', `${tool.name}, ${tool.cost} civic points`);
  choice.setAttribute('aria-description', tool.description);
  choice.setAttribute('aria-pressed', 'false');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#${kind}-icon`);
  svg.append(use);
  choice.append(svg);

  const key = String(index + 1);
  choice.setAttribute('aria-keyshortcuts', key);
  addText(choice, 'kbd', key).setAttribute('aria-hidden', 'true');
  addText(choice, 'span', tool.name, 'tool-name');
  addText(choice, 'span', String(tool.cost), 'tool-cost');
  choice.addEventListener('click', () => select(kind));
  return { choice, kind, cost: tool.cost };
}

function warningFor(game: GameView): string {
  if (game.map.objectives.some(({ hp, capacity }) => hp > 0 && hp <= capacity * 0.25)) {
    return 'An objective is close to being claimed.';
  }
  if (game.player.hp <= 28) return 'Low health. Keep clear of the machines.';
  if (game.player.water <= game.player.tank * 0.2) return 'Low water. Refill at a blue tap.';
  return '';
}

function placementFor(game: GameView): keyof typeof PLACEMENT {
  if (game.phase !== 'prep') return 'closed';
  if (!game.build) return 'choose';
  if (BUILD[game.build].cost > game.points) return 'costly';
  if (game.placement?.valid === false) return 'invalid';
  return 'ready';
}

type ObjectiveGauge = { row: HTMLElement; value: HTMLElement; bar: HTMLProgressElement; shown: number };

function mountObjective(parent: HTMLElement, name: string): ObjectiveGauge {
  const row = document.createElement('div');
  row.className = 'objective';
  addText(row, 'span', name);
  const value = addText(row, 'strong', '');
  const bar = document.createElement('progress');
  bar.setAttribute('aria-label', `${name} integrity`);
  row.append(bar);
  parent.append(row);
  return { row, value, bar, shown: -1 };
}

class FieldHud {
  private root = el('hud');
  private skip = el('skip-prep');
  private phase = label<Phase>('phase-name', (phase) => PHASE[phase]);
  private wave = label<number>('wave-number', (value) => `Wave ${value}`);
  private time = label('wave-clock', clock);
  private points = label<number>('civic-points');
  private pressure = label<number>('structural-pressure', (tenths) => (tenths / 10).toFixed(1));
  private pulse = label<number>('pulse-status', (seconds) => (seconds ? `${seconds}s` : 'Ready'));
  private districtCode = label('district-code');
  private districtName = label('district-name');
  private water = label<number>('water-value', (value) => `${value} L`);
  private health = label<number>('health-value', (value) => `${value} HP`);
  private tank = el<HTMLProgressElement>('water-meter');
  private healthBar = el<HTMLProgressElement>('health-meter');
  private objectives = el('objective-list');
  private trackedObjectives: GameView['map']['objectives'] | null = null;
  private gauges: ObjectiveGauge[] = [];
  private build = el('build-tools');
  private tools: ToolButton[];
  private hint = label('build-hint');
  private interaction = el('interaction');
  private interactionKey = el('interaction-key');
  private interactionLabel = label('interaction-label');
  private warning = el('warning');
  private notice = el('notice');
  private noticeSpeaker = label('notice-speaker');
  private noticeText = label('notice-text');
  private policy = el('policy-notice');
  private policyText = label('policy-text');

  constructor(actions: DeskActions) {
    const toolbar = el('build-buttons');
    this.tools = TOOLS.map((kind, index) => mountTool(toolbar, kind, index, actions.select));
    button('skip-prep', actions.skip);
    button('pause-game', actions.pause);
  }

  draw(game: GameView, subtitles: boolean): void {
    const { phase, player } = game;
    const district = DISTRICTS[game.map.district];
    if (this.root.dataset.phase !== phase) this.root.dataset.phase = phase;
    this.districtCode(district.code);
    this.districtName(district.site);
    this.phase(phase);
    this.wave(game.wave);
    this.time(Math.max(0, Math.ceil(game.timer)));
    this.points(Math.floor(game.points));
    this.pressure(Math.round(game.pressure * 10));
    hide(this.skip, phase !== 'prep');

    const water = Math.max(0, Math.ceil(player.water));
    const health = Math.max(0, Math.ceil(player.hp));
    this.water(water);
    this.health(health);
    this.pulse(Math.max(0, Math.ceil(player.pulseCooldown)));
    meter(this.tank, water, player.tank);
    meter(this.healthBar, health, 100);

    this.drawObjectives(game.map.objectives);
    this.drawTools(game);
    this.drawBulletins(game, subtitles);
  }

  private drawObjectives(objectives: GameView['map']['objectives']): void {
    if (this.trackedObjectives !== objectives) {
      this.trackedObjectives = objectives;
      this.objectives.replaceChildren();
      this.gauges = objectives.map(({ name }) => mountObjective(this.objectives, name));
    }
    for (let i = 0; i < objectives.length; i++) {
      const { hp, capacity } = objectives[i];
      const gauge = this.gauges[i];
      const { row, value, bar } = gauge;
      const current = Math.max(0, Math.ceil(hp));
      if (gauge.shown === current && bar.max === capacity) continue;
      gauge.shown = current;
      const state = current === 0 ? 'lost' : current <= capacity * 0.25 ? 'low' : 'intact';
      if (row.dataset.state !== state) row.dataset.state = state;
      text(value, current ? String(current) : 'Lost');
      meter(bar, current, capacity);
    }
  }

  private drawTools(game: GameView): void {
    const placement = placementFor(game);
    if (this.build.dataset.placement !== placement) this.build.dataset.placement = placement;
    this.hint(PLACEMENT[placement]);
    for (const { choice, kind, cost } of this.tools) {
      const active = kind === game.build;
      const disabled = game.phase !== 'prep' || (!active && game.points < cost);
      if (choice.disabled !== disabled) choice.disabled = disabled;
      setPressed(choice, active);
    }
  }

  private drawBulletins(game: GameView, subtitles: boolean): void {
    const { interaction, notice } = game;
    if (interaction) {
      this.interactionLabel(interaction.label);
      hide(this.interactionKey, interaction.kind === 'refill');
    }
    hide(this.interaction, !interaction);

    const warning = warningFor(game);
    text(this.warning, warning);
    hide(this.warning, !warning);

    const policy = game.phase === 'prep' ? POLICY[game.wave] : undefined;
    if (policy) this.policyText(policy);
    hide(this.policy, !policy);

    const showNotice = notice && notice.text !== policy && (!notice.subtitle || subtitles);
    if (showNotice) {
      this.noticeSpeaker(notice.speaker);
      this.noticeText(notice.text);
    }
    hide(this.notice, !showNotice);
  }
}

function mountSlider(
  id: 'volume' | 'sensitivity',
  value: number,
  update: DeskActions['settings'],
): void {
  const input = el<HTMLInputElement>(id);
  const output = el(`${id}-value`);
  const report = () => text(output, formatPercent(input.valueAsNumber));
  input.valueAsNumber = value;
  report();
  input.addEventListener('input', () => {
    report();
    const current = input.valueAsNumber;
    update(id === 'volume' ? { volume: current } : { sensitivity: current });
  });
}

function mountSettings(settings: Settings, update: DeskActions['settings']): void {
  mountSlider('volume', settings.volume, update);
  mountSlider('sensitivity', settings.sensitivity, update);
  const reduced = el<HTMLInputElement>('reduce-effects');
  reduced.checked = settings.reduced;
  document.documentElement.dataset.reduced = String(reduced.checked);
  reduced.addEventListener('change', () => {
    document.documentElement.dataset.reduced = String(reduced.checked);
    update({ reduced: reduced.checked });
  });

  const subtitles = el<HTMLInputElement>('subtitles');
  subtitles.checked = settings.subtitles;
  subtitles.addEventListener('change', () => update({ subtitles: subtitles.checked }));
}

class ClankerDesk {
  private answer = el('answer');
  private forecast = label('clanker-forecast');
  private grant = el('clanker-grant');
  private selected: HTMLButtonElement | null = null;

  constructor(close: () => void) {
    const list = el('questions');
    for (const { question, answer } of CLANKER) {
      const item = createButton(list);
      item.textContent = question;
      item.setAttribute('aria-pressed', 'false');
      item.addEventListener('click', () => this.reply(item, answer));
    }
    button('close-helper', close);
  }

  reset({ forecast, notice }: GameView): void {
    if (this.selected) setPressed(this.selected, false);
    this.selected = null;
    text(this.answer, 'Choose a question to get field advice.');
    this.forecast(forecast);
    if (notice?.grant) text(this.grant, notice.text);
    hide(this.grant, !notice?.grant);
  }

  private reply(item: HTMLButtonElement, answer: string): void {
    if (this.selected === item) return;
    if (this.selected) setPressed(this.selected, false);
    this.selected = item;
    setPressed(item, true);
    text(this.answer, answer);
  }
}

function commendationFor(count: number): string {
  return `Neighbors’ Commendation · ${formatNumber(count)} residents helped`;
}

class RunReport {
  private total = label('score-total', formatNumber);
  private wavePoints = label('score-waves', formatNumber);
  private clean = label('score-clean', formatNumber);
  private defense = label('score-defense', formatNumber);
  private assistance = label('score-helped', formatNumber);
  private efficiency = label('score-efficiency', formatNumber);
  private waves = label('record-waves', formatNumber);
  private helped = label('record-helped', formatNumber);
  private disabled = label('record-disabled', formatNumber);
  private water = label<number>('record-liters', (value) => `${formatNumber(value)} L`);
  private title = label('summary-title');
  private caption = label('summary-caption');
  private commendation = label('summary-distinction');

  draw(game: GameView, commendationTarget: number): void {
    const { score } = game;
    this.title(game.evicted ? 'YOU HAVE BEEN EVICTED' : 'EMERGENCY EVACUATION');
    this.caption(
      game.evicted
        ? 'Shift complete. The city has rezoned the block. Your lease was outside the context window.'
        : 'The work order closed before the shift was complete.',
    );
    this.total(score.total);
    this.wavePoints(score.waves);
    this.clean(score.clean);
    this.defense(score.defense);
    this.assistance(score.helped);
    this.efficiency(score.efficiency);
    this.waves(game.completed);
    this.helped(game.helped);
    this.disabled(game.disabled);
    this.water(game.liters);
    this.commendation(
      game.evicted && game.helped >= commendationTarget
        ? commendationFor(game.helped)
        : `Help at least ${commendationTarget} residents and finish the shift to earn a Neighbors’ Commendation.`,
    );
  }
}

function mountDispatchAvailability(): (unlocked: boolean) => void {
  const fine = matchMedia('(any-pointer: fine)');
  const coarse = matchMedia('(any-pointer: coarse)');
  const full = el<HTMLButtonElement>('start-run');
  const short = el<HTMLButtonElement>('start-short');
  const challenge = el<HTMLButtonElement>('start-bonglandia');
  const status = label('bonglandia-status');
  const note = el('desktop-note');
  let unlocked = false;
  const refresh = () => {
    const touchOnly = coarse.matches && !fine.matches;
    full.disabled = touchOnly;
    short.disabled = touchOnly;
    challenge.disabled = touchOnly || !unlocked;
    hide(note, !touchOnly);
  };
  fine.addEventListener('change', refresh);
  coarse.addEventListener('change', refresh);
  return (available) => {
    unlocked = available;
    status(available ? 'Council robot · Maintenance quota' : 'Locked · Finish all 10 waves');
    refresh();
  };
}

function surfaceFor(
  game: GameView | null,
  paused: boolean,
  helper: boolean,
  configuring: boolean,
): Surface {
  if (!game) return configuring ? 'settings' : 'dispatch';
  if (game.phase === 'summary') return 'summary';
  if (game.phase === 'defeat') return 'evacuation';
  if (game.phase === 'eviction') return 'stamp';
  if (paused) return 'settings';
  if (helper) return 'helper';
  return game.phase === 'upgrade' ? 'upgrade' : 'field';
}

export class Desk {
  private dispatch = el('dispatch');
  private hud = el('hud');
  private street = document.getElementById('street') as HTMLCanvasElement;
  private cover = el('cover');
  private overlays: Record<Overlay, HTMLElement> = {
    settings: el('settings'),
    helper: el('helper'),
    upgrade: el('upgrade'),
    stamp: el('stamp'),
    evacuation: el('evacuation'),
    summary: el('summary'),
  };
  private field: FieldHud;
  private clanker: ClankerDesk;
  private report = new RunReport();
  private menuBest = label('menu-best', formatNumber);
  private summaryBest = label('summary-best', formatNumber);
  private menuCommendation = el('menu-distinction');
  private challengeLink = el<HTMLAnchorElement>('summary-bonglandia');
  private updateChallenge = mountDispatchAvailability();
  private surface: Surface = 'dispatch';
  private configuring = false;

  constructor(
    private actions: DeskActions,
    private settings: Settings,
    private commendationTarget: number,
  ) {
    this.field = new FieldHud(actions);
    this.clanker = new ClankerDesk(actions.closeHelper);
    mountSettings(settings, actions.settings);

    button('start-run', () => actions.start(false));
    button('start-short', () => actions.start(true));
    button('start-bonglandia', () => location.assign(this.challengeLink.href));
    button('open-settings', () => this.configure(true));
    button('settings-back', () => this.configure(false));
    button('resume-game', actions.resume);
    button('pause-restart', actions.restart);
    button('pause-menu', actions.menu);
    button('evacuation-restart', actions.restart);
    button('summary-restart', actions.restart);
    button('summary-menu', actions.menu);
    document.addEventListener('keydown', (event) => this.modalKeys(event));
  }

  drawProgress(challengeUnlocked: boolean, commendation: number): void {
    this.updateChallenge(challengeUnlocked);
    hide(this.challengeLink, !challengeUnlocked);
    if (commendation) text(this.menuCommendation, commendationFor(commendation));
    hide(this.menuCommendation, !commendation);
  }

  draw(game: GameView | null, paused: boolean, helper: boolean, best: number): void {
    const next = surfaceFor(game, paused, helper, this.configuring);
    if (!game) this.menuBest(best);
    const entering = next !== this.surface;
    if (next === 'summary' && game) {
      if (entering) this.report.draw(game, this.commendationTarget);
      this.summaryBest(best);
    } else if (game && (next === 'field' || entering)) {
      this.field.draw(game, this.settings.subtitles);
    }
    if (game && next === 'stamp') {
      const departing = String(game.stamp >= 0.4);
      if (this.cover.dataset.departing !== departing) this.cover.dataset.departing = departing;
    }
    if (entering) {
      if (next === 'settings') this.drawSettings(!!game);
      if (game && next === 'helper') this.clanker.reset(game);
      if (game && next === 'upgrade') this.drawUpgrade(game);
    }
    this.show(next, !!game);
  }

  private configure(open: boolean): void {
    this.configuring = open;
    if (open) this.drawSettings(false);
    this.show(open ? 'settings' : 'dispatch', false);
  }

  private drawSettings(paused: boolean): void {
    const heading = paused ? 'Shift paused' : 'Settings';
    const caption = paused ? 'Your work order is on hold.' : 'Adjust audio, aim, effects and subtitles.';
    text(el('settings-title'), heading);
    text(el('settings-caption'), caption);
    hide(el('settings-back'), paused);
    hide(el('resume-game'), !paused);
    hide(el('pause-restart'), !paused);
    hide(el('pause-menu'), !paused);
  }

  private drawUpgrade(game: GameView): void {
    text(
      el('upgrade-caption'),
      `Wave ${game.wave} cleared. Approve one improvement before the next wave.`,
    );
    const list = el('upgrade-choices');
    list.replaceChildren();
    for (const [index, id] of game.choices.entries()) this.mountUpgrade(list, game, id, index);
  }

  private mountUpgrade(parent: HTMLElement, game: GameView, id: UpgradeId, index: number): void {
    const upgrade = UPGRADES[id];
    const choice = createButton(parent, 'upgrade-choice');
    const key = String(index + 1);
    choice.setAttribute('aria-keyshortcuts', key);
    addText(choice, 'strong', upgrade.name);
    addText(choice, 'span', upgrade.description, 'upgrade-description');
    const level = addText(choice, 'span', `Level ${game.levels[id] + 1}`, 'upgrade-level');
    addText(level, 'kbd', key).setAttribute('aria-hidden', 'true');
    choice.addEventListener('click', () => this.actions.upgrade(id));
  }

  private show(next: Surface, hasGame: boolean): void {
    const modal = next !== 'dispatch' && next !== 'field';
    hide(this.dispatch, hasGame);
    hide(this.hud, !hasGame || next === 'summary' || next === 'stamp' || next === 'evacuation');
    if (next === this.surface) return;

    const prior = this.surface;
    this.surface = next;
    this.dispatch.inert = modal;
    this.hud.inert = modal;
    this.street.inert = modal;
    hide(this.cover, !modal);
    this.cover.dataset.surface = next;
    for (const [id, panel] of Object.entries(this.overlays)) hide(panel, id !== next);

    if (modal) {
      this.overlays[next].querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    } else if (next === 'field') {
      this.street.focus({ preventScroll: true });
    } else {
      const focus = prior === 'settings' ? 'open-settings' : 'game-title';
      el(focus).focus({ preventScroll: true });
    }
  }

  private modalKeys(event: KeyboardEvent): void {
    if (this.cover.hidden) return;
    if (event.key === 'Escape' && this.configuring) {
      this.configure(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const selectors =
      'button:not([disabled]):not([hidden]), input:not([disabled]), a[href]:not([hidden])';
    const stops = this.cover
      .querySelector<HTMLElement>(':scope > :not([hidden])')
      ?.querySelectorAll<HTMLElement>(selectors);
    if (!stops?.length) {
      event.preventDefault();
      return;
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (active && active.matches(selectors) && active !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
