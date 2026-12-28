import React from 'react';
import type { SurfaceCondition, ToothSurface } from '../types/dental';

export const Odontogram2DRosette: React.FC<{
  surfaces: Partial<Record<ToothSurface, SurfaceCondition>>;
  onToggle: (s: ToothSurface) => void;
}> = ({ surfaces, onToggle }) => {
  const colorOf = (s: ToothSurface) => {
    const c = surfaces[s];
    if (c === 'caries') return '#ef4444';
    if (c === 'restoration') return '#3b82f6';
    if (c === 'fracture') return '#f59e0b';
    return '#1e293b';
  };

  return (
    <svg width="88" height="88" viewBox="0 0 100 100" style={{ flexShrink: 0 }}>
      <polygon points="10,10 90,10 68,32 32,32" fill={colorOf('B')} stroke="#475569" strokeWidth="2" style={{ cursor: 'pointer' }} onClick={() => onToggle('B')} />
      <text x="50" y="25" fontSize="11" fontWeight="700" textAnchor="middle" fill="#f8fafc" pointerEvents="none">B</text>

      <polygon points="32,68 68,68 90,90 10,90" fill={colorOf('L')} stroke="#475569" strokeWidth="2" style={{ cursor: 'pointer' }} onClick={() => onToggle('L')} />
      <text x="50" y="84" fontSize="11" fontWeight="700" textAnchor="middle" fill="#f8fafc" pointerEvents="none">L</text>

      <polygon points="10,10 32,32 32,68 10,90" fill={colorOf('D')} stroke="#475569" strokeWidth="2" style={{ cursor: 'pointer' }} onClick={() => onToggle('D')} />
      <text x="21" y="54" fontSize="11" fontWeight="700" textAnchor="middle" fill="#f8fafc" pointerEvents="none">D</text>

      <polygon points="68,32 90,10 90,90 68,68" fill={colorOf('M')} stroke="#475569" strokeWidth="2" style={{ cursor: 'pointer' }} onClick={() => onToggle('M')} />
      <text x="79" y="54" fontSize="11" fontWeight="700" textAnchor="middle" fill="#f8fafc" pointerEvents="none">M</text>

      <rect x="32" y="32" width="36" height="36" fill={colorOf('O')} stroke="#475569" strokeWidth="2" style={{ cursor: 'pointer' }} onClick={() => onToggle('O')} />
      <text x="50" y="54" fontSize="12" fontWeight="700" textAnchor="middle" fill="#f8fafc" pointerEvents="none">O</text>
    </svg>
  );
};
