(async function() {
  const loaderEl = document.getElementById('loader');
  const loaderMsg = document.getElementById('loaderMsg');
  const loaderFill = document.getElementById('loaderFill');
  const setProgress = (pct, msg) => {
    loaderFill.style.width = pct + '%';
    if (msg) loaderMsg.textContent = msg;
  };

  const canvas = document.getElementById('world');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
  if (THREE.ACESFilmicToneMapping) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
  }

  const scene = new THREE.Scene();
  const daySky = new THREE.Color(0x9ecae8);
  const nightSky = new THREE.Color(0x0c1324);
  scene.background = daySky.clone();
  scene.fog = new THREE.FogExp2(0x9ecae8, 0.00145);

  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.25, 1300);

  // Lighting
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x8f8578, 0.85);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff5e4, 1.25);
  sun.position.set(80, 120, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 260;
  const sc = 72;
  sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
  sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
  sun.shadow.bias = -0.0008;
  scene.add(sun);
  scene.add(sun.target);

  // Load manifest + far LOD first (tiny initial footprint)
  setProgress(20, '신대지구 지도 구조 불러오는 중...');
  const [manifest, farLod] = await Promise.all([
    fetch('data/manifest.json').then(r => r.json()),
    fetch('data/far_lod.json').then(r => r.json()),
  ]);

  const mats = window.SindaeTex.init();
  const world = new window.SindaeWorld(scene, mats, manifest);
  world.initFarLod(farLod);

  setProgress(48, '주변 거리와 건물 생성 중...');
  const player = new window.SindaePlayer(scene, world, manifest.spawn);
  await Promise.all([
    world.updateStreaming(manifest.spawn.x, manifest.spawn.z, 380, 760),
    player.loadModel(),
  ]);

  setProgress(88, '행인과 차량 배치 중...');
  const traffic = new window.SindaeTraffic(scene, world);
  traffic.tryInit();

  let isNight = false;
  function applyTimeOfDay(night) {
    isNight = night;
    if (night) {
      scene.background.copy(nightSky);
      scene.fog.color.copy(nightSky);
      scene.fog.density = 0.0021;
      hemi.color.setHex(0x2d436e);
      hemi.groundColor.setHex(0x131722);
      hemi.intensity = 0.22;
      sun.color.setHex(0x8aa8d8);
      sun.intensity = 0.24;
      renderer.toneMappingExposure = 1.15;
      for (const m of mats.allEmissiveMats) m.emissiveIntensity = 1.35;
      world.ground.material.color.setHex(0x4a4e55);
      mats.lampMat.emissiveIntensity = 2.4;
      mats.glowMat.opacity = 0.92;
      mats.farLodMat.color.setHex(0x4a5568);
      for (const sm of Object.values(mats.signCache)) sm.emissiveIntensity = 0.85;
    } else {
      scene.background.copy(daySky);
      scene.fog.color.copy(daySky);
      scene.fog.density = 0.00135;
      hemi.color.setHex(0xdbeafe);
      hemi.groundColor.setHex(0x8f8578);
      hemi.intensity = 0.72;
      sun.color.setHex(0xfff5e4);
      sun.intensity = 1.10;
      renderer.toneMappingExposure = 1.08;
      for (const m of mats.allEmissiveMats) m.emissiveIntensity = 0.0;
      world.ground.material.color.setHex(0xffffff);
      mats.lampMat.emissiveIntensity = 0.1;
      mats.glowMat.opacity = 0.0;
      mats.farLodMat.color.setHex(0xffffff);
      for (const sm of Object.values(mats.signCache)) sm.emissiveIntensity = 0.12;
    }
    const timeIcon = document.getElementById('timeIcon');
    const timeText = document.getElementById('timeText');
    const btnTime = document.getElementById('btnTime');
    if (timeIcon) timeIcon.textContent = night ? '☾' : '☀';
    if (timeText) timeText.textContent = night ? '밤' : '낮';
    if (btnTime) btnTime.classList.toggle('active', night);
    return isNight;
  }

  const ui = new window.SindaeUI(canvas, player, manifest, {
    toggleDayNight: () => applyTimeOfDay(!isNight),
    teleport: async (x, z, yaw) => {
      player.teleport(x, z, yaw);
      await world.updateStreaming(x, z, 380, 760);
    },
  });

  // Resize handler (handles Fold folding/unfolding & portrait/landscape rotation cleanly!)
  function onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', onResize);

  // Forced synthetic input for automated visual verification of walk/run poses
  let syntheticInput = null;
  window.__SINDAE__ = {
    setNight: (v) => applyTimeOfDay(Boolean(v)),
    setInput: (inp) => { syntheticInput = inp; },
    teleport: async (x, z, yaw) => { player.teleport(x, z, yaw); await world.updateStreaming(x, z, 380, 760); },
    getStats: () => ({
      loadedChunks: world.loadedChunks.size,
      totalChunks: manifest.chunks.length,
      loadedChunkBytes: world.loadedBytes,
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      playerPos: { x: +player.root.position.x.toFixed(2), y: +player.root.position.y.toFixed(2), z: +player.root.position.z.toFixed(2) },
      speed: +player.speed.toFixed(2),
      isNight,
    }),
  };

  setProgress(100, '준비 완료!');
  setTimeout(() => loaderEl.classList.add('done'), 180);

  let lastT = performance.now();
  let streamTimer = 0;
  let locTimer = 0;

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastT) * 0.001);
    lastT = now;

    const inp = syntheticInput || ui.getInput();
    player.update(dt, inp, camera);
    traffic.update(dt);

    // Follow player with directional shadow frustum
    sun.position.set(player.root.position.x + 65, 110, player.root.position.z + 50);
    sun.target.position.set(player.root.position.x, 0, player.root.position.z);

    streamTimer += dt;
    if (streamTimer > 1.2) {
      streamTimer = 0;
      world.updateStreaming(player.root.position.x, player.root.position.z, 380, 760);
    }

    locTimer += dt;
    if (locTimer > 0.6) {
      locTimer = 0;
      ui.locLabel.textContent = world.getNearestRoadName(player.root.position.x, player.root.position.z);
    }

    ui.updateMinimap(player.root.position.x, player.root.position.z, player.yaw, isNight);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
})();
