import * as THREE from 'three';
import { createAirfieldTextures } from './proceduralTextures';

export function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface WorldEnvironment {
  update: (params: {
    dt: number;
    time: number;
    planePos: THREE.Vector3;
    speedX: number;
    multiplier: number;
    phase: 'BETTING' | 'FLYING' | 'CRASHED';
    crashFlash: number;
  }) => void;
  resetRunway: () => void;
  getHorizonColor: () => THREE.Color;
  getSpaceBlend: () => number;
  dispose: () => void;
}

interface CloudInstance {
  x: number;
  y: number;
  z: number;
  size: number;
  speedMul: number;
}

/**
 * Builds a multi-ring 3D coastal mountain & island archipelago mesh with ridged FBM peaks and valleys.
 */
function buildDistantMountainRing(
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.BufferGeometry {
  const angularSegs = 192;
  const radialSegs = 10;
  const innerR = 720;
  const outerR = 1260;
  const rowVerts = radialSegs + 1;
  const colVerts = angularSegs + 1;
  const positions = new Float32Array(colVerts * rowVerts * 3);
  const indices: number[] = [];

  const ridge = (x: number, z: number) => 1.0 - Math.abs(Math.sin(x) * Math.cos(z));

  for (let i = 0; i <= angularSegs; i++) {
    const theta = (i / angularSegs) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Distinct island archipelagos & open ocean straits around the bay
    const coast1 = Math.sin(theta * 3.0 + 0.55) * 0.55 + Math.cos(theta * 5.0 - 1.1) * 0.45;
    const coast2 = Math.sin(theta * 2.0 - 0.8) * 0.35;
    const islandMask = THREE.MathUtils.smoothstep(coast1 + coast2, -0.35, 0.48);

    for (let rIdx = 0; rIdx <= radialSegs; rIdx++) {
      const s = rIdx / radialSegs;
      const rad = THREE.MathUtils.lerp(innerR, outerR, s);
      const wx = cosT * rad;
      const wz = sinT * rad;

      // Smooth shore-to-peak radial profile dropping back below sea level at outer edge
      const radEnv = Math.pow(Math.sin(s * Math.PI), 0.72);
      const scale = 0.0082;
      const f1 = ridge(wx * scale + 1.2, wz * scale - 0.7);
      const f2 = ridge(wx * scale * 2.15 - 2.4, wz * scale * 2.15 + 1.6) * 0.52;
      const f3 = ridge(wx * scale * 4.4 + 0.8, wz * scale * 4.4 - 2.9) * 0.24;
      const ridgeSum = Math.pow((f1 + f2 + f3) / 1.76, 1.45);

      const rawHeight = (12 + ridgeSum * 84) * radEnv * islandMask;
      const y = rawHeight <= 0.4 ? -3.0 : rawHeight - 1.8;

      const idx = i * rowVerts + rIdx;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = wz;
    }
  }

  for (let i = 0; i < angularSegs; i++) {
    for (let rIdx = 0; rIdx < radialSegs; rIdx++) {
      const a = i * rowVerts + rIdx;
      const b = a + 1;
      const c = a + rowVerts;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createWorldEnvironment(
  scene: THREE.Scene,
  glowTexture: THREE.Texture
): WorldEnvironment {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const textures = track(createAirfieldTextures());
  const daySunDir = new THREE.Vector3(0.56, 0.52, 0.64).normalize();

  // --- 1. Clear Sunny Daylight Sky Dome (Rich Sky Blue -> Pale Horizon -> Outer Space) ---
  const skyUniforms = {
    uZenithColor: { value: new THREE.Color(0x0c4ba3) },
    uMidColor: { value: new THREE.Color(0x3a91eb) },
    uHorizonColor: { value: new THREE.Color(0xa6d8fc) },
    uGroundColor: { value: new THREE.Color(0x163c66) },
    uSpaceColor: { value: new THREE.Color(0x010207) },
    uAtmoLimbColor: { value: new THREE.Color(0x38bdf8) },
    uSpaceBlend: { value: 0.0 },
    uSunDir: { value: daySunDir.clone() },
    uSunColor: { value: new THREE.Color(0xfff8dc) },
  };

  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSpaceColor;
        uniform vec3 uAtmoLimbColor;
        uniform float uSpaceBlend;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          vec3 sDir = normalize(uSunDir);
          float h = dir.y + uSpaceBlend * 0.24;

          // Clear daylight atmospheric sky gradient with soft forward scatter near sun
          float sunAz = max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(sDir.x, 0.0, sDir.z))), 0.0);
          vec3 horizonTone = mix(uHorizonColor * 0.92, uHorizonColor, sunAz * 0.5 + 0.5);

          vec3 atmoCol;
          if (h >= 0.0) {
            float midMix = smoothstep(0.0, 0.24, h);
            float zenMix = smoothstep(0.14, 0.72, h);
            atmoCol = mix(horizonTone, uMidColor, midMix);
            atmoCol = mix(atmoCol, uZenithColor, zenMix);
          } else {
            atmoCol = mix(horizonTone, uGroundColor, smoothstep(0.0, -0.22, h));
          }

          float limbBand = exp(-abs(h + 0.02) * 26.0) * uSpaceBlend;
          vec3 spaceCol = mix(uSpaceColor, vec3(0.02, 0.04, 0.09), smoothstep(0.0, -0.35, h));
          vec3 col = mix(atmoCol, spaceCol, uSpaceBlend);
          col += uAtmoLimbColor * limbBand * 0.75;

          // Crisp afternoon solar glow & disc
          float sunDot = max(dot(dir, sDir), 0.0);
          col += uSunColor * pow(sunDot, 10.0) * (0.24 * (1.0 - uSpaceBlend * 0.5));
          col += vec3(1.0, 0.99, 0.94) * pow(sunDot, 240.0) * 0.95;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );

  const skyGeo = track(new THREE.SphereGeometry(1650, 32, 22));
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // --- 2. 3D Starfield (Space) ---
  const starCount = 950;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const cosPhi = -0.35 + Math.random() * 1.35;
    const phi = Math.acos(THREE.MathUtils.clamp(cosPhi, -1, 1));
    const r = 1320;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = track(
    new THREE.PointsMaterial({
      map: glowTexture,
      color: 0xf8fafc,
      size: 3.4,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    })
  );
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // --- 3. Animated Daylight Ocean Shader (Sapphire Swells + Sunny White-Gold Specular Sparkle) ---
  const oceanUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: daySunDir.clone() },
    uHorizonColor: { value: new THREE.Color(0xa6d8fc) },
    uSkyColor: { value: new THREE.Color(0x3a91eb) },
    uGroundAlpha: { value: 1.0 },
    uScrollX: { value: 0.0 },
  };

  const oceanGeo = track(new THREE.CircleGeometry(1420, 64));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = track(
    new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      uniforms: oceanUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vLocalXZ = position.xz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uHorizonColor;
        uniform vec3 uSkyColor;
        uniform float uGroundAlpha;
        uniform float uScrollX;
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;

        void main() {
          vec2 p = vec2(vWorldPos.x + uScrollX, vWorldPos.z);

          // Multi-directional animated ocean swell normals
          float w1 = sin(p.x * 0.18 + uTime * 1.45 + p.y * 0.09);
          float w2 = cos(p.y * 0.24 - uTime * 1.15 - p.x * 0.11);
          float w3 = sin((p.x + p.y) * 0.42 + uTime * 2.2) * 0.5;
          float w4 = cos((p.x - p.y) * 0.72 - uTime * 2.8) * 0.25;

          float dx = cos(p.x * 0.18 + uTime * 1.45 + p.y * 0.09) * 0.045 + cos((p.x + p.y) * 0.42 + uTime * 2.2) * 0.03;
          float dz = -sin(p.y * 0.24 - uTime * 1.15 - p.x * 0.11) * 0.05 + sin((p.x - p.y) * 0.72 - uTime * 2.8) * 0.025;
          vec3 N = normalize(vec3(dx, 1.0, dz));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);

          vec3 deepWater = vec3(0.035, 0.17, 0.34);
          vec3 reflSky = mix(uSkyColor * 0.78, uHorizonColor * 0.92, clamp(fresnel * 1.15, 0.0, 1.0));
          float crest = (w1 + w2 + w3 + w4) * 0.016;
          vec3 col = mix(deepWater, reflSky, clamp(0.24 + fresnel * 0.8, 0.0, 1.0)) + crest;

          // Bright sunny ocean wave sparkle
          vec3 L = normalize(uSunDir);
          vec3 R = reflect(-V, N);
          float sunSpec = pow(max(dot(R, L), 0.0), 64.0);
          float sunGlint = pow(max(dot(R, L), 0.0), 10.0);
          col += vec3(1.0, 0.97, 0.88) * (sunSpec * 1.45 + sunGlint * 0.16);

          // Atmospheric distance fade into horizon color
          float radialDist = length(vLocalXZ);
          float horFade = smoothstep(280.0, 1340.0, radialDist);
          col = mix(col, uHorizonColor * 0.85, horFade * 0.82);

          if (uGroundAlpha <= 0.01) discard;
          gl_FragColor = vec4(col, uGroundAlpha);
        }
      `,
    })
  );
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(0, 0.0, 0);
  scene.add(oceanMesh);

  // Distant Multi-Ring Coastal Mountain Islands (sunlit granite/forest ridges + atmospheric aerial haze)
  const mountainUniforms = {
    uSunDir: { value: daySunDir.clone() },
    uHorizonColor: { value: new THREE.Color(0xa6d8fc) },
    uSkyColor: { value: new THREE.Color(0x3a91eb) },
    uGroundAlpha: { value: 1.0 },
  };
  const mountainMat = track(
    new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      uniforms: mountainUniforms,
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uHorizonColor;
        uniform vec3 uSkyColor;
        uniform float uGroundAlpha;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        void main() {
          if (uGroundAlpha <= 0.01) discard;
          vec3 N = normalize(vNormalW);
          vec3 L = normalize(uSunDir);
          float ndotl = max(dot(N, L), 0.0);
          float slope = clamp(1.0 - N.y, 0.0, 1.0);
          float h = max(0.0, vLocalPos.y);

          // Procedural rock micro-detail along ridges so silhouettes never look flat
          float grain = sin(vLocalPos.x * 0.065 + vLocalPos.z * 0.05) * cos(vLocalPos.z * 0.075 - vLocalPos.x * 0.04) * 0.06;

          vec3 coastForest = vec3(0.16, 0.25, 0.19);
          vec3 rockGranite = vec3(0.32, 0.37, 0.43);
          vec3 snowCap = vec3(0.84, 0.90, 0.96);

          vec3 baseCol = mix(coastForest, rockGranite, smoothstep(0.16, 0.42, slope) + smoothstep(16.0, 44.0, h) * 0.45);
          float snowMask = smoothstep(46.0, 68.0, h + grain * 25.0) * smoothstep(0.55, 0.18, slope);
          baseCol = mix(baseCol, snowCap, clamp(snowMask, 0.0, 1.0));
          baseCol += grain * 0.4;

          vec3 lit = baseCol * (uSkyColor * 0.42 + vec3(0.22, 0.26, 0.30) + vec3(1.0, 0.96, 0.88) * ndotl * 0.85);

          // Strong realistic aerial perspective haze melting bases softly into ocean horizon
          float baseMist = 1.0 - smoothstep(0.0, 48.0, h);
          float aerialHaze = clamp(0.46 + baseMist * 0.38, 0.42, 0.88);
          vec3 horizonMist = mix(uHorizonColor * 0.94, uSkyColor * 0.85, 0.22);
          vec3 col = mix(lit, horizonMist, aerialHaze);

          gl_FragColor = vec4(col, uGroundAlpha);
        }
      `,
    })
  );
  const mountainRing = new THREE.Mesh(buildDistantMountainRing(track), mountainMat);
  mountainRing.position.set(0, 0.0, 0);
  scene.add(mountainRing);

  // --- 3B. Curved 3D Planet Earth Globe + Orbital Clouds + Glowing Atmosphere Rim ---
  const EARTH_RADIUS = 920;
  const EARTH_SURFACE_DROP = 28;
  const earthGroup = new THREE.Group();
  earthGroup.position.set(0, -EARTH_RADIUS - EARTH_SURFACE_DROP, 0);
  earthGroup.visible = false;
  scene.add(earthGroup);

  const earthSphereMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.earthMap,
      roughness: 0.78,
      metalness: 0.08,
      transparent: true,
      opacity: 0,
      fog: false,
    })
  );
  const earthSphere = new THREE.Mesh(
    track(new THREE.SphereGeometry(EARTH_RADIUS, 64, 48)),
    earthSphereMat
  );
  earthSphere.renderOrder = -2;
  earthGroup.add(earthSphere);

  const earthCloudMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.earthCloudMap,
      transparent: true,
      opacity: 0,
      roughness: 0.92,
      depthWrite: false,
      fog: false,
    })
  );
  const earthCloudSphere = new THREE.Mesh(
    track(new THREE.SphereGeometry(EARTH_RADIUS + 6, 56, 42)),
    earthCloudMat
  );
  earthCloudSphere.renderOrder = -1;
  earthGroup.add(earthCloudSphere);

  const earthAtmoMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOrbitBlend: { value: 0 },
        uColorInner: { value: new THREE.Color(0x60a5fa) },
        uColorOuter: { value: new THREE.Color(0x38bdf8) },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uOrbitBlend;
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float edge = clamp(-dot(normalize(vNormalW), viewDir), 0.0, 1.0);
          float rim = pow(smoothstep(0.0, 0.25, edge), 1.8);
          vec3 col = mix(uColorOuter, uColorInner, rim);
          gl_FragColor = vec4(col, rim * 0.92 * uOrbitBlend);
        }
      `,
    })
  );
  const earthAtmoRim = new THREE.Mesh(
    track(new THREE.SphereGeometry(EARTH_RADIUS + 28, 64, 48)),
    earthAtmoMat
  );
  earthGroup.add(earthAtmoRim);

  // --- 4. Aircraft Carrier Hull, Wet Reflective Steel Deck, JBD & Multi-Deck Island Tower ---
  const carrierGroup = new THREE.Group();
  scene.add(carrierGroup);

  const hullMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c6978,
      roughness: 0.58,
      metalness: 0.32,
    })
  );
  const darkSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x273240,
      roughness: 0.5,
      metalness: 0.48,
    })
  );
  const radomeWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbe3ec,
      roughness: 0.32,
      metalness: 0.14,
    })
  );
  const bridgeGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x091624,
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.35,
    })
  );
  const warmFloodMat = track(
    new THREE.MeshBasicMaterial({ color: 0xfde68a })
  );
  const redBeaconMat = track(
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );

  // Procedural Weathered Haze-Grey Carrier Island Bulkhead Texture + Bump (seams, doors, vents, "91")
  const iWallCanvas = document.createElement('canvas');
  iWallCanvas.width = 512;
  iWallCanvas.height = 256;
  const ictx = iWallCanvas.getContext('2d')!;
  const ibCanvas = document.createElement('canvas');
  ibCanvas.width = 512;
  ibCanvas.height = 256;
  const ibctx = ibCanvas.getContext('2d')!;

  ictx.fillStyle = '#626f7f';
  ictx.fillRect(0, 0, 512, 256);
  ibctx.fillStyle = '#808080';
  ibctx.fillRect(0, 0, 512, 256);

  // Haze-grey steel panel variation & subtle vertical grime/salt streaks
  for (let px = 0; px < 512; px += 32) {
    for (let py = 0; py < 256; py += 32) {
      const tint = 88 + Math.floor(Math.sin(px * 0.17 + py * 0.29) * 10);
      ictx.fillStyle = `rgb(${tint},${tint + 10},${tint + 22})`;
      ictx.fillRect(px + 1, py + 1, 30, 30);
    }
  }
  for (let s = 0; s < 48; s++) {
    const sx = (s * 43) % 512;
    const sh = 30 + (s % 5) * 18;
    const grad = ictx.createLinearGradient(sx, 0, sx, sh);
    grad.addColorStop(0, 'rgba(20, 26, 34, 0.24)');
    grad.addColorStop(1, 'rgba(20, 26, 34, 0)');
    ictx.fillStyle = grad;
    ictx.fillRect(sx, 0, 4 + (s % 4), sh);
  }
  // Welded bulkhead ribs & plate seams
  ictx.strokeStyle = 'rgba(22, 30, 40, 0.48)';
  ictx.lineWidth = 1.5;
  ibctx.strokeStyle = '#404040';
  ibctx.lineWidth = 2;
  for (let x = 0; x <= 512; x += 32) {
    ictx.beginPath();
    ictx.moveTo(x, 0);
    ictx.lineTo(x, 256);
    ictx.stroke();
    ibctx.beginPath();
    ibctx.moveTo(x, 0);
    ibctx.lineTo(x, 256);
    ibctx.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    ictx.beginPath();
    ictx.moveTo(0, y);
    ictx.lineTo(512, y);
    ictx.stroke();
  }
  // Watertight hatches & intake louver grates
  for (const dx of [64, 176, 356, 438]) {
    ictx.fillStyle = '#3c4756';
    ictx.fillRect(dx, 146, 18, 42);
    ictx.strokeStyle = '#94a3b8';
    ictx.lineWidth = 1.5;
    ictx.strokeRect(dx, 146, 18, 42);
    ibctx.fillStyle = '#555555';
    ibctx.fillRect(dx, 146, 18, 42);
  }
  for (const vx of [112, 224, 308]) {
    ictx.fillStyle = '#252f3b';
    ictx.fillRect(vx, 68, 28, 22);
    for (let ly = 72; ly < 88; ly += 4) {
      ictx.fillStyle = '#475569';
      ictx.fillRect(vx + 2, ly, 24, 2);
    }
  }
  // Bold white/shadowed carrier island pennant "91"
  ictx.font = 'bold 74px sans-serif';
  ictx.textAlign = 'center';
  ictx.textBaseline = 'middle';
  ictx.fillStyle = 'rgba(15, 23, 42, 0.55)';
  ictx.fillText('91', 260, 128);
  ictx.fillStyle = '#e2e8f0';
  ictx.fillText('91', 257, 125);

  const islandWallMap = track(new THREE.CanvasTexture(iWallCanvas));
  islandWallMap.colorSpace = THREE.SRGBColorSpace;
  islandWallMap.anisotropy = 4;
  const islandWallBump = track(new THREE.CanvasTexture(ibCanvas));
  const islandBulkheadMat = track(
    new THREE.MeshStandardMaterial({
      map: islandWallMap,
      bumpMap: islandWallBump,
      bumpScale: 0.06,
      roughness: 0.62,
      metalness: 0.28,
    })
  );

  // Submerged waterline hull rising into carrier overhang sponsons (x = -43 .. 133)
  const hullBody = new THREE.Mesh(track(new THREE.BoxGeometry(176, 2.2, 34)), hullMat);
  hullBody.position.set(45, -0.5, 0);
  carrierGroup.add(hullBody);

  // Pointed tapered carrier bow prow extending ahead (+X: 132 .. 176)
  const bowShape = new THREE.Shape();
  bowShape.moveTo(0, -18);
  bowShape.lineTo(44, -9.5);
  bowShape.lineTo(44, 9.5);
  bowShape.lineTo(0, 18);
  bowShape.closePath();
  const bowGeo = track(
    new THREE.ExtrudeGeometry(bowShape, { depth: 1.6, bevelEnabled: false })
  );
  bowGeo.rotateX(Math.PI / 2);
  const bowDeck = new THREE.Mesh(bowGeo, darkSteelMat);
  bowDeck.position.set(132, 0.66, 0);
  bowDeck.receiveShadow = true;
  carrierGroup.add(bowDeck);

  // Main Weathered Wet-Look Steel Flight Deck (Top surface exact y = 0.67 to meet jet landing gear)
  const flightDeck = new THREE.Mesh(
    track(new THREE.BoxGeometry(178, 0.24, 38)),
    track(
      new THREE.MeshStandardMaterial({
        map: textures.runwayMap,
        bumpMap: textures.runwayBump,
        bumpScale: 0.04,
        roughness: 0.28,
        metalness: 0.42,
      })
    )
  );
  flightDeck.position.set(44, 0.55, 0);
  flightDeck.receiveShadow = true;
  carrierGroup.add(flightDeck);

  // Port & Starboard Catwalk Safety Sponsons & Perimeter Edge Rails
  for (const side of [-1, 1] as const) {
    const catwalk = new THREE.Mesh(track(new THREE.BoxGeometry(174, 0.35, 2.2)), darkSteelMat);
    catwalk.position.set(44, 0.42, side * 19.6);
    carrierGroup.add(catwalk);
  }

  // Hydraulic Multi-Panel Jet Blast Deflector (JBD) behind jet exhaust
  const jbdGroup = new THREE.Group();
  jbdGroup.position.set(-4.6, 0.72, 0);
  carrierGroup.add(jbdGroup);
  for (let panel = -1; panel <= 1; panel++) {
    const plate = new THREE.Mesh(track(new THREE.BoxGeometry(3.1, 0.14, 2.35)), darkSteelMat);
    plate.position.set(0, 0.36, panel * 2.5);
    plate.rotation.z = -0.36;
    jbdGroup.add(plate);
    const ram = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.1, 1.35, 8)), hullMat);
    ram.position.set(-0.45, 0.22, panel * 2.5);
    ram.rotation.z = 0.58;
    jbdGroup.add(ram);
  }

  // Port-Side Detailed Nimitz/Ford-Class Carrier Island Superstructure (framed ahead cleanly in 3/4 view)
  const islandX = 48;
  const islandZ = -23.5;
  const islandGroup = new THREE.Group();
  islandGroup.position.set(islandX, 0.67, islandZ);
  carrierGroup.add(islandGroup);

  const buildChamferBox = (w: number, h: number, d: number, chamfer: number) => {
    const hw = w / 2;
    const hd = d / 2;
    const c = Math.min(chamfer, hw * 0.4, hd * 0.4);
    const shape = new THREE.Shape();
    shape.moveTo(-hw + c, -hd);
    shape.lineTo(hw - c, -hd);
    shape.lineTo(hw, -hd + c);
    shape.lineTo(hw, hd - c);
    shape.lineTo(hw - c, hd);
    shape.lineTo(-hw + c, hd);
    shape.lineTo(-hw, hd - c);
    shape.lineTo(-hw, -hd + c);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);

    // Normalize UVs [0..1] cleanly across width & height so bulkhead panels & "91" never smear
    const posAttr = g.attributes.position as THREE.BufferAttribute;
    const uvAttr = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const pz = posAttr.getZ(i);
      const u = THREE.MathUtils.clamp((px + hw) / w, 0, 1);
      const v =
        py > 0.01 && py < h - 0.01
          ? THREE.MathUtils.clamp(py / h, 0, 1)
          : THREE.MathUtils.clamp((pz + hd) / d, 0, 1);
      uvAttr.setXY(i, u, v);
    }
    uvAttr.needsUpdate = true;

    return track(g);
  };

  // Lower Armored Deckhouse (chamfered corners, weathered "91" bulkhead walls, catwalk gallery)
  const islandBase = new THREE.Mesh(buildChamferBox(42, 7.2, 8.8, 1.6), islandBulkheadMat);
  islandBase.castShadow = true;
  islandBase.receiveShadow = true;
  islandGroup.add(islandBase);

  // Vulture's Row Observation Balcony + Safety Handrails wrapping deck side of island
  const balconyDeck = new THREE.Mesh(track(new THREE.BoxGeometry(36, 0.24, 2.0)), darkSteelMat);
  balconyDeck.position.set(1, 7.2, 4.9);
  islandGroup.add(balconyDeck);
  const railBarGeo = track(new THREE.BoxGeometry(35.8, 0.07, 0.07));
  for (const ry of [7.65, 8.1]) {
    const rail = new THREE.Mesh(railBarGeo, hullMat);
    rail.position.set(1, ry, 5.85);
    islandGroup.add(rail);
  }
  const stanchionGeo = track(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6));
  for (let rx = -16; rx <= 18; rx += 3.4) {
    const st = new THREE.Mesh(stanchionGeo, hullMat);
    st.position.set(rx, 7.72, 5.85);
    islandGroup.add(st);
  }

  // Stepped Mid Superstructure & Navigation Bridge Tier
  const islandMid = new THREE.Mesh(buildChamferBox(30, 5.0, 7.2, 1.4), islandBulkheadMat);
  islandMid.position.set(1.5, 7.2, 0);
  islandMid.castShadow = true;
  islandGroup.add(islandMid);

  // Smoked-Glass Flag & Navigation Bridge Windows with vertical steel mullions
  const navGlass = new THREE.Mesh(track(new THREE.BoxGeometry(17.5, 1.35, 7.55)), bridgeGlassMat);
  navGlass.position.set(4.5, 10.6, 0.2);
  islandGroup.add(navGlass);
  const mullionGeo = track(new THREE.BoxGeometry(0.24, 1.42, 7.7));
  for (let mx = -3.2; mx <= 12.2; mx += 2.2) {
    const mul = new THREE.Mesh(mullionGeo, darkSteelMat);
    mul.position.set(mx, 10.6, 0.2);
    islandGroup.add(mul);
  }

  // Cantilevered PriFly Air-Boss Observation Cabin with angled outward-sloping glare windows
  const priFlyGroup = new THREE.Group();
  priFlyGroup.position.set(10.5, 9.8, 4.35);
  islandGroup.add(priFlyGroup);

  const priFlyBase = new THREE.Mesh(buildChamferBox(11.5, 1.15, 4.2, 0.8), darkSteelMat);
  priFlyGroup.add(priFlyBase);
  const priFlyRoof = new THREE.Mesh(buildChamferBox(12.2, 0.45, 4.7, 0.9), hullMat);
  priFlyRoof.position.set(0, 2.55, 0.2);
  priFlyGroup.add(priFlyRoof);
  const priFlyGlass = new THREE.Mesh(track(new THREE.BoxGeometry(11.0, 1.48, 3.85)), bridgeGlassMat);
  priFlyGlass.position.set(0, 1.85, 0.15);
  priFlyGlass.rotation.x = 0.16; // Characteristic forward-tilted glare-reduction glass!
  priFlyGroup.add(priFlyGlass);
  for (let px = -4.6; px <= 4.6; px += 1.84) {
    const pmul = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 1.56, 4.0)), darkSteelMat);
    pmul.position.set(px, 1.85, 0.15);
    pmul.rotation.x = 0.16;
    priFlyGroup.add(pmul);
  }
  for (const sx of [-4.2, 0, 4.2]) {
    const bracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 2.6, 0.35)), darkSteelMat);
    bracket.position.set(sx, -1.0, -0.5);
    bracket.rotation.x = -0.52;
    priFlyGroup.add(bracket);
  }

  // Upper Phased-Array Radar Deckhouse + Octagonal SPY Radar Faces + Twin SATCOM Radomes
  const upperHouse = new THREE.Mesh(buildChamferBox(19, 4.3, 6.0, 1.3), hullMat);
  upperHouse.position.set(-1.5, 12.2, 0);
  upperHouse.castShadow = true;
  islandGroup.add(upperHouse);

  const spyFaceGeo = track(new THREE.CylinderGeometry(1.55, 1.55, 0.28, 8));
  spyFaceGeo.rotateX(Math.PI / 2);
  const spyFrameGeo = track(new THREE.CylinderGeometry(1.72, 1.72, 0.18, 8));
  spyFrameGeo.rotateX(Math.PI / 2);
  for (const [fx, fz, rotY] of [
    [4.5, 3.05, 0],
    [-4.5, 3.05, 0],
    [8.05, 0, Math.PI / 2],
  ] as const) {
    const frame = new THREE.Mesh(spyFrameGeo, hullMat);
    frame.position.set(fx, 14.3, fz);
    frame.rotation.y = rotY;
    islandGroup.add(frame);

    const panel = new THREE.Mesh(spyFaceGeo, darkSteelMat);
    panel.position.set(fx, 14.3, fz + (rotY === 0 ? 0.08 : 0));
    panel.rotation.y = rotY;
    islandGroup.add(panel);
  }

  // White Spherical SATCOM Radomes on Pedestals
  const satPedestalGeo = track(new THREE.CylinderGeometry(0.65, 0.85, 1.6, 10));
  const satDomeGeo = track(new THREE.SphereGeometry(1.15, 16, 12));
  for (const [rx, rz] of [
    [5.2, -1.4],
    [-9.2, 1.4],
  ] as const) {
    const ped = new THREE.Mesh(satPedestalGeo, hullMat);
    ped.position.set(rx, 17.2, rz);
    islandGroup.add(ped);
    const dome = new THREE.Mesh(satDomeGeo, radomeWhiteMat);
    dome.position.set(rx, 18.6, rz);
    islandGroup.add(dome);
  }

  // Tapered Lattice Mast Tower, Yardarms, Curved Parabolic Air-Search Radar Dish & Top Radome
  const mastLower = new THREE.Mesh(track(new THREE.CylinderGeometry(1.15, 1.85, 8.2, 8)), hullMat);
  mastLower.position.set(-3.2, 20.5, 0);
  islandGroup.add(mastLower);

  const mastUpper = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.95, 6.2, 8)), darkSteelMat);
  mastUpper.position.set(-3.2, 27.2, 0);
  islandGroup.add(mastUpper);

  const mastDeck = new THREE.Mesh(buildChamferBox(4.4, 0.35, 3.8, 0.6), darkSteelMat);
  mastDeck.position.set(-3.2, 24.4, 0);
  islandGroup.add(mastDeck);

  const radarCrossbar = new THREE.Mesh(track(new THREE.BoxGeometry(0.65, 0.5, 10.2)), darkSteelMat);
  radarCrossbar.position.set(-3.2, 24.9, 0);
  islandGroup.add(radarCrossbar);

  // Whip Communications Antennas along mast & island edges
  const whipGeo = track(new THREE.CylinderGeometry(0.03, 0.07, 6.5, 6));
  for (const [wx, wy, wz, tilt] of [
    [-3.2, 27.4, -4.6, 0.08],
    [-3.2, 27.4, 4.6, -0.08],
    [-11.0, 18.8, 2.2, 0.14],
    [13.5, 13.8, -2.5, -0.12],
  ] as const) {
    const whip = new THREE.Mesh(whipGeo, darkSteelMat);
    whip.position.set(wx, wy, wz);
    whip.rotation.x = tilt;
    islandGroup.add(whip);
  }

  // Curved Rotating Parabolic Air-Search Radar Assembly (`radarDish`)
  const radarDish = new THREE.Group();
  radarDish.position.set(-3.2, 30.4, 0);
  const dishPedestal = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.42, 0.65, 10)), darkSteelMat);
  radarDish.add(dishPedestal);
  const dishWing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(2.6, 2.6, 0.72, 16, 1, true, -0.65, 1.3)),
    radomeWhiteMat
  );
  dishWing.rotation.z = Math.PI / 2;
  dishWing.rotation.y = Math.PI / 2;
  dishWing.position.set(0, 0.55, 0.85);
  radarDish.add(dishWing);
  const dishBoom = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, 0.14, 0.24)), darkSteelMat);
  dishBoom.position.set(0, 0.55, 0);
  radarDish.add(dishBoom);
  islandGroup.add(radarDish);

  const mastBeacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.24, 8, 8)), redBeaconMat);
  mastBeacon.position.set(-3.2, 31.35, 0);
  islandGroup.add(mastBeacon);

  // Subtle Dark Steel Deck Floodlight Housings with small lamp lenses (no giant yellow bars!)
  const floodHousing = new THREE.Mesh(track(new THREE.BoxGeometry(12.5, 0.34, 0.45)), darkSteelMat);
  floodHousing.position.set(1.5, 7.55, 4.95);
  islandGroup.add(floodHousing);
  const floodLampGeo = track(new THREE.BoxGeometry(0.45, 0.16, 0.12));
  for (let lx = -4.5; lx <= 7.5; lx += 3.0) {
    const lamp = new THREE.Mesh(floodLampGeo, warmFloodMat);
    lamp.position.set(lx, 7.5, 5.18);
    islandGroup.add(lamp);
  }

  const edgeLightCount = 28;
  const beaconGeo = track(new THREE.BoxGeometry(0.32, 0.2, 0.32));
  const edgeLights = new THREE.InstancedMesh(beaconGeo, warmFloodMat, edgeLightCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < edgeLightCount / 2; i++) {
    const lx = -36 + i * 12.2;
    dummy.position.set(lx, 0.72, -18.5);
    dummy.updateMatrix();
    edgeLights.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(lx, 0.72, 18.5);
    dummy.updateMatrix();
    edgeLights.setMatrixAt(i * 2 + 1, dummy.matrix);
  }
  edgeLights.instanceMatrix.needsUpdate = true;
  carrierGroup.add(edgeLights);

  // Centerline Catapult Launch Guide Lights
  const strobeCount = 12;
  const runwayStrobes = new THREE.InstancedMesh(
    track(new THREE.SphereGeometry(0.15, 6, 6)),
    track(new THREE.MeshBasicMaterial({ color: 0xffffff })),
    strobeCount
  );
  const strobeBaseColor = new THREE.Color();
  for (let i = 0; i < strobeCount; i++) {
    dummy.position.set(-14 + i * 15, 0.69, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    runwayStrobes.setMatrixAt(i, dummy.matrix);
    runwayStrobes.setColorAt(i, strobeBaseColor.setHex(0xfbbf24));
  }
  runwayStrobes.instanceMatrix.needsUpdate = true;
  if (runwayStrobes.instanceColor) runwayStrobes.instanceColor.needsUpdate = true;
  carrierGroup.add(runwayStrobes);

  // --- 5. Naval Strike-Group Escort Warships (tapered destroyer silhouettes + Aegis superstructure) ---
  const escortMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b4959, roughness: 0.62, metalness: 0.34 })
  );
  const shipHullShape = new THREE.Shape();
  shipHullShape.moveTo(-18, -2.5);
  shipHullShape.lineTo(10, -2.6);
  shipHullShape.lineTo(20, 0);
  shipHullShape.lineTo(10, 2.6);
  shipHullShape.lineTo(-18, 2.5);
  shipHullShape.closePath();
  const shipHullGeo = track(
    new THREE.ExtrudeGeometry(shipHullShape, { depth: 2.2, bevelEnabled: false })
  );
  shipHullGeo.rotateX(Math.PI / 2);

  const buildEscortShip = (sx: number, sz: number, scale: number) => {
    const ship = new THREE.Group();
    const sHull = new THREE.Mesh(shipHullGeo, escortMat);
    sHull.position.y = 1.8;
    ship.add(sHull);

    const sBridge = new THREE.Mesh(track(new THREE.BoxGeometry(9.5, 3.2, 3.6)), escortMat);
    sBridge.position.set(2.5, 3.2, 0);
    ship.add(sBridge);

    const sGlass = new THREE.Mesh(track(new THREE.BoxGeometry(1.2, 0.7, 3.7)), bridgeGlassMat);
    sGlass.position.set(5.4, 4.1, 0);
    ship.add(sGlass);

    const sMast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.48, 6.2, 6)), darkSteelMat);
    sMast.position.set(2.2, 7.6, 0);
    ship.add(sMast);

    const sDome = new THREE.Mesh(track(new THREE.SphereGeometry(0.75, 10, 8)), radomeWhiteMat);
    sDome.position.set(-1.0, 5.2, 0);
    ship.add(sDome);

    ship.position.set(sx, 0, sz);
    ship.scale.setScalar(scale);
    return ship;
  };

  const fleetGroup = new THREE.Group();
  fleetGroup.add(buildEscortShip(295, 118, 1.15));
  fleetGroup.add(buildEscortShip(385, 205, 1.0));
  fleetGroup.add(buildEscortShip(250, -145, 0.95));
  scene.add(fleetGroup);

  // --- 6. Distant 3-Jet Fighter Formation on Sunset Horizon ---
  const escortJetsGroup = new THREE.Group();
  const wingSilhouetteGeo = track(new THREE.ConeGeometry(1.8, 4.4, 3));
  wingSilhouetteGeo.rotateZ(-Math.PI / 2);
  wingSilhouetteGeo.scale(1, 0.16, 1.35);
  const silhouetteMat = track(
    new THREE.MeshBasicMaterial({ color: 0x334155 })
  );
  const contrailMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  const contrailGeo = track(new THREE.CylinderGeometry(0.06, 0.18, 22, 6));
  contrailGeo.rotateZ(Math.PI / 2);

  for (const [ex, ey, ez] of [
    [280, 42, 118],
    [294, 46, 130],
    [308, 50, 142],
  ] as const) {
    const jMesh = new THREE.Mesh(wingSilhouetteGeo, silhouetteMat);
    jMesh.position.set(ex, ey, ez);
    jMesh.rotation.z = 0.24;
    jMesh.rotation.x = 0.28;
    escortJetsGroup.add(jMesh);

    const trail = new THREE.Mesh(contrailGeo, contrailMat);
    trail.position.set(ex - 12, ey - 2.8, ez);
    trail.rotation.z = 0.24;
    escortJetsGroup.add(trail);
  }
  scene.add(escortJetsGroup);

  // --- 7. Volumetric Golden-Rim Dusk Cumulus Clouds (1 InstancedMesh Draw Call) ---
  const cloudCount = 120;
  const clouds: CloudInstance[] = [];
  const clusterTotal = 24;
  for (let c = 0; c < clusterTotal; c++) {
    const cx = -40 + (c / clusterTotal) * 520 + (Math.random() - 0.5) * 22;
    const isHighDeck = c % 3 === 0;
    const cy = isHighDeck ? 72 + Math.random() * 24 : 36 + Math.random() * 18;
    const cz = (Math.random() > 0.5 ? 1 : -1) * (25 + Math.random() * 180);
    const speedMul = isHighDeck ? 0.65 : 0.95;

    for (let p = 0; p < 5; p++) {
      const offsetAngle = (p / 5) * Math.PI * 2;
      const dist = p === 0 ? 0 : 7 + Math.random() * 6;
      const cl: CloudInstance = {
        x: cx + Math.cos(offsetAngle) * dist * 1.4,
        y: cy + (p === 0 ? 1.5 : (Math.random() - 0.4) * 2.2),
        z: cz + Math.sin(offsetAngle) * dist,
        size: (p === 0 ? 34 : 24) + Math.random() * 12,
        speedMul,
      };
      clouds.push(cl);
    }
  }

  const cloudQuadGeo = track(new THREE.PlaneGeometry(1, 1));
  const cloudOffsets = new Float32Array(cloudCount * 3);
  const cloudSizes = new Float32Array(cloudCount);
  const cloudSeeds = new Float32Array(cloudCount);
  for (let i = 0; i < cloudCount; i++) {
    cloudOffsets[i * 3] = clouds[i].x;
    cloudOffsets[i * 3 + 1] = clouds[i].y;
    cloudOffsets[i * 3 + 2] = clouds[i].z;
    cloudSizes[i] = clouds[i].size;
    cloudSeeds[i] = Math.random();
  }
  const cloudOffsetAttr = new THREE.InstancedBufferAttribute(cloudOffsets, 3);
  cloudOffsetAttr.setUsage(THREE.DynamicDrawUsage);
  cloudQuadGeo.setAttribute('aOffset', cloudOffsetAttr);
  cloudQuadGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(cloudSizes, 1));
  cloudQuadGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(cloudSeeds, 1));

  const cloudUniforms = {
    uCloudTint: { value: new THREE.Color(0xffffff) },
    uSunsetRim: { value: new THREE.Color(0xffffff) },
    uSpaceFade: { value: 1.0 },
  };

  const cloudMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: cloudUniforms,
      vertexShader: `
        attribute vec3 aOffset;
        attribute float aSize;
        attribute float aSeed;
        varying vec2 vUv;
        varying float vSeed;
        varying float vDist;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          vec4 mvCenter = viewMatrix * vec4(aOffset, 1.0);
          vDist = -mvCenter.z;
          float wSize = aSize * 0.85;
          mvCenter.xy += position.xy * wSize;
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: `
        uniform vec3 uCloudTint;
        uniform vec3 uSunsetRim;
        uniform float uSpaceFade;
        varying vec2 vUv;
        varying float vSeed;
        varying float vDist;
        void main() {
          vec2 uv = vUv - 0.5;
          vec2 cuv = vec2(uv.x, uv.y * 1.35);
          float a = vSeed * 6.2831;
          float n1 = sin(cuv.x * 7.5 + a) * cos(cuv.y * 7.5 - a * 0.7);
          float n2 = sin(cuv.x * 15.0 - a * 1.3) * cos(cuv.y * 14.0 + a) * 0.45;
          float d = length(cuv) + (n1 + n2) * 0.085;
          float alpha = smoothstep(0.5, 0.14, d);
          float nearFade = smoothstep(14.0, 42.0, vDist);
          float distFade = smoothstep(560.0, 140.0, vDist);
          alpha *= 0.78 * nearFade * distFade * uSpaceFade;
          if (alpha < 0.005) discard;
          // Sunlit bright snowy top with clean sky-blue shaded underside
          float sunShade = smoothstep(0.35, -0.35, uv.y);
          vec3 col = mix(vec3(0.70, 0.82, 0.94), uSunsetRim, sunShade);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );

  const cloudMesh = new THREE.InstancedMesh(cloudQuadGeo, cloudMat, cloudCount);
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = 2;
  scene.add(cloudMesh);

  // Sky Progression: Bright Daylight Blue -> High-Altitude Cobalt -> Outer Space
  const zenDay = new THREE.Color(0x0c4ba3);
  const zenStrat = new THREE.Color(0x092049);
  const zenHigh = new THREE.Color(0x030816);

  const midDay = new THREE.Color(0x3a91eb);
  const midStrat = new THREE.Color(0x1f4f8e);
  const midHigh = new THREE.Color(0x0d2140);

  const horDay = new THREE.Color(0xa6d8fc);
  const horStrat = new THREE.Color(0x6fa8dc);
  const horHigh = new THREE.Color(0x38bdf8);
  const horCrash = new THREE.Color(0xef4444);

  const curZen = new THREE.Color();
  const curMid = new THREE.Color();
  const curHor = new THREE.Color();
  let spaceBlend = 0;
  let wasOrbitFading = false;
  let seaScroll = 0;

  return {
    update: ({ dt, time, planePos, speedX, multiplier, phase, crashFlash }) => {
      seaScroll += speedX * dt * 0.45;
      skyDome.position.set(planePos.x, planePos.y * 0.28, 0);
      stars.position.set(planePos.x, planePos.y, 0);
      oceanMesh.position.set(planePos.x, 0.0, 0);
      mountainRing.position.set(planePos.x, 0.0, 0);
      fleetGroup.position.set(planePos.x * 0.85, 0, 0);
      escortJetsGroup.position.set(planePos.x * 0.9, 0, 0);

      radarDish.rotation.y = time * 1.8;

      for (let i = 0; i < strobeCount; i++) {
        const wave = Math.sin(time * 10.0 - i * 0.85);
        if (phase === 'BETTING' && wave > 0.55) {
          strobeBaseColor.setHex(0xfef08a);
        } else {
          strobeBaseColor.setHex(0xd97706);
        }
        runwayStrobes.setColorAt(i, strobeBaseColor);
      }
      if (runwayStrobes.instanceColor) runwayStrobes.instanceColor.needsUpdate = true;

      if (speedX > 0.01) {
        carrierGroup.position.x -= speedX * dt;
      }

      const cloudLeftBound = planePos.x - 130;
      const cloudSpan = 520;
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        c.x -= speedX * dt * 0.42 * c.speedMul + dt * 2.2;
        if (c.x < cloudLeftBound) {
          c.x += cloudSpan;
        }
        cloudOffsets[i * 3] = c.x;
        cloudOffsets[i * 3 + 1] = c.y;
        cloudOffsets[i * 3 + 2] = c.z;
      }
      cloudOffsetAttr.needsUpdate = true;

      const midBlend = THREE.MathUtils.clamp((multiplier - 2.0) / 4.5, 0, 1);
      const highBlend = THREE.MathUtils.clamp((multiplier - 6.5) / 8.0, 0, 1);
      spaceBlend = THREE.MathUtils.smoothstep(planePos.y, 92, 215);

      const orbitBlend = THREE.MathUtils.smoothstep(planePos.y, 46, 110);
      const groundAlpha = 1 - orbitBlend;
      const showSurface = groundAlpha > 0.01;
      const isOrbitFading = orbitBlend > 0.005;

      oceanMesh.visible = showSurface;
      mountainRing.visible = showSurface;
      fleetGroup.visible = showSurface;
      escortJetsGroup.visible = showSurface;
      carrierGroup.visible = showSurface && carrierGroup.position.x > -720;

      if (isOrbitFading !== wasOrbitFading) {
        wasOrbitFading = isOrbitFading;
        oceanMat.transparent = isOrbitFading;
        oceanMat.depthWrite = !isOrbitFading;
        oceanMat.needsUpdate = true;

        mountainMat.transparent = isOrbitFading;
        mountainMat.depthWrite = !isOrbitFading;
        mountainMat.needsUpdate = true;
      }
      oceanUniforms.uGroundAlpha.value = groundAlpha;
      oceanUniforms.uTime.value = time;
      oceanUniforms.uScrollX.value = seaScroll;
      mountainUniforms.uGroundAlpha.value = groundAlpha;

      earthGroup.visible = orbitBlend > 0.01;
      if (earthGroup.visible) {
        earthGroup.position.set(planePos.x, -EARTH_RADIUS - EARTH_SURFACE_DROP, 0);
        earthSphereMat.opacity = orbitBlend;
        earthCloudMat.opacity = orbitBlend * 0.85;
        earthAtmoMat.uniforms.uOrbitBlend.value = orbitBlend;
        const spin = (speedX * dt) / EARTH_RADIUS;
        earthSphere.rotation.z += spin;
        earthCloudSphere.rotation.z += spin * 1.12;
        earthCloudSphere.rotation.y += dt * 0.004;
      }

      curZen.copy(zenDay).lerp(zenStrat, midBlend).lerp(zenHigh, highBlend);
      curMid.copy(midDay).lerp(midStrat, midBlend).lerp(midHigh, highBlend);
      curHor.copy(horDay).lerp(horStrat, midBlend).lerp(horHigh, highBlend);

      if (crashFlash > 0.01) {
        curHor.lerp(horCrash, Math.min(1, crashFlash * 0.85));
      }

      skyUniforms.uZenithColor.value.copy(curZen);
      skyUniforms.uMidColor.value.copy(curMid);
      skyUniforms.uHorizonColor.value.copy(curHor);
      skyUniforms.uSpaceBlend.value = spaceBlend;

      oceanUniforms.uHorizonColor.value.copy(curHor);
      oceanUniforms.uSkyColor.value.copy(curMid);
      mountainUniforms.uHorizonColor.value.copy(curHor);
      mountainUniforms.uSkyColor.value.copy(curMid);

      starMat.opacity = Math.min(0.98, Math.max(0, (planePos.y - 68) / 130) * 0.98);
      starMat.size = 3.2 + spaceBlend * 1.4;
      cloudUniforms.uCloudTint.value.setHex(0xffffff);
      cloudUniforms.uSunsetRim.value.setHex(0xffffff).lerp(curHor, 0.1);
      cloudUniforms.uSpaceFade.value = 1 - spaceBlend * 0.35;
    },
    resetRunway: () => {
      spaceBlend = 0;
      wasOrbitFading = false;
      seaScroll = 0;
      earthGroup.visible = false;
      earthSphereMat.opacity = 0;
      earthCloudMat.opacity = 0;
      earthAtmoMat.uniforms.uOrbitBlend.value = 0;
      oceanMesh.visible = true;
      mountainRing.visible = true;
      fleetGroup.visible = true;
      escortJetsGroup.visible = true;
      carrierGroup.visible = true;
      oceanMat.transparent = false;
      oceanMat.depthWrite = true;
      oceanUniforms.uGroundAlpha.value = 1.0;
      mountainUniforms.uGroundAlpha.value = 1.0;
      mountainMat.transparent = false;
      mountainMat.depthWrite = true;
      carrierGroup.position.set(0, 0, 0);
    },
    getHorizonColor: () => curHor,
    getSpaceBlend: () => spaceBlend,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
