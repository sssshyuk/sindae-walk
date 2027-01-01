import { streetProps, utilitySpan } from './street.js?v=3';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Reflector } from 'sindae/pipeline';

const WET_ROAD_REFLECTOR_SHADER = {
  name: 'WetRoadReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorldPos;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
      vec2 baseUv = vUv.xy / max(0.0001, vUv.w);

      // World-space wet puddle mask (low-roughness mirror puddles + damp asphalt sheen)
      float p1 = vnoise(vWorldPos.xz * 0.14);
      float p2 = vnoise(vWorldPos.xz * 0.37 + vec2(13.7, 7.3));
      float puddle = smoothstep(0.32, 0.68, p1 * 0.68 + p2 * 0.32);

      // Subtle asphalt micro-ripple horizontal distortion
      float ripple = (vnoise(vWorldPos.xz * 3.8) - 0.5) * mix(0.0045, 0.0012, puddle);

      // 9-tap vertical wet-road streak blur so signs and street-lights stretch vertically on the road!
      float spread = mix(0.048, 0.024, puddle);
      vec3 acc = vec3(0.0);
      float wsum = 0.0;
      for (int i = -4; i <= 4; i++) {
        float fi = float(i) / 4.0;
        float w = exp(-fi * fi * 1.45);
        vec2 suv = clamp(baseUv + vec2(ripple * (1.0 + abs(fi) * 0.5), fi * spread), vec2(0.002), vec2(0.998));
        vec3 s = texture2D(tDiffuse, suv).rgb;
        // Emphasize bright lights/signs in stretched vertical taps
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        float boost = 1.0 + smoothstep(0.45, 1.15, lum) * 0.75;
        acc += s * w * boost;
        wsum += w;
      }
      vec3 refl = (acc / wsum) * color;

      // Fresnel grazing-angle boost + distance fade
      vec3 V = normalize(cameraPosition - vWorldPos);
      float ndv = clamp(V.y, 0.0, 1.0);
      float fres = mix(0.36, 0.92, pow(1.0 - ndv, 2.2));
      float dist = length(cameraPosition.xz - vWorldPos.xz);
      float distFade = 1.0 - smoothstep(42.0, 120.0, dist);

      // Puddles reflect strongly; damp asphalt still carries subtle vertical streaks
      float alpha = clamp(mix(0.30, 0.76, puddle) * fres * distFade, 0.0, 0.80);
      gl_FragColor = vec4(refl, alpha);
    }
  `,
};


function normGeo(g, r = 1, gr = 1, b = 1) {
  let ng = g.index ? g.toNonIndexed() : g;
  if (!ng.attributes.normal) ng.computeVertexNormals();
  if (!ng.attributes.uv) {
    const cnt = ng.attributes.position.count;
    ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
  }
  if (!ng.attributes.color) {
    const cnt = ng.attributes.position.count;
    const cols = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) { cols[i*3] = r; cols[i*3+1] = gr; cols[i*3+2] = b; }
    ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  for (const k of Object.keys(ng.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') ng.deleteAttribute(k);
  }
  return ng;
}

function makeQuadWall(x0, z0, x1, z1, y0, y1, uScale, vScale, aoBot = 0.72, aoTop = 1.0, uvRect = null) {
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.05 || y1 <= y0) return null;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([
    x0, y0, z0,  x1, y0, z1,  x1, y1, z1,
    x0, y0, z0,  x1, y1, z1,  x0, y1, z0,
  ]);
  const nx = dz / len, nz = -dx / len;
  const nrm = new Float32Array([
    nx,0,nz, nx,0,nz, nx,0,nz,
    nx,0,nz, nx,0,nz, nx,0,nz,
  ]);
  let u0 = 0, u1 = len / uScale, v0 = 0, v1 = (y1 - y0) / vScale;
  if (uvRect) { [u0, v0, u1, v1] = uvRect; }
  const uv = new Float32Array([
    u0, v0,  u1, v0,  u1, v1,
    u0, v0,  u1, v1,  u0, v1,
  ]);
  const col = new Float32Array([
    aoBot,aoBot,aoBot,  aoBot,aoBot,aoBot,  aoTop,aoTop,aoTop,
    aoBot,aoBot,aoBot,  aoTop,aoTop,aoTop,  aoTop,aoTop,aoTop,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // The wall normal points outwards. Match the winding to that normal so
  // the near facade is drawn instead of the back wall of the building.
  g.setIndex([0,2,1,3,5,4]);
  return g.toNonIndexed();
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i+1) % pts.length];
    a += (x0 * z1 - x1 * z0);
  }
  return a * 0.5;
}

function makeFlatPoly(pts, y, uvScale = 6, colVal = 1.0) {
  if (!pts || pts.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
  shape.closePath();
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i*2] = pos.getX(i) / uvScale;
    uv[i*2+1] = pos.getZ(i) / uvScale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return normGeo(g, colVal, colVal, colVal);
}

function makeBoxGeo(w, h, d, cx, cy, cz, rotY = 0, aoBot = 0.80, aoTop = 1.0, uvRect = null) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (uvRect) {
    const [u0, v0, u1, v1] = uvRect;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    }
  }
  const ng = g.toNonIndexed();
  const pos = ng.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + h * 0.5) / Math.max(0.01, h);
    const v = aoBot + (aoTop - aoBot) * t;
    col[i*3] = v; col[i*3+1] = v; col[i*3+2] = v;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (rotY) ng.rotateY(rotY);
  ng.translate(cx, cy, cz);
  return normGeo(ng);
}

function tactileBlock(w,h,d,x,y,z,yaw) {
  const g = makeBoxGeo(w,h,d,x,y,z,yaw);
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setY(i,uv.getY(i)*Math.round(d/.3));
  return g;
}

function makeRibbon(pts, width, y, uvScale = 6, colVal = 1.0) {
  if (!pts || pts.length < 2) return null;
  const hw = width * 0.5;
  const positions = [];
  const uvs = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i+1];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = -dz / len * hw, nz = dx / len * hw;
    const u0 = acc / uvScale, u1 = (acc + len) / uvScale;
    const vw = width / uvScale;
    positions.push(
      x0 - nx, y, z0 - nz,  x0 + nx, y, z0 + nz,  x1 + nx, y, z1 + nz,
      x0 - nx, y, z0 - nz,  x1 + nx, y, z1 + nz,  x1 - nx, y, z1 - nz
    );
    uvs.push(0, u0,  vw, u0,  vw, u1,  0, u0,  vw, u1,  0, u1);
    acc += len;
  }
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return normGeo(g, colVal, colVal, colVal);
}

// Bake contact darkening into the opening sidewalk for mobile as well as PC.
// The geometry is subdivided only around the cabinet and planting bed.
function openingPavement(project) {
  const strips = [];
  const edges = [-.86,-.81,-.72,-.46,-.29,-.23,-.14,.22,.78,1.03,1.19,1.28,1.31,6.49,6.64,7,11.26];
  const rows = [-8,-1,1,1.6,1.86,1.98,2.04,5.6,5.8,5.86,6.54,6.6,6.8,9.2,9.3,9.58,10,59];
  for(let i=1;i<edges.length;i++) for(let j=1;j<rows.length;j++) {
    const r=edges[i-1], f=rows[j-1], w=edges[i]-r, d=rows[j]-f;
    const g = makeRibbon([project(r+w/2,f),project(r+w/2,f+d)],w,.03,2.05);
    const {color,uv} = g.attributes;
    for(let k=0;k<uv.count;k++) {
      const x=r+uv.getX(k)*2.05, y=f+uv.getY(k)*2.05;
      const dist=(a,b,c,e)=>Math.hypot(Math.max(Math.abs(x-a)-c,0),Math.max(Math.abs(y-b)-e,0));
      const light = 1-.36*Math.exp(-7*dist(3.89,5.62,2.6,3.6))
        -.46*Math.exp(-13*dist(-.52,6.2,.245,.38))-.21*Math.exp(-11*(x+.86));
      color.setXYZ(k,light,light,light);
      uv.setXY(k,(x+.86)/2.05,(y+8)/2.05);
    }
    strips.push(g);
  }
  const merged = mergeGeometries(strips);
  for(const g of strips) g.dispose();
  return merged;
}

// Keep one draw per material and tile. Reuse the vertex buffer while the
// player walks. Only the list of nearby triangles changes as cells enter view.
function mergeDetails(parts, webgpu) {
  const cells = new Map();
  for (const g of parts) {
    const p = g.attributes.position;
    const x = Math.floor(p.getX(0)/32)*32+16;
    const z = Math.floor(p.getZ(0)/32)*32+16;
    const id = x+','+z;
    if (!cells.has(id)) cells.set(id, { x, z, parts: [] });
    cells.get(id).parts.push(g);
  }
  const ranges = [], ordered = [];
  let total = 0;
  for (const {x,z,parts} of cells.values()) {
    const start = total;
    for (const g of parts) {
      ordered.push(g);
      total += g.attributes.position.count;
    }
    ranges.push({x,z,start,end:total});
  }
  const geo = mergeGeometries(ordered, false);
  const ids = total < 65536 ? new Uint16Array(total) : new Uint32Array(total);
  geo.setIndex(new THREE.BufferAttribute(ids,1).setUsage(webgpu ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage));
  geo.setDrawRange(0,0);
  return {geo,ranges,webgpu};
}

function updateDetails(batch, x, z, range) {
  if (batch.range === range && Math.hypot(x-batch.x,z-batch.z)<8) return;
  batch.x=x;
  batch.z=z;
  batch.range=range;
  const {geo, ranges} = batch;
  const index = geo.index;
  let n=0;
  for (const cell of ranges) {
    if ((cell.x-x)**2+(cell.z-z)**2 > (range+24)**2) continue;
    for (let i=cell.start; i<cell.end; i++) index.array[n++]=i;
  }
  geo.setDrawRange(0,n);
  batch.mesh.visible = n > 0;
  if (n) {
    index.clearUpdateRanges();
    // Three r170 expands GPU index buffers to 32-bit and misinterprets
    // partial upload lengths. Upload the full array only when cells change.
    if (!batch.webgpu) index.addUpdateRange(0,n);
    index.needsUpdate=true;
  }
}

function makeShrubGeo(cx, cy, cz, rx, ry, rz) {
  // Multi-angled alpha-cutout leafy bush cluster (matching trees — NO smooth green blobs!)
  const geos = [];
  const sz = Math.max(rx, rz) * 1.55;
  const count = 6;
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(sz, ry * 2.1);
    g.rotateY((i / count) * Math.PI);
    g.rotateX(((i % 3) - 1) * 0.28);
    g.translate(cx + Math.cos(i * 2.1) * rx * 0.22, cy + 0.08, cz + Math.sin(i * 2.1) * rz * 0.22);
    geos.push(normGeo(g));
  }
  const m = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return m;
}

export class WorldBuilder {
  constructor(scene, mats, manifest, treeModels) {
    this.scene = scene;
    this.wind = { value: 0 };
    this.instanceBatches = [];
    this.detailBatches = [];
    for (const model of treeModels) model.traverse(node => {
      if (!node.material?.name.includes('Leaf')) return;
      node.material.color.setHex(0x9da796);
      node.material.onBeforeCompile = shader => {
        shader.uniforms.windTime = this.wind;
        shader.vertexShader = 'uniform float windTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          float phase = dot(instanceMatrix[3].xz, vec2(.31,.18));
          transformed.x += .065*sin(windTime*1.7+phase+position.y*.65);
          transformed.z += .022*sin(windTime*3.2+phase+position.x);
        `);
      };
    });
    this.mats = mats;
    this.manifest = manifest;
    this.treeModels = treeModels || [];
    this.loadedChunks = new Map();
    this.loadingChunks = new Set();
    this.colliders = [];
    this.roadReflectors = [];
    this.debugOverlapLamps = [];
    this.roadReflectorVisible = false;
    this.drivableRoads = [];
    this.footPaths = [];
    this.allBuildings = [];

    this._buildBaseGround();
  }

  _buildBaseGround() {
    // Clean light-grey Korean urban concrete sidewalk flagstones (2.4m repeat per 4x4 flagstone tile!)
    const g = new THREE.PlaneGeometry(3600, 3600);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1500, uv.getY(i) * 1500);
    const m = new THREE.Mesh(normGeo(g), this.mats.sidewalk);
    m.position.y = -0.04;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  async loadFarLod() {
    const res = await fetch('./data/far_lod.json');
    const data = await res.json();
    const geos = [];
    for (const b of (data.buildings || [])) {
      geos.push(makeBoxGeo(b.w || 18, b.h || 20, b.d || 18, b.cx, (b.h || 20) * 0.5, b.cz, 0, 0.72, 1.0));
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      const mesh = new THREE.Mesh(merged, this.mats.farLodMat);
      mesh.name = 'FarLOD';
      this.farLodMesh = mesh;
      this.scene.add(mesh);
    }
  }

  updateVisibility(px, pz, tier) {
    // Compact nearby instances in place, retaining one draw per material per tile.
    const treeRange = {high: 300, medium: 205, low: 125}[tier];
    const propRange = {high: 168, medium: 112, low: 72}[tier];
    for (const b of this.detailBatches) updateDetails(b,px,pz,propRange);
    for (const grove of this.instanceBatches) {
      const range = grove.tree ? treeRange : propRange;
      if (grove.range === range && Math.hypot(px-grove.x,pz-grove.z)<8) continue;
      grove.range = range;
      grove.x = px;
      grove.z = pz;
      const {mesh, transforms} = grove;
      mesh.count = 0;
      for (let i=0; i<transforms.length; i+=16) {
        if (Math.hypot(transforms[i+12]-px,transforms[i+14]-pz) > range) continue;
        mesh.instanceMatrix.array.set(transforms.subarray(i,i+16),16*mesh.count++);
      }
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius += 0.15;
    }
    for (const ch of this.manifest.chunks) {
      const group = this.loadedChunks.get(ch.id);
      if (group) group.visible = Math.hypot(ch.cx-px,ch.cz-pz) <= 940;
    }
  }

  async ensureChunksNear(px, pz, radius = 920) {
    const tasks = [];
    for (const ch of this.manifest.chunks) {
      const dist = Math.hypot(ch.cx - px, ch.cz - pz);
      if (dist <= radius && !this.loadedChunks.has(ch.id) && !this.loadingChunks.has(ch.id)) {
        tasks.push(this.loadChunk(ch));
      }
    }
    if (tasks.length) await Promise.all(tasks);
  }

  async loadChunk(ch) {
    this.loadingChunks.add(ch.id);
    try {
      const res = await fetch('./' + ch.file);
      const data = await res.json();
      const group = this._buildChunkGroup(ch.id, data);
      this.scene.add(group);
      this.loadedChunks.set(ch.id, group);
    } finally {
      this.loadingChunks.delete(ch.id);
    }
  }

  _buildChunkGroup(id, data) {
    const group = new THREE.Group();
    group.name = 'Chunk_' + id;
    const props = streetProps(group, this.instanceBatches);
    const spX = this.manifest.spawn.x, spZ = this.manifest.spawn.z;

    const buckets = {
      apt0: [], apt1: [], aptDong: [],
      commUpper: [], commGround: [], commGroundInterior: [],
      house: [], pubMat: [], concrete: [],
      signs: [], darkMetal: [], lightMetal: [], utilBox: [], shelterGlass: [],
      benchWood: [], signRed: [], planterStone: [], shrubMat: [], schoolGround: [],
      asphalt: [], sidewalk: [], grass: [], curb: [], tactile: [],
      roadLineWhite: [], roadLineYellow: [], water: [],
      lampBulb: [], sigRed: [], sigGreen: [], lampPool: [], storeSpill: [], wetRefl: [], wetReflSign: [], wetPuddle: [], signGlow: [],
    };
    const pushG = (key, g) => { if (g) buckets[key].push(g); };

    // Metres right and forward from the opening landmark, as in the approved study.
    const { yaw } = this.manifest.spawn;
    const project = (r, f) => [
      spX - Math.cos(yaw)*r + Math.sin(yaw)*f,
      spZ + Math.sin(yaw)*r + Math.cos(yaw)*f
    ];
    const opening = data.roads?.some(r => r.id === 709885822);
    const extraTrees = [];
    if (opening) {
      const box = (bucket, r, f, bottom, w, h, d) => {
        const [x,z] = project(r,f);
        pushG(bucket, makeBoxGeo(w,h,d,x,bottom+h/2,z,yaw));
      };
      // One continuous walk surface replaces the overlapping plaza slabs.
      pushG('sidewalk', openingPavement(project));
      box('concrete',-.52,6.2,.03,.49,.12,.76);
      box('utilBox',-.52,6.2,.15,.42,.84,.68);
      box('darkMetal',-.52,6.2,.99,.47,.052,.73);
      for (const f of [6.015,6.365]) {
        box('utilBox',-.303,f,.19,.018,.755,.313);
        box('lightMetal',-.289,f+.10,.52,.018,.106,.027);
        for (let i=0;i<6;i++) box('darkMetal',-.29,f,.24+i*.029,.013,.011,.235);
      }
      for (const f of [8.15,9.87,11.59]) {
        const [x,z] = project(-.56,f);
        for (const [mat,r,h,y] of [['darkMetal',.081,.075,.066],['darkMetal',.057,.65,.415],
          ['roadLineYellow',.059,.056,.639],['lightMetal',.058,.018,.739]]) {
          pushG(mat,normGeo(new THREE.CylinderGeometry(r,r,h,12).translate(x,y,z)));
        }
      }
      for (const f of [14.2,43]) {
        const [x,z] = project(-.53,f);
        pushG('darkMetal',normGeo(new THREE.CylinderGeometry(.055,.094,6.1,12).translate(x,3.08,z)));
        box('darkMetal',-1.15,f,6.1,1.37,.105,.23);
        box('lampBulb',-1.55,f,6.05,.48,.05,.22);
        const [u,v]=project(-1.55,f);
        pushG('lampPool',normGeo(new THREE.CircleGeometry(4,20).rotateX(-Math.PI/2).translate(u,.065,v)));
      }
      for (const [r,f,s] of [[6.65,11.65,.95],[3.45,35,1.03],[3.25,50,1.1],[-9.9,25.42,1],[-9.9,54,.98]]) {
        const [x,z]=project(r,f);
        extraTrees.push({x,z,s});
      }
      // Lower course, stone coping, recessed soil and narrow joints.
      box('planterStone',3.89,5.62,.035,5.12,.34,7.12);
      box('grass',3.89,5.62,.375,4.88,.04,6.88);
      for(const side of [-1,1]) {
        for(let i=0;i<9;i++) box('planterStone',3.89+side*2.51,2.42+i*.8,.375,.18,.065,.791);
        for(let i=0;i<6;i++) box('planterStone',1.87+i*.808,5.62+side*3.51,.375,.799,.065,.18);
      }
      // Planting along the long, previously empty bed at the right of the path.
      for (let row=0;row<6;row++) for (let i=0;i<10;i++) {
        const [x,z] = project(1.98+row*.77+.07*Math.sin(i),2.67+i*.65+.08*Math.cos(row+i));
        pushG('shrubMat',makeShrubGeo(x,.55+.06*Math.sin(i+row),z,.61,.33+.08*Math.cos(i*7+row),.56));
      }
    }

    // 1. Parks, Lands (RESTORED ALL v1 landKinds!), and Water
    for (const p of (data.parks || [])) pushG('grass', makeFlatPoly(p.pts, 0.015, 8));
    for (const l of (data.lands || [])) {
      if (!l.pts || l.pts.length < 3) continue;
      if (l.kind === 'park' || l.kind === 'grass' || l.kind === 'forest' || l.kind === 'meadow' || l.kind === 'golf' || l.kind === 'heath') {
        pushG('grass', makeFlatPoly(l.pts, 0.012, 8));
      } else if (l.kind === 'parking') {
        pushG('asphalt', makeFlatPoly(l.pts, 0.016, 6, 0.90));
      } else if (l.kind === 'school' || l.kind === 'grounds') {
        pushG('schoolGround', makeFlatPoly(l.pts, 0.012, 10, 0.95));
      } else if (l.kind === 'complex') {
        pushG('concrete', makeFlatPoly(l.pts, 0.008, 6, 0.94));
      }
    }
    for (const w of (data.waters || [])) pushG('water', makeFlatPoly(w.pts, 0.02, 10));
    for (const s of (data.streams || [])) pushG('water', makeRibbon(s.pts, s.w || 4, 0.02, 6));

    // Helper: distance from (px, pz) to nearest drivable road curb (prevents parking/asphalt dressing within 1.8m of curb!)
    const drivableSegs = [];
    for (const r of (data.roads || [])) {
      if (!r.drivable || !r.pts || r.pts.length < 2) continue;
      const hw = (r.w || 6) * 0.5;
      for (let i = 0; i < r.pts.length - 1; i++) {
        drivableSegs.push([r.pts[i][0], r.pts[i][1], r.pts[i+1][0], r.pts[i+1][1], hw]);
      }
    }
    const distToRoadCurb = (x, z) => {
      let best = 1e9;
      for (let i = 0; i < drivableSegs.length; i++) {
        const [x0, z0, x1, z1, hw] = drivableSegs[i];
        const dx = x1 - x0, dz = z1 - z0;
        const l2 = dx*dx + dz*dz;
        const t = l2 > 0.01 ? Math.max(0, Math.min(1, ((x - x0)*dx + (z - z0)*dz) / l2)) : 0;
        const d = Math.hypot(x - (x0 + dx*t), z - (z0 + dz*t)) - hw;
        if (d < best) best = d;
      }
      return best;
    };

    // 1b. RESTORE ALL v1 Chunk Dressing (NO parking/asphalt dressing within 1.8m of sidewalk/curb!)
    for (const it of (data.dressing || [])) {
      if (typeof it.x !== 'number' || typeof it.hw !== 'number') continue;
      if (opening) {
        const dx=it.x-spX, dz=it.z-spZ;
        const r=-dx*Math.cos(yaw)+dz*Math.sin(yaw), f=dx*Math.sin(yaw)+dz*Math.cos(yaw);
        if (it.v && r > -.86 && r < 11.26 && f > -8 && f < 59) continue;
        if (it.k === 'planter' && Math.abs(r-3.89)<.12 && Math.abs(f-5.62)<.12) continue;
      }
      const ang = it.a || 0;
      const ax = Math.sin(ang), az = Math.cos(ang);
      const px = Math.cos(ang), pz = -Math.sin(ang);
      if (it.k === 'parking') {
        if (distToRoadCurb(it.x, it.z) - it.hd < 1.8) continue;
        pushG('asphalt', makeBoxGeo(it.hd * 2, 0.02, it.hw * 2, it.x, 0.012, it.z, ang, 0.88, 0.92));
        const stalls = Math.max(2, Math.floor((it.hw * 2) / 2.6));
        for (let s = 0; s <= stalls; s++) {
          const u = -it.hw + 0.35 + s * ((it.hw * 2 - 0.7) / stalls);
          pushG('roadLineWhite', makeBoxGeo(it.hd * 1.65, 0.015, 0.14, it.x + ax * u, 0.026, it.z + az * u, ang));
        }
      } else if (it.k === 'plaza') {
        pushG('concrete', makeBoxGeo(it.hd * 2, 0.03, it.hw * 2, it.x, 0.015, it.z, ang, 0.95, 1.0));
        pushG('planterStone', makeBoxGeo(it.hd * 1.72, 0.036, it.hw * 1.72, it.x, 0.018, it.z, ang, 0.88, 0.94));
      } else {
        // Raised stone planter box + lawn/soil + lush green shrub clumps!
        pushG('planterStone', makeBoxGeo(it.hd * 2, 0.44, it.hw * 2, it.x, 0.22, it.z, ang, 0.70, 1.0));
        pushG('grass', makeBoxGeo(it.hd * 1.62, 0.06, it.hw * 1.68, it.x, 0.45, it.z, ang, 0.85, 0.95));
        const shrubN = it.hw < 2.2 ? 2 : 3;
        for (let si = 0; si < shrubN; si++) {
          const u = shrubN === 2 ? (si === 0 ? -0.34 : 0.34) : (-0.48 + si * 0.48);
          const cx = it.x + ax * u * it.hw;
          const cz = it.z + az * u * it.hw;
          pushG('shrubMat', makeShrubGeo(cx, 0.68, cz, 0.56, 0.42, 0.52));
          pushG('shrubMat', makeShrubGeo(cx + ax * 0.22, 0.82, cz + az * 0.22, 0.36, 0.30, 0.34));
        }
      }
      if (it.f && !(opening && Math.hypot(it.x-spX,it.z-spZ)<10)) {
        // Low stone perimeter wall
        const off = it.hd + 0.28;
        pushG('planterStone', makeBoxGeo(0.24, 0.66, it.hw * 1.92, it.x + px * off, 0.33, it.z + pz * off, ang, 0.72, 1.0));
      }
    }

    // 2. Roads, Curbs, Tactile Paving, Lane Markings, Street Furniture (Benches, Bins, Bike Racks, Signs, Bus Stops)
    const busStopPlaced = [];
    const signalPlaced = [];
    const benchPlaced = [];
    const nearReflRoadGeos = [];

    for (const r of (data.roads || [])) {
      if (!r.pts || r.pts.length < 2) continue;
      const w = r.w || 6;
      if (r.drivable) {
        this.drivableRoads.push(r);
        const roadRib = makeRibbon(r.pts, w, 0.04, 6);
        pushG('asphalt', roadRib);
        // Build planar Reflector XY geometry for drivable roads near spawn (within 130m)
        if (r.pts.length >= 2) {
          let nearAny = false;
          for (const [rx, rz] of r.pts) {
            if (Math.hypot(rx - this.manifest.spawn.x, rz - this.manifest.spawn.z) < 130) { nearAny = true; break; }
          }
          if (nearAny) {
            const reflRib = makeRibbon(r.pts, Math.max(2.0, w - 0.15), 0.0, 6);
            if (reflRib) {
              const pAttr = reflRib.attributes.position;
              const xyPos = new Float32Array(pAttr.count * 3);
              for (let vi = 0; vi < pAttr.count; vi++) {
                xyPos[vi*3]     = pAttr.getX(vi);
                xyPos[vi*3 + 1] = -pAttr.getZ(vi);
                xyPos[vi*3 + 2] = 0;
              }
              const gXY = new THREE.BufferGeometry();
              gXY.setAttribute('position', new THREE.BufferAttribute(xyPos, 3));
              gXY.computeVertexNormals();
              nearReflRoadGeos.push(gXY);
              reflRib.dispose();
            }
          }
        }
      // Place wet-road neon/streetlamp reflection streaks & glossy puddles directly on near-spawn asphalt lanes!
      if (w >= 6 && r.pts.length >= 2) {
        let accD = 6;
        for (let pi = 0; pi < r.pts.length - 1; pi++) {
          const [x0, z0] = r.pts[pi], [x1, z1] = r.pts[pi + 1];
          const segLen = Math.hypot(x1 - x0, z1 - z0);
          if (segLen < 4) continue;
          const rAng = Math.atan2(x1 - x0, z1 - z0);
          const dx = (x1 - x0) / segLen, dz = (z1 - z0) / segLen;
          const pxn = -dz, pzn = dx;
          for (let d = accD; d < segLen - 3; d += 15) {
            const rx = x0 + dx * d, rz = z0 + dz * d;
            if (Math.hypot(rx - this.manifest.spawn.x, rz - this.manifest.spawn.z) < 160) {
              const laneOff = ((Math.round(rx + rz) & 1) ? 1 : -1) * Math.min(2.6, w * 0.24);
              const wrR = new THREE.PlaneGeometry(Math.min(4.2, w * 0.45), 11.5);
              wrR.rotateX(-Math.PI / 2);
              wrR.rotateY(rAng);
              wrR.translate(rx + pxn * laneOff, 0.072, rz + pzn * laneOff);
              // road-wide reflection ribbons removed: reflections only under street lamps
              const wpR = new THREE.PlaneGeometry(Math.min(5.2, w * 0.52), 7.8);
              wpR.rotateX(-Math.PI / 2);
              wpR.rotateY(rAng + 0.12);
              wpR.translate(rx - pxn * laneOff * 0.7, 0.068, rz - pzn * laneOff * 0.7);
              pushG('wetPuddle', normGeo(wpR));
            }
          }
          accD = 6;
        }
      }
        const hw = w * 0.5;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i+1];
          const dx = x1 - x0, dz = z1 - z0;
          const len = Math.hypot(dx, dz);
          if (len < 1.0) continue;
          const nx = -dz / len, nz = dx / len;
          const ang = Math.atan2(dx, dz);
          const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
          const distSpawn = Math.hypot(mx - spX, mz - spZ);
          if (len > 60 && w <= 7 && distSpawn < 220) {
            const span = utilitySpan(len-12).rotateY(ang).translate(mx-nx*(hw+.46),0,mz-nz*(hw+.46));
            pushG("darkMetal", normGeo(span));
          }

          const height = r.id === 709885822 ? .038 : .14;
          // Left & right raised concrete curbs
          pushG('curb', makeBoxGeo(0.22, height, len, mx + nx*(hw+0.12), height*.5, mz + nz*(hw+0.12), ang, 0.68, 1.0));
          pushG('curb', makeBoxGeo(0.22, height, len, mx - nx*(hw+0.12), height*.5, mz - nz*(hw+0.12), ang, 0.68, 1.0));

          // Continuous yellow tactile paving (점자블록) along sidewalks on main roads & near spawn!
          if ((w >= 7.5 || distSpawn < 160) && len > 4) {
            pushG('tactile', tactileBlock(0.30, 0.024, len * 0.94, mx + nx*(hw+1.15), 0.024, mz + nz*(hw+1.15), ang));
            pushG('tactile', tactileBlock(0.30, 0.024, len * 0.94, mx - nx*(hw+1.15), 0.024, mz - nz*(hw+1.15), ang));
          }

          // Lane markings
          if (w >= 8.5 && len > 4) {
            pushG('roadLineYellow', makeBoxGeo(0.13, 0.015, len * 0.92, mx + nx*0.14, 0.052, mz + nz*0.14, ang));
            pushG('roadLineYellow', makeBoxGeo(0.13, 0.015, len * 0.92, mx - nx*0.14, 0.052, mz - nz*0.14, ang));
            if (w >= 11) {
              const steps = Math.floor(len / 9);
              for (let s = 0; s < steps; s++) {
                const t = (s + 0.5) / Math.max(1, steps);
                const sx = x0 + dx * t, sz = z0 + dz * t;
                pushG('roadLineWhite', makeBoxGeo(0.12, 0.015, 3.2, sx + nx*(hw*0.5), 0.052, sz + nz*(hw*0.5), ang));
                pushG('roadLineWhite', makeBoxGeo(0.12, 0.015, 3.2, sx - nx*(hw*0.5), 0.052, sz - nz*(hw*0.5), ang));
              }
            }
          } else if (w >= 6 && len > 6) {
            const steps = Math.floor(len / 8);
            for (let s = 0; s < steps; s++) {
              const t = (s + 0.5) / Math.max(1, steps);
              pushG('roadLineWhite', makeBoxGeo(0.12, 0.015, 2.8, x0 + dx*t, 0.052, z0 + dz*t, ang));
            }
          }

          if (len > 18) {
            props.add('cover', mx + nx*hw*.42, .049, mz + nz*hw*.42, ang);
          }

          // Street Furniture: Benches + Trash Bins + Bike Racks + Red Street Signs along sidewalks (dense near spawn!)
          const furnSpacing = distSpawn < 150 ? 22 : 65;
          if (r.id !== 709885822 && len > 8 && benchPlaced.every(p => Math.hypot(p[0]-mx, p[1]-mz) > furnSpacing)) {
            benchPlaced.push([mx, mz]);
            const fx = mx + nx * (hw + 1.85), fz = mz + nz * (hw + 1.85);
            // Wooden slat bench + dark steel legs
            pushG('benchWood', makeBoxGeo(0.52, 0.07, 1.85, fx, 0.46, fz, ang, 0.85, 1.0));
            pushG('benchWood', makeBoxGeo(0.07, 0.44, 1.85, fx + nx*0.24, 0.72, fz + nz*0.24, ang, 0.85, 1.0));
            pushG('darkMetal', makeBoxGeo(0.48, 0.44, 0.08, fx + (dx/len)*0.75, 0.22, fz + (dz/len)*0.75, ang));
            pushG('darkMetal', makeBoxGeo(0.48, 0.44, 0.08, fx - (dx/len)*0.75, 0.22, fz - (dz/len)*0.75, ang));
            // Street trash bin next to bench
            pushG('darkMetal', makeBoxGeo(0.42, 0.82, 0.42, fx + (dx/len)*1.45, 0.41, fz + (dz/len)*1.45, ang, 0.7, 1.0));
            pushG('lightMetal', makeBoxGeo(0.46, 0.08, 0.46, fx + (dx/len)*1.45, 0.84, fz + (dz/len)*1.45, ang));
            // Bike rack hoops on opposite side near spawn
            if (distSpawn < 150) {
              const rx = mx - nx * (hw + 1.75), rz = mz - nz * (hw + 1.75);
              props.add('bike', rx + nx*.16, .02, rz + nz*.16, ang);
              for (let bi = -1; bi <= 1; bi++) {
                const bx = rx + (dx/len) * (bi * 0.85), bz = rz + (dz/len) * (bi * 0.85);
                pushG('lightMetal', makeBoxGeo(0.65, 0.06, 0.06, bx, 0.74, bz, ang));
                pushG('lightMetal', makeBoxGeo(0.06, 0.74, 0.06, bx + nx*0.30, 0.37, bz + nz*0.30, ang));
                pushG('lightMetal', makeBoxGeo(0.06, 0.74, 0.06, bx - nx*0.30, 0.37, bz - nz*0.30, ang));
              }
              // Red Korean street sign (주차금지 / 속도제한)
              const sx = mx - nx * (hw + 0.55) + (dx/len)*2.6, sz = mz - nz * (hw + 0.55) + (dz/len)*2.6;
              pushG('lightMetal', makeBoxGeo(0.08, 2.55, 0.08, sx, 1.28, sz, ang));
              pushG('signRed', makeBoxGeo(0.55, 0.55, 0.06, sx, 2.48, sz, ang));
            }
          }

          // Bus stop with glass shelter (also ensure one near spawn if wide road!)
          const busSpacing = distSpawn < 140 ? 75 : 130;
          if (w >= 7.5 && len > 12 && busStopPlaced.every(p => Math.hypot(p[0]-mx, p[1]-mz) > busSpacing)) {
            busStopPlaced.push([mx, mz]);
            const bx = mx + nx * (hw + 1.65), bz = mz + nz * (hw + 1.65);
            pushG('darkMetal', makeBoxGeo(0.12, 2.5, 0.12, bx + (dx/len)*1.8, 1.25, bz + (dz/len)*1.8, ang));
            pushG('darkMetal', makeBoxGeo(0.12, 2.5, 0.12, bx - (dx/len)*1.8, 1.25, bz - (dz/len)*1.8, ang));
            pushG('darkMetal', makeBoxGeo(1.45, 0.14, 4.1, bx, 2.55, bz, ang));
            pushG('shelterGlass', makeBoxGeo(0.06, 2.2, 3.6, bx + nx*0.55, 1.2, bz + nz*0.55, ang));
            pushG('benchWood', makeBoxGeo(0.45, 0.48, 2.4, bx + nx*0.2, 0.24, bz + nz*0.2, ang));
            pushG('signs', makeBoxGeo(0.18, 0.95, 0.70, bx - (dx/len)*2.3, 1.65, bz - (dz/len)*2.3, ang, 1, 1, [0, 0.75, 0.25, 1]));
          }

          // Traffic signal + Tenjin-style green utility/transformer box near intersections
          const sigSpacing = distSpawn < 140 ? 55 : 90;
          if (w >= 7.5 && signalPlaced.every(p => Math.hypot(p[0]-x0, p[1]-z0) > sigSpacing)) {
            signalPlaced.push([x0, z0]);
            const sx = x0 + nx * (hw + 0.9), sz = z0 + nz * (hw + 0.9);
            pushG('lightMetal', makeBoxGeo(0.20, 5.8, 0.20, sx, 2.9, sz, ang));
            pushG('lightMetal', makeBoxGeo(3.6, 0.16, 0.16, sx - nx*1.8, 5.4, sz - nz*1.8, ang));
            pushG('darkMetal', makeBoxGeo(1.15, 0.36, 0.26, sx - nx*2.4, 5.35, sz - nz*2.4, ang));
            pushG('sigGreen', makeBoxGeo(0.22, 0.22, 0.06, sx - nx*2.15, 5.35, sz - nz*2.15 + 0.13, ang));
            pushG('sigRed', makeBoxGeo(0.22, 0.22, 0.06, sx - nx*2.65, 5.35, sz - nz*2.65 + 0.13, ang));
            pushG('utilBox', makeBoxGeo(0.88, 1.38, 0.68, sx + nx*1.1 + (dx/len)*1.5, 0.69, sz + nz*1.1 + (dz/len)*1.5, ang, 0.70, 1.0));
          }
        }
      } else {
        this.footPaths.push(r);
        pushG('sidewalk', makeRibbon(r.pts, Math.max(2.2, w), 0.032, 2.6));
      }
    }

    // 3. Crosswalks, Stop Lines, Tactile Paving, and Bollards
    for (const cw of (data.crosswalks || [])) {
      const ang = cw.ang || 0;
      const w = cw.w || 7;
      const stripes = Math.max(4, Math.floor(w / 1.05));
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let i = 0; i < stripes; i++) {
        const off = -w*0.42 + (i / Math.max(1, stripes - 1)) * (w * 0.84);
        pushG('roadLineWhite', makeBoxGeo(0.50, 0.018, 3.2, cw.x + ca*off, 0.056, cw.z - sa*off, ang));
      }
      pushG('roadLineWhite', makeBoxGeo(w * 0.9, 0.018, 0.35, cw.x + sa*2.6, 0.056, cw.z + ca*2.6, ang));
      pushG('roadLineWhite', makeBoxGeo(w * 0.9, 0.018, 0.35, cw.x - sa*2.6, 0.056, cw.z - ca*2.6, ang));
      pushG('tactile', tactileBlock(0.55, 0.025, 3.6, cw.x + ca*(w*0.56), 0.052, cw.z - sa*(w*0.56), ang));
      pushG('tactile', tactileBlock(0.55, 0.025, 3.6, cw.x - ca*(w*0.56), 0.052, cw.z + sa*(w*0.56), ang));
      for (const s of [-1, 1]) {
        const bx = cw.x + ca*(s*(w*0.56 + 0.55));
        const bz = cw.z - sa*(s*(w*0.56 + 0.55));
        pushG('darkMetal', makeBoxGeo(0.14, 0.82, 0.14, bx + sa*1.6, 0.41, bz + ca*1.6, ang, 0.72, 1.0));
        pushG('darkMetal', makeBoxGeo(0.14, 0.82, 0.14, bx - sa*1.6, 0.41, bz - ca*1.6, ang, 0.72, 1.0));
      }
    }

    // 4. Streetlights
    for (const sl of (data.streetlights || [])) {
      const ang = sl.ang || sl.a || 0;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const isFrontOverlapLamp = Math.hypot(sl.x - 267.66, sl.z - 192.05) < 2.0;
      const poleG = normGeo(makeBoxGeo(0.16, 6.2, 0.16, sl.x, 3.1, sl.z, ang, 0.68, 1.0));
      const armG = normGeo(makeBoxGeo(1.5, 0.12, 0.12, sl.x + ca*0.7, 6.15, sl.z - sa*0.7, ang));
      const bulbG = normGeo(makeBoxGeo(0.48, 0.10, 0.26, sl.x + ca*1.35, 6.08, sl.z - sa*1.35, ang));
      if (isFrontOverlapLamp) {
        const lampGrp = new THREE.Group();
        const mPole = new THREE.Mesh(mergeGeometries([poleG, armG], false), this.mats.darkMetal);
        mPole.castShadow = true; mPole.receiveShadow = true;
        const mBulb = new THREE.Mesh(bulbG, this.mats.lampBulb);
        lampGrp.add(mPole, mBulb);
        group.add(lampGrp);
        this.debugOverlapLamps.push(lampGrp);
      } else {
        pushG('darkMetal', poleG);
        pushG('darkMetal', armG);
        pushG('lampBulb', bulbG);
      }
      const lp = new THREE.CircleGeometry(6.8, 12);
      lp.rotateX(-Math.PI / 2);
      lp.translate(sl.x + ca*2.0, 0.06, sl.z - sa*2.0);
      pushG('lampPool', normGeo(lp));
      // Wet-road stretched reflection streak + glossy dark puddle right on the asphalt at night!
      const wr = new THREE.PlaneGeometry(3.2, 16.0);
      wr.rotateX(-Math.PI / 2);
      wr.rotateY(ang + Math.PI * 0.5);
      wr.translate(sl.x + ca*3.2, 0.072, sl.z - sa*3.2);
      pushG('wetRefl', normGeo(wr));
      const wp = new THREE.PlaneGeometry(5.8, 8.2);
      wp.rotateX(-Math.PI / 2);
      wp.rotateY(ang);
      wp.translate(sl.x + ca*3.5, 0.068, sl.z - sa*3.5);
      pushG('wetPuddle', normGeo(wp));
    }

    // 5. Realistic Korean New-Town Buildings (Flush Balconies + Storefronts & Dense Korean Signage!)
    let dongCounter = 0;
    for (const b of (data.buildings || [])) {
      if (!b.pts || b.pts.length < 3) continue;
      this.allBuildings.push(b);
      this.colliders.push({ minx: b.minx - 0.5, maxx: b.maxx + 0.5, minz: b.minz - 0.5, maxz: b.maxz + 0.5 });

      let pts = b.pts;
      if (signedArea(pts) < 0) pts = [...pts].reverse();
      const H = Math.max(5.5, b.h || 12);
      const cat = b.cat || 'commercial';
      const wSpan = Math.max(4, b.maxx - b.minx);
      const dSpan = Math.max(4, b.maxz - b.minz);
      const distSpawn = Math.hypot(b.cx - spX, b.cz - spZ);

      // Helper to guarantee EXACT outward normal for every wall edge (zero detached/floating ledges!)
      const edgeOutNormal = (x0, z0, x1, z1, len) => {
        const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
        let nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
        if ((mx - b.cx) * nx + (mz - b.cz) * nz < 0) { nx = -nx; nz = -nz; }
        return [nx, nz];
      };

      if (cat === 'apartments') {
        const matKey = (b.id % 2 === 0) ? 'apt0' : 'apt1';
        const pilotiH = 3.8;
        for (let i = 0; i < pts.length; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[(i+1)%pts.length];
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 0.3) continue;
          const ang = Math.atan2(x1 - x0, z1 - z0);
          const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
          const [nx, nz] = edgeOutNormal(x0, z0, x1, z1, len);

          pushG('concrete', makeQuadWall(x0, z0, x1, z1, 0, pilotiH, 6, 4, 0.58, 0.88));
          pushG(matKey, makeQuadWall(x0, z0, x1, z1, pilotiH, H, 12, 12, 0.88, 1.0));
          pushG('concrete', makeQuadWall(x0, z0, x1, z1, H, H + 1.25, 8, 2, 0.88, 1.0));

          // Near-spawn LOD (<= 230m): REAL 3D protruding balconies (slab + tinted glass + railing posts) & 3D window mullions!
          const isNear = distSpawn <= 230;
          if (isNear && len >= 9.0) {
            const slabLen = len - 0.8;
            const flStep = 3.2;
            for (let ly = pilotiH + 3.0; ly < H - 1.5; ly += flStep) {
              // Protruding 3D concrete balcony slab (embedded 0.20m into wall, sticking out 0.58m!)
              pushG('concrete', makeBoxGeo(0.78, 0.24, slabLen, mx + nx*0.19, ly, mz + nz*0.19, ang, 0.80, 0.96));
              // 3D Balcony glass balustrade + top dark-metal rail sticking out
              pushG('shelterGlass', makeBoxGeo(0.05, 0.92, slabLen - 0.3, mx + nx*0.54, ly + 0.56, mz + nz*0.54, ang));
              pushG('darkMetal', makeBoxGeo(0.08, 0.07, slabLen - 0.2, mx + nx*0.54, ly + 1.04, mz + nz*0.54, ang, 0.8, 1.0));
              // Vertical 3D balcony posts & window mullions every ~3.4m
              const bays = Math.max(2, Math.floor(slabLen / 3.4));
              for (let bi = 0; bi <= bays; bi++) {
                const bt = (bi / bays) - 0.5;
                const bx = mx + (x1 - x0) * bt * (slabLen / len);
                const bz = mz + (z1 - z0) * bt * (slabLen / len);
                pushG('darkMetal', makeBoxGeo(0.07, 1.02, 0.07, bx + nx*0.54, ly + 0.55, bz + nz*0.54, ang));
                pushG('darkMetal', makeBoxGeo(0.18, flStep - 0.24, 0.14, bx + nx*0.08, ly + flStep * 0.5, bz + nz*0.08, ang));
              }
            }
          } else if (len >= 12.0) {
            // Far LOD (> 230m): lightweight slab accents
            const slabLen = len - 0.8;
            for (let ly = pilotiH + 3.0; ly < H - 1.5; ly += 6.4) {
              pushG('concrete', makeBoxGeo(0.55, 0.26, slabLen, mx + nx*0.05, ly, mz + nz*0.05, ang, 0.78, 0.96));
            }
          }

          // Large Korean Building Number (101동~208동) on narrow side walls (5.5m..19.5m)
          if (len >= 4.5 && len <= 24.0) {
            const idx = (b.id + dongCounter++) % 16;
            const c = idx % 4, r = Math.floor(idx / 4);
            const uvR = [c*0.25, 1 - (r+1)*0.25, (c+1)*0.25, 1 - r*0.25];
            const signW = Math.min(len * 0.65, 6.8);
            const signH = signW * 0.95;
            pushG('aptDong', makeBoxGeo(0.14, signH, signW, mx + nx*0.08, H - signH*0.65 - 1.5, mz + nz*0.08, ang, 1, 1, uvR));
          }
        }
        pushG('concrete', makeFlatPoly(pts, H + 0.2, 10, 0.76));
        const phW = Math.min(wSpan * 0.32, 7.5), phD = Math.min(dSpan * 0.32, 6.5);
        pushG('concrete', makeBoxGeo(phW, 3.6, phD, b.cx, H + 2.0, b.cz, 0, 0.78, 1.0));
        pushG('lightMetal', makeBoxGeo(2.4, 2.0, 2.4, b.cx + phW*0.45, H + 1.2, b.cz, 0, 0.82, 1.0));

      } else if (cat === 'commercial' || (cat === 'house' && distSpawn < 240)) {
        // Commercial buildings AND Korean 상가주택 (1F glass storefronts + dense Korean signage near spawn!)
        const isComm = cat === 'commercial' || b.id === 629722965;
        const gfH = b.id === 629722965 ? 3.6 : Math.min(4.0, H * 0.52);
        const floors = Math.max(1, Math.round((H - gfH) / 3.2));
        for (let i = 0; i < pts.length; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[(i+1)%pts.length];
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 0.3) continue;
          const ang = Math.atan2(x1 - x0, z1 - z0);
          const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
          const [nx, nz] = edgeOutNormal(x0, z0, x1, z1, len);

          // 1F Glass Retail Storefront: Parallax Interior Mapping on near storefronts (<=230m), standard map beyond
          const isNearStore = distSpawn <= 230;
          if (isNearStore) {
            pushG('commGroundInterior', makeQuadWall(x0, z0, x1, z1, 0, gfH, 3.4, gfH, 0.88, 1.0));
          } else {
            pushG('commGround', makeQuadWall(x0, z0, x1, z1, 0, gfH, 10, gfH, 0.72, 1.0));
          }
          pushG('darkMetal', makeBoxGeo(0.65, 0.34, len, mx + nx*0.24, gfH, mz + nz*0.24, ang, 0.70, 0.95));

          // Upper floors (commercial curtain-wall OR warm 상가주택 stucco)
          if (H > gfH + 0.5) {
            pushG(isComm ? 'commUpper' : 'house', makeQuadWall(x0, z0, x1, z1, gfH, H, isComm ? 10 : 8, isComm ? 10 : 6.4, 0.88, 1.0));
          }
          pushG('concrete', makeQuadWall(x0, z0, x1, z1, H, H + 0.8, 8, 2, 0.88, 1.0));

          // Near-spawn LOD (<= 230m): REAL 3D protruding storefront mullions, upper window frames, & recessed glazing depth!
          const isNearC = distSpawn <= 230;
          if (isNearC && len >= 3.5) {
            // 1F Storefront 3D dark-metal vertical mullions & lower kickplate sticking out 0.16m
            const bays1F = Math.max(2, Math.floor(len / 2.4));
            for (let bi = 0; bi <= bays1F; bi++) {
              const bt = (bi / bays1F) - 0.5;
              const bx = mx + (x1 - x0) * bt * 0.96, bz = mz + (z1 - z0) * bt * 0.96;
              pushG('darkMetal', makeBoxGeo(0.20, gfH, 0.12, bx + nx*0.09, gfH*0.5, bz + nz*0.09, ang));
            }
            pushG('darkMetal', makeBoxGeo(0.18, 0.24, len * 0.98, mx + nx*0.08, 0.12, mz + nz*0.08, ang));
            // Upper-floor 3D protruding spandrel ledges + vertical window mullions on every floor!
            for (let fl = 1; fl <= Math.min(floors, 6); fl++) {
              const fy = gfH + fl * 3.2;
              if (fy > H - 0.3) break;
              pushG('concrete', makeBoxGeo(0.32, 0.26, len * 0.98, mx + nx*0.14, fy, mz + nz*0.14, ang, 0.82, 0.96));
              const baysU = Math.max(2, Math.floor(len / 2.8));
              for (let bi = 0; bi <= baysU; bi++) {
                const bt = (bi / baysU) - 0.5;
                const bx = mx + (x1 - x0) * bt * 0.96, bz = mz + (z1 - z0) * bt * 0.96;
                pushG('darkMetal', makeBoxGeo(0.18, 2.9, 0.12, bx + nx*0.08, fy - 1.6, bz + nz*0.08, ang));
              }
            }
          }

          // HIGH-DENSITY fictional Korean signage: multi-floor horizontal signs + vertical protruding blade signs + hanging banners + night bloom!
          if (len >= 3.5) {
            const signCount = Math.min(5, Math.max(1, Math.floor(len / 3.6)));
            const maxSignFloors = isComm ? Math.min(floors + 1, 5) : Math.min(floors + 1, 3);
            for (let fl = 0; fl < maxSignFloors; fl++) {
              const sy = (fl === 0) ? (gfH + 0.52) : (gfH + fl * 3.2 + 0.36);
              if (sy > H - 0.3) break;
              for (let si = 0; si < signCount; si++) {
                if (fl > 1 && ((b.id + fl + si + i) % 4 === 0)) continue;
                const t = (si + 0.5) / signCount - 0.5;
                const sx = mx + (x1 - x0) * t + nx * 0.28;
                const sz = mz + (z1 - z0) * t + nz * 0.28;
                const sw = Math.min(3.5, (len / signCount) * 0.86);
                const sh = 0.96;
                const sIdx = (b.id + i * 3 + fl * 5 + si * 7) % 16;
                const sc = sIdx % 4, sr = Math.floor(sIdx / 4);
                const uvR = [sc*0.25, 1 - (sr+1)*0.25, (sc+1)*0.25, 1 - sr*0.25];
                pushG('signs', makeBoxGeo(0.24, sh, sw, sx, sy, sz, ang, 1, 1, uvR));
                // Night sign light bloom halo in front of near-spawn signs!
                if (isNearC && fl <= 2 && si % 2 === 0) {
                  const gl = new THREE.PlaneGeometry(sw * 1.45, sh * 2.2);
                  gl.rotateY(ang + Math.PI * 0.5);
                  gl.translate(sx + nx * 0.20, sy, sz + nz * 0.20);
                  pushG('signGlow', normGeo(gl));
                }
              }
            }
            // Protruding VERTICAL BLADE SIGNS (돌출 세로 간판) perpendicular to facade!
            if (isNearC && len >= 5.5 && H >= 6.5) {
              const bladePositions = len >= 12 ? [-0.42, 0.42] : [0.40];
              for (let bpi = 0; bpi < bladePositions.length; bpi++) {
                const bt = bladePositions[bpi];
                const bx = mx + (x1 - x0) * bt + nx * 0.62;
                const bz = mz + (z1 - z0) * bt + nz * 0.62;
                const bh = Math.min(3.4, H - gfH - 0.6);
                if (bh > 1.4) {
                  const sIdx = (b.id + i * 7 + bpi * 5) % 16;
                  const sc = sIdx % 4, sr = Math.floor(sIdx / 4);
                  const uvR = [sc*0.25, 1 - (sr+1)*0.25, (sc+1)*0.25, 1 - sr*0.25];
                  // Perpendicular orientation (ang + PI/2) so blade sign projects outward over the sidewalk!
                  pushG('signs', makeBoxGeo(0.18, bh, 0.90, bx, gfH + bh*0.5 + 0.4, bz, ang + Math.PI*0.5, 1, 1, uvR));
                  pushG('darkMetal', makeBoxGeo(0.55, 0.08, 0.08, bx - nx*0.35, gfH + bh*0.8 + 0.4, bz - nz*0.35, ang));
                }
              }
            }
            // Hanging 1F vertical banner (배너) on near commercial storefronts
            if (isNearC && len >= 6.0 && (b.id + i) % 2 === 0) {
              const sIdx = (b.id + i * 11) % 16;
              const sc = sIdx % 4, sr = Math.floor(sIdx / 4);
              const uvR = [sc*0.25, 1 - (sr+1)*0.25, (sc+1)*0.25, 1 - sr*0.25];
              pushG('signs', makeBoxGeo(0.08, 1.8, 0.62, mx + (x1-x0)*0.32 + nx*0.32, gfH - 1.1, mz + (z1-z0)*0.32 + nz*0.32, ang, 1, 1, uvR));
            }
            // Nighttime warm storefront light-spill + wet-road reflection onto road/sidewalk!
            const spill = new THREE.CircleGeometry(4.6, 10);
            spill.rotateX(-Math.PI / 2);
            spill.translate(mx + nx * 2.5, 0.055, mz + nz * 2.5);
            pushG('storeSpill', normGeo(spill));
            // Single-color vertical sign reflection streak on nearby road asphalt (colored by storefront sign palette)
            if (isNearC && len >= 4.0) {
              const signCols = [
                [1.00, 0.42, 0.24], // warm coral-red sign
                [0.36, 0.68, 1.00], // cool blue sign
                [1.00, 0.44, 0.66], // pink-magenta sign
                [0.34, 0.88, 0.56], // emerald-green sign
                [1.00, 0.72, 0.32], // warm amber sign
              ];
              const sc = signCols[(b.id + i) % signCols.length];
              // Project outward onto asphalt (~6.2m from facade across sidewalk into near lane)
              const rx = mx + nx * 6.4, rz = mz + nz * 6.4;
              const sr = new THREE.PlaneGeometry(2.0, 9.5);
              sr.rotateX(-Math.PI / 2);
              sr.rotateY(ang + Math.PI * 0.5);
              sr.translate(rx, 0.070, rz);
              pushG('wetReflSign', normGeo(sr, sc[0], sc[1], sc[2]));
            }

            if (i % 2 === 1 && H > 7) {
              pushG('lightMetal', makeBoxGeo(0.45, 0.70, 0.95, mx + nx*0.20, gfH + 1.8, mz + nz*0.20, ang, 0.75, 0.95));
            }
          }
        }
        pushG('concrete', makeFlatPoly(pts, H + 0.1, 8, 0.78));
        pushG('concrete', makeBoxGeo(Math.min(wSpan*0.32, 4.8), 2.4, Math.min(dSpan*0.32, 4.2), b.cx, H + 1.2, b.cz, 0, 0.80, 1.0));

      } else if (cat === 'public') {
        for (let i = 0; i < pts.length; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[(i+1)%pts.length];
          pushG('pubMat', makeQuadWall(x0, z0, x1, z1, 0, H, 10, 10, 0.65, 1.0));
          pushG('concrete', makeQuadWall(x0, z0, x1, z1, H, H + 1.1, 8, 2, 0.88, 1.0));
        }
        pushG('concrete', makeFlatPoly(pts, H + 0.1, 8, 0.80));
        pushG('concrete', makeBoxGeo(Math.min(wSpan*0.3, 6), 3.0, Math.min(dSpan*0.3, 5), b.cx, H + 1.5, b.cz, 0, 0.80, 1.0));

      } else {
        for (let i = 0; i < pts.length; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[(i+1)%pts.length];
          pushG('house', makeQuadWall(x0, z0, x1, z1, 0, H, 8, 6.4, 0.68, 1.0));
          pushG('concrete', makeQuadWall(x0, z0, x1, z1, H, H + 0.65, 6, 2, 0.88, 1.0));
        }
        pushG('concrete', makeFlatPoly(pts, H + 0.08, 6, 0.78));
        pushG('concrete', makeBoxGeo(Math.min(wSpan*0.32, 3.2), 2.1, Math.min(dSpan*0.32, 3.0), b.cx, H + 1.05, b.cz, 0, 0.80, 1.0));
      }
    }

    // Merge all static buckets
    props.flush();
    const castShadowKeys = new Set(['apt0', 'apt1', 'commUpper', 'commGround', 'commGroundInterior', 'house', 'pubMat', 'concrete', 'darkMetal', 'planterStone', 'shrubMat']);
    // Only small, non-indexed details belong here. Long utility spans and
    // building shells stay in the static tile even beyond the prop radius.
    const nearOnly = new Set(['roadLineWhite','signs','signGlow','shrubMat','planterStone','wetPuddle','wetRefl','wetReflSign','storeSpill']);
    for (const [key, list] of Object.entries(buckets)) {
      if (!list.length) continue;
      const detail = nearOnly.has(key) && list.every(g => !g.index)
        ? mergeDetails(list, this.mats.webgpu) : null;
      const merged = detail ? detail.geo : mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.mats[key]);
      if (detail) this.detailBatches.push({...detail,mesh});
      mesh.receiveShadow = true;
      if (castShadowKeys.has(key)) mesh.castShadow = true;
      group.add(mesh);
      for (const g of list) g.dispose();
    }

    // 6. Instanced Lush 3D Leafy Street Trees (tree_v2_a / tree_v2_b)
    const trees = [...(data.trees || []), ...extraTrees];
    if (trees.length && this.treeModels.length) {
      const dummy = new THREE.Object3D();
      const splits = this.treeModels.map(()=>[]);
      trees.forEach((tree,i) => splits[i%splits.length].push(tree));
      splits.forEach((list, mi) => {
        if (!list.length) return;
        const tpl = this.treeModels[mi];
        tpl.traverse((child) => {
          if (!child.isMesh) return;
          if (child.material && (child.material.name || '').includes('Leaf')) {
            child.material.side = THREE.DoubleSide;
            child.material.alphaTest = 0.35;
            child.material.transparent = false;
            child.material.depthWrite = true;
          }
          const im = new THREE.InstancedMesh(child.geometry, child.material, list.length);
          im.castShadow = true;
          im.receiveShadow = true;
          list.forEach((t, i) => {
            const sc = (t.s || 1.0) * (0.88 + ((i * 37) % 26) / 100);
            dummy.position.set(t.x, 0, t.z);
            dummy.rotation.set(0, ((i * 73) % 360) * Math.PI / 180, 0);
            dummy.scale.setScalar(sc);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
          });
          im.instanceMatrix.needsUpdate = true;
          this.instanceBatches.push({tree:true, mesh:im, transforms:im.instanceMatrix.array.slice()});
          group.add(im);
        });
      });
    }

    // Attach planar wet-road Reflector (high-tier desktop night only; zero cost when invisible!)
    if (nearReflRoadGeos.length) {
      const mergedRefl = mergeGeometries(nearReflRoadGeos, false);
      for (const g of nearReflRoadGeos) g.dispose();
      if (mergedRefl) {
        const refl = new Reflector(mergedRefl, {
          color: 0xd8e2f0,
          textureWidth: 512,
          textureHeight: 512,
          clipBias: 0.003,
          multisample: 0,
          shader: WET_ROAD_REFLECTOR_SHADER,
        });
        refl.rotation.x = -Math.PI / 2;
        refl.position.y = 0.056;
        refl.material.transparent = true;
        refl.material.depthWrite = false;
        refl.material.polygonOffset = true;
        refl.material.polygonOffsetFactor = -2;
        refl.renderOrder = 2;
        refl.visible = this.roadReflectorVisible;
        group.add(refl);
        this.roadReflectors.push(refl);
      }
    }

    return group;
  }

  setDebugHideOverlapLamp(hide) {
    for (const o of this.debugOverlapLamps) o.visible = !hide;
  }

  setRoadReflectorVisible(vis) {
    this.roadReflectorVisible = !!vis;
    for (const r of this.roadReflectors) r.visible = this.roadReflectorVisible;
  }

  collides(x, z, r = 0.55) {
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (x + r > c.minx && x - r < c.maxx && z + r > c.minz && z - r < c.maxz) return true;
    }
    return false;
  }
}
