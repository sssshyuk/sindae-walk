import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rod(a, b, radius) {
  const start = new T.Vector3(...a), end = new T.Vector3(...b);
  const axis = end.clone().sub(start);
  const g = new T.CylinderGeometry(radius, radius, axis.length(), 6);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()));
  return g.translate(...start.lerp(end,0.5).toArray());
}

function bicycle() {
  const parts = [];
  const rear = [0,.36,-.53], front = [0,.36,.53], crank = [0,.29,-.07];
  const seat = [0,.93,-.22], stem = [0,1,.36];
  for (const hub of [rear,front]) {
    parts.push(new T.TorusGeometry(.325,.023,5,22).rotateY(Math.PI/2).translate(...hub));
    for (let i=0;i<5;i++) {
      const y=.31*Math.sin(i*Math.PI/5), z=.31*Math.cos(i*Math.PI/5);
      parts.push(rod([0,.36-y,hub[2]-z],[0,.36+y,hub[2]+z],.003));
    }
  }
  for (const [a,b] of [[seat,rear],[rear,crank],[crank,seat],[seat,stem],[crank,stem],[stem,front],
    [[-.26,1,.36],[.26,1,.36]]]) parts.push(rod(a,b,.018));
  parts.push(new T.BoxGeometry(.15,.05,.23).translate(...seat));
  return mergeGeometries(parts);
}

const iron = new T.MeshStandardMaterial({color:0x35393a,roughness:.69,metalness:.5});
const geometry = {
  bike:bicycle(),
  cover:mergeGeometries([
    new T.CylinderGeometry(.34,.34,.016,32),
    new T.TorusGeometry(.303,.011,5,32).rotateX(Math.PI/2).translate(0,.009,0),
    ...Array.from({length:9},(_,i)=>{
      const x=(i-4)*.055;
      return new T.BoxGeometry(.018,.009,2*Math.sqrt(.078-x*x)).translate(x,.01,0);
    })
  ])
};

export function streetProps(group, instanceBatches) {
  const batches = {bike:[],cover:[]};
  return {
    add(kind,x,y,z,yaw) {
      batches[kind].push(new T.Matrix4().makeRotationY(yaw).setPosition(x,y,z));
    },
    flush() {
      for (const [kind,list] of Object.entries(batches)) {
        if (!list.length) continue;
        const mesh = new T.InstancedMesh(geometry[kind],iron,list.length);
        list.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));
        mesh.castShadow = kind === 'bike';
        mesh.receiveShadow = true;
        instanceBatches.push({mesh, transforms:mesh.instanceMatrix.array.slice()});
        group.add(mesh);
      }
    }
  };
}

// Offset the poles from the tactile strip. Build each span in local road space.
export function utilitySpan(length) {
  const count = Math.ceil(length/34);
  const step = length/count;
  const parts = [];
  for (let i=0;i<=count;i++) {
    const z = i*step-length/2;
    parts.push(rod([0,0,z],[0,8.25,z],.13),rod([-.76,7.95,z],[.76,7.95,z],.05));
    for (const x of [-.64,0,.64]) {
      parts.push(rod([x,7.94,z],[x,8.15,z],.065));
      if (!i) continue;
      const point = t=>[x,8.15-2.3*t*(1-t),z-step*t];
      for (let j=0;j<8;j++) parts.push(rod(point(j/8),point((j+1)/8),.016));
    }
  }
  return mergeGeometries(parts);
}
