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

  // Run toggle button
  btnRun.addEventListener('click', () => {
    player.running = !player.running;
    btnRun.setAttribute('aria-pressed', String(player.running));
  });

  // Touch / pointer virtual joystick
  let joyId = null;
  let joyCenter = { x: 0, y: 0 };
  const maxR = 36;
  const resetJoy = () => {
    joyId = null;
    player.moveInput.x = 0;
    player.moveInput.y = 0;
    joyKnob.style.transform = 'translate(0px, 0px)';
  };
  joyZone.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    joyZone.setPointerCapture(e.pointerId);
    joyId = e.pointerId;
    const r = joyZone.getBoundingClientRect();
    joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  joyZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyId) return;
    const dx = e.clientX - joyCenter.x;
    const dy = e.clientY - joyCenter.y;
    const d = Math.hypot(dx, dy);
    const cl = Math.min(d, maxR);
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * cl, ky = Math.sin(ang) * cl;
    joyKnob.style.transform = 'translate(' + kx + 'px,' + ky + 'px)';
    player.moveInput.x = kx / maxR;
    player.moveInput.y = -ky / maxR;
  });
  joyZone.addEventListener('pointerup', resetJoy);
  joyZone.addEventListener('pointercancel', resetJoy);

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

  // Minimap renderer (Tenjin-style radar + FOV cone!)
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
    drawMinimap,
    setNightUI(night) {
      isNight = night;
      timeIcon.textContent = isNight ? '☾' : '☀';
      timeText.textContent = isNight ? '밤' : '낮';
    }
  };
}
