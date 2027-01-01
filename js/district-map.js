// Local X goes east and Z goes south. The camera faces (sin(yaw), cos(yaw)).
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const headings = ['북','북동','동','남동','남','남서','서','북서'];
const maxZoom = 5;
const major = new Set(['trunk','secondary','tertiary','trunk_link','secondary_link']);
const byId = id => document.getElementById(id);

// A browser may suppress click after a pinch. Handle touchend directly
// and keep the follow-up mouse click from hitting the newly exposed HUD.
function activate(button, action) {
  button.addEventListener('touchend', e => {
    e.preventDefault();
    const touch = e.changedTouches[0];
    if (!button.disabled && button.contains(document.elementFromPoint(touch.clientX,touch.clientY))) action();
  }, {passive:false});
  button.addEventListener('click',action);
}

function streetAt(roads, x, z) {
  let best = 160 ** 2, name = '';
  for (const road of roads) {
    if (!road.name || !road.drivable) continue;
    for (let i=1; i<road.pts.length; i++) {
      const [a,b] = road.pts[i-1];
      const dx = road.pts[i][0]-a, dz = road.pts[i][1]-b;
      const t = clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz || 1),0,1);
      const d = (a+dx*t-x)**2 + (b+dz*t-z)**2;
      if (d < best) { best = d; name = road.name; }
    }
  }
  return name;
}

export function initDistrictMap(manifest, player, world, cancelInput) {
  const dialog = byId('districtMap'), canvas = byId('districtCanvas');
  const ctx = canvas.getContext('2d'), view = canvas.parentElement;
  const mini = byId('minimapWrap'), scaleBar = byId('mapScale');
  const places = manifest.landmarks.map(p => ({...p,name:p.name.replace(' (출발지)','')}));
  const {minimap, bounds} = manifest;
  let layers, pending, frame, overview = false;
  let width, height, zoom, cx, cz, minZoom, fitted;
  let lastX = Infinity, lastZ = Infinity;
  const fingers = new Map();

  // The main HUD also follows the walker, not just the last place shortcut.
  function updateLocation() {
    const {x,z} = player.root.position;
    if (Math.hypot(x-lastX,z-lastZ) < 5 && !dialog.open) return;
    lastX = x;
    lastZ = z;
    const street = streetAt(layers?.roads || world.drivableRoads,x,z);
    const place = places.find(p => Math.hypot(x-p.x,z-p.z) < 45);
    const location = place?.name || (street ? street+' 부근' : '순천시 해룡면 신대리');
    byId('locLabel').textContent = location;
    if (dialog.open) {
      const heading = headings[(Math.round((Math.PI-player.camYaw)*4/Math.PI)%8+8)%8];
      const road = street && place ? ' · '+street : '';
      byId('mapPosition').textContent = location+road+' · '+heading+'쪽을 보는 중';
    }
  }

  // Never wait on the 3D tiles. The existing overview works offline as well.
  async function loadDetails() {
    if (layers || pending) return;
    pending = true;
    try {
      const res = await fetch('./data/district.json?v=6');
      if (!res.ok) throw new Error('Map data '+res.status);
      layers = await res.json();
      updateLocation();
      redraw();
    } catch (e) {
      console.warn('Using overview map',e);
    } finally { pending = false; }
  }

  function resize() {
    if (!dialog.open) return;
    width = view.clientWidth;
    height = view.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1,2.5);
    canvas.width = Math.round(width*ratio);
    canvas.height = Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const {x,z} = player.root.position;
    // The lake landmark is east of the 3D tile grid.
    const left = Math.min(x,bounds.minx,...places.map(p=>p.x));
    const right = Math.max(x,bounds.maxx,...places.map(p=>p.x));
    const top = Math.min(z,bounds.minz,...places.map(p=>p.z));
    const bottom = Math.max(z,bounds.maxz,...places.map(p=>p.z));
    // On a tall display the controls are below the map, on a wide one
    // they're to its sides. Reserve only the margins that are needed.
    const side = height > width*1.2 ? 0 : 26;
    const foot = width > height*1.45 ? 0 : 26;
    minZoom = Math.max(.001, Math.min((width-48-3*side)/(right-left),(height-40-3*foot)/(bottom-top)));
    fitted = {x:(left+right)/2+side/minZoom,z:(top+bottom)/2+foot/minZoom};
    if (overview) fit();
    else if (!zoom) locate();
    else { zoom = Math.max(zoom,minZoom); redraw(); }
  }

  function locate() {
    overview = false;
    cx = player.root.position.x;
    cz = player.root.position.z;
    zoom = clamp(Math.min(width,height)/720,.58,1.2);
    redraw();
  }
  function fit() {
    overview = true;
    cx = fitted.x;
    cz = fitted.z;
    zoom = minZoom;
    redraw();
  }

  // Keep the point under the fingers or mouse stationary while zooming.
  function transform(factor, x=width/2, y=height/2, dx=0, dy=0) {
    overview = false;
    const next = clamp(zoom*factor,minZoom,maxZoom);
    if (factor < 1 && next === minZoom) return fit();
    cx += (x-width/2)/zoom - (x+dx-width/2)/next;
    cz += (y-height/2)/zoom - (y+dy-height/2)/next;
    zoom = next;
    redraw();
  }

  function redraw() {
    if (!dialog.open || frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (dialog.open) draw();
    });
  }

  function draw() {
    const {x,z} = player.root.position;
    const X = a => width/2+(a-cx)*zoom, Y = b => height/2+(b-cz)*zoom;
    const px = X(x), py = Y(z);
    const roads = layers?.roads || minimap.roads;
    ctx.fillStyle = '#f3f1e9';
    ctx.fillRect(0,0,width,height);
    ctx.lineJoin = ctx.lineCap = 'round';
    function trace(pts) {
      ctx.moveTo(X(pts[0][0]),Y(pts[0][1]));
      for (let i=1;i<pts.length;i++) ctx.lineTo(X(pts[i][0]),Y(pts[i][1]));
    }
    function area(pts,color) {
      ctx.beginPath();
      trace(pts);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    const colors = {golf:'#d8e8c8',heath:'#d8e8c8',complex:'#e4e8eb',school:'#f4e5d4',parking:'#e5e3df'};
    for (const land of layers?.lands || []) area(land.pts,colors[land.kind] || '#ece9e0');
    for (const pts of minimap.parks) area(pts,'#b9dfbb');
    for (const pts of minimap.waters) area(pts,'#a4d4ee');
    ctx.strokeStyle = '#a4d4ee';
    ctx.lineWidth = Math.max(2,zoom*4);
    ctx.beginPath();
    for (const pts of layers?.streams || []) trace(pts);
    ctx.stroke();
    for (const pts of layers?.buildings || []) area(pts,'#cbd2d6');

    // Casings first so intersections have no internal outlines.
    const names = [];
    const detailed = zoom >= .28;
    for (const casing of [true,false]) {
      for (const road of roads) {
        const path = road.drivable === false;
        if (path && (!detailed || casing)) continue;
        const main = major.has(road.hw);
        const size = Math.max(main ? 3.6 : 1.5,road.w*zoom);
        ctx.beginPath();
        trace(road.pts);
        if (path) {
          ctx.lineWidth = clamp(zoom*1.9,1,4);
          ctx.setLineDash([3,3]);
          ctx.strokeStyle = '#afa995';
        } else {
          ctx.lineWidth = size + (casing ? (detailed ? 2.2 : 1.3) : 0);
          ctx.strokeStyle = casing ? (main ? '#d4b879' : '#c8c7be') : (main ? '#ffdf95' : '#fff');
        }
        ctx.stroke();
        if (path) ctx.setLineDash([]);
        if (!casing && road.name && !path && (detailed || main)) names.push(road);
      }
    }

    // Keep labels away from the marker, controls and previously placed labels.
    const used = [];
    const origin = canvas.getBoundingClientRect();
    for (const el of view.querySelectorAll('.map-actions,.map-zoom,.map-north')) {
      const r = el.getBoundingClientRect();
      used.push([r.left-origin.left,r.top-origin.top,r.right-origin.left,r.bottom-origin.top]);
    }
    const reserve = (x,y,w,h) => used.push([x-w/2,y-h/2,x+w/2,y+h/2]);
    function label(text,x,y,color,size,angle=0) {
      ctx.font = '700 '+size+'px system-ui,sans-serif';
      const tw = ctx.measureText(text).width+10, th = size+9;
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
      const w = tw*c+th*s, h = tw*s+th*c;
      if (x<w/2+2 || y<h/2+2 || x>width-w/2-2 || y>height-h/2-26) return false;
      if (used.some(([l,t,r,b])=>x+w/2>l && x-w/2<r && y+h/2>t && y-h/2<b)) return false;
      reserve(x,y,w,h);
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#ffffffee';
      ctx.strokeText(text,0,0);
      ctx.fillStyle = color;
      ctx.fillText(text,0,0);
      ctx.restore();
      return true;
    }
    reserve(px,py,40,40);
    const facing = Math.PI/2-player.camYaw;
    const offset = Math.sin(facing)<-.4 ? 34 : -34;
    if (!label('내 위치',px,py+offset,'#0058c0',14)) {
      label('내 위치',px,py-offset,'#0058c0',14);
    }
    function dot(x,y,r,color) {
      ctx.beginPath();
      ctx.arc(x,y,r,0,2*Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    }
    // A nearby place can sit entirely under the player dot at district
    // scale. Keep its exact anchor and give the label a short leader.
    const markers = [];
    for (const p of places) {
      const a = X(p.x), b = Y(p.z);
      if (a<0 || a>width || b<0 || b>height || Math.hypot(p.x-x,p.z-z)<22) continue;
      const color = p === places[0] ? '#914c32' : '#147452';
      markers.push({a,b,color,name:p.name});
      reserve(a,b,12,12);
    }
    for (const {a,b,color,name} of markers) {
      ctx.font = '700 13px system-ui,sans-serif';
      const shift = ctx.measureText(name).width/2+13;
      const near = [[0,-19],[0,19],[shift,0],[-shift,0]];
      const direct = near.some(([dx,dy])=>label(name,a+dx,b+dy,color,13));
      if (!direct) {
        const dir = b<py ? -1 : 1;
        const tx = clamp(a,shift,width-shift);
        for (const dy of [40,66,92,-40,-66]) {
          const ty = b+dy*dir;
          if (!label(name,tx,ty,color,13)) continue;
          ctx.beginPath();
          ctx.moveTo(a,b);
          ctx.lineTo(tx,ty-Math.sign(ty-b)*10);
          ctx.strokeStyle = color+'99';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          break;
        }
      }
      dot(a,b,5.5,'white');
      dot(a,b,3.6,color);
    }
    const shown = new Set();
    for (const road of names.sort((a,b)=>b.w-a.w)) {
      if (shown.has(road.name)) continue;
      const pts = road.pts;
      for (let i=1; i<pts.length; i++) {
        const [a,b] = pts[i-1], [c,d] = pts[i];
        if (Math.hypot(a-c,b-d)*zoom<14) continue;
        let angle = Math.atan2(d-b,c-a);
        if (Math.abs(angle)>Math.PI/2) angle += Math.PI;
        const main = major.has(road.hw);
        if (label(road.name,X((a+c)/2),Y((b+d)/2),main?'#73572b':'#536171',main?13:12,angle)) {
          shown.add(road.name);
          break;
        }
      }
    }
    ctx.save();
    ctx.translate(px,py);
    ctx.rotate(facing);
    const beam = ctx.createRadialGradient(0,0,7,0,0,56);
    beam.addColorStop(0,'#1a83ff99');
    beam.addColorStop(1,'#1a83ff00');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,56,-.62,.62); ctx.fill();
    ctx.shadowColor = '#09438566'; ctx.shadowBlur = 8;
    dot(0,0,14,'white');
    ctx.shadowBlur = 0;
    dot(0,0,11,'#096de3');
    ctx.beginPath();
    ctx.moveTo(7,0); ctx.lineTo(-5,6); ctx.lineTo(-2,0); ctx.lineTo(-5,-6);
    ctx.fillStyle = 'white'; ctx.fill();
    ctx.restore();

    byId('fitMap').setAttribute('aria-pressed',String(overview));
    byId('zoomIn').disabled = zoom>=maxZoom;
    byId('zoomOut').disabled = zoom<=minZoom;
    const meters = [1000,500,200,100,50,20,10].find(m=>m*zoom<=104) || 10;
    scaleBar.textContent = meters===1000 ? '1 km' : meters+' m';
    scaleBar.style.width = meters*zoom+'px';
  }

  function open() {
    cancelInput();
    byId('placePopup').hidden = true;
    byId('btnPlaces').setAttribute('aria-expanded','false');
    zoom = 0;
    const {x,z} = player.root.position;
    overview = x<bounds.minx || x>bounds.maxx || z<bounds.minz || z>bounds.maxz;
    dialog.showModal();
    updateLocation();
    resize();
    loadDetails();
  }
  activate(mini,open);
  function close() {
    fingers.clear();
    cancelInput();
    dialog.close();
  }
  activate(byId('closeMap'),close);
  dialog.addEventListener('cancel',e=>{ e.preventDefault(); close(); });
  activate(byId('zoomIn'),()=>transform(1.6));
  activate(byId('zoomOut'),()=>transform(1/1.6));
  activate(byId('locateMap'),locate);
  activate(byId('fitMap'),fit);
  new ResizeObserver(resize).observe(view);
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    transform(Math.exp(-clamp(e.deltaY,-200,200)*.0035),e.offsetX,e.offsetY);
  },{passive:false});
  function gesture() {
    const [a,b] = fingers.values();
    return b ? [(a.x+b.x)/2,(a.y+b.y)/2,Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))] : [a.x,a.y,1];
  }
  canvas.addEventListener('pointerdown',e=>{
    if (e.button!==0 || fingers.size>=2) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
  });
  canvas.addEventListener('pointermove',e=>{
    if (!fingers.has(e.pointerId)) return;
    const [x,y,d] = gesture();
    fingers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    const [a,b,r] = gesture();
    transform(r/d,x,y,a-x,b-y);
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(event,e=>fingers.delete(e.pointerId));
  }
  window.addEventListener('keydown',e=>{
    if (dialog.open && /^(Key[WASD]|Arrow|Shift)/.test(e.code)) {
      // Don't deliver movement keys to the world behind the modal.
      e.stopImmediatePropagation();
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code==='KeyM' && !e.repeat) {
      e.preventDefault();
      dialog.open ? close() : open();
    } else if (dialog.open) {
      if (e.key==='+' || e.key==='=') transform(1.6);
      if (e.key==='-') transform(1/1.6);
      if (e.key==='Home') locate();
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        transform(1,width/2,height/2,
          e.key==='ArrowRight' ? -60 : e.key==='ArrowLeft' ? 60 : 0,
          e.key==='ArrowDown' ? -60 : e.key==='ArrowUp' ? 60 : 0);
      }
    }
  },true);
  return {get open(){return dialog.open;}, updateLocation};
}
