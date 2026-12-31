(function() {
  window.SindaeTex = {};

  function mkCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return [c, c.getContext('2d')];
  }

  function toTex(canvas, repeatX, repeatY, srgb) {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX || 1, repeatY || 1);
    t.anisotropy = 4;
    if (srgb && THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
    return t;
  }

  // Deterministic pseudo-random
  function hash(n) {
    let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  // Korean apartment & commercial palettes
  const APT_PALETTES = [
    { wall: '#e6dfd3', band: '#c9bfb0', frame: '#555b66', accent: '#7c6f64' },
    { wall: '#dce2e8', band: '#b8c3ce', frame: '#475569', accent: '#64748b' },
    { wall: '#ece7dc', band: '#d6cbb8', frame: '#5a5248', accent: '#8b7355' },
    { wall: '#d8d5cf', band: '#9e978e', frame: '#444850', accent: '#6b7280' },
    { wall: '#e9ded2', band: '#c7a98f', frame: '#524b45', accent: '#9a6b52' },
    { wall: '#e2e6e4', band: '#bdcac4', frame: '#455450', accent: '#5f7a72' },
  ];

  const COM_PALETTES = [
    { wall: '#d9d4cc', trim: '#8c8378', glass: '#5c7c99' },
    { wall: '#cfd6de', trim: '#6e7b8b', glass: '#4c6d8c' },
    { wall: '#dfd6c8', trim: '#9a8468', glass: '#557089' },
    { wall: '#d4ccc4', trim: '#7a6f67', glass: '#5c758c' },
    { wall: '#ccd4d8', trim: '#5f6f78', glass: '#4a6b82' },
    { wall: '#e3dcd2', trim: '#a1907c', glass: '#5d7c94' },
  ];

  const HOUSE_PALETTES = [
    { wall: '#d9b59b', trim: '#8c5e43' },
    { wall: '#e6dfd5', trim: '#9c9284' },
    { wall: '#c9a68b', trim: '#75533e' },
    { wall: '#dcd5cc', trim: '#7c7670' },
    { wall: '#cfa992', trim: '#8a5d48' },
    { wall: '#e3d9cc', trim: '#8a7f70' },
  ];

  function buildFacadeTextures(cat, palIdx) {
    const W = 256, H = 256;
    const [cDay, ctx] = mkCanvas(W, H);
    const [cNight, ntx] = mkCanvas(W, H);
    ntx.fillStyle = '#000000';
    ntx.fillRect(0, 0, W, H);

    if (cat === 'apartments') {
      const p = APT_PALETTES[palIdx % APT_PALETTES.length];
      ctx.fillStyle = p.wall;
      ctx.fillRect(0, 0, W, H);
      // Subtle plaster grain + vertical expansion joints
      ctx.fillStyle = 'rgba(0,0,0,0.03)';
      for (let i = 0; i < W; i += 64) ctx.fillRect(i, 0, 2, H);
      const rows = 4, cols = 4;
      const rh = H / rows, cw = W / cols;
      for (let r = 0; r < rows; r++) {
        const y0 = r * rh;
        // Concrete slab band
        ctx.fillStyle = p.band;
        ctx.fillRect(0, y0 + rh - 10, W, 10);
        for (let c = 0; c < cols; c++) {
          const x0 = c * cw;
          // Balcony / window recess
          ctx.fillStyle = p.frame;
          ctx.fillRect(x0 + 8, y0 + 10, cw - 16, rh - 24);
          // Glass pane
          const g = ctx.createLinearGradient(x0 + 10, y0 + 12, x0 + 10, y0 + rh - 16);
          g.addColorStop(0, '#4f6b85');
          g.addColorStop(1, '#7997b2');
          ctx.fillStyle = g;
          ctx.fillRect(x0 + 11, y0 + 13, cw - 22, rh - 30);
          // Center mullion
          ctx.fillStyle = p.frame;
          ctx.fillRect(x0 + cw * 0.5 - 1.5, y0 + 12, 3, rh - 28);
          // Balcony rail
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(x0 + 11, y0 + rh - 22, cw - 22, 4);

          // Night emissive lights (~48% lit, warm & cool household tones)
          const h = hash(palIdx * 97 + r * 17 + c * 31);
          if (h > 0.48) {
            ntx.fillStyle = h > 0.82 ? '#dbeafe' : (h > 0.65 ? '#fde68a' : '#fcd34d');
            ntx.fillRect(x0 + 12, y0 + 14, cw - 24, rh - 32);
          }
        }
      }
    } else if (cat === 'commercial' || cat === 'public') {
      const p = COM_PALETTES[palIdx % COM_PALETTES.length];
      ctx.fillStyle = p.wall;
      ctx.fillRect(0, 0, W, H);
      const rows = 4, cols = 4;
      const rh = H / rows, cw = W / cols;
      for (let r = 0; r < rows; r++) {
        const y0 = r * rh;
        ctx.fillStyle = p.trim;
        ctx.fillRect(0, y0, W, 6);
        for (let c = 0; c < cols; c++) {
          const x0 = c * cw;
          ctx.fillStyle = '#334155';
          ctx.fillRect(x0 + 5, y0 + 10, cw - 10, rh - 16);
          const g = ctx.createLinearGradient(x0, y0 + 10, x0, y0 + rh - 6);
          g.addColorStop(0, p.glass);
          g.addColorStop(1, '#8fb0c9');
          ctx.fillStyle = g;
          ctx.fillRect(x0 + 8, y0 + 13, cw - 16, rh - 22);
          const h = hash(palIdx * 53 + r * 23 + c * 41 + 7);
          if (h > 0.36) {
            ntx.fillStyle = h > 0.72 ? '#e0f2fe' : '#fde68a';
            ntx.fillRect(x0 + 9, y0 + 14, cw - 18, rh - 24);
          }
        }
      }
    } else {
      const p = HOUSE_PALETTES[palIdx % HOUSE_PALETTES.length];
      ctx.fillStyle = p.wall;
      ctx.fillRect(0, 0, W, H);
      // Subtle brick courses
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      for (let y = 0; y < H; y += 16) ctx.fillRect(0, y, W, 1.5);
      const rows = 3, cols = 3;
      const rh = H / rows, cw = W / cols;
      for (let r = 0; r < rows; r++) {
        const y0 = r * rh;
        for (let c = 0; c < cols; c++) {
          const x0 = c * cw;
          ctx.fillStyle = p.trim;
          ctx.fillRect(x0 + 14, y0 + 16, cw - 28, rh - 30);
          ctx.fillStyle = '#536f88';
          ctx.fillRect(x0 + 18, y0 + 20, cw - 36, rh - 38);
          const h = hash(palIdx * 71 + r * 19 + c * 13);
          if (h > 0.50) {
            ntx.fillStyle = '#fde68a';
            ntx.fillRect(x0 + 19, y0 + 21, cw - 38, rh - 40);
          }
        }
      }
    }

    return {
      map: toTex(cDay, 1, 1, true),
      emissiveMap: toTex(cNight, 1, 1, true),
    };
  }

  function buildAsphaltTex() {
    const [c, ctx] = mkCanvas(256, 256);
    ctx.fillStyle = '#2b2f37';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3200; i++) {
      const x = Math.floor(hash(i * 1.1) * 256);
      const y = Math.floor(hash(i * 2.3 + 5) * 256);
      const v = 46 + Math.floor(hash(i * 3.7) * 26);
      ctx.fillStyle = `rgb(${v},${v+2},${v+5})`;
      ctx.fillRect(x, y, 2, 2);
    }
    return toTex(c, 1, 1, true);
  }

  function buildSidewalkTex() {
    const [c, ctx] = mkCanvas(128, 128);
    ctx.fillStyle = '#a29e96';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= 128; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke();
    }
    for (let y = 0; y <= 128; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
    }
    return toTex(c, 1, 1, true);
  }

  function buildGrassTex() {
    const [c, ctx] = mkCanvas(128, 128);
    ctx.fillStyle = '#427536';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1200; i++) {
      const x = Math.floor(hash(i * 4.1) * 128);
      const y = Math.floor(hash(i * 5.7) * 128);
      ctx.fillStyle = hash(i * 9.3) > 0.5 ? 'rgba(115,170,80,0.35)' : 'rgba(55,105,45,0.3)';
      ctx.fillRect(x, y, 3, 3);
    }
    return toTex(c, 1, 1, true);
  }

  function buildGlowSpriteTex() {
    const [c, ctx] = mkCanvas(64, 64);
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 232, 165, 1.0)');
    g.addColorStop(0.35, 'rgba(255, 198, 92, 0.55)');
    g.addColorStop(1, 'rgba(255, 180, 60, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return toTex(c, 1, 1, true);
  }

  const SIGN_COLORS = ['#1e3a5f', '#7c2d12', '#14532d', '#4c1d95', '#831843', '#1f2937', '#0f4c5c'];
  const signCache = {};

  function getSignMaterial(text, idx) {
    if (signCache[text]) return signCache[text];
    const [c, ctx] = mkCanvas(256, 64);
    const bg = SIGN_COLORS[idx % SIGN_COLORS.length];
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 34);
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: tex,
      emissiveIntensity: 0.22,
      roughness: 0.45,
      metalness: 0.05,
    });
    signCache[text] = mat;
    return mat;
  }

  // Create reusable material bank
  window.SindaeTex.init = function() {
    const facadeMats = {};
    const allEmissiveMats = [];
    const cats = ['apartments', 'commercial', 'public', 'house'];
    for (const cat of cats) {
      facadeMats[cat] = [];
      for (let i = 0; i < 6; i++) {
        const { map, emissiveMap } = buildFacadeTextures(cat, i);
        const m = new THREE.MeshStandardMaterial({
          map,
          emissive: new THREE.Color(0xffdfa0),
          emissiveMap,
          emissiveIntensity: 0.0,
          roughness: 0.78,
          metalness: 0.04,
        });
        facadeMats[cat].push(m);
        allEmissiveMats.push(m);
      }
    }

    // DoubleSide: roofs face upward, so from street level (below the roof) a FrontSide roof is
    // culled and the far parapet shows as a detached strip against the sky.
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.9, metalness: 0.02, side: THREE.DoubleSide });
    // Far LOD: tinted window-grid facade (vertex colours tint the walls per building)
    const [fc, fctx] = mkCanvas(128, 128);
    fctx.fillStyle = '#ffffff';
    fctx.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 4; r++) {
      fctx.fillStyle = 'rgba(0,0,0,0.10)';
      fctx.fillRect(0, r * 32 + 28, 128, 4);
      for (let c = 0; c < 4; c++) {
        fctx.fillStyle = '#5d7386';
        fctx.fillRect(c * 32 + 7, r * 32 + 7, 18, 17);
      }
    }
    const farTex = toTex(fc, 1, 1, true);
    const farLodMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: farTex, vertexColors: true, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });

    // Base ground for unmapped land: neutral low grass / bare earth, no paving grid
    const [gc, gctx] = mkCanvas(256, 256);
    gctx.fillStyle = '#8a8a62';
    gctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const x = Math.floor(hash(i * 1.7 + 3) * 256), y = Math.floor(hash(i * 2.9 + 11) * 256);
      const k = hash(i * 4.3 + 7);
      gctx.fillStyle = k > 0.66 ? 'rgba(112,124,78,0.55)' : (k > 0.33 ? 'rgba(150,138,100,0.45)' : 'rgba(96,104,66,0.4)');
      gctx.fillRect(x, y, 2 + Math.floor(k * 3), 2);
    }
    const groundTex = toTex(gc, 1, 1, true);

    const landTex = (base, fleck1, fleck2) => {
      const [c, cx] = mkCanvas(128, 128);
      cx.fillStyle = base; cx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 900; i++) {
        const x = Math.floor(hash(i * 3.1 + 1) * 128), y = Math.floor(hash(i * 5.3 + 2) * 128);
        cx.fillStyle = hash(i * 7.7) > 0.5 ? fleck1 : fleck2;
        cx.fillRect(x, y, 2, 2);
      }
      return toTex(c, 1, 1, true);
    };
    const asphaltSmall = buildAsphaltTex();
    const landMats = {
      complex: new THREE.MeshStandardMaterial({ map: landTex('#6f8a52', 'rgba(140,160,100,0.45)', 'rgba(80,105,60,0.4)'), roughness: 0.96 }),
      golf: new THREE.MeshStandardMaterial({ map: landTex('#5f8a45', 'rgba(120,165,80,0.45)', 'rgba(70,110,50,0.4)'), roughness: 0.96 }),
      heath: new THREE.MeshStandardMaterial({ map: landTex('#8d8a58', 'rgba(160,150,95,0.45)', 'rgba(105,110,65,0.4)'), roughness: 0.97 }),
      school: new THREE.MeshStandardMaterial({ map: landTex('#9a9078', 'rgba(175,165,140,0.45)', 'rgba(120,112,92,0.4)'), roughness: 0.96 }),
      grounds: new THREE.MeshStandardMaterial({ map: landTex('#8f8a70', 'rgba(165,158,130,0.45)', 'rgba(110,105,85,0.4)'), roughness: 0.96 }),
      construction: new THREE.MeshStandardMaterial({ map: landTex('#a08a68', 'rgba(180,160,125,0.5)', 'rgba(125,105,78,0.45)'), roughness: 0.98 }),
      parking: new THREE.MeshStandardMaterial({ map: asphaltSmall, color: 0xb8bcc2, roughness: 0.9 }),
    };
    const asphaltTex = buildAsphaltTex();
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex, roughness: 0.88, metalness: 0.02,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const laneMat = new THREE.MeshBasicMaterial({
      color: 0xf1f5f9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const centerLineMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const sidewalkTex = buildSidewalkTex();
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex, roughness: 0.92, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -0.5, polygonOffsetUnits: -0.5,
    });
    const grassTex = buildGrassTex();
    const parkMat = new THREE.MeshStandardMaterial({ color: 0x4b7f3e, map: grassTex, roughness: 0.95 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x345e2c, map: grassTex, roughness: 0.96 });
    const pitchMat = new THREE.MeshStandardMaterial({ color: 0x8c7258, roughness: 0.95 });
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x2b7a9b, roughness: 0.16, metalness: 0.22,
      transparent: true, opacity: 0.92,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3625, roughness: 0.94 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2a5a26, roughness: 0.88 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.5 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3, emissive: new THREE.Color(0xffd27d), emissiveIntensity: 0.1, roughness: 0.2,
    });
    const glowMat = new THREE.SpriteMaterial({
      map: buildGlowSpriteTex(), color: 0xffd580, transparent: true, opacity: 0.0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });

    return {
      facadeMats, allEmissiveMats, roofMat, farLodMat, groundTex, landMats,
      roadMat, laneMat, centerLineMat, sidewalkMat,
      parkMat, woodMat, pitchMat, waterMat,
      trunkMat, leafMat, poleMat, lampMat, glowMat,
      getSignMaterial,
      signCache,
    };
  };
})();
