import * as THREE from 'three';
import { createJetTextures } from './proceduralTextures';

export interface PlaneUpdateParams {
  dt: number;
  time: number;
  thrust: number; // 0..1.5
  rollInput: number; // -1..1
  pitchInput: number; // -1..1
  gearDown: number; // 0..1
  crashed: boolean;
}

export interface PlaneRig {
  root: THREE.Group;
  airframe: THREE.Group;
  nozzleTipWorld: (target: THREE.Vector3) => THREE.Vector3;
  nozzlePortWorld: (target: THREE.Vector3) => THREE.Vector3;
  nozzleStarboardWorld: (target: THREE.Vector3) => THREE.Vector3;
  wingtipPortWorld: (target: THREE.Vector3) => THREE.Vector3;
  wingtipStarboardWorld: (target: THREE.Vector3) => THREE.Vector3;
  update: (params: PlaneUpdateParams) => void;
  dispose: () => void;
}

/**
 * High-detail procedural 3D F-15/F-22 inspired twin-engine tactical fighter jet
 * modeled after the generated concept render: ghost-camo panel/rivet skin,
 * amber-gold tinted canopy with full cockpit, wingtip & underwing missiles,
 * inboard drop tanks, flap actuator fairings, tail stingers, and 16-petal dual nozzles.
 *
 * Coordinate convention:
 *   +X = Forward (nose)
 *   +Y = Up (canopy / dorsal)
 *   +Z = Starboard (right wing)
 */
export function createFighterJet(glowTexture: THREE.Texture): PlaneRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const jetTex = track(createJetTextures());

  const root = new THREE.Group();
  const airframe = new THREE.Group();
  root.add(airframe);

  // --- Shared Satin Stealth Paint & Bare Titanium PBR Materials ---
  const airframeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      map: jetTex.skinMap,
      bumpMap: jetTex.skinBump,
      bumpScale: 0.018,
      roughnessMap: jetTex.skinRoughness,
      metalness: 0.16,
      roughness: 0.48,
      clearcoat: 0.1,
      clearcoatRoughness: 0.42,
    })
  );

  const darkerGreyMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      map: jetTex.skinMap,
      bumpMap: jetTex.skinBump,
      bumpScale: 0.016,
      metalness: 0.22,
      roughness: 0.44,
    })
  );

  const tailFinMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      map: jetTex.tailMap,
      bumpMap: jetTex.tailBump,
      bumpScale: 0.02,
      metalness: 0.15,
      roughness: 0.46,
      clearcoat: 0.1,
      clearcoatRoughness: 0.38,
    })
  );

  const wingMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      map: jetTex.wingMap,
      bumpMap: jetTex.wingBump,
      bumpScale: 0.018,
      roughnessMap: jetTex.skinRoughness,
      metalness: 0.17,
      roughness: 0.46,
      clearcoat: 0.12,
      clearcoatRoughness: 0.38,
    })
  );

  const stabMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      map: jetTex.stabMap,
      bumpMap: jetTex.wingBump,
      bumpScale: 0.015,
      metalness: 0.17,
      roughness: 0.46,
      clearcoat: 0.12,
      clearcoatRoughness: 0.38,
    })
  );

  const titaniumNacelleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd8dee9,
      map: jetTex.nacelleMap,
      bumpMap: jetTex.skinBump,
      bumpScale: 0.025,
      metalness: 0.72,
      roughness: 0.34,
      side: THREE.DoubleSide,
    })
  );

  const heatTarnishMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8f7d6a,
      metalness: 0.88,
      roughness: 0.26,
      side: THREE.DoubleSide,
    })
  );

  const darkNozzleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b2029,
      metalness: 0.88,
      roughness: 0.34,
      side: THREE.DoubleSide,
    })
  );

  const darkCarbonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x171c26,
      metalness: 0.55,
      roughness: 0.48,
    })
  );

  const chromeStrutMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.95,
      roughness: 0.12,
    })
  );

  const missileBodyMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd6dce3,
      roughness: 0.42,
      metalness: 0.22,
    })
  );

  const yellowBandMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.45,
      metalness: 0.2,
    })
  );

  const stealthCanopyMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x2b2316,
      emissive: 0x161006,
      emissiveIntensity: 0.12,
      metalness: 0.72,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.86,
    })
  );

  const pilotVisorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      metalness: 0.9,
      roughness: 0.14,
    })
  );

  // --- 1. Sculpted Lofted Blended Fuselage (Smooth Ogive Nose -> Cockpit Spine -> Twin-Hump Booms) ---
  const createLoftedFuselageGeometry = (): THREE.BufferGeometry => {
    // [x, halfWidth, topBase, bellyDepth, humpStrength, spineHeight]
    const stations: Array<[number, number, number, number, number, number]> = [
      [5.55, 0.045, 0.045, 0.04, 0.0, 0.0],
      [5.05, 0.14, 0.14, 0.13, 0.0, 0.0],
      [4.55, 0.26, 0.25, 0.22, 0.0, 0.0],
      [3.85, 0.40, 0.38, 0.33, 0.0, 0.02],
      [3.12, 0.52, 0.48, 0.40, 0.0, 0.05],
      [2.35, 0.68, 0.50, 0.43, 0.02, 0.12],
      [1.82, 0.88, 0.47, 0.42, 0.07, 0.20],
      [1.30, 1.01, 0.44, 0.41, 0.12, 0.22],
      [0.75, 1.11, 0.41, 0.40, 0.17, 0.17],
      [0.05, 1.15, 0.38, 0.37, 0.22, 0.11],
      [-0.75, 1.16, 0.36, 0.35, 0.25, 0.06],
      [-1.50, 1.13, 0.34, 0.33, 0.27, 0.02],
      [-2.12, 1.09, 0.30, 0.31, 0.28, 0.0],
      [-2.48, 1.07, 0.26, 0.29, 0.30, -0.02],
    ];

    const radialSegs = 36;
    const rowCount = stations.length;
    const ringVerts = rowCount * (radialSegs + 1);
    const frontCapIdx = ringVerts;
    const rearCapIdx = ringVerts + 1;
    const vertCount = ringVerts + 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i < rowCount; i++) {
      const [sx, hw, topH, belD, hump, spineH] = stations[i];
      const u = (5.55 - sx) / 8.03;

      for (let j = 0; j <= radialSegs; j++) {
        const theta = (j / radialSegs) * Math.PI * 2;
        const cosT = Math.cos(theta); // +1 top, -1 bottom
        const sinT = Math.sin(theta); // -1 port, +1 starboard

        const zSign = Math.sign(sinT);
        const absSin = Math.abs(sinT);
        const z = zSign * Math.pow(absSin, 0.86) * hw;

        let y = 0.04;
        if (cosT >= 0) {
          const engineProfile = Math.exp(-Math.pow((absSin - 0.54) / 0.28, 2));
          const centerProfile = Math.exp(-Math.pow(absSin / 0.28, 2));
          const upperArch = Math.pow(cosT, 0.62);
          y += upperArch * (topH + hump * engineProfile + spineH * centerProfile);
        } else {
          const absCos = Math.abs(cosT);
          const tunnelProfile = 0.72 + 0.28 * Math.exp(-Math.pow((absSin - 0.52) / 0.32, 2));
          y -= Math.pow(absCos, 0.58) * belD * tunnelProfile;
        }

        const idx = i * (radialSegs + 1) + j;
        positions[idx * 3] = sx;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;

        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = j / radialSegs;
      }
    }

    // Center cap vertices so fuselage is watertight front and rear
    positions[frontCapIdx * 3] = 5.55;
    positions[frontCapIdx * 3 + 1] = 0.04;
    positions[frontCapIdx * 3 + 2] = 0;
    uvs[frontCapIdx * 2] = 0;
    uvs[frontCapIdx * 2 + 1] = 0.5;

    positions[rearCapIdx * 3] = -2.48;
    positions[rearCapIdx * 3 + 1] = 0.04;
    positions[rearCapIdx * 3 + 2] = 0;
    uvs[rearCapIdx * 2] = 1.0;
    uvs[rearCapIdx * 2 + 1] = 0.5;

    for (let i = 0; i < rowCount - 1; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * (radialSegs + 1) + j;
        const b = a + 1;
        const c = a + (radialSegs + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    // Front cap (+X outward) and Rear cap (-X outward)
    const rearRowOffset = (rowCount - 1) * (radialSegs + 1);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(frontCapIdx, j, j + 1);
      indices.push(rearCapIdx, rearRowOffset + j + 1, rearRowOffset + j);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const blendedBody = new THREE.Mesh(track(createLoftedFuselageGeometry()), airframeMat);
  airframe.add(blendedBody);

  // Tapered aerodynamic center "beaver-tail" cone fairing between the twin nozzles (zero boxy edge!)
  const beaverTailProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.45),
    new THREE.Vector2(0.22, 0.35),
    new THREE.Vector2(0.2, -0.2),
    new THREE.Vector2(0.11, -0.78),
    new THREE.Vector2(0.001, -1.18),
  ];
  const beaverGeo = track(new THREE.LatheGeometry(beaverTailProfile, 14));
  beaverGeo.rotateZ(-Math.PI / 2);
  beaverGeo.scale(1, 0.55, 1.0);
  const centerTailBeaver = new THREE.Mesh(beaverGeo, darkerGreyMat);
  centerTailBeaver.position.set(-2.52, 0.05, 0);
  airframe.add(centerTailBeaver);

  // Seamless Needle Nose Tip + Metal Pitot Probe
  const noseTipGeo = track(new THREE.ConeGeometry(0.048, 0.38, 16));
  noseTipGeo.rotateZ(-Math.PI / 2);
  const noseTip = new THREE.Mesh(noseTipGeo, darkCarbonMat);
  noseTip.position.set(5.72, 0.04, 0);
  airframe.add(noseTip);

  const pitotGeo = track(new THREE.CylinderGeometry(0.009, 0.015, 0.48, 8));
  pitotGeo.rotateZ(-Math.PI / 2);
  const pitot = new THREE.Mesh(pitotGeo, chromeStrutMat);
  pitot.position.set(6.08, 0.04, 0);
  airframe.add(pitot);

  // Forward Nose IRST Electro-Optical Sensor Pod ahead of windscreen
  const irstHousing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.048, 0.062, 0.14, 12)), darkCarbonMat);
  irstHousing.rotation.z = Math.PI / 2;
  irstHousing.position.set(3.26, 0.52, 0);
  airframe.add(irstHousing);
  const irstBall = new THREE.Mesh(track(new THREE.SphereGeometry(0.046, 12, 10)), stealthCanopyMat);
  irstBall.position.set(3.33, 0.52, 0);
  airframe.add(irstBall);

  // Dorsal Avionics: GPS/SATCOM Blade Dome, Red Spine Anti-Collision Beacon & Swept Antennas
  const satDome = new THREE.Mesh(track(new THREE.SphereGeometry(0.105, 14, 10)), missileBodyMat);
  satDome.scale.set(1.6, 0.36, 0.85);
  satDome.position.set(1.22, 0.56, 0);
  airframe.add(satDome);

  const dorsalBeacon = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.036, 10, 8)),
    track(new THREE.MeshBasicMaterial({ color: 0xf43f5e }))
  );
  dorsalBeacon.position.set(-1.35, 0.44, 0);
  airframe.add(dorsalBeacon);

  const bladeAntShape = new THREE.Shape();
  bladeAntShape.moveTo(0.11, 0);
  bladeAntShape.lineTo(-0.03, 0.16);
  bladeAntShape.lineTo(-0.11, 0.16);
  bladeAntShape.lineTo(-0.06, 0);
  bladeAntShape.closePath();
  const bladeAntGeo = track(
    new THREE.ExtrudeGeometry(bladeAntShape, { depth: 0.016, bevelEnabled: false })
  );
  bladeAntGeo.translate(0, 0, -0.008);

  const fwdAnt = new THREE.Mesh(bladeAntGeo, darkCarbonMat);
  fwdAnt.position.set(-0.52, 0.43, 0);
  airframe.add(fwdAnt);

  const aftAnt = new THREE.Mesh(bladeAntGeo, darkCarbonMat);
  aftAnt.scale.set(0.75, 0.75, 1);
  aftAnt.position.set(-1.82, 0.36, 0);
  airframe.add(aftAnt);

  // --- 2. Detailed Cockpit Interior + Amber-Gold Bubble Canopy ---
  const cockpitDeck = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.3, 0.1, 0.42)),
    darkCarbonMat
  );
  cockpitDeck.position.set(2.25, 0.44, 0);
  airframe.add(cockpitDeck);

  const cockpitTub = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.55, 0.24, 0.36)),
    darkCarbonMat
  );
  cockpitTub.position.set(2.3, 0.38, 0);
  airframe.add(cockpitTub);

  // Ejection seat + yellow pull handle
  const seatBack = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.16, 0.48, 0.22)),
    darkCarbonMat
  );
  seatBack.position.set(1.94, 0.6, 0);
  seatBack.rotation.z = 0.22;
  airframe.add(seatBack);

  const seatLoop = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.045, 0.013, 6, 12)),
    yellowBandMat
  );
  seatLoop.position.set(2.04, 0.84, 0);
  seatLoop.rotation.y = Math.PI / 2;
  airframe.add(seatLoop);

  // Pilot helmet & visor
  const helmet = new THREE.Mesh(track(new THREE.SphereGeometry(0.135, 14, 12)), missileBodyMat);
  helmet.position.set(2.16, 0.68, 0);
  airframe.add(helmet);

  const visor = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI, 0.3, 1.0)),
    pilotVisorMat
  );
  visor.position.set(2.18, 0.68, 0);
  visor.rotation.y = Math.PI * 0.5;
  airframe.add(visor);

  // Recessed MFD cockpit displays & holographic HUD (safely inside canopy envelope)
  const mfdGeo = track(new THREE.PlaneGeometry(0.09, 0.08));
  const mfdMat = track(new THREE.MeshBasicMaterial({ color: 0x10b981 }));
  for (const mz of [-0.07, 0.07]) {
    const mfd = new THREE.Mesh(mfdGeo, mfdMat);
    mfd.position.set(2.74, 0.49, mz);
    mfd.rotation.y = -Math.PI / 2;
    mfd.rotation.x = 0.25;
    airframe.add(mfd);
  }

  const hudGlass = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.18, 0.16)),
    track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
      })
    )
  );
  hudGlass.position.set(2.78, 0.63, 0);
  hudGlass.rotation.y = Math.PI * 0.5;
  hudGlass.rotation.x = -0.36;
  airframe.add(hudGlass);

  // Smoked-Gold Stealth Bubble Canopy lofted cleanly into the dorsal spine (no cartoonish egg!)
  const canopyProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 1.05),
    new THREE.Vector2(0.16, 0.72),
    new THREE.Vector2(0.32, 0.25),
    new THREE.Vector2(0.35, -0.35),
    new THREE.Vector2(0.24, -0.82),
    new THREE.Vector2(0.001, -1.12),
  ];
  const canopyGeo = track(new THREE.LatheGeometry(canopyProfile, 24));
  canopyGeo.rotateZ(-Math.PI / 2);
  canopyGeo.scale(1.0, 0.92, 0.86);
  const canopy = new THREE.Mesh(canopyGeo, stealthCanopyMat);
  canopy.position.set(2.38, 0.62, 0);
  airframe.add(canopy);

  const canopyArch = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.26, 0.016, 8, 20, Math.PI)),
    darkCarbonMat
  );
  canopyArch.position.set(2.74, 0.60, 0);
  canopyArch.rotation.y = Math.PI / 2;
  airframe.add(canopyArch);

  const canopySill = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.49, 0.016, 8, 28)),
    darkCarbonMat
  );
  canopySill.rotation.x = Math.PI / 2;
  canopySill.scale.set(2.12, 0.52, 1);
  canopySill.position.set(2.34, 0.55, 0);
  airframe.add(canopySill);

  // --- 3. Aft Titanium Engine Cowls, Swept Beveled Intakes & 16-Petal Nozzles ---
  const aftShroudProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.68),
    new THREE.Vector2(0.49, 0.68),
    new THREE.Vector2(0.5, 0.25),
    new THREE.Vector2(0.48, -0.3),
    new THREE.Vector2(0.44, -0.78),
    new THREE.Vector2(0.001, -0.78),
  ];
  const nacelleGeo = track(new THREE.LatheGeometry(aftShroudProfile, 24));
  nacelleGeo.rotateZ(-Math.PI / 2);
  nacelleGeo.scale(1, 0.94, 0.96);

  const heatCollarGeo = track(new THREE.CylinderGeometry(0.45, 0.48, 0.34, 22, 1, true));
  heatCollarGeo.rotateZ(Math.PI / 2);

  // Swept beveled raked fighter intake cowl (replaces flat block)
  const intakeShape = new THREE.Shape();
  intakeShape.moveTo(0.32, 0.2);
  intakeShape.lineTo(-0.22, 0.16);
  intakeShape.lineTo(-0.22, -0.18);
  intakeShape.lineTo(0.16, -0.2);
  intakeShape.closePath();
  const intakeLipGeo = track(
    new THREE.ExtrudeGeometry(intakeShape, { depth: 0.4, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 })
  );
  intakeLipGeo.translate(0, 0, -0.2);
  const bladeGeo = track(new THREE.BoxGeometry(0.02, 0.26, 0.05));

  const nozzleOuterGeo = track(new THREE.CylinderGeometry(0.44, 0.4, 0.58, 20, 1, true));
  nozzleOuterGeo.rotateZ(Math.PI / 2);
  const nozzleInnerGeo = track(new THREE.CylinderGeometry(0.35, 0.31, 0.56, 18, 1, true));
  nozzleInnerGeo.rotateZ(Math.PI / 2);
  const actuatorRingGeo = track(new THREE.TorusGeometry(0.43, 0.028, 8, 22));
  actuatorRingGeo.rotateY(Math.PI / 2);

  const outerPetalGeo = track(new THREE.BoxGeometry(0.46, 0.04, 0.09));
  const innerPetalGeo = track(new THREE.BoxGeometry(0.42, 0.03, 0.075));
  const coreDiscGeo = track(new THREE.CircleGeometry(0.31, 18));
  coreDiscGeo.rotateY(-Math.PI / 2);
  const flameholderRingGeo = track(new THREE.TorusGeometry(0.19, 0.028, 8, 18));
  flameholderRingGeo.rotateY(Math.PI / 2);

  // Volumetric Mach-Diamond Supersonic Afterburner Plumes (nozzle exit x=0 -> tapered tip x=-3.5)
  const buildPlumeLathe = (length: number, baseRadius: number, pinchFreq: number) => {
    const pts: THREE.Vector2[] = [];
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      // i=0 at tail tip (vUv.y=0) -> i=steps at nozzle exit (vUv.y=1)
      const t = i / steps;
      const axial = 1 - t; // 0 at nozzle, 1 at tail tip
      const taper = Math.pow(Math.max(0.001, t), 0.62);
      const expansion = 1 + 0.09 * Math.sin(axial * Math.PI * 1.15);
      const shockPinch = 1 + 0.065 * Math.sin(axial * pinchFreq);
      const r = Math.max(0.008, baseRadius * taper * expansion * shockPinch);
      pts.push(new THREE.Vector2(r, -axial * length));
    }
    const geo = new THREE.LatheGeometry(pts, 28);
    // Rotate -PI/2 around Z so +Y (nozzle exit, vUv.y=1) aligns to +X=0 and -Y (tip, vUv.y=0) extends to -X
    geo.rotateZ(-Math.PI / 2);
    return track(geo);
  };

  const abPlumeGeo = buildPlumeLathe(3.45, 0.305, 22.0);
  const abCoreGeo = buildPlumeLathe(2.35, 0.215, 26.0);

  // Crossed axial planes inside plume so Mach diamonds read crisply at all angles (never hollow)
  const buildCrossFlameGeo = (length: number, halfWidth: number) => {
    const pos = new Float32Array(2 * 4 * 3);
    const uvs = new Float32Array(2 * 4 * 2);
    const idx: number[] = [];
    for (let p = 0; p < 2; p++) {
      const ang = p === 0 ? Math.PI * 0.25 : -Math.PI * 0.25;
      const cy = Math.cos(ang) * halfWidth;
      const cz = Math.sin(ang) * halfWidth;
      const base = p * 4;
      // Nozzle end (vUv.y = 1) -> Tail end (vUv.y = 0)
      pos[base * 3 + 0] = 0;
      pos[base * 3 + 1] = cy;
      pos[base * 3 + 2] = cz;
      pos[(base + 1) * 3 + 0] = 0;
      pos[(base + 1) * 3 + 1] = -cy;
      pos[(base + 1) * 3 + 2] = -cz;
      pos[(base + 2) * 3 + 0] = -length;
      pos[(base + 2) * 3 + 1] = cy * 0.28;
      pos[(base + 2) * 3 + 2] = cz * 0.28;
      pos[(base + 3) * 3 + 0] = -length;
      pos[(base + 3) * 3 + 1] = -cy * 0.28;
      pos[(base + 3) * 3 + 2] = -cz * 0.28;

      uvs[base * 2 + 0] = 0;
      uvs[base * 2 + 1] = 1;
      uvs[(base + 1) * 2 + 0] = 1;
      uvs[(base + 1) * 2 + 1] = 1;
      uvs[(base + 2) * 2 + 0] = 0;
      uvs[(base + 2) * 2 + 1] = 0;
      uvs[(base + 3) * 2 + 0] = 1;
      uvs[(base + 3) * 2 + 1] = 0;

      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return track(geo);
  };
  const abCrossGeo = buildCrossFlameGeo(3.25, 0.26);

  const coreDiscMat = track(
    new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.96 })
  );
  const flameholderMat = track(
    new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.88 })
  );
  const abUniforms = {
    uTime: { value: 0 },
    uThrust: { value: 0.5 },
  };
  const outerFlameMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: abUniforms,
      vertexShader: `
        uniform float uTime;
        uniform float uThrust;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          float axial = 1.0 - uv.y;
          vec3 p = position;
          float wobble = sin(axial * 28.0 - uTime * 68.0 + uv.x * 6.2831) * 0.018 * axial;
          p.yz += normal.yz * wobble * (0.4 + uThrust * 0.8);
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uThrust;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          // axial: 0.0 at nozzle exit -> 1.0 at tail tip
          float axial = 1.0 - vUv.y;
          vec3 vDir = normalize(vViewPos);
          float viewEdge = pow(clamp(abs(dot(normalize(vNormalV), vDir)), 0.0, 1.0), 1.35);

          // Organic supersonic flame turbulence streaming aft from nozzle
          float n1 = sin(axial * 34.0 - uTime * 74.0 + vUv.x * 12.566);
          float n2 = cos(axial * 62.0 - uTime * 112.0 - vUv.x * 18.85) * 0.5;
          float turb = 0.78 + 0.22 * (n1 + n2);

          // Ragged flickering flame tip & smooth nozzle entry
          float tipBreakup = 0.86 + 0.14 * sin(vUv.x * 18.85 + uTime * 46.0);
          float headFade = smoothstep(0.0, 0.05, axial);
          float tailFade = smoothstep(tipBreakup, 0.12, axial);

          // Standing Mach shock-diamond compression glow + subtle axial pulse
          float shockPattern = pow(max(0.0, sin(axial * 23.5 + sin(uTime * 38.0) * 0.12)), 5.0);
          float shockMask = smoothstep(0.02, 0.14, axial) * smoothstep(0.85, 0.15, axial);
          float shock = shockPattern * shockMask;

          vec3 nozzleViolet = vec3(0.45, 0.68, 1.0);
          vec3 deepAmber = vec3(1.0, 0.34, 0.04);
          vec3 goldCore = vec3(1.0, 0.76, 0.26);
          vec3 whiteHot = vec3(1.0, 0.96, 0.88);

          vec3 col = mix(goldCore, deepAmber, smoothstep(0.14, 0.78, axial));
          col = mix(nozzleViolet, col, smoothstep(0.0, 0.14, axial));
          col = mix(col, whiteHot, shock * 0.78);

          float thrustPow = smoothstep(0.12, 1.0, uThrust);
          float alpha = viewEdge * headFade * tailFade * turb * (0.22 + thrustPow * 0.72) * 0.82;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const innerFlameMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: abUniforms,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uThrust;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          float axial = 1.0 - vUv.y;
          vec3 vDir = normalize(vViewPos);
          float viewEdge = pow(clamp(abs(dot(normalize(vNormalV), vDir)), 0.0, 1.0), 1.5);
          float tailFade = smoothstep(0.96, 0.08, axial) * smoothstep(0.0, 0.03, axial);

          float flutter = sin(uTime * 54.0) * 0.15;
          float diamonds = pow(max(0.0, sin(axial * 27.0 + flutter)), 7.0);
          float shimmer = 0.84 + 0.16 * sin(axial * 50.0 - uTime * 88.0 + vUv.x * 12.566);

          vec3 ionBlue = vec3(0.42, 0.74, 1.0);
          vec3 plasmaWhite = vec3(1.0, 0.96, 0.86);
          vec3 col = mix(ionBlue, plasmaWhite, smoothstep(0.15, 0.85, diamonds));

          float thrustPow = smoothstep(0.22, 1.0, uThrust);
          float alpha = viewEdge * tailFade * shimmer * (0.18 + diamonds * 0.82) * thrustPow * 0.95;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const crossFlameMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: abUniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uThrust;
        varying vec2 vUv;
        void main() {
          float axial = 1.0 - vUv.y;
          float radial = abs(vUv.x - 0.5) * 2.0; // 0 center -> 1 outer edge
          // Triangular Mach shock-diamond cone geometry!
          float shockPhase = fract(axial * 4.6);
          float coneWidth = max(0.12, 1.0 - shockPhase * 0.92);
          float diamondCone = smoothstep(coneWidth, coneWidth * 0.18, radial) * smoothstep(0.95, 0.05, shockPhase);
          float radialCore = smoothstep(1.0, 0.08, radial);

          float headFade = smoothstep(0.0, 0.04, axial);
          float tailFade = smoothstep(0.95, 0.08, axial);
          float flicker = 0.86 + 0.14 * sin(uTime * 64.0 - axial * 36.0);

          vec3 fireOrange = vec3(1.0, 0.42, 0.06);
          vec3 shockBlue = vec3(0.55, 0.80, 1.0);
          vec3 coreWhite = vec3(1.0, 0.97, 0.90);

          vec3 col = mix(fireOrange, shockBlue, smoothstep(0.25, 0.75, diamondCone));
          col = mix(col, coreWhite, pow(diamondCone, 2.0) * 0.9);

          float thrustPow = smoothstep(0.18, 1.0, uThrust);
          float alpha = radialCore * headFade * tailFade * flicker * (0.28 + diamondCone * 0.72) * thrustPow * 0.78;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );

  const turbineFans: THREE.Group[] = [];
  const afterburners: THREE.Group[] = [];
  const nozzleMarkers: THREE.Object3D[] = [];

  for (const side of [-1, 1] as const) {
    const zEngine = side * 0.59;

    // Bare titanium aft engine shroud emerging smoothly from ghost-camo mid-body at x=-2.35
    const nacelle = new THREE.Mesh(nacelleGeo, titaniumNacelleMat);
    nacelle.position.set(-2.58, 0.06, zEngine);
    airframe.add(nacelle);

    const heatCollar = new THREE.Mesh(heatCollarGeo, heatTarnishMat);
    heatCollar.position.set(-3.18, 0.06, zEngine);
    airframe.add(heatCollar);

    // Flush recessed air intake opening tucked cleanly inside the swept hull flare
    const lip = new THREE.Mesh(intakeLipGeo, darkerGreyMat);
    lip.position.set(1.94, 0.02, side * 0.72);
    lip.rotation.z = -0.28;
    airframe.add(lip);

    const cavity = new THREE.Mesh(track(new THREE.PlaneGeometry(0.34, 0.34)), darkCarbonMat);
    cavity.position.set(1.91, 0.02, side * 0.72);
    cavity.rotation.y = Math.PI / 2;
    airframe.add(cavity);

    const fanGroup = new THREE.Group();
    fanGroup.position.set(1.78, 0.02, side * 0.72);
    for (let b = 0; b < 8; b++) {
      const blade = new THREE.Mesh(bladeGeo, titaniumNacelleMat);
      blade.rotation.x = (b / 8) * Math.PI * 2;
      fanGroup.add(blade);
    }
    airframe.add(fanGroup);
    turbineFans.push(fanGroup);

    // 16-Petal Overlapping Convergent-Divergent Nozzle
    const nozzleGroup = new THREE.Group();
    nozzleGroup.position.set(-3.48, 0.05, zEngine);
    airframe.add(nozzleGroup);

    nozzleGroup.add(new THREE.Mesh(nozzleOuterGeo, titaniumNacelleMat));
    nozzleGroup.add(new THREE.Mesh(nozzleInnerGeo, darkNozzleMat));

    const actRing = new THREE.Mesh(actuatorRingGeo, darkNozzleMat);
    actRing.position.set(0.06, 0, 0);
    nozzleGroup.add(actRing);

    const petalCount = 16;
    for (let p = 0; p < petalCount; p++) {
      const angle = (p / petalCount) * Math.PI * 2;
      const outerPetal = new THREE.Mesh(outerPetalGeo, heatTarnishMat);
      outerPetal.position.set(-0.2, Math.cos(angle) * 0.37, Math.sin(angle) * 0.37);
      outerPetal.rotation.x = angle;
      outerPetal.rotation.y = Math.sin(angle) * -0.16;
      outerPetal.rotation.z = Math.cos(angle) * 0.16;
      nozzleGroup.add(outerPetal);

      const innerAngle = angle + Math.PI / petalCount;
      const innerPetal = new THREE.Mesh(innerPetalGeo, darkNozzleMat);
      innerPetal.position.set(-0.22, Math.cos(innerAngle) * 0.33, Math.sin(innerAngle) * 0.33);
      innerPetal.rotation.x = innerAngle;
      innerPetal.rotation.y = Math.sin(innerAngle) * -0.12;
      innerPetal.rotation.z = Math.cos(innerAngle) * 0.12;
      nozzleGroup.add(innerPetal);
    }

    // Solid opaque turbine backing plate inside nozzle so you never see through the exhaust
    const nozzleBackplate = new THREE.Mesh(coreDiscGeo, darkNozzleMat);
    nozzleBackplate.position.set(-0.04, 0, 0);
    nozzleGroup.add(nozzleBackplate);

    const coreDisc = new THREE.Mesh(coreDiscGeo, coreDiscMat);
    coreDisc.position.set(-0.08, 0, 0);
    nozzleGroup.add(coreDisc);

    const flameholder = new THREE.Mesh(flameholderRingGeo, flameholderMat);
    flameholder.position.set(-0.14, 0, 0);
    nozzleGroup.add(flameholder);

    const abGroup = new THREE.Group();
    abGroup.position.set(-0.28, 0, 0);
    abGroup.add(new THREE.Mesh(abPlumeGeo, outerFlameMat));
    abGroup.add(new THREE.Mesh(abCoreGeo, innerFlameMat));
    abGroup.add(new THREE.Mesh(abCrossGeo, crossFlameMat));
    nozzleGroup.add(abGroup);
    afterburners.push(abGroup);

    const marker = new THREE.Object3D();
    marker.position.set(-3.86, 0.05, zEngine);
    airframe.add(marker);
    nozzleMarkers.push(marker);
  }

  const engineLight = new THREE.PointLight(0xf59e0b, 1.8, 16, 1.6);
  engineLight.position.set(-4.6, 0.1, 0);
  airframe.add(engineLight);

  // --- 4. Sculpted Cambered Airfoil Wings, Slats, Flaps, Fences, Pylons & Ordnance ---
  const createAirfoilWingGeometry = (
    rootLeadX: number,
    rootTrailX: number,
    tipLeadX: number,
    tipTrailX: number,
    span: number,
    side: 1 | -1,
    rootThick: number,
    tipThick: number,
    camberAmt = 0.025
  ): THREE.BufferGeometry => {
    const spanSegs = 8;
    const chordSegs = 20;
    const ringVerts = (spanSegs + 1) * (chordSegs + 1);
    const rootCapIdx = ringVerts;
    const tipCapIdx = ringVerts + 1;
    const positions = new Float32Array((ringVerts + 2) * 3);
    const uvs = new Float32Array((ringVerts + 2) * 2);
    const indices: number[] = [];

    for (let i = 0; i <= spanSegs; i++) {
      const s = i / spanSegs;
      const leadX = THREE.MathUtils.lerp(rootLeadX, tipLeadX, s);
      const trailX = THREE.MathUtils.lerp(rootTrailX, tipTrailX, s);
      const chord = leadX - trailX;
      const thick = THREE.MathUtils.lerp(rootThick, tipThick, s);
      const z = side * s * span;

      for (let j = 0; j <= chordSegs; j++) {
        const theta = (j / chordSegs) * Math.PI * 2;
        const t = 0.5 * (1 - Math.cos(theta)); // 0 = leading edge, 1 = trailing edge
        const x = leadX - t * chord;
        const camber = camberAmt * 4 * t * (1 - t) * (1 - s * 0.45);
        const halfT =
          thick * (0.5 * Math.sin(theta) * (1.28 - 0.86 * t)) +
          Math.sign(Math.sin(theta)) * 0.005;
        const y = camber + halfT;

        const idx = i * (chordSegs + 1) + j;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;

        uvs[idx * 2] = t;
        uvs[idx * 2 + 1] = s;
      }
    }

    // Root and tip cap centers
    positions[rootCapIdx * 3] = (rootLeadX + rootTrailX) * 0.5;
    positions[rootCapIdx * 3 + 1] = camberAmt * 0.5;
    positions[rootCapIdx * 3 + 2] = 0;
    uvs[rootCapIdx * 2] = 0.5;
    uvs[rootCapIdx * 2 + 1] = 0;

    positions[tipCapIdx * 3] = (tipLeadX + tipTrailX) * 0.5;
    positions[tipCapIdx * 3 + 1] = camberAmt * 0.3;
    positions[tipCapIdx * 3 + 2] = side * span;
    uvs[tipCapIdx * 2] = 0.5;
    uvs[tipCapIdx * 2 + 1] = 1;

    for (let i = 0; i < spanSegs; i++) {
      for (let j = 0; j < chordSegs; j++) {
        const a = i * (chordSegs + 1) + j;
        const b = a + 1;
        const c = a + (chordSegs + 1);
        const d = c + 1;
        if (side === 1) {
          indices.push(a, b, c, b, d, c);
        } else {
          indices.push(a, c, b, b, c, d);
        }
      }
    }

    const tipOffset = spanSegs * (chordSegs + 1);
    for (let j = 0; j < chordSegs; j++) {
      if (side === 1) {
        indices.push(rootCapIdx, j + 1, j);
        indices.push(tipCapIdx, tipOffset + j, tipOffset + j + 1);
      } else {
        indices.push(rootCapIdx, j, j + 1);
        indices.push(tipCapIdx, tipOffset + j + 1, tipOffset + j);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return track(geo);
  };

  // Sculpted Dorsal Spine Fairing bridging Aft Canopy smoothly into Center Engine Bay Deck
  for (const sSide of [-1, 1] as const) {
    const dorsalBridge = new THREE.Mesh(
      createAirfoilWingGeometry(1.55, -2.95, 1.38, -2.98, 0.34, sSide, 0.22, 0.06, 0.0),
      airframeMat
    );
    dorsalBridge.position.set(0, 0.27, 0);
    airframe.add(dorsalBridge);
  }

  // Swept Trapezoidal Weapons Pylon Geometry
  const pylonShape = new THREE.Shape();
  pylonShape.moveTo(0.75, 0);
  pylonShape.lineTo(0.45, -0.26);
  pylonShape.lineTo(-0.72, -0.26);
  pylonShape.lineTo(-0.55, 0);
  pylonShape.closePath();
  const sweptPylonGeo = track(
    new THREE.ExtrudeGeometry(pylonShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    })
  );
  sweptPylonGeo.translate(0, 0, -0.03);

  // Wing boundary-layer airflow fence
  const fenceShape = new THREE.Shape();
  fenceShape.moveTo(0.95, 0);
  fenceShape.lineTo(0.35, 0.14);
  fenceShape.lineTo(-0.85, 0.1);
  fenceShape.lineTo(-0.95, 0);
  fenceShape.closePath();
  const wingFenceGeo = track(
    new THREE.ExtrudeGeometry(fenceShape, { depth: 0.02, bevelEnabled: false })
  );
  wingFenceGeo.translate(0, 0, -0.01);

  // Helper to assemble an AIM-9 / AIM-120 style 3D tactical missile
  const missileTubeGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 2.05, 10));
  missileTubeGeo.rotateZ(Math.PI / 2);
  const missileNoseGeo = track(new THREE.ConeGeometry(0.055, 0.28, 10));
  missileNoseGeo.rotateZ(-Math.PI / 2);
  const missileBandGeo = track(new THREE.CylinderGeometry(0.057, 0.057, 0.08, 10));
  missileBandGeo.rotateZ(Math.PI / 2);
  const missileFinGeo = track(new THREE.BoxGeometry(0.24, 0.015, 0.24));

  const createMissile = (seekerDark: boolean) => {
    const m = new THREE.Group();
    m.add(new THREE.Mesh(missileTubeGeo, missileBodyMat));

    const nose = new THREE.Mesh(
      missileNoseGeo,
      seekerDark ? darkCarbonMat : missileBodyMat
    );
    nose.position.set(1.16, 0, 0);
    m.add(nose);

    const band = new THREE.Mesh(missileBandGeo, yellowBandMat);
    band.position.set(0.68, 0, 0);
    m.add(band);

    for (const fx of [0.55, -0.82]) {
      for (const rotX of [0.785, -0.785]) {
        const fin = new THREE.Mesh(missileFinGeo, darkerGreyMat);
        fin.position.set(fx, 0, 0);
        fin.rotation.x = rotX;
        m.add(fin);
      }
    }
    return m;
  };

  // External drop fuel tank LatheGeometry + stabilizing tail fins
  const tankProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 1.85),
    new THREE.Vector2(0.16, 1.35),
    new THREE.Vector2(0.28, 0.65),
    new THREE.Vector2(0.28, -0.85),
    new THREE.Vector2(0.16, -1.55),
    new THREE.Vector2(0.001, -1.9),
  ];
  const dropTankGeo = track(new THREE.LatheGeometry(tankProfile, 18));
  dropTankGeo.rotateZ(-Math.PI / 2);
  const tankFinGeo = track(new THREE.BoxGeometry(0.42, 0.018, 0.36));

  // Aerodynamic tapered flap-actuator canoes
  const canoeGeo = track(new THREE.ConeGeometry(0.075, 0.95, 10));
  canoeGeo.rotateZ(Math.PI / 2);

  const ailerons: THREE.Mesh[] = [];
  const wingtipMarkers: THREE.Object3D[] = [];
  const tipRailGeo = track(new THREE.BoxGeometry(1.75, 0.075, 0.085));
  const tipLightGeo = track(new THREE.SphereGeometry(0.05, 8, 8));

  for (const side of [-1, 1] as const) {
    // Swept LERX (Leading-Edge Root Extension) blending intake shoulder into wing root
    const lerxGeo = createAirfoilWingGeometry(1.98, 0.72, 1.12, -0.35, 0.36, side, 0.14, 0.11, 0.01);
    const lerx = new THREE.Mesh(lerxGeo, airframeMat);
    lerx.position.set(0, 0.16, side * 0.8);
    airframe.add(lerx);

    // Sculpted Cambered Airfoil Main Wing (thick root -> thin tip, sharp trailing edge)
    const wingGeo = createAirfoilWingGeometry(1.12, -1.92, -1.16, -2.38, 3.72, side, 0.19, 0.075, 0.03);
    const wing = new THREE.Mesh(wingGeo, wingMat);
    wing.position.set(0, 0.14, side * 1.02);
    wing.rotation.x = side * 0.014;
    airframe.add(wing);

    // Titanium Leading-Edge Slat Strip along exact wing sweep
    const slatGeo = createAirfoilWingGeometry(1.15, 0.76, -1.13, -1.36, 3.68, side, 0.14, 0.06, 0.01);
    const slat = new THREE.Mesh(slatGeo, stabMat);
    slat.position.set(0, 0.14, side * 1.04);
    slat.rotation.x = side * 0.014;
    airframe.add(slat);

    // Swept Inboard Trailing-Edge Flap (aligned to wing sweep & dihedral)
    const flapGeo = createAirfoilWingGeometry(-1.92, -2.26, -2.14, -2.44, 1.75, side, 0.055, 0.042, 0.0);
    const flap = new THREE.Mesh(flapGeo, stabMat);
    flap.position.set(0, 0.14, side * 1.04);
    flap.rotation.x = side * 0.014;
    airframe.add(flap);

    // Swept Outboard Aileron pivoted cleanly on its trailing-edge hinge line (x = -2.25)
    const aileronGeo = createAirfoilWingGeometry(0.11, -0.19, -0.11, -0.35, 1.65, side, 0.042, 0.028, 0.0);
    const aileron = new THREE.Mesh(aileronGeo, stabMat);
    aileron.position.set(-2.25, 0.114, side * 2.86);
    aileron.rotation.x = side * 0.014;
    airframe.add(aileron);
    ailerons.push(aileron);

    // Upper-Wing Boundary-Layer Airflow Fence at mid-span
    const fence = new THREE.Mesh(wingFenceGeo, darkerGreyMat);
    fence.position.set(-0.65, 0.17, side * 2.55);
    airframe.add(fence);

    // Underwing aerodynamic flap actuator fairings
    for (const [fx, fz] of [
      [-1.92, 1.72],
      [-2.05, 2.58],
      [-2.18, 3.45],
    ] as const) {
      const canoe = new THREE.Mesh(canoeGeo, darkerGreyMat);
      canoe.position.set(fx, 0.06, side * fz);
      airframe.add(canoe);
    }

    // Swept Inboard Pylon + External Drop Fuel Tank with Cruciform Tail Fins
    const tankPylon = new THREE.Mesh(sweptPylonGeo, darkerGreyMat);
    tankPylon.position.set(-0.65, 0.06, side * 1.92);
    airframe.add(tankPylon);

    const dropTank = new THREE.Mesh(dropTankGeo, airframeMat);
    dropTank.position.set(-0.65, -0.35, side * 1.92);
    airframe.add(dropTank);

    for (const rotX of [0.785, -0.785]) {
      const tFin = new THREE.Mesh(tankFinGeo, darkerGreyMat);
      tFin.position.set(-2.05, -0.35, side * 1.92);
      tFin.rotation.x = rotX;
      airframe.add(tFin);
    }

    // Swept Mid-Wing Pylon + AIM-120 Missile
    const midPylon = new THREE.Mesh(sweptPylonGeo, darkerGreyMat);
    midPylon.position.set(-1.18, 0.04, side * 3.18);
    airframe.add(midPylon);

    const underMissile = createMissile(false);
    underMissile.position.set(-1.15, -0.26, side * 3.18);
    airframe.add(underMissile);

    // Wingtip Launch Rail + AIM-9 Sidewinder
    const rail = new THREE.Mesh(tipRailGeo, darkerGreyMat);
    rail.position.set(-1.68, 0.09, side * 4.78);
    airframe.add(rail);

    const tipMissile = createMissile(true);
    tipMissile.position.set(-1.62, 0.02, side * 4.88);
    airframe.add(tipMissile);

    const marker = new THREE.Object3D();
    marker.position.set(-2.5, 0.09, side * 4.78);
    airframe.add(marker);
    wingtipMarkers.push(marker);

    // Wingtip navigation light
    const navColor = side === -1 ? 0xf43f5e : 0x38bdf8;
    const navBulb = new THREE.Mesh(
      tipLightGeo,
      track(new THREE.MeshBasicMaterial({ color: navColor }))
    );
    navBulb.position.set(-1.15, 0.11, side * 4.78);
    airframe.add(navBulb);
  }

  // --- 5. Swept Airfoil Horizontal Stabilators, Sculpted Twin Tails & Articulated Rudders ---
  const elevators: THREE.Mesh[] = [];
  const rudders: THREE.Mesh[] = [];

  // Streamlined LatheGeometry Tip ECM / RWR Fairing Pod (replaces flat blocky box)
  const ecmPodProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.58),
    new THREE.Vector2(0.024, 0.38),
    new THREE.Vector2(0.048, 0.14),
    new THREE.Vector2(0.052, -0.34),
    new THREE.Vector2(0.036, -0.52),
    new THREE.Vector2(0.001, -0.56),
  ];
  const finPodGeo = track(new THREE.LatheGeometry(ecmPodProfile, 14));
  finPodGeo.rotateZ(-Math.PI / 2);

  const rwrFairingGeo = track(new THREE.ConeGeometry(0.028, 0.28, 10));
  rwrFairingGeo.rotateZ(Math.PI / 2);
  const rudderActuatorGeo = track(new THREE.ConeGeometry(0.024, 0.22, 8));
  rudderActuatorGeo.rotateZ(Math.PI / 2);
  const staticWickGeo = track(new THREE.CylinderGeometry(0.005, 0.008, 0.2, 6));
  staticWickGeo.rotateZ(Math.PI / 2);

  const stingerGeo = track(new THREE.ConeGeometry(0.16, 1.35, 10));
  stingerGeo.rotateZ(Math.PI / 2);

  // Sculpted tapered airfoil vertical stabilizer + articulated rudder + dorsal root collar
  const finAirfoilGeo = createAirfoilWingGeometry(0.95, -0.66, -0.22, -1.16, 1.94, 1, 0.14, 0.056, 0.0);
  const rudderAirfoilGeo = createAirfoilWingGeometry(
    0.18,
    -0.2,
    -0.2,
    -0.44,
    1.46,
    1,
    0.072,
    0.038,
    0.0
  );
  const tailRootStrakeGeo = createAirfoilWingGeometry(
    1.28,
    -1.08,
    0.94,
    -0.84,
    0.18,
    1,
    0.22,
    0.13,
    0.0
  );

  let starboardFinAssembly: THREE.Group | null = null;

  for (const side of [-1, 1] as const) {
    // All-moving horizontal stabilator pivoted around its mid-spar trunnion (x = -3.0)
    const hStabGeo = createAirfoilWingGeometry(0.78, -0.58, -0.32, -1.08, 1.9, side, 0.1, 0.045, 0.0);
    const hStab = new THREE.Mesh(hStabGeo, stabMat);
    hStab.position.set(-3.0, 0.04, side * 0.94);
    hStab.rotation.x = side * 0.03;
    airframe.add(hStab);
    elevators.push(hStab);

    // Tall canted F-15/F-22 vertical tail assembly
    const finAssembly = new THREE.Group();
    finAssembly.position.set(-2.52, 0.34, side * 0.74);
    finAssembly.rotation.x = side * 0.055;
    airframe.add(finAssembly);
    if (side === 1) {
      starboardFinAssembly = finAssembly;
    }

    // Blended dorsal root strake fillet anchoring fin cleanly to titanium nacelle deck
    const strake = new THREE.Mesh(tailRootStrakeGeo, darkerGreyMat);
    strake.position.set(0, -0.04, 0);
    strake.rotation.x = -Math.PI / 2;
    finAssembly.add(strake);

    // Main swept tapered airfoil vertical stabilizer
    const fin = new THREE.Mesh(finAirfoilGeo, tailFinMat);
    fin.rotation.x = -Math.PI / 2;
    finAssembly.add(fin);

    // Separated articulated trailing-edge rudder surface
    const rudder = new THREE.Mesh(rudderAirfoilGeo, darkerGreyMat);
    rudder.position.set(-0.92, 0.22, 0);
    rudder.rotation.x = -Math.PI / 2;
    finAssembly.add(rudder);
    rudders.push(rudder);

    // Rudder hydraulic actuator fairings along hinge seam
    for (const [ax, ay] of [
      [-0.78, 0.45],
      [-0.91, 0.96],
      [-1.03, 1.46],
    ] as const) {
      const act = new THREE.Mesh(rudderActuatorGeo, airframeMat);
      act.position.set(ax, ay, 0);
      finAssembly.add(act);
    }

    // Streamlined ogive Tip ECM pod + sleek RWR tail warning fairings
    const pod = new THREE.Mesh(finPodGeo, darkerGreyMat);
    pod.position.set(-0.7, 1.94, 0);
    finAssembly.add(pod);

    const rwrUpper = new THREE.Mesh(rwrFairingGeo, titaniumNacelleMat);
    rwrUpper.position.set(-1.26, 1.78, 0);
    finAssembly.add(rwrUpper);

    const rwrLower = new THREE.Mesh(rwrFairingGeo, darkerGreyMat);
    rwrLower.scale.set(0.85, 0.85, 0.85);
    rwrLower.position.set(-1.14, 1.56, 0);
    finAssembly.add(rwrLower);

    // Trailing static-discharge wicks
    for (const [wx, wy] of [
      [-1.34, 1.94],
      [-1.38, 1.38],
      [-1.24, 0.72],
    ] as const) {
      const wick = new THREE.Mesh(staticWickGeo, darkCarbonMat);
      wick.position.set(wx, wy, 0);
      finAssembly.add(wick);
    }

    // Aft ECM tail stinger boom outboard of nozzle
    const stinger = new THREE.Mesh(stingerGeo, airframeMat);
    stinger.position.set(-3.92, 0.07, side * 1.02);
    airframe.add(stinger);
  }

  // Tail White Strobe Light mounted cleanly aft of starboard ECM tip pod
  const strobeBulb = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.036, 8, 8)),
    track(new THREE.MeshBasicMaterial({ color: 0xe0f2fe }))
  );
  strobeBulb.position.set(-1.28, 1.94, 0);
  (starboardFinAssembly ?? airframe).add(strobeBulb);

  const strobeHaloMat = track(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const strobeHalo = new THREE.Sprite(strobeHaloMat);
  strobeHalo.scale.set(0.85, 0.85, 1);
  strobeHalo.position.copy(strobeBulb.position);
  (starboardFinAssembly ?? airframe).add(strobeHalo);

  // --- 6. Detailed Tricycle Landing Gear (Oleo Struts, Torque Links & Bay Doors) ---
  const gearGroup = new THREE.Group();
  airframe.add(gearGroup);

  const upperStrutGeo = track(new THREE.CylinderGeometry(0.048, 0.048, 0.42, 8));
  const oleoGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 0.28, 8));
  const tireGeo = track(new THREE.CylinderGeometry(0.185, 0.185, 0.12, 16));
  tireGeo.rotateX(Math.PI / 2);
  const rimGeo = track(new THREE.CylinderGeometry(0.095, 0.095, 0.13, 12));
  rimGeo.rotateX(Math.PI / 2);
  const doorGeo = track(new THREE.BoxGeometry(0.65, 0.04, 0.26));

  const gearDoors: THREE.Mesh[] = [];

  const makeGearLeg = (x: number, y: number, z: number, scale = 1, isNose = false) => {
    const leg = new THREE.Group();
    leg.position.set(x, y, z);

    const upper = new THREE.Mesh(upperStrutGeo, darkerGreyMat);
    upper.position.y = -0.21 * scale;
    upper.scale.setScalar(scale);
    leg.add(upper);

    const oleo = new THREE.Mesh(oleoGeo, chromeStrutMat);
    oleo.position.y = -0.46 * scale;
    oleo.scale.setScalar(scale);
    leg.add(oleo);

    const tire = new THREE.Mesh(tireGeo, darkCarbonMat);
    tire.position.y = -0.58 * scale;
    tire.scale.setScalar(scale);
    leg.add(tire);

    const rim = new THREE.Mesh(rimGeo, missileBodyMat);
    rim.position.y = -0.58 * scale;
    rim.scale.setScalar(scale);
    leg.add(rim);

    if (isNose) {
      const lamp = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10)),
        track(new THREE.MeshBasicMaterial({ color: 0xfef9c3 }))
      );
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(0.08, -0.35 * scale, 0);
      leg.add(lamp);
    }

    const door = new THREE.Mesh(doorGeo, airframeMat);
    door.position.set(x, y - 0.12, z + (z >= 0 ? 0.18 : -0.18));
    door.rotation.x = z >= 0 ? 1.25 : -1.25;
    gearGroup.add(door);
    gearDoors.push(door);

    gearGroup.add(leg);
    return leg;
  };

  const noseGear = makeGearLeg(2.65, -0.38, 0, 0.95, true);
  const leftGear = makeGearLeg(-0.55, -0.34, -0.92, 1.0, false);
  const rightGear = makeGearLeg(-0.55, -0.34, 0.92, 1.0, false);

  const centerNozzleMarker = new THREE.Object3D();
  centerNozzleMarker.position.set(-3.86, 0.05, 0);
  airframe.add(centerNozzleMarker);

  // Enable crisp real-time aircraft shadow on runway during takeoff
  airframe.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = obj.material as THREE.Material;
      if (!mat.transparent) {
        obj.castShadow = true;
      }
    }
  });

  return {
    root,
    airframe,
    nozzleTipWorld: (target: THREE.Vector3) => centerNozzleMarker.getWorldPosition(target),
    nozzlePortWorld: (target: THREE.Vector3) => nozzleMarkers[0].getWorldPosition(target),
    nozzleStarboardWorld: (target: THREE.Vector3) => nozzleMarkers[1].getWorldPosition(target),
    wingtipPortWorld: (target: THREE.Vector3) => wingtipMarkers[0].getWorldPosition(target),
    wingtipStarboardWorld: (target: THREE.Vector3) => wingtipMarkers[1].getWorldPosition(target),
    update: ({ dt, time, thrust, rollInput, pitchInput, gearDown, crashed }) => {
      root.visible = !crashed;
      if (crashed) return;

      const fanSpeed = (14 + thrust * 32) * dt;
      for (const fan of turbineFans) {
        fan.rotation.x += fanSpeed;
      }

      const targetAileron = THREE.MathUtils.clamp(rollInput * 0.35, -0.4, 0.4);
      ailerons[0].rotation.z = THREE.MathUtils.lerp(ailerons[0].rotation.z, targetAileron, 0.2);
      ailerons[1].rotation.z = THREE.MathUtils.lerp(ailerons[1].rotation.z, -targetAileron, 0.2);

      const targetElevator = THREE.MathUtils.clamp(pitchInput * 0.22, -0.3, 0.3);
      elevators[0].rotation.z = THREE.MathUtils.lerp(elevators[0].rotation.z, targetElevator, 0.18);
      elevators[1].rotation.z = THREE.MathUtils.lerp(elevators[1].rotation.z, targetElevator, 0.18);

      const targetRudder = THREE.MathUtils.clamp(-rollInput * 0.08, -0.1, 0.1);
      for (const rudder of rudders) {
        rudder.rotation.z = THREE.MathUtils.lerp(rudder.rotation.z, targetRudder, 0.15);
      }

      const retracted = 1 - THREE.MathUtils.clamp(gearDown, 0, 1);
      gearGroup.visible = gearDown > 0.03;
      noseGear.rotation.z = -retracted * 1.45;
      leftGear.rotation.z = retracted * 1.45;
      rightGear.rotation.z = retracted * 1.45;
      gearDoors[0].rotation.x = 1.25 * gearDown;
      gearDoors[1].rotation.x = -1.25 * gearDown;
      gearDoors[2].rotation.x = 1.25 * gearDown;

      const flicker = 0.94 + Math.sin(time * 58) * 0.05 + Math.cos(time * 41) * 0.035;
      const abPower = THREE.MathUtils.smoothstep(thrust, 0.18, 1.25);
      const flameLen = (0.16 + abPower * 1.18) * flicker;
      const flameRadius = 0.72 + abPower * 0.34;
      for (const ab of afterburners) {
        ab.scale.set(flameLen, flameRadius, flameRadius);
      }
      abUniforms.uTime.value = time;
      abUniforms.uThrust.value = thrust;
      engineLight.intensity = (0.45 + abPower * 2.6) * flicker;
      coreDiscMat.color.setHex(thrust > 0.6 ? 0xfef3c7 : 0xea580c);

      const strobeCycle = time % 1.4;
      const strobeOn =
        (strobeCycle > 0.0 && strobeCycle < 0.07) ||
        (strobeCycle > 0.14 && strobeCycle < 0.21);
      strobeHaloMat.opacity = strobeOn ? 0.9 : 0.0;
    },
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
