import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import type {
  AnatomyVisibility,
  ToothClinicalState,
  ToothDescriptor,
  ToothSurface,
} from '../types/dental';
import {
  getCrownGeometry,
  getDentinGeometry,
  getRootGeometries,
} from '../geometry/toothGeometries';

function isPatientLeftQuadrant(fdi: string): boolean {
  const q = fdi[0];
  return q === '2' || q === '3' || q === '6' || q === '7';
}

function detectSurface(localPt: THREE.Vector3, isUpper: boolean, isLeftQuad: boolean): ToothSurface {
  const yCheck = isUpper ? -localPt.y : localPt.y;
  if (yCheck > 0.24) return 'O';
  if (Math.abs(localPt.x) >= Math.abs(localPt.z)) {
    const towardPositiveX = localPt.x >= 0;
    return isLeftQuad ? (towardPositiveX ? 'D' : 'M') : towardPositiveX ? 'M' : 'D';
  }
  return localPt.z >= 0 ? 'B' : 'L';
}

interface ToothUnit3DProps {
  descriptor: ToothDescriptor;
  clinical: ToothClinicalState;
  anatomy: AnatomyVisibility;
  isSelected: boolean;
  dimmed: boolean;
  numberingSystem: 'FDI' | 'Universal';
  onSelectTooth: (fdi: string) => void;
  onClickSurface: (fdi: string, surface: ToothSurface) => void;
  onToggleAbscess: (fdi: string) => void;
  onCyclePulp: (fdi: string) => void;
}

export const ToothUnit3D: React.FC<ToothUnit3DProps> = ({
  descriptor,
  clinical,
  anatomy,
  isSelected,
  dimmed,
  numberingSystem,
  onSelectTooth,
  onClickSurface,
  onToggleAbscess,
  onCyclePulp,
}) => {
  const crownRef = useRef<THREE.Mesh>(null);
  const isUpper = descriptor.arch === 'maxillary';
  const isLeftQuad = isPatientLeftQuadrant(descriptor.fdi);
  const flipSign = isUpper ? -1 : 1;

  const crownGeo = useMemo(() => getCrownGeometry(descriptor.category), [descriptor.category]);
  const dentinGeo = useMemo(() => getDentinGeometry(descriptor.category), [descriptor.category]);
  const rootGeos = useMemo(() => getRootGeometries(descriptor.rootCount), [descriptor.rootCount]);

  const uniforms = useMemo(
    () => ({
      uZoneStates: { value: [0, 0, 0, 0, 0] },
      uIsUpper: { value: isUpper ? 1.0 : 0.0 },
      uIsLeftQuad: { value: isLeftQuad ? 1.0 : 0.0 },
      uSelected: { value: 0.0 },
    }),
    [isUpper, isLeftQuad]
  );

  uniforms.uZoneStates.value = (['M', 'O', 'D', 'B', 'L'] as ToothSurface[]).map((s) => {
    const cond = clinical.surfaces[s];
    if (cond === 'caries') return 1;
    if (cond === 'restoration') return 2;
    if (cond === 'fracture') return 3;
    return 0;
  });
  uniforms.uSelected.value = isSelected ? 1.0 : 0.0;

  const enamelMaterial = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#fbf9f3',
      roughness: 0.13,
      metalness: 0.0,
      ior: 1.54, // Real hydroxyapatite enamel refractive index
      reflectivity: 0.65,
      clearcoat: 1.0,
      clearcoatRoughness: 0.09,
      sheen: 0.45,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color('#fffbeb'),
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 1,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uZoneStates = uniforms.uZoneStates;
      shader.uniforms.uIsUpper = uniforms.uIsUpper;
      shader.uniforms.uIsLeftQuad = uniforms.uIsLeftQuad;
      shader.uniforms.uSelected = uniforms.uSelected;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocalPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalPos = position;');

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uZoneStates[5];
           uniform float uIsUpper;
           uniform float uIsLeftQuad;
           uniform float uSelected;
           varying vec3 vLocalPos;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float occlusalY = uIsUpper > 0.5 ? -vLocalPos.y : vLocalPos.y;

           // 1. Natural VITA A1/A2 shade gradient: warm cervical dentin -> pearlescent body -> cool translucent incisal tip
           float cervicalGrad = smoothstep(0.12, -0.44, occlusalY);
           float incisalTranslucency = smoothstep(0.24, 0.46, occlusalY);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.89, 0.80, 0.63), cervicalGrad * 0.52);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.87, 0.91, 0.96), incisalTranslucency * 0.22);

           // 2. Natural occlusal fissure depth shadow
           float fissureShadow = exp(-pow(vLocalPos.x * 5.5, 2.0)) + exp(-pow(vLocalPos.z * 5.5, 2.0));
           if (occlusalY > 0.18) {
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.68, 0.56), clamp(fissureShadow * 0.18, 0.0, 0.28));
           }

           // 3. Soft organic pathology blending per clinical zone
           float wO = smoothstep(0.18, 0.28, occlusalY);
           float sideMask = 1.0 - wO;
           float xDom = smoothstep(-0.06, 0.06, abs(vLocalPos.x) - abs(vLocalPos.z));

           float posXWeight = smoothstep(-0.05, 0.05, vLocalPos.x) * xDom * sideMask;
           float negXWeight = (1.0 - smoothstep(-0.05, 0.05, vLocalPos.x)) * xDom * sideMask;
           float wM = uIsLeftQuad > 0.5 ? negXWeight : posXWeight;
           float wD = uIsLeftQuad > 0.5 ? posXWeight : negXWeight;
           float wB = smoothstep(-0.05, 0.05, vLocalPos.z) * (1.0 - xDom) * sideMask;
           float wL = (1.0 - smoothstep(-0.05, 0.05, vLocalPos.z)) * (1.0 - xDom) * sideMask;

           float weights[5];
           weights[0] = wM; weights[1] = wO; weights[2] = wD; weights[3] = wB; weights[4] = wL;

           for (int i = 0; i < 5; i++) {
             float st = uZoneStates[i];
             float w = weights[i];
             if (w > 0.01 && st > 0.5) {
               vec3 targetCol = st < 1.5
                 ? vec3(0.82, 0.12, 0.18)   // Deep clinical caries crimson
                 : (st < 2.5
                    ? vec3(0.20, 0.52, 0.96) // Composite/amalgam restoration blue
                    : vec3(0.95, 0.56, 0.07)); // Trauma/fracture amber
               diffuseColor.rgb = mix(diffuseColor.rgb, targetCol, w * 0.80);
             }
           }

           if (uSelected > 0.5) {
             diffuseColor.rgb += vec3(0.03, 0.08, 0.14);
           }`
        );
    };
    return mat;
  }, [uniforms]);

  if (clinical.wholeStatus === 'missing') {
    return (
      <group
        position={descriptor.position}
        rotation={[0, descriptor.rotationY, 0]}
        scale={descriptor.scale}
        onClick={(e) => {
          e.stopPropagation();
          onSelectTooth(descriptor.fdi);
        }}
      >
        <mesh position={[0, flipSign * 0.42, 0]} geometry={crownGeo}>
          <meshBasicMaterial color={isSelected ? '#38bdf8' : '#334155'} wireframe transparent opacity={0.22} />
        </mesh>
      </group>
    );
  }

  const isGoldOrCrown = clinical.wholeStatus === 'crown';
  const isImplant = clinical.wholeStatus === 'implant';

  const baseOpacity = dimmed ? 0.18 : !anatomy.enamel ? 0.08 : anatomy.xrayMode ? 0.26 : 1.0;
  enamelMaterial.opacity = baseOpacity;
  enamelMaterial.depthWrite = baseOpacity > 0.95;

  const pulpColor =
    clinical.pulpStatus === 'pulpitis'
      ? '#f43f5e'
      : clinical.pulpStatus === 'root_canal'
      ? '#38bdf8'
      : '#fb7185';

  const handleCrownClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelectTooth(descriptor.fdi);
    if (!crownRef.current) return;
    const localPt = crownRef.current.worldToLocal(e.point.clone());
    const surf = detectSurface(localPt, isUpper, isLeftQuad);
    onClickSurface(descriptor.fdi, surf);
  };

  const hasPathology =
    Object.keys(clinical.surfaces).length > 0 ||
    clinical.pulpStatus !== 'normal' ||
    clinical.periapicalAbscess.present ||
    clinical.wholeStatus !== 'present';

  return (
    <group
      position={descriptor.position}
      rotation={[0, descriptor.rotationY, 0]}
      scale={descriptor.scale}
    >
      {isSelected && (
        <mesh position={[0, flipSign * 0.06, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.46, 0.53, 32]} />
          <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.9} />
        </mesh>
      )}

      {/* 1. CERAMIC ENAMEL / ZIRCONIA-GOLD CROWN */}
      <mesh
        ref={crownRef}
        geometry={crownGeo}
        position={[0, flipSign * 0.44, 0]}
        scale={[1, flipSign, 1]}
        material={
          isGoldOrCrown
            ? new THREE.MeshPhysicalMaterial({
                color: '#facc15',
                metalness: 0.88,
                roughness: 0.16,
                clearcoat: 0.6,
                transparent: dimmed,
                opacity: dimmed ? 0.2 : 1,
              })
            : enamelMaterial
        }
        onClick={handleCrownClick}
      />

      {/* 2. DENTIN CORE */}
      {anatomy.dentin && !dimmed && (
        <mesh
          geometry={dentinGeo}
          position={[0, flipSign * 0.40, 0]}
          scale={[1, flipSign, 1]}
          onClick={(e) => {
            if (!anatomy.enamel) handleCrownClick(e);
          }}
        >
          <meshPhysicalMaterial
            color="#eab308"
            roughness={0.42}
            transparent
            opacity={anatomy.xrayMode ? 0.34 : 0.94}
            depthWrite={!anatomy.xrayMode}
          />
        </mesh>
      )}

      {/* 3. ROOTS OR THREADED TITANIUM IMPLANT */}
      {isImplant ? (
        <mesh position={[0, -flipSign * 0.52, 0]}>
          <cylinderGeometry args={[0.19, 0.12, 1.05, 20]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.2} transparent={dimmed} opacity={dimmed ? 0.2 : 1} />
        </mesh>
      ) : (
        <group scale={[1, flipSign, 1]}>
          {rootGeos.map((rGeo, idx) => (
            <mesh
              key={idx}
              geometry={rGeo}
              onClick={(e) => {
                e.stopPropagation();
                onSelectTooth(descriptor.fdi);
              }}
            >
              <meshPhysicalMaterial
                color="#dfd0b4"
                roughness={0.46}
                clearcoat={0.2}
                transparent
                opacity={dimmed ? 0.14 : anatomy.xrayMode ? 0.24 : 0.96}
                depthWrite={!anatomy.xrayMode && !dimmed}
              />
            </mesh>
          ))}
        </group>
      )}

      {/* 4. PULP CHAMBER & CANALS */}
      {anatomy.pulp && !isImplant && !dimmed && (
        <group
          onClick={(e) => {
            if (!anatomy.xrayMode && anatomy.enamel) return;
            e.stopPropagation();
            onSelectTooth(descriptor.fdi);
            onCyclePulp(descriptor.fdi);
          }}
        >
          <mesh position={[0, flipSign * 0.36, 0]}>
            <sphereGeometry args={[0.15, 16, 16]} />
            <meshStandardMaterial
              color={pulpColor}
              emissive={pulpColor}
              emissiveIntensity={clinical.pulpStatus !== 'normal' ? 0.85 : 0.35}
            />
          </mesh>
          <mesh position={[0, -flipSign * 0.32, 0]}>
            <cylinderGeometry args={[0.048, 0.014, 0.95, 12]} />
            <meshStandardMaterial color={pulpColor} emissive={pulpColor} emissiveIntensity={0.4} />
          </mesh>
        </group>
      )}

      {/* 5. ROOT APEX LESION HOTSPOT */}
      {(clinical.periapicalAbscess.present || isSelected) && !isImplant && !dimmed && (
        <mesh
          position={[0, -flipSign * 1.12, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectTooth(descriptor.fdi);
            onToggleAbscess(descriptor.fdi);
          }}
        >
          <sphereGeometry
            args={[
              clinical.periapicalAbscess.present
                ? Math.max(0.18, clinical.periapicalAbscess.diameterMm * 0.055)
                : 0.085,
              20,
              20,
            ]}
          />
          <meshStandardMaterial
            color={clinical.periapicalAbscess.present ? '#f43f5e' : '#64748b'}
            emissive={clinical.periapicalAbscess.present ? '#e11d48' : '#000000'}
            emissiveIntensity={clinical.periapicalAbscess.present ? 0.9 : 0}
            transparent
            opacity={clinical.periapicalAbscess.present ? 0.92 : 0.45}
          />
        </mesh>
      )}

      {(isSelected || (hasPathology && !dimmed)) && (
        <Html position={[0, flipSign * 1.0, 0.26]} center distanceFactor={8.5}>
          <span
            style={{
              background: isSelected
                ? 'linear-gradient(135deg, #0284c7, #2563eb)'
                : 'rgba(225, 29, 72, 0.92)',
              color: '#ffffff',
              fontSize: 10,
              fontWeight: 800,
              padding: '2px 6px',
              borderRadius: 6,
              border: '1px solid rgba(255,255,255,0.25)',
              boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
              pointerEvents: 'none',
            }}
          >
            {numberingSystem === 'FDI' ? descriptor.fdi : descriptor.universal}
          </span>
        </Html>
      )}
    </group>
  );
};
