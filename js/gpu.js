import * as T from 'three';
import {
  cameraPosition, clamp, dot, float, floor, fract, length, max, min, mix, normalWorld,
  normalView, positionLocal, positionViewDirection, positionWorld, pow, reflector,
  screenUV, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4, pass
} from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';

export async function createRenderer(canvas, fail) {
  const renderer = new T.WebGPURenderer({canvas, powerPreference:'high-performance', antialias:false});
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) throw new Error('WebGPU initialization failed');
  renderer.onDeviceLost = info => fail(new Error(info.message));
  renderer.backend.device.addEventListener('uncapturederror', e => fail(new Error(e.error.message)));
  renderer.info.autoReset = false;
  return renderer;
}

// The reflector is shared across all visible road strips. Its local XY plane
// is rotated onto the road by the same placement code as the WebGL mirror.
let wetMaterial;
export class Reflector extends T.Mesh {
  constructor(geometry) {
    if (!wetMaterial) {
      wetMaterial = new T.MeshBasicNodeMaterial();
      const mirror = reflector({resolution:.45, bounces:false});
      mirror.target.rotation.x = -Math.PI/2;
      mirror.target.position.y = .056;
      mirror.target.updateMatrixWorld();
      const ripple = sin(dot(positionWorld.xz, vec2(13.7, 18.3))).mul(.0012);
      const st = screenUV.flipX().add(vec2(ripple,0));
      let light = vec3(0);
      for (let i=-3;i<=3;i++) {
        const weight = (4-Math.abs(i))/16;
        light = light.add(mirror.uv(st.add(vec2(0,i*.011))).rgb.mul(weight));
      }
      const delta = cameraPosition.sub(positionWorld);
      const puddles = sin(positionWorld.x.mul(.45)).mul(sin(positionWorld.z.mul(.79)));
      const fade = float(1).sub(smoothstep(42,120,length(delta.xz)));
      const fresnel = pow(delta.normalize().y.oneMinus().clamp(),2);
      wetMaterial.colorNode = light.mul(vec3(.86,.9,1));
      wetMaterial.opacityNode = fade.mul(fresnel.mul(.42).add(.15)).mul(puddles.mul(.35).add(.84));
    }
    super(geometry,wetMaterial);
    this.isReflector = true;
  }
}

// The WebGPU path uses nodes instead of GLSL onBeforeCompile hooks.
function surfaceNodes(world, player) {
  const { mats } = world;
  const night = uniform(0), clock = uniform(0);
  const shop = mats.commGroundInterior;
  const room = new T.MeshStandardNodeMaterial();
  T.MeshStandardMaterial.prototype.copy.call(room, shop);
  const view = positionWorld.sub(cameraPosition).normalize();
  const tangent = normalWorld.cross(vec3(0,1,0)).normalize();
  const eye = vec2(view.dot(tangent),view.y);
  const facing = max(.05,view.dot(normalWorld).negate());
  const cell = floor(uv()), local = fract(uv());
  const limits = mix(local, local.oneMinus(), eye.sign().mul(.5).add(.5));
  const hit = limits.div(max(eye.abs(),vec2(.0001)));
  const back = float(.85).div(facing);
  const d = min(back,min(hit.x,hit.y));
  const point = clamp(local.add(eye.mul(d)),.02,.98);
  const depth = d.div(back).clamp(.02,.98);
  const row = floor(positionWorld.x.mul(.11).add(positionWorld.z.mul(.13)));
  const index = cell.x.add(row.mul(3)).abs().mod(4);
  const corner = vec2(index.mod(2), floor(index.div(2)).oneMinus());
  const edgeX = hit.x.lessThan(min(back,hit.y));
  const edgeY = hit.y.lessThan(min(back,hit.x));
  const floorOrCeiling = eye.y.greaterThan(0).select(float(.985).sub(depth.mul(.145)),depth.mul(.145).add(.015));
  const coord = vec2(edgeX.select(depth,point.x),edgeY.select(floorOrCeiling,point.y.mul(.65).add(.175)));
  const atlas = texture(mats.interiorUniforms.uInteriorAtlas.value,corner.add(coord).mul(.5));
  const fresnel = pow(facing.oneMinus().clamp(),3).mul(.48).add(.06);
  const glass = mix(vec3(.27,.33,.41),vec3(.14,.22,.36),night);
  const interior = mix(atlas.rgb.mul(mix(.5,.84,night)).mul(edgeX.select(.78,.92)),glass,fresnel);
  const border = local.sub(.5).abs();
  const tint = max(border.x.div(.475),border.y.div(.46)).greaterThan(1).select(vec3(.08,.09,.11),interior);
  room.colorNode = vec4(tint,1);
  room.emissiveNode = tint.mul(night).mul(1.05);

  const tile = new T.MeshStandardNodeMaterial();
  T.MeshStandardMaterial.prototype.copy.call(tile,mats.sidewalk);
  const slab = fract(sin(dot(floor(uv().mul(4)),vec2(17.13,81.67))).mul(3617.33));
  const wear = texture(tile.map,uv().mul(.37).add(vec2(.19,.46))).r;
  tile.colorNode = vec4(texture(tile.map).rgb.mul(uniform(tile.color)).mul(slab.mul(.51).add(.61)).mul(wear.mul(1.15).add(.55)),1);
  const wind = new Map();
  const replacements = new Map([[shop,room],[mats.sidewalk,tile]]);
  world.scene.traverse(o => {
    if (replacements.has(o.material)) o.material = replacements.get(o.material);
    if (!o.isInstancedMesh || !o.material.name.includes('Leaf')) return;
    if (!wind.has(o.material)) {
      const leaves = new T.MeshStandardNodeMaterial();
      T.MeshStandardMaterial.prototype.copy.call(leaves,o.material);
      const phase = clock.mul(1.7).add(positionLocal.y.mul(.65))
        .add(positionLocal.x.mul(.8)).add(T.instanceIndex.toFloat().mul(2.4));
      leaves.positionNode = positionLocal.add(vec3(sin(phase).mul(.065),0,sin(phase.mul(1.9)).mul(.022)));
      wind.set(o.material,leaves);
    }
    o.material = wind.get(o.material);
  });
  mats.commGroundInterior = room;
  mats.sidewalk = tile;
  for (const tree of world.treeModels) tree.traverse(o => {
    if (wind.has(o.material)) o.material = wind.get(o.material);
  });
  player.model.traverse(o => {
    // RGB byte colours in the original Draco mesh have a three-byte stride.
    // WebGPU requires a multiple of four. Accessors preserve normalization.
    const rgb = o.geometry?.getAttribute('color');
    if (rgb && rgb.itemSize === 3 && rgb.array.BYTES_PER_ELEMENT === 1) {
      const colors = new T.Float32BufferAttribute(new Float32Array(rgb.count*3),3);
      for (let i=0;i<rgb.count;i++) colors.setXYZ(i,rgb.getX(i),rgb.getY(i),rgb.getZ(i));
      o.geometry.setAttribute('color',colors);
    }
    if (o.material?.name !== 'Skin') return;
    const skin = new T.MeshSSSNodeMaterial();
    T.MeshStandardMaterial.prototype.copy.call(skin,o.material);
    skin.thicknessColorNode = texture(skin.map).rgb.mul(vec3(.72,.29,.18));
    skin.thicknessAttenuationNode = float(.06);
    skin.thicknessScaleNode = float(2.1);
    const rim = pow(dot(normalView,positionViewDirection).clamp().oneMinus(),3);
    skin.emissiveNode = texture(skin.map).rgb.mul(uniform(skin.emissive).add(vec3(.085,.028,.013).mul(rim)));
    o.material = skin;
  });
  return {clock,night};
}

export function createPipeline(renderer, scene, camera, sun, world, player) {
  const {clock,night} = surfaceNodes(world,player);
  sun.shadow.mapSize.set(1536,1536);
  sun.shadow.bias = -.000055;
  sun.shadow.normalBias = .012;
  const csm = new CSMShadowNode(sun,{cascades:2,maxFar:155,lightMargin:130});
  sun.shadow.shadowNode = csm;
  const post = new T.PostProcessing(renderer);
  const scenePass = pass(scene,camera);
  const color = scenePass.getTextureNode('output');
  // Limit isolated HDR spikes on alpha hair before spatial filtering.
  const glow = bloom(min(color,vec4(3.3)),.14,.45,.92);
  const depth = scenePass.getTextureNode('depth');
  const contact = ao(depth,null,camera);
  // Depth32Float has no filtering sampler on current WebGPU implementations.
  // The r170 AO node asks for normalized UVs. Fetch a clamped texel directly.
  contact.depthNode = {
    value: depth.value,
    uv(coords) {
      const size = vec2(T.textureSize(depth));
      const pixel = clamp(coords.mul(size), vec2(0), size.sub(1));
      return T.textureLoad(depth.value,T.ivec2(pixel));
    }
  };
  contact.radius.value = .45;
  const light = color.rgb.mul(mix(.54,1,contact.getTextureNode().r)).add(glow.rgb);
  const aa = smaa(vec4(light,1));
  const vignette = float(1).sub(dot(uv().sub(.5),uv().sub(.5)).mul(.26));
  const grain = fract(sin(dot(uv(),vec2(1622,1973))).mul(4375.5453)).sub(.5).mul(.008);
  let tier = 'medium';
  let frame = {triangles:0, calls:0};
  function assemble() {
    const source = tier === 'high' ? aa.rgb : night.value ? color.rgb.add(glow.rgb) : color.rgb;
    // Apply less grain to dark linear pixels before ACES lifts their luminance.
    const noise = grain.mul(smoothstep(0,.22,dot(source,vec3(.213,.715,.072))));
    post.outputNode = vec4(source.mul(vignette).add(noise),1);
    post.needsUpdate = true;
  }
  function resize() {
    if (csm.camera) csm.updateFrustums();
  }
  return {
    resize,
    setQuality(value) {
      tier = value;
      resize();
      assemble();
    },
    setNight(value) {
      night.value = value ? 1 : 0;
      glow.strength.value = value ? .34 : .14;
      glow.threshold.value = value ? .76 : .92;
      assemble();
    },
    render() {
      clock.value = world.wind.value;
      renderer.info.reset();
      if (tier === 'low') renderer.render(scene,camera);
      else post.render();
      frame = { triangles:renderer.info.render.triangles, calls:renderer.info.render.drawCalls };
    },
    stats: () => frame,
  };
}
