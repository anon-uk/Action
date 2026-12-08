import type { CommandId, KeymapPreset } from '../types/editor';

export type CommandCategory =
  | 'transport'
  | 'tools'
  | 'editing'
  | 'navigation'
  | 'panels'
  | 'audition';

export interface CommandMeta {
  id: CommandId;
  label: string;
  category: CommandCategory;
  description?: string;
}

export const COMMAND_META: Record<CommandId, CommandMeta> = {
  // Transport
  'play-pause': { id: 'play-pause', label: 'Play / Pause', category: 'transport' },
  'shuttle-reverse': { id: 'shuttle-reverse', label: 'Shuttle Reverse', category: 'transport' },
  'shuttle-stop': { id: 'shuttle-stop', label: 'Shuttle Stop', category: 'transport' },
  'shuttle-forward': { id: 'shuttle-forward', label: 'Shuttle Forward', category: 'transport' },
  'toggle-loop': { id: 'toggle-loop', label: 'Toggle Loop Playback', category: 'transport' },
  'step-back': { id: 'step-back', label: 'Step Back 1 Frame', category: 'transport' },
  'step-forward': { id: 'step-forward', label: 'Step Forward 1 Frame', category: 'transport' },
  'step-back-10': { id: 'step-back-10', label: 'Step Back 10 Frames', category: 'transport' },
  'step-forward-10': { id: 'step-forward-10', label: 'Step Forward 10 Frames', category: 'transport' },
  'play-around': { id: 'play-around', label: 'Play Around Playhead', category: 'transport' },
  'go-start': { id: 'go-start', label: 'Go to Beginning', category: 'transport' },
  'go-end': { id: 'go-end', label: 'Go to End', category: 'transport' },

  // Tools
  'tool-select': { id: 'tool-select', label: 'Select Tool', category: 'tools' },
  'tool-trim': { id: 'tool-trim', label: 'Trim Tool', category: 'tools' },
  'tool-position': { id: 'tool-position', label: 'Position Tool', category: 'tools' },
  'tool-range': { id: 'tool-range', label: 'Range Selection Tool', category: 'tools' },
  'tool-blade': { id: 'tool-blade', label: 'Blade / Razor Tool', category: 'tools' },
  'tool-zoom': { id: 'tool-zoom', label: 'Zoom Tool', category: 'tools' },
  'tool-hand': { id: 'tool-hand', label: 'Hand Tool', category: 'tools' },

  // Editing
  'edit-connect': { id: 'edit-connect', label: 'Connect Clip to Storyline', category: 'editing' },
  'edit-insert': { id: 'edit-insert', label: 'Insert Clip at Playhead', category: 'editing' },
  'edit-append': { id: 'edit-append', label: 'Append Clip to Storyline', category: 'editing' },
  'edit-overwrite': { id: 'edit-overwrite', label: 'Overwrite Storyline', category: 'editing' },
  'blade-at-playhead': { id: 'blade-at-playhead', label: 'Blade at Playhead', category: 'editing' },
  'blade-all': { id: 'blade-all', label: 'Blade All Tracks', category: 'editing' },
  'trim-start': { id: 'trim-start', label: 'Trim Start to Playhead', category: 'editing' },
  'trim-end': { id: 'trim-end', label: 'Trim End to Playhead', category: 'editing' },
  'delete-ripple': { id: 'delete-ripple', label: 'Magnetic Ripple Delete', category: 'editing' },
  'delete-gap': { id: 'delete-gap', label: 'Replace with Gap', category: 'editing' },
  'toggle-disable': { id: 'toggle-disable', label: 'Enable / Disable Clip', category: 'editing' },
  'add-transition': { id: 'add-transition', label: 'Add Default Transition', category: 'editing' },
  'add-marker': { id: 'add-marker', label: 'Add Marker', category: 'editing' },
  'copy-clip': { id: 'copy-clip', label: 'Copy Clip', category: 'editing' },
  'paste-clip': { id: 'paste-clip', label: 'Paste Clip', category: 'editing' },
  'paste-attributes': { id: 'paste-attributes', label: 'Paste Attributes', category: 'editing' },
  undo: { id: 'undo', label: 'Undo', category: 'editing' },
  redo: { id: 'redo', label: 'Redo', category: 'editing' },
  'create-compound': { id: 'create-compound', label: 'New Compound Clip', category: 'editing' },
  'break-compound': { id: 'break-compound', label: 'Break Apart Compound Clip', category: 'editing' },
  'freeze-frame': { id: 'freeze-frame', label: 'Add Freeze Frame', category: 'editing' },
  'toggle-snapping': { id: 'toggle-snapping', label: 'Toggle Snapping', category: 'editing' },
  'toggle-skimming': { id: 'toggle-skimming', label: 'Toggle Skimming', category: 'editing' },
  'toggle-solo': { id: 'toggle-solo', label: 'Toggle Solo Selected', category: 'editing' },

  // Navigation
  'prev-edit': { id: 'prev-edit', label: 'Previous Edit Point', category: 'navigation' },
  'next-edit': { id: 'next-edit', label: 'Next Edit Point', category: 'navigation' },
  'prev-marker': { id: 'prev-marker', label: 'Previous Marker', category: 'navigation' },
  'next-marker': { id: 'next-marker', label: 'Next Marker', category: 'navigation' },
  'zoom-in': { id: 'zoom-in', label: 'Zoom In Timeline', category: 'navigation' },
  'zoom-out': { id: 'zoom-out', label: 'Zoom Out Timeline', category: 'navigation' },
  'zoom-fit': { id: 'zoom-fit', label: 'Zoom to Fit', category: 'navigation' },

  // Panels
  'toggle-inspector': { id: 'toggle-inspector', label: 'Toggle Inspector', category: 'panels' },
  'toggle-effects': { id: 'toggle-effects', label: 'Toggle Effects Drawer', category: 'panels' },
  'toggle-scopes': { id: 'toggle-scopes', label: 'Toggle Video Scopes', category: 'panels' },
  'toggle-animation': { id: 'toggle-animation', label: 'Toggle Video Animation', category: 'panels' },
  'overlay-transform': { id: 'overlay-transform', label: 'Transform Overlay', category: 'panels' },
  'overlay-crop': { id: 'overlay-crop', label: 'Crop Overlay', category: 'panels' },
  'open-export': { id: 'open-export', label: 'Export / Share', category: 'panels' },
  'open-settings': { id: 'open-settings', label: 'Open Settings', category: 'panels' },
  'open-shortcuts': { id: 'open-shortcuts', label: 'Keyboard Shortcuts', category: 'panels' },

  // Audition / Browser
  'mark-in': { id: 'mark-in', label: 'Mark In Point', category: 'audition' },
  'mark-out': { id: 'mark-out', label: 'Mark Out Point', category: 'audition' },
  'rate-favorite': { id: 'rate-favorite', label: 'Mark Favorite', category: 'audition' },
  'rate-unrate': { id: 'rate-unrate', label: 'Unrate Asset', category: 'audition' },
  'rate-reject': { id: 'rate-reject', label: 'Reject Asset', category: 'audition' },
};

const FCP_KEYMAP: Record<CommandId, string> = {
  // Transport
  'play-pause': 'Space',
  'shuttle-reverse': 'J',
  'shuttle-stop': 'K',
  'shuttle-forward': 'L',
  'toggle-loop': 'Mod+L',
  'step-back': 'ArrowLeft',
  'step-forward': 'ArrowRight',
  'step-back-10': 'Shift+ArrowLeft',
  'step-forward-10': 'Shift+ArrowRight',
  'play-around': 'Shift+?',
  'go-start': 'Home',
  'go-end': 'End',

  // Tools
  'tool-select': 'A',
  'tool-trim': 'T',
  'tool-position': 'P',
  'tool-range': 'R',
  'tool-blade': 'B',
  'tool-zoom': 'Z',
  'tool-hand': 'H',

  // Editing
  'edit-connect': 'Q',
  'edit-insert': 'W',
  'edit-append': 'E',
  'edit-overwrite': 'D',
  'blade-at-playhead': 'Mod+B',
  'blade-all': 'Shift+Mod+B',
  'trim-start': 'Alt+[',
  'trim-end': 'Alt+]',
  'delete-ripple': 'Backspace',
  'delete-gap': 'Shift+Backspace',
  'toggle-disable': 'V',
  'add-transition': 'Mod+T',
  'add-marker': 'M',
  'copy-clip': 'Mod+C',
  'paste-clip': 'Mod+V',
  'paste-attributes': 'Shift+Mod+V',
  undo: 'Mod+Z',
  redo: 'Shift+Mod+Z',
  'create-compound': 'Alt+G',
  'break-compound': 'Shift+Mod+G',
  'freeze-frame': 'Alt+F',
  'toggle-snapping': 'N',
  'toggle-skimming': 'S',
  'toggle-solo': 'Alt+S',

  // Navigation
  'prev-edit': 'ArrowUp',
  'next-edit': 'ArrowDown',
  'prev-marker': 'Ctrl+;',
  'next-marker': "Ctrl+'",
  'zoom-in': 'Mod+=',
  'zoom-out': 'Mod+-',
  'zoom-fit': 'Shift+Z',

  // Panels
  'toggle-inspector': 'Mod+4',
  'toggle-effects': 'Mod+5',
  'toggle-scopes': 'Mod+7',
  'toggle-animation': 'Ctrl+V',
  'overlay-transform': 'Shift+T',
  'overlay-crop': 'Shift+C',
  'open-export': 'Mod+E',
  'open-settings': 'Mod+,',
  'open-shortcuts': '?',

  // Audition / Browser
  'mark-in': 'I',
  'mark-out': 'O',
  'rate-favorite': 'F',
  'rate-unrate': 'U',
  'rate-reject': 'Delete',
};

const PREMIERE_KEYMAP: Record<CommandId, string> = {
  ...FCP_KEYMAP,
  // Premiere Pro tool keys: V Select, C Razor, B Ripple/Trim, A Track Select, R Rate/Range, Z Zoom, H Hand
  'tool-select': 'V',
  'tool-blade': 'C',
  'tool-trim': 'B',
  'tool-position': 'A',
  'tool-range': 'R',
  'tool-zoom': 'Z',
  'tool-hand': 'H',
  // Premiere Pro editing
  'blade-at-playhead': 'Mod+K',
  'blade-all': 'Shift+Mod+K',
  'trim-start': 'Q',
  'trim-end': 'W',
  'edit-insert': ',',
  'edit-overwrite': '.',
  'edit-append': 'E',
  'edit-connect': 'Alt+Q',
  'toggle-disable': 'Shift+E',
  'add-transition': 'Mod+D',
  'paste-attributes': 'Alt+Mod+V',
  'zoom-fit': '\\',
  'zoom-in': '=',
  'zoom-out': '-',
  'open-export': 'Mod+M',
  'prev-marker': 'Shift+Mod+M',
  'next-marker': 'Shift+M',
};

const RESOLVE_KEYMAP: Record<CommandId, string> = {
  ...FCP_KEYMAP,
  // DaVinci Resolve tool keys: A Select, T Trim, B Blade, P Position, R Range, Z Zoom, H Hand
  'tool-select': 'A',
  'tool-trim': 'T',
  'tool-blade': 'B',
  'tool-position': 'P',
  'tool-range': 'R',
  'tool-zoom': 'Z',
  'tool-hand': 'H',
  // DaVinci Resolve editing
  'blade-at-playhead': 'Mod+\\',
  'blade-all': 'Shift+Mod+\\',
  'trim-start': 'Shift+[',
  'trim-end': 'Shift+]',
  'edit-insert': 'F9',
  'edit-overwrite': 'F10',
  'edit-append': 'Shift+F12',
  'edit-connect': 'F12',
  'toggle-disable': 'D',
  'add-transition': 'Mod+T',
  'paste-attributes': 'Alt+V',
  'toggle-snapping': 'N',
  'zoom-fit': 'Shift+Z',
  'prev-marker': 'Shift+ArrowUp',
  'next-marker': 'Shift+ArrowDown',
};

export const KEYMAP_PRESETS: Record<Exclude<KeymapPreset, 'custom'>, Record<CommandId, string>> = {
  fcp: FCP_KEYMAP,
  premiere: PREMIERE_KEYMAP,
  resolve: RESOLVE_KEYMAP,
};

function detectMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  const plat = (navigator.platform || navigator.userAgent || '').toLowerCase();
  return plat.includes('mac') || plat.includes('iphone') || plat.includes('ipad');
}

const KEY_DISPLAY_MAC: Record<string, string> = {
  Space: 'Space',
  Backspace: '⌫',
  Delete: '⌦',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Home: '↖',
  End: '↘',
  Enter: '↩',
  Escape: '⎋',
};

const KEY_DISPLAY_WIN: Record<string, string> = {
  Space: 'Space',
  Backspace: 'Backspace',
  Delete: 'Del',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Home: 'Home',
  End: 'End',
  Enter: 'Enter',
  Escape: 'Esc',
};

/**
 * Formats a canonical combo string (e.g. "Shift+Mod+B", "Alt+[") for UI display.
 */
export function formatCombo(combo: string, isMac = detectMacPlatform()): string {
  if (!combo) return '';
  const parts = combo.split('+');
  const key = parts[parts.length - 1] ?? '';
  const mods = parts.slice(0, -1);

  if (isMac) {
    let prefix = '';
    if (mods.includes('Ctrl')) prefix += '⌃';
    if (mods.includes('Alt')) prefix += '⌥';
    if (mods.includes('Shift')) prefix += '⇧';
    if (mods.includes('Mod')) prefix += '⌘';
    const keyLabel = KEY_DISPLAY_MAC[key] ?? key;
    return `${prefix}${keyLabel}`;
  }

  const out: string[] = [];
  if (mods.includes('Mod') || mods.includes('Ctrl')) out.push('Ctrl');
  if (mods.includes('Alt')) out.push('Alt');
  if (mods.includes('Shift')) out.push('Shift');
  out.push(KEY_DISPLAY_WIN[key] ?? key);
  return out.join('+');
}

const MODIFIER_KEYS = new Set(['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'OS']);

const CODE_TO_KEY: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Equal: '=',
  Minus: '-',
  Space: 'Space',
};

/**
 * Converts a DOM KeyboardEvent to a canonical normalized combo string.
 * Returns an empty string for bare modifier presses.
 */
export function eventToCombo(e: KeyboardEvent, isMac = detectMacPlatform()): string {
  if (MODIFIER_KEYS.has(e.key)) return '';

  let key: string;
  if (e.key === ' ' || e.code === 'Space') {
    key = 'Space';
  } else if (e.key === '?') {
    key = '?';
  } else if (e.code && e.code.startsWith('Key') && e.code.length === 4) {
    key = e.code.slice(3).toUpperCase();
  } else if (e.code && e.code.startsWith('Digit') && e.code.length === 6) {
    key = e.code.slice(5);
  } else if (e.code && CODE_TO_KEY[e.code]) {
    key = CODE_TO_KEY[e.code];
  } else if (e.key.length === 1) {
    key = e.key.toUpperCase();
  } else {
    key = e.key;
  }

  const parts: string[] = [];
  if (e.shiftKey && key !== '?') {
    parts.push('Shift');
  }
  if (e.altKey) {
    parts.push('Alt');
  }
  if (isMac) {
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.metaKey) parts.push('Mod');
  } else {
    if (e.ctrlKey || e.metaKey) parts.push('Mod');
  }
  parts.push(key);
  return parts.join('+');
}

/**
 * Returns the merged keymap for a given preset and optional custom overrides.
 */
export function getEffectiveKeymap(
  preset: KeymapPreset,
  customBindings?: Partial<Record<CommandId, string>>,
): Record<CommandId, string> {
  const base = KEYMAP_PRESETS[preset === 'custom' ? 'fcp' : preset] ?? KEYMAP_PRESETS.fcp;
  if (!customBindings) return { ...base };
  const merged: Record<CommandId, string> = { ...base };
  for (const [cmd, combo] of Object.entries(customBindings) as [CommandId, string | undefined][]) {
    if (typeof combo === 'string' && combo.length > 0) {
      merged[cmd] = combo;
    }
  }
  return merged;
}

/**
 * Returns the active shortcut combo string for a specific command.
 */
export function getCommandCombo(
  commandId: CommandId,
  preset: KeymapPreset,
  customBindings?: Partial<Record<CommandId, string>>,
): string {
  const custom = customBindings?.[commandId];
  if (custom) return custom;
  const base = KEYMAP_PRESETS[preset === 'custom' ? 'fcp' : preset] ?? KEYMAP_PRESETS.fcp;
  return base[commandId] ?? '';
}

function normalizeCombo(combo: string): string {
  const parts = combo.split('+').filter(Boolean);
  const key = parts[parts.length - 1] ?? '';
  const mods = new Set(parts.slice(0, -1));
  const out: string[] = [];
  if (mods.has('Shift')) out.push('Shift');
  if (mods.has('Alt')) out.push('Alt');
  if (mods.has('Ctrl')) out.push('Ctrl');
  if (mods.has('Mod')) out.push('Mod');
  out.push(key.length === 1 ? key.toUpperCase() : key);
  return out.join('+');
}

/**
 * Matches a DOM KeyboardEvent against the active keymap preset + custom overrides.
 */
export function matchShortcut(
  e: KeyboardEvent,
  preset: KeymapPreset,
  customBindings?: Partial<Record<CommandId, string>>,
  isMac = detectMacPlatform(),
): CommandId | null {
  const incoming = eventToCombo(e, isMac);
  if (!incoming) return null;
  const normalizedIncoming = normalizeCombo(incoming);
  const keymap = getEffectiveKeymap(preset, customBindings);

  for (const [cmd, combo] of Object.entries(keymap) as [CommandId, string][]) {
    if (!combo) continue;
    const norm = normalizeCombo(combo);
    if (norm === normalizedIncoming) {
      return cmd;
    }
    // On non-Mac platforms, also allow explicit Ctrl+ bindings to match Mod+ events
    if (!isMac && norm.includes('Ctrl+') && norm.replace('Ctrl+', 'Mod+') === normalizedIncoming) {
      return cmd;
    }
  }
  return null;
}
