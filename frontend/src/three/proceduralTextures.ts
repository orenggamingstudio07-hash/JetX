import * as THREE from 'three';

export interface JetTextures {
  skinMap: THREE.CanvasTexture;
  skinBump: THREE.CanvasTexture;
  skinRoughness: THREE.CanvasTexture;
  tailMap: THREE.CanvasTexture;
  tailBump: THREE.CanvasTexture;
  wingMap: THREE.CanvasTexture;
  wingBump: THREE.CanvasTexture;
  stabMap: THREE.CanvasTexture;
  nacelleMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface AirfieldTextures {
  grassMap: THREE.CanvasTexture;
  countrysideMap: THREE.CanvasTexture;
  runwayMap: THREE.CanvasTexture;
  runwayBump: THREE.CanvasTexture;
  taxiwayMap: THREE.CanvasTexture;
  treeCardMap: THREE.CanvasTexture;
  hangarMap: THREE.CanvasTexture;
  earthMap: THREE.CanvasTexture;
  earthCloudMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Procedural 1024px tactical air-superiority matte grey fuselage/wing texture with
 * natural subtle brushed metal variation and faint staggered aerospace seams.
 */
export function createJetTextures(): JetTextures {
  const size = 1024;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Smooth FBM satin stealth grey base patina (zero radial blotches or coarse grids)
  const img = ctx.createImageData(size, size);
  const bImg = bctx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  const TAU = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      // Seamless periodic multi-octave stealth coating mottling
      const n1 = Math.sin(u * TAU * 2 + v * TAU) * Math.cos(v * TAU * 2 - u * TAU);
      const n2 = Math.sin(u * TAU * 5 - v * TAU * 4) * 0.5;
      const n3 = Math.cos(u * TAU * 11 + v * TAU * 9) * 0.22;
      const grain = Math.sin(u * TAU * 37 + v * TAU * 3) * 0.08;
      const fbm = n1 * 0.45 + n2 * 0.35 + n3 * 0.2 + grain;

      // Cool Air-Superiority Ghost Grey base (#7e8997 .. #939eac)
      const base = 132 + fbm * 15;
      const idx = (py * size + px) * 4;
      img.data[idx] = Math.max(0, Math.min(255, Math.round(base - 4)));
      img.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base + 1)));
      img.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base + 10)));
      img.data[idx + 3] = 255;

      bImg.data[idx] = 128;
      bImg.data[idx + 1] = 128;
      bImg.data[idx + 2] = 128;
      bImg.data[idx + 3] = 255;

      const rough = Math.max(85, Math.min(185, Math.round(134 - fbm * 28)));
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  // Two-Tone Stealth Tactical Splinter Camo Facets across Dorsal Fuselage (symmetric around v=0/1 & u=0.22..0.98)
  const paintSplinterPoly = (
    targetCtx: CanvasRenderingContext2D,
    pts: Array<[number, number]>,
    fill: string
  ) => {
    targetCtx.fillStyle = fill;
    targetCtx.beginPath();
    pts.forEach(([px, py], i) => {
      if (i === 0) targetCtx.moveTo(px, py);
      else targetCtx.lineTo(px, py);
    });
    targetCtx.closePath();
    targetCtx.fill();
  };

  // Dorsal spine & upper-shoulder splinter camo (wraps across y=0 and y=size seamlessly)
  const camoShards: Array<Array<[number, number]>> = [
    [
      [340, 0],
      [485, 0],
      [530, 145],
      [395, 195],
      [310, 90],
    ],
    [
      [590, 0],
      [790, 0],
      [840, 118],
      [660, 168],
      [550, 72],
    ],
    [
      [780, 125],
      [960, 45],
      [1024, 155],
      [855, 225],
    ],
    [
      [250, 170],
      [370, 210],
      [330, 320],
      [215, 260],
    ],
  ];
  for (const shard of camoShards) {
    paintSplinterPoly(ctx, shard, 'rgba(72, 86, 104, 0.56)');
    paintSplinterPoly(
      ctx,
      shard.map(([px, py]) => [px, size - py]),
      'rgba(72, 86, 104, 0.56)'
    );
  }

  // Dark RAM Stealth Radome Cone (u = 0..0.185) + Titanium Nose Seam Collar + Lightning Diverter Strips
  const noseGrad = ctx.createLinearGradient(0, 0, 196, 0);
  noseGrad.addColorStop(0, '#3a424e');
  noseGrad.addColorStop(0.85, '#46505e');
  noseGrad.addColorStop(1, '#556070');
  ctx.fillStyle = noseGrad;
  ctx.fillRect(0, 0, 192, size);
  ctx.fillStyle = '#9aa5b4';
  ctx.fillRect(190, 0, 6, size);
  // 4 radar lightning-diverter strips along nose cone
  ctx.fillStyle = 'rgba(203, 213, 225, 0.42)';
  for (const ly of [38, 256, 768, 986]) {
    ctx.fillRect(36, ly, 138, 2.5);
  }

  // Dark Anti-Glare Forward Cockpit Shield & Dorsal Thermal Spine Blanket
  ctx.fillStyle = 'rgba(42, 50, 62, 0.68)';
  ctx.fillRect(198, 0, 140, 72);
  ctx.fillRect(198, size - 72, 140, 72);

  // Subtle chordwise brushed airflow micro-streaks & weather soot near aft engines
  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 10 + Math.random() * 34;
    const v = 112 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 9}, 0.065)`;
    ctx.fillRect(x, y, len, 1);
  }

  // Dorsal Centerline Avionics Details (v near 0 / 1 => top y=0..65 & y=size-65..size)
  // 1) Aerial Refueling Slipway Hatch + White/Red Alignment Chevrons (x = 560..665)
  for (const yEdge of [0, size - 36] as const) {
    ctx.fillStyle = 'rgba(52, 62, 75, 0.72)';
    ctx.fillRect(568, yEdge, 88, 36);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.68)';
    ctx.lineWidth = 2;
    ctx.strokeRect(568, yEdge, 88, 36);
  }
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.8)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(525, 26);
  ctx.lineTo(562, 4);
  ctx.moveTo(525, size - 26);
  ctx.lineTo(562, size - 4);
  ctx.stroke();

  // 2) Recessed Dorsal Speedbrake Panel Outline & ECS Heat-Exchanger Louvers (x = 690..940)
  ctx.strokeStyle = 'rgba(28, 35, 45, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(692, 0, 118, 42);
  ctx.strokeRect(692, size - 42, 118, 42);
  bctx.strokeStyle = '#3c3c3c';
  bctx.lineWidth = 2.2;
  bctx.strokeRect(692, 0, 118, 42);
  bctx.strokeRect(692, size - 42, 118, 42);

  // ECS cooling vents & chaff/flare countermeasure boxes on aft dorsal deck
  for (let vx = 832; vx < 950; vx += 14) {
    ctx.fillStyle = 'rgba(24, 30, 38, 0.65)';
    ctx.fillRect(vx, 8, 8, 22);
    ctx.fillRect(vx, size - 30, 8, 22);
    bctx.fillStyle = '#323232';
    bctx.fillRect(vx, 8, 8, 22);
    bctx.fillRect(vx, size - 30, 8, 22);
  }

  // Varied Aerospace Structural Panel Seams & Staggered Hatches (no ugly brick grid!)
  ctx.lineWidth = 1.1;
  bctx.lineWidth = 1.4;
  for (const xSeam of [285, 395, 495, 610, 745, 865, 955]) {
    ctx.strokeStyle = 'rgba(26, 33, 44, 0.28)';
    ctx.beginPath();
    ctx.moveTo(xSeam, 0);
    ctx.lineTo(xSeam, size);
    ctx.stroke();

    bctx.strokeStyle = '#585858';
    bctx.beginPath();
    bctx.moveTo(xSeam, 0);
    bctx.lineTo(xSeam, size);
    bctx.stroke();
  }
  for (const ySeam of [96, 210, 340, 512, 684, 814, 928]) {
    ctx.strokeStyle = 'rgba(26, 33, 44, 0.22)';
    ctx.beginPath();
    ctx.moveTo(192, ySeam);
    ctx.lineTo(size, ySeam);
    ctx.stroke();

    bctx.strokeStyle = '#606060';
    bctx.beginPath();
    bctx.moveTo(192, ySeam);
    bctx.lineTo(size, ySeam);
    bctx.stroke();
  }
  // Small circular/rectangular inspection hatches + fastener rivet rows
  for (const [hx, hy, hw, hh] of [
    [418, 74, 46, 32],
    [418, size - 106, 46, 32],
    [630, 88, 52, 28],
    [630, size - 116, 52, 28],
    [770, 68, 38, 24],
    [770, size - 92, 38, 24],
  ] as const) {
    ctx.fillStyle = 'rgba(98, 110, 125, 0.35)';
    ctx.fillRect(hx, hy, hw, hh);
    ctx.strokeStyle = 'rgba(30, 38, 50, 0.42)';
    ctx.strokeRect(hx, hy, hw, hh);
    bctx.strokeRect(hx, hy, hw, hh);
  }

  // --- Detailed Tactical Airfoil Tail Fin Texture & Matching Panel/Rivet Bump (u=0 lead -> 1 trail, v=0 root -> 1 tip) ---
  const tSize = 512;
  const tailCanvas = document.createElement('canvas');
  tailCanvas.width = tSize;
  tailCanvas.height = tSize;
  const tctx = tailCanvas.getContext('2d')!;

  const tbCanvas = document.createElement('canvas');
  tbCanvas.width = tSize;
  tbCanvas.height = tSize;
  const tbctx = tbCanvas.getContext('2d')!;

  tctx.fillStyle = '#78818d';
  tctx.fillRect(0, 0, tSize, tSize);
  tbctx.fillStyle = '#808080';
  tbctx.fillRect(0, 0, tSize, tSize);

  // Smooth satin vertical fin tone gradient (charcoal tip -> ghost grey root)
  const tailGrad = tctx.createLinearGradient(0, 0, 0, tSize);
  tailGrad.addColorStop(0, 'rgba(66, 74, 86, 0.44)');
  tailGrad.addColorStop(0.5, 'rgba(130, 140, 152, 0.08)');
  tailGrad.addColorStop(1, 'rgba(84, 94, 108, 0.25)');
  tctx.fillStyle = tailGrad;
  tctx.fillRect(0, 0, tSize, tSize);

  // Subtle swept airflow micro-patina
  for (let i = 0; i < 1100; i++) {
    const x = Math.random() * tSize;
    const y = Math.random() * tSize;
    const len = 12 + Math.random() * 28;
    const v = 104 + Math.floor(Math.random() * 32);
    tctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 8}, 0.06)`;
    tctx.fillRect(x, y, len, 1);
  }

  // Dark satin titanium leading-edge erosion cuff (u = 0..0.11)
  tctx.fillStyle = '#565f6b';
  tctx.fillRect(0, 0, 52, tSize);
  tctx.fillStyle = 'rgba(226, 232, 240, 0.14)';
  tctx.fillRect(46, 0, 4, tSize);

  // Aerospace panel seams, internal ribs, access hatches & rivets in color + bump
  tctx.strokeStyle = 'rgba(30, 39, 51, 0.38)';
  tctx.lineWidth = 1.6;
  tbctx.strokeStyle = '#3c3c3c';
  tbctx.lineWidth = 2.2;

  for (const x of [54, 155, 275, 385, 445]) {
    tctx.beginPath();
    tctx.moveTo(x, 0);
    tctx.lineTo(x, tSize);
    tctx.stroke();

    tbctx.beginPath();
    tbctx.moveTo(x, 0);
    tbctx.lineTo(x, tSize);
    tbctx.stroke();
  }

  for (const y of [76, 178, 286, 396, 468]) {
    tctx.beginPath();
    tctx.moveTo(0, y);
    tctx.lineTo(tSize, y);
    tctx.stroke();

    tbctx.beginPath();
    tbctx.moveTo(0, y);
    tbctx.lineTo(tSize, y);
    tbctx.stroke();
  }

  // Recessed electronics access hatch + fastener dots
  tctx.fillStyle = 'rgba(118, 128, 140, 0.35)';
  tctx.fillRect(166, 300, 96, 82);
  tctx.strokeRect(166, 300, 96, 82);
  tbctx.strokeRect(166, 300, 96, 82);

  // Tiny panel rivet dots along major vertical spars
  tctx.fillStyle = 'rgba(42, 52, 65, 0.35)';
  tbctx.fillStyle = '#555555';
  for (const rx of [62, 148, 282]) {
    for (let ry = 18; ry < tSize - 14; ry += 16) {
      tctx.fillRect(rx, ry, 2, 2);
      tbctx.fillRect(rx, ry, 2, 2);
    }
  }

  // Low-vis squadron pentagon crest + star insignia
  tctx.strokeStyle = 'rgba(226, 232, 240, 0.56)';
  tctx.lineWidth = 3;
  tctx.beginPath();
  tctx.moveTo(265, 198);
  tctx.lineTo(308, 218);
  tctx.lineTo(294, 266);
  tctx.lineTo(265, 282);
  tctx.lineTo(236, 266);
  tctx.lineTo(222, 218);
  tctx.closePath();
  tctx.stroke();

  // Subtle tactical red-slate hazard band near upper tip + low-vis "JETX" tail code
  tctx.fillStyle = 'rgba(185, 62, 62, 0.48)';
  tctx.fillRect(58, 30, 382, 8);

  tctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
  tctx.font = 'bold 44px monospace';
  tctx.textAlign = 'center';
  tctx.fillText('JETX', 265, 355);

  tctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
  tctx.font = 'bold 20px monospace';
  tctx.fillText('AF-022', 265, 384);

  // Twin tactical formation "slime light" strips (upper fin & lower root)
  tctx.fillStyle = '#d4d9a3';
  tctx.fillRect(195, 58, 128, 11);
  tctx.fillRect(190, 444, 116, 10);
  tctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
  tctx.strokeRect(195, 58, 128, 11);
  tctx.strokeRect(190, 444, 116, 10);

  const skinMap = new THREE.CanvasTexture(colorCanvas);
  skinMap.wrapS = THREE.RepeatWrapping;
  skinMap.wrapT = THREE.RepeatWrapping;
  skinMap.anisotropy = 8;
  skinMap.colorSpace = THREE.SRGBColorSpace;

  const skinBump = new THREE.CanvasTexture(bumpCanvas);
  skinBump.wrapS = THREE.RepeatWrapping;
  skinBump.wrapT = THREE.RepeatWrapping;
  skinBump.anisotropy = 8;

  const skinRoughness = new THREE.CanvasTexture(roughCanvas);
  skinRoughness.wrapS = THREE.RepeatWrapping;
  skinRoughness.wrapT = THREE.RepeatWrapping;
  skinRoughness.anisotropy = 4;

  const tailMap = new THREE.CanvasTexture(tailCanvas);
  tailMap.anisotropy = 8;
  tailMap.colorSpace = THREE.SRGBColorSpace;

  const tailBump = new THREE.CanvasTexture(tbCanvas);
  tailBump.anisotropy = 8;

  // --- Dedicated Wing Livery & Structural Panel Bump (u = chord 0..1, v = span 0..1) ---
  const wSize = 512;
  const wingCanvas = document.createElement('canvas');
  wingCanvas.width = wSize;
  wingCanvas.height = wSize;
  const wctx = wingCanvas.getContext('2d')!;

  const wbCanvas = document.createElement('canvas');
  wbCanvas.width = wSize;
  wbCanvas.height = wSize;
  const wbctx = wbCanvas.getContext('2d')!;

  wctx.fillStyle = '#848e9b';
  wctx.fillRect(0, 0, wSize, wSize);
  wbctx.fillStyle = '#808080';
  wbctx.fillRect(0, 0, wSize, wSize);

  // Two-tone Stealth Splinter Wing Camouflage (breaks up flat wing top in dorsal views!)
  wctx.fillStyle = 'rgba(68, 82, 100, 0.52)';
  wctx.beginPath();
  wctx.moveTo(48, 0);
  wctx.lineTo(245, 0);
  wctx.lineTo(310, 215);
  wctx.lineTo(130, 270);
  wctx.lineTo(38, 125);
  wctx.closePath();
  wctx.fill();

  wctx.beginPath();
  wctx.moveTo(220, 290);
  wctx.lineTo(415, 225);
  wctx.lineTo(445, 420);
  wctx.lineTo(275, 495);
  wctx.lineTo(175, 410);
  wctx.closePath();
  wctx.fill();

  // Subtle metallic highlight wing panel patches
  wctx.fillStyle = 'rgba(176, 188, 204, 0.16)';
  wctx.fillRect(185, 76, 98, 92);
  wctx.fillRect(298, 295, 86, 82);

  // Fine chordwise airflow patina
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * wSize;
    const y = Math.random() * wSize;
    const len = 10 + Math.random() * 34;
    const v = 108 + Math.floor(Math.random() * 38);
    wctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 9}, 0.075)`;
    wctx.fillRect(x, y, len, 1);
  }

  // Dark RAM composite leading-edge anti-erosion cuff + bright metallic fastener seam (x = 0..32)
  wctx.fillStyle = '#4e5866';
  wctx.fillRect(0, 0, 28, wSize);
  wctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
  wctx.fillRect(28, 0, 3, wSize);

  // Crisp trailing-edge RAM trim strip (x = wSize-22..wSize)
  wctx.fillStyle = '#5a6472';
  wctx.fillRect(wSize - 22, 0, 22, wSize);

  // Fine recessed slat, spar & control-surface hinge lines
  wctx.strokeStyle = 'rgba(24, 31, 42, 0.34)';
  wctx.lineWidth = 1.4;
  wbctx.strokeStyle = '#505050';
  wbctx.lineWidth = 1.8;

  for (const sx of [30, 74, 178, 292, 405, 488]) {
    wctx.beginPath();
    wctx.moveTo(sx, 0);
    wctx.lineTo(sx, wSize);
    wctx.stroke();

    wbctx.beginPath();
    wbctx.moveTo(sx, 0);
    wbctx.lineTo(sx, wSize);
    wbctx.stroke();
  }

  // Spanwise wing rib seams & flap/aileron split + micro-rivets along main spars
  for (const sy of [95, 195, 265, 375, 455]) {
    wctx.beginPath();
    wctx.moveTo(30, sy);
    wctx.lineTo(wSize, sy);
    wctx.stroke();

    wbctx.beginPath();
    wbctx.moveTo(30, sy);
    wbctx.lineTo(wSize, sy);
    wbctx.stroke();
  }
  wctx.fillStyle = 'rgba(30, 38, 50, 0.38)';
  wbctx.fillStyle = '#585858';
  for (const rx of [78, 182, 296]) {
    for (let ry = 12; ry < wSize - 10; ry += 14) {
      wctx.fillRect(rx, ry, 2, 2);
      wbctx.fillRect(rx, ry, 2, 2);
    }
  }

  // Inboard Tactical Walkway Border ("NO STEP")
  wctx.strokeStyle = 'rgba(185, 62, 62, 0.56)';
  wctx.lineWidth = 2.2;
  wctx.setLineDash([12, 6]);
  wctx.strokeRect(86, 18, 286, 138);
  wctx.setLineDash([]);

  // Low-vis Tactical Star-and-Bars Roundel Insignia
  const rx = 242;
  const ry = 335;
  wctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
  wctx.fillStyle = 'rgba(51, 65, 85, 0.48)';
  wctx.lineWidth = 2.2;
  wctx.beginPath();
  wctx.arc(rx, ry, 26, 0, Math.PI * 2);
  wctx.fill();
  wctx.stroke();
  wctx.fillRect(rx - 50, ry - 8, 24, 16);
  wctx.fillRect(rx + 26, ry - 8, 24, 16);
  wctx.fillStyle = 'rgba(226, 232, 240, 0.52)';
  wctx.beginPath();
  for (let p = 0; p < 10; p++) {
    const rad = p % 2 === 0 ? 20 : 8;
    const ang = -Math.PI / 2 + (p * Math.PI) / 5;
    const px = rx + Math.cos(ang) * rad;
    const py = ry + Math.sin(ang) * rad;
    if (p === 0) wctx.moveTo(px, py);
    else wctx.lineTo(px, py);
  }
  wctx.closePath();
  wctx.fill();

  // Wingtip formation slime-light strip
  wctx.fillStyle = '#d4d9a3';
  wctx.fillRect(140, wSize - 14, 110, 8);

  const wingMap = new THREE.CanvasTexture(wingCanvas);
  wingMap.anisotropy = 8;
  wingMap.colorSpace = THREE.SRGBColorSpace;

  const wingBump = new THREE.CanvasTexture(wbCanvas);
  wingBump.anisotropy = 8;

  // --- Dedicated Clean Horizontal Stabilator Texture (no squished wing roundels!) ---
  const sSize = 256;
  const stabCanvas = document.createElement('canvas');
  stabCanvas.width = sSize;
  stabCanvas.height = sSize;
  const sctx = stabCanvas.getContext('2d')!;
  sctx.fillStyle = '#7f8996';
  sctx.fillRect(0, 0, sSize, sSize);
  sctx.fillStyle = 'rgba(66, 80, 98, 0.42)';
  sctx.beginPath();
  sctx.moveTo(28, 0);
  sctx.lineTo(175, 0);
  sctx.lineTo(145, sSize);
  sctx.lineTo(28, sSize);
  sctx.closePath();
  sctx.fill();
  sctx.fillStyle = '#4e5866';
  sctx.fillRect(0, 0, 24, sSize);
  sctx.strokeStyle = 'rgba(28, 35, 45, 0.35)';
  sctx.lineWidth = 1.4;
  for (const sx of [26, 98, 175, 224]) {
    sctx.beginPath();
    sctx.moveTo(sx, 0);
    sctx.lineTo(sx, sSize);
    sctx.stroke();
  }
  for (const sy of [64, 148, 212]) {
    sctx.beginPath();
    sctx.moveTo(24, sy);
    sctx.lineTo(sSize, sy);
    sctx.stroke();
  }
  const stabMap = new THREE.CanvasTexture(stabCanvas);
  stabMap.anisotropy = 4;
  stabMap.colorSpace = THREE.SRGBColorSpace;

  // --- Brushed Heat-Treated Titanium Aft Nacelle Shroud Texture ---
  const nSize = 256;
  const nacCanvas = document.createElement('canvas');
  nacCanvas.width = nSize;
  nacCanvas.height = nSize;
  const nctx = nacCanvas.getContext('2d')!;
  const nacGrad = nctx.createLinearGradient(0, 0, 0, nSize);
  nacGrad.addColorStop(0, '#5a6370');
  nacGrad.addColorStop(0.55, '#727a84');
  nacGrad.addColorStop(0.85, '#6a5d54');
  nacGrad.addColorStop(1, '#4c4643');
  nctx.fillStyle = nacGrad;
  nctx.fillRect(0, 0, nSize, nSize);
  for (let i = 0; i < 650; i++) {
    const v = 90 + Math.floor(Math.random() * 44);
    nctx.fillStyle = `rgba(${v},${v},${v + 4},0.12)`;
    nctx.fillRect(Math.random() * nSize, Math.random() * nSize, 2, 16 + Math.random() * 26);
  }
  nctx.strokeStyle = 'rgba(20, 24, 30, 0.48)';
  nctx.lineWidth = 1.5;
  for (const ny of [48, 118, 188, 226]) {
    nctx.beginPath();
    nctx.moveTo(0, ny);
    nctx.lineTo(nSize, ny);
    nctx.stroke();
  }
  for (let nx = 0; nx < nSize; nx += 32) {
    nctx.beginPath();
    nctx.moveTo(nx, 0);
    nctx.lineTo(nx, nSize);
    nctx.stroke();
  }
  const nacelleMap = new THREE.CanvasTexture(nacCanvas);
  nacelleMap.wrapS = THREE.RepeatWrapping;
  nacelleMap.anisotropy = 4;
  nacelleMap.colorSpace = THREE.SRGBColorSpace;

  return {
    skinMap,
    skinBump,
    skinRoughness,
    tailMap,
    tailBump,
    wingMap,
    wingBump,
    stabMap,
    nacelleMap,
    dispose: () => {
      skinMap.dispose();
      skinBump.dispose();
      skinRoughness.dispose();
      tailMap.dispose();
      tailBump.dispose();
      wingMap.dispose();
      wingBump.dispose();
      stabMap.dispose();
      nacelleMap.dispose();
    },
  };
}

/**
 * High-detail procedural airfield, satellite countryside, tree-card alpha, and hangar textures.
 */
export function createAirfieldTextures(): AirfieldTextures {
  // --- 1. Vibrant Airfield Meadow Turf & Sunlit Variation ---
  const gSize = 512;
  const gCanvas = document.createElement('canvas');
  gCanvas.width = gSize;
  gCanvas.height = gSize;
  const gctx = gCanvas.getContext('2d')!;

  gctx.fillStyle = '#3f6e2b';
  gctx.fillRect(0, 0, gSize, gSize);

  for (let i = 0; i < 65; i++) {
    const cx = Math.random() * gSize;
    const cy = Math.random() * gSize;
    const r = 24 + Math.random() * 68;
    const grad = gctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const tone =
      i % 3 === 0
        ? 'rgba(108, 134, 52, 0.34)'
        : i % 2 === 0
        ? 'rgba(34, 72, 24, 0.32)'
        : 'rgba(78, 132, 48, 0.30)';
    grad.addColorStop(0, tone);
    grad.addColorStop(1, 'rgba(63, 110, 43, 0)');
    gctx.fillStyle = grad;
    gctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * gSize;
    const y = Math.random() * gSize;
    const v = Math.random();
    gctx.fillStyle =
      v < 0.45
        ? 'rgba(92, 144, 52, 0.28)'
        : v < 0.8
        ? 'rgba(32, 66, 22, 0.28)'
        : 'rgba(136, 146, 62, 0.2)';
    gctx.fillRect(x, y, 2, 2);
  }

  const grassMap = new THREE.CanvasTexture(gCanvas);
  grassMap.wrapS = THREE.RepeatWrapping;
  grassMap.wrapT = THREE.RepeatWrapping;
  grassMap.repeat.set(18, 18);
  grassMap.anisotropy = 8;
  grassMap.colorSpace = THREE.SRGBColorSpace;

  // --- 2. Organic Random-Shape Satellite Countryside (Warped Voronoi Biomes + FBM Grain) ---
  const cSize = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = cSize;
  cCanvas.height = cSize;
  const cctx = cCanvas.getContext('2d')!;
  const cImg = cctx.createImageData(cSize, cSize);

  const biomePalette: Array<[number, number, number]> = [
    [48, 108, 38],  // lush emerald meadow
    [76, 130, 48],  // sunlit spring pasture
    [32, 74, 32],   // deep evergreen woodland
    [122, 134, 54], // sunlit chartreuse slope
    [138, 116, 62], // warm golden wheat field
    [56, 114, 52],  // forest verge
  ];

  // Deterministic pseudo-random irregular Voronoi biome seeds
  const seedCount = 34;
  const seeds: Array<{ u: number; v: number; col: [number, number, number] }> = [];
  let sRand = 1337;
  const nextRand = () => {
    sRand = (sRand * 16807) % 2147483647;
    return (sRand - 1) / 2147483646;
  };
  for (let i = 0; i < seedCount; i++) {
    seeds.push({
      u: nextRand(),
      v: nextRand(),
      col: biomePalette[i % biomePalette.length],
    });
  }

  const TAU = Math.PI * 2;
  for (let py = 0; py < cSize; py++) {
    const v0 = py / cSize;
    for (let px = 0; px < cSize; px++) {
      const u0 = px / cSize;

      // Periodic domain warp so all region borders bend organically (zero squares!)
      const wu =
        u0 +
        Math.sin(v0 * TAU * 2 + u0 * TAU) * 0.045 +
        Math.cos(v0 * TAU * 4 - u0 * TAU * 2) * 0.018;
      const wv =
        v0 +
        Math.cos(u0 * TAU * 2 - v0 * TAU) * 0.045 +
        Math.sin(u0 * TAU * 3 + v0 * TAU * 3) * 0.018;

      let d1 = 999;
      let d2 = 999;
      let bestIdx = 0;

      for (let i = 0; i < seedCount; i++) {
        let du = Math.abs(wu - seeds[i].u);
        if (du > 0.5) du = 1.0 - du;
        let dv = Math.abs(wv - seeds[i].v);
        if (dv > 0.5) dv = 1.0 - dv;
        const d = Math.sqrt(du * du + dv * dv);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          bestIdx = i;
        } else if (d < d2) {
          d2 = d;
        }
      }

      const base = seeds[bestIdx].col;
      // Soft natural woodland edge darkening where irregular regions meet
      const edgeDist = d2 - d1;
      const hedgerow = edgeDist < 0.012 ? 0.68 + (edgeDist / 0.012) * 0.32 : 1.0;

      // Multi-octave periodic micro-vegetation texture
      const grain =
        Math.sin(u0 * TAU * 14 + v0 * TAU * 11) * 0.5 +
        Math.cos(u0 * TAU * 29 - v0 * TAU * 23) * 0.3 +
        Math.sin(u0 * TAU * 47 + v0 * TAU * 41) * 0.2;
      const shade = hedgerow * (0.94 + grain * 0.09);

      const idx = (py * cSize + px) * 4;
      cImg.data[idx] = Math.max(0, Math.min(255, Math.round(base[0] * shade)));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base[1] * shade)));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base[2] * shade)));
      cImg.data[idx + 3] = 255;
    }
  }
  cctx.putImageData(cImg, 0, 0);

  // Winding sapphire stream/river across the countryside
  cctx.strokeStyle = 'rgba(38, 116, 178, 0.78)';
  cctx.lineWidth = 4.5;
  cctx.beginPath();
  for (let x = 0; x <= cSize; x += 8) {
    const t = x / cSize;
    const y = cSize * (0.5 + 0.16 * Math.sin(t * TAU * 2) + 0.06 * Math.cos(t * TAU * 3));
    if (x === 0) cctx.moveTo(x, y);
    else cctx.lineTo(x, y);
  }
  cctx.stroke();

  const countrysideMap = new THREE.CanvasTexture(cCanvas);
  countrysideMap.wrapS = THREE.RepeatWrapping;
  countrysideMap.wrapT = THREE.RepeatWrapping;
  countrysideMap.repeat.set(2, 3);
  countrysideMap.anisotropy = 8;
  countrysideMap.colorSpace = THREE.SRGBColorSpace;

  // --- 3. Aircraft Carrier Naval Steel Flight Deck (Catapult Track, Foul Lines, Skid Wear & Bump) ---
  const rw = 1024;
  const rh = 512;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = rw;
  rCanvas.height = rh;
  const rctx = rCanvas.getContext('2d')!;

  const rbCanvas = document.createElement('canvas');
  rbCanvas.width = rw;
  rbCanvas.height = rh;
  const rbctx = rbCanvas.getContext('2d')!;

  // Dark non-skid carrier deck steel base
  rctx.fillStyle = '#202630';
  rctx.fillRect(0, 0, rw, rh);
  rbctx.fillStyle = '#808080';
  rbctx.fillRect(0, 0, rw, rh);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * rw;
    const y = Math.random() * rh;
    const v = 28 + Math.floor(Math.random() * 24);
    rctx.fillStyle = `rgba(${v},${v + 4},${v + 10},0.35)`;
    rctx.fillRect(x, y, 2, 2);
    const bv = 92 + Math.floor(Math.random() * 68);
    rbctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    rbctx.fillRect(x, y, 2, 2);
  }

  // Launch & landing corridor (damp specular deck plating)
  const cTop = rh * 0.16;
  const cH = rh * 0.68;
  rctx.fillStyle = '#2a313d';
  rctx.fillRect(0, cTop, rw, cH);

  // Welded steel deck plate seams
  rctx.strokeStyle = 'rgba(15, 20, 28, 0.45)';
  rctx.lineWidth = 1.5;
  rbctx.strokeStyle = '#484848';
  rbctx.lineWidth = 2;
  for (let x = 0; x < rw; x += 48) {
    rctx.beginPath();
    rctx.moveTo(x, cTop);
    rctx.lineTo(x, cTop + cH);
    rctx.stroke();

    rbctx.beginPath();
    rbctx.moveTo(x, cTop);
    rbctx.lineTo(x, cTop + cH);
    rbctx.stroke();
  }
  for (let y = cTop + 44; y < cTop + cH; y += 44) {
    rctx.beginPath();
    rctx.moveTo(0, y);
    rctx.lineTo(rw, y);
    rctx.stroke();
  }

  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * rw;
    const y = cTop + Math.random() * cH;
    const v = 38 + Math.floor(Math.random() * 30);
    rctx.fillStyle = `rgba(${v},${v + 4},${v + 10},0.28)`;
    rctx.fillRect(x, y, 2, 2);
  }

  // Arresting & takeoff tire skid marks
  for (let s = 0; s < 18; s++) {
    const y = rh * 0.41 + s * 5 + (Math.random() - 0.5) * 3;
    rctx.fillStyle = `rgba(12, 14, 18, ${0.14 + Math.random() * 0.16})`;
    rctx.fillRect(140 + Math.random() * 80, y, 360 + Math.random() * 260, 3);
  }

  // Carrier red/white foul border lines & yellow safety borders
  rctx.fillStyle = '#d97706';
  rctx.fillRect(0, cTop + 4, rw, 5);
  rctx.fillRect(0, cTop + cH - 9, rw, 5);

  rctx.fillStyle = '#e2e8f0';
  rctx.fillRect(0, cTop + 14, rw, 4);
  rctx.fillRect(0, cTop + cH - 18, rw, 4);

  // Dashed red-white foul zone hazard bars
  for (let x = 24; x < rw - 24; x += 48) {
    rctx.fillStyle = x % 96 === 0 ? '#dc2626' : '#f1f5f9';
    rctx.fillRect(x, cTop + 22, 26, 4);
    rctx.fillRect(x, cTop + cH - 26, 26, 4);
  }

  // Threshold chevron bars & bow deck number "91"
  rctx.fillStyle = '#f8fafc';
  for (let i = 0; i < 6; i++) {
    const y = cTop + 36 + i * 44;
    rctx.fillRect(20, y, 42, 14);
  }

  rctx.save();
  rctx.translate(108, rh / 2);
  rctx.rotate(Math.PI / 2);
  rctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  rctx.font = 'bold 54px sans-serif';
  rctx.textAlign = 'center';
  rctx.textBaseline = 'middle';
  rctx.fillText('91', 0, 0);
  rctx.restore();

  // Center steam catapult launch track channel + yellow/white center dashes
  rctx.fillStyle = '#0d131c';
  rctx.fillRect(140, rh / 2 - 4, rw - 150, 8);
  for (let x = 155; x < rw - 24; x += 54) {
    rctx.fillStyle = '#facc15';
    rctx.fillRect(x, rh / 2 - 12, 30, 4);
    rctx.fillRect(x, rh / 2 + 8, 30, 4);
    rctx.fillStyle = '#f8fafc';
    rctx.fillRect(x, rh / 2 - 1.5, 26, 3);
  }

  const runwayMap = new THREE.CanvasTexture(rCanvas);
  runwayMap.wrapS = THREE.ClampToEdgeWrapping;
  runwayMap.wrapT = THREE.ClampToEdgeWrapping;
  runwayMap.anisotropy = 8;
  runwayMap.colorSpace = THREE.SRGBColorSpace;

  const runwayBump = new THREE.CanvasTexture(rbCanvas);
  runwayBump.wrapS = THREE.ClampToEdgeWrapping;
  runwayBump.wrapT = THREE.ClampToEdgeWrapping;
  runwayBump.anisotropy = 4;

  // --- 4. Taxiway Asphalt with Vivid Yellow Edge Lines & Centerline ---
  const tSize = 256;
  const tCanvas = document.createElement('canvas');
  tCanvas.width = tSize;
  tCanvas.height = tSize;
  const tctx = tCanvas.getContext('2d')!;
  tctx.fillStyle = '#3c424b';
  tctx.fillRect(0, 0, tSize, tSize);
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * tSize;
    const y = Math.random() * tSize;
    const v = 54 + Math.floor(Math.random() * 24);
    tctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.3)`;
    tctx.fillRect(x, y, 2, 2);
  }
  tctx.fillStyle = '#eab308';
  tctx.fillRect(10, 0, 4, tSize);
  tctx.fillRect(20, 0, 4, tSize);
  tctx.fillRect(tSize - 14, 0, 4, tSize);
  tctx.fillRect(tSize - 24, 0, 4, tSize);
  tctx.fillRect(tSize / 2 - 2, 0, 4, tSize);

  const taxiwayMap = new THREE.CanvasTexture(tCanvas);
  taxiwayMap.wrapS = THREE.RepeatWrapping;
  taxiwayMap.wrapT = THREE.RepeatWrapping;
  taxiwayMap.anisotropy = 4;
  taxiwayMap.colorSpace = THREE.SRGBColorSpace;

  // --- 5. Realistic Alpha-Cutout Crossed-Card Tree Texture ---
  const trSize = 256;
  const trCanvas = document.createElement('canvas');
  trCanvas.width = trSize;
  trCanvas.height = trSize;
  const trctx = trCanvas.getContext('2d')!;
  trctx.clearRect(0, 0, trSize, trSize);

  // Trunk & branches
  trctx.fillStyle = '#3f3023';
  trctx.fillRect(trSize * 0.46, trSize * 0.58, trSize * 0.08, trSize * 0.42);

  // Rich sunlit emerald leaf clusters
  const leafSpots: Array<[number, number, number, string]> = [
    [0.5, 0.34, 0.28, '#234a1c'],
    [0.36, 0.46, 0.22, '#2d5c22'],
    [0.64, 0.44, 0.22, '#346627'],
    [0.44, 0.28, 0.2, '#437d2f'],
    [0.57, 0.3, 0.19, '#518c35'],
    [0.5, 0.45, 0.24, '#386e28'],
  ];
  for (const [lx, ly, lr, col] of leafSpots) {
    const cx = lx * trSize;
    const cy = ly * trSize;
    const rad = lr * trSize;
    trctx.fillStyle = col;
    for (let k = 0; k < 28; k++) {
      const ang = (k / 28) * Math.PI * 2 + lx * 5;
      const dist = (0.25 + Math.random() * 0.72) * rad;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const pr = 6 + Math.random() * 11;
      trctx.beginPath();
      trctx.arc(px, py, pr, 0, Math.PI * 2);
      trctx.fill();
    }
  }

  // Sunlit bright emerald top leaf highlights
  trctx.fillStyle = '#73ab42';
  for (let k = 0; k < 26; k++) {
    const px = trSize * (0.26 + Math.random() * 0.48);
    const py = trSize * (0.14 + Math.random() * 0.32);
    trctx.beginPath();
    trctx.arc(px, py, 4 + Math.random() * 6, 0, Math.PI * 2);
    trctx.fill();
  }

  const treeCardMap = new THREE.CanvasTexture(trCanvas);
  treeCardMap.colorSpace = THREE.SRGBColorSpace;
  treeCardMap.anisotropy = 4;

  // --- 6. Corrugated Hangar Siding Texture ---
  const hSize = 256;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = hSize;
  hCanvas.height = hSize;
  const hctx = hCanvas.getContext('2d')!;
  hctx.fillStyle = '#9aa3ad';
  hctx.fillRect(0, 0, hSize, hSize);
  for (let x = 0; x < hSize; x += 6) {
    hctx.fillStyle = x % 12 === 0 ? 'rgba(40,48,58,0.16)' : 'rgba(255,255,255,0.12)';
    hctx.fillRect(x, 0, 3, hSize);
  }
  const hangarMap = new THREE.CanvasTexture(hCanvas);
  hangarMap.wrapS = THREE.RepeatWrapping;
  hangarMap.wrapT = THREE.RepeatWrapping;
  hangarMap.repeat.set(3, 1);
  hangarMap.colorSpace = THREE.SRGBColorSpace;

  // --- 7. Orbital Earth Surface & Cloud Layer Textures ---
  const ew = 512;
  const eh = 256;
  const eCanvas = document.createElement('canvas');
  eCanvas.width = ew;
  eCanvas.height = eh;
  const ectx = eCanvas.getContext('2d')!;
  const eImg = ectx.createImageData(ew, eh);

  const ecCanvas = document.createElement('canvas');
  ecCanvas.width = ew;
  ecCanvas.height = eh;
  const ecctx = ecCanvas.getContext('2d')!;
  const ecImg = ecctx.createImageData(ew, eh);

  for (let py = 0; py < eh; py++) {
    const lat = (py / eh - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    for (let px = 0; px < ew; px++) {
      const lon = (px / ew) * Math.PI * 2;
      const nx = cosLat * Math.cos(lon);
      const ny = sinLat;
      const nz = cosLat * Math.sin(lon);

      // Multi-octave 3D spherical continent FBM (seamless around poles & seams!)
      const n1 = Math.sin(nx * 2.4 + nz * 1.9) * Math.cos(ny * 2.8 - nx * 1.4);
      const n2 = Math.sin(nx * 5.2 - ny * 4.5 + nz * 3.8) * 0.52;
      const n3 = Math.cos(nz * 10.5 + nx * 8.4 - ny * 7.2) * 0.25;
      const n4 = Math.sin(nx * 19.0 + ny * 17.0 + nz * 21.0) * 0.12;
      const elev = n1 + n2 + n3 + n4;

      const idx = (py * ew + px) * 4;
      const absLat = Math.abs(ny);

      let r: number;
      let g: number;
      let b: number;

      if (absLat > 0.87 + elev * 0.06) {
        // Polar ice cap
        r = 228;
        g = 238;
        b = 248;
      } else if (elev < 0.08) {
        // Deep sapphire ocean -> turquoise coastal shelf
        const shelf = Math.max(0, (elev + 0.45) / 0.53);
        r = Math.round(10 + shelf * 24);
        g = Math.round(34 + shelf * 68);
        b = Math.round(86 + shelf * 74);
      } else {
        // Continents: lush coastal forest -> savannah/desert -> mountain snow
        const land = Math.min(1, (elev - 0.08) / 0.85);
        const arid = Math.max(0, 1 - Math.abs(absLat - 0.34) * 3.5) * (0.5 + 0.5 * Math.sin(lon * 3.0 + ny * 4.0));
        r = Math.round(52 + land * 62 + arid * 72);
        g = Math.round(92 + land * 42 + arid * 34);
        b = Math.round(46 + land * 28 + arid * 12);
        if (land > 0.72) {
          const snow = (land - 0.72) / 0.28;
          r = Math.round(r + (225 - r) * snow);
          g = Math.round(g + (230 - g) * snow);
          b = Math.round(b + (235 - b) * snow);
        }
      }

      eImg.data[idx] = r;
      eImg.data[idx + 1] = g;
      eImg.data[idx + 2] = b;
      eImg.data[idx + 3] = 255;

      // Swirling planetary cloud bands
      const swirl = Math.sin(lon * 3.0 + ny * 8.0 + Math.cos(nx * 4.0) * 1.4);
      const c1 = Math.sin(nx * 4.5 + nz * 3.8 + swirl * 0.8);
      const c2 = Math.cos(ny * 9.0 - nx * 7.5 + nz * 6.5) * 0.55;
      const c3 = Math.sin(nx * 16.0 + ny * 14.0 - nz * 15.0) * 0.28;
      const cVal = c1 + c2 + c3;
      const cAlpha = Math.max(0, Math.min(255, Math.round((cVal - 0.12) * 230)));

      ecImg.data[idx] = 246;
      ecImg.data[idx + 1] = 250;
      ecImg.data[idx + 2] = 255;
      ecImg.data[idx + 3] = cAlpha;
    }
  }

  ectx.putImageData(eImg, 0, 0);
  ecctx.putImageData(ecImg, 0, 0);

  const earthMap = new THREE.CanvasTexture(eCanvas);
  earthMap.wrapS = THREE.RepeatWrapping;
  earthMap.wrapT = THREE.ClampToEdgeWrapping;
  earthMap.colorSpace = THREE.SRGBColorSpace;
  earthMap.anisotropy = 4;

  const earthCloudMap = new THREE.CanvasTexture(ecCanvas);
  earthCloudMap.wrapS = THREE.RepeatWrapping;
  earthCloudMap.wrapT = THREE.ClampToEdgeWrapping;
  earthCloudMap.colorSpace = THREE.SRGBColorSpace;
  earthCloudMap.anisotropy = 4;

  return {
    grassMap,
    countrysideMap,
    runwayMap,
    runwayBump,
    taxiwayMap,
    treeCardMap,
    hangarMap,
    earthMap,
    earthCloudMap,
    dispose: () => {
      grassMap.dispose();
      countrysideMap.dispose();
      runwayMap.dispose();
      runwayBump.dispose();
      taxiwayMap.dispose();
      treeCardMap.dispose();
      hangarMap.dispose();
      earthMap.dispose();
      earthCloudMap.dispose();
    },
  };
}
