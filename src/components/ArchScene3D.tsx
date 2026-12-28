import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type {
  AgeGroup,
  AnatomyVisibility,
  FullMouthChartState,
  ToothDescriptor,
  ToothSurface,
} from '../types/dental';
import { DEFAULT_TOOTH_STATE } from '../data/dentitionConfig';
import { createArchBandGeometry } from '../geometry/toothGeometries';
import { ToothUnit3D } from './ToothUnit3D';

// Generates crisp studio reflections 100% offline on GPU (zero external HDR CDN calls)
function OfflineStudioEnvironment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    return () => {
      envRT.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

function SnapshotBridge({ captureRef }: { captureRef: React.MutableRefObject<(() => string) | null> }) {
  const { gl, scene, camera } = useThree();
  captureRef.current = () => {
    gl.render(scene, camera);
    return gl.domElement.toDataURL('image/png');
  };
  return null;
}

function CameraDirector({
  viewMode,
  selectedTooth,
  jawOpenAngle,
  controlsRef,
}: {
  viewMode: 'arch' | 'focus';
  selectedTooth: ToothDescriptor;
  jawOpenAngle: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const { camera } = useThree();
  const targetVec = useMemo(() => new THREE.Vector3(), []);
  const camPosVec = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    if (!controlsRef.current) return;

    if (viewMode === 'focus') {
      const isUpper = selectedTooth.arch === 'maxillary';
      const yOffset = (0.44 + jawOpenAngle * 0.45) * (isUpper ? 1 : -1);
      targetVec.set(selectedTooth.position[0], yOffset, selectedTooth.position[2]);

      // Position camera slightly outside along tooth outward normal
      const outX = Math.sin(selectedTooth.rotationY) * 2.55;
      const outZ = Math.cos(selectedTooth.rotationY) * 2.55;
      camPosVec.set(
        selectedTooth.position[0] + outX,
        yOffset + (isUpper ? -0.45 : 0.45),
        selectedTooth.position[2] + outZ
      );
      camera.position.lerp(camPosVec, Math.min(1, delta * 4.5));
    } else {
      targetVec.set(0, 0, 0.35);
    }

    controlsRef.current.target.lerp(targetVec, Math.min(1, delta * 6));
    controlsRef.current.update();
  });

  return null;
}

interface ArchScene3DProps {
  ageGroup: AgeGroup;
  teeth: ToothDescriptor[];
  chartState: FullMouthChartState;
  anatomy: AnatomyVisibility;
  jawOpenAngle: number;
  viewMode: 'arch' | 'focus';
  selectedTooth: ToothDescriptor;
  numberingSystem: 'FDI' | 'Universal';
  onSelectTooth: (fdi: string) => void;
  onClickSurface: (fdi: string, s: ToothSurface) => void;
  onToggleAbscess: (fdi: string) => void;
  onCyclePulp: (fdi: string) => void;
  captureRef: React.MutableRefObject<(() => string) | null>;
}

export const ArchScene3D: React.FC<ArchScene3DProps> = ({
  ageGroup,
  teeth,
  chartState,
  anatomy,
  jawOpenAngle,
  viewMode,
  selectedTooth,
  numberingSystem,
  onSelectTooth,
  onClickSurface,
  onToggleAbscess,
  onCyclePulp,
  captureRef,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const radiusScale = ageGroup === 'pediatric' ? 0.76 : ageGroup === 'mixed' ? 0.88 : 1.0;

  // Scalloped Gingival Mucosa + Trabecular Alveolar Bone
  const upperGingivaGeo = useMemo(() => createArchBandGeometry(radiusScale, 0.36, 0.12, -1), [radiusScale]);
  const lowerGingivaGeo = useMemo(() => createArchBandGeometry(radiusScale, 0.36, -0.12, 1), [radiusScale]);
  const upperBoneGeo = useMemo(() => createArchBandGeometry(radiusScale, 0.46, 0.72, 0), [radiusScale]);
  const lowerBoneGeo = useMemo(() => createArchBandGeometry(radiusScale, 0.46, -0.72, 0), [radiusScale]);

  const upperTeeth = useMemo(() => teeth.filter((t) => t.arch === 'maxillary'), [teeth]);
  const lowerTeeth = useMemo(() => teeth.filter((t) => t.arch === 'mandibular'), [teeth]);

  const tmjPivotZ = -2.2 * radiusScale;
  const verticalGap = 0.44 + jawOpenAngle * 0.45;
  const mandibleOpenRad = jawOpenAngle * 0.42;

  const gumMaterialProps = {
    color: '#d96b84',
    roughness: 0.24,
    metalness: 0.0,
    clearcoat: 0.92, // Wet glossy oral mucosa sheen
    clearcoatRoughness: 0.14,
    sheen: 0.4,
    sheenColor: new THREE.Color('#fda4af'),
    transparent: true,
    opacity: viewMode === 'focus' ? 0.25 : anatomy.xrayMode ? 0.16 : 0.92,
    depthWrite: !anatomy.xrayMode && viewMode !== 'focus',
  };

  return (
    <Canvas
      camera={{ position: [0, 1.3, 7.3], fov: 36 }}
      dpr={[1, 2]}
      gl={{
        preserveDrawingBuffer: true,
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
    >
      <OfflineStudioEnvironment />

      <ambientLight intensity={0.45} />
      <directionalLight position={[4, 7, 6]} intensity={1.35} color="#fffcf5" />
      <directionalLight position={[-5, 3, 4]} intensity={0.75} color="#bae6fd" />
      <directionalLight position={[0, -5, 3]} intensity={0.45} color="#fda4af" />

      {/* MAXILLARY ARCH */}
      <group position={[0, verticalGap, tmjPivotZ]} rotation={[-mandibleOpenRad * 0.25, 0, 0]}>
        <group position={[0, 0, -tmjPivotZ]}>
          {anatomy.gingiva && (
            <mesh geometry={upperGingivaGeo}>
              <meshPhysicalMaterial {...gumMaterialProps} />
            </mesh>
          )}
          {anatomy.alveolarBone && (
            <mesh geometry={upperBoneGeo}>
              <meshStandardMaterial
                color="#cbd5e1"
                roughness={0.82}
                transparent
                opacity={viewMode === 'focus' ? 0.12 : anatomy.xrayMode ? 0.18 : 0.36}
                depthWrite={false}
              />
            </mesh>
          )}
          {upperTeeth.map((t) => (
            <ToothUnit3D
              key={t.fdi}
              descriptor={t}
              clinical={chartState[t.fdi] ?? DEFAULT_TOOTH_STATE}
              anatomy={anatomy}
              isSelected={selectedTooth.fdi === t.fdi}
              dimmed={viewMode === 'focus' && selectedTooth.fdi !== t.fdi}
              numberingSystem={numberingSystem}
              onSelectTooth={onSelectTooth}
              onClickSurface={onClickSurface}
              onToggleAbscess={onToggleAbscess}
              onCyclePulp={onCyclePulp}
            />
          ))}
        </group>
      </group>

      {/* MANDIBULAR ARCH */}
      <group position={[0, -verticalGap, tmjPivotZ]} rotation={[mandibleOpenRad, 0, 0]}>
        <group position={[0, 0, -tmjPivotZ]}>
          {anatomy.gingiva && (
            <mesh geometry={lowerGingivaGeo}>
              <meshPhysicalMaterial {...gumMaterialProps} />
            </mesh>
          )}
          {anatomy.alveolarBone && (
            <mesh geometry={lowerBoneGeo}>
              <meshStandardMaterial
                color="#cbd5e1"
                roughness={0.82}
                transparent
                opacity={viewMode === 'focus' ? 0.12 : anatomy.xrayMode ? 0.18 : 0.36}
                depthWrite={false}
              />
            </mesh>
          )}
          {lowerTeeth.map((t) => (
            <ToothUnit3D
              key={t.fdi}
              descriptor={t}
              clinical={chartState[t.fdi] ?? DEFAULT_TOOTH_STATE}
              anatomy={anatomy}
              isSelected={selectedTooth.fdi === t.fdi}
              dimmed={viewMode === 'focus' && selectedTooth.fdi !== t.fdi}
              numberingSystem={numberingSystem}
              onSelectTooth={onSelectTooth}
              onClickSurface={onClickSurface}
              onToggleAbscess={onToggleAbscess}
              onCyclePulp={onCyclePulp}
            />
          ))}
        </group>
      </group>

      <ContactShadows position={[0, -3.2, 0]} opacity={0.5} scale={12} blur={2.8} color="#000000" />
      <OrbitControls ref={controlsRef} makeDefault enablePan minDistance={1.8} maxDistance={12.5} />
      <CameraDirector
        viewMode={viewMode}
        selectedTooth={selectedTooth}
        jawOpenAngle={jawOpenAngle}
        controlsRef={controlsRef}
      />
      <SnapshotBridge captureRef={captureRef} />
    </Canvas>
  );
};
