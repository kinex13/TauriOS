import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  qrImageUrl?: string;
  qrText?: string;
  size?: number;
  alt?: string;
}

export const QrCodeBox: React.FC<QrCodeBoxProps> = ({
  qrImageUrl,
  qrText,
  size = 168,
  alt = 'QR Code',
}) => {
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (qrImageUrl) {
      setGeneratedUrl(null);
      return;
    }
    if (!qrText) {
      setGeneratedUrl(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(qrText, {
      width: size,
      margin: 2,
      color: {
        dark: '#0B0D10',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setGeneratedUrl(url);
      })
      .catch(() => {
        if (!cancelled) setGeneratedUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qrImageUrl, qrText, size]);

  const src = qrImageUrl || generatedUrl;
  if (!src) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-xl bg-white/95 border border-line flex items-center justify-center text-[11px] text-neutral-500"
      >
        QR…
      </div>
    );
  }

  return (
    <div className="p-2 rounded-2xl bg-white shadow-sm border border-line/60 inline-flex items-center justify-center">
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        className="rounded-lg block object-contain"
      />
    </div>
  );
};
