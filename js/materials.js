import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

export function createMaterialLibrary(renderer) {
  const ktx2 = new KTX2Loader().setTranscoderPath('./libs/basis/').detectSupport(renderer);
  const anisotropy = Math.min(8, renderer.isWebGPURenderer ? renderer.getMaxAnisotropy() : renderer.capabilities.getMaxAnisotropy());
  const texLoader = new THREE.TextureLoader();

  async function loadTex(name, isSRGB = true, repeat = 1) {
    let tex;
    try {
      tex = await ktx2.loadAsync(`./textures/${name}.ktx2`);
    } catch {
      tex = await texLoader.loadAsync(`./textures/${name}.jpg`);
    }
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = anisotropy;
    if (repeat !== 1) tex.repeat.set(repeat, repeat);
    tex.needsUpdate = true;
    return tex;
  }

  return {
    async init() {
      const [
        asphAlb, asphNrm, asphRgh,
        paveAlb, paveNrm, paveRgh,
        grassAlb, grassNrm,
        concAlb, concNrm, concRgh,
        apt0Alb, apt0Emi, aptRgh,
        apt1Alb, apt1Emi,
        commUAlb, commUEmi, commRgh,
        commGAlb, commGEmi,
        houseAlb, houseEmi,
        pubAlb, pubEmi,
        signsAlb, aptDongAlb,
      ] = await Promise.all([
        loadTex('asphalt_albedo', true), loadTex('asphalt_normal', false), loadTex('asphalt_rough', false),
        loadTex('pavers_albedo', true), loadTex('pavers_normal', false), loadTex('pavers_rough', false),
        loadTex('grass_albedo', true), loadTex('grass_normal', false),
        loadTex('concrete_albedo', true), loadTex('concrete_normal', false), loadTex('concrete_rough', false),
        loadTex('apt0_albedo', true), loadTex('apt0_emissive', true), loadTex('apt_rough', false),
        loadTex('apt1_albedo', true), loadTex('apt1_emissive', true),
        loadTex('comm_upper_albedo', true), loadTex('comm_upper_emissive', true), loadTex('comm_rough', false),
        loadTex('comm_ground_albedo', true), loadTex('comm_ground_emissive', true),
        loadTex('house_albedo', true), loadTex('house_emissive', true),
        loadTex('pub_albedo', true), loadTex('pub_emissive', true),
        loadTex('signs_albedo', true), loadTex('apt_dong', true),
      ]);

      // Procedural tileable wet-asphalt puddle roughness mask (low-roughness 0.06-0.14 puddles + 0.44-0.58 damp asphalt)
      const wrMaskC = document.createElement('canvas'); wrMaskC.width = 512; wrMaskC.height = 512;
      const wrMaskCtx = wrMaskC.getContext('2d');
      wrMaskCtx.fillStyle = 'rgb(138,138,138)'; // ~0.54 damp asphalt base
      wrMaskCtx.fillRect(0, 0, 512, 512);
      // Deterministic organic puddle patches (tiled across 0..512 by wrapping draws)
      let pSeed = 202604;
      const pRand = () => { pSeed = (pSeed * 1664525 + 1013904223) >>> 0; return pSeed / 4294967296; };
      for (let i = 0; i < 34; i++) {
        const cx = pRand() * 512, cy = pRand() * 512;
        const rx = 28 + pRand() * 78, ry = 42 + pRand() * 110;
        const val = Math.round(14 + pRand() * 24); // roughness 0.055..0.15 in puddles
        for (const ox of [-512, 0, 512]) {
          for (const oy of [-512, 0, 512]) {
            wrMaskCtx.save();
            wrMaskCtx.translate(cx + ox, cy + oy);
            wrMaskCtx.scale(1, ry / rx);
            const g = wrMaskCtx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
            g.addColorStop(0.0, `rgba(${val},${val},${val},0.92)`);
            g.addColorStop(0.55, `rgba(${val + 16},${val + 16},${val + 16},0.65)`);
            g.addColorStop(1.0, 'rgba(138,138,138,0.0)');
            wrMaskCtx.fillStyle = g;
            wrMaskCtx.beginPath(); wrMaskCtx.arc(0, 0, rx, 0, Math.PI * 2); wrMaskCtx.fill();
            wrMaskCtx.restore();
          }
        }
      }
      const asphWetRgh = new THREE.CanvasTexture(wrMaskC);
      asphWetRgh.colorSpace = THREE.NoColorSpace;
      asphWetRgh.wrapS = THREE.RepeatWrapping;
      asphWetRgh.wrapT = THREE.RepeatWrapping;
      asphWetRgh.repeat.set(0.35, 0.35);
      asphWetRgh.anisotropy = anisotropy;
      asphWetRgh.needsUpdate = true;

      // Storefront 2x2 room atlas for Parallax Interior Mapping (Cafe, Pharmacy, Convenience Store, Eyewear)
      const interiorAtlas = await texLoader.loadAsync('./textures/store_interiors.jpg');
      interiorAtlas.colorSpace = THREE.SRGBColorSpace;
      interiorAtlas.wrapS = THREE.ClampToEdgeWrapping;
      interiorAtlas.wrapT = THREE.ClampToEdgeWrapping;
      interiorAtlas.anisotropy = anisotropy;
      interiorAtlas.needsUpdate = true;
      const interiorUniforms = {
        uInteriorAtlas: { value: interiorAtlas },
        uNight: { value: 0.0 },
      };

      const commGroundInterior = new THREE.MeshStandardMaterial({
        map: commGAlb,
        roughness: 0.14,
        metalness: 0.08,
        envMapIntensity: 1.05,
        vertexColors: true,
      });
      commGroundInterior.onBeforeCompile = (shader) => {
        shader.uniforms.uInteriorAtlas = interiorUniforms.uInteriorAtlas;
        shader.uniforms.uNight = interiorUniforms.uNight;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
varying vec3 vIntWorldPos;
varying vec3 vIntWorldNormal;
`)
          .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vIntWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vIntWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
uniform sampler2D uInteriorAtlas;
uniform float uNight;
varying vec3 vIntWorldPos;
varying vec3 vIntWorldNormal;
`)
          .replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec3 intN = normalize(vIntWorldNormal);
  vec3 intB = vec3(0.0, 1.0, 0.0);
  vec3 intT = normalize(cross(intN, intB));
  vec3 viewRay = normalize(vIntWorldPos - cameraPosition);
  float rx = dot(viewRay, intT);
  float ry = dot(viewRay, intB);
  float rz = min(dot(viewRay, intN), -0.05);

  vec2 cell = floor(vMapUv);
  vec2 luv = fract(vMapUv);
  // Subtle dark window frame border inside each room cell
  float frameMask = step(0.025, luv.x) * step(luv.x, 0.975) * step(0.04, luv.y) * step(luv.y, 0.96);

  float depth = 0.85;
  float tBack = -depth / rz;
  float tX = (rx > 0.0001) ? ((1.0 - luv.x) / rx) : ((rx < -0.0001) ? (-luv.x / rx) : 1e5);
  float tY = (ry > 0.0001) ? ((1.0 - luv.y) / ry) : ((ry < -0.0001) ? (-luv.y / ry) : 1e5);
  float tHit = min(tBack, min(tX, tY));
  vec3 hitP = vec3(luv.x, luv.y, 0.0) + vec3(rx, ry, rz) * tHit;

  // Pick 1 of 4 room types (Cafe, Pharmacy, Convenience Store, Eyewear) deterministically per bay
  float roomHash = floor(mod(abs(cell.x * 1.0 + floor(vIntWorldPos.x * 0.11 + vIntWorldPos.z * 0.13) * 3.0), 4.0));
  vec2 tileOff = vec2(mod(roomHash, 2.0) * 0.5, (1.0 - floor(roomHash * 0.5)) * 0.5);

  vec2 sampleUv;
  float shade = 1.0;
  if (tHit == tBack) {
    sampleUv = vec2(clamp(hitP.x, 0.02, 0.98), 0.175 + clamp(hitP.y, 0.0, 1.0) * 0.65);
    shade = 0.92;
  } else if (tHit == tY) {
    float zNorm = clamp(-hitP.z / depth, 0.0, 1.0);
    if (ry > 0.0) {
      // Ceiling strip (top of tile: v 0.84..0.99)
      sampleUv = vec2(clamp(hitP.x, 0.02, 0.98), 0.84 + (1.0 - zNorm) * 0.145);
      shade = 1.08;
    } else {
      // Floor strip (bottom of tile: v 0.01..0.16)
      sampleUv = vec2(clamp(hitP.x, 0.02, 0.98), 0.015 + zNorm * 0.145);
      shade = 0.82;
    }
  } else {
    // Side walls: sample side slice of room wall with subtle depth AO
    float zNorm = clamp(-hitP.z / depth, 0.03, 0.97);
    sampleUv = vec2(zNorm, 0.175 + clamp(hitP.y, 0.0, 1.0) * 0.65);
    shade = 0.72 + 0.16 * (1.0 - zNorm);
  }

  vec3 roomCol = texture2D(uInteriorAtlas, tileOff + sampleUv * 0.5).rgb * shade;
  // Crisp glass Fresnel reflection tint over the furnished interior
  float fres = pow(1.0 - clamp(abs(dot(-viewRay, intN)), 0.0, 1.0), 3.0);
  vec3 glassTint = mix(vec3(0.27, 0.33, 0.41), vec3(0.14, 0.22, 0.36), uNight);
  vec3 finalGlass = mix(roomCol * mix(0.51, 0.88, uNight), glassTint, clamp(fres * 0.48 + 0.06, 0.0, 0.62));
  vec3 mullionCol = vec3(0.08, 0.09, 0.11);
  diffuseColor.rgb *= mix(mullionCol, finalGlass, frameMask);
#endif
`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * uNight * 1.05;
`);
      };

      const asphalt = new THREE.MeshStandardMaterial({
        map: asphAlb, normalMap: asphNrm, normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: asphRgh, roughness: 0.90, metalness: 0.04, vertexColors: true,
      });
      const sidewalk = new THREE.MeshStandardMaterial({
        color: 0xb4b2ab, vertexColors: true, map: paveAlb, normalMap: paveNrm, normalScale: new THREE.Vector2(0.63, 0.63),
        roughnessMap: paveRgh, roughness: 0.88, metalness: 0.02,
      });
      // Four slabs per UV repeat. Keep joint positions fixed while varying
      // each slab and adding low-frequency surface wear across the seams.
      sidewalk.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            float slabValue(vec2 id) {
              vec3 q=fract(id.xyx*vec3(.1031,.1030,.0973));
              q+=dot(q,q.yzx+33.33);
              return fract((q.x+q.y)*q.z);
            }`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            float slab=slabValue(floor(vMapUv*4.0));
            float patina=texture2D(map,vMapUv*.37+vec2(.19,.46)).r;
            float stain=texture2D(map,vMapUv*2.08+vec2(.12,.58)).r;
            diffuseColor.rgb*=mix(.61,1.12,slab)*clamp(.25+1.6*patina+.97*stain,.62,1.17);
          `);
      };
      const grass = new THREE.MeshStandardMaterial({
        map: grassAlb, normalMap: grassNrm, normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.95, metalness: 0.0, vertexColors: true,
      });
      const concrete = new THREE.MeshStandardMaterial({
        map: concAlb, normalMap: concNrm, normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: concRgh, roughness: 0.88, metalness: 0.02, vertexColors: true,
      });
      const curb = new THREE.MeshStandardMaterial({
        map: concAlb, color: 0xb8b9b7, roughness: 0.88, metalness: 0.02, vertexColors: true,
      });
      // One scored guide tile, repeated at a physical 30 cm pitch.
      const tile = document.createElement('canvas');
      tile.width = tile.height = 128;
      const ctx = tile.getContext('2d');
      ctx.fillStyle = '#876230';
      ctx.fillRect(0,0,128,128);
      ctx.fillStyle = '#dbad4a';
      ctx.fillRect(1,1,126,126);
      for (let x=11;x<128;x+=30) {
        const rib = ctx.createLinearGradient(x,0,x+16,0);
        rib.addColorStop(0,'#ffe19c');
        rib.addColorStop(.28,'#edc364');
        rib.addColorStop(.8,'#e8b957');
        rib.addColorStop(1,'#947030');
        ctx.fillStyle = rib;
        ctx.fillRect(x,6,16,116);
      }
      const guide = new THREE.CanvasTexture(tile);
      guide.wrapS = guide.wrapT = THREE.RepeatWrapping;
      guide.colorSpace = THREE.SRGBColorSpace;
      guide.anisotropy = anisotropy;
      const tactile = new THREE.MeshStandardMaterial({
        map: guide, color: 0xe0daca, bumpMap: guide, bumpScale: .012, roughness: 0.76, metalness: 0.02,
      });
      const roadLineWhite = new THREE.MeshStandardMaterial({ color: 0xe8eae6, roughness: 0.78, metalness: 0.0 });
      const roadLineYellow = new THREE.MeshStandardMaterial({ color: 0xe6b226, roughness: 0.78, metalness: 0.0 });
      const water = new THREE.MeshStandardMaterial({ color: 0x26546e, roughness: 0.14, metalness: 0.25, envMapIntensity: 1.0 });
      const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.42, metalness: 0.65, vertexColors: true });
      const lightMetal = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.36, metalness: 0.62, vertexColors: true });
      const utilBox = new THREE.MeshStandardMaterial({ color: 0x6c806a, roughness: 0.66, metalness: 0.18, vertexColors: true });
      const shelterGlass = new THREE.MeshStandardMaterial({
        color: 0x9ec4dc, roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.46, envMapIntensity: 0.9,
      });
      const benchWood = new THREE.MeshStandardMaterial({ color: 0x8b5e3c, roughness: 0.78, metalness: 0.04, vertexColors: true });
      const signRed = new THREE.MeshStandardMaterial({ color: 0xc8322a, roughness: 0.45, metalness: 0.15 });
      const planterStone = new THREE.MeshStandardMaterial({ map: concAlb, color: 0xbcb6ac, roughness: 0.88, metalness: 0.02, vertexColors: true });
      const leafTex = await texLoader.loadAsync('./textures/leaf_cluster.png');
      leafTex.colorSpace = THREE.SRGBColorSpace;
      const shrubMat = new THREE.MeshStandardMaterial({
        map: leafTex, color: 0x859781, roughness: 0.72, metalness: 0.0,
        alphaTest: 0.35, transparent: false, side: THREE.DoubleSide, depthWrite: true,
      });
      const schoolGround = new THREE.MeshStandardMaterial({ color: 0xcab89a, roughness: 0.95, metalness: 0.0, vertexColors: true });

      // Smooth architectural concrete apartments with glossy reflective glass windows!
      const apt0 = new THREE.MeshStandardMaterial({
        map: apt0Alb, roughnessMap: aptRgh, roughness: 1.0, metalness: 0.08,
        emissiveMap: apt0Emi, emissive: new THREE.Color(0xffe6b8), emissiveIntensity: 0.0,
        envMapIntensity: 0.72, vertexColors: true,
      });
      const apt1 = new THREE.MeshStandardMaterial({
        map: apt1Alb, roughnessMap: aptRgh, roughness: 1.0, metalness: 0.08,
        emissiveMap: apt1Emi, emissive: new THREE.Color(0xffe6b8), emissiveIntensity: 0.0,
        envMapIntensity: 0.72, vertexColors: true,
      });
      const aptDong = new THREE.MeshStandardMaterial({
        map: aptDongAlb, roughness: 0.78, metalness: 0.02,
      });
      const commUpper = new THREE.MeshStandardMaterial({
        map: commUAlb, roughnessMap: commRgh, roughness: 1.0, metalness: 0.12,
        emissiveMap: commUEmi, emissive: new THREE.Color(0xffeacc), emissiveIntensity: 0.0,
        envMapIntensity: 0.80, vertexColors: true,
      });
      const commGround = new THREE.MeshStandardMaterial({
        map: commGAlb, roughness: 0.24, metalness: 0.10,
        emissiveMap: commGEmi, emissive: new THREE.Color(0xfff0d4), emissiveIntensity: 0.12,
        envMapIntensity: 0.65, vertexColors: true,
      });
      const house = new THREE.MeshStandardMaterial({
        map: houseAlb, roughness: 0.86, metalness: 0.02,
        emissiveMap: houseEmi, emissive: new THREE.Color(0xffe4b0), emissiveIntensity: 0.0,
        vertexColors: true,
      });
      const pubMat = new THREE.MeshStandardMaterial({
        map: pubAlb, roughness: 0.76, metalness: 0.05,
        emissiveMap: pubEmi, emissive: new THREE.Color(0xe6f0ff), emissiveIntensity: 0.0,
        vertexColors: true,
      });
      const signs = new THREE.MeshStandardMaterial({
        map: signsAlb, roughness: 0.36, metalness: 0.05,
        emissiveMap: signsAlb, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.16,
      });
      const lampBulb = new THREE.MeshStandardMaterial({
        color: 0xfff6dc, emissive: new THREE.Color(0xffdfa0), emissiveIntensity: 0.15, roughness: 0.2,
      });
      const sigRed = new THREE.MeshStandardMaterial({ color: 0x330808, emissive: new THREE.Color(0xff2a20), emissiveIntensity: 1.5 });
      const sigGreen = new THREE.MeshStandardMaterial({ color: 0x083318, emissive: new THREE.Color(0x22e068), emissiveIntensity: 1.5 });

      const makeRadialGlowMat = (r, g, b, innerA, midA) => {
        const c = document.createElement('canvas'); c.width = 128; c.height = 128;
        const ctx = c.getContext('2d');
        const gr = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
        gr.addColorStop(0, `rgba(${r},${g},${b},${innerA})`);
        gr.addColorStop(0.45, `rgba(${r},${g},${b},${midA})`);
        gr.addColorStop(1, `rgba(${r},${g},${b},0.0)`);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, 128, 128);
        return new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.0,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
      };
      const lampPool = makeRadialGlowMat(255, 224, 162, 0.92, 0.42);
      const storeSpill = makeRadialGlowMat(255, 232, 185, 0.85, 0.36);

      const farLodMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.9, metalness: 0.02 });


      // Procedural wet-road reflection streaks (silky smooth soft-blurred neon & streetlamp specular smears, NO hard bars!)
      const wrC = document.createElement('canvas'); wrC.width = 128; wrC.height = 256;
      const wrCtx = wrC.getContext('2d');
      wrCtx.clearRect(0, 0, 128, 256);
      const drawSoftStreak = (cx, cy, rx, ry, r, g, b, a0) => {
        wrCtx.save();
        wrCtx.translate(cx, cy);
        wrCtx.scale(1, ry / rx);
        const gr = wrCtx.createRadialGradient(0, 0, 0, 0, 0, rx);
        gr.addColorStop(0.0, `rgba(${r},${g},${b},${a0})`);
        gr.addColorStop(0.38, `rgba(${r},${g},${b},${(a0 * 0.45).toFixed(3)})`);
        gr.addColorStop(0.75, `rgba(${r},${g},${b},${(a0 * 0.12).toFixed(3)})`);
        gr.addColorStop(1.0, 'rgba(0,0,0,0)');
        wrCtx.fillStyle = gr;
        wrCtx.beginPath(); wrCtx.arc(0, 0, rx, 0, Math.PI * 2); wrCtx.fill();
        wrCtx.restore();
      };
      // Soft overlapping vertical light-smear gradients (warm amber streetlamp core + subtle coral/cyan sign spill)
      // Single warm street-lamp reflection: narrow, soft, no side-by-side colour bands
      drawSoftStreak(64, 128, 15, 120, 255, 214, 150, 0.55);
      drawSoftStreak(64, 128, 7, 104, 255, 236, 200, 0.45);
      drawSoftStreak(50, 150, 5, 70, 255, 206, 140, 0.22);
      drawSoftStreak(78, 104, 5, 66, 255, 206, 140, 0.20);
      const wetReflTex = new THREE.CanvasTexture(wrC);
      wetReflTex.colorSpace = THREE.SRGBColorSpace;
      const wetRefl = new THREE.MeshBasicMaterial({
        map: wetReflTex, transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      });

      // Single-color vertical sign reflection streaks on asphalt (tinted by vertex color per sign; NO rainbow bands!)
      const srC = document.createElement('canvas'); srC.width = 64; srC.height = 256;
      const srCtx = srC.getContext('2d');
      srCtx.clearRect(0, 0, 64, 256);
      const drawWhiteStreak = (cx, cy, rx, ry, a0) => {
        srCtx.save();
        srCtx.translate(cx, cy);
        srCtx.scale(1, ry / rx);
        const gr = srCtx.createRadialGradient(0, 0, 0, 0, 0, rx);
        gr.addColorStop(0.0, `rgba(255,255,255,${a0})`);
        gr.addColorStop(0.35, `rgba(255,255,255,${(a0 * 0.48).toFixed(3)})`);
        gr.addColorStop(0.72, `rgba(255,255,255,${(a0 * 0.14).toFixed(3)})`);
        gr.addColorStop(1.0, 'rgba(255,255,255,0)');
        srCtx.fillStyle = gr;
        srCtx.beginPath(); srCtx.arc(0, 0, rx, 0, Math.PI * 2); srCtx.fill();
        srCtx.restore();
      };
      drawWhiteStreak(32, 128, 10, 122, 0.72);
      drawWhiteStreak(32, 128, 4.5, 110, 0.55);
      const wetReflSignTex = new THREE.CanvasTexture(srC);
      wetReflSignTex.colorSpace = THREE.SRGBColorSpace;
      const wetReflSign = new THREE.MeshBasicMaterial({
        map: wetReflSignTex, transparent: true, opacity: 0.0, vertexColors: true,
        blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      });

      // Dark glossy wet-puddle mirror decals on asphalt at night (Tenjin-style puddle contrast!)
      const wpC = document.createElement('canvas'); wpC.width = 128; wpC.height = 128;
      const wpCtx = wpC.getContext('2d');
      const wpG = wpCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
      wpG.addColorStop(0.0, 'rgba(255,255,255,0.92)');
      wpG.addColorStop(0.55, 'rgba(255,255,255,0.68)');
      wpG.addColorStop(0.82, 'rgba(255,255,255,0.22)');
      wpG.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      wpCtx.fillStyle = wpG; wpCtx.fillRect(0, 0, 128, 128);
      const wetPuddleAlpha = new THREE.CanvasTexture(wpC);
      const wetPuddle = new THREE.MeshStandardMaterial({
        color: 0x1e2838, roughness: 0.05, metalness: 0.88, envMapIntensity: 3.4,
        alphaMap: wetPuddleAlpha, transparent: true, opacity: 0.0, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -3,
      });

      // Procedural sign bloom/halo glow texture for night neon sign spill!
      const sgC = document.createElement('canvas'); sgC.width = 64; sgC.height = 64;
      const sgCtx = sgC.getContext('2d');
      const sgG = sgCtx.createRadialGradient(32, 32, 2, 32, 32, 31);
      sgG.addColorStop(0.0, 'rgba(255, 232, 195, 0.65)');
      sgG.addColorStop(0.45, 'rgba(210, 225, 255, 0.25)');
      sgG.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
      sgCtx.fillStyle = sgG; sgCtx.fillRect(0, 0, 64, 64);
      const signGlowTex = new THREE.CanvasTexture(sgC);
      signGlowTex.colorSpace = THREE.SRGBColorSpace;
      const signGlow = new THREE.MeshBasicMaterial({
        map: signGlowTex, transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });

      let currentNight = false;
      let currentTier = 'high';

      function updateNightMaterials() {
        const isNight = currentNight;
        const isLow = (currentTier === 'low');
        interiorUniforms.uNight.value = isNight ? 1.0 : 0.0;
        apt0.emissiveIntensity = isNight ? 1.15 : 0.0;
        apt1.emissiveIntensity = isNight ? 1.15 : 0.0;
        commUpper.emissiveIntensity = isNight ? 1.25 : 0.0;
        commGround.emissiveIntensity = isNight ? 1.05 : 0.025;
        house.emissiveIntensity = isNight ? 1.05 : 0.0;
        pubMat.emissiveIntensity = isNight ? 0.80 : 0.0;
        signs.emissiveIntensity = isNight ? 1.84 : 0.055;
        lampBulb.emissiveIntensity = isNight ? 3.8 : 0.15;
        lampPool.opacity = isNight ? 0.32 : 0.0;
        storeSpill.opacity = isNight ? 0.50 : 0.0;
        signGlow.opacity = isNight ? 0.32 : 0.0;

        // Asphalt puddle roughness mask at night!
        asphalt.roughnessMap = isNight ? asphWetRgh : asphRgh;
        asphalt.roughness = isNight ? 0.82 : 0.90;
        asphalt.color.setHex(isNight ? 0x868c98 : 0xffffff);
        asphalt.metalness = isNight ? (isLow ? 0.40 : 0.24) : 0.04;
        asphalt.envMapIntensity = isNight ? (isLow ? 2.9 : 2.1) : 0.65;
        asphalt.normalScale.set(isNight ? 0.34 : 0.70, isNight ? 0.34 : 0.70);
        asphalt.needsUpdate = true;

        // High tier uses planar Reflector + subtle streetlight pools; Low tier uses env-map + vertical streak decals!
        wetRefl.opacity = isNight ? (isLow ? 0.56 : 0.26) : 0.0;
        wetReflSign.opacity = isNight ? (isLow ? 0.46 : 0.16) : 0.0;
        wetPuddle.opacity = isNight ? (isLow ? 0.64 : 0.34) : 0.0;
      }

      const mats = {
        interiorUniforms, webgpu: !!renderer.isWebGPURenderer,
        asphalt, sidewalk, grass, concrete, curb, tactile,
        roadLineWhite, roadLineYellow, water, darkMetal, lightMetal, utilBox, shelterGlass,
        benchWood, signRed, planterStone, shrubMat, schoolGround,
        apt0, apt1, aptDong, commUpper, commGround, commGroundInterior, house, pubMat, signs,
        lampBulb, sigRed, sigGreen, lampPool, storeSpill, wetRefl, wetReflSign, wetPuddle, signGlow, farLodMat,
        setNight(isNight) {
          currentNight = !!isNight;
          updateNightMaterials();
        },
        setQualityTier(tier) {
          currentTier = tier;
          updateNightMaterials();
        },
      };
      return mats;
    }
  };
}
