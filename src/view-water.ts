import * as T from 'three';
import { IMPACTS } from './content';
import type { Enemy, GameEvent, GameView, Point } from './model';
import { nozzle } from './view-actors';
import { gold, groundRing, paper, rust, water } from './view-craft';

const tau = Math.PI * 2;
const PALE = 0xc8f6ff;
const SPRAY = [water, 0x77ddf3, PALE];
const SPARK = [gold, 0xf3dd94, PALE];
const CHIPS = [rust, 0xd88764, paper];
const SLUDGE = [0x9d5a84, 0xcb8caf, 0x613451];
const SLUDGE_IMPACT = IMPACTS.drone!;
const PACKET_FLIGHT = SLUDGE_IMPACT.windup * 0.66;
const dropGeo = new T.OctahedronGeometry(0.5, 0);
const up = new T.Vector3(0, 1, 0);
const rippleGeo = groundRing(0.88, 1, 40);
const dropletCap = 360;
const rippleCap = 19;

interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  full: number;
  color: number;
}

class Droplets {
  readonly mesh = new T.InstancedMesh(dropGeo, new T.MeshBasicMaterial(), dropletCap);
  private readonly brush = new T.Object3D();
  private readonly velocity = new T.Vector3();
  private readonly color = new T.Color();
  private readonly pool: Drop[] = Array.from({ length: dropletCap }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 1,
    life: 0,
    full: 1,
    color: PALE,
  }));
  private cursor = 0;

  constructor() {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  add(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    color: number,
  ) {
    const p = this.pool[this.cursor++ % dropletCap];
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.size = size;
    p.life = p.full = life;
    p.color = color;
  }

  show(dt: number) {
    let n = 0;
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 9.5 * dt;
      if (p.life <= 0 || p.y < 0.015) {
        p.life = 0;
        continue;
      }
      const speed = this.velocity.set(p.vx, p.vy, p.vz).length();
      const size = p.size * (0.45 + (0.55 * p.life) / p.full);
      if (speed > 0.01)
        this.brush.quaternion.setFromUnitVectors(up, this.velocity.multiplyScalar(1 / speed));
      this.brush.position.set(p.x, p.y, p.z);
      this.brush.scale.set(size, size * (1.13 + Math.min(speed, 13) * 0.17), size);
      this.brush.updateMatrix();
      this.mesh.setMatrixAt(n, this.brush.matrix);
      this.mesh.setColorAt(n++, this.color.setHex(p.color));
    }
    this.mesh.count = n;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const drop of this.pool) drop.life = 0;
    this.mesh.count = 0;
    this.cursor = 0;
  }
}

interface PacketOrigin extends Point {
  frame: number;
}

class SludgePackets {
  readonly mesh = new T.InstancedMesh(dropGeo, new T.MeshBasicMaterial(), 48 * 3);
  private readonly brush = new T.Object3D();
  private readonly tint = new T.Color();
  private readonly origins = new Map<Enemy, PacketOrigin>();
  private frame = 0;

  constructor() {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  show(game: GameView, reduced: boolean) {
    this.mesh.count = 0;
    if (game.phase !== 'combat') {
      this.origins.clear();
      return;
    }

    const frame = ++this.frame;
    for (const enemy of game.enemies) {
      if (enemy.kind !== 'drone' || !enemy.impact || enemy.windup <= 0 || enemy.windup > PACKET_FLIGHT)
        continue;
      let origin = this.origins.get(enemy);
      if (!origin) {
        origin = { x: enemy.x, z: enemy.z, frame };
        this.origins.set(enemy, origin);
      }
      origin.frame = frame;
      const progress = 1 - enemy.windup / PACKET_FLIGHT;
      this.put(origin, enemy.impact, progress, 0.32, SLUDGE[0]);
      if (reduced) continue;
      if (progress > 0.09) this.put(origin, enemy.impact, progress - 0.09, 0.17, SLUDGE[1]);
      if (progress > 0.18) this.put(origin, enemy.impact, progress - 0.18, 0.105, SLUDGE[2]);
    }

    for (const [enemy, origin] of this.origins) if (origin.frame !== frame) this.origins.delete(enemy);
    if (!this.mesh.count) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private put(from: Point, to: Point, progress: number, size: number, color: number) {
    this.brush.position.set(
      T.MathUtils.lerp(from.x, to.x, progress),
      1.1 + 1.38 * progress - 2.37 * progress ** 2,
      T.MathUtils.lerp(from.z, to.z, progress),
    );
    this.brush.rotation.set(progress * 2.1, progress * 3.4, 0.3);
    this.brush.scale.set(size, size * 0.89, size * 1.15);
    this.brush.updateMatrix();
    const n = this.mesh.count++;
    this.mesh.setMatrixAt(n, this.brush.matrix);
    this.mesh.setColorAt(n, this.tint.setHex(color));
  }

  clear() {
    this.mesh.count = 0;
    this.origins.clear();
  }
}

interface Ripple {
  mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  age: number;
  duration: number;
  end: number;
  strength: number;
}

class Ripples {
  readonly group = new T.Group();
  private readonly pool: Ripple[] = [];
  private cursor = 0;

  constructor() {
    for (let i = 0; i < rippleCap; i++) {
      const material = new T.MeshBasicMaterial({ transparent: true, depthWrite: false });
      const mesh = new T.Mesh(rippleGeo, material);
      mesh.renderOrder = 6;
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({ mesh, duration: 0, age: 0, end: 0, strength: 0 });
    }
  }

  add(at: Point, radius: number, duration: number, color: number, strength = 0.8, lift = 0.055) {
    const ring = this.pool[this.cursor++ % rippleCap];
    ring.age = 0;
    ring.duration = duration;
    ring.end = radius;
    ring.strength = strength;
    ring.mesh.material.color.setHex(color);
    ring.mesh.position.set(at.x, lift, at.z);
    ring.mesh.visible = true;
  }

  show(dt: number) {
    for (const ring of this.pool) {
      if (!ring.mesh.visible) continue;
      ring.age += dt;
      const t = ring.age / ring.duration;
      ring.mesh.visible = t < 1;
      const radius = ring.end * (0.11 + Math.min(t, 1) * 0.89);
      ring.mesh.scale.set(radius, 1, radius);
      ring.mesh.material.opacity = ring.strength * (1 - t) ** 2;
    }
  }

  clear() {
    for (const ring of this.pool) ring.mesh.visible = false;
    this.cursor = 0;
  }
}

const JET_NODES = 10;

class WaterJet {
  readonly group = new T.Group();
  private readonly outer: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly core: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  readonly start = new T.Vector3();
  readonly end = new T.Vector3();
  private age = 0;
  private duration = 0;

  constructor() {
    const triangles: number[] = [];
    for (let i = 0; i < JET_NODES - 1; i++) {
      const j = i * 2;
      triangles.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
    }
    const strip = new T.BufferGeometry();
    strip.setIndex(triangles);
    strip.setAttribute(
      'position',
      new T.BufferAttribute(new Float32Array(JET_NODES * 6), 3).setUsage(T.DynamicDrawUsage),
    );
    const mix = { transparent: true, side: T.DoubleSide, depthWrite: false } as const;
    this.outer = new T.Mesh(strip, new T.MeshBasicMaterial({ color: 0x47c5ef, ...mix }));
    this.core = new T.Mesh(strip.clone(), new T.MeshBasicMaterial({ color: PALE, ...mix }));
    this.outer.renderOrder = 6;
    this.core.renderOrder = 7;
    this.outer.frustumCulled = this.core.frustumCulled = false;
    this.group.add(this.outer, this.core);
    this.group.visible = false;
  }

  linger(duration: number) {
    this.duration = duration;
    this.age = 0;
  }

  update(dt: number, reduced: boolean) {
    if (this.duration === 0) return;
    this.age += dt;
    const visible = this.age < this.duration;
    this.group.visible = visible;
    if (visible) this.paint(1.75, reduced ? 0.57 : 0.88 * (1 - this.age / this.duration) ** 0.42);
  }

  paint(width: number, opacity: number) {
    const { start, end } = this;
    const x = end.x - start.x;
    const z = end.z - start.z;
    const d = Math.hypot(x, z);
    this.group.visible = d > 0.09;
    if (!this.group.visible) return;
    this.ribbon(this.outer.geometry, -z / d, x / d, width, 0.0);
    this.ribbon(this.core.geometry, -z / d, x / d, width * 0.39, 0.027);
    this.outer.material.opacity = opacity * 0.67;
    this.core.material.opacity = opacity;
  }

  private ribbon(
    geometry: T.BufferGeometry,
    sideX: number,
    sideZ: number,
    spread: number,
    lift: number,
  ) {
    const src = geometry.getAttribute('position');
    const mix = T.MathUtils.lerp;
    for (let i = 0; i < JET_NODES; i++) {
      const t = i / (JET_NODES - 1);
      const { start, end } = this;
      const x = mix(start.x, end.x, t);
      const z = mix(start.z, end.z, t);
      const y = mix(start.y, end.y, t * t) + Math.sin(t * Math.PI) * 0.13 + lift;
      const width = (0.031 + 0.19 * t) * (i % 3 ? 1 : 0.62) * spread;
      src.setXYZ(i * 2, x - sideX * width, y, z - sideZ * width);
      src.setXYZ(i * 2 + 1, x + sideX * width, y, z + sideZ * width);
    }
    src.needsUpdate = true;
  }

  clear() {
    this.group.visible = false;
    this.duration = 0;
  }
}

export class Waterworks {
  readonly group = new T.Group();
  private readonly droplets = new Droplets();
  private readonly ripples = new Ripples();
  private readonly packets = new SludgePackets();
  private readonly hose = new WaterJet();
  private readonly burst = new WaterJet();
  private readonly origin = new T.Vector3();
  private sprayDebt = 0;
  jolt = 0;

  constructor() {
    this.group.add(this.hose.group, this.burst.group, this.droplets.mesh, this.ripples.group);
    this.group.add(this.packets.mesh);
  }

  private scatter(at: Point, count: number, force: number, palette: number[], lift = 0.12) {
    for (let i = 0; i < count; i++) {
      const angle = (i / count + (Math.random() - 0.5) * 0.13) * tau;
      const thrust = force * (0.4 + Math.random() * 0.6);
      const vx = Math.cos(angle) * thrust;
      const vz = Math.sin(angle) * thrust;
      const vy = 0.65 + Math.random() * force * 0.62;
      this.droplets.add(
        at.x,
        lift,
        at.z,
        vx,
        vy,
        vz,
        0.07 + Math.random() * 0.074,
        0.3 + Math.random() * 0.35,
        palette[i % palette.length],
      );
    }
  }

  private stream(game: GameView, dt: number, reduced: boolean) {
    const { player } = game;
    if (!player.spraying || game.phase !== 'combat') {
      this.hose.group.visible = false;
      this.sprayDebt = 0;
      return;
    }
    const jet = this.hose;
    const strength = player.water > 0 ? 1 : 0.44;
    jet.start.copy(this.origin);
    jet.end.set(player.streamEnd.x, 0.093, player.streamEnd.z);
    jet.paint(strength * (1 + game.levels.width * 0.15), strength * 0.96);
    if (!jet.group.visible || reduced) return;

    this.sprayDebt += dt * (48 + strength * 88);
    const dx = jet.end.x - jet.start.x;
    const dz = jet.end.z - jet.start.z;
    while (this.sprayDebt >= 1) {
      this.sprayDebt--;
      const portion = Math.random() * 0.96;
      const shift = (Math.random() - 0.5) * portion * strength * 0.095;
      const x = jet.start.x + dx * portion + dz * shift;
      const z = jet.start.z + dz * portion - dx * shift;
      const y = jet.start.y - 0.77 * portion * portion + Math.random() * 0.1;
      const travel = 1.65 + Math.random() * 1.45;
      const life = Math.min(0.25, 0.02 + (1 - portion) / travel);
      const size = (0.05 + Math.random() * 0.066) * strength;
      this.droplets.add(
        x,
        y,
        z,
        dx * travel,
        -0.27 - portion * 1.91,
        dz * travel,
        size,
        life,
        SPRAY[Math.floor(Math.random() * 3)],
      );
    }
  }

  private showPulse(at: Point, radius: number | undefined, reduced: boolean) {
    if (radius !== undefined) {
      this.ripples.add(at, radius, 0.43, water, 0.78, 0.089);
      if (!reduced) this.scatter(at, 8, 3.8, SPRAY, 0.44);
      return;
    }
    this.scatter(at, reduced ? 11 : 38, 7.9, SPRAY, 0.28);
    this.ripples.add(at, 3.8, 0.38, PALE, 0.97, 0.089);
    this.ripples.add(at, 3.68, 0.47, water, 1, 0.105);
    if (!reduced) {
      this.ripples.add(at, 2.85, 0.42, water, 0.77, 0.119);
      this.jolt = Math.max(this.jolt, 0.21);
    }
  }

  private showSignal(event: GameEvent, reduced: boolean) {
    const { at, kind, strength } = event;
    const fewer = reduced ? 0.28 : 1;
    switch (kind) {
      case 'spray':
        if (!reduced) this.scatter(at, (strength ?? 1) > 0.5 ? 7 : 2, 1.55, SPRAY);
        this.ripples.add(at, 0.32 + (strength ?? 1) * 0.27, 0.32, PALE, 0.55);
        break;
      case 'burst':
        this.burst.start.copy(this.origin);
        this.burst.end.set(at.x, 0.12, at.z);
        this.burst.linger(0.23);
        this.scatter(at, Math.ceil(33 * fewer), 4.25, SPRAY, 0.25);
        this.ripples.add(at, 1.93, 0.41, water);
        this.ripples.add(at, 1.49, 0.3, PALE, 1, 0.081);
        if (!reduced) this.jolt = Math.max(this.jolt, 0.16);
        break;
      case 'pulse':
        this.showPulse(at, strength, reduced);
        break;
      case 'splash':
        if (!reduced) this.scatter(at, 7, Math.min(7.5, (strength ?? 3) * 2), SPRAY, 0.56);
        this.ripples.add(at, (strength ?? 3) * 0.63, 0.34, water, 0.53);
        break;
      case 'sludge':
        this.scatter(at, reduced ? 5 : 17, 3.3, SLUDGE, 0.17);
        this.ripples.add(at, strength ?? SLUDGE_IMPACT.radius, 0.49, SLUDGE[1], 0.92, 0.083);
        break;
      case 'shutdown':
        this.scatter(at, Math.ceil(19 * fewer), 4.0, SPARK, 0.49);
        this.ripples.add(at, 0.95, 0.38, gold, 0.84);
        break;
      case 'hit':
        this.scatter(at, Math.ceil(9 * fewer), 2.7, CHIPS, 0.56);
        this.ripples.add(at, 1.43, 0.39, rust, 0.89, 0.087);
        if (!reduced && strength === 1) this.jolt = Math.max(this.jolt, 0.24);
        break;
      case 'claim':
        this.scatter(at, Math.ceil(17 * fewer), 3.64, CHIPS, 0.46);
        this.ripples.add(at, strength ?? 2.24, 0.62, strength === undefined ? rust : gold);
        break;
      case 'refill':
        this.scatter(at, Math.ceil(9 * fewer), 1.2, SPRAY, 0.74);
        this.ripples.add(at, 1.1, 0.38, water, 0.8);
        break;
      case 'build':
        this.scatter(at, Math.ceil(12 * fewer), 2.56, SPARK, 0.12);
        this.ripples.add(at, 1.27, 0.47, paper, 0.83);
        break;
      case 'wave':
        this.ripples.add(at, 2.23, 0.42, gold, 0.68);
        break;
      case 'upgrade':
        this.ripples.add(at, 1.68, 0.48, gold, 0.72);
        break;
      case 'stamp':
        if (strength !== undefined) {
          this.ripples.add(at, strength, 0.45, 0xff957e, 0.95, 0.091);
          if (!reduced) this.scatter(at, 21, 5.2, CHIPS, 0.33);
        }
        if (!reduced) this.jolt = Math.max(this.jolt, strength === undefined ? 0.36 : 0.14);
        break;
      case 'defeat':
        this.scatter(at, Math.ceil(23 * fewer), 3.9, CHIPS, 0.44);
        this.ripples.add(at, 2.1, 0.54, rust, 0.91);
        break;
    }
  }

  draw(game: GameView, dt: number, reduced: boolean) {
    this.jolt = reduced ? 0 : this.jolt * Math.exp(-dt * 13);
    nozzle(game.player, this.origin);
    for (const event of game.events) this.showSignal(event, reduced);
    this.stream(game, dt, reduced);
    this.burst.update(dt, reduced);
    this.packets.show(game, reduced);
    this.droplets.show(dt);
    this.ripples.show(dt);
  }

  clear() {
    this.hose.clear();
    this.burst.clear();
    this.droplets.clear();
    this.ripples.clear();
    this.packets.clear();
    this.jolt = this.sprayDebt = 0;
  }
}
