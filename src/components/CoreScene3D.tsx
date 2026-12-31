import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AgentConfig, AgentMessage, CoreState } from '../core/types';

interface CoreScene3DProps {
  coreState: CoreState;
  agents: AgentConfig[];
  activeAgentIds: string[];
  selectedAgentId: string | null;
  latestSignal: AgentMessage | null;
  reducedMotion: boolean;
  onSelectAgent: (agentId: string) => void;
  onWebGLUnavailable: () => void;
}

const STATE_COLORS: Record<CoreState, number> = {
  IDLE: 0x06b6d4,
  LISTENING: 0x22d3ee,
  THINKING: 0x8b5cf6,
  EXECUTING: 0x3b82f6,
  COLLABORATING: 0x2dd4bf,
  COMPLETED: 0x10b981,
  ERROR: 0xf43f5e,
};

const _targetVec = new THREE.Vector3();
const _targetColor = new THREE.Color();
const _lerpPos = new THREE.Vector3();

function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(186,230,253,0.85)');
  grad.addColorStop(0.65, 'rgba(56,189,248,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface NodeRig {
  agentId: string;
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  hitMesh: THREE.Mesh;
  linkLine: THREE.Line;
  baseColor: THREE.Color;
  basePos: THREE.Vector3;
  phaseOffset: number;
}

interface SignalPulse {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  line: THREE.Line;
  progress: number;
  speed: number;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function CoreScene3D({
  coreState,
  agents,
  activeAgentIds,
  selectedAgentId,
  latestSignal,
  reducedMotion,
  onSelectAgent,
  onWebGLUnavailable,
}: CoreScene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [hoveredName, setHoveredName] = useState<{ name: string; role: string; x: number; y: number } | null>(null);

  // Store reactive props in refs so WebGL scene never tears down on UI state changes
  const stateRef = useRef({
    coreState,
    agents,
    activeAgentIds,
    selectedAgentId,
    reducedMotion,
    onSelectAgent,
    onWebGLUnavailable,
  });
  stateRef.current = {
    coreState,
    agents,
    activeAgentIds,
    selectedAgentId,
    reducedMotion,
    onSelectAgent,
    onWebGLUnavailable,
  };

  const pendingSignalRef = useRef<AgentMessage | null>(null);
  useEffect(() => {
    if (latestSignal) pendingSignalRef.current = latestSignal;
  }, [latestSignal]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Probe WebGL availability cleanly
    const testCanvas = document.createElement('canvas');
    const glProbe = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
    if (!glProbe) {
      stateRef.current.onWebGLUnavailable();
      return;
    }
    glProbe.getExtension('WEBGL_lose_context')?.loseContext();

    const isSoftwareGl = detectSoftwareGl();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x03060e);
    scene.fog = new THREE.FogExp2(0x03060e, 0.045);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 3.4, 11.4);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      stateRef.current.onWebGLUnavailable();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      stateRef.current.onWebGLUnavailable();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    // Studio environment map so metallic orbital rings & glass core have realistic reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Warm/cool 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.8);
    keyLight.position.set(6, 8, 7);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 1.25);
    rimLight.position.set(-7, -3, -6);
    scene.add(rimLight);

    const coreLight = new THREE.PointLight(0x06b6d4, 5.5, 16, 1.6);
    coreLight.position.set(0, 0, 0);
    scene.add(coreLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 6.2;
    controls.maxDistance = 18;
    controls.maxPolarAngle = Math.PI * 0.78;
    controls.minPolarAngle = Math.PI * 0.18;

    // 1. Subtle spatial floor reference grid beneath core
    const gridHelper = new THREE.GridHelper(22, 24, 0x0e7490, 0x0c192c);
    gridHelper.position.y = -3.4;
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.35;
      });
    } else {
      gridHelper.material.transparent = true;
      gridHelper.material.opacity = 0.35;
    }
    scene.add(gridHelper);

    // 2. Central Holographic Intelligence Core (composite multi-part THREE.Group)
    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    const nucleusGeo = new THREE.IcosahedronGeometry(0.92, 2);
    const nucleusMat = new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.35,
      clearcoat: 1.0,
      wireframe: false,
    });
    const nucleusMesh = new THREE.Mesh(nucleusGeo, nucleusMat);
    coreGroup.add(nucleusMesh);

    const latticeGeo = new THREE.IcosahedronGeometry(1.22, 1);
    const latticeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
    });
    const latticeMesh = new THREE.Mesh(latticeGeo, latticeMat);
    coreGroup.add(latticeMesh);

    const shellGeo = new THREE.SphereGeometry(1.52, 32, 24);
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      clearcoat: 1.0,
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    shellMesh.renderOrder = 2;
    coreGroup.add(shellMesh);

    // Glowing anchor points embedded on core shell
    const anchorCount = 48;
    const anchorPositions = new Float32Array(anchorCount * 3);
    for (let i = 0; i < anchorCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / anchorCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      anchorPositions[i * 3] = 1.54 * Math.sin(phi) * Math.cos(theta);
      anchorPositions[i * 3 + 1] = 1.54 * Math.cos(phi);
      anchorPositions[i * 3 + 2] = 1.54 * Math.sin(phi) * Math.sin(theta);
    }
    const anchorGeo = new THREE.BufferGeometry();
    anchorGeo.setAttribute('position', new THREE.BufferAttribute(anchorPositions, 3));
    const particleTex = createSoftParticleTexture();
    const anchorMat = new THREE.PointsMaterial({
      color: 0x67e8f9,
      size: 0.16,
      map: particleTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreAnchors = new THREE.Points(anchorGeo, anchorMat);
    coreGroup.add(coreAnchors);

    // 3 counter-rotating precision orbital rings
    const ringConfigs = [
      { radius: 2.15, tube: 0.022, color: 0x06b6d4, tiltX: Math.PI * 0.42, tiltZ: 0.18 },
      { radius: 2.55, tube: 0.016, color: 0x8b5cf6, tiltX: -Math.PI * 0.34, tiltZ: 0.45 },
      { radius: 2.95, tube: 0.014, color: 0x3b82f6, tiltX: Math.PI * 0.18, tiltZ: -0.62 },
    ];
    const orbitalRings = ringConfigs.map((cfg) => {
      const rGroup = new THREE.Group();
      const torusGeo = new THREE.TorusGeometry(cfg.radius, cfg.tube, 12, 96);
      const torusMat = new THREE.MeshStandardMaterial({
        color: cfg.color,
        emissive: cfg.color,
        emissiveIntensity: 0.55,
        metalness: 0.85,
        roughness: 0.2,
      });
      const torus = new THREE.Mesh(torusGeo, torusMat);
      rGroup.add(torus);

      // Accent node beads mounted onto each ring
      for (let b = 0; b < 3; b++) {
        const a = (b / 3) * Math.PI * 2;
        const bead = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
        );
        bead.position.set(Math.cos(a) * cfg.radius, Math.sin(a) * cfg.radius, 0);
        rGroup.add(bead);
      }
      rGroup.rotation.set(cfg.tiltX, 0, cfg.tiltZ);
      coreGroup.add(rGroup);
      return rGroup;
    });

    // Pulse wave ring (visible during LISTENING / COMPLETED / COLLABORATING)
    const waveGeo = new THREE.RingGeometry(1.7, 1.82, 64);
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const waveRing = new THREE.Mesh(waveGeo, waveMat);
    waveRing.rotation.x = -Math.PI / 2;
    coreGroup.add(waveRing);

    // 3. Surrounding Ambient Particle Nebula
    const nebulaCount = 460;
    const nebulaPositions = new Float32Array(nebulaCount * 3);
    for (let i = 0; i < nebulaCount; i++) {
      const r = 3.2 + Math.random() * 11.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      nebulaPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      nebulaPositions[i * 3 + 1] = r * Math.cos(phi) * 0.72;
      nebulaPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const nebulaGeo = new THREE.BufferGeometry();
    nebulaGeo.setAttribute('position', new THREE.BufferAttribute(nebulaPositions, 3));
    const nebulaMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.14,
      map: particleTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const nebula = new THREE.Points(nebulaGeo, nebulaMat);
    scene.add(nebula);

    // 4. Build Agent Nodes dynamically
    const agentLayer = new THREE.Group();
    scene.add(agentLayer);
    const nodeRigs = new Map<string, NodeRig>();
    const hitMeshes: THREE.Object3D[] = [];

    function syncAgentNodes(list: AgentConfig[]) {
      const incomingIds = new Set(list.map((a) => a.id));
      for (const [id, rig] of nodeRigs.entries()) {
        if (!incomingIds.has(id)) {
          agentLayer.remove(rig.group);
          agentLayer.remove(rig.linkLine);
          nodeRigs.delete(id);
        }
      }

      hitMeshes.length = 0;

      // Filter out JARVIS from outer orbits because JARVIS IS the central holographic core
      const orbiters = list.filter((a) => a.id !== 'jarvis');
      const innerCount = Math.min(10, Math.ceil(orbiters.length / 2));

      orbiters.forEach((agent, index) => {
        const isInner = index < innerCount;
        const ringIdx = isInner ? index : index - innerCount;
        const ringTotal = isInner ? innerCount : Math.max(1, orbiters.length - innerCount);
        const angle = (ringIdx / Math.max(1, ringTotal)) * Math.PI * 2 + (isInner ? 0 : Math.PI / ringTotal);
        const radius = isInner ? 4.25 : 6.15;
        const y = isInner ? Math.sin(angle * 2) * 0.72 : Math.cos(angle * 2) * 1.15 - 0.15;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        let rig = nodeRigs.get(agent.id);
        if (!rig) {
          const group = new THREE.Group();
          const baseColor = new THREE.Color(agent.color || '#06B6D4');
          const nodeScale = isInner ? 0.25 : 0.22;

          const coreMesh = new THREE.Mesh(
            new THREE.OctahedronGeometry(nodeScale, 1),
            new THREE.MeshPhysicalMaterial({
              color: baseColor,
              emissive: baseColor,
              emissiveIntensity: 0.65,
              roughness: 0.22,
              metalness: 0.65,
              clearcoat: 0.8,
            })
          );
          group.add(coreMesh);

          const ringMesh = new THREE.Mesh(
            new THREE.TorusGeometry(nodeScale * 1.55, 0.015, 10, 36),
            new THREE.MeshStandardMaterial({
              color: baseColor,
              emissive: baseColor,
              emissiveIntensity: 0.4,
              metalness: 0.85,
              roughness: 0.25,
            })
          );
          ringMesh.rotation.x = Math.PI * 0.35;
          group.add(ringMesh);

          const hitMesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.58, 10, 10),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          hitMesh.userData = { agentId: agent.id };
          group.add(hitMesh);

          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(x, y, z),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: baseColor,
            transparent: true,
            opacity: isInner ? 0.2 : 0.13,
          });
          const linkLine = new THREE.Line(lineGeo, lineMat);

          agentLayer.add(group);
          agentLayer.add(linkLine);

          rig = {
            agentId: agent.id,
            group,
            coreMesh,
            ringMesh,
            hitMesh,
            linkLine,
            baseColor,
            basePos: new THREE.Vector3(x, y, z),
            phaseOffset: index * 0.65,
          };
          nodeRigs.set(agent.id, rig);
        } else {
          rig.baseColor.set(agent.color || '#06B6D4');
          rig.basePos.set(x, y, z);
        }

        rig.group.position.copy(rig.basePos);
        hitMeshes.push(rig.hitMesh);
      });
    }

    syncAgentNodes(stateRef.current.agents);

    // 5. Real MessageBus signal packets (spawned ONLY when an authentic message arrives)
    const signalLayer = new THREE.Group();
    scene.add(signalLayer);
    const activePulses: SignalPulse[] = [];

    function spawnSignalPacket(msg: AgentMessage) {
      const fromRig = nodeRigs.get(msg.fromAgentId);
      const toRig = nodeRigs.get(msg.toAgentId);
      const fromPos = fromRig ? fromRig.group.position.clone() : new THREE.Vector3(0, 0, 0);
      const toPos = toRig ? toRig.group.position.clone() : new THREE.Vector3(0, 0, 0);
      if (fromPos.distanceTo(toPos) < 0.2) return;

      const color = toRig?.baseColor ?? fromRig?.baseColor ?? new THREE.Color(0x06b6d4);
      const packetMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      packetMesh.position.copy(fromPos);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([fromPos, toPos]);
      const lineMat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
      });
      const beam = new THREE.Line(lineGeo, lineMat);

      signalLayer.add(packetMesh);
      signalLayer.add(beam);
      activePulses.push({
        mesh: packetMesh,
        from: fromPos,
        to: toPos,
        line: beam,
        progress: 0,
        speed: 1.55,
      });
    }

    // Raycasting for node hover & click selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastRaycast = 0;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycast < 45) return;
      lastRaycast = now;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const agentId = hits[0].object.userData.agentId as string;
        const found = stateRef.current.agents.find((a) => a.id === agentId);
        if (found) {
          renderer.domElement.style.cursor = 'pointer';
          setHoveredName({ name: found.name, role: found.role, x: ev.clientX, y: ev.clientY });
          return;
        }
      }
      renderer.domElement.style.cursor = 'grab';
      setHoveredName(null);
    };

    const onClick = (ev: PointerEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const agentId = hits[0].object.userData.agentId as string;
        stateRef.current.onSelectAgent(agentId);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('click', onClick);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Animation loop paced properly for both GPU and software WebGL
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let wavePhase = 0;
    let lastAgentCount = stateRef.current.agents.length;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.06, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      const {
        coreState: cs,
        agents: currentAgents,
        activeAgentIds: activeIds,
        selectedAgentId: selId,
        reducedMotion: rm,
      } = stateRef.current;

      if (currentAgents.length !== lastAgentCount) {
        syncAgentNodes(currentAgents);
        lastAgentCount = currentAgents.length;
      }

      if (pendingSignalRef.current) {
        spawnSignalPacket(pendingSignalRef.current);
        pendingSignalRef.current = null;
      }

      const speedMul =
        rm ? 0.15 : cs === 'THINKING' ? 2.4 : cs === 'COLLABORATING' ? 2.1 : cs === 'EXECUTING' ? 1.8 : cs === 'LISTENING' ? 1.45 : cs === 'ERROR' ? 0.55 : 0.72;

      // Update core color & pulse smoothly
      _targetColor.setHex(STATE_COLORS[cs]);
      nucleusMat.color.lerp(_targetColor, Math.min(1, dt * 4));
      nucleusMat.emissive.lerp(_targetColor, Math.min(1, dt * 4));
      latticeMat.color.lerp(_targetColor, Math.min(1, dt * 4));
      coreLight.color.lerp(_targetColor, Math.min(1, dt * 4));

      const pulseAmp = cs === 'IDLE' ? 0.03 : cs === 'ERROR' ? 0.09 : 0.07;
      const targetScale = 1 + Math.sin(elapsed * (cs === 'THINKING' ? 5 : 2.6)) * pulseAmp;
      nucleusMesh.scale.setScalar(THREE.MathUtils.damp(nucleusMesh.scale.x, targetScale, 8, dt));

      nucleusMesh.rotation.y += dt * 0.25 * speedMul;
      latticeMesh.rotation.y -= dt * 0.18 * speedMul;
      latticeMesh.rotation.x += dt * 0.11 * speedMul;
      coreAnchors.rotation.y += dt * 0.09 * speedMul;

      orbitalRings[0].rotation.z += dt * 0.36 * speedMul;
      orbitalRings[1].rotation.y -= dt * 0.28 * speedMul;
      orbitalRings[2].rotation.x += dt * 0.22 * speedMul;

      nebula.rotation.y += dt * 0.025 * (rm ? 0.2 : 1);

      // Wave ring effect for LISTENING, COLLABORATING, COMPLETED, ERROR
      if (cs === 'LISTENING' || cs === 'COLLABORATING' || cs === 'COMPLETED' || cs === 'ERROR') {
        wavePhase = (wavePhase + dt * (cs === 'COMPLETED' ? 0.9 : 1.15)) % 1;
        waveRing.scale.setScalar(1 + wavePhase * 2.1);
        waveMat.color.copy(_targetColor);
        waveMat.opacity = (1 - wavePhase) * 0.48;
      } else {
        waveMat.opacity = THREE.MathUtils.damp(waveMat.opacity, 0, 5, dt);
      }

      // Update agent nodes smoothly
      const activeSet = new Set(activeIds);
      for (const agent of currentAgents) {
        const rig = nodeRigs.get(agent.id);
        if (!rig) continue;
        const isActive = activeSet.has(agent.id);
        const isSelected = selId === agent.id;
        const isDisabled = !agent.enabled || agent.status === 'OFFLINE';

        const floatY = rm ? 0 : Math.sin(elapsed * 1.15 + rig.phaseOffset) * 0.18;
        _targetVec.set(rig.basePos.x, rig.basePos.y + floatY, rig.basePos.z);
        rig.group.position.lerp(_targetVec, Math.min(1, dt * 6));

        const targetNodeScale = isActive ? 1.38 : isSelected ? 1.24 : isDisabled ? 0.72 : 1.0;
        const curScale = THREE.MathUtils.damp(rig.group.scale.x, targetNodeScale, 7, dt);
        rig.group.scale.setScalar(curScale);

        rig.coreMesh.rotation.y += dt * (isActive ? 2.2 : 0.45) * (rm ? 0.2 : 1);
        rig.ringMesh.rotation.z -= dt * (isActive ? 2.8 : 0.6) * (rm ? 0.2 : 1);

        const cMat = rig.coreMesh.material as THREE.MeshPhysicalMaterial;
        cMat.emissiveIntensity = THREE.MathUtils.damp(
          cMat.emissiveIntensity,
          isActive ? 2.1 : isSelected ? 1.4 : isDisabled ? 0.08 : 0.55,
          6,
          dt
        );

        const lMat = rig.linkLine.material as THREE.LineBasicMaterial;
        lMat.opacity = THREE.MathUtils.damp(
          lMat.opacity,
          isActive ? 0.85 : isSelected ? 0.55 : isDisabled ? 0.06 : 0.22,
          6,
          dt
        );

        const posAttr = rig.linkLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(1, rig.group.position.x, rig.group.position.y, rig.group.position.z);
        posAttr.needsUpdate = true;
      }

      // Advance active authentic message signal pulses
      for (let i = activePulses.length - 1; i >= 0; i--) {
        const pulse = activePulses[i];
        pulse.progress += dt * pulse.speed;
        if (pulse.progress >= 1) {
          signalLayer.remove(pulse.mesh);
          signalLayer.remove(pulse.line);
          pulse.mesh.geometry.dispose();
          (pulse.mesh.material as THREE.Material).dispose();
          pulse.line.geometry.dispose();
          (pulse.line.material as THREE.Material).dispose();
          activePulses.splice(i, 1);
        } else {
          _lerpPos.lerpVectors(pulse.from, pulse.to, pulse.progress);
          pulse.mesh.position.copy(_lerpPos);
          const lMat = pulse.line.material as THREE.LineBasicMaterial;
          lMat.opacity = (1 - pulse.progress) * 0.85;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      particleTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D Multi-Agent Intelligence Core" />
      {hoveredName && (
        <div
          className="pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-full rounded-lg border border-cyan-400/30 bg-[#080E1C]/95 px-3 py-1.5 text-xs shadow-lg"
          style={{ left: hoveredName.x, top: hoveredName.y - 12 }}
        >
          <div className="font-display font-semibold text-slate-100">{hoveredName.name}</div>
          <div className="text-[11px] text-slate-400">{hoveredName.role}</div>
        </div>
      )}
    </div>
  );
}
