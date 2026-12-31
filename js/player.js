(function() {
  window.SindaePlayer = class SindaePlayer {
    constructor(scene, world, spawn) {
      this.scene = scene;
      this.world = world;
      this.root = new THREE.Group();
      this.root.position.set(spawn.x, 0, spawn.z);
      this.scene.add(this.root);

      this.yaw = spawn.yaw || 0;
      this.model = null;
      this.bones = {};
      this.restPose = {};
      this.animPhase = 0;
      this.speed = 0;
      this.isRunning = false;

      // Camera orbit state
      this.camYaw = this.yaw + Math.PI; // behind player
      this.camPitch = 0.16;
      this.camDist = 5.4;
      this.camTarget = new THREE.Vector3(spawn.x, 1.45, spawn.z);

      // Soft contact shadow disc under player
      const shGeo = new THREE.CircleGeometry(0.52, 20);
      shGeo.rotateX(-Math.PI / 2);
      const shMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });
      this.shadowDisc = new THREE.Mesh(shGeo, shMat);
      this.shadowDisc.position.y = 0.055;
      this.root.add(this.shadowDisc);
    }

    async loadModel() {
      const LoaderCtor = THREE.GLTFLoader || (window.TX && window.TX.GLTFLoader) || window.GLTFLoader;
      const loader = new LoaderCtor();
      const gltf = await new Promise((resolve, reject) => {
        loader.load('models/jeonha_casual.glb', resolve, undefined, reject);
      });
      this.model = gltf.scene;
      this.model.traverse(obj => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = false;
          obj.frustumCulled = false;
        }
        if (obj.isBone) {
          this.bones[obj.name] = obj;
          this.restPose[obj.name] = {
            rx: obj.rotation.x, ry: obj.rotation.y, rz: obj.rotation.z,
            py: obj.position.y,
          };
        }
      });

      // Normalize height to ~1.76m and seat feet cleanly at y=0
      const box = new THREE.Box3().setFromObject(this.model);
      const h = box.max.y - box.min.y;
      const scale = h > 0.1 ? (1.76 / h) : 1.0;
      this.model.scale.setScalar(scale);
      this.model.updateMatrixWorld(true);
      const box2 = new THREE.Box3().setFromObject(this.model);
      this.model.position.y = -box2.min.y + 0.03;
      this.root.add(this.model);
      this.root.rotation.y = this.yaw;
    }

    teleport(x, z, yaw) {
      this.root.position.set(x, 0, z);
      this.yaw = yaw || 0;
      this.root.rotation.y = this.yaw;
      this.camYaw = this.yaw + Math.PI;
      this.camTarget.set(x, 1.45, z);
    }

    update(dt, input, camera) {
      // input: { mx, mz, run } in camera-local screen space (mx: right, mz: forward)
      const mag = Math.min(1, Math.hypot(input.mx, input.mz));
      const wantRun = Boolean(input.run) && mag > 0.15;
      this.isRunning = wantRun;

      const maxSpd = wantRun ? 9.2 : 4.2;
      const targetSpd = mag * maxSpd;
      this.speed += (targetSpd - this.speed) * Math.min(1, dt * 12);

      if (mag > 0.08) {
        // Camera forward on XZ plane
        const fwdX = -Math.sin(this.camYaw);
        const fwdZ = -Math.cos(this.camYaw);
        const rightX = Math.cos(this.camYaw);
        const rightZ = -Math.sin(this.camYaw);
        const wx = fwdX * input.mz + rightX * input.mx;
        const wz = fwdZ * input.mz + rightZ * input.mx;
        const wl = Math.hypot(wx, wz) || 1;
        const ux = wx / wl, uz = wz / wl;

        // Smoothly rotate character toward movement direction
        const targetYaw = Math.atan2(ux, uz);
        let diff = targetYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * Math.min(1, dt * 11);
        this.root.rotation.y = this.yaw;

        // Move with building collision sliding
        const step = this.speed * dt;
        const curX = this.root.position.x, curZ = this.root.position.z;
        const nx = curX + ux * step;
        const nz = curZ + uz * step;
        if (!this.world.collidesBuilding(nx, nz, 0.65)) {
          this.root.position.x = nx;
          this.root.position.z = nz;
        } else if (!this.world.collidesBuilding(nx, curZ, 0.65)) {
          this.root.position.x = nx;
        } else if (!this.world.collidesBuilding(curX, nz, 0.65)) {
          this.root.position.z = nz;
        }

        // Clamp inside Sindae district bounds
        const b = this.world.manifest.bounds;
        this.root.position.x = Math.max(b.minx + 10, Math.min(b.maxx - 10, this.root.position.x));
        this.root.position.z = Math.max(b.minz + 10, Math.min(b.maxz - 10, this.root.position.z));
      }

      // Animate skeleton
      this.animateBones(dt);

      // Smooth 3rd-person orbit camera
      const px = this.root.position.x, pz = this.root.position.z;
      this.camTarget.x += (px - this.camTarget.x) * Math.min(1, dt * 10);
      this.camTarget.z += (pz - this.camTarget.z) * Math.min(1, dt * 10);
      this.camTarget.y = 1.62;

      const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
      const camX = this.camTarget.x + Math.sin(this.camYaw) * cp * this.camDist;
      const camY = Math.max(0.8, this.camTarget.y + sp * this.camDist);
      const camZ = this.camTarget.z + Math.cos(this.camYaw) * cp * this.camDist;
      camera.position.set(camX, camY, camZ);
      camera.lookAt(this.camTarget);
    }

    animateBones(dt) {
      if (!this.model) return;
      const spdNorm = Math.min(1, this.speed / 4.2);
      const runBlend = Math.max(0, Math.min(1, (this.speed - 4.2) / 4.5));
      const freq = this.speed > 0.25 ? (7.2 + runBlend * 4.4) : 1.8;
      this.animPhase += dt * freq;

      const s = Math.sin(this.animPhase);
      const c = Math.cos(this.animPhase);

      const setR = (name, rx, ry, rz) => {
        const b = this.bones[name], r = this.restPose[name];
        if (!b || !r) return;
        b.rotation.set(r.rx + rx, r.ry + ry, r.rz + rz);
      };

      if (this.speed > 0.25) {
        const legAmp = (0.48 + runBlend * 0.42) * spdNorm;
        const armAmp = (0.42 + runBlend * 0.48) * spdNorm;
        const lean = 0.06 + runBlend * 0.14;
        const bob = Math.abs(c) * (0.045 + runBlend * 0.06);

        if (this.bones.hips && this.restPose.hips) {
          this.bones.hips.position.y = this.restPose.hips.py + bob;
        }
        setR('torso', lean, s * 0.08 * spdNorm, 0);
        setR('neck', -lean * 0.5, -s * 0.04 * spdNorm, 0);

        setR('hp_L', s * legAmp, 0, 0);
        setR('kn_L', Math.max(0, -c) * (0.35 + runBlend * 0.65) * spdNorm, 0, 0);
        setR('hp_R', -s * legAmp, 0, 0);
        setR('kn_R', Math.max(0, c) * (0.35 + runBlend * 0.65) * spdNorm, 0, 0);

        setR('sh_L', -s * armAmp, 0, 0.08);
        setR('el_L', -(0.22 + runBlend * 0.55 + Math.max(0, s) * 0.3) * spdNorm, 0, 0);
        setR('sh_R', s * armAmp, 0, -0.08);
        setR('el_R', -(0.22 + runBlend * 0.55 + Math.max(0, -s) * 0.3) * spdNorm, 0, 0);
      } else {
        // Gentle idle breathing
        if (this.bones.hips && this.restPose.hips) {
          this.bones.hips.position.y = this.restPose.hips.py + s * 0.012;
        }
        setR('torso', s * 0.015, 0, 0);
        setR('neck', -s * 0.01, Math.sin(this.animPhase * 0.4) * 0.04, 0);
        setR('hp_L', 0, 0, 0); setR('kn_L', 0, 0, 0);
        setR('hp_R', 0, 0, 0); setR('kn_R', 0, 0, 0);
        setR('sh_L', 0, 0, 0.05); setR('el_L', -0.08, 0, 0);
        setR('sh_R', 0, 0, -0.05); setR('el_R', -0.08, 0, 0);
      }
    }
  };
})();
