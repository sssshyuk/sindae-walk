import * as THREE from 'three';

// Metres in the approved opening shot, relative to the moving character.
const CAMERAS = {
  desktop: { back: 3.45, right: -0.83, aim: -0.60, fov: 44 },
  fold: { back: 3.55, right: -0.67, aim: -0.485, fov: 46 },
  portrait: { back: 3.73, right: -0.225, aim: -0.144, fov: 49 },
  landscape: { back: 3.62, right: -0.83, aim: -0.60, fov: 46 },
};
// The authored gait travels 1.24 m per walk cycle and 2.48 m per run.
// Change playback speed with distance so planted feet stay in place.
const WALK = 1.24;
const WALK_RATE = 1.72 / WALK;
const RUN = 4.65;
const RUN_CLIP_SPEED = 2.48 / .72;
const START = 0.50;
const startTravel = t => t < START ? WALK * t * t : WALK * (t - START / 2);

// Apply a small secondary motion after the authored rig. The anchor is
// animated by the clip. The tips lag behind turns and forward acceleration.
class GarmentMotion {
  constructor(model) {
    this.hair = model.getObjectByName('locks');
    this.anchor = new THREE.Quaternion();
    this.delta = new THREE.Quaternion();
    this.rotation = new THREE.Euler();
    this.pieces = [];
    model.traverse(o => {
      if (!o.isSkinnedMesh || !['Top','Rib'].includes(o.material.name)) return;
      // The hem, pocket and seams all use the same continuous offsets in
      // bind space, without changing the shape around the neck or the hands.
      const geo = o.geometry;
      const pos = geo.attributes.position;
      const shape = new THREE.Float32BufferAttribute(new Float32Array(pos.count*3),3);
      for (let i=0;i<pos.count;i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
        const weight = Math.max(0,1-Math.abs(y-.94)/.27) *
          (1-THREE.MathUtils.smoothstep(Math.abs(x),.18,.25));
        const fold = Math.sin(41*y + 6*x + 3*z);
        shape.setXYZ(i, .002*weight*x, .005*weight*fold, .007*weight*fold);
      }
      geo.morphTargetsRelative = true;
      geo.morphAttributes.position = [shape];
      o.updateMorphTargets();
      this.pieces.push(o);
    });
    this.reset();
  }

  reset() {
    this.restore();
    this.swing = this.angularSpeed = this.lift = this.speed = 0;
    this.lastSpeed = this.flutter = 0;
    for (const piece of this.pieces) piece.morphTargetInfluences[0] = 0;
  }

  restore() {
    // AnimationMixer skips unchanged bindings. Never integrate the offset
    // back into the next clip sample.
    if (this.applied) this.hair.quaternion.copy(this.anchor);
    this.applied = false;
  }

  apply(dt, velocity, turn, phase) {
    const pace = Math.min(velocity / RUN,1);
    const acceleration = THREE.MathUtils.clamp((velocity-this.lastSpeed)/dt,-7,7);
    this.lastSpeed = velocity;
    const twist = THREE.MathUtils.clamp(-turn*.018,-.105,.105);
    const lift = Math.max(0,pace*.09 + acceleration*.006);
    // Substeps keep the damped response stable at low frame rates.
    const steps = Math.ceil(dt*120);
    const h = dt/steps;
    for (let i=0;i<steps;i++) {
      this.angularSpeed += (165*(twist-this.swing)-18*this.angularSpeed)*h;
      this.swing += this.angularSpeed*h;
      this.speed += (185*(lift-this.lift)-20*this.speed)*h;
      this.lift += this.speed*h;
    }
    if (this.hair) {
      this.anchor.copy(this.hair.quaternion);
      this.rotation.set(Math.max(0,this.lift),0,this.swing);
      this.hair.quaternion.multiply(this.delta.setFromEuler(this.rotation));
      this.applied = true;
    }
    const flutter = Math.sin(4*Math.PI*phase)*Math.sqrt(pace);
    this.flutter = THREE.MathUtils.damp(this.flutter,flutter,17,dt);
    for (const piece of this.pieces) piece.morphTargetInfluences[0] = this.flutter;
  }
}

// Eyelids move in the bind pose, then follow the head via the usual skinning.
// Keep the photographed skin and lashes on the lid as it rolls over the eye.
class FaceMotion {
  constructor(model) {
    this.time = 0;
    this.next = 2.7;
    this.gaze = 0;
    this.parts = [];
    model.traverse(o => {
      if (!o.isSkinnedMesh || !['Skin','Eye'].includes(o.material.name)) return;
      const eye = o.material.name === 'Eye';
      if (eye) this.iris = o.material.map;
      const geo = o.geometry;
      const p = geo.attributes.position;
      const delta = new THREE.Float32BufferAttribute(new Float32Array(p.count*3),3);
      for (let i=0;i<p.count;i++) {
        if (eye) {
          delta.setZ(i,-.005);
          continue;
        }
        const x = Math.abs(p.getX(i))-.0327;
        const y = p.getY(i)-1.595;
        if (Math.abs(x)>.018 || Math.abs(y)>.014 || p.getZ(i)<.115) continue;
        const weight = (1-THREE.MathUtils.smoothstep(Math.abs(x),.009,.017)) *
          (1-THREE.MathUtils.smoothstep(Math.abs(y),.005,.013));
        const shift = THREE.MathUtils.clamp(-.0007-y,-.0059,.0016);
        delta.setXYZ(i,0,shift*weight,.0014*weight);
      }
      geo.morphTargetsRelative = true;
      geo.morphAttributes.position = [delta];
      o.updateMorphTargets();
      this.parts.push(o);
    });
  }

  blink(value) {
    for (const piece of this.parts) piece.morphTargetInfluences[0] = value;
  }

  update(dt,turn) {
    this.time += dt;
    const t = this.time-this.next;
    if (t >= 0) {
      const ease = THREE.MathUtils.smoothstep;
      this.blink(ease(t,0,.072)-ease(t,.097,.21));
      if (t >= .21) this.next = this.time+2.6+Math.random()*2.5;
    }
    if (!this.iris) return;
    const drift = .012*Math.sin(this.time*1.75) + .008*Math.sin(this.time*.91);
    this.gaze = THREE.MathUtils.damp(this.gaze,THREE.MathUtils.clamp(-turn*.018,-.07,.07)+drift,13,dt);
    this.iris.offset.set(this.gaze,.006*Math.sin(this.time*1.36));
  }
}

export class PlayerController {
  constructor(scene, camera, gltfLoader, spawn) {
    this.scene = scene;
    this.camera = camera;
    this.gltfLoader = gltfLoader;
    this.root = new THREE.Group();
    this.spawn = spawn;
    this.teleport(spawn.x, spawn.z, spawn.yaw);
    this.scene.add(this.root);

    this.yaw = spawn.yaw || 0;
    this.camYaw = this.yaw;
    this.camPitch = 0;
    this.walkTime = 0;
    this.resizeCamera();
    this.runHeld = this.runToggled = false;
    this.forwardAt = Infinity;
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
    this.shadowDisc.position.y = 0.013;
    this.shadowDisc.scale.set(.68, 1, .84);
    this.soles = ['footL','footR'].map(name => {
      const shadow = this.shadowDisc.clone();
      shadow.material = shMat.clone();
      shadow.scale.set(.24, 1, .44);
      this.root.add(shadow);
      return { name, shadow };
    });
    this.root.add(this.shadowDisc);

    // Soft projected shadow on devices without shadow maps. Keep the sun
    // direction fixed when the player orbits or turns in place.
    this.sunDisc = this.shadowDisc.clone();
    this.sunDisc.material = shMat.clone();
    this.sunDisc.material.opacity = .78;
    this.sunDisc.scale.set(.63,1,1.61);
    this.sunDisc.rotation.y = Math.atan2(32.3,94.8);
    this.scene.add(this.sunDisc);

    // Subtle warm local street-fill light active at night so hero & nearby sidewalk read clearly!
    this.nightFill = new THREE.PointLight(0xffe0b2, 0.0, 22, 1.3);
    this.nightFill.position.set(0, 3.2, 1.6);
    this.root.add(this.nightFill);

    this.simpleShadows = false;
    this._bindKeyboard();
  }

  setNight(isNight) {
    this.nightFill.intensity = isNight ? 4.1 : 0.0;
    this.isNight = isNight;
  }

  get running() {
    return !!(this.runToggled || this.runHeld || this.keys.ShiftLeft || this.keys.ShiftRight);
  }

  set running(enabled) {
    this.runToggled = !!enabled;
  }

  _bindKeyboard() {
    window.addEventListener('keydown', e => { this.keys[e.code] = true; });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
  }

  async loadModel() {
    const gltf = await this.gltfLoader.loadAsync('./models/jeonha_v3.glb?v=5');
    this.model = gltf.scene;
    // The asset is in metres with the sole plane at local Y=0.
    for (const foot of this.soles) foot.bone = this.model.getObjectByName(foot.name);
    this.model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false; // Animated limbs can extend beyond the bind bounds.
        if (['Top', 'Rib'].includes(o.material.name)) o.material.envMapIntensity = 0.52;
        let m = o.material;
        if (m.name === 'Hair') {
          m.roughness = .94;
          m.envMapIntensity = .25;
        }
        if (m.name === 'Eye') {
          m.emissiveMap = m.map;
          m.emissive.setRGB(.055,.05,.05);
          m.roughness = .43;
        }
        if (m.name === 'Skin') {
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
          m.normalMap = pores;
          // Skin remains matte at street level. A separate green channel
          // controls roughness so it doesn't bias the normal direction.
          const variation = new Uint8Array(pixels.length);
          for (let i=0;i<pixels.length;i+=4) {
            variation.set([255,206+Math.random()*18,255,255],i);
          }
          m.roughnessMap = pores.clone();
          m.roughnessMap.source = new THREE.Source({data:variation,width:128,height:128});
          m.roughnessMap.needsUpdate = true;
          m.normalScale.set(.34,.34);
          m.roughness = 1;
          m.envMapIntensity = .68;
          m.emissiveMap = m.map;
          m.emissive.setRGB(.185,.17,.165);
          m.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
              float rim = pow(1.0-saturate(dot(normal,normalize(vViewPosition))),3.);
              outgoingLight += reflectedLight.indirectDiffuse*vec3(.32,.095,.055)*rim;
              #include <opaque_fragment>
            `);
          };
        }
        if (m.name === 'Strand') {
          const hair = new THREE.MeshPhysicalMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(hair,m);
          hair.defines = { STANDARD: '', PHYSICAL: '' };
          hair.anisotropy = 0.33;
          hair.anisotropyRotation = Math.PI/2;
          o.material = m = hair;
          m.alphaTest = 0.38;
          m.transparent = false;
          m.side = THREE.DoubleSide;
          m.depthWrite = true;
          m.roughness = 0.8;
          m.specularIntensity = .38;
          m.envMapIntensity = .48;
        }
      }
    });
    this.face = new FaceMotion(this.model);
    this.garment = new GarmentMotion(this.model);
    this.root.add(this.model);

    if (gltf.animations && gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(this.model);
      for (const clip of gltf.animations) {
        const key = clip.name.toLowerCase();
        this.actions[key] = this.mixer.clipAction(clip);
        if (key === 'start') {
          this.actions.start.setLoop(THREE.LoopOnce, 1);
          this.actions.start.clampWhenFinished = true;
        }
      }
      this._play('idle');
      this.mixer.update(0.016);
    }
    this.root.rotation.y = this.yaw;
    this.updateCamera(0);
  }

  setAnimOverride(name, timeSec = 0) {
    this.garment?.reset();
    if (!name) {
      this.animOverride = null;
      this.activeAction?.stop();
      this.activeAction = null;
      this.walkTime = 0;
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

  _play(name, duration = 0.14) {
    if (this.animOverride) return;
    const next = this.actions[name];
    if (next === this.activeAction) return;
    const previous = this.activeAction;
    next.reset().play();
    if (previous && duration > 0) next.crossFadeFrom(previous, duration, false);
    else previous?.stop();
    this.activeAction = next;
  }

  resizeCamera() {
    const a = this.camera.aspect;
    this.frame = a < .82 ? CAMERAS.portrait : a < 1.32 ? CAMERAS.fold :
      a > 2 ? CAMERAS.landscape : CAMERAS.desktop;
    this.camera.fov = this.frame.fov;
    this.camera.updateProjectionMatrix();
  }

  teleport(x, z, yaw = 0) {
    this.garment?.reset();
    this.cameraLift = 0;
    // Stand beside the guidance tiles. Keep the map origin unchanged.
    const offset = x === this.spawn.x && z === this.spawn.z ? 0.54 : 0;
    this.root.position.set(x - Math.cos(yaw)*offset, 0.03, z + Math.sin(yaw)*offset);
    this.walkTime = 0;
    this.yaw = yaw;
    this.camYaw = yaw;
    this.root.rotation.y = yaw;
  }

  update(dt, world, traffic) {
    let ix = this.moveInput.x;
    let iy = this.moveInput.y;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) iy += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) iy -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) ix += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) ix -= 1;

    // Holding the button with no steering runs straight ahead. Once the
    // user steers, releasing the joystick should always stop the walker.
    if (this.runHeld) {
      if (Math.hypot(ix,iy) > .05) this.forwardAt = Infinity;
      else if (performance.now() >= this.forwardAt) iy = 1;
    }
    const mag = Math.hypot(ix, iy);
    let moved = 0;
    const previousYaw = this.yaw;
    if (mag > 0.05 && !this.animOverride) {
      const nx = ix / mag, ny = iy / mag;
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      const dirX = fx * ny - fz * nx, dirZ = fz * ny + fx * nx;
      const step = dt * Math.min(1, mag);
      const travel = this.running ? step * RUN :
        startTravel(this.walkTime + step * WALK_RATE) - startTravel(this.walkTime);
      const p = this.root.position, x = p.x, z = p.z;
      const open = (x,z) => !world.collides(x,z) && (!traffic || traffic.clearance(x,z) > .32);
      if (open(x + dirX * travel, z)) p.x += dirX * travel;
      if (open(p.x, z + dirZ * travel)) p.z += dirZ * travel;
      moved = Math.hypot(p.x - x, p.z - z);
      const target = Math.atan2(dirX, dirZ);
      const diff = Math.atan2(Math.sin(target-this.yaw), Math.cos(target-this.yaw));
      this.yaw += diff * Math.min(1, dt * 10);
      this.root.rotation.y = this.yaw;
    }

    if (this.mixer && !this.animOverride && dt > 0) {
      if (moved < 1e-9) {
        this.walkTime = 0;
        this._play('idle');
      } else if (this.running) {
        this.walkTime = START;
        this._play('run');
        this.actions.run.timeScale = moved / (dt * RUN_CLIP_SPEED);
      } else {
        // Resolve phase from actual horizontal distance, even for partial joystick input.
        const distance = startTravel(this.walkTime) + moved;
        this.walkTime = distance < .31 ? Math.sqrt(distance / WALK) : distance / WALK + .25;
        const launching = this.walkTime < START;
        const continuous = this.activeAction === this.actions.start;
        this._play(launching ? 'start' : 'walk', continuous ? 0 : .12);
        this.activeAction.timeScale = 0;
        this.activeAction.time = launching ? this.walkTime : (this.walkTime - START) % 1;
      }
      this.garment.restore();
      this.mixer.update(dt);
      const phase = this.activeAction === this.actions.run ? this.actions.run.time/.72 : this.walkTime;
      const turn = (this.yaw-previousYaw)/dt;
      this.face.update(dt,turn);
      this.garment.apply(dt,moved/dt,turn,phase);
    }
    for (const {bone, shadow} of this.soles) {
      if (!bone) continue;
      shadow.position.set(bone.position.x, .016, bone.position.z+.04);
      shadow.material.opacity = THREE.MathUtils.clamp(1.5 - 6 * bone.position.y, 0, 1);
    }
    this.sunDisc.visible = this.simpleShadows && !this.isNight;
    const {x,z} = this.root.position;
    this.sunDisc.position.set(x-.19,.047,z-.56);
    this.updateCamera(dt,traffic);
  }

  updateCamera(dt, traffic) {
    if (this.overrideCamera) {
      const { pos, look } = this.overrideCamera;
      this.camera.position.set(pos[0], pos[1], pos[2]);
      this.camera.lookAt(look[0], look[1], look[2]);
      return;
    }
    const { x, y, z } = this.root.position;
    const { back, right, aim } = this.frame;
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const d = Math.cos(this.camPitch) * back;
    this.camera.position.set(x - fx*d - fz*right, y + 1.46 + back*Math.sin(this.camPitch),
      z - fz*d + fx*right);
    if (traffic) {
      // Sample the sightline, without changing the user's orbit or pitch.
      // A car close to the walker needs more clearance than one at the lens.
      const eye = this.camera.position;
      let lift = 0;
      for (let i=2;i<=12;i++) {
        const t = i/12;
        const gap = traffic.clearance(x+(eye.x-x)*t,z+(eye.z-z)*t);
        const weight = 1-THREE.MathUtils.smoothstep(gap,0,.9);
        lift = Math.max(lift,weight*Math.max(0,3.95-1.27*t-eye.y));
      }
      this.cameraLift = THREE.MathUtils.damp(this.cameraLift,lift,lift>this.cameraLift ? 19 : 5,dt);
      eye.y += this.cameraLift;
    }
    this.camera.lookAt(x - fz*aim, y + 1.01, z + fx*aim);
  }
}
