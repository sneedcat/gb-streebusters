import { describe, expect, test } from 'bun:test';
import { BoroughShift, TICKS_PER_SECOND, type BoroughInput } from './bonglandia';
import type { Point } from './model';

const idle: BoroughInput = { x: 0, z: 0, service: false };
const servicing: BoroughInput = { ...idle, service: true };

function tick(shift: BoroughShift, ticks: number, input = idle) {
  for (let i = 0; i < ticks; i++) shift.step(input);
}

function until(shift: BoroughShift, condition: () => boolean, ticks: number, input = idle) {
  for (let i = 0; i < ticks && !condition(); i++) shift.step(input);
  expect(condition()).toBe(true);
}

function walkTo(shift: BoroughShift, at: Point) {
  for (let i = 0; i < TICKS_PER_SECOND * 9; i++) {
    const x = at.x - shift.player.x;
    const z = at.z - shift.player.z;
    const gap = Math.hypot(x, z);
    if (gap < 0.065) return;
    shift.step({ x: x / gap, z: z / gap, service: false });
  }
  throw new Error(`Could not walk to the work order at ${at.x}, ${at.z}`);
}

function startShift() {
  const shift = new BoroughShift();
  shift.restart();
  return shift;
}

function serviceOrder(shift: BoroughShift, index: number) {
  const ticket = shift.tickets[index];
  walkTo(shift, ticket);
  until(shift, () => ticket.done, 8 * TICKS_PER_SECOND, servicing);
}

function position(at: Point) {
  return { x: at.x, z: at.z };
}

function waitForCharge(shift: BoroughShift) {
  until(shift, () => shift.rival.stage === 'warning', 6 * TICKS_PER_SECOND);
  const marker = position(shift.rival.target);
  expect(marker).toEqual(position(shift.player));
  return marker;
}

describe('Bonglandia night duty', () => {
  test('requires a stationary hold within range to clear each ticket exactly once', () => {
    const shift = startShift();
    const first = shift.tickets[0];
    tick(shift, 45, servicing);
    expect(shift.repairProgress).toBeGreaterThan(0.5);
    expect(first.done).toBe(false);
    shift.step(idle);
    expect(shift.repairProgress).toBe(0);
    tick(shift, 25, servicing);
    shift.step({ ...servicing, x: -1 });
    expect(shift.nearby).toBe(first);
    expect(shift.repairProgress).toBe(0);
    tick(shift, 65, { ...servicing, x: -1 });
    expect(shift.completed).toBe(0);
    expect(shift.nearby).toBeUndefined();
    tick(shift, 85, servicing);
    expect(shift.completed).toBe(0);

    serviceOrder(shift, 0);
    tick(shift, 85, servicing);
    expect(first.done).toBe(true);
    expect(shift.completed).toBe(1);
  });

  test('a sprinkler warns, interrupts an active ticket hold, and can be waited out', () => {
    const shift = startShift();
    const sprinkler = shift.sprinklers[0];
    const order = shift.tickets[1];
    walkTo(shift, order);
    until(shift, () => sprinkler.stage === 'warning', 4 * TICKS_PER_SECOND);
    // The full warning outlasts a fresh hold; start partway through it.
    tick(shift, 15);
    tick(shift, 50, servicing);
    expect(shift.nearbySprinkler).toBe(sprinkler);
    expect(sprinkler.stage).toBe('warning');
    expect(shift.interference).toBeUndefined();
    expect(shift.repairProgress).toBeGreaterThan(0.5);
    expect(order.done).toBe(false);

    until(shift, () => sprinkler.stage === 'spray', 60, servicing);
    expect(shift.interference).toBe('sprinkler');
    expect(shift.repairProgress).toBe(0);
    expect(order.done).toBe(false);
    walkTo(shift, { x: order.x, z: 0.4 });
    until(shift, () => !shift.interference && sprinkler.stage === 'idle', 180);
    serviceOrder(shift, 1);
    expect(shift.completed).toBe(1);
  });

  test('the rival charges its marked point rather than tracking a sidestep', () => {
    const caught = startShift();
    waitForCharge(caught);
    until(caught, () => caught.rival.stage === 'charge', 90);
    tick(caught, 16, servicing);
    expect(caught.repairProgress).toBeGreaterThan(0);
    until(caught, () => caught.interference === 'rival', 85, servicing);
    expect(caught.repairProgress).toBe(0);
    expect(caught.tickets[0].done).toBe(false);

    const dodged = startShift();
    const marker = waitForCharge(dodged);
    walkTo(dodged, { x: marker.x, z: 4.1 });
    until(dodged, () => dodged.rival.stage === 'recover', 150);
    expect(position(dodged.rival)).toEqual(marker);
    expect(dodged.interference).toBeUndefined();
  });

  test('wins by servicing any four of the five orders, then retries cleanly', () => {
    const shift = startShift();
    const spawn = position(shift.player);
    for (const index of [0, 1, 2, 4]) serviceOrder(shift, index);
    expect(shift.phase).toBe('won');
    expect(shift.timeLeft).toBeGreaterThan(0);
    expect(shift.tickets[3].done).toBe(false);
    const remaining = shift.timeLeft;
    tick(shift, 100, { ...servicing, z: 1 });
    expect(shift.timeLeft).toBe(remaining);

    shift.restart();
    expect(shift.phase).toBe('work');
    expect(shift.timeLeft).toBe(42);
    expect(position(shift.player)).toEqual(spawn);
    expect(shift.tickets.every((ticket) => !ticket.done)).toBe(true);
    expect(shift.repairProgress).toBe(0);
    expect(shift.completed).toBe(0);
    expect(shift.interference).toBeUndefined();
    expect(shift.rival.stage).toBe('approach');
    serviceOrder(shift, 0);
    expect(shift.completed).toBe(1);
  });

  test('pause reserves the remaining time and unfinished work still loses at the deadline', () => {
    const shift = startShift();
    serviceOrder(shift, 0);
    const time = shift.timeLeft;
    const player = position(shift.player);
    const rival = position(shift.rival);
    shift.togglePause();
    tick(shift, 50 * TICKS_PER_SECOND, { ...servicing, x: 1 });
    expect(shift.timeLeft).toBe(time);
    expect(position(shift.player)).toEqual(player);
    expect(position(shift.rival)).toEqual(rival);
    shift.togglePause();
    tick(shift, Math.round(time * TICKS_PER_SECOND) - 1);
    expect(shift.phase).toBe('work');
    shift.step(idle);
    expect(shift.phase).toBe('lost');
    expect(shift.timeLeft).toBe(0);
    expect(shift.completed).toBe(1);

    shift.restart();
    serviceOrder(shift, 0);
    expect(shift.phase).toBe('work');
    expect(shift.timeLeft).toBeGreaterThan(40);
    expect(shift.completed).toBe(1);
  });
});
