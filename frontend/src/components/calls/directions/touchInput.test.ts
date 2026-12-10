import { describe, expect, it } from 'vitest';
import { TouchInput, stickVector } from './touchInput';

describe('stickVector (the 🧭 joystick)', () => {
  it('is still inside the dead zone and at the centre', () => {
    expect(stickVector(100, 100, 100, 100, 50)).toEqual({ x: 0, y: 0, len: 0 });
    expect(stickVector(100, 100, 105, 100, 50).len).toBe(0);
  });

  it('pushed up is forward, full at the edge and beyond', () => {
    const v = stickVector(100, 100, 100, 50, 50);
    expect(v.y).toBeCloseTo(1, 6);
    expect(v.x).toBe(0);
    expect(stickVector(100, 100, 100, -200, 50).y).toBeCloseTo(1, 6);
  });

  it('part-way is slower (analogue), and grows with the push', () => {
    const half = stickVector(0, 0, 0, -25, 50);
    const most = stickVector(0, 0, 0, -40, 50);
    expect(half.y).toBeGreaterThan(0);
    expect(half.y).toBeLessThan(0.5);
    expect(most.y).toBeGreaterThan(half.y);
    expect(most.y).toBeLessThan(1);
  });

  it('right is +x (turn right), down is backwards', () => {
    expect(stickVector(0, 0, 50, 0, 50).x).toBeCloseTo(1, 6);
    expect(stickVector(0, 0, 0, 50, 50).y).toBeCloseTo(-1, 6);
  });

  it('a thumb pushed sideways to turn does not creep forward', () => {
    const v = stickVector(0, 0, 50, -3, 50);
    expect(v.x).toBeGreaterThan(0.9);
    expect(v.y).toBe(0);
  });

  it('never returns NaN', () => {
    expect(stickVector(0, 0, NaN, 0, 50)).toEqual({ x: 0, y: 0, len: 0 });
    expect(stickVector(0, 0, 10, 0, 0)).toEqual({ x: 0, y: 0, len: 0 });
  });
});

describe('TouchInput', () => {
  it('clamps the stick, accumulates and hands over look drags once, and resets', () => {
    const i = new TouchInput();
    i.setStick(3, -Infinity);
    expect([i.stickX, i.stickY]).toEqual([1, 0]);
    i.look(10, 5);
    i.look(1e6, Number.NaN);
    i.look(-4, 2);
    expect(i.takeLook()).toEqual([6, 7]);
    expect(i.takeLook()).toEqual([0, 0]);
    i.boost = true;
    i.setStick(0.5, 0.5);
    i.look(3, 3);
    i.reset();
    expect([i.stickX, i.stickY, i.boost]).toEqual([0, 0, false]);
    expect(i.takeLook()).toEqual([0, 0]);
  });
});
