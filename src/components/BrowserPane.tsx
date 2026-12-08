import React, { useMemo, useState } from 'react';
import {
  Clapperboard,
  Film,
  Folder,
  FolderPlus,
  Grid,
  List,
  Music,
  Plus,
  Search,
  Star,
  Tag,
  Type,
  Sparkles,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import {
  GENERATOR_CATEGORIES,
  GENERATOR_PRESETS,
  TITLE_CATEGORIES,
  TITLE_PRESETS,
} from '../utils/catalog';
import { formatShortDuration } from '../utils/timecode';
import { importLocalFile } from '../utils/demoMedia';
import { PresetPreviewThumb } from './PresetPreviewThumb';
import type { BrowserFilter, MediaAsset } from '../types/editor';

export const BrowserPane: React.FC<{ widthPx?: number }> = ({ widthPx }) => {
  const { state, dispatch, activeProject } = useEditor();
  const [skimmedCardId, setSkimmedCardId] = useState<string | null>(null);
  const [skimmedPct, setSkimmedPct] = useState<number>(0);
  const [tgTab, setTgTab] = useState<'all' | 'titles' | 'generators'>('all');
  const [tgSearch, setTgSearch] = useState('');
  const [titleCategory, setTitleCategory] = useState<string>('All');
  const [generatorCategory, setGeneratorCategory] = useState<string>('All');

  const editInsertMode = state.editInsertMode ?? 'all';

  const filteredTitles = useMemo(() => {
    const q = tgSearch.trim().toLowerCase();
    return TITLE_PRESETS.filter((tp) => {
      if (titleCategory !== 'All' && tp.category !== titleCategory) return false;
      if (
        q &&
        !tp.name.toLowerCase().includes(q) &&
        !tp.category.toLowerCase().includes(q) &&
        !tp.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tgSearch, titleCategory]);

  const filteredGenerators = useMemo(() => {
    const q = tgSearch.trim().toLowerCase();
    return GENERATOR_PRESETS.filter((gp) => {
      if (generatorCategory !== 'All' && gp.category !== generatorCategory) return false;
      if (
        q &&
        !gp.name.toLowerCase().includes(q) &&
        !gp.category.toLowerCase().includes(q) &&
        !gp.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tgSearch, generatorCategory]);

  const usedAssetIds = useMemo(
    () => new Set(activeProject.clips.map((c) => c.assetId)),
    [activeProject.clips]
  );

  const filteredAssets = useMemo(() => {
    return state.assets.filter((asset) => {
      // Event or Smart Collection filter
      if (state.activeSmartCollection === 'all-video' && asset.kind !== 'video') return false;
      if (state.activeSmartCollection === 'audio-only' && asset.kind !== 'audio') return false;
      if (state.activeSmartCollection === 'favorites' && asset.rating !== 'favorite') return false;
      if (!state.activeSmartCollection && asset.eventId !== state.activeEventId) return false;

      if (state.activeKeywordFilter && !asset.keywords.includes(state.activeKeywordFilter)) {
        return false;
      }

      // Rating/Unused dropdown filter
      if (state.browserFilter === 'hide-rejected' && asset.rating === 'rejected') return false;
      if (state.browserFilter === 'favorites' && asset.rating !== 'favorite') return false;
      if (state.browserFilter === 'rejected' && asset.rating !== 'rejected') return false;
      if (state.browserFilter === 'unused' && usedAssetIds.has(asset.id)) return false;

      // Search query
      if (state.browserSearch.trim()) {
        const q = state.browserSearch.toLowerCase();
        if (
          !asset.name.toLowerCase().includes(q) &&
          !asset.keywords.some((k) => k.toLowerCase().includes(q))
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    state.assets,
    state.activeEventId,
    state.activeSmartCollection,
    state.activeKeywordFilter,
    state.browserFilter,
    state.browserSearch,
    usedAssetIds,
  ]);

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    const imported: MediaAsset[] = [];
    for (const f of Array.from(e.dataTransfer.files)) {
      try {
        imported.push(await importLocalFile(f, state.activeEventId));
      } catch {
        // skip
      }
    }
    if (imported.length > 0) {
      dispatch({ type: 'ADD_ASSETS', assets: imported });
    }
  };

  const handleAssetMouseMove = (e: React.MouseEvent, asset: MediaAsset) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setSkimmedCardId(asset.id);
    setSkimmedPct(pct);
    if (state.skimmingEnabled) {
      dispatch({
        type: 'SET_SKIMMER',
        source: 'browser',
        time: pct * asset.duration,
        assetId: asset.id,
      });
    }
  };

  const handleAssetMouseLeave = () => {
    setSkimmedCardId(null);
    if (state.skimmerSource === 'browser') {
      dispatch({ type: 'SET_SKIMMER', source: 'none', time: 0, assetId: null });
    }
  };

  return (
    <section
      className="fcp-pane fcp-browser-pane"
      style={widthPx ? { width: widthPx, maxWidth: 'none', flexShrink: 0 } : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropFiles}
    >
      {/* Header */}
      <div className="fcp-pane-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 11 }}>
            {state.browserMode === 'libraries' ? 'Browser' : 'Titles & Generators'}
          </span>
          {state.browserMode === 'libraries' && (
            <select
              id="select-browser-filter"
              className="fcp-select"
              value={state.browserFilter}
              onChange={(e) =>
                dispatch({ type: 'SET_BROWSER_FILTER', filter: e.target.value as BrowserFilter })
              }
            >
              <option value="hide-rejected">Hide Rejected</option>
              <option value="all">All Clips</option>
              <option value="favorites">Favorites</option>
              <option value="rejected">Rejected</option>
              <option value="unused">Unused</option>
            </select>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {state.browserMode === 'libraries' && (
            <div className="fcp-segmented">
              <button
                className={state.browserViewStyle === 'filmstrip' ? 'active' : ''}
                title="Filmstrip View (⌥⌘2)"
                onClick={() => dispatch({ type: 'SET_BROWSER_VIEW', view: 'filmstrip' })}
              >
                <Grid size={11} />
              </button>
              <button
                className={state.browserViewStyle === 'list' ? 'active' : ''}
                title="List View (⌥⌘2)"
                onClick={() => dispatch({ type: 'SET_BROWSER_VIEW', view: 'list' })}
              >
                <List size={11} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="fcp-browser-body">
        {/* Libraries Sidebar */}
        {state.showLibrariesSidebar && state.browserMode === 'libraries' && (
          <aside className="fcp-libraries-sidebar">
            <div className="fcp-tree-section">Library</div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 8px',
                color: '#ececef',
                fontWeight: 600,
                fontSize: 11,
              }}
            >
              <Clapperboard size={12} color="#6ab0ff" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {state.library.name}
              </span>
            </div>

            <div className="fcp-tree-section">Smart Collections</div>
            <button
              className={`fcp-tree-item indent ${state.activeSmartCollection === 'all-video' ? 'active' : ''}`}
              onClick={() => dispatch({ type: 'SET_SMART_COLLECTION', collection: 'all-video' })}
            >
              <Film size={11} color="#5ac8fa" /> All Video
            </button>
            <button
              className={`fcp-tree-item indent ${state.activeSmartCollection === 'audio-only' ? 'active' : ''}`}
              onClick={() => dispatch({ type: 'SET_SMART_COLLECTION', collection: 'audio-only' })}
            >
              <Music size={11} color="#30d158" /> Audio Only
            </button>
            <button
              className={`fcp-tree-item indent ${state.activeSmartCollection === 'favorites' ? 'active' : ''}`}
              onClick={() => dispatch({ type: 'SET_SMART_COLLECTION', collection: 'favorites' })}
            >
              <Star size={11} color="#30d158" /> Favorites
            </button>

            <div
              className="fcp-tree-section"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>Events</span>
              <button
                className="fcp-icon-btn"
                style={{ height: 18, minWidth: 18, padding: 0 }}
                title="New Event (⌥N)"
                onClick={() => {
                  const name = window.prompt('New Event Name:', 'B-Roll Selects');
                  if (name) dispatch({ type: 'CREATE_EVENT', name });
                }}
              >
                <FolderPlus size={11} />
              </button>
            </div>
            {state.library.events.map((ev) => (
              <div key={ev.id}>
                <button
                  className={`fcp-tree-item ${
                    !state.activeSmartCollection &&
                    !state.activeKeywordFilter &&
                    state.activeEventId === ev.id
                      ? 'active'
                      : ''
                  }`}
                  onClick={() => dispatch({ type: 'SET_ACTIVE_EVENT', eventId: ev.id })}
                >
                  <Folder size={12} color="#f5c43d" />
                  <span>{ev.name}</span>
                </button>
                {state.activeEventId === ev.id &&
                  ev.keywords.map((kw) => (
                    <button
                      key={kw}
                      className={`fcp-tree-item indent ${state.activeKeywordFilter === kw ? 'active' : ''}`}
                      onClick={() => dispatch({ type: 'SET_KEYWORD_FILTER', keyword: kw })}
                    >
                      <Tag size={10} color="#0a84ff" />
                      <span>{kw}</span>
                    </button>
                  ))}
              </div>
            ))}

            <div
              className="fcp-tree-section"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>Projects</span>
              <button
                className="fcp-icon-btn"
                style={{ height: 18, minWidth: 18, padding: 0 }}
                title="New Project (⌘N)"
                onClick={() => {
                  const name = window.prompt('New Project Name:', 'Cut v2');
                  if (name) dispatch({ type: 'CREATE_PROJECT', name });
                }}
              >
                <Plus size={11} />
              </button>
            </div>
            {state.projects.map((p) => (
              <button
                key={p.id}
                className={`fcp-tree-item ${state.activeProjectId === p.id ? 'active' : ''}`}
                onClick={() => dispatch({ type: 'SET_ACTIVE_PROJECT', projectId: p.id })}
              >
                <Clapperboard size={11} color="#a78bfa" />
                <span>{p.name}</span>
              </button>
            ))}
          </aside>
        )}

        {/* Main Browser Content */}
        {state.browserMode === 'libraries' ? (
          <div className="fcp-browser-content">
            <div className="fcp-browser-subbar">
              <Search size={12} color="#6e6e76" />
              <input
                id="input-browser-search"
                className="fcp-input"
                style={{ flex: 1 }}
                placeholder="Filter clips, keywords..."
                value={state.browserSearch}
                onChange={(e) => dispatch({ type: 'SET_BROWSER_SEARCH', query: e.target.value })}
              />
              <span style={{ fontSize: 10, color: 'var(--fcp-text-muted)' }}>
                {filteredAssets.length} clips
              </span>
            </div>

            {state.browserViewStyle === 'filmstrip' ? (
              <div className="fcp-filmstrip-grid">
                {filteredAssets.map((asset) => {
                  const isSelected = state.selectedAssetId === asset.id;
                  const rangeInPct = ((asset.rangeIn ?? 0) / Math.max(0.01, asset.duration)) * 100;
                  const rangeOutPct =
                    ((asset.rangeOut ?? asset.duration) / Math.max(0.01, asset.duration)) * 100;
                  const hasCustomRange =
                    (asset.rangeIn !== undefined && asset.rangeIn > 0.01) ||
                    (asset.rangeOut !== undefined && asset.rangeOut < asset.duration - 0.01);

                  return (
                    <div
                      key={asset.id}
                      className={`fcp-filmstrip-card ${isSelected ? 'selected' : ''}`}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'copy';
                        e.dataTransfer.setData('application/x-fcp-asset', asset.id);
                        e.dataTransfer.setData('text/plain', `fcp-asset:${asset.id}`);
                      }}
                      onClick={() => dispatch({ type: 'SELECT_ASSET', assetId: asset.id })}
                      onDoubleClick={() => dispatch({ type: 'EDIT_APPEND', assetId: asset.id })}
                    >
                      <div
                        className="fcp-filmstrip-strip"
                        onMouseMove={(e) => handleAssetMouseMove(e, asset)}
                        onMouseLeave={handleAssetMouseLeave}
                      >
                        {asset.rating !== 'none' && (
                          <div className={`fcp-rating-bar ${asset.rating}`} />
                        )}

                        {asset.kind === 'audio' ? (
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              background: '#133827',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1,
                              padding: '0 4px',
                            }}
                          >
                            {asset.waveform.slice(0, 48).map((v, idx) => (
                              <div
                                key={idx}
                                style={{
                                  flex: 1,
                                  height: `${Math.max(12, v * 84)}%`,
                                  background: '#30d158',
                                  borderRadius: 1,
                                  opacity: 0.85,
                                }}
                              />
                            ))}
                          </div>
                        ) : (
                          asset.thumbnails.map((src, idx) => (
                            <img
                              key={idx}
                              src={src}
                              alt=""
                              draggable={false}
                              className="fcp-filmstrip-thumb"
                            />
                          ))
                        )}

                        {hasCustomRange && (
                          <div
                            className="fcp-browser-range-box"
                            style={{
                              left: `${rangeInPct}%`,
                              width: `${Math.max(2, rangeOutPct - rangeInPct)}%`,
                            }}
                          />
                        )}

                        {skimmedCardId === asset.id && state.skimmingEnabled && (
                          <div
                            className="fcp-browser-skimmer"
                            style={{ left: `${skimmedPct * 100}%` }}
                          />
                        )}

                        {editInsertMode !== 'all' && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 4,
                              right: 4,
                              padding: '1px 5px',
                              borderRadius: 4,
                              fontSize: 9,
                              fontWeight: 700,
                              letterSpacing: '0.02em',
                              pointerEvents: 'none',
                              background:
                                editInsertMode === 'video-only'
                                  ? 'rgba(56, 189, 248, 0.88)'
                                  : 'rgba(48, 209, 88, 0.88)',
                              color: '#090b10',
                              boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                            }}
                          >
                            {editInsertMode === 'video-only' ? 'Video Only' : 'Audio Only'}
                          </div>
                        )}
                      </div>

                      <div className="fcp-filmstrip-meta">
                        <span className="fcp-filmstrip-name" title={asset.name}>
                          {asset.name}
                        </span>
                        <span className="fcp-filmstrip-dur">
                          {formatShortDuration(asset.duration, asset.fps)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
                <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 11 }}>
                  <colgroup>
                    <col style={{ width: 'auto' }} />
                    <col style={{ width: 54 }} />
                    <col style={{ width: 46 }} />
                    <col style={{ width: 42 }} />
                  </colgroup>
                  <thead>
                    <tr style={{ background: 'var(--md-sys-color-surface-container-low)', color: 'var(--fcp-text-muted)', textAlign: 'left' }}>
                      <th style={{ padding: '5px 8px', fontWeight: 500 }}>Name</th>
                      <th style={{ padding: '5px 4px', fontWeight: 500 }}>Dur</th>
                      <th style={{ padding: '5px 4px', fontWeight: 500 }}>Type</th>
                      <th style={{ padding: '5px 4px', fontWeight: 500 }}>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAssets.map((asset) => (
                      <tr
                        key={asset.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'copy';
                          e.dataTransfer.setData('application/x-fcp-asset', asset.id);
                          e.dataTransfer.setData('text/plain', `fcp-asset:${asset.id}`);
                        }}
                        onClick={() => dispatch({ type: 'SELECT_ASSET', assetId: asset.id })}
                        onDoubleClick={() => dispatch({ type: 'EDIT_APPEND', assetId: asset.id })}
                        style={{
                          background:
                            state.selectedAssetId === asset.id
                              ? 'rgba(47,128,237,0.28)'
                              : 'transparent',
                          borderBottom: '1px solid var(--md-sys-color-outline-variant)',
                          cursor: 'pointer',
                        }}
                      >
                        <td
                          title={asset.name}
                          style={{
                            padding: '5px 8px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {asset.name}
                          {editInsertMode !== 'all' && (
                            <span
                              style={{
                                marginLeft: 6,
                                padding: '1px 4px',
                                borderRadius: 3,
                                fontSize: 8.5,
                                fontWeight: 700,
                                background:
                                  editInsertMode === 'video-only'
                                    ? 'rgba(56, 189, 248, 0.22)'
                                    : 'rgba(48, 209, 88, 0.22)',
                                color: editInsertMode === 'video-only' ? '#38bdf8' : '#30d158',
                              }}
                            >
                              {editInsertMode === 'video-only' ? 'Video Only' : 'Audio Only'}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '5px 4px', fontFamily: 'var(--font-mono)', fontSize: 10, whiteSpace: 'nowrap' }}>
                          {formatShortDuration(asset.duration, asset.fps)}
                        </td>
                        <td style={{ padding: '5px 4px', textTransform: 'capitalize', color: 'var(--fcp-text-muted)', fontSize: 10, whiteSpace: 'nowrap' }}>
                          {asset.kind}
                        </td>
                        <td style={{ padding: '5px 4px', fontSize: 10, whiteSpace: 'nowrap' }}>
                          {asset.rating === 'favorite' && (
                            <span style={{ color: '#30d158' }}>● Fav</span>
                          )}
                          {asset.rating === 'rejected' && (
                            <span style={{ color: '#ff453a' }}>● Rej</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          /* Titles & Generators Browser (16 Motion Titles + 10 Generators) */
          <div className="fcp-browser-content" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {/* Search & Tab Bar */}
            <div
              className="fcp-browser-subbar"
              style={{ flexWrap: 'wrap', gap: 6, padding: '6px 10px' }}
            >
              <div className="fcp-segmented" style={{ flexShrink: 0 }}>
                <button
                  className={tgTab === 'all' ? 'active' : ''}
                  onClick={() => setTgTab('all')}
                  style={{ fontSize: 10, padding: '0 7px' }}
                >
                  All ({TITLE_PRESETS.length + GENERATOR_PRESETS.length})
                </button>
                <button
                  className={tgTab === 'titles' ? 'active' : ''}
                  onClick={() => setTgTab('titles')}
                  style={{ fontSize: 10, padding: '0 7px' }}
                >
                  Titles ({TITLE_PRESETS.length})
                </button>
                <button
                  className={tgTab === 'generators' ? 'active' : ''}
                  onClick={() => setTgTab('generators')}
                  style={{ fontSize: 10, padding: '0 7px' }}
                >
                  Generators ({GENERATOR_PRESETS.length})
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1, minWidth: 120 }}>
                <Search size={12} color="#6e6e76" />
                <input
                  id="input-titles-generators-search"
                  className="fcp-input"
                  style={{ flex: 1 }}
                  placeholder="Search titles & generators..."
                  value={tgSearch}
                  onChange={(e) => setTgSearch(e.target.value)}
                />
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 10 }}>
              {/* Titles Section */}
              {(tgTab === 'all' || tgTab === 'titles') && (
                <div style={{ marginBottom: tgTab === 'all' ? 16 : 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      marginBottom: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#a1a1a8', fontWeight: 600, fontSize: 11 }}>
                      <Type size={13} color="#8b85d6" />
                      <span>Motion Titles ({filteredTitles.length})</span>
                    </div>
                    <span style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>
                      Double-click or Drag
                    </span>
                  </div>

                  {/* Title Category Filter Pills */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                    {(['All', ...TITLE_CATEGORIES] as const).map((cat) => {
                      const active = titleCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setTitleCategory(cat)}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 10,
                            fontWeight: active ? 600 : 500,
                            border: active
                              ? '1px solid var(--md-sys-color-primary)'
                              : '1px solid var(--md-sys-color-outline-variant)',
                            background: active
                              ? 'rgba(66, 133, 244, 0.18)'
                              : 'var(--md-sys-color-surface-container-low)',
                            color: active
                              ? 'var(--md-sys-color-primary)'
                              : 'var(--md-sys-color-on-surface-variant)',
                            cursor: 'pointer',
                          }}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>

                  {filteredTitles.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)', padding: '8px 0' }}>
                      No matching titles
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(146px, 1fr))', gap: 8 }}>
                      {filteredTitles.map((tp) => (
                        <div
                          key={tp.id}
                          className="fcp-effect-tile"
                          title={`${tp.name} — ${tp.description}`}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'copy';
                            e.dataTransfer.setData('application/x-fcp-title', tp.id);
                            e.dataTransfer.setData('text/plain', `fcp-title:${tp.id}`);
                          }}
                          onDoubleClick={() => dispatch({ type: 'ADD_TITLE_CLIP', presetId: tp.id })}
                        >
                          <PresetPreviewThumb spec={{ kind: 'title', title: tp.defaults }} alt={tp.name} />
                          <div style={{ fontWeight: 600, fontSize: 10.5 }}>{tp.name}</div>
                          <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>{tp.category}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Generators Section */}
              {(tgTab === 'all' || tgTab === 'generators') && (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      marginBottom: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#a1a1a8', fontWeight: 600, fontSize: 11 }}>
                      <Sparkles size={13} color="#5ac8fa" />
                      <span>Generators ({filteredGenerators.length})</span>
                    </div>
                    <span style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>
                      Click or Drag to Add
                    </span>
                  </div>

                  {/* Generator Category Filter Pills */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                    {(['All', ...GENERATOR_CATEGORIES] as const).map((cat) => {
                      const active = generatorCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setGeneratorCategory(cat)}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 10,
                            fontWeight: active ? 600 : 500,
                            border: active
                              ? '1px solid var(--md-sys-color-primary)'
                              : '1px solid var(--md-sys-color-outline-variant)',
                            background: active
                              ? 'rgba(66, 133, 244, 0.18)'
                              : 'var(--md-sys-color-surface-container-low)',
                            color: active
                              ? 'var(--md-sys-color-primary)'
                              : 'var(--md-sys-color-on-surface-variant)',
                            cursor: 'pointer',
                          }}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>

                  {filteredGenerators.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)', padding: '8px 0' }}>
                      No matching generators
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(146px, 1fr))', gap: 8 }}>
                      {filteredGenerators.map((gp) => (
                        <div
                          key={gp.id}
                          className="fcp-effect-tile"
                          title={`${gp.name} — ${gp.description}`}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'copy';
                            e.dataTransfer.setData('application/x-fcp-generator', gp.id);
                            e.dataTransfer.setData('text/plain', `fcp-generator:${gp.id}`);
                          }}
                          onClick={() => dispatch({ type: 'ADD_GENERATOR_CLIP', presetId: gp.id, lane: 0 })}
                        >
                          <PresetPreviewThumb
                            spec={{ kind: 'generator', presetId: gp.id, generator: gp.defaults }}
                            alt={gp.name}
                          />
                          <div style={{ fontWeight: 600, fontSize: 10.5 }}>{gp.name}</div>
                          <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>{gp.category}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
