import * as THREE from 'three';

interface SmokeFireParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  buoyancy: number;
  life: number;
  maxLife: number;
  startSize: number;
  endSize: number;
  kind: 'fire' | 'smoke' | 'vapor';
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startScale: number;
  color: THREE.Color;
}

interface DebrisPiece {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  life: number;
  maxLife: number;
  smokeAcc: number;
}

interface SpeedStreak {
  x: number;
  y: number;
  z: number;
  len: number;
  speedMul: number;
}

export interface EffectsSystem {
  spawnExplosion: (pos: THREE.Vector3, forwardSpeed?: number) => void;
  emitExhaust: (pos: THREE.Vector3, speedX: number, multiplier: number) => void;
  pushTrailPoint: (nozzle: THREE.Vector3, portTip: THREE.Vector3, stbdTip: THREE.Vector3) => void;
  clearTrails: () => void;
  resetAll: () => void;
  update: (
    dt: number,
    speedX: number,
    multiplier: number,
    planePos: THREE.Vector3,
    camera?: THREE.Camera,
    planePitch?: number,
    planeYaw?: number,
    isFlying?: boolean
  ) => void;
  dispose: () => void;
}

const MAX_SMOKE_FIRE = 220;
const MAX_SPARKS = 220;
const MAX_DEBRIS = 36;
const TRAIL_SEGMENTS = 56;
const SPEED_STREAK_COUNT = 38;

export function createEffectsSystem(scene: THREE.Scene): EffectsSystem {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- 1. Pyroclastic Volumetric Fireball & Dark Soot Smoke Cloud (Instanced Quads + FBM Shader) ---
  const sfPositions = new Float32Array(MAX_SMOKE_FIRE * 3);
  const sfColors = new Float32Array(MAX_SMOKE_FIRE * 3);
  const sfSizes = new Float32Array(MAX_SMOKE_FIRE);
  const sfAlphas = new Float32Array(MAX_SMOKE_FIRE);
  const sfSeeds = new Float32Array(MAX_SMOKE_FIRE);
  const sfHeats = new Float32Array(MAX_SMOKE_FIRE);

  const sfOffsetAttr = new THREE.InstancedBufferAttribute(sfPositions, 3);
  sfOffsetAttr.setUsage(THREE.DynamicDrawUsage);
  const sfColorAttr = new THREE.InstancedBufferAttribute(sfColors, 3);
  sfColorAttr.setUsage(THREE.DynamicDrawUsage);
  const sfSizeAttr = new THREE.InstancedBufferAttribute(sfSizes, 1);
  sfSizeAttr.setUsage(THREE.DynamicDrawUsage);
  const sfAlphaAttr = new THREE.InstancedBufferAttribute(sfAlphas, 1);
  sfAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  const sfHeatAttr = new THREE.InstancedBufferAttribute(sfHeats, 1);
  sfHeatAttr.setUsage(THREE.DynamicDrawUsage);

  const sfGeo = track(new THREE.PlaneGeometry(1, 1));
  sfGeo.setAttribute('aOffset', sfOffsetAttr);
  sfGeo.setAttribute('aColor', sfColorAttr);
  sfGeo.setAttribute('aSize', sfSizeAttr);
  sfGeo.setAttribute('aAlpha', sfAlphaAttr);
  sfGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sfSeeds, 1));
  sfGeo.setAttribute('aHeat', sfHeatAttr);

  const sfMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: `
        attribute vec3 aOffset;
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aSeed;
        attribute float aHeat;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;
        varying float vHeat;
        varying float vDist;
        void main() {
          vUv = uv;
          vColor = aColor;
          vAlpha = aAlpha;
          vSeed = aSeed;
          vHeat = aHeat;
          if (aAlpha <= 0.004 || aSize <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vDist = 0.0;
            return;
          }
          vec4 mvCenter = viewMatrix * vec4(aOffset, 1.0);
          vDist = -mvCenter.z;
          mvCenter.xy += position.xy * (aSize * 0.78);
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;
        varying float vHeat;
        varying float vDist;
        void main() {
          if (vAlpha <= 0.004 || vDist <= 0.4) discard;
          vec2 uv = vUv - 0.5;
          float angle = vSeed * 6.2831 + (1.0 - vHeat) * (vSeed - 0.5) * 1.3;
          float ca = cos(angle);
          float sa = sin(angle);
          vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);

          // Multi-octave cellular pyroclastic billow turbulence
          float f1 = sin(ruv.x * 8.5 + vSeed * 12.0) * cos(ruv.y * 8.5 - vSeed * 9.0);
          float f2 = sin(ruv.x * 19.0 - ruv.y * 15.0 + vSeed * 21.0) * 0.45;
          float fbm = f1 * 0.65 + f2 * 0.35;
          float d = length(uv) + fbm * 0.095;
          float mask = smoothstep(0.5, 0.14, d);
          float nearFade = smoothstep(1.2, 3.8, vDist);
          float alpha = mask * vAlpha * nearFade;
          if (alpha <= 0.004) discard;

          // Volumetric top daylight shading on smoke plumes
          float shade = smoothstep(0.45, -0.35, uv.y);
          vec3 col = vColor * (0.72 + 0.38 * shade + fbm * 0.12);

          // Blackbody plasma glow inside dark soot fissures for pyroclastic fireball look
          if (vHeat > 0.02) {
            float cell = clamp(vHeat * (1.28 - d * 1.7 + fbm * 0.55), 0.0, 1.0);
            vec3 coreHot = mix(vec3(0.95, 0.24, 0.02), vec3(1.0, 0.72, 0.18), smoothstep(0.15, 0.65, cell));
            coreHot = mix(coreHot, vec3(1.0, 0.97, 0.86), smoothstep(0.65, 0.96, cell));
            col = mix(col, coreHot * 1.35, smoothstep(0.08, 0.58, cell));
          }
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );

  const smokeFirePoints = new THREE.InstancedMesh(sfGeo, sfMat, MAX_SMOKE_FIRE);
  smokeFirePoints.frustumCulled = false;
  smokeFirePoints.renderOrder = 4;
  scene.add(smokeFirePoints);

  const sfPool: SmokeFireParticle[] = Array.from({ length: MAX_SMOKE_FIRE }, (_, idx) => {
    sfSeeds[idx] = Math.random();
    return {
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      drag: 2.2,
      buoyancy: 2.5,
      life: 0,
      maxLife: 1,
      startSize: 2,
      endSize: 6,
      kind: 'smoke',
    };
  });
  let sfCursor = 0;

  const allocSmokeFire = (): SmokeFireParticle => {
    const p = sfPool[sfCursor];
    sfCursor = (sfCursor + 1) % MAX_SMOKE_FIRE;
    p.active = true;
    p.life = 0;
    return p;
  };

  // --- 2. High-Speed Incandescent Sparks & Exhaust Embers (Additive InstancedMesh) ---
  const sparkGeo = track(new THREE.OctahedronGeometry(0.22, 0));
  const sparkMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.frustumCulled = false;
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(sparkMesh);

  const sparkPool: SparkParticle[] = Array.from({ length: MAX_SPARKS }, () => ({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 1,
    startScale: 1,
    color: new THREE.Color(0xffffff),
  }));
  let sparkCursor = 0;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  for (let i = 0; i < MAX_SPARKS; i++) {
    dummy.position.set(0, -999, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    sparkMesh.setMatrixAt(i, dummy.matrix);
    sparkMesh.setColorAt(i, tmpColor.setHex(0xffffff));
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

  const allocSpark = (): SparkParticle => {
    const p = sparkPool[sparkCursor];
    sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    p.active = true;
    p.life = 0;
    return p;
  };

  // --- 3. Tumbling Metallic Aircraft Debris Shards (InstancedMesh) ---
  const debrisGeo = track(new THREE.BoxGeometry(0.65, 0.08, 0.42));
  const debrisMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x28303b,
      emissive: 0x3a1204,
      emissiveIntensity: 0.7,
      metalness: 0.78,
      roughness: 0.38,
    })
  );
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  debrisMesh.frustumCulled = false;
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(debrisMesh);

  const debrisPool: DebrisPiece[] = Array.from({ length: MAX_DEBRIS }, () => ({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    life: 0,
    maxLife: 2,
    smokeAcc: 0,
  }));
  for (let i = 0; i < MAX_DEBRIS; i++) {
    dummy.position.set(0, -999, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    debrisMesh.setMatrixAt(i, dummy.matrix);
  }
  debrisMesh.instanceMatrix.needsUpdate = true;

  // --- 4. Soft Gaussian Detonation Flash Core & Feathered Wilson-Cloud Shockwaves (zero hard edges!) ---
  const flashSphereMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uOpacity: { value: 0.0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          if (d >= 1.0) discard;
          float core = exp(-d * d * 9.5);
          float halo = pow(max(0.0, 1.0 - d), 2.6) * 0.65;
          vec3 col = mix(vec3(1.0, 0.55, 0.12), vec3(1.0, 0.97, 0.88), core);
          float a = (core + halo) * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    })
  );
  const flashSphere = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), flashSphereMat);
  flashSphere.visible = false;
  flashSphere.renderOrder = 6;
  scene.add(flashSphere);

  const shockMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0.0 },
        uColor: { value: new THREE.Color(0xffedd5) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          float ang = atan(p.y, p.x);
          float ripple = sin(ang * 9.0) * 0.015 + cos(ang * 15.0) * 0.008;
          float ring = exp(-pow((r - (0.82 + ripple)) / 0.085, 2.0));
          float a = ring * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    })
  );
  const shockRing = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), shockMat);
  shockRing.visible = false;
  shockRing.renderOrder = 5;
  scene.add(shockRing);

  const outerWaveMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uOpacity: { value: 0.0 },
        uColor: { value: new THREE.Color(0xe2e8f0) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          float ang = atan(p.y, p.x);
          float mist = 0.82 + 0.18 * sin(ang * 12.0);
          float ring = exp(-pow((r - 0.86) / 0.075, 2.0)) * mist;
          float a = ring * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    })
  );
  const outerWave = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), outerWaveMat);
  outerWave.visible = false;
  outerWave.renderOrder = 5;
  scene.add(outerWave);

  const flashLight = new THREE.PointLight(0xf97316, 0, 120, 1.25);
  scene.add(flashLight);

  let blastTime = -1;
  let secondaryTriggered = false;
  let tertiaryTriggered = false;
  const blastOrigin = new THREE.Vector3();
  let blastForwardVel = 0;
  const xAxis = new THREE.Vector3(1, 0, 0);
  const tmpDir = new THREE.Vector3();

  // --- 5. Realistic Tapered Wingtip Condensation Vortex Ribbons ---
  const createWingVortexRibbon = () => {
    const positions = new Float32Array(TRAIL_SEGMENTS * 2 * 3);
    const alphas = new Float32Array(TRAIL_SEGMENTS * 2);
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.setIndex(indices);

    const mat = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.NormalBlending,
        uniforms: {
          uColor: { value: new THREE.Color(0xf1f5f9) },
          uOpacity: { value: 0.0 },
        },
        vertexShader: `
          attribute float aAlpha;
          varying float vAlpha;
          void main() {
            vAlpha = aAlpha;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vAlpha;
          void main() {
            float a = vAlpha * uOpacity;
            if (a <= 0.004) discard;
            gl_FragColor = vec4(uColor, a);
          }
        `,
      })
    );

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 3;
    scene.add(mesh);

    return {
      mesh,
      mat,
      positions,
      alphas,
      points: Array.from({ length: TRAIL_SEGMENTS }, () => new THREE.Vector3()),
    };
  };

  let trailCount = 0;
  const portTrail = createWingVortexRibbon();
  const stbdTrail = createWingVortexRibbon();

  // --- 6. Subtle Pitch-Aligned Aerodynamic Wind Filaments ---
  const streakGeo = track(new THREE.CylinderGeometry(0.006, 0.015, 1, 5));
  streakGeo.rotateZ(Math.PI / 2);
  const streakMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xeaf2fa,
      transparent: true,
      opacity: 0.2,
      blending: THREE.NormalBlending,
      depthWrite: false,
    })
  );
  const streakMesh = new THREE.InstancedMesh(streakGeo, streakMat, SPEED_STREAK_COUNT);
  streakMesh.frustumCulled = false;
  scene.add(streakMesh);

  const streaks: SpeedStreak[] = Array.from({ length: SPEED_STREAK_COUNT }, () => ({
    x: (Math.random() - 0.3) * 90,
    y: 4 + Math.random() * 48,
    z: (Math.random() > 0.5 ? 1 : -1) * (5.5 + Math.random() * 22),
    len: 3.0 + Math.random() * 5.5,
    speedMul: 0.9 + Math.random() * 0.45,
  }));

  // Fireball gradient colors (white-hot -> bright orange -> crimson -> dark soot smoke)
  const cWhiteHot = new THREE.Color(0xfff7cc);
  const cFireOrange = new THREE.Color(0xf97316);
  const cFireRed = new THREE.Color(0xb91c1c);
  const cDarkSmoke = new THREE.Color(0x1f242b);
  const cMidSmoke = new THREE.Color(0x3b424c);
  const cVaporMist = new THREE.Color(0xe6eef6);

  const spawnBurst = (center: THREE.Vector3, forwardVel: number, stage: 0 | 1 | 2) => {
    const fireCount = stage === 0 ? 46 : stage === 1 ? 26 : 18;
    const smokeCount = stage === 0 ? 44 : stage === 1 ? 26 : 18;

    // Pyroclastic Fireball Core Puffs (morphing from white-orange plasma into soot-laced smoke)
    for (let i = 0; i < fireCount; i++) {
      const p = allocSmokeFire();
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (stage === 0 ? 5 : 3.5) + Math.random() * (stage === 0 ? 20 : 12);
      p.x = center.x + (Math.random() - 0.5) * 2.0;
      p.y = center.y + (Math.random() - 0.5) * 1.5;
      p.z = center.z + (Math.random() - 0.5) * 2.0;
      p.vx = Math.sin(phi) * Math.cos(theta) * speed + forwardVel * 0.45;
      p.vy = Math.cos(phi) * speed * 0.85 + 2.6;
      p.vz = Math.sin(phi) * Math.sin(theta) * speed;
      p.drag = 2.6;
      p.buoyancy = 4.6 + Math.random() * 2.8;
      p.maxLife = 0.95 + Math.random() * 0.8;
      p.startSize = stage === 0 ? 3.2 + Math.random() * 2.2 : 2.3 + Math.random() * 1.5;
      p.endSize = (stage === 0 ? 8.2 : 6.2) + Math.random() * 4.8;
      p.kind = 'fire';
    }

    // Thick Rolling Dark Charcoal Soot Mushroom Smoke
    for (let i = 0; i < smokeCount; i++) {
      const p = allocSmokeFire();
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 5 + Math.random() * 21;
      p.x = center.x + (Math.random() - 0.5) * 2.4;
      p.y = center.y + (Math.random() - 0.5) * 1.7;
      p.z = center.z + (Math.random() - 0.5) * 2.4;
      p.vx = Math.sin(phi) * Math.cos(theta) * speed + forwardVel * 0.4;
      p.vy = Math.cos(phi) * speed * 0.78 + 3.0;
      p.vz = Math.sin(phi) * Math.sin(theta) * speed;
      p.drag = 1.9;
      p.buoyancy = 3.8 + Math.random() * 2.6;
      p.maxLife = 2.0 + Math.random() * 1.3;
      p.startSize = 2.8 + Math.random() * 1.8;
      p.endSize = 10.5 + Math.random() * 6.0;
      p.kind = 'smoke';
    }

    // High-speed 3D Ballistic Sparks & Burning Fuel Embers
    const sparkCount = stage === 0 ? 92 : stage === 1 ? 42 : 28;
    for (let i = 0; i < sparkCount; i++) {
      const sp = allocSpark();
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 18 + Math.random() * 48;
      sp.x = center.x + (Math.random() - 0.5) * 1.3;
      sp.y = center.y + (Math.random() - 0.5) * 1.3;
      sp.z = center.z + (Math.random() - 0.5) * 1.3;
      sp.vx = Math.sin(phi) * Math.cos(theta) * speed + forwardVel * 0.5;
      sp.vy = Math.cos(phi) * speed + 4.5;
      sp.vz = Math.sin(phi) * Math.sin(theta) * speed;
      sp.maxLife = 0.5 + Math.random() * 0.75;
      sp.startScale = 0.55 + Math.random() * 1.05;
      sp.color.setHex(i % 3 === 0 ? 0xfffbeb : i % 2 === 0 ? 0xfb923c : 0xfacc15);
    }
  };

  return {
    spawnExplosion: (pos, forwardSpeed = 24) => {
      blastOrigin.copy(pos);
      blastForwardVel = forwardSpeed;
      blastTime = 0;
      secondaryTriggered = false;
      tertiaryTriggered = false;

      flashSphere.position.copy(pos);
      flashSphere.scale.setScalar(12);
      flashSphereMat.uniforms.uOpacity.value = 1.0;
      flashSphere.visible = true;

      shockRing.position.copy(pos);
      shockRing.scale.setScalar(4);
      shockMat.uniforms.uOpacity.value = 0.9;
      shockRing.visible = true;

      outerWave.position.copy(pos);
      outerWave.scale.setScalar(5);
      outerWaveMat.uniforms.uOpacity.value = 0.55;
      outerWave.visible = true;

      flashLight.position.copy(pos);
      flashLight.intensity = 48;

      // Primary fuselage detonation
      spawnBurst(pos, forwardSpeed, 0);

      // Launch 34 tumbling scorched metallic debris fragments
      for (let i = 0; i < 34; i++) {
        const d = debrisPool[i];
        d.active = true;
        d.life = 0;
        d.maxLife = 1.6 + Math.random() * 1.1;
        d.smokeAcc = 0;

        const theta = Math.random() * Math.PI * 2;
        const spread = 8 + Math.random() * 20;
        d.x = pos.x + (Math.random() - 0.5) * 2.2;
        d.y = pos.y + (Math.random() - 0.5) * 1.2;
        d.z = pos.z + (Math.random() - 0.5) * 2.2;
        d.vx = Math.cos(theta) * spread + forwardSpeed * 0.55;
        d.vy = 4 + Math.random() * 16;
        d.vz = Math.sin(theta) * spread;

        d.rx = Math.random() * 6;
        d.ry = Math.random() * 6;
        d.rz = Math.random() * 6;
        d.vrx = (Math.random() - 0.5) * 16;
        d.vry = (Math.random() - 0.5) * 16;
        d.vrz = (Math.random() - 0.5) * 16;

        d.sx = 0.5 + Math.random() * 1.2;
        d.sy = 0.4 + Math.random() * 0.9;
        d.sz = 0.5 + Math.random() * 1.3;
      }
    },

    emitExhaust: (pos, speedX, _multiplier) => {
      // Deck-level catapult steam & heat vapor during runway roll, plus high-altitude contrail vapor
      const isDeckRun = pos.y < 3.6 && speedX > 8 && speedX < 76;
      const isHighVapor = pos.y >= 14 && speedX >= 28;
      if ((!isDeckRun && !isHighVapor) || Math.random() > (isDeckRun ? 0.34 : 0.42)) return;
      const p = allocSmokeFire();
      p.x = pos.x;
      p.y = pos.y + (Math.random() - 0.5) * 0.12;
      p.z = pos.z + (Math.random() - 0.5) * 0.14;
      p.vx = -speedX * 0.35 - 6;
      p.vy = isDeckRun ? 0.35 + Math.random() * 0.65 : (Math.random() - 0.5) * 0.6;
      p.vz = (Math.random() - 0.5) * (isDeckRun ? 1.1 : 0.6);
      p.drag = 3.2;
      p.buoyancy = isDeckRun ? 0.85 : 0.4;
      p.maxLife = isDeckRun ? 0.32 + Math.random() * 0.22 : 0.45 + Math.random() * 0.35;
      p.startSize = isDeckRun ? 0.42 : 0.55;
      p.endSize = isDeckRun ? 1.55 : 1.75;
      p.kind = 'vapor';
    },

    pushTrailPoint: (_nozzle, portTip, stbdTip) => {
      for (let i = TRAIL_SEGMENTS - 1; i > 0; i--) {
        portTrail.points[i].copy(portTrail.points[i - 1]);
        stbdTrail.points[i].copy(stbdTrail.points[i - 1]);
      }
      portTrail.points[0].copy(portTip);
      stbdTrail.points[0].copy(stbdTip);
      if (trailCount < TRAIL_SEGMENTS) {
        for (let i = trailCount; i < TRAIL_SEGMENTS; i++) {
          portTrail.points[i].copy(portTip);
          stbdTrail.points[i].copy(stbdTip);
        }
        trailCount++;
      }
    },

    clearTrails: () => {
      trailCount = 0;
      portTrail.mesh.visible = false;
      stbdTrail.mesh.visible = false;
    },

    resetAll: () => {
      trailCount = 0;
      portTrail.mesh.visible = false;
      stbdTrail.mesh.visible = false;

      blastTime = -1;
      secondaryTriggered = false;
      tertiaryTriggered = false;
      flashSphere.visible = false;
      shockRing.visible = false;
      outerWave.visible = false;
      flashLight.intensity = 0;

      for (let i = 0; i < MAX_SMOKE_FIRE; i++) {
        sfPool[i].active = false;
        sfAlphas[i] = 0;
        sfSizes[i] = 0;
        sfHeats[i] = 0;
      }
      sfOffsetAttr.needsUpdate = true;
      sfAlphaAttr.needsUpdate = true;
      sfSizeAttr.needsUpdate = true;
      sfHeatAttr.needsUpdate = true;

      for (let i = 0; i < MAX_SPARKS; i++) {
        if (sparkPool[i].active) {
          sparkPool[i].active = false;
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          sparkMesh.setMatrixAt(i, dummy.matrix);
        }
      }
      sparkMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < MAX_DEBRIS; i++) {
        if (debrisPool[i].active) {
          debrisPool[i].active = false;
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          debrisMesh.setMatrixAt(i, dummy.matrix);
        }
      }
      debrisMesh.instanceMatrix.needsUpdate = true;
    },

    update: (
      dt,
      speedX,
      _multiplier,
      planePos,
      camera,
      planePitch = 0,
      planeYaw = 0,
      isFlying = true
    ) => {
      // 1. Update Volumetric Fire, Smoke & High-Altitude Vapor Puffs
      for (let i = 0; i < MAX_SMOKE_FIRE; i++) {
        const p = sfPool[i];
        if (!p.active) {
          sfAlphas[i] = 0;
          sfSizes[i] = 0;
          continue;
        }
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          sfAlphas[i] = 0;
          sfSizes[i] = 0;
          continue;
        }

        const t = p.life / p.maxLife;
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp + p.buoyancy * dt;
        p.vz *= damp;

        p.x += (p.vx - speedX * 0.35) * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        sfPositions[i * 3] = p.x;
        sfPositions[i * 3 + 1] = p.y;
        sfPositions[i * 3 + 2] = p.z;

        const easeOut = 1 - Math.pow(1 - t, 2.2);
        sfSizes[i] = THREE.MathUtils.lerp(p.startSize, p.endSize, easeOut);

        if (p.kind === 'fire') {
          if (t < 0.16) {
            tmpColor.copy(cWhiteHot).lerp(cFireOrange, t / 0.16);
          } else if (t < 0.45) {
            tmpColor.copy(cFireOrange).lerp(cFireRed, (t - 0.16) / 0.29);
          } else {
            tmpColor.copy(cFireRed).lerp(cDarkSmoke, Math.min(1, (t - 0.45) / 0.4));
          }
          sfHeats[i] = Math.max(0, 1 - t * 1.45);
          sfAlphas[i] = (t < 0.08 ? t / 0.08 : 1 - Math.pow((t - 0.08) / 0.92, 1.45)) * 0.95;
        } else if (p.kind === 'vapor') {
          tmpColor.copy(cVaporMist);
          sfHeats[i] = 0;
          sfAlphas[i] = (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85) * 0.18;
        } else {
          tmpColor.copy(cDarkSmoke).lerp(cMidSmoke, Math.min(1, t * 1.4));
          sfHeats[i] = 0;
          sfAlphas[i] = (t < 0.1 ? t / 0.1 : 1 - Math.pow((t - 0.1) / 0.9, 1.35)) * 0.78;
        }

        sfColors[i * 3] = tmpColor.r;
        sfColors[i * 3 + 1] = tmpColor.g;
        sfColors[i * 3 + 2] = tmpColor.b;
      }
      sfOffsetAttr.needsUpdate = true;
      sfColorAttr.needsUpdate = true;
      sfSizeAttr.needsUpdate = true;
      sfAlphaAttr.needsUpdate = true;
      sfHeatAttr.needsUpdate = true;

      // 2. Update Sparks & Exhaust Embers
      let anySpark = false;
      for (let i = 0; i < MAX_SPARKS; i++) {
        const p = sparkPool[i];
        if (!p.active) continue;
        anySpark = true;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          sparkMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const t = p.life / p.maxLife;
        p.vx *= Math.exp(-1.2 * dt);
        p.vz *= Math.exp(-1.2 * dt);
        p.vy -= 14.0 * dt;
        p.x += (p.vx - speedX * 0.25) * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        // Elongate glowing sparks cleanly along true 3D ballistic velocity vector
        const speedLen = Math.hypot(p.vx, p.vy, p.vz);
        const s = p.startScale * (1 - t * 0.65);
        dummy.position.set(p.x, p.y, p.z);
        if (speedLen > 0.05) {
          tmpDir.set(p.vx / speedLen, p.vy / speedLen, p.vz / speedLen);
          dummy.quaternion.setFromUnitVectors(xAxis, tmpDir);
        }
        dummy.scale.set(s * Math.min(4.2, 1.1 + speedLen * 0.065), s * 0.45, s * 0.45);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, dummy.matrix);

        tmpColor.copy(p.color).multiplyScalar(1 - t * 0.9);
        sparkMesh.setColorAt(i, tmpColor);
      }
      if (anySpark) {
        sparkMesh.instanceMatrix.needsUpdate = true;
        if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
      }

      // 3. Update Tumbling Burning Debris Shards
      let anyDebris = false;
      for (let i = 0; i < MAX_DEBRIS; i++) {
        const d = debrisPool[i];
        if (!d.active) continue;
        anyDebris = true;
        d.life += dt;
        if (d.life >= d.maxLife || d.y < 0.4) {
          d.active = false;
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          debrisMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        const t = d.life / d.maxLife;
        d.vy -= 16.5 * dt;
        d.x += (d.vx - speedX * 0.3) * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;

        d.rx += d.vrx * dt;
        d.ry += d.vry * dt;
        d.rz += d.vrz * dt;

        // Emit thin smoke trail puff from flying debris pieces
        d.smokeAcc += dt;
        if (d.smokeAcc > 0.065 && t < 0.75) {
          d.smokeAcc = 0;
          const sp = allocSmokeFire();
          sp.x = d.x;
          sp.y = d.y;
          sp.z = d.z;
          sp.vx = d.vx * 0.1;
          sp.vy = 1.2;
          sp.vz = d.vz * 0.1;
          sp.drag = 3.0;
          sp.buoyancy = 2.0;
          sp.maxLife = 0.55;
          sp.startSize = 0.95;
          sp.endSize = 2.6;
          sp.kind = t < 0.28 ? 'fire' : 'smoke';
        }

        const fadeScale = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(d.rx, d.ry, d.rz);
        dummy.scale.set(d.sx * fadeScale, d.sy * fadeScale, d.sz * fadeScale);
        dummy.updateMatrix();
        debrisMesh.setMatrixAt(i, dummy.matrix);
      }
      if (anyDebris) {
        debrisMesh.instanceMatrix.needsUpdate = true;
      }

      // 4. Multi-Stage Pyro Detonations, Soft Blast Core & Wilson-Cloud Pressure Shockwaves
      if (blastTime >= 0) {
        blastTime += dt;
        blastOrigin.x += (blastForwardVel * 0.35 - speedX * 0.3) * dt;
        blastForwardVel *= Math.exp(-3.0 * dt);

        if (!secondaryTriggered && blastTime >= 0.13) {
          secondaryTriggered = true;
          const secPos = blastOrigin.clone().add(new THREE.Vector3(1.6, 0.4, 1.1));
          spawnBurst(secPos, blastForwardVel, 1);
        }
        if (!tertiaryTriggered && blastTime >= 0.3) {
          tertiaryTriggered = true;
          const tertPos = blastOrigin.clone().add(new THREE.Vector3(-1.4, -0.3, -1.2));
          spawnBurst(tertPos, blastForwardVel, 2);
        }

        // Camera-facing soft volumetric detonation flash (0 .. 0.32s)
        if (blastTime < 0.32) {
          const ft = blastTime / 0.32;
          flashSphere.position.copy(blastOrigin);
          flashSphere.scale.setScalar(10 + ft * 18);
          flashSphereMat.uniforms.uOpacity.value = Math.pow(1 - ft, 1.6) * 0.98;
          if (camera) flashSphere.lookAt(camera.position);
        } else {
          flashSphere.visible = false;
        }

        // Feathered inner pressure wave + Wilson-cloud air condensation dome
        const waveDur = 0.65;
        if (blastTime < waveDur) {
          const wt = blastTime / waveDur;
          const ease = 1 - Math.pow(1 - wt, 2.6);
          shockRing.position.copy(blastOrigin);
          shockRing.scale.setScalar(4 + ease * 36.0);
          shockMat.uniforms.uOpacity.value = Math.pow(1 - wt, 1.5) * 0.85;

          outerWave.position.copy(blastOrigin);
          outerWave.scale.setScalar(5 + ease * 48.0);
          outerWaveMat.uniforms.uOpacity.value = Math.pow(1 - wt, 1.3) * 0.45;

          if (camera) {
            shockRing.lookAt(camera.position);
            outerWave.lookAt(camera.position);
          }
          flashLight.position.copy(blastOrigin);
          flashLight.intensity = Math.pow(1 - wt, 1.4) * 48;
        } else {
          shockRing.visible = false;
          outerWave.visible = false;
          flashLight.intensity = 0;
          if (blastTime > 1.2) blastTime = -1;
        }
      }

      // 5. Scroll & rebuild Tapered Wingtip Condensation Vortex Ribbons
      const vortexOpacity = isFlying
        ? THREE.MathUtils.clamp((speedX - 36) / 48, 0, 1) * 0.36
        : 0;
      const showWingTrails = isFlying && trailCount >= 2 && vortexOpacity > 0.01 && planePos.y > 4.0;
      portTrail.mesh.visible = showWingTrails;
      stbdTrail.mesh.visible = showWingTrails;

      if (showWingTrails) {
        portTrail.mat.uniforms.uOpacity.value = vortexOpacity;
        stbdTrail.mat.uniforms.uOpacity.value = vortexOpacity;
        const scrollDx = speedX * dt;
        const scrollDy = Math.sin(planePitch) * speedX * dt * 0.35;

        const updateRibbon = (ribbon: ReturnType<typeof createWingVortexRibbon>) => {
          for (let i = 0; i < TRAIL_SEGMENTS; i++) {
            if (i > 0) {
              ribbon.points[i].x -= scrollDx;
              ribbon.points[i].y -= scrollDy;
            }
            const p = ribbon.points[i];
            const progress = i / (TRAIL_SEGMENTS - 1);
            const fade = Math.pow(1 - progress, 1.6);
            const halfW = 0.025 + progress * 0.14;

            const vIdx = i * 6;
            ribbon.positions[vIdx] = p.x;
            ribbon.positions[vIdx + 1] = p.y;
            ribbon.positions[vIdx + 2] = p.z - halfW;

            ribbon.positions[vIdx + 3] = p.x;
            ribbon.positions[vIdx + 4] = p.y;
            ribbon.positions[vIdx + 5] = p.z + halfW;

            ribbon.alphas[i * 2] = fade;
            ribbon.alphas[i * 2 + 1] = fade;
          }
          ribbon.mesh.geometry.attributes.position.needsUpdate = true;
          ribbon.mesh.geometry.attributes.aAlpha.needsUpdate = true;
        };

        updateRibbon(portTrail);
        updateRibbon(stbdTrail);
      }

      // 6. Pitch-Aligned Aerodynamic Wind Filaments (subtle high-speed air wisps)
      const windIntensity = THREE.MathUtils.clamp((speedX - 34) / 72, 0, 1);
      streakMesh.visible = windIntensity > 0.03;
      if (streakMesh.visible) {
        streakMat.opacity = windIntensity * 0.24;
        const cosP = Math.cos(planePitch);
        const sinP = Math.sin(planePitch);
        const airMove = (speedX * 1.15 + 14) * dt;

        for (let i = 0; i < SPEED_STREAK_COUNT; i++) {
          const s = streaks[i];
          const step = airMove * s.speedMul;
          s.x -= cosP * step;
          s.y -= sinP * step;

          if (s.x < planePos.x - 24) {
            const ahead = 36 + Math.random() * 48;
            s.x = planePos.x + cosP * ahead;
            s.y = Math.max(2.5, planePos.y + sinP * ahead + (Math.random() - 0.45) * 22);
            s.z = planePos.z + (Math.random() > 0.5 ? 1 : -1) * (6.0 + Math.random() * 20);
          }
          dummy.position.set(s.x, s.y, s.z);
          dummy.rotation.set(0, planeYaw, planePitch);
          dummy.scale.set(s.len * (0.65 + windIntensity * 0.85), 1, 1);
          dummy.updateMatrix();
          streakMesh.setMatrixAt(i, dummy.matrix);
        }
        streakMesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
