import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export interface StartupStep {
  id: string;
  label: string;
  detail: string;
  status: 'pending' | 'active' | 'done' | 'error';
}

interface StartupSequenceProps {
  steps: StartupStep[];
  progress: number; // 0..100 derived from real initialization milestones
  ready: boolean;
  canSkip: boolean;
  reducedMotion: boolean;
  onComplete: () => void;
}

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase();
    return renderer.includes('swiftshader') || renderer.includes('llvmpipe') || renderer.includes('software');
  } catch {
    return false;
  }
}

export function StartupSequence({
  steps,
  progress,
  ready,
  canSkip,
  reducedMotion,
  onComplete,
}: StartupSequenceProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Auto-advance briefly after real initialization hits ready so user sees the completed state
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      onComplete();
    }, reducedMotion ? 180 : 620);
    return () => window.clearTimeout(timer);
  }, [ready, reducedMotion, onComplete]);

  useEffect(() => {
    if (reducedMotion) return;
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let frameId = 0;
    let timeoutId = 0;
    let disposed = false;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const gl = renderer.getContext();
    const isSoftware = detectSoftwareGl(gl);
    const width = Math.max(240, container.clientWidth || 360);
    const height = Math.max(240, container.clientHeight || 360);

    renderer.setPixelRatio(isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.setClearColor(0x020204, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.15, 5.2);

    const group = new THREE.Group();
    scene.add(group);

    // 2,600-particle blue-purple-cyan Fibonacci sphere shell + interior halo
    const particleCount = isSoftware ? 1800 : 2800;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);

    const cCyan = new THREE.Color('#06b6d4');
    const cBlue = new THREE.Color('#3b82f6');
    const cViolet = new THREE.Color('#8b5cf6');
    const tmpColor = new THREE.Color();
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < particleCount; i++) {
      const y = 1 - (i / (particleCount - 1)) * 2;
      const rSlice = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;

      // Shell density + slight radial scatter for volumetric holographic depth
      const layer = i % 7 === 0 ? 0.62 + (i % 13) * 0.025 : 1.32 + Math.sin(i * 0.37) * 0.09;
      positions[i * 3] = Math.cos(theta) * rSlice * layer;
      positions[i * 3 + 1] = y * layer;
      positions[i * 3 + 2] = Math.sin(theta) * rSlice * layer;

      const t = (y + 1) * 0.5;
      if (t < 0.5) {
        tmpColor.copy(cViolet).lerp(cBlue, t * 2);
      } else {
        tmpColor.copy(cBlue).lerp(cCyan, (t - 0.5) * 2);
      }
      const boost = i % 19 === 0 ? 1.25 : 0.9;
      colors[i * 3] = Math.min(1, tmpColor.r * boost);
      colors[i * 3 + 1] = Math.min(1, tmpColor.g * boost);
      colors[i * 3 + 2] = Math.min(1, tmpColor.b * boost);
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const pMat = new THREE.PointsMaterial({
      size: isSoftware ? 0.036 : 0.028,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spherePoints = new THREE.Points(pGeo, pMat);
    group.add(spherePoints);

    // Subtle inner wireframe core
    const innerGeo = new THREE.IcosahedronGeometry(0.42, 1);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      wireframe: true,
      transparent: true,
      opacity: 0.28,
    });
    const innerCore = new THREE.Mesh(innerGeo, innerMat);
    group.add(innerCore);

    // Circular orbital rings
    const ringConfigs = [
      { radius: 1.72, color: 0x06b6d4, opacity: 0.34, rx: Math.PI / 2.2, ry: 0.18 },
      { radius: 1.98, color: 0x3b82f6, opacity: 0.22, rx: Math.PI / 2.9, ry: -0.42 },
      { radius: 2.24, color: 0x8b5cf6, opacity: 0.18, rx: 1.15, ry: 0.72 },
    ];
    const rings: THREE.Mesh[] = [];
    for (const rc of ringConfigs) {
      const rGeo = new THREE.TorusGeometry(rc.radius, 0.008, 6, 96);
      const rMat = new THREE.MeshBasicMaterial({
        color: rc.color,
        transparent: true,
        opacity: rc.opacity,
      });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.rotation.x = rc.rx;
      ring.rotation.y = rc.ry;
      group.add(ring);
      rings.push(ring);
    }

    const onResize = () => {
      if (!container || !renderer) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const startTime = performance.now();
    const tick = () => {
      if (disposed || !renderer) return;
      const elapsed = (performance.now() - startTime) * 0.001;

      group.rotation.y = elapsed * 0.24;
      group.rotation.x = Math.sin(elapsed * 0.32) * 0.08;
      innerCore.rotation.y = -elapsed * 0.65;
      innerCore.rotation.z = elapsed * 0.35;
      rings[0].rotation.z = elapsed * 0.18;
      rings[1].rotation.z = -elapsed * 0.14;
      rings[2].rotation.x = 1.15 + Math.sin(elapsed * 0.25) * 0.08;

      renderer.render(scene, camera);

      if (isSoftware) {
        timeoutId = window.setTimeout(() => {
          frameId = window.requestAnimationFrame(tick);
        }, 55);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };
    tick();

    return () => {
      disposed = true;
      window.removeEventListener('resize', onResize);
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timeoutId);
      pGeo.dispose();
      pMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      rings.forEach((r) => {
        r.geometry.dispose();
        (r.material as THREE.Material).dispose();
      });
      renderer?.dispose();
    };
  }, [reducedMotion]);

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const activeStep = steps.find((s) => s.status === 'active') ?? steps[steps.length - 1];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#020204] px-6 text-slate-200"
      role="status"
      aria-live="polite"
    >
      {/* Top minimal identity bar */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2.5 font-mono-tabular text-[11px] tracking-[0.22em] text-slate-400">
          <span className="h-2 w-2 rounded-full bg-cyan-400" />
          <span>AETHERIS // LOCAL OS</span>
        </div>
        {canSkip && (
          <button
            type="button"
            onClick={onComplete}
            className="border border-white/15 bg-[#080a0f] px-3 py-1 font-mono-tabular text-[10px] tracking-[0.2em] text-slate-300 transition-colors hover:border-cyan-400/60 hover:text-cyan-200"
          >
            SKIP
          </button>
        )}
      </div>

      {/* Holographic blue-purple particle sphere */}
      <div className="relative flex h-[280px] w-[280px] items-center justify-center sm:h-[340px] sm:w-[340px]">
        {!webglFailed && !reducedMotion ? (
          <div ref={mountRef} className="h-full w-full" />
        ) : (
          <div className="relative flex h-56 w-56 items-center justify-center">
            <div className="absolute inset-0 rounded-full border border-violet-500/35 animate-orbital-spin" />
            <div className="absolute inset-4 rounded-full border border-blue-500/40" />
            <div className="absolute inset-9 rounded-full border border-cyan-400/50" />
            <div className="h-16 w-16 rounded-full border border-cyan-300/70 bg-cyan-500/10" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-lg font-bold tracking-[0.3em] text-slate-100">
            AETHERIS
          </span>
          <span className="mt-1 font-mono-tabular text-[10px] tracking-[0.26em] text-cyan-300/85">
            {clamped}%
          </span>
        </div>
      </div>

      {/* Thin cyan progress bar + real initialization step readout */}
      <div className="mt-4 w-full max-w-[440px]">
        <div className="h-[2px] w-full overflow-hidden bg-white/10">
          <div
            className="h-full bg-gradient-to-r from-violet-500 via-blue-400 to-cyan-300 transition-all duration-300"
            style={{ width: `${clamped}%` }}
          />
        </div>

        <div className="mt-2.5 flex items-center justify-between font-mono-tabular text-[10px] tracking-[0.14em]">
          <span className="truncate text-cyan-300">
            {activeStep ? activeStep.label.toUpperCase() : 'INITIALIZING'}
          </span>
          <span className="shrink-0 text-slate-500">
            {steps.filter((s) => s.status === 'done').length}/{steps.length} SUBSYSTEMS
          </span>
        </div>

        <div className="mt-4 space-y-1.5 border border-white/8 bg-[#080a0f] p-3">
          {steps.map((step) => (
            <div
              key={step.id}
              className="flex items-center justify-between gap-3 font-mono-tabular text-[10px]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    step.status === 'done'
                      ? 'bg-emerald-400'
                      : step.status === 'error'
                        ? 'bg-rose-500'
                        : step.status === 'active'
                          ? 'bg-cyan-400 animate-pulse-dot'
                          : 'bg-slate-700'
                  }`}
                />
                <span
                  className={
                    step.status === 'done'
                      ? 'text-slate-200'
                      : step.status === 'error'
                        ? 'text-rose-300'
                        : step.status === 'active'
                          ? 'text-cyan-200'
                          : 'text-slate-500'
                  }
                >
                  {step.label}
                </span>
              </div>
              <span className="truncate text-right text-[9px] text-slate-500">
                {step.detail}
              </span>
            </div>
          ))}
        </div>

        <p className="mt-3 text-center font-mono-tabular text-[9px] tracking-[0.18em] text-slate-600">
          ZERO API KEYS · ZERO EXTERNAL LLMs · LOCAL-FIRST RUNTIME
        </p>
      </div>
    </div>
  );
}
