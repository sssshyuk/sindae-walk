import * as THREE from 'three';

export class PlayerController {
  constructor(scene, camera, gltfLoader, spawn) {
    this.scene = scene;
    this.camera = camera;
    this.gltfLoader = gltfLoader;
    this.root = new THREE.Group();
    this.root.position.set(spawn.x, 0, spawn.z);
    this.scene.add(this.root);

    this.yaw = spawn.yaw || 0;
    this.camYaw = this.yaw;
    this.camPitch = 0.09;
    this.camDist = 3.85;
    this.running = false;
    this.moveInput = { x: 0, y: 0 };
    this.keys = {};
    this.mixer = null;
    this.actions = {};
    this.activeAction = null;
    this.overrideCamera = null;
    this.animOverride = null;

    // Soft radial contact shadow under hero's feet
    const sc = document.createElement('canvas'); sc.width = 64; sc.height = 64;
    const sg = sc.getContext('2d');
    const gr = sg.createRadialGradient(32, 32, 4, 32, 32, 30);
    gr.addColorStop(0, 'rgba(0,0,0,0.48)');
    gr.addColorStop(0.55, 'rgba(0,0,0,0.18)');
    gr.addColorStop(1, 'rgba(0,0,0,0.0)');
    sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
    const shGeo = new THREE.CircleGeometry(0.58, 24);
    shGeo.rotateX(-Math.PI / 2);
    const shMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false });
    this.shadowDisc = new THREE.Mesh(shGeo, shMat);
    this.shadowDisc.position.y = 0.045;
    this.root.add(this.shadowDisc);

    // Subtle warm local street-fill light active at night so hero & nearby sidewalk read clearly!
    this.nightFill = new THREE.PointLight(0xffe0b2, 0.0, 22, 1.3);
    this.nightFill.position.set(0, 3.2, 1.6);
    this.root.add(this.nightFill);

    this._bindKeyboard();
  }

  setNight(isNight) {
    this.nightFill.intensity = isNight ? 3.6 : 0.0;
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.running = true;
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.running = false;
    });
  }

  async loadModel() {
    const gltf = await this.gltfLoader.loadAsync('./models/jeonha_v2.glb');
    this.model = gltf.scene;
    const box = new THREE.Box3().setFromObject(this.model);
    const h = box.max.y - box.min.y;
    if (h > 0.1) {
      const s = 1.72 / h;
      this.model.scale.setScalar(s);
      box.setFromObject(this.model);
      this.model.position.y = -box.min.y;
    }
    this.model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material && o.material.name && (o.material.name.includes('Top_') || o.material.name.includes('Trim_'))) { o.material.roughness = 0.96; o.material.envMapIntensity = 0.42; }
        let m = o.material;
        if (m.name.startsWith('Skin_')) {
          const pixels = new Uint8Array(128*128*4);
          for (let i=0; i<pixels.length; i+=4) {
            pixels.set([119+Math.random()*18,119+Math.random()*18,254,255],i);
          }
          const pores = new THREE.DataTexture(pixels,128,128);
          pores.wrapS = pores.wrapT = THREE.RepeatWrapping;
          pores.repeat.set(12,12);
          pores.minFilter = THREE.LinearMipmapLinearFilter;
          pores.magFilter = THREE.LinearFilter;
          pores.generateMipmaps = pores.needsUpdate = true;
          m.normalMap = m.roughnessMap = pores;
          m.roughness = 1;
          m.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
              float rim = pow(1.0-saturate(dot(normal,normalize(vViewPosition))),3.);
              outgoingLight += reflectedLight.indirectDiffuse*vec3(.32,.095,.055)*rim;
              #include <opaque_fragment>
            `);
          };
        }
        if (m && (m.name || '').includes('HairStrands')) {
          const hair = new THREE.MeshPhysicalMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(hair,m);
          hair.defines = { STANDARD: '', PHYSICAL: '' };
          hair.anisotropy = 0.58;
          hair.anisotropyRotation = Math.PI/2;
          o.material = m = hair;
          m.alphaTest = 0.14;
          m.transparent = true;
          m.side = THREE.DoubleSide;
          m.depthWrite = true;
          m.roughness = 0.56;
        }
      }
    });
    this.root.add(this.model);

    if (gltf.animations && gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(this.model);
      for (const clip of gltf.animations) {
        const key = clip.name.toLowerCase();
        if (key.includes('idle')) this.actions.idle = this.mixer.clipAction(clip);
        else if (key.includes('walk')) this.actions.walk = this.mixer.clipAction(clip);
        else if (key.includes('run')) this.actions.run = this.mixer.clipAction(clip);
      }
      this._play('idle');
      this.mixer.update(0.016);
    }
    this.root.rotation.y = this.yaw;
    this.updateCamera(0);
  }

  setAnimOverride(name, timeSec = 0) {
    if (!name) {
      this.animOverride = null;
      this._play('idle');
      return;
    }
    const act = this.actions[name.toLowerCase()];
    if (!act || !this.mixer) return;
    this.animOverride = { name: name.toLowerCase(), timeSec };
    for (const a of Object.values(this.actions)) {
      if (a !== act) a.stop();
    }
    act.reset().play();
    act.paused = true;
    act.time = timeSec;
    this.activeAction = act;
    this.mixer.update(0);
  }

  _play(name) {
    if (this.animOverride) return;
    const next = this.actions[name] || this.actions.idle;
    if (!next || next === this.activeAction) return;
    if (this.activeAction) this.activeAction.fadeOut(0.18);
    next.reset().fadeIn(0.18).play();
    this.activeAction = next;
  }

  teleport(x, z, yaw = 0) {
    this.root.position.set(x, 0, z);
    this.yaw = yaw;
    this.camYaw = yaw;
    this.root.rotation.y = yaw;
  }

  update(dt, world) {
    let ix = this.moveInput.x;
    let iy = this.moveInput.y;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) iy += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) iy -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) ix += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) ix -= 1;

    const mag = Math.hypot(ix, iy);
    if (mag > 0.05) {
      const nx = ix / Math.max(1, mag);
      const ny = iy / Math.max(1, mag);
      const fwdX = Math.sin(this.camYaw), fwdZ = Math.cos(this.camYaw);
      const rgtX = -fwdZ, rgtZ = fwdX;
      const dirX = fwdX * ny + rgtX * nx;
      const dirZ = fwdZ * ny + rgtZ * nx;
      const speed = this.running ? 6.4 : 2.8;
      const tx = this.root.position.x + dirX * speed * dt;
      const tz = this.root.position.z + dirZ * speed * dt;
      if (!world.collides(tx, this.root.position.z)) this.root.position.x = tx;
      if (!world.collides(this.root.position.x, tz)) this.root.position.z = tz;
      const targetYaw = Math.atan2(dirX, dirZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 10);
      this.root.rotation.y = this.yaw;
      this._play(this.running ? 'run' : 'walk');
    } else {
      this._play('idle');
    }

    if (this.mixer) {
      if (this.animOverride) {
        if (this.activeAction) this.activeAction.time = this.animOverride.timeSec;
        this.mixer.update(0);
      } else {
        this.mixer.update(dt);
      }
    }
    this.updateCamera(dt);
  }

  updateCamera() {
    if (this.overrideCamera) {
      const { pos, look } = this.overrideCamera;
      this.camera.position.set(pos[0], pos[1], pos[2]);
      this.camera.lookAt(look[0], look[1], look[2]);
      return;
    }
    const px = this.root.position.x, pz = this.root.position.z;
    const wide = this.camera.aspect > 2;
    const distance = wide ? 4.5 : this.camDist;
    const h = Math.sin(this.camPitch) * distance;
    const d = Math.cos(this.camPitch) * distance;
    const cx = px - Math.sin(this.camYaw) * d;
    const cz = pz - Math.cos(this.camYaw) * d;
    this.camera.position.set(cx, 1.55 + h, cz);
    this.camera.lookAt(px, wide ? 1.32 : 1.15, pz);
  }
}
