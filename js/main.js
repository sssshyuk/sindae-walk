import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { createRenderer, createPipeline } from 'sindae/pipeline';
import { createMaterialLibrary } from './materials.js?v=4';
import { WorldBuilder } from './world.js?v=4';
import { PlayerController } from './player.js?v=5';
import { TrafficSystem } from './traffic.js?v=4';
import { initUI } from './ui.js?v=6';

export async function startWalk(fail) {
  const loaderEl = document.getElementById('loader');
  const loaderMsg = document.getElementById('loaderMsg');
  const loaderFill = document.getElementById('loaderFill');
  const setProgress = (pct, msg) => {
    loaderFill.style.width = pct + '%';
    if (msg) loaderMsg.textContent = msg;
  };

  const canvas = document.getElementById('world');
  const renderer = await createRenderer(canvas, fail);
  const backend = renderer.isWebGPURenderer ? 'webgpu' : 'webgl2';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = renderer.isWebGPURenderer ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.91;

  const scene = new THREE.Scene();
  const dayFogCol = new THREE.Color(0xc2d2e2);
  const nightFogCol = new THREE.Color(0x14223a);
  scene.background = dayFogCol.clone();
  scene.fog = new THREE.FogExp2(dayFogCol.getHex(), 0.0048);

  const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.25, 1100);

  // Physical Sun + Hemisphere Fill (balanced so hero front & back look uniform!)
  const hemi = new THREE.HemisphereLight(0xe6f0fc, 0x847d75, 0.81);
  scene.add(hemi);

  const fillLight = new THREE.DirectionalLight(0xf2f6ff, 0.27);
  fillLight.position.set(-75, 55, -80);
  scene.add(fillLight);
  const sun = new THREE.DirectionalLight(0xfff4e2, 3.15);
  sun.position.set(32.3, 125, 94.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 320;
  sun.shadow.camera.left = -95;
  sun.shadow.camera.right = 95;
  sun.shadow.camera.top = 95;
  sun.shadow.camera.bottom = -95;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  const draco = new DRACOLoader().setDecoderPath('./libs/draco/');
  const gltfLoader = new GLTFLoader().setDRACOLoader(draco);
  const rgbeLoader = new RGBELoader();
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (!renderer.isWebGPURenderer) pmrem.compileEquirectangularShader();

  let dayEnv = null, nightEnv = null;
  async function loadHdri(path) {
    const tex = await rgbeLoader.loadAsync(path);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const rt = pmrem.fromEquirectangular(tex);
    tex.dispose();
    return rt.texture;
  }

  setProgress(15, '지도와 PBR 텍스처를 불러오는 중...');
  const [manifest, mats, dayHdriTex, treeA, treeB] = await Promise.all([
    fetch('./data/manifest.json').then(r => r.json()),
    createMaterialLibrary(renderer).init(),
    loadHdri('./hdri/day.hdr').catch(() => null),
    gltfLoader.loadAsync('./models/tree_v2_a.glb'),
    gltfLoader.loadAsync('./models/tree_v2_b.glb'),
  ]);

  if (dayHdriTex) {
    dayEnv = dayHdriTex;
    scene.environment = dayEnv;
    scene.background = dayEnv;
    scene.backgroundBlurriness = 0.05;
    scene.environmentIntensity = 0.55;
  }

  setProgress(45, '신대지구 실사 건물과 거리를 짓는 중...');
  const world = new WorldBuilder(scene, mats, manifest, [treeA.scene, treeB.scene]);
  await world.loadFarLod();
  await world.ensureChunksNear(manifest.spawn.x, manifest.spawn.z, 900);

  setProgress(72, '주인공과 행인·차량을 배치하는 중...');
  const player = new PlayerController(scene, camera, gltfLoader, manifest.spawn);
  const traffic = new TrafficSystem(scene, gltfLoader);
  await Promise.all([
    player.loadModel(),
    traffic.loadTemplates(),
  ]);
  traffic.spawnNear(world, manifest.spawn.x, manifest.spawn.z, player.shadowDisc);

  let isNight = false;
  let ui = null;

  // === Automatic Quality Tier (Desktop = high w/ planar reflection; Fold & Phones = medium w/ env-map + streak decals) ===
  function detectDefaultTier() {
    const w = window.innerWidth, h = window.innerHeight;
    const isCoarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    // Fold (884x1104) and phones (390x844, 844x390) default to 'medium'; Desktop (>1024w & >600h) defaults to 'high'
    if (w <= 1024 || h <= 560 || isCoarse || isMobileUA) return 'medium';
    return 'high';
  }

  const pipeline = createPipeline(renderer, scene, camera, sun, world, player, fail);
  let qualityTier = detectDefaultTier();
  let qualityReason = 'viewport-default';
  let fpsAutoDowngraded = false;
  let measuredAvgFps = null;

  function applyQualityTier(tier, reason) {
    qualityTier = tier;
    qualityReason = reason;
    const dpr = window.devicePixelRatio || 1;
    if (tier === 'high') {
      renderer.setPixelRatio(Math.min(dpr, 1.75));
      renderer.shadowMap.enabled = true;
      sun.castShadow = true;
      world.setRoadReflectorVisible(isNight);
      mats.setQualityTier('high');
    } else {
      renderer.setPixelRatio(Math.min(dpr, tier === 'medium' ? 1.15 : 0.8));
      // On FPS auto-downgrade, disable shadows too; on mobile/fold default keep lightweight shadows off for crisp FPS
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      world.setRoadReflectorVisible(false);
      mats.setQualityTier(tier);
    }
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    pipeline.setQuality(tier);
    player.simpleShadows = tier !== 'high';
    console.log(`[QualityTier] tier=${qualityTier} reason=${qualityReason} viewport=${window.innerWidth}x${window.innerHeight} planarRefl=${isNight && qualityTier === 'high'} shadows=${sun.castShadow} dpr=${renderer.getPixelRatio().toFixed(2)}`);
  }

  applyQualityTier(qualityTier, 'initial-viewport');

  async function setNightMode(night) {
    isNight = night;
    pipeline.setNight(night);
    mats.setNight(night);
    player.setNight(night);
    traffic.setNight(night);
    world.setRoadReflectorVisible(night && qualityTier === 'high');
    if (ui && ui.setNightUI) ui.setNightUI(night);
    fillLight.intensity = night ? 0.38 : 0.27;
    if (night) {
      if (!nightEnv) nightEnv = await loadHdri('./hdri/night.hdr').catch(() => null);
      if (!isNight) return;
      scene.environment = nightEnv || dayEnv;
      scene.background = nightFogCol;
      scene.environmentIntensity = 0.68;
      scene.fog.color.copy(nightFogCol);
      scene.fog.density = 0.0042;
      sun.intensity = 0.85;
      sun.color.setHex(0x9ab8f0);
      hemi.intensity = 1.10;
      hemi.color.setHex(0x5578b8);
      hemi.groundColor.setHex(0x4a3d32);
      renderer.toneMappingExposure = 1.18;
    } else {
      scene.environment = dayEnv;
      scene.background = dayEnv || dayFogCol;
      scene.environmentIntensity = 0.55;
      scene.fog.color.copy(dayFogCol);
      scene.fog.density = 0.0048;
      sun.intensity = 3.15;
      sun.color.setHex(0xfff4e2);
      hemi.intensity = 0.81;
      hemi.color.setHex(0xe4effc);
      hemi.groundColor.setHex(0x7c766e);
      renderer.toneMappingExposure = 0.91;
    }
  }

  ui = initUI({ canvas, player, world, manifest, onToggleNight: setNightMode });

  let savedCapturePos = null;
  const api = {
    ready: true,
    scene, camera, renderer, player, world, traffic,
    setNight: setNightMode,
    getQualityTier() {
      return {
        backend,
        tier: qualityTier,
        reason: qualityReason,
        avgFps: measuredAvgFps,
        planarReflectionActive: isNight && qualityTier === 'high',
        shadowsEnabled: sun.castShadow,
        pixelRatio: renderer.getPixelRatio(),
      };
    },
    getStats() {
      return {
        backend,
        ...pipeline.stats(),
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        chunks: world.loadedChunks.size,
        buildings: world.allBuildings.length,
        cars: traffic.cars.length,
        peds: traffic.peds.length,
        qualityTier,
      };
    },
    setCameraOverride(pos, look) { player.overrideCamera = pos ? { pos, look } : null; },
    // True head-on (0 deg) frontal closeup & back closeup
    setHeroCloseup(side) {
      if (!side) { player.overrideCamera = null; return; }
      const p = player.root.position;
      const y = player.yaw;
      const fx = Math.sin(y), fz = Math.cos(y);
      if (side === 'front') {
        player.overrideCamera = {
          pos: [p.x + fx * 2.15, 1.38, p.z + fz * 2.15],
          look: [p.x, 1.18, p.z],
        };
      } else {
        player.overrideCamera = {
          pos: [p.x - fx * 2.35, 1.48, p.z - fz * 2.35],
          look: [p.x, 1.12, p.z],
        };
      }
    },
    // Debug capture-only hook: shift hero along/across sidewalk so background lamp doesn't overlap crown during 0-deg frontal capture
    setDebugCaptureShift(sideMeters, fwdMeters = 0) {
      if (!sideMeters && !fwdMeters) {
        if (savedCapturePos) {
          player.root.position.set(savedCapturePos.x, player.root.position.y, savedCapturePos.z);
          savedCapturePos = null;
        }
        return;
      }
      if (!savedCapturePos) {
        savedCapturePos = { x: player.root.position.x, z: player.root.position.z };
      }
      const y = player.yaw;
      const fx = Math.sin(y), fz = Math.cos(y);
      const rx = -fz, rz = fx;
      player.root.position.set(
        savedCapturePos.x + rx * sideMeters + fx * fwdMeters,
        player.root.position.y,
        savedCapturePos.z + rz * sideMeters + fz * fwdMeters
      );
    },
    setDebugHideLamp(hide) {
      world.setDebugHideOverlapLamp(!!hide);
    },
    setAnimState(name, timeSec = 0) {
      player.setAnimOverride(name, timeSec);
    },
    teleport(x, z, yaw) { player.teleport(x, z, yaw); },
  };
  window.__SINDAE = api;
  window.__SINDAE_V2__ = api;

  setProgress(100, '완료!');
  loaderEl.classList.add('hidden'); loaderEl.style.opacity = '0'; loaderEl.style.pointerEvents = 'none'; loaderEl.style.display = 'none';

  let last = performance.now();
  let chunkTimer = 0;
  let fpsFrameCount = 0;
  let fpsWindowStart = performance.now();
  document.addEventListener('visibilitychange', () => {
    fpsWindowStart = last = performance.now();
    fpsFrameCount = 0;
  });

  function animate(now) {
    if (ui.mapOpen) {
      // Pause movement, streaming, rendering and the FPS window together.
      last = fpsWindowStart = now;
      fpsFrameCount = 0;
      requestAnimationFrame(animate);
      return;
    }
    const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, .15);
    last = now;

    // Automatic FPS monitor: evaluate over first 90 rendered frames (~1.5-3s on real GPU) and every 90 frames thereafter
    fpsFrameCount++;
    if (fpsFrameCount >= 90) {
      const elapsedSec = Math.max(0.001, (now - fpsWindowStart) / 1000);
      measuredAvgFps = Number((fpsFrameCount / elapsedSec).toFixed(1));
      fpsFrameCount = 0;
      fpsWindowStart = now;
      if (qualityTier !== 'low' && measuredAvgFps < 30) {
        fpsAutoDowngraded = true;
        applyQualityTier(qualityTier === 'high' ? 'medium' : 'low', `auto-fps-downgrade(${measuredAvgFps}fps)`);
      }
    }

    // Slow frames still cover the right distance. Keep collision tests
    // and the foot cycle at a fine step, even during a short GPU stall.
    const steps = Math.max(1,Math.ceil(dt/.04));
    for (let i=0;i<steps;i++) {
      player.update(dt/steps,world,traffic);
      traffic.update(dt/steps,player.root.position,qualityTier);
    }
    if (ui && ui.update) ui.update(); else if (ui && ui.drawMinimap) ui.drawMinimap();

    sun.position.set(player.root.position.x + 32.3, 125, player.root.position.z + 94.8);
    sun.target.position.set(player.root.position.x, 0, player.root.position.z);
    sun.target.updateMatrixWorld();

    chunkTimer += dt;
    if (chunkTimer > 1.2) {
      chunkTimer = 0;
      world.ensureChunksNear(player.root.position.x, player.root.position.z, 900);
    }

    world.updateVisibility(player.root.position.x, player.root.position.z, qualityTier);

    world.wind.value = now * 0.001;
    try {
      pipeline.render(qualityTier);
    } catch (error) {
      fail(error);
      return;
    }
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  window.addEventListener('resize', () => {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    player.resizeCamera();
    const targetTier = fpsAutoDowngraded ? qualityTier : detectDefaultTier();
    if (targetTier !== qualityTier) {
      applyQualityTier(targetTier, 'viewport-resize');
    } else {
      renderer.setSize(w, h, false);
      pipeline.resize();
    }
  });
}
