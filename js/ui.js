(function() {
  window.SindaeUI = class SindaeUI {
    constructor(canvas, player, manifest, callbacks) {
      this.canvas = canvas;
      this.player = player;
      this.manifest = manifest;
      this.callbacks = callbacks;

      this.keys = {};
      this.joy = { active: false, id: null, dx: 0, dy: 0 };
      this.touchRunToggle = false;
      this.touchRunHold = false;
      this.drag = { active: false, id: null, lx: 0, ly: 0 };
      this.pinchDist = 0;

      this.minimapCanvas = document.getElementById('minimap');
      this.mctx = this.minimapCanvas.getContext('2d');
      this.locLabel = document.getElementById('locLabel');

      this.setupKeyboard();
      this.setupJoystick();
      this.setupCameraDrag();
      this.setupButtons();
      this.buildLandmarkList();
    }

    setupKeyboard() {
      window.addEventListener('keydown', e => {
        this.keys[e.code] = true;
      });
      window.addEventListener('keyup', e => {
        this.keys[e.code] = false;
      });
    }

    setupJoystick() {
      const zone = document.getElementById('joyZone');
      const knob = document.getElementById('joyKnob');
      const maxR = 34;

      const updateKnob = (clientX, clientY) => {
        const rect = zone.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
        this.joy.dx = dx / maxR;
        this.joy.dy = dy / maxR;
      };

      zone.addEventListener('pointerdown', e => {
        e.stopPropagation();
        this.joy.active = true;
        this.joy.id = e.pointerId;
        zone.setPointerCapture(e.pointerId);
        updateKnob(e.clientX, e.clientY);
      });
      zone.addEventListener('pointermove', e => {
        if (!this.joy.active || e.pointerId !== this.joy.id) return;
        updateKnob(e.clientX, e.clientY);
      });
      const endJoy = e => {
        if (e.pointerId !== this.joy.id) return;
        this.joy.active = false;
        this.joy.id = null;
        this.joy.dx = 0;
        this.joy.dy = 0;
        knob.style.transform = 'translate(0px, 0px)';
      };
      zone.addEventListener('pointerup', endJoy);
      zone.addEventListener('pointercancel', endJoy);
    }

    setupCameraDrag() {
      const c = this.canvas;
      c.addEventListener('pointerdown', e => {
        if (this.drag.active) return;
        this.drag.active = true;
        this.drag.id = e.pointerId;
        this.drag.lx = e.clientX;
        this.drag.ly = e.clientY;
        c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', e => {
        if (!this.drag.active || e.pointerId !== this.drag.id) return;
        const dx = e.clientX - this.drag.lx;
        const dy = e.clientY - this.drag.ly;
        this.drag.lx = e.clientX;
        this.drag.ly = e.clientY;
        this.player.camYaw -= dx * 0.0065;
        this.player.camPitch = Math.max(0.08, Math.min(0.85, this.player.camPitch + dy * 0.005));
      });
      const endDrag = e => {
        if (e.pointerId !== this.drag.id) return;
        this.drag.active = false;
        this.drag.id = null;
      };
      c.addEventListener('pointerup', endDrag);
      c.addEventListener('pointercancel', endDrag);

      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.player.camDist = Math.max(3.4, Math.min(14.0, this.player.camDist + e.deltaY * 0.005));
      }, { passive: false });
    }

    setupButtons() {
      const btnRun = document.getElementById('btnRun');
      const syncRunBtn = () => {
        const on = this.touchRunToggle || this.touchRunHold;
        btnRun.classList.toggle('running', on);
        btnRun.setAttribute('aria-pressed', String(on));
      };
      btnRun.addEventListener('click', e => {
        e.stopPropagation();
        this.touchRunToggle = !this.touchRunToggle;
        syncRunBtn();
      });

      const btnTime = document.getElementById('btnTime');
      const timeIcon = document.getElementById('timeIcon');
      const timeText = document.getElementById('timeText');
      btnTime.addEventListener('click', () => {
        const isNight = this.callbacks.toggleDayNight();
        timeIcon.textContent = isNight ? '☾' : '☀';
        timeText.textContent = isNight ? '밤' : '낮';
        btnTime.classList.toggle('active', isNight);
      });

      const btnPlaces = document.getElementById('btnPlaces');
      const popup = document.getElementById('placePopup');
      btnPlaces.addEventListener('click', e => {
        e.stopPropagation();
        const open = popup.hidden;
        popup.hidden = !open;
        btnPlaces.setAttribute('aria-expanded', String(open));
      });
      window.addEventListener('pointerdown', e => {
        if (!popup.hidden && !popup.contains(e.target) && e.target !== btnPlaces) {
          popup.hidden = true;
          btnPlaces.setAttribute('aria-expanded', 'false');
        }
      });
    }

    buildLandmarkList() {
      const list = document.getElementById('placeList');
      const popup = document.getElementById('placePopup');
      const btnPlaces = document.getElementById('btnPlaces');
      list.innerHTML = '';
      for (const lm of this.manifest.landmarks || []) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'place-item';
        b.textContent = lm.name;
        b.addEventListener('click', () => {
          this.callbacks.teleport(lm.x, lm.z, lm.yaw);
          popup.hidden = true;
          btnPlaces.setAttribute('aria-expanded', 'false');
        });
        list.appendChild(b);
      }
    }

    getInput() {
      let mx = this.joy.dx;
      let mz = -this.joy.dy;
      if (this.keys.KeyW || this.keys.ArrowUp) mz += 1;
      if (this.keys.KeyS || this.keys.ArrowDown) mz -= 1;
      if (this.keys.KeyD || this.keys.ArrowRight) mx += 1;
      if (this.keys.KeyA || this.keys.ArrowLeft) mx -= 1;
      const run = Boolean(
        this.keys.ShiftLeft || this.keys.ShiftRight ||
        this.touchRunToggle || this.touchRunHold ||
        (this.joy.active && Math.hypot(this.joy.dx, this.joy.dy) > 0.92)
      );
      return { mx, mz, run };
    }

    updateMinimap(px, pz, yaw, isNight) {
      const ctx = this.mctx;
      const W = this.minimapCanvas.width;
      const H = this.minimapCanvas.height;
      const scale = 0.24; // meters -> px (~330m radius visible)

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = isNight ? '#0f172a' : '#1e293b';
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(W * 0.5, H * 0.5);

      const mm = this.manifest.minimap;
      // Parks
      ctx.fillStyle = 'rgba(74, 222, 128, 0.34)';
      for (const poly of mm.parks) {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i++) {
          const sx = (poly[i][0] - px) * scale;
          const sy = (poly[i][1] - pz) * scale;
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
      }
      // Waters
      ctx.fillStyle = 'rgba(56, 189, 248, 0.52)';
      for (const poly of mm.waters) {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i++) {
          const sx = (poly[i][0] - px) * scale;
          const sy = (poly[i][1] - pz) * scale;
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
      }
      // Roads
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.lineCap = 'round';
      for (const r of mm.roads) {
        ctx.lineWidth = Math.max(1.2, r.w * scale * 0.7);
        ctx.beginPath();
        for (let i = 0; i < r.pts.length; i++) {
          const sx = (r.pts[i][0] - px) * scale;
          const sy = (r.pts[i][1] - pz) * scale;
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Heading cone
      const headAng = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      ctx.save();
      ctx.rotate(-headAng + Math.PI);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 22, -Math.PI * 0.5 - 0.45, -Math.PI * 0.5 + 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Player dot
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  };
})();
