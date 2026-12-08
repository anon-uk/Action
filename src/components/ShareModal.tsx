import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  CheckCircle2,
  CloudUpload,
  Cpu,
  Download,
  Film,
  Layers,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import {
  ExportCancelledError,
  exportTimelineVideo,
  getProjectDuration,
} from '../engine/exporter';
import {
  EXPORT_PRESETS,
  estimateExportFileSize,
  probeWebCodecsSupport,
  type ExportFormat,
  type ExportPreset,
  type ExportPresetId,
  type WebCodecsSupport,
} from '../engine/exportPresets';
import { getSavedDriveToken, uploadVideoBlobToDrive } from '../engine/googleDrive';
import { formatTimecode } from '../utils/timecode';
import { ProSlider } from './ProSlider';
import { NumericInput } from './NumericInput';
import type {
  ExportProgressInfo,
  ExportSettings,
  LoudnessTarget,
} from '../types/editor';

type DeliverTab = 'video' | 'audio' | 'overlays';
type UiFormat = 'mp4' | 'mov' | 'webm' | 'gif' | 'still-png' | 'still-jpg' | 'wav' | 'm4a' | 'srt';
type UiCodec = 'h264' | 'h265' | 'vp9' | 'av1';
type TimecodePosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

const RESOLUTION_OPTIONS: { label: string; width: number; height: number }[] = [
  { label: '3840 × 2160 (4K UHD)', width: 3840, height: 2160 },
  { label: '2560 × 1440 (QHD 1440p)', width: 2560, height: 1440 },
  { label: '1920 × 1080 (Full HD 1080p)', width: 1920, height: 1080 },
  { label: '1280 × 720 (HD 720p)', width: 1280, height: 720 },
  { label: '1080 × 1920 (Vertical 9:16)', width: 1080, height: 1920 },
  { label: '1080 × 1080 (Square 1:1)', width: 1080, height: 1080 },
  { label: '854 × 480 (Proxy 480p)', width: 854, height: 480 },
  { label: '640 × 360 (GIF / Compact)', width: 640, height: 360 },
];

const PRESET_GROUPS: { title: string; match: (p: ExportPreset) => boolean }[] = [
  { title: 'Web & Social', match: (p) => p.category === 'video' || p.category === 'social' },
  { title: 'Pro Mastering', match: (p) => p.category === 'master' },
  { title: 'Audio Only', match: (p) => p.category === 'audio' },
  { title: 'Animated & Stills', match: (p) => p.category === 'image' },
];

function formatEta(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '0s';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  return `${m}m ${s}s`;
}

function presetToUiFormat(p: ExportPreset): UiFormat {
  if (p.format === 'png') return 'still-png';
  if (p.format === 'jpeg') return 'still-jpg';
  if (p.format === 'webp') return 'still-png';
  return p.format;
}

function uiFormatToEstimateFormat(fmt: UiFormat): ExportFormat {
  if (fmt === 'mov') return 'mp4';
  if (fmt === 'still-png') return 'png';
  if (fmt === 'still-jpg') return 'jpeg';
  if (fmt === 'srt') return 'png';
  return fmt;
}

export const ShareModal: React.FC = () => {
  const { state, dispatch, activeProject } = useEditor();
  const [selectedPresetId, setSelectedPresetId] = useState<ExportPresetId>('youtube-1080');
  const [deliverTab, setDeliverTab] = useState<DeliverTab>('video');

  const [filename, setFilename] = useState(
    () => activeProject.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Action_Master'
  );
  const [uiFormat, setUiFormat] = useState<UiFormat>('mp4');
  const [uiCodec, setUiCodec] = useState<UiCodec>('h264');
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [fps, setFps] = useState(30);
  const [scalingMode, setScalingMode] = useState<'fit' | 'fill' | 'stretch'>('fit');
  const [bitrateMode, setBitrateMode] = useState<'variable' | 'constant'>('variable');
  const [videoBitrateMbps, setVideoBitrateMbps] = useState(12);
  const [quality, setQuality] = useState<'high' | 'medium'>('high');
  const [keyframeIntervalSec, setKeyframeIntervalSec] = useState(2);

  // Audio tab
  const [includeAudio, setIncludeAudio] = useState(true);
  const [audioBitrateKbps, setAudioBitrateKbps] = useState(192);
  const [audioSampleRate, setAudioSampleRate] = useState<44100 | 48000 | 96000>(48000);
  const [wavBitDepth, setWavBitDepth] = useState<16 | 24>(16);
  const [loudnessTarget, setLoudnessTarget] = useState<LoudnessTarget>('web-14');
  const [masterLimiter, setMasterLimiter] = useState(true);

  // Overlays & Range tab
  const [rangeMode, setRangeMode] = useState<'full' | 'range'>('full');
  const [rangeIn, setRangeIn] = useState(0);
  const [rangeOut, setRangeOut] = useState(10);
  const [burnInCaptions, setBurnInCaptions] = useState(true);
  const [exportSrtSidecar, setExportSrtSidecar] = useState(false);
  const [burnInTimecode, setBurnInTimecode] = useState(false);
  const [timecodePosition, setTimecodePosition] = useState<TimecodePosition>('bottom-right');
  const [watermarkText, setWatermarkText] = useState('');
  const [watermarkOpacity, setWatermarkOpacity] = useState(35);

  // Export state & telemetry
  const [webCodecs, setWebCodecs] = useState<WebCodecsSupport | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progressInfo, setProgressInfo] = useState<ExportProgressInfo | null>(null);
  const [measuredFps, setMeasuredFps] = useState<number | null>(null);
  const [doneResult, setDoneResult] = useState<{
    url: string;
    blob: Blob;
    filename: string;
    measuredLufs?: number;
    srtUrl?: string;
    srtFilename?: string;
  } | null>(null);
  const [uploadingDrive, setUploadingDrive] = useState(false);
  const [driveStatus, setDriveStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const exportStartWallRef = useRef<number>(0);

  const duration = getProjectDuration(activeProject);

  // Sync range defaults when opening modal
  useEffect(() => {
    if (!state.showShareModal) return;
    setFilename(activeProject.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Action_Master');
    if (state.timelineRange && state.timelineRange.end > state.timelineRange.start + 0.05) {
      setRangeIn(Number(state.timelineRange.start.toFixed(2)));
      setRangeOut(Number(state.timelineRange.end.toFixed(2)));
    } else {
      setRangeIn(0);
      setRangeOut(Number(Math.max(0.1, duration).toFixed(2)));
    }
    setLoudnessTarget(state.settings.loudnessTarget);
    setAudioSampleRate(state.settings.audioSampleRate);
    setMasterLimiter(state.settings.masterLimiter);
  }, [state.showShareModal, activeProject.name, duration, state.timelineRange, state.settings.loudnessTarget, state.settings.audioSampleRate, state.settings.masterLimiter]);

  // Live probe hardware encoder support whenever resolution/fps changes
  useEffect(() => {
    if (!state.showShareModal) return;
    let cancelled = false;
    probeWebCodecsSupport(width || 1920, height || 1080, fps || 30)
      .then((res) => {
        if (!cancelled) setWebCodecs(res);
      })
      .catch(() => {
        if (!cancelled) setWebCodecs(null);
      });
    return () => {
      cancelled = true;
    };
  }, [state.showShareModal, width, height, fps]);

  const applyPreset = (preset: ExportPreset) => {
    setSelectedPresetId(preset.id);
    setUiFormat(presetToUiFormat(preset));
    if (preset.codec === 'vp9') setUiCodec('vp9');
    else if (preset.codec === 'av1') setUiCodec('av1');
    else setUiCodec('h264');
    if (preset.width > 0 && preset.height > 0) {
      setWidth(preset.width);
      setHeight(preset.height);
    }
    if (preset.fps > 0) setFps(preset.fps);
    if (preset.videoBitrateMbps > 0) setVideoBitrateMbps(preset.videoBitrateMbps);
    setBitrateMode(preset.bitrateMode);
    if (preset.keyframeIntervalSec > 0) setKeyframeIntervalSec(preset.keyframeIntervalSec);
    setScalingMode(preset.scalingMode);
    setIncludeAudio(preset.includeAudio);
    setAudioSampleRate(preset.audioSampleRate);
    if (preset.audioBitrateKbps > 0) setAudioBitrateKbps(Math.min(320, preset.audioBitrateKbps));
    setLoudnessTarget(preset.loudnessTarget);
    setQuality(preset.videoBitrateMbps >= 10 || preset.format === 'wav' ? 'high' : 'medium');
    if (preset.category === 'audio') setDeliverTab('audio');
    else setDeliverTab('video');
  };

  const activeExportDuration = useMemo(() => {
    if (rangeMode === 'range' && rangeOut > rangeIn + 0.05) {
      return Math.min(duration, rangeOut) - Math.max(0, rangeIn);
    }
    return Math.max(0.1, duration);
  }, [rangeMode, rangeIn, rangeOut, duration]);

  const estimatedSize = useMemo(() => {
    if (uiFormat === 'srt') {
      const cues = activeProject.captions?.length ?? 0;
      return `~${Math.max(1, Math.round(cues * 0.12))} KB`;
    }
    return estimateExportFileSize({
      durationSec: activeExportDuration,
      format: uiFormatToEstimateFormat(uiFormat),
      videoBitrateMbps,
      includeAudio,
      audioBitrateKbps,
      audioSampleRate,
      audioBitDepth: wavBitDepth,
      width,
      height,
      fps,
    });
  }, [
    uiFormat,
    activeProject.captions,
    activeExportDuration,
    videoBitrateMbps,
    includeAudio,
    audioBitrateKbps,
    audioSampleRate,
    wavBitDepth,
    width,
    height,
    fps,
  ]);

  if (!state.showShareModal) return null;

  const driveToken = getSavedDriveToken();
  const isAudioOnly = uiFormat === 'wav' || uiFormat === 'm4a';
  const isStillOrSrt = uiFormat === 'still-png' || uiFormat === 'still-jpg' || uiFormat === 'srt';
  const isVideoContainer = uiFormat === 'mp4' || uiFormat === 'mov' || uiFormat === 'webm';

  const handleExport = async () => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    exportStartWallRef.current = performance.now();

    setExporting(true);
    setErrorMsg(null);
    setDriveStatus(null);
    setDoneResult(null);
    setMeasuredFps(null);
    setProgressInfo({ phase: 'preparing', progress: 0, message: 'Initializing export…' });
    dispatch({ type: 'SET_PLAYING', isPlaying: false });
    dispatch({ type: 'SET_EXPORT_PROGRESS', progress: 0 });

    const baseFormat: ExportSettings['format'] =
      uiFormat === 'mov' || uiFormat === 'srt'
        ? 'mp4'
        : uiFormat === 'still-png' || uiFormat === 'still-jpg'
          ? 'still'
          : uiFormat;

    const formatOverride: 'mov' | 'srt' | 'still-png' | 'still-jpg' | undefined =
      uiFormat === 'mov' || uiFormat === 'srt' || uiFormat === 'still-png' || uiFormat === 'still-jpg'
        ? uiFormat
        : undefined;

    const mappedCodec = (
      uiCodec === 'h264' ? 'avc' : uiCodec === 'h265' ? 'hevc' : uiCodec
    ) as ExportSettings['codec'];

    const exportSettings: ExportSettings = {
      filename,
      width,
      height,
      fps,
      format: baseFormat,
      quality,
      presetId: selectedPresetId,
      codec: mappedCodec,
      videoBitrateMbps,
      bitrateMode,
      keyframeIntervalSec,
      scalingMode,
      includeAudio,
      audioSampleRate,
      audioBitrateKbps,
      loudnessTarget,
      masterLimiter,
      rangeMode: uiFormat === 'still-png' || uiFormat === 'still-jpg' ? 'playhead' : rangeMode,
      rangeIn: rangeMode === 'range' ? rangeIn : undefined,
      rangeOut: rangeMode === 'range' ? rangeOut : undefined,
      burnInCaptions,
      exportSrtSidecar,
      burnInTimecode,
      watermarkText: watermarkText.trim() || undefined,
      watermarkOpacity,
      stillFormat: uiFormat === 'still-jpg' ? 'jpeg' : 'png',
    };

    try {
      const result = await exportTimelineVideo(
        activeProject,
        state.assets,
        exportSettings,
        (p) => {
          dispatch({ type: 'SET_EXPORT_PROGRESS', progress: p });
        },
        {
          signal: controller.signal,
          playhead: state.playhead,
          wavBitDepth,
          formatOverride,
          onProgressInfo: (info) => {
            setProgressInfo(info);
            dispatch({ type: 'SET_EXPORT_PROGRESS_INFO', info });
            if (info.currentFrame && info.currentFrame > 0) {
              const elapsed = Math.max(0.05, (performance.now() - exportStartWallRef.current) / 1000);
              setMeasuredFps(info.currentFrame / elapsed);
            }
          },
        }
      );

      const url = URL.createObjectURL(result.blob);
      const srtUrl = result.srtBlob ? URL.createObjectURL(result.srtBlob) : undefined;
      setDoneResult({
        url,
        blob: result.blob,
        filename: result.filename,
        measuredLufs: result.measuredLufs,
        srtUrl,
        srtFilename: result.srtFilename,
      });

      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();

      if (srtUrl && result.srtFilename) {
        const srtLink = document.createElement('a');
        srtLink.href = srtUrl;
        srtLink.download = result.srtFilename;
        setTimeout(() => srtLink.click(), 250);
      }
    } catch (err) {
      if (err instanceof ExportCancelledError) {
        setErrorMsg('Export cancelled.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Export failed');
      }
    } finally {
      abortControllerRef.current = null;
      setExporting(false);
      setTimeout(() => {
        dispatch({ type: 'SET_EXPORT_PROGRESS', progress: null });
        dispatch({ type: 'SET_EXPORT_PROGRESS_INFO', info: null });
      }, 1400);
    }
  };

  const handleCancelExport = () => {
    abortControllerRef.current?.abort();
  };

  const handleUploadToDrive = async () => {
    if (!doneResult || !driveToken) return;
    setUploadingDrive(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadVideoBlobToDrive(driveToken, doneResult.blob, doneResult.filename);
      setDriveStatus(`Uploaded "${uploaded.name}" to Google Drive / Action Video Projects`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Drive upload failed');
    } finally {
      setUploadingDrive(false);
    }
  };

  const resKey = `${width}x${height}`;
  const hasMatchingRes = RESOLUTION_OPTIONS.some((r) => `${r.width}x${r.height}` === resKey);
  const progressPct = Math.round((progressInfo?.progress ?? state.exportProgress ?? 0) * 100);

  return (
    <div
      className="fcp-modal-backdrop"
      onClick={() => !exporting && dispatch({ type: 'SET_SHARE_MODAL', open: false })}
    >
      <div
        className="fcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Deliver and Export Master File"
        style={{
          width: 860,
          maxWidth: '94vw',
          height: 610,
          maxHeight: '90vh',
          borderRadius: 8,
          colorScheme: 'dark',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="fcp-modal-header" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Film size={16} color="var(--fcp-accent-blue)" />
            <span>Deliver — Export &amp; Mastering</span>
          </div>
          <button
            className="fcp-icon-btn"
            aria-label="Close Export Dialog"
            disabled={exporting}
            onClick={() => dispatch({ type: 'SET_SHARE_MODAL', open: false })}
          >
            <X size={15} />
          </button>
        </div>

        {/* Two-Column Body */}
        <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {/* LEFT COLUMN: Categorized Presets + Hardware Badge */}
          <aside
            style={{
              width: 252,
              minWidth: 236,
              background: 'var(--md-sys-color-surface-container-low)',
              borderRight: '1px solid var(--md-sys-color-outline-variant)',
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
            }}
          >
            {/* Live Hardware Encoder Badge */}
            <div
              style={{
                padding: '10px 12px',
                borderBottom: '1px solid var(--md-sys-color-outline-variant)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--fcp-text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Cpu size={12} /> WebCodecs Engine
                </span>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: 6,
                    background: webCodecs?.hardwareAccel
                      ? 'rgba(109, 213, 140, 0.16)'
                      : 'rgba(246, 196, 108, 0.16)',
                    color: webCodecs?.hardwareAccel ? '#6dd58c' : '#f6c46c',
                  }}
                >
                  {webCodecs ? (webCodecs.hardwareAccel ? 'HW Accelerated' : 'Software') : 'Probing…'}
                </span>
              </div>
              {webCodecs && (
                <div style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--fcp-text-muted)' }}>
                  {[
                    webCodecs.h264 && 'H.264',
                    webCodecs.vp9 && 'VP9',
                    webCodecs.av1 && 'AV1',
                    webCodecs.aac && 'AAC',
                    webCodecs.opus && 'Opus',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Canvas Fallback'}
                </div>
              )}
            </div>

            {/* Preset List */}
            <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {PRESET_GROUPS.map((group) => {
                const items = EXPORT_PRESETS.filter(group.match);
                if (items.length === 0) return null;
                return (
                  <div key={group.title}>
                    <div
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        color: 'var(--fcp-text-muted)',
                        padding: '2px 6px 4px',
                      }}
                    >
                      {group.title}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {items.map((preset) => {
                        const active = selectedPresetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            disabled={exporting}
                            className={`fcp-tree-item ${active ? 'active' : ''}`}
                            style={{
                              padding: '7px 9px',
                              borderRadius: 8,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'stretch',
                              gap: 2,
                              textAlign: 'left',
                            }}
                            onClick={() => applyPreset(preset)}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 600 }}>{preset.label}</span>
                              <span
                                style={{
                                  fontSize: 9.5,
                                  fontFamily: 'var(--font-mono)',
                                  padding: '1px 5px',
                                  borderRadius: 5,
                                  background: 'rgba(255,255,255,0.08)',
                                  color: active ? 'var(--md-sys-color-primary)' : 'var(--fcp-text-muted)',
                                  flexShrink: 0,
                                }}
                              >
                                {preset.badge}
                              </span>
                            </div>
                            {active && (
                              <span style={{ fontSize: 10, color: 'var(--fcp-text-muted)', lineHeight: 1.3 }}>
                                {preset.description}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* RIGHT COLUMN: File Name + 3 Sub-Tabs + Settings */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            {/* Top Bar: Filename + Sub-tabs */}
            <div
              style={{
                padding: '12px 18px 10px',
                borderBottom: '1px solid var(--md-sys-color-outline-variant)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '86px 1fr', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 11.5, color: 'var(--fcp-text-secondary)', fontWeight: 600 }}>File Name</span>
                <input
                  className="fcp-input"
                  style={{ height: 30, borderRadius: 8 }}
                  value={filename}
                  disabled={exporting}
                  onChange={(e) => setFilename(e.target.value)}
                />
              </div>

              <div className="fcp-segmented" style={{ alignSelf: 'flex-start', borderRadius: 8 }}>
                <button
                  className={deliverTab === 'video' ? 'active' : ''}
                  onClick={() => setDeliverTab('video')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <SlidersHorizontal size={12} /> Video
                </button>
                <button
                  className={deliverTab === 'audio' ? 'active' : ''}
                  onClick={() => setDeliverTab('audio')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <AudioWaveform size={12} /> Audio
                </button>
                <button
                  className={deliverTab === 'overlays' ? 'active' : ''}
                  onClick={() => setDeliverTab('overlays')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Layers size={12} /> Overlays &amp; Range
                </button>
              </div>
            </div>

            {/* Sub-tab Scrollable Content */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '14px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              {/* SUB-TAB 1: VIDEO */}
              {deliverTab === 'video' && (
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Container, Codec &amp; Video Encoding</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '132px 1fr', alignItems: 'center', gap: 10 }}>
                    <span className="fcp-insp-label">Format</span>
                    <select
                      className="fcp-select"
                      style={{ height: 30, borderRadius: 8 }}
                      value={uiFormat}
                      disabled={exporting}
                      onChange={(e) => {
                        setUiFormat(e.target.value as UiFormat);
                        setSelectedPresetId('custom');
                      }}
                    >
                      <option value="mp4">MP4 Video (.mp4)</option>
                      <option value="mov">QuickTime Movie (.mov)</option>
                      <option value="webm">WebM Video (.webm)</option>
                      <option value="gif">Animated GIF (.gif)</option>
                      <option value="still-png">Current Frame PNG (.png)</option>
                      <option value="still-jpg">Current Frame JPEG (.jpg)</option>
                      <option value="wav">Uncompressed Audio (.wav)</option>
                      <option value="m4a">AAC Audio (.m4a)</option>
                      <option value="srt">SubRip Captions (.srt)</option>
                    </select>

                    {isVideoContainer && (
                      <>
                        <span className="fcp-insp-label">Video Codec</span>
                        <select
                          className="fcp-select"
                          style={{ height: 30, borderRadius: 8 }}
                          value={uiCodec}
                          disabled={exporting}
                          onChange={(e) => {
                            setUiCodec(e.target.value as UiCodec);
                            setSelectedPresetId('custom');
                          }}
                        >
                          <option value="h264">H.264 / AVC (Universal)</option>
                          <option value="h265">H.265 / HEVC (High Efficiency)</option>
                          <option value="vp9">VP9 (Web / Transparent)</option>
                          <option value="av1">AV1 (Next-Gen Compression)</option>
                        </select>
                      </>
                    )}

                    {!isAudioOnly && uiFormat !== 'srt' && (
                      <>
                        <span className="fcp-insp-label">Resolution</span>
                        <select
                          className="fcp-select"
                          style={{ height: 30, borderRadius: 8 }}
                          value={resKey}
                          disabled={exporting}
                          onChange={(e) => {
                            const [w, h] = e.target.value.split('x').map(Number);
                            setWidth(w);
                            setHeight(h);
                            setSelectedPresetId('custom');
                          }}
                        >
                          {!hasMatchingRes && (
                            <option value={resKey}>
                              {width} × {height} (Custom)
                            </option>
                          )}
                          {RESOLUTION_OPTIONS.map((r) => (
                            <option key={r.label} value={`${r.width}x${r.height}`}>
                              {r.label}
                            </option>
                          ))}
                        </select>

                        {!isStillOrSrt && (
                          <>
                            <span className="fcp-insp-label">Frame Rate</span>
                            <select
                              className="fcp-select"
                              style={{ height: 30, borderRadius: 8 }}
                              value={fps}
                              disabled={exporting}
                              onChange={(e) => {
                                setFps(Number(e.target.value));
                                setSelectedPresetId('custom');
                              }}
                            >
                              <option value={15}>15 fps (GIF / Low Bandwidth)</option>
                              <option value={23.976}>23.976 fps (Cinema NTSC)</option>
                              <option value={24}>24 fps (Cinema)</option>
                              <option value={25}>25 fps (PAL)</option>
                              <option value={29.97}>29.97 fps (NTSC)</option>
                              <option value={30}>30 fps (Standard)</option>
                              <option value={50}>50 fps (PAL HFR)</option>
                              <option value={60}>60 fps (High Frame Rate)</option>
                            </select>
                          </>
                        )}

                        <span className="fcp-insp-label">Scaling Mode</span>
                        <div className="fcp-segmented" style={{ justifySelf: 'start', borderRadius: 8 }}>
                          {(
                            [
                              ['fit', 'Fit (Letterbox)'],
                              ['fill', 'Fill (Crop)'],
                              ['stretch', 'Stretch'],
                            ] as const
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              disabled={exporting}
                              className={scalingMode === mode ? 'active' : ''}
                              onClick={() => setScalingMode(mode)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </>
                    )}

                    {isVideoContainer && (
                      <>
                        <span className="fcp-insp-label">Bitrate Mode</span>
                        <div className="fcp-segmented" style={{ justifySelf: 'start', borderRadius: 8 }}>
                          <button
                            disabled={exporting}
                            className={bitrateMode === 'variable' ? 'active' : ''}
                            onClick={() => setBitrateMode('variable')}
                          >
                            VBR (Variable)
                          </button>
                          <button
                            disabled={exporting}
                            className={bitrateMode === 'constant' ? 'active' : ''}
                            onClick={() => setBitrateMode('constant')}
                          >
                            CBR (Constant)
                          </button>
                        </div>

                        <span className="fcp-insp-label">Target Bitrate</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <ProSlider
                            style={{ flex: 1 }}
                            min={1}
                            max={80}
                            step={0.5}
                            defaultValue={12}
                            ariaLabel="Target Video Bitrate Mbps"
                            value={videoBitrateMbps}
                            onChange={(v) => {
                              setVideoBitrateMbps(v);
                              setSelectedPresetId('custom');
                            }}
                          />
                          <NumericInput
                            value={videoBitrateMbps}
                            min={1}
                            max={80}
                            step={0.5}
                            decimals={1}
                            suffix=" Mbps"
                            width={80}
                            ariaLabel="Target Video Bitrate Mbps"
                            onChange={(v) => {
                              setVideoBitrateMbps(v);
                              setSelectedPresetId('custom');
                            }}
                          />
                        </div>

                        <span className="fcp-insp-label">Quality Preset</span>
                        <div className="fcp-segmented" style={{ justifySelf: 'start', borderRadius: 8 }}>
                          <button
                            disabled={exporting}
                            className={quality === 'high' ? 'active' : ''}
                            onClick={() => setQuality('high')}
                          >
                            High / Master
                          </button>
                          <button
                            disabled={exporting}
                            className={quality === 'medium' ? 'active' : ''}
                            onClick={() => setQuality('medium')}
                          >
                            Medium / Web
                          </button>
                        </div>

                        <span className="fcp-insp-label">Keyframe Interval</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <ProSlider
                            style={{ flex: 1 }}
                            min={0.5}
                            max={10}
                            step={0.5}
                            defaultValue={2}
                            ariaLabel="Keyframe Interval Seconds"
                            value={keyframeIntervalSec}
                            onChange={setKeyframeIntervalSec}
                          />
                          <NumericInput
                            value={keyframeIntervalSec}
                            min={0.5}
                            max={10}
                            step={0.5}
                            decimals={1}
                            suffix="s"
                            ariaLabel="Keyframe Interval Seconds"
                            onChange={setKeyframeIntervalSec}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB 2: AUDIO */}
              {deliverTab === 'audio' && (
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Audio Mixdown, Loudness &amp; Mastering</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Include Audio Track</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Offline-render full stereo mix with EQ, compressor &amp; fades
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        disabled={exporting || isStillOrSrt || uiFormat === 'gif'}
                        checked={includeAudio && !isStillOrSrt && uiFormat !== 'gif'}
                        onChange={(e) => setIncludeAudio(e.target.checked)}
                      />
                    </label>

                    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 10 }}>
                      <span className="fcp-insp-label">Audio Bitrate</span>
                      <select
                        className="fcp-select"
                        style={{ height: 30, borderRadius: 8 }}
                        disabled={exporting || !includeAudio || uiFormat === 'wav'}
                        value={audioBitrateKbps}
                        onChange={(e) => setAudioBitrateKbps(Number(e.target.value))}
                      >
                        <option value={128}>128 kbps (Web Standard)</option>
                        <option value={192}>192 kbps (High Quality AAC/Opus)</option>
                        <option value={256}>256 kbps (Podcast / Studio)</option>
                        <option value={320}>320 kbps (Mastering AAC)</option>
                      </select>

                      <span className="fcp-insp-label">Sample Rate</span>
                      <div className="fcp-segmented" style={{ justifySelf: 'start', borderRadius: 8 }}>
                        {([44100, 48000, 96000] as const).map((sr) => (
                          <button
                            key={sr}
                            disabled={exporting || !includeAudio}
                            className={audioSampleRate === sr ? 'active' : ''}
                            onClick={() => setAudioSampleRate(sr)}
                          >
                            {sr / 1000} kHz
                          </button>
                        ))}
                      </div>

                      <span className="fcp-insp-label">WAV Bit Depth</span>
                      <div className="fcp-segmented" style={{ justifySelf: 'start', borderRadius: 8 }}>
                        {([16, 24] as const).map((bits) => (
                          <button
                            key={bits}
                            disabled={exporting || uiFormat !== 'wav'}
                            className={wavBitDepth === bits ? 'active' : ''}
                            onClick={() => setWavBitDepth(bits)}
                          >
                            {bits}-bit PCM
                          </button>
                        ))}
                      </div>

                      <span className="fcp-insp-label">Loudness Target</span>
                      <select
                        className="fcp-select"
                        style={{ height: 30, borderRadius: 8 }}
                        disabled={exporting || !includeAudio}
                        value={loudnessTarget}
                        onChange={(e) => setLoudnessTarget(e.target.value as LoudnessTarget)}
                      >
                        <option value="none">Off (Unprocessed)</option>
                        <option value="web-14">-14 LUFS (YouTube / Web)</option>
                        <option value="ebu-23">-23 LUFS (EBU R128)</option>
                        <option value="atsc-24">-24 LUFS (ATSC Broadcast)</option>
                      </select>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Master -1 dBTP True-Peak Limiter</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Brickwall limiter preventing inter-sample clipping on export
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        disabled={exporting || !includeAudio}
                        checked={masterLimiter}
                        onChange={(e) => setMasterLimiter(e.target.checked)}
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: OVERLAYS & RANGE */}
              {deliverTab === 'overlays' && (
                <>
                  <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                    <div className="fcp-insp-section-header">Export Range</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <span className="fcp-insp-label">Timeline Range</span>
                        <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                          <button
                            disabled={exporting}
                            className={rangeMode === 'full' ? 'active' : ''}
                            onClick={() => setRangeMode('full')}
                          >
                            Full Timeline ({formatTimecode(duration, fps)})
                          </button>
                          <button
                            disabled={exporting}
                            className={rangeMode === 'range' ? 'active' : ''}
                            onClick={() => setRangeMode('range')}
                          >
                            In / Out Range
                          </button>
                        </div>
                      </div>

                      {rangeMode === 'range' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 11, color: 'var(--fcp-text-muted)' }}>In:</span>
                            <NumericInput
                              value={rangeIn}
                              min={0}
                              max={Math.max(0, rangeOut - 0.1)}
                              step={0.1}
                              decimals={2}
                              suffix="s"
                              ariaLabel="Export Range In"
                              onChange={setRangeIn}
                            />
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 11, color: 'var(--fcp-text-muted)' }}>Out:</span>
                            <NumericInput
                              value={rangeOut}
                              min={Math.min(duration, rangeIn + 0.1)}
                              max={Math.max(0.1, duration)}
                              step={0.1}
                              decimals={2}
                              suffix="s"
                              ariaLabel="Export Range Out"
                              onChange={setRangeOut}
                            />
                          </div>
                          <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--fcp-text-muted)' }}>
                            Duration: {formatTimecode(activeExportDuration, fps)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                    <div className="fcp-insp-section-header">Captions, Timecode Burn-In &amp; Watermark</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 11.5 }}>Burn-In Captions</div>
                          <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                            Render styled timeline captions directly onto exported video frames
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          style={{ colorScheme: 'dark' }}
                          disabled={exporting}
                          checked={burnInCaptions}
                          onChange={(e) => setBurnInCaptions(e.target.checked)}
                        />
                      </label>

                      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 11.5 }}>Export .srt Sidecar File</div>
                          <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                            Download matching SubRip subtitle file alongside the video
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          style={{ colorScheme: 'dark' }}
                          disabled={exporting}
                          checked={exportSrtSidecar}
                          onChange={(e) => setExportSrtSidecar(e.target.checked)}
                        />
                      </label>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            style={{ colorScheme: 'dark' }}
                            disabled={exporting}
                            checked={burnInTimecode}
                            onChange={(e) => setBurnInTimecode(e.target.checked)}
                          />
                          <span style={{ fontWeight: 600, fontSize: 11.5 }}>Burn-In Timecode Overlay</span>
                        </label>
                        <select
                          className="fcp-select"
                          style={{ width: 150, height: 28, borderRadius: 8 }}
                          disabled={exporting || !burnInTimecode}
                          value={timecodePosition}
                          onChange={(e) => setTimecodePosition(e.target.value as TimecodePosition)}
                        >
                          <option value="bottom-right">Bottom Right</option>
                          <option value="bottom-left">Bottom Left</option>
                          <option value="top-right">Top Right</option>
                          <option value="top-left">Top Left</option>
                        </select>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: 10 }}>
                        <span className="fcp-insp-label">Watermark Text</span>
                        <input
                          className="fcp-input"
                          style={{ height: 29, borderRadius: 8 }}
                          placeholder="e.g. CONFIDENTIAL — CLIENT REVIEW"
                          disabled={exporting}
                          value={watermarkText}
                          onChange={(e) => setWatermarkText(e.target.value)}
                        />

                        <span className="fcp-insp-label">Watermark Opacity</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <ProSlider
                            style={{ flex: 1 }}
                            min={5}
                            max={100}
                            step={1}
                            defaultValue={35}
                            ariaLabel="Watermark Opacity"
                            value={watermarkOpacity}
                            onChange={setWatermarkOpacity}
                          />
                          <NumericInput
                            value={watermarkOpacity}
                            min={5}
                            max={100}
                            suffix="%"
                            ariaLabel="Watermark Opacity"
                            onChange={setWatermarkOpacity}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* Live Export Telemetry Bar */}
              {(exporting || progressInfo) && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'var(--md-sys-color-surface-container-lowest)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                    <span style={{ fontWeight: 600 }}>
                      {(progressInfo?.phase ?? 'rendering').toUpperCase()} — {progressInfo?.message || 'Processing…'}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{progressPct}%</span>
                  </div>
                  <div style={{ height: 7, borderRadius: 8, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${progressPct}%`,
                        height: '100%',
                        background: 'var(--fcp-accent-blue)',
                        transition: 'width 0.1s linear',
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: 14,
                      flexWrap: 'wrap',
                      fontSize: 10.5,
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--fcp-text-muted)',
                    }}
                  >
                    {progressInfo?.totalFrames !== undefined && (
                      <span>
                        Frame {progressInfo.currentFrame ?? 0}/{progressInfo.totalFrames}
                      </span>
                    )}
                    {measuredFps !== null && <span>{measuredFps.toFixed(1)} fps</span>}
                    {progressInfo?.etaSeconds !== undefined && <span>ETA {formatEta(progressInfo.etaSeconds)}</span>}
                    {doneResult?.measuredLufs !== undefined && (
                      <span style={{ color: '#6dd58c' }}>{doneResult.measuredLufs.toFixed(1)} LUFS</span>
                    )}
                  </div>
                </div>
              )}

              {/* Completion Banner */}
              {doneResult && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'rgba(109, 213, 140, 0.14)',
                    border: '1px solid rgba(109, 213, 140, 0.35)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#6dd58c', fontSize: 11.5 }}>
                      <CheckCircle2 size={15} />
                      <span>
                        Export complete: <strong>{doneResult.filename}</strong>
                        {doneResult.measuredLufs !== undefined
                          ? ` (${doneResult.measuredLufs.toFixed(1)} LUFS)`
                          : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {driveToken && (
                        <button
                          className="fcp-icon-btn active"
                          style={{ borderRadius: 8 }}
                          disabled={uploadingDrive}
                          onClick={handleUploadToDrive}
                        >
                          <CloudUpload size={12} /> {uploadingDrive ? 'Uploading…' : 'Save to Drive'}
                        </button>
                      )}
                      {doneResult.srtUrl && doneResult.srtFilename && (
                        <a
                          href={doneResult.srtUrl}
                          download={doneResult.srtFilename}
                          className="fcp-icon-btn"
                          style={{ textDecoration: 'none', borderRadius: 8 }}
                        >
                          <Download size={12} /> .SRT
                        </a>
                      )}
                      <a
                        href={doneResult.url}
                        download={doneResult.filename}
                        className="fcp-icon-btn primary"
                        style={{ textDecoration: 'none', borderRadius: 8 }}
                      >
                        <Download size={12} /> Save Again
                      </a>
                    </div>
                  </div>
                  {driveStatus && <div style={{ fontSize: 11, color: '#a8c7fa' }}>{driveStatus}</div>}
                </div>
              )}

              {errorMsg && <div style={{ color: '#ff6b6b', fontSize: 11.5 }}>{errorMsg}</div>}
            </div>
          </div>
        </div>

        {/* Footer with Live Estimated Size & Cancel Export */}
        <div
          className="fcp-modal-footer"
          style={{ padding: '12px 18px', justifyContent: 'space-between', gap: 12 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 11.5 }}>
            <span style={{ color: 'var(--fcp-text-muted)' }}>
              Est. Size:{' '}
              <strong style={{ color: 'var(--md-sys-color-on-surface)', fontFamily: 'var(--font-mono)' }}>
                {estimatedSize}
              </strong>
            </span>
            <span style={{ color: 'var(--fcp-text-muted)', fontFamily: 'var(--font-mono)' }}>
              {formatTimecode(activeExportDuration, fps)} · {uiFormat.toUpperCase()}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {exporting ? (
              <button
                className="fcp-icon-btn"
                style={{ borderRadius: 8, color: '#ff8a80', borderColor: 'rgba(255,107,107,0.4)' }}
                onClick={handleCancelExport}
              >
                <Square size={12} /> Cancel Export
              </button>
            ) : (
              <button
                className="fcp-icon-btn"
                style={{ borderRadius: 8 }}
                onClick={() => dispatch({ type: 'SET_SHARE_MODAL', open: false })}
              >
                Close
              </button>
            )}
            <button
              className="fcp-icon-btn primary"
              style={{ borderRadius: 8 }}
              disabled={exporting}
              onClick={handleExport}
            >
              <Download size={13} />
              <span>{exporting ? `Exporting (${progressPct}%)…` : 'Start Export'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
