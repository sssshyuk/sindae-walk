(function() {
  // Helper: build flat ribbon geometry along polyline (x, z) with given width and y
  function buildRibbonGeo(pts, width, y, uvScale) {
    const hw = width * 0.5;
    const pos = [], norm = [], uvs = [], idx = [];
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      if (i > 0) dist += Math.hypot(x - pts[i-1][0], z - pts[i-1][1]);
      let dx = 0, dz = 0;
      if (i === 0) {
        dx = pts[1][0] - x; dz = pts[1][1] - z;
      } else if (i === pts.length - 1) {
        dx = x - pts[i-1][0]; dz = z - pts[i-1][1];
      } else {
        const ax = x - pts[i-1][0], az = z - pts[i-1][1];
        const al = Math.hypot(ax, az) || 1;
        const bx = pts[i+1][0] - x, bz = pts[i+1][1] - z;
        const bl = Math.hypot(bx, bz) || 1;
        dx = ax/al + bx/bl; dz = az/al + bz/bl;
      }
      const dl = Math.hypot(dx, dz) || 1;
      const nx = -dz / dl, nz = dx / dl;
      pos.push(x + nx * hw, y, z + nz * hw);
      pos.push(x - nx * hw, y, z - nz * hw);
      norm.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, dist * (uvScale || 0.1), 1, dist * (uvScale || 0.1));
      if (i < pts.length - 1) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    return geo;
  }

  function mergeGeos(geos) {
    if (!geos.length) return null;
    let totalV = 0, totalI = 0;
    for (const g of geos) {
      totalV += g.attributes.position.count;
      totalI += g.index ? g.index.count : g.attributes.position.count;
    }
    const pos = new Float32Array(totalV * 3);
    const norm = new Float32Array(totalV * 3);
    const uvs = new Float32Array(totalV * 2);
    const idx = new Uint32Array(totalI);
    let vo = 0, io = 0;
    for (const g of geos) {
      const p = g.attributes.position.array;
      const n = g.attributes.normal.array;
      const u = g.attributes.uv ? g.attributes.uv.array : null;
      const vc = g.attributes.position.count;
      pos.set(p, vo * 3);
      norm.set(n, vo * 3);
      if (u) uvs.set(u, vo * 2);
      if (g.index) {
        const gi = g.index.array;
        for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
        io += gi.length;
      } else {
        for (let i = 0; i < vc; i++) idx[io + i] = vo + i;
        io += vc;
      }
      vo += vc;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  }

  // Extrude building walls + roof cleanly seated on ground (y=-0.15 to y=h)
  function buildBuildingParts(b) {
    const pts = b.pts;
    const h = b.h;
    const y0 = -0.15;
    const pos = [], norm = [], uvs = [], idx = [];
    const tileW = b.cat === 'apartments' ? 12.0 : 10.0;
    const tileH = b.cat === 'apartments' ? 12.0 : 11.0;

    let vi = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % pts.length];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      // Outward normal for CCW polygon in (x, z)
      const nx = -dz / len, nz = dx / len;
      const u1 = Math.max(0.5, len / tileW);
      const v1 = Math.max(0.5, h / tileH);
      pos.push(ax, y0, az, bx, y0, bz, bx, h, bz, ax, h, az);
      norm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
      uvs.push(0, 0, u1, 0, u1, v1, 0, v1);
      idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
      vi += 4;
    }
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    wallGeo.setIndex(idx);

    // Roof polygon via THREE.Shape
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
    shape.closePath();
    const roofGeo = new THREE.ShapeGeometry(shape);
    roofGeo.rotateX(-Math.PI / 2);
    roofGeo.translate(0, h + 0.02, 0);

    return { wallGeo, roofGeo };
  }

  // Rooftop parapet: low wall band just inside the roof edge (near buildings only).
  // Built from the actual footprint: each edge is offset inward, neighbouring offset
  // lines are intersected for the inner corners, and outlines that are tiny, degenerate,
  // clockwise-broken or self-intersecting are skipped instead of producing stray strips.
  function signedArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a * 0.5;
  }
  function segIntersect(a, b, c, d) {
    const cr = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  function selfIntersects(pts) {
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
        if (segIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
      }
    }
    return false;
  }
  function pointInPoly(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if ((zi > pt[1]) !== (zj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - zi) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }
  function buildParapetGeo(b) {
    const ph = 0.7, t = 0.3;
    let pts = [];
    for (const p of b.pts) {
      if (pts.length && Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) < 0.05) continue;
      pts.push([p[0], p[1]]);
    }
    if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) pts.pop();
    if (pts.length < 3) return null;
    if (signedArea(pts) < 0) pts.reverse();          // work with CCW outlines
    const area = signedArea(pts);
    if (area < 12) return null;                       // tiny footprint
    if (selfIntersects(pts)) return null;
    const n = pts.length;
    const h = b.h;
    // inward-offset edge lines (CCW: inward normal = left normal = (-dz, dx))
    const lines = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], c = pts[(i + 1) % n];
      const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 0.05) return null;
      const nx = -dz / L, nz = dx / L;
      lines.push({ px: a[0] + nx * t, pz: a[1] + nz * t, dx: dx / L, dz: dz / L, nx, nz });
    }
    const inner = [];
    for (let i = 0; i < n; i++) {
      const l1 = lines[(i - 1 + n) % n], l2 = lines[i];
      const den = l1.dx * l2.dz - l1.dz * l2.dx;
      let q;
      if (Math.abs(den) < 1e-4) {
        q = [pts[i][0] + l2.nx * t, pts[i][1] + l2.nz * t];
      } else {
        const rx = l2.px - l1.px, rz = l2.pz - l1.pz;
        const s = (rx * l2.dz - rz * l2.dx) / den;
        q = [l1.px + l1.dx * s, l1.pz + l1.dz * s];
      }
      const miter = Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]);
      if (!isFinite(miter) || miter > t * 3.0) return null;   // spike at a sharp corner
      if (!pointInPoly(q, pts)) return null;                  // offset went outside
      inner.push(q);
    }
    const innerArea = signedArea(inner);
    if (!(innerArea > 0) || innerArea > area) return null;
    if (selfIntersects(inner)) return null;
    // inner edges must not cross the outer outline
    for (let i = 0; i < n; i++) {
      const a = inner[i], c = inner[(i + 1) % n];
      if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 0.05) return null;
      for (let j = 0; j < n; j++) {
        if (segIntersect(a, c, pts[j], pts[(j + 1) % n])) return null;
      }
    }

    const pos = [], norm = [], idx = [];
    let vi = 0;
    const tri = (a, bb, c) => {
      pos.push(...a, ...bb, ...c);
      const ux = bb[0] - a[0], uy = bb[1] - a[1], uz = bb[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      for (let k = 0; k < 3; k++) norm.push(nx, ny, nz);
      idx.push(vi, vi + 1, vi + 2);
      vi += 3;
    };
    // quad a-b-c-d, flipped if needed so its normal points along (wx, wy, wz)
    const quad = (a, bb, c, d, wx, wy, wz) => {
      const ux = bb[0] - a[0], uy = bb[1] - a[1], uz = bb[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * wx + ny * wy + nz * wz >= 0) { tri(a, bb, c); tri(a, c, d); }
      else { tri(a, c, bb); tri(a, d, c); }
    };
    const yb = h - 0.04, yt = h + ph, yi = h + 0.01;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = pts[i], bq = pts[j], ia = inner[i], ib = inner[j];
      const omx = (a[0] + bq[0]) * 0.5, omz = (a[1] + bq[1]) * 0.5;
      const imx = (ia[0] + ib[0]) * 0.5, imz = (ia[1] + ib[1]) * 0.5;
      const ox = omx - imx, oz = omz - imz;   // from inner band toward outside
      // outer face (flush with the wall, faces outward)
      quad([a[0], yb, a[1]], [bq[0], yb, bq[1]], [bq[0], yt, bq[1]], [a[0], yt, a[1]], ox, 0, oz);
      // top of the parapet
      quad([a[0], yt, a[1]], [bq[0], yt, bq[1]], [ib[0], yt, ib[1]], [ia[0], yt, ia[1]], 0, 1, 0);
      // inner face (faces the roof inside)
      quad([ia[0], yi, ia[1]], [ib[0], yi, ib[1]], [ib[0], yt, ib[1]], [ia[0], yt, ia[1]], -ox, 0, -oz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    g.setIndex(idx);
    return g;
  }

  function isConvex(pts) {
    const n = pts.length;
    let sign = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], c = pts[(i + 2) % n];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) < 1e-6) continue;
      const s = cr > 0 ? 1 : -1;
      if (sign === 0) sign = s; else if (s !== sign) return false;
    }
    return true;
  }

  function buildFlatPolyGeo(pts, y, uvScale) {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, 0);
    if (uvScale) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
      }
    }
    return geo;
  }

  window.SindaeWorld = class SindaeWorld {
    constructor(scene, mats, manifest) {
      this.scene = scene;
      this.mats = mats;
      this.manifest = manifest;
      this.chunksGroup = new THREE.Group();
      this.farGroup = new THREE.Group();
      this.scene.add(this.chunksGroup);
      this.scene.add(this.farGroup);

      this.loadedChunks = new Map();   // id -> { group, data, colliders }
      this.loadingChunks = new Set();
      this.farMeshes = new Map();      // chunkId -> THREE.Mesh
      this.loadedBytes = 0;
      this.allDrivableRoads = [];
      this.allFootways = [];
      this.nightSprites = [];

      // Base ground plane covering entire Sindae district + horizon margin
      const groundGeo = new THREE.PlaneGeometry(4200, 4200);
      groundGeo.rotateX(-Math.PI / 2);
      const gTex = mats.groundTex.clone(); gTex.needsUpdate = true; gTex.repeat.set(300, 300);
      const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: gTex, roughness: 0.98, metalness: 0.0 });
      this.ground = new THREE.Mesh(groundGeo, groundMat);
      this.ground.position.y = -0.08; // keep base ground below sidewalk so it does not cover the apron
      this.ground.receiveShadow = true;
      this.scene.add(this.ground);
    }

    initFarLod(farLodRows) {
      // Simplified distant buildings that keep their real footprint, a tinted window-grid
      // facade and a non-white colour. Hidden per chunk once the full-detail chunk loads.
      const byChunk = {};
      for (const row of farLodRows) {
        if (!byChunk[row.c]) byChunk[row.c] = [];
        byChunk[row.c].push(row);
      }
      const TINT = {
        a: [[0.80,0.78,0.72],[0.74,0.78,0.82],[0.84,0.80,0.72],[0.76,0.75,0.72],[0.83,0.76,0.68],[0.76,0.80,0.78]],
        c: [[0.74,0.72,0.68],[0.70,0.73,0.77],[0.77,0.73,0.66],[0.72,0.69,0.66],[0.69,0.72,0.74],[0.78,0.75,0.70]],
        p: [[0.76,0.72,0.66],[0.72,0.74,0.76],[0.78,0.74,0.68],[0.72,0.70,0.68],[0.70,0.73,0.74],[0.78,0.75,0.70]],
        h: [[0.78,0.68,0.58],[0.80,0.78,0.72],[0.74,0.62,0.52],[0.78,0.75,0.70],[0.76,0.64,0.55],[0.80,0.76,0.70]],
      };
      for (const [cid, rows] of Object.entries(byChunk)) {
        const pos = [], norm = [], uvs = [], cols = [], idx = [];
        let vi = 0;
        for (const r of rows) {
          const pts = r.pts, h = r.h;
          const tint = (TINT[r.k] || TINT.c)[r.p % 6];
          const tileW = r.k === 'a' ? 12.0 : 10.0, tileH = r.k === 'a' ? 12.0 : 11.0;
          for (let i = 0; i < pts.length; i++) {
            const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
            const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
            if (len < 0.1) continue;
            const nx = -dz / len, nz = dx / len;
            const u1 = Math.max(0.5, len / tileW), v1 = Math.max(0.5, h / tileH);
            pos.push(ax, -0.15, az, bx, -0.15, bz, bx, h, bz, ax, h, az);
            for (let k = 0; k < 4; k++) { norm.push(nx, 0, nz); cols.push(tint[0], tint[1], tint[2]); }
            uvs.push(0, 0, u1, 0, u1, v1, 0, v1);
            idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
            vi += 4;
          }
          const shape = new THREE.Shape();
          shape.moveTo(pts[0][0], -pts[0][1]);
          for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
          shape.closePath();
          const rg = new THREE.ShapeGeometry(shape);
          rg.rotateX(-Math.PI / 2);
          const rp = rg.attributes.position, ri = rg.index;
          for (let i = 0; i < rp.count; i++) {
            pos.push(rp.getX(i), h + 0.02, rp.getZ(i));
            norm.push(0, 1, 0); uvs.push(0, 0);
            cols.push(tint[0] * 0.62, tint[1] * 0.62, tint[2] * 0.62);
          }
          for (let i = 0; i < ri.count; i++) idx.push(ri.getX(i) + vi);
          vi += rp.count;
          rg.dispose();
        }
        if (!vi) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
        geo.setIndex(idx);
        const m = new THREE.Mesh(geo, this.mats.farLodMat);
        this.farGroup.add(m);
        this.farMeshes.set(cid, m);
      }
    }

    chunkRectDist(cm, px, pz) {
      const hw = this.manifest.chunkSize.w * 0.5, hh = this.manifest.chunkSize.h * 0.5;
      const dx = Math.max(Math.abs(px - cm.cx) - hw, 0);
      const dz = Math.max(Math.abs(pz - cm.cz) - hh, 0);
      return Math.hypot(dx, dz);
    }

    async updateStreaming(px, pz, loadRadius = 380, unloadRadius = 760) {
      const promises = [];
      for (const cm of this.manifest.chunks) {
        // distance to the chunk rectangle, so neighbouring chunks that hold nearby
        // buildings are loaded in full detail instead of showing as far-LOD boxes
        const d = this.chunkRectDist(cm, px, pz);
        if (d < loadRadius) {
          if (!this.loadedChunks.has(cm.id) && !this.loadingChunks.has(cm.id)) {
            promises.push(this.loadChunk(cm));
          }
        } else if (d > unloadRadius && this.loadedChunks.has(cm.id)) {
          this.unloadChunk(cm.id);
        }
      }
      if (promises.length) await Promise.all(promises);
    }

    async loadChunk(cm) {
      this.loadingChunks.add(cm.id);
      try {
        const resp = await fetch(cm.file);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const data = await resp.json();
        this.loadedBytes += cm.bytes || 0;
        const built = this.buildChunkGroup(data, cm.id);
        this.chunksGroup.add(built.group);
        this.loadedChunks.set(cm.id, built);
        const farM = this.farMeshes.get(cm.id);
        if (farM) farM.visible = false;
        // Feed road/footway lists for traffic
        for (const r of data.roads) {
          if (r.drivable && r.w >= 6.5 && r.pts.length >= 2) this.allDrivableRoads.push(r);
          if (!r.drivable && r.pts.length >= 2) this.allFootways.push(r);
        }
      } finally {
        this.loadingChunks.delete(cm.id);
      }
    }

    unloadChunk(cid) {
      const entry = this.loadedChunks.get(cid);
      if (!entry) return;
      this.chunksGroup.remove(entry.group);
      entry.group.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
      });
      this.loadedChunks.delete(cid);
      const farM = this.farMeshes.get(cid);
      if (farM) farM.visible = true;
    }

    buildChunkGroup(data, chunkId) {
      const group = new THREE.Group();
      const colliders = [];

      // 1. Parks, woods, pitches
      const parkGeos = [], woodGeos = [], pitchGeos = [];
      for (const pk of data.parks) {
        const g = buildFlatPolyGeo(pk.pts, 0.008, 0.06);
        if (pk.kind === 'wood') woodGeos.push(g);
        else if (pk.kind === 'pitch') pitchGeos.push(g);
        else parkGeos.push(g);
      }
      const addMerged = (geos, mat, recvShadow) => {
        const m = mergeGeos(geos);
        if (!m) return;
        const mesh = new THREE.Mesh(m, mat);
        if (recvShadow) mesh.receiveShadow = true;
        group.add(mesh);
      };
      addMerged(parkGeos, this.mats.parkMat, true);
      addMerged(woodGeos, this.mats.woodMat, true);
      addMerged(pitchGeos, this.mats.pitchMat, true);

      // OSM landuse / amenity areas: apartment-complex grounds, parking, school grounds,
      // construction sites, golf course, heath. Drawn just above the bare-ground base.
      const landBuckets = {};
      for (const L of (data.lands || [])) {
        if (!L.pts || L.pts.length < 3) continue;
        (landBuckets[L.kind] = landBuckets[L.kind] || []).push(buildFlatPolyGeo(L.pts, L.kind === 'parking' ? 0.012 : 0.005, L.kind === 'parking' ? 0.12 : 0.05));
      }
      for (const [kind, geos] of Object.entries(landBuckets)) {
        addMerged(geos, this.mats.landMats[kind] || this.mats.landMats.grounds, true);
      }

      // 2. Water polygons & streams
      const waterGeos = [];
      for (const w of data.waters) waterGeos.push(buildFlatPolyGeo(w.pts, 0.014, 0.05));
      for (const st of data.streams) waterGeos.push(buildRibbonGeo(st.pts, st.w, 0.014, 0.05));
      addMerged(waterGeos, this.mats.waterMat, false);

      // 3. Roads, sidewalks & lane markings
      const roadGeos = [], swGeos = [], centerGeos = [], dashGeos = [];
      for (const r of data.roads) {
        if (r.drivable) {
          // Sidewalk apron slightly wider than asphalt
          if (r.w >= 6.0) swGeos.push(buildRibbonGeo(r.pts, r.w + 2.8, 0.016, 0.2));
          roadGeos.push(buildRibbonGeo(r.pts, r.w, 0.032, 0.12));
          // Yellow center line on wider roads
          if (r.w >= 8.5) centerGeos.push(buildRibbonGeo(r.pts, 0.22, 0.042, 0.1));
        } else {
          swGeos.push(buildRibbonGeo(r.pts, r.w, 0.022, 0.25));
        }
      }
      addMerged(swGeos, this.mats.sidewalkMat, true);
      addMerged(roadGeos, this.mats.roadMat, true);
      addMerged(centerGeos, this.mats.centerLineMat, false);

      // 4. Crosswalks
      const cwGeos = [];
      for (const cw of data.crosswalks) {
        const stripes = Math.max(3, Math.floor(cw.w / 1.1));
        const start = -((stripes - 1) * 0.5) * 0.95;
        for (let s = 0; s < stripes; s++) {
          const g = new THREE.PlaneGeometry(0.45, 2.8);
          g.rotateX(-Math.PI / 2);
          g.translate(start + s * 0.95, 0, 0);
          g.rotateY(cw.a);
          g.translate(cw.x, 0.046, cw.z);
          cwGeos.push(g);
        }
      }
      addMerged(cwGeos, this.mats.laneMat, false);

      // 5. Buildings (merged per category+palette for low draw calls!)
      const wallBuckets = {};
      const roofGeos = [];
      for (const b of data.buildings) {
        const { wallGeo, roofGeo } = buildBuildingParts(b);
        const key = b.cat + '_' + b.pal;
        if (!wallBuckets[key]) wallBuckets[key] = { cat: b.cat, pal: b.pal, geos: [] };
        wallBuckets[key].geos.push(wallGeo);
        roofGeos.push(roofGeo);
        if (b.h >= 6.0) { const pg = buildParapetGeo(b); if (pg) roofGeos.push(pg); }
        colliders.push({ minx: b.minx, maxx: b.maxx, minz: b.minz, maxz: b.maxz, pts: b.pts });

        // Fictional Korean shop signboard on ground-floor facade of commercial buildings
        if (b.sign && b.pts.length >= 2) {
          // Pick longest facade edge
          let bestI = 0, bestL = 0;
          for (let i = 0; i < b.pts.length; i++) {
            const p0 = b.pts[i], p1 = b.pts[(i + 1) % b.pts.length];
            const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
            if (L > bestL) { bestL = L; bestI = i; }
          }
          if (bestL >= 5.0) {
            const p0 = b.pts[bestI], p1 = b.pts[(bestI + 1) % b.pts.length];
            const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
            const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
            const nx = -dz / bestL, nz = dx / bestL;
            const sw = Math.min(5.2, bestL * 0.55);
            const signGeo = new THREE.PlaneGeometry(sw, 1.25);
            const signMesh = new THREE.Mesh(signGeo, this.mats.getSignMaterial(b.sign, b.id));
            signMesh.position.set(mx + nx * 0.14, 3.3, mz + nz * 0.14);
            signMesh.rotation.y = Math.atan2(nx, nz);
            group.add(signMesh);
          }
        }
      }
      for (const bk of Object.values(wallBuckets)) {
        const merged = mergeGeos(bk.geos);
        if (!merged) continue;
        const matList = this.mats.facadeMats[bk.cat] || this.mats.facadeMats.commercial;
        const mesh = new THREE.Mesh(merged, matList[bk.pal % matList.length]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      addMerged(roofGeos, this.mats.roofMat, false);


      // Decorative urban ground on land with no mapped OSM use.
      // Placement is precomputed deterministically (scripts/build_dressing.py).
      {
        const dress = (data.dressing || []);
        if (dress.length) {
          const pos = [], col = [], idx = [];
          const pushV = (x, y, z, c) => {
            pos.push(x, y, z);
            col.push(c[0], c[1], c[2]);
            return pos.length / 3 - 1;
          };
          const quad = (pts, y, c) => {
            const b = pos.length / 3;
            for (const p of pts) pushV(p[0], y, p[1], c);
            idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
          };
          const box = (cx, cz, ax, az, px, pz, hw, hd, y0, y1, c) => {
            const corners = [];
            for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
              corners.push([cx + ax*sx*hw + px*sz*hd, cz + az*sx*hw + pz*sz*hd]);
            }
            quad(corners, y1, c);
            for (let i = 0; i < 4; i++) {
              const a = corners[i], b = corners[(i + 1) % 4];
              const base = pos.length / 3;
              pushV(a[0], y0, a[1], c); pushV(b[0], y0, b[1], c);
              pushV(b[0], y1, b[1], c); pushV(a[0], y1, a[1], c);
              idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
            }
          };
          const bevelBox = (cx, cz, ax, az, px, pz, hw, hd, y0, y1, bev, c) => {
            const b = Math.min(bev, hw * 0.25, hd * 0.25, (y1 - y0) * 0.45);
            const ring = (scaleH, scaleD, y) => {
              const pts = [];
              for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
                pts.push([cx + ax*sx*hw*scaleH + px*sz*hd*scaleD, cz + az*sx*hw*scaleH + pz*sz*hd*scaleD]);
              }
              return pts;
            };
            const bot = ring(1, 1, y0);
            const mid = ring(1, 1, y1 - b);
            const top = ring(1 - b / Math.max(hw, 0.01), 1 - b / Math.max(hd, 0.01), y1);
            quad(top, y1, c);
            const bands = [[bot, y0, mid, y1 - b], [mid, y1 - b, top, y1]];
            for (const [ra, ya, rb, yb] of bands) {
              for (let i = 0; i < 4; i++) {
                const a0 = ra[i], a1 = ra[(i + 1) % 4];
                const b0 = rb[i], b1 = rb[(i + 1) % 4];
                const base = pos.length / 3;
                pushV(a0[0], ya, a0[1], c); pushV(a1[0], ya, a1[1], c);
                pushV(b1[0], yb, b1[1], c); pushV(b0[0], yb, b0[1], c);
                idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
              }
            }
          };
          const blob = (cx, cy, cz, rx, ry, rz, seed) => {
            // octahedron-like blob, 8 faces, with slight radial noise
            const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
            const ids = [];
            for (let i = 0; i < dirs.length; i++) {
              const d = dirs[i];
              const n = 0.86 + 0.22 * Math.abs(Math.sin(seed * 17.1 + i * 2.7));
              const shade = 0.92 + 0.12 * Math.abs(Math.sin(seed * 9.3 + i));
              ids.push(pushV(cx + d[0]*rx*n, cy + d[1]*ry*n, cz + d[2]*rz*n, [0.16*shade, 0.40*shade, 0.15*shade]));
            }
            const faces = [[0,2,4],[2,1,4],[1,3,4],[3,0,4],[2,0,5],[1,2,5],[3,1,5],[0,3,5]];
            for (const f of faces) idx.push(ids[f[0]], ids[f[1]], ids[f[2]]);
          };
          const C = {
            asphalt: [0.22, 0.23, 0.25],
            line: [0.86, 0.86, 0.82],
            plaza: [0.62, 0.60, 0.56],
            plazaEdge: [0.50, 0.48, 0.45],
            planter: [0.46, 0.38, 0.30],
            soil: [0.28, 0.42, 0.22],
            wall: [0.55, 0.52, 0.48],
          };
          for (const it of dress) {
            const ax = Math.sin(it.a), az = Math.cos(it.a);
            const px = Math.cos(it.a), pz = -Math.sin(it.a);
            const corner = (sx, sz, hw, hd) => [it.x + ax*sx*hw + px*sz*hd, it.z + az*sx*hw + pz*sz*hd];
            const rect = (hw, hd, y, c, ox, oz) => {
              const cx = it.x + (ox || 0), cz = it.z + (oz || 0);
              const pts = [];
              for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
                pts.push([cx + ax*sx*hw + px*sz*hd, cz + az*sx*hw + pz*sz*hd]);
              }
              quad(pts, y, c);
            };
            if (it.k === 'parking') {
              rect(it.hw, it.hd, 0.006, C.asphalt);
              const stalls = Math.max(2, Math.floor((it.hw * 2) / 2.6));
              for (let s = 0; s <= stalls; s++) {
                const u = -it.hw + 0.35 + s * ((it.hw * 2 - 0.7) / stalls);
                const x0 = it.x + ax * u, z0 = it.z + az * u;
                const hwL = 0.09, hdL = it.hd * 0.82;
                const pts = [];
                for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
                  pts.push([x0 + ax*sx*hwL + px*sz*hdL, z0 + az*sx*hwL + pz*sz*hdL]);
                }
                quad(pts, 0.010, C.line);
              }
            } else if (it.k === 'plaza') {
              // verge paving sits above the sidewalk apron (y 0.016) so it is not hidden
              const py = it.v ? 0.024 : 0.005;
              const pey = it.v ? 0.028 : 0.008;
              rect(it.hw, it.hd, py, C.plaza);
              rect(it.hw * 0.86, it.hd * 0.82, pey, C.plazaEdge);
            } else {
              bevelBox(it.x, it.z, ax, az, px, pz, it.hw, it.hd, 0.0, 0.42, 0.08, C.planter);
              box(it.x, it.z, ax, az, px, pz, it.hw * 0.78, it.hd * 0.68, 0.40, 0.50, C.soil);
              // rounded shrub clumps: merged low-poly blobs with slight noise
              const shrubN = it.hw < 2.2 ? 2 : 3;
              for (let si = 0; si < shrubN; si++) {
                const u = shrubN === 2 ? (si === 0 ? -0.32 : 0.32) : (-0.45 + si * 0.45);
                const cx = it.x + ax * u * it.hw;
                const cz = it.z + az * u * it.hw;
                const seed = Math.abs(Math.sin(it.x * 12.9898 + it.z * 78.233 + si * 3.1));
                blob(cx, 0.62, cz, 0.48 + seed * 0.08, 0.34 + seed * 0.06, 0.42 + seed * 0.05, seed);
                blob(cx + ax * 0.16, 0.74, cz + az * 0.16, 0.30, 0.24, 0.28, seed + 0.4);
              }
            }
            if (it.f) {
              // low wall along the edge farthest from the road side is unknown; use +perp edge
              const off = it.hd + 0.28;
              const cx = it.x + px * off, cz = it.z + pz * off;
              box(cx, cz, ax, az, px, pz, it.hw * 0.96, 0.11, 0.0, 0.62, C.wall);
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
          geo.setIndex(idx);
          geo.computeVertexNormals();
          const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      }

      // 6. Trees (InstancedMesh for crisp mobile performance)
      if (data.trees.length) {
        const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 2.2, 6);
        trunkGeo.translate(0, 1.1, 0);
        const g1 = new THREE.IcosahedronGeometry(1.55, 1); g1.scale(1.05, 0.95, 1.05); g1.translate(0, 3.1, 0);
        const g2 = new THREE.IcosahedronGeometry(1.15, 1); g2.translate(0.55, 3.85, 0.35);
        const g3 = new THREE.IcosahedronGeometry(1.05, 1); g3.translate(-0.55, 3.7, -0.3);
        const leafGeo = mergeGeos([g1, g2, g3]);
        const tInst = new THREE.InstancedMesh(trunkGeo, this.mats.trunkMat, data.trees.length);
        const lInst = new THREE.InstancedMesh(leafGeo, this.mats.leafMat, data.trees.length);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < data.trees.length; i++) {
          const tr = data.trees[i];
          dummy.position.set(tr.x, 0, tr.z);
          dummy.rotation.set(0, (i * 1.7) % 6.28, 0);
          dummy.scale.setScalar(tr.s);
          dummy.updateMatrix();
          tInst.setMatrixAt(i, dummy.matrix);
          lInst.setMatrixAt(i, dummy.matrix);
        }
        tInst.instanceMatrix.needsUpdate = true;
        lInst.instanceMatrix.needsUpdate = true;
        lInst.castShadow = false;
        group.add(tInst, lInst);
      }

      // 7. Streetlights (InstancedMesh poles + lamp heads + night glow sprites)
      if (data.streetlights.length) {
        const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 6.2, 6);
        poleGeo.translate(0, 3.1, 0);
        const lampGeo = new THREE.BoxGeometry(0.55, 0.18, 0.26);
        lampGeo.translate(0, 6.15, 0.45);
        const pInst = new THREE.InstancedMesh(poleGeo, this.mats.poleMat, data.streetlights.length);
        const hInst = new THREE.InstancedMesh(lampGeo, this.mats.lampMat, data.streetlights.length);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < data.streetlights.length; i++) {
          const sl = data.streetlights[i];
          dummy.position.set(sl.x, 0, sl.z);
          dummy.rotation.set(0, sl.a, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          pInst.setMatrixAt(i, dummy.matrix);
          hInst.setMatrixAt(i, dummy.matrix);

          // Lightweight night halo sprite (every 2nd lamp to keep sprites lean)
          if (i % 2 === 0) {
            const sp = new THREE.Sprite(this.mats.glowMat);
            sp.position.set(sl.x + Math.sin(sl.a) * 0.45, 6.05, sl.z + Math.cos(sl.a) * 0.45);
            sp.scale.set(6.5, 6.5, 1);
            group.add(sp);
          }
        }
        pInst.instanceMatrix.needsUpdate = true;
        hInst.instanceMatrix.needsUpdate = true;
        group.add(pInst, hInst);
      }

      return { group, data, colliders };
    }

    // Check if (x, z) collides with any loaded building footprint (with radius pad)
    collidesBuilding(x, z, pad = 0.65) {
      for (const entry of this.loadedChunks.values()) {
        for (const c of entry.colliders) {
          if (x < c.minx - pad || x > c.maxx + pad || z < c.minz - pad || z > c.maxz + pad) continue;
          // Point-in-polygon
          const pts = c.pts;
          let inside = false;
          for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const xi = pts[i][0], zi = pts[i][1];
            const xj = pts[j][0], zj = pts[j][1];
            if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi + 1e-9) + xi)) {
              inside = !inside;
            }
          }
          if (inside) return true;
        }
      }
      return false;
    }

    getNearestRoadName(x, z) {
      let best = '', bestD = 55;
      for (const entry of this.loadedChunks.values()) {
        for (const r of entry.data.roads) {
          if (!r.name) continue;
          const p = r.pts[Math.floor(r.pts.length / 2)];
          const d = Math.hypot(p[0] - x, p[1] - z);
          if (d < bestD) { bestD = d; best = r.name; }
        }
      }
      return best ? ('순천 신대지구 · ' + best) : '전남 순천시 해룡면 신대리';
    }
  };
})();
