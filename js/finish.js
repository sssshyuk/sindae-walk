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
