import React, { useMemo, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { OrbitControls, ContactShadows, Html, Environment } from '@react-three/drei';

export type ToothSurface = 'M' | 'O' | 'D' | 'B' | 'L';
export type SurfaceCondition = 'healthy' | 'caries' | 'restoration';
export type PulpState = 'normal' | 'pulpitis' | 'root_canal';
export type ClinicalDepth = 'enamel' | 'dentin' | 'pulp';
export type NecessityType = 'therapeutic' | 'trauma' | 'cosmetic';

export interface ClaimOutputPayload {
  schemaVersion: string;
  audit: { clinicianId: string; recordedAt: string };
  tooth: { fdi: string; universal: string; dentition: 'permanent' | 'primary' };
  findings: {
    surfaces: Partial<Record<ToothSurface, SurfaceCondition>>;
    deepestLayer: ClinicalDepth;
    pulpStatus: PulpState;
    periapicalAbscess: { present: boolean; diameterMm: number };
    clinicalNecessity: NecessityType;
  };
  suggestedCodes: { icd10: string; cdt: string };
  evidenceSnapshotPng: string;
}

const SURFACE_LABELS: Record<ToothSurface, string> = {
  M: 'Mesial (M)',
  O: 'Occlusal (O)',
  D: 'Distal (D)',
  B: 'Buccal (B)',
  L: 'Lingual (L)',
};

// Procedurally sculpt an anatomically realistic 4-cusp Mandibular First Molar crown
function createSculptedMolarCrownGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1.4, 1.15, 1.25, 36, 36, 36);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);

    const nx = v.x / 0.7;
    const ny = v.y / 0.575; // -1 at cervical neck, +1 at occlusal table
    const nz = v.z / 0.625;

    // 1. Round sharp box corners into an organic molar barrel
    const cornerRound = 1.0 - 0.16 * (nx * nx * nz * nz);

    // 2. Narrow cervical neck, bulbous mid-crown equator, tapered occlusal top
    const heightNormalized = (ny + 1) * 0.5;
    const equatorBulge = Math.sin(heightNormalized * Math.PI) * 0.14;
    const cervicalTaper = heightNormalized < 0.35 ? 0.82 + (heightNormalized / 0.35) * 0.18 : 1.0;

    const x = v.x * cornerRound * cervicalTaper * (1 + equatorBulge);
    let z = v.z * cornerRound * cervicalTaper * (1 + equatorBulge);
    let y = v.y;

    // Buccal/Lingual developmental grooves on side walls
    const sideGroove = Math.exp(-Math.pow(nx * 3.2, 2)) * 0.045 * Math.max(0, heightNormalized - 0.2);
    z -= Math.sign(z) * sideGroove;

    // 3. Sculpt 4 cusps + central pit & cruciate fissures on occlusal surface
    if (ny > 0.15) {
      const topWeight = Math.pow((ny - 0.15) / 0.85, 1.4);
      const peaks =
        Math.sin(Math.abs(nx) * Math.PI * 0.78) * Math.sin(Math.abs(nz) * Math.PI * 0.78);
      const fissureX = Math.exp(-Math.pow(nx * 4.5, 2));
      const fissureZ = Math.exp(-Math.pow(nz * 4.5, 2));
      const centralPit = (fissureX + fissureZ) * 0.11;
      const rim = Math.pow(Math.max(Math.abs(nx), Math.abs(nz)), 3) * 0.06;

      y += topWeight * (peaks * 0.22 - centralPit + rim);
    }

    if (ny < -0.7) {
      y += 0.04 * (1.0 - (nx * nx + nz * nz) * 0.5);
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

// Create curved, tapered anatomical molar root geometry
function createTaperedRootGeometry(xOffset: number, curveDir: number, length = 1.45): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.34, 0.045, length, 24, 28);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const t = (length * 0.5 - v.y) / length;

    const curveBend = Math.pow(t, 2.1) * 0.22 * curveDir;
    const organicPinch = 1.0 - 0.22 * Math.sin(t * Math.PI);

    const x = v.x * 0.78 * organicPinch + xOffset + curveBend;
    const z = v.z * 1.08;
    const y = v.y - length * 0.5 + 0.12;

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function detectCrownSurface(localPoint: THREE.Vector3): ToothSurface {
  if (localPoint.y > 0.30 && Math.abs(localPoint.x) < 0.62 && Math.abs(localPoint.z) < 0.56) {
    return 'O';
  }
  if (Math.abs(localPoint.x) >= Math.abs(localPoint.z) * 1.05) {
    return localPoint.x >= 0 ? 'M' : 'D';
  }
  return localPoint.z >= 0 ? 'B' : 'L';
}

function deriveBillingCodes(
  surfaces: Partial<Record<ToothSurface, SurfaceCondition>>,
  depth: ClinicalDepth,
  pulp: PulpState,
  abscess: boolean
) {
  if (abscess) return { icd10: 'K04.7', cdt: 'D3330' };
  if (pulp === 'pulpitis') return { icd10: 'K04.02', cdt: 'D3330' };
  const cariesCount = Object.values(surfaces).filter((s) => s === 'caries').length;
  if (cariesCount > 0) {
    const icd10 = depth === 'enamel' ? 'K02.51' : depth === 'dentin' ? 'K02.52' : 'K02.53';
    const cdt = cariesCount === 1 ? 'D2391' : cariesCount === 2 ? 'D2392' : 'D2393';
    return { icd10, cdt };
  }
  return { icd10: 'Z01.20', cdt: 'D0120' };
}

function TemplateMolar36({
  surfaces,
  hoveredSurface,
  setHoveredSurface,
  onToggleSurface,
  xrayMode,
  showGums,
  pulpState,
  onCyclePulp,
  abscessPresent,
  abscessSizeMm,
  onToggleAbscess,
}: {
  surfaces: Partial<Record<ToothSurface, SurfaceCondition>>;
  hoveredSurface: ToothSurface | null;
  setHoveredSurface: (s: ToothSurface | null) => void;
  onToggleSurface: (s: ToothSurface) => void;
  xrayMode: boolean;
  showGums: boolean;
  pulpState: PulpState;
  onCyclePulp: () => void;
  abscessPresent: boolean;
  abscessSizeMm: number;
  onToggleAbscess: () => void;
}) {
  const crownMeshRef = useRef<THREE.Mesh>(null);

  const crownGeo = useMemo(() => createSculptedMolarCrownGeometry(), []);
  const mesialRootGeo = useMemo(() => createTaperedRootGeometry(0.32, -1, 1.5), []);
  const distalRootGeo = useMemo(() => createTaperedRootGeometry(-0.32, -0.65, 1.45), []);

  const uniforms = useMemo(() => ({ uZoneStates: { value: [0, 0, 0, 0, 0] } }), []);

  uniforms.uZoneStates.value = (['M', 'O', 'D', 'B', 'L'] as ToothSurface[]).map((s) => {
    if (surfaces[s] === 'caries') return 1;
    if (surfaces[s] === 'restoration') return 2;
    if (hoveredSurface === s) return 3;
    return 0;
  });

  const crownMaterial = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#fdfbf7',
      roughness: 0.18,
      metalness: 0.0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.15,
      sheen: 0.35,
      sheenColor: new THREE.Color('#fff7ed'),
      transparent: true,
      opacity: 1,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uZoneStates = uniforms.uZoneStates;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocalPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalPos = position;');

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uZoneStates[5];\nvarying vec3 vLocalPos;'
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float neckWarmth = smoothstep(0.1, -0.55, vLocalPos.y);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.87, 0.75), neckWarmth * 0.45);

           float pitMask = exp(-pow(vLocalPos.x * 5.0, 2.0)) + exp(-pow(vLocalPos.z * 5.0, 2.0));
           if (vLocalPos.y > 0.25) {
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.75, 0.64), clamp(pitMask * 0.22, 0.0, 0.35));
           }

           int zoneIdx = 4;
           if (vLocalPos.y > 0.30 && abs(vLocalPos.x) < 0.62 && abs(vLocalPos.z) < 0.56) {
             zoneIdx = 1;
           } else if (abs(vLocalPos.x) >= abs(vLocalPos.z) * 1.05) {
             zoneIdx = vLocalPos.x >= 0.0 ? 0 : 2;
           } else {
             zoneIdx = vLocalPos.z >= 0.0 ? 3 : 4;
           }

           float st = uZoneStates[zoneIdx];
           if (st == 1.0) {
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.16, 0.18), 0.78);
           } else if (st == 2.0) {
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.44, 0.90), 0.76);
           } else if (st == 3.0) {
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.62, 0.08), 0.40);
           }`
        );
    };
    return mat;
  }, [uniforms]);

  crownMaterial.opacity = xrayMode ? 0.24 : 1.0;
  crownMaterial.depthWrite = !xrayMode;

  const handleCrownMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!crownMeshRef.current) return;
    setHoveredSurface(detectCrownSurface(crownMeshRef.current.worldToLocal(e.point.clone())));
  };

  const handleCrownClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!crownMeshRef.current) return;
    onToggleSurface(detectCrownSurface(crownMeshRef.current.worldToLocal(e.point.clone())));
  };

  const pulpColor =
    pulpState === 'pulpitis' ? '#ef4444' : pulpState === 'root_canal' ? '#2563eb' : '#f43f5e';

  return (
    <group position={[0, 0.25, 0]}>
      {/* 1. SCULPTED ANATOMICAL MOLAR CROWN */}
      <mesh
        ref={crownMeshRef}
        geometry={crownGeo}
        position={[0, 0.62, 0]}
        material={crownMaterial}
        onPointerMove={handleCrownMove}
        onPointerOut={() => setHoveredSurface(null)}
        onClick={handleCrownClick}
        castShadow
      />

      {/* Surface Orientation Pills */}
      <Html position={[0.98, 0.65, 0]} center distanceFactor={6}>
        <span style={orientationBadge}>M</span>
      </Html>
      <Html position={[-0.98, 0.65, 0]} center distanceFactor={6}>
        <span style={orientationBadge}>D</span>
      </Html>
      <Html position={[0, 0.65, 0.92]} center distanceFactor={6}>
        <span style={orientationBadge}>B</span>
      </Html>
      <Html position={[0, 0.65, -0.92]} center distanceFactor={6}>
        <span style={orientationBadge}>L</span>
      </Html>

      {/* 2. TRANSLUCENT GINGIVA (GUM COLLAR) */}
      {showGums && (
        <mesh position={[0, 0.04, 0]} scale={[1.18, 0.36, 1.06]}>
          <torusGeometry args={[0.56, 0.28, 20, 40]} />
          <meshPhysicalMaterial
            color="#f48fb1"
            roughness={0.38}
            clearcoat={0.4}
            transparent
            opacity={xrayMode ? 0.14 : 0.72}
            depthWrite={!xrayMode}
          />
        </mesh>
      )}

      {/* 3. CURVED ANATOMICAL CEMENTUM ROOTS */}
      <group position={[0, 0.06, 0]}>
        <mesh geometry={mesialRootGeo}>
          <meshPhysicalMaterial
            color="#e6d5b8"
            roughness={0.48}
            clearcoat={0.15}
            transparent
            opacity={xrayMode ? 0.22 : 0.96}
            depthWrite={!xrayMode}
          />
        </mesh>
        <mesh geometry={distalRootGeo}>
          <meshPhysicalMaterial
            color="#e6d5b8"
            roughness={0.48}
            clearcoat={0.15}
            transparent
            opacity={xrayMode ? 0.22 : 0.96}
            depthWrite={!xrayMode}
          />
        </mesh>
      </group>

      {/* 4. INTERNAL PULP CHAMBER & CURVED CANALS */}
      <group
        onClick={(e) => {
          if (!xrayMode) return;
          e.stopPropagation();
          onCyclePulp();
        }}
      >
        <mesh position={[0, 0.48, 0]} scale={[1.2, 0.85, 1.0]}>
          <sphereGeometry args={[0.26, 20, 20]} />
          <meshStandardMaterial
            color={pulpColor}
            emissive={pulpColor}
            emissiveIntensity={pulpState !== 'normal' ? 0.55 : 0.18}
          />
        </mesh>
        <mesh position={[0.26, -0.32, 0]} rotation={[0, 0, -0.14]}>
          <cylinderGeometry args={[0.075, 0.018, 1.32, 16]} />
          <meshStandardMaterial color={pulpColor} emissive={pulpColor} emissiveIntensity={0.25} />
        </mesh>
        <mesh position={[-0.34, -0.32, 0]} rotation={[0, 0, -0.09]}>
          <cylinderGeometry args={[0.075, 0.018, 1.28, 16]} />
          <meshStandardMaterial color={pulpColor} emissive={pulpColor} emissiveIntensity={0.25} />
        </mesh>
      </group>

      {/* 5. PERIAPICAL ROOT APEX ABSCESS HOTSPOT */}
      <mesh
        position={[0.11, -1.28, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onToggleAbscess();
        }}
      >
        <sphereGeometry
          args={[abscessPresent ? Math.max(0.2, abscessSizeMm * 0.068) : 0.13, 28, 28]}
        />
        <meshPhysicalMaterial
          color={abscessPresent ? '#dc2626' : '#94a3b8'}
          emissive={abscessPresent ? '#b91c1c' : '#000000'}
          emissiveIntensity={abscessPresent ? 0.65 : 0}
          roughness={0.3}
          transparent
          opacity={abscessPresent ? 0.88 : 0.45}
        />
      </mesh>
    </group>
  );
}

// Classic 2D 5-Surface Dental Rosette Diagram synced with the 3D Tooth
function Odontogram2DRosette({
  surfaces,
  onToggle,
}: {
  surfaces: Partial<Record<ToothSurface, SurfaceCondition>>;
  onToggle: (s: ToothSurface) => void;
}) {
  const fillFor = (s: ToothSurface) =>
    surfaces[s] === 'caries' ? '#ef4444' : surfaces[s] === 'restoration' ? '#3b82f6' : '#f8fafc';
  const textFor = (s: ToothSurface) => (surfaces[s] ? '#ffffff' : '#475569');

  return (
    <svg width="94" height="94" viewBox="0 0 100 100" style={{ flexShrink: 0 }}>
      <polygon
        points="12,12 88,12 68,32 32,32"
        fill={fillFor('B')}
        stroke="#cbd5e1"
        strokeWidth="2"
        style={{ cursor: 'pointer' }}
        onClick={() => onToggle('B')}
      />
      <text x="50" y="25" fontSize="11" fontWeight="700" textAnchor="middle" fill={textFor('B')} pointerEvents="none">B</text>

      <polygon
        points="32,68 68,68 88,88 12,88"
        fill={fillFor('L')}
        stroke="#cbd5e1"
        strokeWidth="2"
        style={{ cursor: 'pointer' }}
        onClick={() => onToggle('L')}
      />
      <text x="50" y="83" fontSize="11" fontWeight="700" textAnchor="middle" fill={textFor('L')} pointerEvents="none">L</text>

      <polygon
        points="12,12 32,32 32,68 12,88"
        fill={fillFor('D')}
        stroke="#cbd5e1"
        strokeWidth="2"
        style={{ cursor: 'pointer' }}
        onClick={() => onToggle('D')}
      />
      <text x="22" y="54" fontSize="11" fontWeight="700" textAnchor="middle" fill={textFor('D')} pointerEvents="none">D</text>

      <polygon
        points="68,32 88,12 88,88 68,68"
        fill={fillFor('M')}
        stroke="#cbd5e1"
        strokeWidth="2"
        style={{ cursor: 'pointer' }}
        onClick={() => onToggle('M')}
      />
      <text x="78" y="54" fontSize="11" fontWeight="700" textAnchor="middle" fill={textFor('M')} pointerEvents="none">M</text>

      <rect
        x="32"
        y="32"
        width="36"
        height="36"
        fill={fillFor('O')}
        stroke="#cbd5e1"
        strokeWidth="2"
        style={{ cursor: 'pointer' }}
        onClick={() => onToggle('O')}
      />
      <text x="50" y="54" fontSize="12" fontWeight="700" textAnchor="middle" fill={textFor('O')} pointerEvents="none">O</text>
    </svg>
  );
}

function SnapshotBridge({ captureRef }: { captureRef: React.MutableRefObject<(() => string) | null> }) {
  const { gl, scene, camera } = useThree();
  captureRef.current = () => {
    gl.render(scene, camera);
    return gl.domElement.toDataURL('image/png');
  };
  return null;
}

export default function DentalToothPrototype({
  clinicianId = 'NHRA-BH-40921',
  onExportClaim,
}: {
  clinicianId?: string;
  onExportClaim?: (payload: ClaimOutputPayload) => void;
}) {
  const [paintBrush, setPaintBrush] = useState<'caries' | 'restoration'>('caries');
  const [surfaces, setSurfaces] = useState<Partial<Record<ToothSurface, SurfaceCondition>>>({
    M: 'caries',
    O: 'caries',
  });
  const [hoveredSurface, setHoveredSurface] = useState<ToothSurface | null>(null);
  const [depth, setDepth] = useState<ClinicalDepth>('dentin');
  const [xrayMode, setXrayMode] = useState(false);
  const [showGums, setShowGums] = useState(true);
  const [pulpState, setPulpState] = useState<PulpState>('normal');
  const [abscessPresent, setAbscessPresent] = useState(false);
  const [abscessSizeMm, setAbscessSizeMm] = useState(3.5);
  const [necessity, setNecessity] = useState<NecessityType>('therapeutic');
  const [exportedPayload, setExportedPayload] = useState<ClaimOutputPayload | null>(null);
  const rawCaptureRef = useRef<(() => string) | null>(null);

  const toggleSurface = useCallback(
    (s: ToothSurface) => {
      setSurfaces((prev) => {
        const next = { ...prev };
        if (next[s] === paintBrush) delete next[s];
        else next[s] = paintBrush;
        return next;
      });
    },
    [paintBrush]
  );

  const cyclePulp = useCallback(() => {
    setPulpState((p) => (p === 'normal' ? 'pulpitis' : p === 'pulpitis' ? 'root_canal' : 'normal'));
  }, []);

  const liveCodes = deriveBillingCodes(surfaces, depth, pulpState, abscessPresent);

  const generateClaimPackage = async () => {
    if (!rawCaptureRef.current) return;
    const img = new Image();
    img.src = rawCaptureRef.current();
    await new Promise((res) => (img.onload = res));

    const canvas = document.createElement('canvas');
    canvas.width = 860;
    canvas.height = 620;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(0, 0, canvas.width, 76);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('PRE-AUTHORIZATION ODONTOGRAM — TOOTH #36 (FDI) / #19 (UNIV)', 20, 30);

    const surfText =
      Object.entries(surfaces)
        .map(([k, v]) => `${k}:${v}`)
        .join(', ') || 'Healthy';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(
      `Surfaces: [${surfText}]  |  Depth: ${depth.toUpperCase()}  |  Pulp: ${pulpState.toUpperCase()}  |  ICD-10: ${liveCodes.icd10}  |  CDT: ${liveCodes.cdt}`,
      20,
      56
    );

    const recordedAt = new Date().toISOString();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(0, canvas.height - 38, canvas.width, 38);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '12px monospace';
    ctx.fillText(
      `Clinician: ${clinicianId} | Necessity: ${necessity.toUpperCase()} | Recorded: ${recordedAt}`,
      20,
      canvas.height - 14
    );

    const payload: ClaimOutputPayload = {
      schemaVersion: '1.0.0',
      audit: { clinicianId, recordedAt },
      tooth: { fdi: '36', universal: '19', dentition: 'permanent' },
      findings: {
        surfaces,
        deepestLayer: depth,
        pulpStatus: pulpState,
        periapicalAbscess: {
          present: abscessPresent,
          diameterMm: abscessPresent ? abscessSizeMm : 0,
        },
        clinicalNecessity: necessity,
      },
      suggestedCodes: liveCodes,
      evidenceSnapshotPng: canvas.toDataURL('image/png'),
    };
    setExportedPayload(payload);
    onExportClaim?.(payload);
  };

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        maxWidth: 1220,
        margin: '0 auto',
        border: '1px solid #e2e8f0',
        borderRadius: 16,
        overflow: 'hidden',
        boxShadow: '0 10px 30px -10px rgba(15, 23, 42, 0.08)',
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        background: '#ffffff',
      }}
    >
      {/* LEFT: Studio-Lit 3D Clinical Viewport */}
      <div
        style={{
          flex: '1 1 58%',
          height: 620,
          position: 'relative',
          background: 'radial-gradient(circle at 50% 35%, #ffffff 0%, #eef2f6 70%, #e2e8f0 100%)',
        }}
      >
        <Canvas
          camera={{ position: [2.35, 1.65, 2.55], fov: 38 }}
          dpr={[1, 2]}
          gl={{ preserveDrawingBuffer: true, antialias: true }}
        >
          <ambientLight intensity={0.6} />
          <directionalLight position={[5, 8, 5]} intensity={1.3} />
          <directionalLight position={[-5, 2, -4]} intensity={0.5} color="#e0f2fe" />
          <Environment preset="studio" />

          <TemplateMolar36
            surfaces={surfaces}
            hoveredSurface={hoveredSurface}
            setHoveredSurface={setHoveredSurface}
            onToggleSurface={toggleSurface}
            xrayMode={xrayMode}
            showGums={showGums}
            pulpState={pulpState}
            onCyclePulp={cyclePulp}
            abscessPresent={abscessPresent}
            abscessSizeMm={abscessSizeMm}
            onToggleAbscess={() => setAbscessPresent((v) => !v)}
          />

          <ContactShadows position={[0, -1.45, 0]} opacity={0.32} scale={4.8} blur={2.4} />
          <OrbitControls makeDefault enablePan={false} minDistance={2.1} maxDistance={5.5} />
          <SnapshotBridge captureRef={rawCaptureRef} />
        </Canvas>

        <div
          style={{
            position: 'absolute',
            top: 16,
            left: 16,
            background: 'rgba(255,255,255,0.92)',
            backdropFilter: 'blur(8px)',
            padding: '8px 14px',
            borderRadius: 10,
            border: '1px solid #e2e8f0',
            fontSize: 13,
            color: '#0f172a',
            boxShadow: '0 2px 8px rgba(15,23,42,0.06)',
          }}
        >
          <strong>Tooth #36</strong> <span style={{ color: '#64748b' }}>(Mandibular Left 1st Molar)</span>
          <div style={{ fontSize: 11, color: hoveredSurface ? '#d97706' : '#64748b', marginTop: 2, fontWeight: 600 }}>
            {hoveredSurface ? `Target Zone: ${SURFACE_LABELS[hoveredSurface]}` : 'Drag to rotate • Click cusps, walls, or root apex'}
          </div>
        </div>

        <div style={{ position: 'absolute', bottom: 16, left: 16, display: 'flex', gap: 8 }}>
          <button onClick={() => setXrayMode((v) => !v)} style={floatingBtn(xrayMode)}>
            {xrayMode ? 'X-Ray View: ON' : 'X-Ray View: OFF'}
          </button>
          <button onClick={() => setShowGums((v) => !v)} style={floatingBtn(showGums)}>
            {showGums ? 'Gingiva: ON' : 'Gingiva: OFF'}
          </button>
        </div>
      </div>

      {/* RIGHT: Clinical Charting & Insurance Panel */}
      <div
        style={{
          flex: '1 1 380px',
          padding: '22px 24px',
          background: '#ffffff',
          borderLeft: '1px solid #e2e8f0',
          maxHeight: 620,
          overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0f172a' }}>
            Chairside Pathology & Claim
          </h3>
          <span style={{ fontSize: 11, fontWeight: 700, padding: '4px 8px', borderRadius: 6, background: '#f1f5f9', color: '#334155' }}>
            ICD-10: {liveCodes.icd10} • CDT: {liveCodes.cdt}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 16, alignItems: 'center', padding: 12, background: '#f8fafc', borderRadius: 12, border: '1px solid #e2e8f0', marginBottom: 16 }}>
          <Odontogram2DRosette surfaces={surfaces} onToggle={toggleSurface} />
          <div style={{ flex: 1 }}>
            <div style={sectionLabel}>1. Active Brush & Surfaces</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <button onClick={() => setPaintBrush('caries')} style={pillBtn(paintBrush === 'caries', '#dc2626')}>
                Caries
              </button>
              <button onClick={() => setPaintBrush('restoration')} style={pillBtn(paintBrush === 'restoration', '#2563eb')}>
                Filling
              </button>
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(['M', 'O', 'D', 'B', 'L'] as ToothSurface[]).map((s) => (
                <button
                  key={s}
                  onClick={() => toggleSurface(s)}
                  style={pillBtn(Boolean(surfaces[s]), surfaces[s] === 'restoration' ? '#2563eb' : '#dc2626')}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <div style={sectionLabel}>2. Tissue Depth & Endodontic Status</div>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            {(['enamel', 'dentin', 'pulp'] as ClinicalDepth[]).map((d) => (
              <button key={d} onClick={() => setDepth(d)} style={{ ...pillBtn(depth === d, '#0f172a'), flex: 1 }}>
                {d.toUpperCase()}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => {
                setXrayMode(true);
                cyclePulp();
              }}
              style={{ ...pillBtn(pulpState !== 'normal', pulpState === 'pulpitis' ? '#dc2626' : '#2563eb'), flex: 1 }}
            >
              Pulp Chamber: {pulpState.toUpperCase()}
            </button>
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <div style={sectionLabel}>3. Periapical Pathology & Bahrain Claim Class</div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              marginBottom: 10,
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 500, color: '#1e293b', cursor: 'pointer' }}>
              <input type="checkbox" checked={abscessPresent} onChange={(e) => setAbscessPresent(e.target.checked)} />
              Root Apex Abscess (mm)
            </label>
            <input
              type="number"
              step="0.5"
              min="1"
              max="12"
              disabled={!abscessPresent}
              value={abscessSizeMm}
              onChange={(e) => setAbscessSizeMm(Number(e.target.value))}
              style={{ width: 64, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <select
            value={necessity}
            onChange={(e) => setNecessity(e.target.value as NecessityType)}
            style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, background: '#fff', color: '#0f172a' }}
          >
            <option value="therapeutic">Therapeutic (Covered — Caries / Endodontic)</option>
            <option value="trauma">Trauma / Fracture Reconstruction</option>
            <option value="cosmetic">Cosmetic (SEHATI Basic Exclusion)</option>
          </select>
        </div>

        <button
          onClick={generateClaimPackage}
          style={{
            width: '100%',
            padding: '12px 16px',
            background: '#0f172a',
            color: '#ffffff',
            border: 'none',
            borderRadius: 10,
            fontSize: 14,
            fontWeight: 600,
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.15)',
          }}
        >
          Generate Annotated PNG + Claim JSON
        </button>

        {exportedPayload && (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}>
            <div style={sectionLabel}>Prior-Authorization Snapshot & Payload</div>
            <img
              src={exportedPayload.evidenceSnapshotPng}
              alt="Claim Snapshot"
              style={{ width: '100%', borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 8 }}
            />
            <pre
              style={{
                background: '#0f172a',
                color: '#e2e8f0',
                padding: 12,
                borderRadius: 8,
                fontSize: 11,
                maxHeight: 170,
                overflow: 'auto',
                margin: 0,
              }}
            >
              {JSON.stringify({ ...exportedPayload, evidenceSnapshotPng: '[BASE64_PNG_READY]' }, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

const sectionLabel: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  color: '#64748b',
  marginBottom: 8,
};

const orientationBadge: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.72)',
  color: '#ffffff',
  fontSize: 10,
  fontWeight: 700,
  padding: '2px 6px',
  borderRadius: 5,
  pointerEvents: 'none',
};

const floatingBtn = (active: boolean): React.CSSProperties => ({
  padding: '6px 12px',
  fontSize: 12,
  fontWeight: 600,
  borderRadius: 8,
  cursor: 'pointer',
  border: `1px solid ${active ? '#0f172a' : '#cbd5e1'}`,
  background: active ? '#0f172a' : 'rgba(255,255,255,0.9)',
  color: active ? '#ffffff' : '#334155',
  backdropFilter: 'blur(6px)',
});

const pillBtn = (active: boolean, color: string): React.CSSProperties => ({
  padding: '6px 10px',
  fontSize: 12,
  fontWeight: 600,
  borderRadius: 7,
  cursor: 'pointer',
  border: `1px solid ${active ? color : '#cbd5e1'}`,
  background: active ? color : '#ffffff',
  color: active ? '#ffffff' : '#334155',
  transition: 'all 0.15s ease',
});
