import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AgentConfig, AgentMessage, CoreState, VoiceVisualState } from '../../core/types';
import { CoreScene2D } from '../CoreScene2D';

interface HolographicCoreProps {
  coreState: CoreState;
  voiceState?: VoiceVisualState;
  agents: AgentConfig[];
  activeAgentIds: string[];
  selectedAgentId: string | null;
  latestSignal: AgentMessage | null;
  reducedMotion: boolean;
  use2D: boolean;
  onSelectAgent: (agentId: string) => void;
  onWebGLUnavailable: () => void;
}

const STATE_HEX: Record<CoreState, number> = {
  IDLE: 0x06b6d4,
  LISTENING: 0x22d3ee,
  THINKING: 0x8b5cf6,
  EXECUTING: 0x3b82f6,
  COLLABORATING: 0x2dd4bf,
  COMPLETED: 0x10b981,
  ERROR: 0xf43f5e,
};

const STATE_CSS: Record<CoreState, string> = {
  IDLE: 'text-cyan-300',
  LISTENING: 'text-cyan-200',
  THINKING: 'text-violet-300',
  EXECUTING: 'text-blue-300',
  COLLABORATING: 'text-teal-300',
  COMPLETED: 'text-emerald-300',
  ERROR: 'text-rose-400',
};

const _targetVec = new THREE.Vector3();
const _targetColor = new THREE.Color();
const _lerpPos = new THREE.Vector3();
const _projVec = new THREE.Vector3();

function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(186,230,253,0.88)');
  grad.addColorStop(0.62, 'rgba(56,189,248,0.2)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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

interface ProjectedLabel {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
  active: boolean;
  offline: boolean;
  selected: boolean;
}

export function HolographicCore({
  coreState,
  voiceState = 'IDLE',
  agents,
  activeAgentIds,
  selectedAgentId,
  latestSignal,
  reducedMotion,
  use2D,
  onSelectAgent,
  onWebGLUnavailable,
}: HolographicCoreProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [activeSignalBanner, setActiveSignalBanner] = useState<{ text: string; id: string } | null>(null);

  const stateRef = useRef({
    coreState,
    voiceState,
    agents,
    activeAgentIds,
    selectedAgentId,
    reducedMotion,
    onSelectAgent,
    onWebGLUnavailable,
  });
  stateRef.current = {
    coreState,
    voiceState,
    agents,
    activeAgentIds,
    selectedAgentId,
    reducedMotion,
    onSelectAgent,
    onWebGLUnavailable,
  };

  const pendingSignalRef = useRef<AgentMessage | null>(null);

  useEffect(() => {
    if (!latestSignal) return;
    pendingSignalRef.current = latestSignal;
    setActiveSignalBanner({
      id: latestSignal.id,
      text: `${latestSignal.fromAgentId.toUpperCase()} → ${latestSignal.toAgentId.toUpperCase()} · ${latestSignal.type}`,
    });
    const timer = setTimeout(() => {
      setActiveSignalBanner((cur) => (cur?.id === latestSignal.id ? null : cur));
    }, 1800);
    return () => clearTimeout(timer);
  }, [latestSignal]);

  useEffect(() => {
    if (use2D) return;
    const container = mountRef.current;
    if (!container) return;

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
    scene.background = new THREE.Color(0x020611);
    scene.fog = new THREE.FogExp2(0x020611, 0.036);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    camera.position.set(0, 3.8, 13.8);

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
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      stateRef.current.onWebGLUnavailable();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Three-point lighting rig
    scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0b1224, 0.9));
    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.9);
    keyLight.position.set(7, 9, 8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 1.4);
    rimLight.position.set(-8, -3, -7);
    scene.add(rimLight);
    const coreLight = new THREE.PointLight(0x06b6d4, 6.2, 20, 1.5);
    scene.add(coreLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 6.5;
    controls.maxDistance = 22;
    controls.maxPolarAngle = Math.PI * 0.8;
    controls.minPolarAngle = Math.PI * 0.16;

    // Subtle holographic floor grid & polar ring
    const floorGrid = new THREE.GridHelper(28, 28, 0x0e7490, 0x0a162a);
    floorGrid.position.y = -4.1;
    if (!Array.isArray(floorGrid.material)) {
      floorGrid.material.transparent = true;
      floorGrid.material.opacity = 0.28;
    }
    scene.add(floorGrid);

    const polarFloor = new THREE.Mesh(
      new THREE.RingGeometry(6.05, 6.12, 96),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
      })
    );
    polarFloor.rotation.x = -Math.PI / 2;
    polarFloor.position.y = -4.08;
    scene.add(polarFloor);

    // Central JARVIS 3D Holographic Core
    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    const nucleusMat = new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 1.25,
      roughness: 0.18,
      metalness: 0.4,
      clearcoat: 1.0,
    });
    const nucleusMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 2), nucleusMat);
    coreGroup.add(nucleusMesh);

    const latticeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.46,
    });
    const latticeMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1), latticeMat);
    coreGroup.add(latticeMesh);

    const shellMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.64, 32, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.08,
        metalness: 0.1,
        transparent: true,
        opacity: 0.15,
        depthWrite: false,
        clearcoat: 1.0,
      })
    );
    shellMesh.renderOrder = 2;
    coreGroup.add(shellMesh);

    // Rotating radial scanner arc
    const scanRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const scanRing = new THREE.Mesh(new THREE.RingGeometry(1.75, 1.84, 64, 1, 0, Math.PI * 0.65), scanRingMat);
    scanRing.rotation.x = Math.PI / 2;
    coreGroup.add(scanRing);

    // 4 concentric precision orbital rings
    const ringSpecs = [
      { r: 2.15, t: 0.022, c: 0x06b6d4, rx: Math.PI * 0.42, rz: 0.2 },
      { r: 2.55, t: 0.017, c: 0x3b82f6, rx: -Math.PI * 0.35, rz: 0.48 },
      { r: 2.95, t: 0.015, c: 0x8b5cf6, rx: Math.PI * 0.16, rz: -0.58 },
      { r: 3.35, t: 0.012, c: 0x2dd4bf, rx: -Math.PI * 0.24, rz: -0.25 },
    ];
    const orbitalRings = ringSpecs.map((spec) => {
      const grp = new THREE.Group();
      const torus = new THREE.Mesh(
        new THREE.TorusGeometry(spec.r, spec.t, 10, 96),
        new THREE.MeshStandardMaterial({
          color: spec.c,
          emissive: spec.c,
          emissiveIntensity: 0.6,
          metalness: 0.85,
          roughness: 0.2,
        })
      );
      grp.add(torus);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const bead = new THREE.Mesh(
          new THREE.SphereGeometry(0.048, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
        );
        bead.position.set(Math.cos(a) * spec.r, Math.sin(a) * spec.r, 0);
        grp.add(bead);
      }
      grp.rotation.set(spec.rx, 0, spec.rz);
      coreGroup.add(grp);
      return grp;
    });

    // Pulse wave ring
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const waveRing = new THREE.Mesh(new THREE.RingGeometry(1.75, 1.88, 64), waveMat);
    waveRing.rotation.x = -Math.PI / 2;
    coreGroup.add(waveRing);

    // Core surface particle anchor points + atmospheric nebula
    const particleTex = createSoftParticleTexture();
    const anchorCount = 56;
    const anchorPos = new Float32Array(anchorCount * 3);
    for (let i = 0; i < anchorCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / anchorCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      anchorPos[i * 3] = 1.66 * Math.sin(phi) * Math.cos(theta);
      anchorPos[i * 3 + 1] = 1.66 * Math.cos(phi);
      anchorPos[i * 3 + 2] = 1.66 * Math.sin(phi) * Math.sin(theta);
    }
    const anchorGeo = new THREE.BufferGeometry();
    anchorGeo.setAttribute('position', new THREE.BufferAttribute(anchorPos, 3));
    const anchorPoints = new THREE.Points(
      anchorGeo,
      new THREE.PointsMaterial({
        color: 0x67e8f9,
        size: 0.14,
        map: particleTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    coreGroup.add(anchorPoints);

    const nebulaCount = 520;
    const nebPos = new Float32Array(nebulaCount * 3);
    for (let i = 0; i < nebulaCount; i++) {
      const r = 3.8 + Math.random() * 14;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      nebPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      nebPos[i * 3 + 1] = r * Math.cos(ph) * 0.65;
      nebPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const nebGeo = new THREE.BufferGeometry();
    nebGeo.setAttribute('position', new THREE.BufferAttribute(nebPos, 3));
    const nebula = new THREE.Points(
      nebGeo,
      new THREE.PointsMaterial({
        color: 0x7dd3fc,
        size: 0.13,
        map: particleTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    scene.add(nebula);

    // 20 Orbiting Specialized Agent Nodes
    const agentLayer = new THREE.Group();
    scene.add(agentLayer);
    const nodeRigs = new Map<string, NodeRig>();
    const hitMeshes: THREE.Object3D[] = [];

    function syncAgentNodes(list: AgentConfig[]) {
      const orbiters = list.filter((a) => a.id !== 'jarvis');
      const incomingIds = new Set(orbiters.map((a) => a.id));
      for (const [id, rig] of nodeRigs.entries()) {
        if (!incomingIds.has(id)) {
          agentLayer.remove(rig.group);
          agentLayer.remove(rig.linkLine);
          nodeRigs.delete(id);
        }
      }
      hitMeshes.length = 0;
      const innerCount = Math.min(10, Math.ceil(orbiters.length / 2));

      orbiters.forEach((agent, index) => {
        const isInner = index < innerCount;
        const ringIdx = isInner ? index : index - innerCount;
        const ringTotal = isInner ? innerCount : Math.max(1, orbiters.length - innerCount);
        const angle = (ringIdx / Math.max(1, ringTotal)) * Math.PI * 2 + (isInner ? 0 : Math.PI / ringTotal);
        const radius = isInner ? 4.35 : 6.35;
        const y = isInner ? Math.sin(angle * 2) * 0.78 + 0.15 : Math.cos(angle * 2) * 1.1 - 0.1;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        let rig = nodeRigs.get(agent.id);
        if (!rig) {
          const group = new THREE.Group();
          const baseColor = new THREE.Color(agent.color || '#06B6D4');
          const rSize = isInner ? 0.24 : 0.21;

          const coreMesh = new THREE.Mesh(
            new THREE.OctahedronGeometry(rSize, 1),
            new THREE.MeshPhysicalMaterial({
              color: baseColor,
              emissive: baseColor,
              emissiveIntensity: 0.75,
              roughness: 0.22,
              metalness: 0.65,
              clearcoat: 0.85,
            })
          );
          group.add(coreMesh);

          const ringMesh = new THREE.Mesh(
            new THREE.TorusGeometry(rSize * 1.65, 0.015, 8, 32),
            new THREE.MeshStandardMaterial({
              color: baseColor,
              emissive: baseColor,
              emissiveIntensity: 0.45,
              metalness: 0.85,
              roughness: 0.25,
            })
          );
          ringMesh.rotation.x = Math.PI * 0.35;
          group.add(ringMesh);

          const hitMesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.55, 8, 8),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          hitMesh.userData = { agentId: agent.id };
          group.add(hitMesh);

          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(x, y, z),
          ]);
          const linkLine = new THREE.Line(
            lineGeo,
            new THREE.LineBasicMaterial({
              color: baseColor,
              transparent: true,
              opacity: isInner ? 0.18 : 0.12,
            })
          );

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
            phaseOffset: index * 0.6,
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

    // Real MessageBus animated signal packets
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
        new THREE.SphereGeometry(0.11, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      packetMesh.position.copy(fromPos);
      const beam = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([fromPos, toPos]),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 })
      );
      signalLayer.add(packetMesh);
      signalLayer.add(beam);
      activePulses.push({ mesh: packetMesh, from: fromPos, to: toPos, line: beam, progress: 0, speed: 1.5 });
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onClick = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        stateRef.current.onSelectAgent(hits[0].object.userData.agentId as string);
      }
    };
    renderer.domElement.addEventListener('click', onClick);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) renderer.compile(scene, camera);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let wavePhase = 0;
    let lastLabelSync = 0;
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
        if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED) {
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

      // Pause rendering work when browser tab is hidden
      if (document.hidden) {
        frameId = window.setTimeout(tick, 300);
        return;
      }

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

      const vs = stateRef.current.voiceState;
      const isVoiceActive =
        vs === 'LISTENING' || vs === 'VOICE_CAPTURE' || vs === 'SPEAKING';

      const speedMul = rm
        ? 0.14
        : vs === 'PROCESSING' || cs === 'THINKING'
          ? 2.65
          : vs === 'VOICE_CAPTURE'
            ? 2.1
            : vs === 'SPEAKING'
              ? 1.75
              : cs === 'COLLABORATING'
                ? 2.15
                : cs === 'EXECUTING'
                  ? 1.85
                  : cs === 'LISTENING' || vs === 'LISTENING'
                    ? 1.55
                    : cs === 'ERROR'
                      ? 0.55
                      : 0.72;

      const targetHex =
        vs === 'VOICE_CAPTURE'
          ? 0x38bdf8
          : vs === 'SPEAKING'
            ? 0x2dd4bf
            : vs === 'LISTENING'
              ? 0x22d3ee
              : vs === 'PROCESSING'
                ? 0x8b5cf6
                : STATE_HEX[cs];
      _targetColor.setHex(targetHex);
      nucleusMat.color.lerp(_targetColor, Math.min(1, dt * 4));
      nucleusMat.emissive.lerp(_targetColor, Math.min(1, dt * 4));
      latticeMat.color.lerp(_targetColor, Math.min(1, dt * 4));
      scanRingMat.color.lerp(_targetColor, Math.min(1, dt * 4));
      coreLight.color.lerp(_targetColor, Math.min(1, dt * 4));

      const pulseAmp =
        vs === 'VOICE_CAPTURE'
          ? 0.11
          : vs === 'SPEAKING'
            ? 0.095
            : cs === 'IDLE' && !isVoiceActive
              ? 0.03
              : cs === 'ERROR'
                ? 0.08
                : 0.065;
      const pulseFreq =
        vs === 'VOICE_CAPTURE' ? 8.5 : vs === 'SPEAKING' ? 6.4 : cs === 'THINKING' ? 4.8 : 2.5;
      const targetScale = 1 + Math.sin(elapsed * pulseFreq) * pulseAmp;
      nucleusMesh.scale.setScalar(THREE.MathUtils.damp(nucleusMesh.scale.x, targetScale, 8, dt));

      nucleusMesh.rotation.y += dt * 0.24 * speedMul;
      latticeMesh.rotation.y -= dt * 0.17 * speedMul;
      latticeMesh.rotation.x += dt * 0.1 * speedMul;
      anchorPoints.rotation.y += dt * 0.08 * speedMul;
      scanRing.rotation.z += dt * 1.15 * speedMul;

      orbitalRings[0].rotation.z += dt * 0.36 * speedMul;
      orbitalRings[1].rotation.y -= dt * 0.28 * speedMul;
      orbitalRings[2].rotation.x += dt * 0.22 * speedMul;
      orbitalRings[3].rotation.z -= dt * 0.16 * speedMul;
      nebula.rotation.y += dt * 0.02 * (rm ? 0.2 : 1);

      if (
        isVoiceActive ||
        cs === 'LISTENING' ||
        cs === 'COLLABORATING' ||
        cs === 'COMPLETED' ||
        cs === 'ERROR'
      ) {
        const waveSpeed =
          vs === 'VOICE_CAPTURE' ? 1.85 : vs === 'SPEAKING' ? 1.55 : cs === 'COMPLETED' ? 0.85 : 1.15;
        wavePhase = (wavePhase + dt * waveSpeed) % 1;
        waveRing.scale.setScalar(1 + wavePhase * (vs === 'VOICE_CAPTURE' ? 2.75 : 2.25));
        waveMat.color.copy(_targetColor);
        waveMat.opacity = (1 - wavePhase) * (isVoiceActive ? 0.62 : 0.45);
      } else {
        waveMat.opacity = THREE.MathUtils.damp(waveMat.opacity, 0, 5, dt);
      }

      const activeSet = new Set(activeIds);
      const cw = mountRef.current?.clientWidth || window.innerWidth;
      const ch = mountRef.current?.clientHeight || window.innerHeight;
      const shouldSyncLabels = now - lastLabelSync > 90;
      const nextLabels: ProjectedLabel[] = shouldSyncLabels ? [] : [];

      for (const agent of currentAgents) {
        if (agent.id === 'jarvis') continue;
        const rig = nodeRigs.get(agent.id);
        if (!rig) continue;
        const isActive = activeSet.has(agent.id);
        const isSelected = selId === agent.id;
        const isOffline = !agent.enabled || agent.status === 'OFFLINE';

        const floatY = rm ? 0 : Math.sin(elapsed * 1.1 + rig.phaseOffset) * 0.16;
        _targetVec.set(rig.basePos.x, rig.basePos.y + floatY, rig.basePos.z);
        rig.group.position.lerp(_targetVec, Math.min(1, dt * 6));

        const targetNodeScale = isActive ? 1.42 : isSelected ? 1.28 : isOffline ? 0.72 : 1.0;
        rig.group.scale.setScalar(THREE.MathUtils.damp(rig.group.scale.x, targetNodeScale, 7, dt));
        rig.coreMesh.rotation.y += dt * (isActive ? 2.4 : 0.4) * (rm ? 0.2 : 1);
        rig.ringMesh.rotation.z -= dt * (isActive ? 3.0 : 0.55) * (rm ? 0.2 : 1);

        const cMat = rig.coreMesh.material as THREE.MeshPhysicalMaterial;
        cMat.emissiveIntensity = THREE.MathUtils.damp(
          cMat.emissiveIntensity,
          isActive ? 2.2 : isSelected ? 1.4 : isOffline ? 0.08 : 0.65,
          6,
          dt
        );
        const lMat = rig.linkLine.material as THREE.LineBasicMaterial;
        lMat.opacity = THREE.MathUtils.damp(
          lMat.opacity,
          isActive ? 0.85 : isSelected ? 0.55 : isOffline ? 0.05 : 0.16,
          6,
          dt
        );

        const posAttr = rig.linkLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(1, rig.group.position.x, rig.group.position.y, rig.group.position.z);
        posAttr.needsUpdate = true;

        if (shouldSyncLabels) {
          _projVec.copy(rig.group.position).project(camera);
          const visible = _projVec.z < 1 && _projVec.x > -0.96 && _projVec.x < 0.96 && _projVec.y > -0.92 && _projVec.y < 0.92;
          nextLabels.push({
            id: agent.id,
            name: agent.name,
            color: agent.color,
            x: (_projVec.x * 0.5 + 0.5) * cw,
            y: (-_projVec.y * 0.5 + 0.5) * ch,
            visible,
            active: isActive,
            offline: isOffline,
            selected: isSelected,
          });
        }
      }

      if (shouldSyncLabels) {
        lastLabelSync = now;
        setLabels(nextLabels);
      }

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
          (pulse.line.material as THREE.LineBasicMaterial).opacity = (1 - pulse.progress) * 0.85;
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
  }, [use2D]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#020204]">
      {use2D ? (
        <CoreScene2D
          coreState={coreState}
          voiceState={voiceState}
          agents={agents}
          activeAgentIds={activeAgentIds}
          selectedAgentId={selectedAgentId}
          latestSignal={latestSignal}
          onSelectAgent={onSelectAgent}
        />
      ) : (
        <>
          <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D JARVIS Holographic Core" />

          {/* Projected 20-agent interactive HUD nameplates (desktop/tablet) */}
          <div className="pointer-events-none fixed inset-0 z-10 hidden overflow-hidden sm:block">
            {labels.map(
              (lbl) =>
                lbl.visible && (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => onSelectAgent(lbl.id)}
                    style={{
                      transform: `translate3d(${lbl.x}px, ${lbl.y - 22}px, 0) translate(-50%, -100%)`,
                      color: lbl.offline ? '#64748B' : lbl.active ? '#E0F2FE' : lbl.color,
                    }}
                    className={`pointer-events-auto absolute left-0 top-0 whitespace-nowrap font-display text-[9.5px] font-semibold tracking-[0.14em] transition-opacity ${
                      lbl.offline ? 'opacity-45' : lbl.active || lbl.selected ? 'opacity-100' : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    {lbl.name}
                  </button>
                )
            )}
          </div>
        </>
      )}

      {/* Central JARVIS Identity Readout */}
      <div className="pointer-events-none absolute inset-x-0 top-5 z-10 flex flex-col items-center text-center">
        <div className="font-mono-tabular text-[9px] tracking-[0.28em] text-cyan-400/75">
          CENTRAL INTELLIGENCE
        </div>
        <button
          type="button"
          onClick={() => onSelectAgent('jarvis')}
          className="pointer-events-auto font-display text-lg font-bold tracking-[0.26em] text-slate-100 transition-colors hover:text-cyan-300"
        >
          JARVIS
        </button>
        <div className={`font-mono-tabular text-[10px] tracking-[0.2em] ${
          voiceState === 'SPEAKING'
            ? 'text-teal-300'
            : voiceState === 'VOICE_CAPTURE'
              ? 'text-sky-300'
              : STATE_CSS[coreState]
        }`}>
          {voiceState !== 'IDLE' ? voiceState.replace('_', ' ') : coreState}
        </div>
        {(voiceState === 'LISTENING' ||
          voiceState === 'VOICE_CAPTURE' ||
          voiceState === 'SPEAKING' ||
          coreState === 'LISTENING') && (
          <div className="mt-1.5 flex h-4 items-end gap-0.5" aria-hidden="true">
            {[0.45, 0.9, 0.65, 1, 0.55, 0.95, 0.7, 0.85, 0.5].map((h, idx) => (
              <span
                key={idx}
                className={`w-0.5 rounded-full animate-voice-wave ${
                  voiceState === 'SPEAKING'
                    ? 'bg-teal-300'
                    : voiceState === 'VOICE_CAPTURE'
                      ? 'bg-sky-300'
                      : 'bg-cyan-300'
                }`}
                style={{
                  height: `${Math.round(h * (voiceState === 'VOICE_CAPTURE' || voiceState === 'SPEAKING' ? 16 : 12))}px`,
                  animationDelay: `${idx * 70}ms`,
                }}
              />
            ))}
          </div>
        )}
        {activeSignalBanner && (
          <div className="mt-1.5 rounded border border-cyan-500/30 bg-[#040916]/90 px-2.5 py-0.5 font-mono-tabular text-[9.5px] tracking-wider text-cyan-200">
            {activeSignalBanner.text}
          </div>
        )}
      </div>

      {/* Mobile Scrollable 21-Agent Network Strip */}
      <div className="pointer-events-auto absolute inset-x-0 bottom-[132px] z-20 flex gap-2 overflow-x-auto px-3 pb-1 sm:hidden">
        {agents.map((agent) => {
          const isActive = activeAgentIds.includes(agent.id);
          return (
            <button
              key={agent.id}
              type="button"
              onClick={() => onSelectAgent(agent.id)}
              className="flex shrink-0 items-center gap-1.5 rounded border border-slate-700/80 bg-[#05070b]/92 px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider text-slate-100 whitespace-nowrap"
              style={{ borderColor: isActive ? agent.color : undefined }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: agent.color }}
              />
              <span>{agent.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
