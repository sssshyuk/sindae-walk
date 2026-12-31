(function() {
  const CAR_COLORS = [0xe2e8f0, 0x334155, 0x94a3b8, 0x1e3a5f, 0x7f1d1d, 0x475569, 0xd4d4d8];
  const PED_COLORS = [0x3b82f6, 0xec4899, 0x10b981, 0xf59e0b, 0x6366f1, 0xef4444, 0x14b8a6, 0x64748b];

  function createCarMesh(colorHex) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.4 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.18, metalness: 0.6 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.85 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.68, 4.15), bodyMat);
    base.position.y = 0.56;
    g.add(base);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.58, 2.15), cabinMat);
    cabin.position.set(0, 1.15, -0.15);
    g.add(cabin);

    const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-0.92, 1.25], [0.92, 1.25], [-0.92, -1.25], [0.92, -1.25]]) {
      const w = new THREE.Mesh(wGeo, wheelMat);
      w.position.set(wx, 0.32, wz);
      g.add(w);
    }

    const headMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.08), headMat);
    hlL.position.set(-0.62, 0.62, 2.09);
    const hlR = hlL.clone(); hlR.position.x = 0.62;
    const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.08), tailMat);
    tlL.position.set(-0.62, 0.65, -2.09);
    const tlR = tlL.clone(); tlR.position.x = 0.62;
    g.add(hlL, hlR, tlL, tlR);

    return g;
  }

  function createPedMesh(shirtHex) {
    const g = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b191, roughness: 0.65 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.8 });
    const pantMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), skinMat);
    head.position.y = 1.54;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.155, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.position.y = 1.56;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.56, 8), shirtMat);
    torso.position.y = 1.12;

    const legGeo = new THREE.CylinderGeometry(0.065, 0.055, 0.72, 6);
    legGeo.translate(0, -0.36, 0);
    const legL = new THREE.Mesh(legGeo, pantMat); legL.position.set(0.09, 0.82, 0);
    const legR = new THREE.Mesh(legGeo, pantMat); legR.position.set(-0.09, 0.82, 0);

    const armGeo = new THREE.CylinderGeometry(0.048, 0.042, 0.52, 6);
    armGeo.translate(0, -0.26, 0);
    const armL = new THREE.Mesh(armGeo, shirtMat); armL.position.set(0.22, 1.34, 0);
    const armR = new THREE.Mesh(armGeo, shirtMat); armR.position.set(-0.22, 1.34, 0);

    g.add(head, hair, torso, legL, legR, armL, armR);
    g.userData = { legL, legR, armL, armR };
    return g;
  }

  window.SindaeTraffic = class SindaeTraffic {
    constructor(scene, world) {
      this.scene = scene;
      this.world = world;
      this.cars = [];
      this.peds = [];
      this.initialized = false;
    }

    tryInit() {
      if (this.initialized) return;
      if (this.world.allDrivableRoads.length < 3) return;
      this.initialized = true;

      // Spawn up to 7 cars on long drivable roads
      const goodRoads = this.world.allDrivableRoads.filter(r => {
        let len = 0;
        for (let i = 0; i < r.pts.length - 1; i++) len += Math.hypot(r.pts[i+1][0] - r.pts[i][0], r.pts[i+1][1] - r.pts[i][1]);
        return len > 45;
      });
      const carCount = Math.min(7, goodRoads.length);
      for (let i = 0; i < carCount; i++) {
        const rd = goodRoads[(i * 3) % goodRoads.length];
        const mesh = createCarMesh(CAR_COLORS[i % CAR_COLORS.length]);
        this.scene.add(mesh);
        this.cars.push({
          mesh, pts: rd.pts, seg: 0, t: (i * 0.17) % 1,
          dir: i % 2 === 0 ? 1 : -1,
          speed: 7.5 + (i % 3) * 2.2,
          laneOff: Math.min(1.9, rd.w * 0.24),
        });
      }

      // Spawn up to 9 pedestrians on footways (or roadside sidewalks)
      const paths = this.world.allFootways.length >= 4 ? this.world.allFootways : goodRoads;
      const pedCount = Math.min(9, paths.length);
      for (let i = 0; i < pedCount; i++) {
        const fw = paths[(i * 5) % paths.length];
        const mesh = createPedMesh(PED_COLORS[i % PED_COLORS.length]);
        this.scene.add(mesh);
        this.peds.push({
          mesh, pts: fw.pts, seg: 0, t: (i * 0.23) % 1,
          dir: i % 2 === 0 ? 1 : -1,
          speed: 1.3 + (i % 3) * 0.25,
          phase: i * 1.3,
          sideOff: fw.drivable ? (fw.w * 0.5 + 0.85) : 0,
        });
      }
    }

    stepAgent(a, dt, laneOff) {
      const pts = a.pts;
      if (pts.length < 2) return;
      const i0 = a.seg;
      const i1 = a.dir > 0 ? i0 + 1 : i0 - 1;
      if (i1 < 0 || i1 >= pts.length) {
        a.dir *= -1;
        a.seg = Math.max(0, Math.min(pts.length - 1, a.seg));
        return;
      }
      const p0 = pts[i0], p1 = pts[i1];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const L = Math.hypot(dx, dz) || 1;
      a.t += (a.speed * dt) / L;
      if (a.t >= 1) {
        a.t = 0;
        a.seg = i1;
        if (a.seg === 0 || a.seg === pts.length - 1) a.dir *= -1;
      }
      const ux = dx / L, uz = dz / L;
      const nx = -uz, nz = ux;
      const x = p0[0] + dx * a.t + nx * laneOff;
      const z = p0[1] + dz * a.t + nz * laneOff;
      a.mesh.position.set(x, 0.03, z);
      a.mesh.rotation.y = Math.atan2(ux, uz);
    }

    update(dt) {
      this.tryInit();
      for (const c of this.cars) {
        this.stepAgent(c, dt, c.laneOff);
      }
      for (const p of this.peds) {
        this.stepAgent(p, dt, p.sideOff);
        p.phase += dt * 6.5;
        const s = Math.sin(p.phase);
        const u = p.mesh.userData;
        u.legL.rotation.x = s * 0.45;
        u.legR.rotation.x = -s * 0.45;
        u.armL.rotation.x = -s * 0.35;
        u.armR.rotation.x = s * 0.35;
      }
    }
  };
})();
