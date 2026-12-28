import React, { useCallback, useMemo, useRef, useState } from 'react';
import './DentalChartSDK.css';
import type {
  AgeGroup,
  AnatomyVisibility,
  ClaimOutputPayload,
  ClinicalDepth,
  FullMouthChartState,
  NecessityType,
  SurfaceCondition,
  ToothClinicalState,
  ToothSurface,
  WholeToothStatus,
} from '../types/dental';
import {
  DEFAULT_TOOTH_STATE,
  deriveBillingCodes,
  getTeethForAgeGroup,
} from '../data/dentitionConfig';
import { buildAnnotatedClaimPng } from '../utils/snapshotExporter';
import { ArchScene3D } from './ArchScene3D';
import { Odontogram2DRosette } from './Odontogram2DRosette';

export interface DentalChartSDKProps {
  clinicianId?: string;
  initialAgeGroup?: AgeGroup;
  initialChartState?: FullMouthChartState;
  onExportClaim?: (payload: ClaimOutputPayload) => void;
}

export const DentalChartSDK: React.FC<DentalChartSDKProps> = ({
  clinicianId = 'NHRA-BH-40921',
  initialAgeGroup = 'adult',
  initialChartState = {
    '36': {
      ...DEFAULT_TOOTH_STATE,
      surfaces: { M: 'caries', O: 'caries' },
      deepestLayer: 'dentin',
    },
    '16': {
      ...DEFAULT_TOOTH_STATE,
      surfaces: { O: 'restoration' },
    },
  },
  onExportClaim,
}) => {
  const [ageGroup, setAgeGroup] = useState<AgeGroup>(initialAgeGroup);
  const [numberingSystem, setNumberingSystem] = useState<'FDI' | 'Universal'>('FDI');
  const [viewMode, setViewMode] = useState<'arch' | 'focus'>('arch');
  const [jawOpenAngle, setJawOpenAngle] = useState<number>(0.35);
  const [brushMode, setBrushMode] = useState<SurfaceCondition>('caries');

  const [anatomy, setAnatomy] = useState<AnatomyVisibility>({
    enamel: true,
    dentin: true,
    pulp: true,
    gingiva: true,
    alveolarBone: false, // Clean clinical look on boot; toggleable anytime
    xrayMode: false,
  });

  const [chartState, setChartState] = useState<FullMouthChartState>(initialChartState);
  const teeth = useMemo(() => getTeethForAgeGroup(ageGroup), [ageGroup]);

  const [selectedFdi, setSelectedFdi] = useState<string>('36');
  const activeTooth = useMemo(
    () => teeth.find((t) => t.fdi === selectedFdi) ?? teeth[0],
    [teeth, selectedFdi]
  );

  const activeFinding: ToothClinicalState = chartState[activeTooth.fdi] ?? DEFAULT_TOOTH_STATE;
  const rawCaptureRef = useRef<(() => string) | null>(null);
  const [exportedPayload, setExportedPayload] = useState<ClaimOutputPayload | null>(null);

  const updateTooth = useCallback(
    (fdi: string, updater: (prev: ToothClinicalState) => ToothClinicalState) => {
      setChartState((prev) => {
        const current = prev[fdi] ?? { ...DEFAULT_TOOTH_STATE, surfaces: {} };
        return { ...prev, [fdi]: updater(current) };
      });
    },
    []
  );

  const handleSurfaceToggle = useCallback(
    (fdi: string, surface: ToothSurface) => {
      updateTooth(fdi, (curr) => {
        const nextSurfaces = { ...curr.surfaces };
        if (nextSurfaces[surface] === brushMode) delete nextSurfaces[surface];
        else nextSurfaces[surface] = brushMode;
        return { ...curr, surfaces: nextSurfaces };
      });
    },
    [brushMode, updateTooth]
  );

  const handleToggleAbscess = useCallback(
    (fdi: string) => {
      updateTooth(fdi, (curr) => ({
        ...curr,
        periapicalAbscess: {
          present: !curr.periapicalAbscess.present,
          diameterMm: !curr.periapicalAbscess.present ? 3.5 : 0,
        },
      }));
    },
    [updateTooth]
  );

  const handleCyclePulp = useCallback(
    (fdi: string) => {
      updateTooth(fdi, (curr) => ({
        ...curr,
        pulpStatus:
          curr.pulpStatus === 'normal'
            ? 'pulpitis'
            : curr.pulpStatus === 'pulpitis'
            ? 'root_canal'
            : 'normal',
      }));
    },
    [updateTooth]
  );

  const handleAgeSwitch = (nextAge: AgeGroup) => {
    setAgeGroup(nextAge);
    const nextList = getTeethForAgeGroup(nextAge);
    if (!nextList.some((t) => t.fdi === selectedFdi)) {
      setSelectedFdi(nextList[0].fdi);
    }
  };

  const liveCodes = deriveBillingCodes(
    activeFinding.wholeStatus,
    activeFinding.surfaces,
    activeFinding.deepestLayer,
    activeFinding.pulpStatus,
    activeFinding.periapicalAbscess.present,
    activeTooth.category
  );

  const handleGenerateClaim = async () => {
    if (!rawCaptureRef.current) return;
    const recordedAt = new Date().toISOString();
    const png = await buildAnnotatedClaimPng({
      rawWebglDataUrl: rawCaptureRef.current(),
      clinicianId,
      ageGroup,
      tooth: activeTooth,
      finding: activeFinding,
      codes: liveCodes,
      recordedAt,
    });

    const missingTeethFDI = Object.entries(chartState)
      .filter(([, st]) => st.wholeStatus === 'missing')
      .map(([fdi]) => fdi);

    const payload: ClaimOutputPayload = {
      schemaVersion: '2.0.0',
      audit: { clinicianId, recordedAt, patientAgeGroup: ageGroup },
      selectedTooth: {
        fdi: activeTooth.fdi,
        universal: activeTooth.universal,
        name: activeTooth.name,
        dentition: activeTooth.dentition,
      },
      toothFinding: activeFinding,
      fullMouthSummary: {
        affectedTeethCount: Object.keys(chartState).length,
        missingTeethFDI,
        activeFindingsByTooth: chartState,
      },
      suggestedCodes: liveCodes,
      evidenceSnapshotPng: png,
    };

    setExportedPayload(payload);
    onExportClaim?.(payload);
  };

  return (
    <div className="d3d-root">
      {/* TOP MODERN COMMAND BAR */}
      <header className="d3d-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div className="d3d-brand">
            <span className="d3d-brand-dot" />
            <span style={{ fontSize: 13.5, fontWeight: 700, letterSpacing: '-0.01em' }}>
              Odonto3D <span style={{ color: '#64748b', fontWeight: 500 }}>Clinical SDK</span>
            </span>
          </div>

          <div className="d3d-segmented">
            {(
              [
                ['pediatric', 'Pediatric (20)'],
                ['mixed', 'Mixed (24)'],
                ['adult', 'Adult (32)'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`d3d-seg-btn ${ageGroup === key ? 'active' : ''}`}
                onClick={() => handleAgeSwitch(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="d3d-layer-pills">
          {(
            [
              ['enamel', 'Enamel'],
              ['dentin', 'Dentin'],
              ['pulp', 'Pulp'],
              ['gingiva', 'Gingiva'],
              ['alveolarBone', 'Bone'],
              ['xrayMode', 'X-Ray'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className={`d3d-pill ${k === 'xrayMode' ? 'xray' : ''} ${anatomy[k] ? 'active' : ''}`}
              onClick={() => setAnatomy((prev) => ({ ...prev, [k]: !prev[k] }))}
            >
              {label}
            </button>
          ))}
          <button
            className="d3d-pill active"
            onClick={() => setNumberingSystem((n) => (n === 'FDI' ? 'Universal' : 'FDI'))}
          >
            {numberingSystem} #
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <div className="d3d-workspace">
        {/* 3D VIEWPORT */}
        <div className="d3d-viewport">
          <ArchScene3D
            ageGroup={ageGroup}
            teeth={teeth}
            chartState={chartState}
            anatomy={anatomy}
            jawOpenAngle={jawOpenAngle}
            viewMode={viewMode}
            selectedTooth={activeTooth}
            numberingSystem={numberingSystem}
            onSelectTooth={setSelectedFdi}
            onClickSurface={handleSurfaceToggle}
            onToggleAbscess={handleToggleAbscess}
            onCyclePulp={handleCyclePulp}
            captureRef={rawCaptureRef}
          />

          {/* Top-Left Floating Glass Tooth Card */}
          <div className="d3d-glass-hud d3d-hud-top-left">
            <div className="d3d-tooth-badge">
              {numberingSystem === 'FDI' ? activeTooth.fdi : activeTooth.universal}
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
                {activeTooth.name}
              </div>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 2 }}>
                FDI #{activeTooth.fdi} • Univ #{activeTooth.universal} • {activeTooth.rootCount} Root(s)
              </div>
            </div>
          </div>

          {/* Top-Right Camera Mode Switcher (Full Arch vs Isolate Tooth) */}
          <div className="d3d-glass-hud d3d-hud-top-right">
            <button
              className={`d3d-cam-btn ${viewMode === 'arch' ? 'active' : ''}`}
              onClick={() => setViewMode('arch')}
            >
              Full Arch
            </button>
            <button
              className={`d3d-cam-btn ${viewMode === 'focus' ? 'active' : ''}`}
              onClick={() => setViewMode('focus')}
            >
              Isolate Tooth #{activeTooth.fdi}
            </button>
          </div>

          {/* Bottom Floating Odontogram Dock */}
          <div className="d3d-glass-hud d3d-hud-bottom">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: '#94a3b8' }}>
                  JAW ARTICULATION
                </span>
                <input
                  type="range"
                  min={0.05}
                  max={1.0}
                  step={0.05}
                  value={jawOpenAngle}
                  onChange={(e) => setJawOpenAngle(Number(e.target.value))}
                  style={{ width: 140, accentColor: '#38bdf8', cursor: 'pointer' }}
                />
              </div>
              <span style={{ fontSize: 11, color: '#64748b' }}>
                Click crown surfaces directly or select from FDI chart below
              </span>
            </div>

            <div className="d3d-odontogram-strip">
              {teeth.map((t) => {
                const st = chartState[t.fdi];
                const flagged =
                  st &&
                  (Object.keys(st.surfaces).length > 0 ||
                    st.wholeStatus !== 'present' ||
                    st.pulpStatus !== 'normal' ||
                    st.periapicalAbscess.present);
                const selected = t.fdi === activeTooth.fdi;
                return (
                  <button
                    key={t.fdi}
                    className={`d3d-tooth-chip ${selected ? 'selected' : ''} ${flagged ? 'flagged' : ''}`}
                    onClick={() => setSelectedFdi(t.fdi)}
                  >
                    {numberingSystem === 'FDI' ? t.fdi : t.universal}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT INSPECTOR PANEL */}
        <aside className="d3d-inspector">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Clinical Claim Inspector</div>
              <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                Real-time diagnosis & pre-auth coder
              </div>
            </div>
            <div
              style={{
                padding: '5px 10px',
                borderRadius: 9,
                background: 'rgba(14, 165, 233, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                fontSize: 11.5,
                fontWeight: 700,
                color: '#38bdf8',
              }}
            >
              {liveCodes.icd10} • {liveCodes.cdt}
            </div>
          </div>

          {/* Card 1: Baseline Tooth State */}
          <div className="d3d-card">
            <div className="d3d-card-label">
              <span>Tooth Status</span>
              <span style={{ color: '#38bdf8' }}>{activeFinding.wholeStatus}</span>
            </div>
            <div className="d3d-grid-4">
              {(['present', 'missing', 'crown', 'implant'] as WholeToothStatus[]).map((ws) => (
                <button
                  key={ws}
                  className={`d3d-action-btn ${activeFinding.wholeStatus === ws ? 'active-cyan' : ''}`}
                  onClick={() => updateTooth(activeTooth.fdi, (c) => ({ ...c, wholeStatus: ws }))}
                >
                  {ws.charAt(0).toUpperCase() + ws.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {/* Card 2: Surface Rosette + Pathology Brush */}
          <div className="d3d-card">
            <div className="d3d-card-label">
              <span>5-Surface Zone Mapping</span>
              <span>MODBL</span>
            </div>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <Odontogram2DRosette
                surfaces={activeFinding.surfaces}
                onToggle={(s) => handleSurfaceToggle(activeTooth.fdi, s)}
              />
              <div style={{ flex: 1 }}>
                <div className="d3d-grid-3" style={{ marginBottom: 8 }}>
                  <button
                    className={`d3d-action-btn ${brushMode === 'caries' ? 'active-red' : ''}`}
                    onClick={() => setBrushMode('caries')}
                  >
                    Caries
                  </button>
                  <button
                    className={`d3d-action-btn ${brushMode === 'restoration' ? 'active-blue' : ''}`}
                    onClick={() => setBrushMode('restoration')}
                  >
                    Filling
                  </button>
                  <button
                    className={`d3d-action-btn ${brushMode === 'fracture' ? 'active-amber' : ''}`}
                    onClick={() => setBrushMode('fracture')}
                  >
                    Fracture
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  {(['M', 'O', 'D', 'B', 'L'] as ToothSurface[]).map((s) => {
                    const st = activeFinding.surfaces[s];
                    const activeCls =
                      st === 'caries'
                        ? 'active-red'
                        : st === 'restoration'
                        ? 'active-blue'
                        : st === 'fracture'
                        ? 'active-amber'
                        : '';
                    return (
                      <button
                        key={s}
                        style={{ flex: 1 }}
                        className={`d3d-action-btn ${activeCls}`}
                        onClick={() => handleSurfaceToggle(activeTooth.fdi, s)}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Card 3: Depth & Endodontic Pulp */}
          <div className="d3d-card">
            <div className="d3d-card-label">
              <span>Anatomical Penetration & Endodontics</span>
            </div>
            <div className="d3d-grid-3" style={{ marginBottom: 8 }}>
              {(['enamel', 'dentin', 'pulp'] as ClinicalDepth[]).map((d) => (
                <button
                  key={d}
                  className={`d3d-action-btn ${activeFinding.deepestLayer === d ? 'active-cyan' : ''}`}
                  onClick={() => updateTooth(activeTooth.fdi, (c) => ({ ...c, deepestLayer: d }))}
                >
                  {d.charAt(0).toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
            <button
              style={{ width: '100%' }}
              className={`d3d-action-btn ${
                activeFinding.pulpStatus === 'pulpitis'
                  ? 'active-red'
                  : activeFinding.pulpStatus === 'root_canal'
                  ? 'active-blue'
                  : ''
              }`}
              onClick={() => {
                setAnatomy((a) => ({ ...a, xrayMode: true }));
                handleCyclePulp(activeTooth.fdi);
              }}
            >
              Endodontic Pulp: {activeFinding.pulpStatus.replace('_', ' ').toUpperCase()}
            </button>
          </div>

          {/* Card 4: Periapical, Perio & Claim Classification */}
          <div className="d3d-card">
            <div className="d3d-card-label">
              <span>Metrics & Payer Necessity</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#cbd5e1', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={activeFinding.periapicalAbscess.present}
                  onChange={() => handleToggleAbscess(activeTooth.fdi)}
                  style={{ accentColor: '#f43f5e' }}
                />
                Periapical Lesion (mm)
              </label>
              <input
                type="number"
                min={1}
                max={12}
                step={0.5}
                disabled={!activeFinding.periapicalAbscess.present}
                value={activeFinding.periapicalAbscess.diameterMm || 3.5}
                onChange={(e) =>
                  updateTooth(activeTooth.fdi, (c) => ({
                    ...c,
                    periapicalAbscess: { present: true, diameterMm: Number(e.target.value) },
                  }))
                }
                style={cleanNumInput}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 12.5, color: '#cbd5e1' }}>Periodontal Pocket (mm)</span>
              <input
                type="number"
                min={1}
                max={12}
                step={1}
                value={activeFinding.periodontalPocketMm}
                onChange={(e) =>
                  updateTooth(activeTooth.fdi, (c) => ({
                    ...c,
                    periodontalPocketMm: Number(e.target.value),
                  }))
                }
                style={cleanNumInput}
              />
            </div>

            <select
              value={activeFinding.clinicalNecessity}
              onChange={(e) =>
                updateTooth(activeTooth.fdi, (c) => ({
                  ...c,
                  clinicalNecessity: e.target.value as NecessityType,
                }))
              }
              style={cleanSelect}
            >
              <option value="therapeutic">Therapeutic (Covered — Caries / Endo / Perio)</option>
              <option value="trauma">Trauma / Fracture Reconstruction</option>
              <option value="cosmetic">Cosmetic (Excluded under SEHATI Basic)</option>
            </select>
          </div>

          <button className="d3d-primary-cta" onClick={handleGenerateClaim}>
            Capture Pre-Auth Evidence + Claim JSON
          </button>

          {exportedPayload && (
            <div className="d3d-card" style={{ marginTop: 14 }}>
              <div className="d3d-card-label">
                <span>Generated Claim Attachment</span>
                <span style={{ color: '#38bdf8' }}>Ready</span>
              </div>
              <img
                src={exportedPayload.evidenceSnapshotPng}
                alt="Claim Snapshot"
                style={{ width: '100%', borderRadius: 10, border: '1px solid rgba(148,163,184,0.2)', marginBottom: 10 }}
              />
              <pre
                style={{
                  background: '#050811',
                  color: '#94a3b8',
                  padding: 10,
                  borderRadius: 9,
                  fontSize: 11,
                  maxHeight: 150,
                  overflow: 'auto',
                  margin: 0,
                }}
              >
                {JSON.stringify({ ...exportedPayload, evidenceSnapshotPng: '[BASE64_PNG]' }, null, 2)}
              </pre>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

const cleanNumInput: React.CSSProperties = {
  width: 64,
  padding: '5px 8px',
  borderRadius: 8,
  border: '1px solid rgba(148, 163, 184, 0.22)',
  background: 'rgba(7, 11, 20, 0.8)',
  color: '#f8fafc',
  fontSize: 12.5,
  fontWeight: 600,
};

const cleanSelect: React.CSSProperties = {
  width: '100%',
  padding: '9px 10px',
  borderRadius: 9,
  border: '1px solid rgba(148, 163, 184, 0.22)',
  background: 'rgba(7, 11, 20, 0.85)',
  color: '#f8fafc',
  fontSize: 12.5,
};
