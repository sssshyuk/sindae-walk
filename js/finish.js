import * as THREE from 'three';
export { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function finish(composer, scene, camera, bloom) {
  const ao = new GTAOPass(scene, camera, innerWidth, innerHeight, undefined, { radius: 0.45, samples: 8 });
  // Reflectors render a second scene and transparent decals have no solid depth.
  ao.overrideVisibility = function() {
    GTAOPass.prototype.overrideVisibility.call(this);
    scene.traverseVisible(object => {
      if (object.isReflector || object.material?.transparent) object.visible = false;
    });
  };
  ao.blendIntensity = 0.52;
  const aa = new SMAAPass(innerWidth, innerHeight);
  const lens = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      varying vec2 v;
      void main(){
        vec3 c=texture2D(tDiffuse,v).rgb;
        vec2 d=v-.5;
        float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
        gl_FragColor=vec4(c*(1.-.26*dot(d,d))+noise*.013,1.);
      }`
  });
  for (const pass of [ao,bloom,new OutputPass(),aa,lens]) composer.addPass(pass);
  return tier => {
    ao.enabled = aa.enabled = tier === 'high';
    lens.enabled = bloom.enabled = tier !== 'low';
  };
}



export function cascades(scene, camera, sun) {
  const csm = new CSM({
    parent: scene, camera, cascades: 2, maxFar: 155,
    shadowMapSize: 1536, lightDirection: sun.position.clone().normalize().negate(),
    shadowBias: -0.000055, lightFar: 370, lightMargin: 130
  });
  const originals = new Map();
  function register(root) {
    root.traverse(({material: m}) => {
      if (!m?.isMeshStandardMaterial || originals.has(m)) return;
      const compile = m.onBeforeCompile;
      const key = m.customProgramCacheKey();
      originals.set(m, {compile, key});
      csm.setupMaterial(m);
      const inject = m.onBeforeCompile;
      m.onBeforeCompile = function(shader, renderer) {
        compile.call(this, shader, renderer);
        inject(shader);
      };
      m.customProgramCacheKey = () => key;
      m.needsUpdate = true;
    });
  }
  return {
    resize: () => csm.updateFrustums(),
    enable(active) {
      sun.visible = !active;
      for (const light of csm.lights) light.visible = active;
      if (active) register(scene);
      else {
        for (const [m, {compile, key}] of originals) {
          delete m.defines.USE_CSM;
          delete m.defines.CSM_CASCADES;
          m.onBeforeCompile = compile;
          m.customProgramCacheKey = () => key;
          m.needsUpdate = true;
        }
        originals.clear();
        csm.shaders.clear();
      }
    },
    update() {
      if (sun.visible) return;
      camera.updateMatrixWorld();
      for (const light of csm.lights) {
        light.intensity = sun.intensity;
        light.color.copy(sun.color);
        light.shadow.normalBias = 0.012;
      }
      csm.update();
    }
  };
}


export function createRenderer(canvas) {
  return new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
}

export function createPipeline(renderer, scene, camera, sun) {
  // Count the complete frame, including mirrors, shadows and post passes,
  // using the same reset boundary as the WebGPU pipeline.
  renderer.info.autoReset = false;
  let night = false;
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.14, 0.45, 0.92);
  // A single bright specular on a hair card should not wash out the face.
  const highPass = bloomPass.materialHighPassFilter;
  highPass.fragmentShader = highPass.fragmentShader.replace(
    'texture2D( tDiffuse, vUv )', 'min(texture2D( tDiffuse, vUv ), vec4(3.3))'
  );
  const setEffects = finish(composer, scene, camera, bloomPass);

  const shadows = cascades(scene, camera, sun);
  function resize() {
    shadows.resize();
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(innerWidth, innerHeight);
  }
  return {
    resize,
    setQuality(tier) {
      setEffects(tier);
      shadows.enable(tier === 'high');
      resize();
    },
    setNight(value) {
      night = value;
      bloomPass.strength = night ? .34 : .14;
      bloomPass.threshold = night ? .76 : .92;
    },
    render(tier) {
      shadows.update();
      bloomPass.enabled = tier === 'high' || (tier === 'medium' && night);
      renderer.info.reset();
      if (tier === 'low') renderer.render(scene, camera);
      else composer.render();
    },
    stats: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
  };
}
