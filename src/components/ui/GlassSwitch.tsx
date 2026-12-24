import React from 'react';

export interface GlassSwitchProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export const GlassSwitch: React.FC<GlassSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
  size = 'md',
  className = '',
}) => {
  const trackSize = size === 'sm' ? 'w-8 h-[18px]' : 'w-10 h-[22px]';
  const thumbSize = size === 'sm' ? 'w-3 h-3' : 'w-4 h-4';
  const thumbTranslate =
    size === 'sm'
      ? checked
        ? 'translate-x-[14px]'
        : 'translate-x-0'
      : checked
        ? 'translate-x-[18px]'
        : 'translate-x-0';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className={`glass-switch ${trackSize} ${className}`.trim()}
    >
      <span aria-hidden="true" className={`glass-switch-thumb ${thumbSize} ${thumbTranslate}`} />
    </button>
  );
};
