import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect } from 'react';
import { create } from 'zustand';

const key = (preset: string) => 'lifeos.acrylic.' + preset;
const defaults = new Set(['bloom', 'mist']);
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
export function useDesktopAcrylic(preset: string) {
  const { enabled } = useAcrylic(preset);
  useEffect(() => {
    let current = true;
    const root = document.documentElement;
    function apply(active: boolean) {
      pending = pending.then(async () => {
        const applied =
          isTauri() && (await invoke<boolean>('set_acrylic', { enabled: active }).catch(() => false));
        if (!current) return;
        if (active && applied === true) root.dataset.acrylic = 'true';
        else delete root.dataset.acrylic;
        useEffectState.setState({ unavailable: active && !applied });
      });
    }
    apply(enabled);
    return () => {
      current = false;
      delete root.dataset.acrylic;
      if (enabled) apply(false);
    };
  }, [enabled]);
}
