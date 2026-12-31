import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const CAR_COLORS = [0xe8eaed, 0x262a30, 0x9aa0a8, 0x1e2c40, 0xd4d7dc, 0x454a52];

export class TrafficSystem {
  constructor(scene, gltfLoader) {
    this.scene = scene;
    this.gltfLoader = gltfLoader;
    this.peds = [];
    this.cars = [];
    this.pedTemplates = [];
    this.carTemplates = [];
  }

  async loadTemplates() {
    const [pa, pb, pc, sedan, suv] = await Promise.all([
      this.gltfLoader.loadAsync('./models/ped_v2_a.glb'),
      this.gltfLoader.loadAsync('./models/ped_v2_b.glb'),
      this.gltfLoader.loadAsync('./models/ped_v2_c.glb'),
      this.gltfLoader.loadAsync('./models/car_v2_sedan.glb'),
      this.gltfLoader.loadAsync('./models/car_v2_suv.glb'),
    ]);
    this.pedTemplates = [pa, pb, pc];
    this.carTemplates = [sedan.scene, suv.scene];
  }

  spawnNear(world, px, pz, contact) {

    if (this.cars.length > 0 || !this.carTemplates.length) return;

    // Rank individual segments so long roads crossing the spawn are included.
    const segments = roads => roads.flatMap(road => road.pts.slice(1).map((b,i) => {
      const a = road.pts[i];
      const dx = b[0]-a[0], dz = b[1]-a[1];
      const len = Math.hypot(dx,dz);
      const t = THREE.MathUtils.clamp(((px-a[0])*dx+(pz-a[1])*dz)/(len*len),0,1);
      const distance = Math.hypot(a[0]+dx*t-px,a[1]+dz*t-pz);
      return {...road, pts:[a,b], len, distance};
    })).filter(s => s.len>24).sort((a,b)=>a.distance-b.distance);

    // Spawn 14 realistic Korean cars on nearby drivable roads
    const nearRoads = segments(world.drivableRoads)
      .filter(r => r.distance < 420)
      .slice(0, 14);

    nearRoads.forEach((r, idx) => {
      const tpl = this.carTemplates[idx % this.carTemplates.length];
      const car = tpl.clone(true);
      const col = new THREE.Color(CAR_COLORS[idx % CAR_COLORS.length]);
      car.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material && o.material.name && o.material.name.includes('CarPaint')) {
          o.material = o.material.clone();
          o.material.color.copy(col);
        }
      });
      const shade = contact.clone();
      shade.scale.set(2.1, 1, 4.6);
      shade.position.y = 0.035;
      car.add(shade);
      this.scene.add(car);
      if (r.len > 65 && r.w >= 6 && idx < 6) {
        const [a,b] = r.pts;
        const dx=b[0]-a[0], dz=b[1]-a[1];
        const parking = car.clone(true);
        const offset = r.w/2-1.05;
        parking.position.set(a[0]+dx*.47-dz/r.len*offset,.045,a[1]+dz*.47+dx/r.len*offset);
        parking.rotation.y = Math.atan2(dx,dz);
        this.scene.add(parking);
      }
      this.cars.push({
        mesh: car,
        pts: r.pts,
        seg: 0,
        t: (0.69 + idx * 0.27) % 1,
        dir: (idx % 2 === 0) ? 1 : -1,
        speed: 7.0 + (idx % 4) * 1.4,
        laneOff: r.len > 65 && r.w >= 6 && idx < 6 ? -1 : ((r.w || 8) >= 8 ? 1.8 : 0.9) * (idx % 2 === 0 ? 1 : -1),
      });
    });

    // Spawn 16 animated MPFB realistic pedestrians on nearby sidewalks & footpaths!
    const nearPaths = segments([...world.footPaths, ...world.drivableRoads])
      .filter(r => r.distance < 280)
      .slice(0, 16);

    nearPaths.forEach((r, idx) => {
      const tpl = this.pedTemplates[idx % this.pedTemplates.length];
      const mesh = SkeletonUtils.clone(tpl.scene);
      const box = new THREE.Box3().setFromObject(mesh);
      const h = box.max.y - box.min.y;
      if (h > 0.1) {
        mesh.scale.setScalar((1.64 + (idx % 3) * 0.05) / h);
        box.setFromObject(mesh);
        mesh.position.y = -box.min.y;
      }
      mesh.scale.x *= 0.9 + (idx*7%11)*0.022;
      mesh.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        if (o.material.name.startsWith('Top_')) {
          o.material = o.material.clone();
          o.material.color.setHSL((idx*0.618)%1, 0.18+(idx%3)*0.1, 0.26+(idx%5)*0.12);
        }
      });
      const wrap = new THREE.Group();
      wrap.add(mesh);
      // Contact shadow disc
      const sm = contact.clone();
      sm.scale.setScalar(0.76);
      sm.position.y = 0.055;
      wrap.add(sm);
      this.scene.add(wrap);

      let mixer = null;
      const walkClip = (tpl.animations || []).find(a => a.name.toLowerCase().includes('walk')) || tpl.animations?.[0];
      if (walkClip) {
        mixer = new THREE.AnimationMixer(mesh);
        const act = mixer.clipAction(walkClip);
        act.time = (idx * 0.37) % Math.max(0.1, walkClip.duration);
        act.play();
      }
      const sideOff = r.drivable ? ((r.w || 8) * 0.5 + 1.35) * (idx % 2 === 0 ? 1 : -1) : 0;
      this.peds.push({
        wrap, mixer, pts: r.pts, seg: 0,
        t: (0.53 + idx * 0.31) % 1,
        dir: (idx % 2 === 0) ? 1 : -1,
        speed: 1.25 + (idx % 3) * 0.18,
        sideOff,
      });
    });
  }

  _advance(ent, dt) {
    const pts = ent.pts;
    if (pts.length < 2) return null;
    const i0 = ent.seg;
    const i1 = Math.min(pts.length - 1, i0 + 1);
    const [x0, z0] = pts[i0], [x1, z1] = pts[i1];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    ent.t += (ent.speed * dt / len) * ent.dir;
    if (ent.t >= 1) {
      if (ent.seg < pts.length - 2) { ent.seg++; ent.t = 0; }
      else { ent.dir = -1; ent.t = 1; }
    } else if (ent.t <= 0) {
      if (ent.seg > 0) { ent.seg--; ent.t = 1; }
      else { ent.dir = 1; ent.t = 0; }
    }
    const nx = -dz / len, nz = dx / len;
    const off = ent.laneOff || ent.sideOff || 0;
    return {
      x: x0 + dx * ent.t + nx * off,
      z: z0 + dz * ent.t + nz * off,
      yaw: Math.atan2(dx * ent.dir, dz * ent.dir),
    };
  }

  update(dt, origin, tier) {
    const range = { high: 150, medium: 90, low: 60 }[tier];
    for (const c of this.cars) {
      const p = this._advance(c, dt);
      if (p) {
        c.mesh.position.set(p.x, 0.04, p.z);
        c.mesh.rotation.y = p.yaw;
        c.mesh.visible = c.mesh.position.distanceTo(origin) < range*1.6;
      }
    }
    for (const p of this.peds) {
      const pos = this._advance(p, dt);
      if (pos) {
        p.wrap.position.set(pos.x, 0.02, pos.z);
        p.wrap.rotation.y = pos.yaw;
      }
      p.wrap.visible = p.wrap.position.distanceTo(origin) < range;
      if (p.mixer && p.wrap.visible) p.mixer.update(dt * p.speed / 1.4);
    }
  }
}
