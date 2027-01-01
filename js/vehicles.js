import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Two local designs, in metres. Model forward is -Z. Bake trim, wheels and
// glazing into a single coloured mesh shared by every car of a given style.
export function buildVehicle(tall = false) {
  const group = new THREE.Group();
  const paint = [], trim = [], lamps = [];
  const black = 0x14171c, rubber = 0x101115, silver = 0xb0b6bf, glass = 0x243240;
  const w = tall ? .94 : .91, sill = tall ? .99 : .864;
  const radius = tall ? .36 : .318, axle = 1.46;
  const add = (parts, g, color) => {
    const mesh = g.index ? g.toNonIndexed() : g;
    mesh.deleteAttribute('uv');
    const a = new Float32Array(3 * mesh.attributes.position.count);
    const col = new THREE.Color(color);
    for (let i=0; i<a.length; i+=3) col.toArray(a, i);
    mesh.setAttribute('color', new THREE.BufferAttribute(a,3));
    parts.push(mesh);
  };
  function box(parts, col, x, y, z, width, height, depth, angle=0) {
    add(parts, new THREE.BoxGeometry(width,height,depth).rotateY(angle).translate(x,y,z),col);
  }
  function strip(points, size, color, parts = trim) {
    const line = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    add(parts,new THREE.TubeGeometry(line,points.length*2,size,5),color);
  }
  // Rounded cross sections from rocker to roof, ordered bottom to top.
  function loft(parts, col, sections) {
    const pos=[], triangles=[], count=32;
    for (const [i,[y,width,front,rear,power]] of sections.entries()) {
      for (let j=0; j<count; j++) {
        const t=j*2*Math.PI/count;
        const curve = x => Math.sign(x)*Math.pow(Math.abs(x),power);
        pos.push(width*curve(Math.sin(t)),y,(front+rear+(rear-front)*curve(Math.cos(t)))/2);
        if (i===0) continue;
        const a=(i-1)*count+j, b=(i-1)*count+(j+1)%count;
        triangles.push(a,b,a+count,b,b+count,a+count);
      }
    }
    const top = (sections.length-1)*count;
    for (let j=1;j<count-1;j++) triangles.push(0,j+1,j,top,top+j,top+j+1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setIndex(triangles);
    g.computeVertexNormals();
    add(parts,g,col);
  }
  loft(paint,0xffffff,[
    [.14,w-.125,-2.10,2.12,.29],[.19,w-.06,-2.24,2.17,.26],
    [.36,w-.022,-2.258,2.24,.28],[sill-.22,w,-2.246,2.23,.27],
    [sill-.16,w,-2.218,2.21,.28],[sill-.115,w-.015,-2.139,2.193,.32],
    [sill-.022,w-.052,-1.42,2.08,.33],[sill,w-.072,-1.16,tall?2.04:1.67,.34]
  ]);
  const back = tall ? 1.99 : 1.64, top = tall ? 1.655 : 1.398;
  const end = tall ? 1.72 : .99;
  loft(trim,glass,[
    [sill-.019,w-.064,-1.20,back,.39],[sill+.022,w-.088,-1.128,back,.41],
    [top-.122,w-.202,-.545,end+.224,.39],[top-.075,w-.23,-.39,end,.35]
  ]);
  loft(paint,0xffffff,[
    [top-.084,w-.215,-.435,end+.092,.39],[top-.029,w-.267,-.319,end-.027,.44],
    [top,w-.422,-.184,end-.14,.52]
  ]);
  box(trim,black,0,.404,-2.259,1.085,.322,.032);
  for(let i=0;i<6;i++) box(trim,0x555c64,0,.268+i*.05,-2.279,1.056,.01,.008);
  box(trim,black,0,.168,-2.183,1.53,.043,.115);
  box(trim,silver,0,.616,-2.236,1.115,.031,.038);
  for(const d of [-1,1]) {
    // Two small plates, with abstract strokes instead of registration numbers.
    box(trim,black,0,.44,d*2.276,.56,.147,.027);
    box(trim,0xe9e8df,0,.44,d*2.292,.508,.111,.009);
    for(let i=0;i<9;i++) box(trim,0x393e43,(i-4)*.051,.442,d*2.298,.021,.063,.003);
    const side = w*d;
    strip([[.474*d,.60,-2.25],[.67*d,.636,-2.225],[.827*d,.682,-2.066]],.058,black);
    strip([[.478*d,.629,-2.296],[.68*d,.679,-2.256],[.847*d,.724,-2.079]],.017,0xe8f5ff,lamps);
    box(lamps,0xfff5e1,.65*d,.612,-2.269,.152,.037,.037,-.21*d);
    box(trim,black,.675*d,.344,-2.207,.212,.14,.047,-.24*d);
    strip([[.3*d,.675,2.247],[.649*d,.695,2.22],[.856*d,.707,2.06]],.048,0xde1c12,lamps);
    strip([[.55*d,sill-.123,-2.126],[.632*d,sill-.067,-1.717],[.688*d,sill,-1.05]],.009,0xffffff,paint);
    strip([[(w-.063)*d,sill-.015,-.952],[(w-.088)*d,sill+.006,.1],[(w-.08)*d,sill+.014,back-.42]],.017,silver);
    for(const z of [-.91,.16,back-.347]) {
      strip([[(w-.062)*d,sill-.02,z],[(w-.19)*d,top-.14,z*.64+.09],[(w-.237)*d,top-.06,z*.54+.143]],.039,black);
    }
    box(trim,black,side,sill+.06,-.688,.255,.075,.157);
    box(paint,0xffffff,side,sill+.095,-.688,.25,.054,.151);
    for (const z of [-.02,.934]) box(trim,silver,side,sill-.146,z,.02,.036,.168);
    box(trim,black,(w-.03)*d,.169,0,.08,.066,2.282);
    for (const z of [-axle,axle]) {
      const wheel = (rad,depth,x,color) => add(trim,
        new THREE.CylinderGeometry(rad,rad,depth,28).rotateZ(Math.PI/2)
          .translate(x*d,radius,z), color);
      wheel(radius,.228,w-.093,rubber);
      wheel(radius*.7,.014,w+.023,0x323740);
      wheel(radius*.19,.021,w+.037,silver);
      for (let i=0;i<10;i++) {
        const a=i*Math.PI/5;
        add(trim,new THREE.BoxGeometry(.012,.18,.028).translate(0,radius*.372,0)
          .rotateX(a).translate((w+.034)*d,radius,z),silver);
      }
      const rim=[];
      for(let i=0;i<=12;i++) {
        const a=i*Math.PI/12, r=radius+.023;
        rim.push([side,radius+Math.sin(a)*r,z+Math.cos(a)*r]);
      }
      strip(rim,.022,black);
    }
  }
  const shell = new THREE.MeshStandardMaterial({name:'CarPaint',metalness:.46,roughness:.28});
  const details = new THREE.MeshStandardMaterial({vertexColors:true,metalness:.24,roughness:.38});
  const lights = new THREE.MeshBasicMaterial({name:'Lamps',vertexColors:true});
  for (const [items,mat] of [[paint,shell],[trim,details],[lamps,lights]]) {
    group.add(new THREE.Mesh(mergeGeometries(items),mat));
    for (const g of items) g.dispose();
  }
  return group;
}
