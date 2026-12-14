import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Camera, Crosshair, Fuel, Gauge, Grid2x2, Navigation, Signal, Sparkles } from 'lucide-react';
import type { GamePhase } from '../types/game';
import { createFighterJet } from '../three/planeModel';
import { createSoftGlowTexture, createWorldEnvironment } from '../three/worldEnvironment';
import { createEffectsSystem } from '../three/effectsSystem';

interface AviatorCanvas3DProps {
  phase: GamePhase;
  multiplier: number;
  countdownMs: number;
  elapsedMs: number;
  crashPoint: number | null;
}

type CameraMode = 'auto' | 'chase' | 'cinematic' | 'tail';

const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'chase', label: 'Chase' },
  { id: 'cinematic', label: 'Side' },
  { id: 'tail', label: 'Top' },
];

export const AviatorCanvas3D: React.FC<AviatorCanvas3DProps> = ({
  phase,
  multiplier,
  countdownMs,
  elapsedMs,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? 'auto' : 'chase'
  );
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextKey, setContextKey] = useState(0);
  const [telemetry, setTelemetry] = useState({
    altFt: 0,
    altKm: 0,
    mach: 0.0,
    fuelPct: 100,
    inSpace: false,
  });

  const stateRef = useRef({ phase, multiplier, countdownMs, elapsedMs });
  const cameraModeRef = useRef<CameraMode>(cameraMode);

  useEffect(() => {
    stateRef.current = { phase, multiplier, countdownMs, elapsedMs };
  }, [phase, multiplier, countdownMs, elapsedMs]);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError('WebGL 3D context is unavailable on this device.');
      return;
    }

    setWebglError(null);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fog = new THREE.FogExp2(0xa6d8fc, 0.00058);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      52,
      Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight),
      0.85,
      2900
    );

    // --- Bright Crisp Daylight Sun & Clear Ocean Sky Bounce ---
    const hemiLight = new THREE.HemisphereLight(0x8fd0ff, 0x2c4b6e, 1.05);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff8e6, 3.35);
    sunLight.position.set(48, 52, 56);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 140;
    sunLight.shadow.camera.left = -16;
    sunLight.shadow.camera.right = 16;
    sunLight.shadow.camera.top = 16;
    sunLight.shadow.camera.bottom = -16;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.035;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.58);
    rimLight.position.set(-40, 26, -45);
    scene.add(rimLight);

    // --- Crisp Daylight Ocean Sky Dome PMREM Reflections (built once) ---
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vDir;
          void main() {
            float y = vDir.y;
            vec3 sky = mix(vec3(0.42, 0.72, 0.96), vec3(0.10, 0.34, 0.68), smoothstep(0.0, 0.8, max(0.0, y)));
            vec3 hor = vec3(0.75, 0.90, 0.99);
            vec3 sea = vec3(0.10, 0.25, 0.42);
            vec3 col = y >= 0.0 ? mix(hor, sky, smoothstep(0.0, 0.32, y)) : mix(hor * 0.68, sea, smoothstep(0.0, -0.35, y));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    envScene.add(envDome);
    const envSun = new THREE.Mesh(
      new THREE.SphereGeometry(7, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb })
    );
    envSun.position.set(24, 26, 28);
    envScene.add(envSun);
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    envSun.geometry.dispose();
    (envSun.material as THREE.Material).dispose();
    envDome.geometry.dispose();
    (envDome.material as THREE.Material).dispose();
    pmrem.dispose();

    // --- World, Jet, Effects ---
    const glowTexture = createSoftGlowTexture();
    const world = createWorldEnvironment(scene, glowTexture);
    const jet = createFighterJet(glowTexture);
    scene.add(jet.root);
    const effects = createEffectsSystem(scene);

    // --- Resize Handling & WebGL Context Recovery ---
    let lastW = 0;
    let lastH = 0;
    let readyToRender = false;
    let contextLost = false;
    let rafId = 0;

    const handleResize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w < 2 || h < 2) return;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (readyToRender && !contextLost) {
        renderer.render(scene, camera);
      }
    };
    handleResize();
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(host);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      cancelAnimationFrame(rafId);
    };
    const handleContextRestored = () => {
      setContextKey((k) => k + 1);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // --- Pre-allocated Scratch Vectors & Mid-Round Join Initializer ---
    const computeFlightKinematics = (sec: number, mult: number) => {
      const rollDuration = 3.7;
      const rollProgress = THREE.MathUtils.clamp(sec / rollDuration, 0, 1);
      const vrRotate = THREE.MathUtils.smoothstep(sec, 2.95, 3.72);
      const liftoffPhase = THREE.MathUtils.smoothstep(sec, 3.68, 5.55);
      const climbBlend = THREE.MathUtils.smoothstep(sec, 4.45, 7.2);
      const rawClimb = Math.log(Math.max(1, mult)) / Math.log(24);
      const climbProgress = THREE.MathUtils.clamp(rawClimb, 0, 1);
      const extraOrbit = Math.max(0, rawClimb - 1) * 90;
      const accelCurve = 0.22 * rollProgress + 0.78 * rollProgress * rollProgress;
      const targetSpeed =
        sec < rollDuration
          ? THREE.MathUtils.lerp(0, 86, accelCurve)
          : 86 + liftoffPhase * 18 + climbProgress * 64 + Math.max(0, rawClimb - 1) * 28;
      const baseY =
        1.75 +
        vrRotate * 0.1 +
        Math.pow(liftoffPhase, 1.85) * 18.0 +
        climbBlend * (Math.pow(climbProgress, 1.05) * 265.0 + extraOrbit);
      const targetX = 2 + rollProgress * 11 + liftoffPhase * 8;
      return {
        rollProgress,
        vrRotate,
        liftoffPhase,
        climbBlend,
        climbProgress,
        targetSpeed,
        baseY,
        targetX,
      };
    };

    const initState = stateRef.current;
    const initFlying = initState.phase === 'FLYING';
    const initSec = Math.max(0, initState.elapsedMs / 1000);
    const initKin = computeFlightKinematics(initSec, initState.multiplier);

    const planePos = new THREE.Vector3(
      initFlying ? initKin.targetX : 2,
      initFlying ? initKin.baseY : 1.75,
      0
    );
    const nozzlePos = new THREE.Vector3();
    const nozzlePortPos = new THREE.Vector3();
    const nozzleStbdPos = new THREE.Vector3();
    const portTipPos = new THREE.Vector3();
    const stbdTipPos = new THREE.Vector3();
    const initDesktopRight = camera.aspect >= 1.25;
    const initPullback =
      camera.aspect < 1.45
        ? THREE.MathUtils.clamp(1.45 / Math.max(camera.aspect, 0.72), 1, 1.42)
        : 1.0;
    const smoothTrackPos = planePos.clone();
    const targetCamOffset = new THREE.Vector3();
    const smoothCamOffset = new THREE.Vector3(
      -(initFlying ? 11.4 : 12.2) * initPullback,
      (initFlying ? 3.4 : 3.0) * (1 + (initPullback - 1) * 0.45),
      initDesktopRight ? (initFlying ? -0.8 : -2.4) : initFlying ? 2.2 : 0
    );
    const targetLookOffset = new THREE.Vector3();
    const smoothLookOffset = new THREE.Vector3(
      initDesktopRight ? (initFlying ? 12.5 : 18) : 1.0,
      initDesktopRight ? 0.35 : 0.28,
      initDesktopRight ? (initFlying ? -6.2 : -3.8) : 0
    );
    const lookTargetWorld = new THREE.Vector3();
    const spaceFogColor = new THREE.Color(0x02040b);

    let lastTime = performance.now();
    let elapsedTotal = 0;
    let prevPhase: GamePhase = initState.phase;
    let gearDown = initFlying && initKin.baseY > 4.6 ? 0 : 1;
    let curRollProgress = initFlying ? initKin.rollProgress : 0;
    let curFlightSec = initFlying ? initSec : 0;
    let speedX = initFlying ? initKin.targetSpeed : 0;
    let pitch = initFlying ? 0.015 + initKin.vrRotate * 0.145 + initKin.liftoffPhase * 0.1 : 0.015;
    let roll = 0;
    let yaw = 0;
    let crashFlash = 0;
    let camShake = 0;
    let blastFovKick = 0;
    let telemetryTimer = 0;
    let flightStartTime = initFlying ? -initSec : 0;

    const animate = (now: number) => {
      if (contextLost) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.05);
      lastTime = now;
      elapsedTotal += dt;

      const {
        phase: curPhase,
        multiplier: curMult,
        countdownMs: curCountdown,
        elapsedMs: curElapsed,
      } = stateRef.current;

      // Phase transition hooks
      if (curPhase === 'BETTING' && prevPhase !== 'BETTING') {
        world.resetRunway();
        effects.resetAll();
        planePos.set(2, 1.75, 0);
        gearDown = 1;
        curRollProgress = 0;
        curFlightSec = 0;
        speedX = 0;
        pitch = 0.015;
        roll = 0;
        yaw = 0;
        crashFlash = 0;
        camShake = 0;
        blastFovKick = 0;
      } else if (curPhase === 'FLYING' && prevPhase !== 'FLYING') {
        effects.resetAll();
        flightStartTime = elapsedTotal;
      } else if (curPhase === 'CRASHED' && prevPhase !== 'CRASHED') {
        effects.spawnExplosion(planePos, speedX);
        crashFlash = 1.0;
        camShake = 1.75;
        blastFovKick = 8.5;
      }
      prevPhase = curPhase;

      let thrust = 0.2;
      let rollInput = 0;
      let pitchInput = 0;

      if (curPhase === 'BETTING') {
        // Spool up afterburner in final 1.8s before takeoff (slight oleo squat against holdback bar)
        const spool = THREE.MathUtils.clamp((1800 - curCountdown) / 1800, 0, 1);
        thrust = 0.2 + spool * 0.72;
        gearDown = 1;
        curRollProgress = 0;
        curFlightSec = 0;
        speedX = THREE.MathUtils.lerp(speedX, 0, 1 - Math.exp(-dt * 8));

        const idleShake = spool * 0.028;
        planePos.set(
          2 + spool * 0.14,
          1.75 - spool * 0.028 + Math.sin(elapsedTotal * 26) * idleShake,
          Math.sin(elapsedTotal * 19) * idleShake * 0.4
        );
        pitch = 0.015 - spool * 0.008;
        roll = 0;
        yaw = 0;
      } else if (curPhase === 'FLYING') {
        const flightSec = Math.max(curElapsed / 1000, elapsedTotal - flightStartTime);
        curFlightSec = flightSec;
        const {
          rollProgress,
          vrRotate,
          liftoffPhase,
          climbProgress,
          targetSpeed,
          baseY,
          targetX: targetPlaneX,
        } = computeFlightKinematics(flightSec, curMult);
        curRollProgress = rollProgress;

        speedX = THREE.MathUtils.lerp(speedX, targetSpeed, 1 - Math.exp(-dt * 4.2));

        // Wheels planted on carrier deck during ~3.7s run with deck-plate rumble, then smooth bow climb
        const deckRumble =
          (1 - liftoffPhase) * Math.sin(elapsedTotal * 44) * Math.min(1, speedX / 65) * 0.02;
        const targetY =
          baseY +
          deckRumble +
          liftoffPhase * Math.sin(elapsedTotal * 1.35) * (0.3 + climbProgress * 0.85);

        // Fly rock-steady down deck centerline & off carrier bow before smooth lateral banking
        const lateralAllowed = THREE.MathUtils.smoothstep(flightSec, 5.0, 6.8);
        const targetZ =
          lateralAllowed *
          (Math.sin(elapsedTotal * 0.62) * 5.2 + Math.cos(elapsedTotal * 0.31) * 2.2);

        const prevY = planePos.y;
        const prevZ = planePos.z;

        planePos.x = THREE.MathUtils.lerp(planePos.x, targetPlaneX, 1 - Math.exp(-dt * 2.6));
        planePos.y = THREE.MathUtils.lerp(planePos.y, targetY, 1 - Math.exp(-dt * 3.8));
        planePos.z = THREE.MathUtils.lerp(planePos.z, targetZ, 1 - Math.exp(-dt * 2.6));

        const derivDt = Math.max(dt, 0.008);
        const vy = (planePos.y - prevY) / derivDt;
        const vz = (planePos.z - prevZ) / derivDt;

        // Retract landing gear smoothly after positive climb rate above bow
        if (planePos.y > 4.6) {
          gearDown = Math.max(0, gearDown - dt * 1.15);
        }

        // Level during carrier sprint, crisp Vr nose rotation at bow (~2.95s), then steady climb
        const targetPitch = THREE.MathUtils.clamp(
          0.015 + vrRotate * 0.145 + liftoffPhase * 0.1 + vy * 0.014,
          0.015,
          0.42
        );
        const targetRoll = THREE.MathUtils.clamp(vz * 0.075, -0.52, 0.52);
        const targetYaw = THREE.MathUtils.clamp(-vz * 0.022, -0.18, 0.18);

        pitchInput = (targetPitch - pitch) * 4;
        rollInput = targetRoll;

        pitch = THREE.MathUtils.lerp(pitch, targetPitch, 1 - Math.exp(-dt * 4.0));
        roll = THREE.MathUtils.lerp(roll, targetRoll, 1 - Math.exp(-dt * 4.5));
        yaw = THREE.MathUtils.lerp(yaw, targetYaw, 1 - Math.exp(-dt * 4.5));

        thrust = 0.85 + rollProgress * 0.15 + Math.min(0.5, climbProgress * 0.5);

        // Tactile deck-plate rumble during fast ground roll + high-Mach airframe micro-shake
        if (liftoffPhase < 0.95 && speedX > 10) {
          camShake = Math.max(camShake, (1 - liftoffPhase) * Math.min(1, speedX / 86) * 0.11);
        }
        if (curMult > 3) {
          camShake = Math.max(camShake, Math.min(0.18, (curMult - 3) * 0.015));
        }
      } else {
        // CRASHED
        speedX = THREE.MathUtils.lerp(speedX, 8, dt * 1.5);
        thrust = 0;
      }

      // Apply transform to 3D fighter jet
      jet.root.position.copy(planePos);
      jet.root.rotation.order = 'YXZ';
      jet.root.rotation.y = yaw;
      jet.root.rotation.z = pitch;
      jet.airframe.rotation.x = roll;

      jet.update({
        dt,
        time: elapsedTotal,
        thrust,
        rollInput,
        pitchInput,
        gearDown,
        crashed: curPhase === 'CRASHED',
      });

      // Emit exhaust from both twin nozzles & 3D trails when flying
      if (curPhase === 'FLYING') {
        jet.root.updateMatrixWorld(true);
        jet.nozzleTipWorld(nozzlePos);
        jet.nozzlePortWorld(nozzlePortPos);
        jet.nozzleStarboardWorld(nozzleStbdPos);
        jet.wingtipPortWorld(portTipPos);
        jet.wingtipStarboardWorld(stbdTipPos);

        effects.pushTrailPoint(nozzlePos, portTipPos, stbdTipPos);
        effects.emitExhaust(nozzlePortPos, speedX, curMult);
        effects.emitExhaust(nozzleStbdPos, speedX, curMult);
      }

      // Decay flash, shake & blast FOV kick
      crashFlash = Math.max(0, crashFlash - dt * 1.6);
      camShake = Math.max(0, camShake - dt * 1.9);
      blastFovKick = Math.max(0, blastFovKick - dt * 11.0);

      // Keep bright daylight directional shadow centered on aircraft
      sunLight.position.set(planePos.x + 48, planePos.y + 52, planePos.z + 56);
      sunLight.target.position.copy(planePos);

      // Update 3D world & fog color (bright daylight horizon haze -> dark space)
      world.update({
        dt,
        time: elapsedTotal,
        planePos,
        speedX,
        multiplier: curMult,
        phase: curPhase,
        crashFlash,
      });
      const spaceBlend = world.getSpaceBlend();
      fog.color.copy(world.getHorizonColor()).lerp(spaceFogColor, spaceBlend);
      fog.density = THREE.MathUtils.lerp(0.00058, 0.00012, spaceBlend);

      // Update particles, trails, shockwave & pitch-aligned airflow
      effects.update(
        dt,
        speedX,
        curMult,
        planePos,
        camera,
        pitch,
        yaw,
        curPhase === 'FLYING'
      );

      // --- Dynamic Video-Game Camera (plane-locked tracking + relative offset glide) ---
      const isDesktopWide = camera.aspect >= 1.25;
      const narrowPullback =
        camera.aspect < 1.45
          ? THREE.MathUtils.clamp(1.45 / Math.max(camera.aspect, 0.72), 1, 1.42)
          : 1.0;
      const mode = cameraModeRef.current;

      if (curPhase === 'BETTING') {
        if (isDesktopWide) {
          targetCamOffset.set(-13.0, 3.4, -2.4);
          targetLookOffset.set(18, 0.35, -3.8);
        } else if (mode === 'auto') {
          const az = Math.sin(elapsedTotal * 0.42) * 0.36;
          const r = 11.2 * narrowPullback;
          targetCamOffset.set(-Math.cos(az) * r, 2.85 * (1 + (narrowPullback - 1) * 0.3), Math.sin(az) * r);
          targetLookOffset.set(1.0, 0.28, 0);
        } else {
          targetCamOffset.set(-11.4 * narrowPullback, 3.0 * (1 + (narrowPullback - 1) * 0.3), 0);
          targetLookOffset.set(1.2, 0.28, 0);
        }
      } else if (mode === 'auto') {
        // Continuous spherical polar sweep behind/beside jet so transition never clips & plane stays centered
        const flightTime = curFlightSec;
        const deckBlend = THREE.MathUtils.smoothstep(flightTime, 3.8, 5.2);
        const orbitT = Math.max(0, flightTime - 3.8);
        const azRear = Math.sin(flightTime * 0.6) * 0.14;
        const azCruise = Math.sin(orbitT * 0.42) * 1.05;
        const az = THREE.MathUtils.lerp(azRear, azCruise, deckBlend);
        const elev = THREE.MathUtils.lerp(
          0.21,
          0.2 + 0.19 * (0.5 + 0.5 * Math.cos(orbitT * 0.54)),
          deckBlend
        );
        const radius =
          THREE.MathUtils.lerp(11.0, 11.4 + 2.0 * Math.abs(Math.sin(orbitT * 0.42)), deckBlend) *
          narrowPullback;
        const cosE = Math.cos(elev);

        targetCamOffset.set(
          -Math.cos(az) * cosE * radius,
          Math.sin(elev) * radius,
          (isDesktopWide ? -1.4 : 0) + Math.sin(az) * cosE * radius
        );
        targetLookOffset.set(
          isDesktopWide ? 3.5 * Math.cos(az) - 2.2 * Math.abs(Math.sin(az)) : 1.0,
          0.28,
          isDesktopWide ? -4.2 * Math.cos(az) : 0
        );
      } else if (mode === 'cinematic') {
        targetCamOffset.set(
          -(isDesktopWide ? 6.2 : 5.2 * narrowPullback),
          2.5 * (1 + (narrowPullback - 1) * 0.25),
          (isDesktopWide ? 16.5 : 14.5) * narrowPullback
        );
        targetLookOffset.set(isDesktopWide ? -3.4 : 0.9, 0.28, 0);
      } else if (mode === 'tail') {
        targetCamOffset.set(
          -10.8 * narrowPullback,
          (isDesktopWide ? 3.4 : 4.8) * (1 + (narrowPullback - 1) * 0.3),
          isDesktopWide ? -2.6 : 0
        );
        targetLookOffset.set(isDesktopWide ? 12.0 : 1.0, isDesktopWide ? 0.8 : 0.28, isDesktopWide ? -3.8 : 0);
      } else {
        // 'chase': right-aligned on desktop; dead-center middle on mobile
        const climbTilt = THREE.MathUtils.clamp((planePos.y - 1.75) / 160, 0, 1);
        const camY = THREE.MathUtils.lerp(
          2.48,
          4.1,
          THREE.MathUtils.clamp((planePos.y - 1.75) / 18, 0, 1)
        );
        targetCamOffset.set(
          -(isDesktopWide ? 11.8 : 10.4 * narrowPullback),
          camY * (1 + (narrowPullback - 1) * 0.35),
          isDesktopWide ? -0.8 : 2.1
        );
        targetLookOffset.set(
          isDesktopWide ? 15.5 : 1.0,
          isDesktopWide ? THREE.MathUtils.lerp(-0.6, 1.2, climbTilt) : 0.28,
          isDesktopWide ? -6.2 : 0
        );
      }

      // Tightly track planePos so steep climb & lateral weave NEVER leave camera behind
      smoothTrackPos.lerp(planePos, 1 - Math.exp(-dt * 20));
      const isDeckRoll = curPhase === 'FLYING' && planePos.y < 3.0;
      const offsetLerp = 1 - Math.exp(-dt * (isDeckRoll ? 3.2 : mode === 'auto' ? 2.8 : 4.8));
      smoothCamOffset.lerp(targetCamOffset, offsetLerp);
      smoothLookOffset.lerp(targetLookOffset, offsetLerp);

      camera.position.copy(smoothTrackPos).add(smoothCamOffset);
      if (camShake > 0.005) {
        const s = camShake * 0.55;
        camera.position.x += (Math.random() - 0.5) * s;
        camera.position.y += (Math.random() - 0.5) * s;
        camera.position.z += (Math.random() - 0.5) * s;
      }
      lookTargetWorld.copy(smoothTrackPos).add(smoothLookOffset);
      camera.lookAt(lookTargetWorld);

      // Dynamic FOV widens with speed + narrow-aspect compensation + blast kick on crash
      const narrowFovBoost =
        camera.aspect < 1.45
          ? THREE.MathUtils.clamp((1.45 - camera.aspect) * 16, 0, 10)
          : 0;
      const targetFov =
        (curPhase === 'FLYING'
          ? 50 + THREE.MathUtils.clamp((curMult - 1) * 1.4, 0, 16)
          : 48) +
        narrowFovBoost +
        blastFovKick;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 4));
        camera.updateProjectionMatrix();
      }

      // Throttled HUD telemetry update (~10Hz, zero per-frame React churn)
      telemetryTimer += dt;
      if (telemetryTimer >= 0.1) {
        telemetryTimer = 0;
        const altKm = Number(Math.max(0, (planePos.y - 1.85) * 0.55).toFixed(1));
        const altFt = Math.max(0, Math.round(altKm * 3280.84));
        const mach =
          curPhase === 'BETTING'
            ? 0
            : curRollProgress < 1
            ? Number((Math.pow(curRollProgress, 1.25) * 0.3).toFixed(2))
            : Number((0.3 + Math.max(0, speedX - 86) / 36).toFixed(2));
        const inSpace = altKm >= 100;
        const fuelPct =
          curPhase === 'BETTING'
            ? 100
            : Math.max(12, Math.round(100 - Math.min(88, Math.log(Math.max(1, curMult)) * 18)));
        setTelemetry((prev) =>
          prev.altFt === altFt &&
          prev.altKm === altKm &&
          prev.mach === mach &&
          prev.fuelPct === fuelPct &&
          prev.inSpace === inSpace
            ? prev
            : { altFt, altKm, mach, fuelPct, inSpace }
        );
      }

      readyToRender = true;
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      effects.dispose();
      jet.dispose();
      world.dispose();
      glowTexture.dispose();
      envRT.dispose();
      renderer.dispose();
    };
  }, [contextKey]);

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#070b14] text-xs text-slate-400">
        {webglError}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full select-none">
      <div ref={hostRef} className="h-full w-full" />

      {/* Bottom HUD Row: Chamfered Telemetry (ALT / SPD / FUEL) + Camera Controls (Desktop offset leaves left bottom clear for Live Bets pill) */}
      <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex flex-wrap items-center justify-between gap-1.5 sm:inset-x-3 sm:bottom-3 sm:gap-2 lg:left-[395px] xl:left-[430px]">
        {/* Military Chamfered Telemetry Pill */}
        <div className="drop-shadow-[0_4px_12px_rgba(2,6,23,0.75)]">
          <div className="hud-chamfer-sm bg-gradient-to-r from-sky-400/55 via-slate-500/40 to-sky-400/55 p-[1px]">
            <div className="hud-chamfer-sm hud-core-dark flex items-center gap-1.5 px-2 py-1 text-[9px] backdrop-blur-md sm:gap-3 sm:px-3.5 sm:py-1.5 sm:text-[11px]">
              <div className="flex items-center gap-1 sm:gap-1.5">
                <Signal className="h-2.5 w-2.5 text-sky-400 sm:h-3 sm:w-3" />
                <span className="text-[8px] font-bold uppercase tracking-wider text-slate-300 sm:text-[10px]">
                  ALT
                </span>
                <span className="font-mono-num font-extrabold whitespace-nowrap text-sky-300">
                  {telemetry.altKm >= 30.5
                    ? `${telemetry.altKm.toFixed(1)} km`
                    : `${telemetry.altFt.toLocaleString()} ft`}
                </span>
                {telemetry.inSpace && (
                  <span className="rounded bg-cyan-500/25 px-1 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-cyan-200 sm:text-[9px]">
                    SPACE
                  </span>
                )}
              </div>

              <span className="h-3 w-px bg-slate-600/70" />

              <div className="flex items-center gap-1 sm:gap-1.5">
                <Gauge className="h-2.5 w-2.5 text-sky-400 sm:h-3 sm:w-3" />
                <span className="text-[8px] font-bold uppercase tracking-wider text-slate-300 sm:text-[10px]">
                  SPD
                </span>
                <span className="font-mono-num font-extrabold whitespace-nowrap text-white">
                  M {telemetry.mach.toFixed(2)}
                </span>
              </div>

              <span className="hidden h-3 w-px bg-slate-600/70 sm:inline-block" />

              <div className="hidden items-center gap-1.5 sm:flex">
                <Fuel className="h-3 w-3 text-sky-400" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  FUEL
                </span>
                <span className="font-mono-num font-extrabold whitespace-nowrap text-emerald-300">
                  {telemetry.fuelPct}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Video-Game Camera Selector Pill */}
        <div className="pointer-events-auto ml-auto drop-shadow-[0_4px_12px_rgba(2,6,23,0.75)]">
          <div className="hud-chamfer-sm bg-gradient-to-r from-sky-400/55 via-slate-500/40 to-sky-400/55 p-[1px]">
            <div className="hud-chamfer-sm hud-core-dark flex items-center gap-0.5 p-0.5 backdrop-blur-md sm:gap-1 sm:p-1">
              <span className="hidden items-center gap-1 px-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300 sm:inline-flex">
                <Camera className="h-3 w-3 text-sky-400" />
                CAM
              </span>
              {CAMERA_MODES.map((m) => {
                const Icon =
                  m.id === 'auto'
                    ? Sparkles
                    : m.id === 'chase'
                    ? Crosshair
                    : m.id === 'cinematic'
                    ? Grid2x2
                    : Navigation;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCameraMode(m.id)}
                    className={`hud-chamfer-sm flex cursor-pointer items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-bold whitespace-nowrap transition sm:gap-1 sm:px-2.5 sm:py-1 sm:text-[11px] ${
                      cameraMode === m.id
                        ? 'bg-gradient-to-b from-sky-500 to-blue-700 text-white shadow-[inset_0_1px_0_rgba(186,230,253,0.4),0_0_12px_rgba(56,189,248,0.55)]'
                        : 'text-slate-300 hover:bg-sky-500/15 hover:text-white'
                    }`}
                  >
                    <Icon className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
