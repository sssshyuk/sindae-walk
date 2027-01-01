import { initDistrictMap } from './district-map.js?v=6';

export function initUI({ manifest, player, world, onToggleNight }) {
  const btnTime = document.getElementById('btnTime');
  const timeIcon = document.getElementById('timeIcon');
  const timeText = document.getElementById('timeText');
  const btnPlaces = document.getElementById('btnPlaces');
  const placePopup = document.getElementById('placePopup');
  const placeList = document.getElementById('placeList');
  const locLabel = document.getElementById('locLabel');
  const btnRun = document.getElementById('btnRun');
  const joyZone = document.getElementById('joyZone');
  const joyKnob = document.getElementById('joyKnob');
  const canvas = document.getElementById('world');
  const mmCanvas = document.getElementById('minimap');
  const mmCtx = mmCanvas.getContext('2d');

  let isNight = false;
  btnTime.addEventListener('click', () => {
    isNight = !isNight;
    timeIcon.textContent = isNight ? '☾' : '☀';
    timeText.textContent = isNight ? '밤' : '낮';
    onToggleNight(isNight);
  });

  // Landmarks
  for (const lm of (manifest.landmarks || [])) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'place-item';
    b.textContent = lm.name;
    b.addEventListener('click', () => {
      player.teleport(lm.x, lm.z, lm.yaw || 0);
      locLabel.textContent = lm.name;
      placePopup.hidden = true;
      btnPlaces.setAttribute('aria-expanded', 'false');
      world.ensureChunksNear(lm.x, lm.z);
    });
    placeList.appendChild(b);
  }
  btnPlaces.addEventListener('click', () => {
    const open = placePopup.hidden;
    placePopup.hidden = !open;
    btnPlaces.setAttribute('aria-expanded', String(open));
  });

  // The joystick and the run button have independent owners. On touch screens
  // the second finger gets pointer events but often never generates a click.
  let runId = null, started = 0;
  const tapMs = 220;
  let lastRunLabel = '';
  function syncRun() {
    const label = player.running
      ? (player.activeAction === player.actions.run ? '달리는 중' : '달리기 켬')
      : '달리기';
    if (lastRunLabel === label) return;
    lastRunLabel = label;
    btnRun.setAttribute('aria-pressed',String(player.running));
    btnRun.textContent = label;
  }

  btnRun.addEventListener('pointerdown', e => {
    if (runId !== null || e.button !== 0) return;
    runId = e.pointerId;
    btnRun.setPointerCapture(runId);
    started = performance.now();
    player.runHeld = true;
    player.forwardAt = started + tapMs;
    syncRun();
  });
  function releaseRun(e) {
    if (runId === null || (e && e.pointerId !== runId)) return;
    if (e?.type === 'pointerup' && performance.now()-started < tapMs) {
      player.runToggled = !player.runToggled;
    }
    runId = null;
    player.runHeld = false;
    player.forwardAt = Infinity;
    syncRun();
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    btnRun.addEventListener(event,releaseRun);
  }
  // Keyboard and assistive activation don't produce a preceding pointerdown.
  btnRun.addEventListener('click', e => {
    if (e.detail !== 0 || runId !== null) return;
    player.runToggled = !player.runToggled;
    syncRun();
  });
  btnRun.addEventListener('contextmenu',e => e.preventDefault());

  let joyId = null, maxR = 36;
  const joyCenter = { x: 0, y: 0 };
  function resetJoy(e) {
    if (e && e.pointerId !== joyId) return;
    joyId = null;
    player.moveInput.x = 0;
    player.moveInput.y = 0;
    joyKnob.style.transform = 'translate(0px, 0px)';
  }
  function moveJoy(e) {
    if (e.pointerId !== joyId) return;
    const dx = e.clientX - joyCenter.x;
    const dy = e.clientY - joyCenter.y;
    const d = Math.hypot(dx,dy);
    const scale = maxR / Math.max(d,maxR);
    joyKnob.style.transform = 'translate(' + dx*scale + 'px,' + dy*scale + 'px)';
    // Reach full speed just inside the rim even on the small landscape stick.
    const force = Math.min(1,d/(maxR*.86)) / Math.max(1,d);
    player.moveInput.x = dx*force;
    player.moveInput.y = -dy*force;
  }
  joyZone.addEventListener('pointerdown', e => {
    if (joyId !== null || e.button !== 0) return;
    joyId = e.pointerId;
    joyZone.setPointerCapture(joyId);
    const r = joyZone.getBoundingClientRect();
    maxR = (r.width - joyKnob.offsetWidth)/2;
    joyCenter.x = r.left + r.width/2;
    joyCenter.y = r.top + r.height/2;
    moveJoy(e);
  });
  joyZone.addEventListener('pointermove',moveJoy);
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    joyZone.addEventListener(event,resetJoy);
  }

  // Camera drag orbit on main canvas
  let dragId = null, lastX = 0, lastY = 0;
  canvas.addEventListener('pointerdown', (e) => {
    dragId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragId) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    player.camYaw -= dx * 0.0065;
    player.camPitch = Math.max(-0.14, Math.min(0.85, player.camPitch + dy * 0.005));
  });
  window.addEventListener('pointerup', (e) => { if (e.pointerId === dragId) dragId = null; });
  window.addEventListener('pointercancel', (e) => { if (e.pointerId === dragId) dragId = null; });

  function cancelInput() {
    resetJoy();
    releaseRun();
    dragId = null;
    player.keys = {};
    player.runToggled = false;
    syncRun();
  }
  window.addEventListener('blur',cancelInput);
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) cancelInput();
  });

  const map = initDistrictMap(manifest,player,world,cancelInput);

  // Minimap renderer
  function drawMinimap() {
    const W = mmCanvas.width, H = mmCanvas.height;
    mmCtx.fillStyle = '#141b26';
    mmCtx.fillRect(0, 0, W, H);
    const px = player.root.position.x, pz = player.root.position.z;
    const scale = 0.55; // pixels per meter
    const cx = W * 0.5, cy = H * 0.5;

    // Roads
    mmCtx.strokeStyle = '#475569';
    mmCtx.lineWidth = 2.5;
    mmCtx.beginPath();
    for (const r of world.drivableRoads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const x0 = cx + (r.pts[i][0] - px) * scale;
        const y0 = cy + (r.pts[i][1] - pz) * scale;
        const x1 = cx + (r.pts[i+1][0] - px) * scale;
        const y1 = cy + (r.pts[i+1][1] - pz) * scale;
        if (Math.abs(x0 - cx) > W && Math.abs(x1 - cx) > W) continue;
        mmCtx.moveTo(x0, y0); mmCtx.lineTo(x1, y1);
      }
    }
    mmCtx.stroke();

    // Buildings
    mmCtx.fillStyle = '#64748b';
    for (const b of world.allBuildings) {
      const bx = cx + (b.cx - px) * scale;
      const by = cy + (b.cz - pz) * scale;
      if (bx < -20 || bx > W + 20 || by < -20 || by > H + 20) continue;
      const bw = Math.max(3, (b.maxx - b.minx) * scale);
      const bh = Math.max(3, (b.maxz - b.minz) * scale);
      mmCtx.fillRect(bx - bw*0.5, by - bh*0.5, bw, bh);
    }

    // Camera FOV cone
    mmCtx.save();
    mmCtx.translate(cx, cy);
    mmCtx.rotate(-player.camYaw + Math.PI);
    const grad = mmCtx.createRadialGradient(0, 0, 2, 0, 0, 34);
    grad.addColorStop(0, 'rgba(251,191,36,0.55)');
    grad.addColorStop(1, 'rgba(251,191,36,0.0)');
    mmCtx.fillStyle = grad;
    mmCtx.beginPath();
    mmCtx.moveTo(0, 0);
    mmCtx.arc(0, 0, 34, -Math.PI*0.5 - 0.45, -Math.PI*0.5 + 0.45);
    mmCtx.closePath();
    mmCtx.fill();
    mmCtx.restore();

    // Player dot
    mmCtx.fillStyle = '#ffffff';
    mmCtx.strokeStyle = '#0f172a';
    mmCtx.lineWidth = 2;
    mmCtx.beginPath();
    mmCtx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    mmCtx.fill();
    mmCtx.stroke();
  }

  return {
    get mapOpen() { return map.open; },
    update() { syncRun(); map.updateLocation(); drawMinimap(); },
    drawMinimap,
    setNightUI(night) {
      isNight = night;
      timeIcon.textContent = isNight ? '☾' : '☀';
      timeText.textContent = isNight ? '밤' : '낮';
    }
  };
}
