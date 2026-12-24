import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect } from 'react';
import { create } from 'zustand';
import type { DesktopMaterial } from './backdrop';

const key = (preset: string) => 'lifeos.acrylic.' + preset;
const defaults = new Set(['acrylic', 'mist', 'night']);
const useEffectState = create<{ choices: Record<string, boolean>; unavailable: boolean }>(() => ({
  choices: {},
  unavailable: false,
}));

function preference(preset: string) {
  try {
    const saved = localStorage.getItem(key(preset));
    if (saved === 'true' || saved === 'false') return saved === 'true';
  } catch {
    // Storage may be disabled in the WebView.
  }
  return defaults.has(preset);
}

export function useAcrylic(preset: string) {
  const enabled = useEffectState((s) => s.choices[preset] ?? preference(preset));
  const unavailable = useEffectState((s) => s.unavailable);
  function toggle() {
    useEffectState.setState((s) => ({ choices: { ...s.choices, [preset]: !enabled } }));
    try {
      localStorage.setItem(key(preset), String(!enabled));
    } catch {
      // Retain the choice for this session.
    }
  }
  return { enabled, toggle, unavailable: enabled && unavailable };
}

// Serialize native changes so a late reply cannot reverse a newer choice.
let pending = Promise.resolve();
export function useDesktopAcrylic(
  preset: string,
  theme: 'light' | 'dark',
  windowTransparency: number,
  material: DesktopMaterial = 'clear'
) {
  const { enabled } = useAcrylic(preset);
  useEffect(() => {
    let current = true;
    const root = document.documentElement;
    const clamped = Math.max(0, Math.min(100, windowTransparency));
    const tintAlpha = Math.round(Math.max(1, Math.min(220, (1 - clamped / 100) * 200)));
    pending = pending.then(async () => {
      const applied =
        isTauri() &&
        (await invoke<boolean>('set_acrylic', {
          enabled,
          dark: theme === 'dark',
          opacity: tintAlpha,
          material,
        }).catch(() => false));
      if (!current) return;
      if (enabled && applied === true) root.dataset.acrylic = 'true';
      else delete root.dataset.acrylic;
      useEffectState.setState({ unavailable: enabled && !applied });
    });
    return () => {
      current = false;
    };
  }, [enabled, theme, windowTransparency, material]);
}
