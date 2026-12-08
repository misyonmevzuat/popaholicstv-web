import React, { useMemo } from 'react';
import type { SidebarSlotId } from '../types';

/**
 * 4 adet 300x250 Adsterra reklam kodu yuvası.
 * Kodu ister doğrudan buraya yapıştırın, ister + Studio -> Ad Manager -> HTML / JS Code sekmesinden kaydedin.
 */
const DEFAULT_ADSTERRA_300X250 = `<script>
  atOptions = {
    'key' : '9b72a22e96f6ea7148837ae0e5250b93',
    'format' : 'iframe',
    'height' : 250,
    'width' : 300,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bauval.org/22/9b72a22e96f6ea7148837ae0e5250b93"></script>`;

export const ADSTERRA_SLOT_CODES: Record<SidebarSlotId, string> = {
  // 1. Kutu Kodu (Left Ad 1 - Top):
  left1: DEFAULT_ADSTERRA_300X250,
  // 2. Kutu Kodu (Left Ad 2 - Bottom):
  left2: DEFAULT_ADSTERRA_300X250,
  // 3. Kutu Kodu (Right Ad 1 - Top):
  right1: DEFAULT_ADSTERRA_300X250,
  // 4. Kutu Kodu (Right Ad 2 - Bottom):
  right2: DEFAULT_ADSTERRA_300X250,
};

interface AdsterraBannerProps {
  adCode: string;
  title?: string;
}

function buildAdsterraSrcDoc(rawCode: string): string {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <base target="_blank" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 300px;
        height: 250px;
        overflow: hidden;
        background: transparent;
      }
    </style>
  </head>
  <body>
    ${rawCode}
  </body>
</html>`;
}

export const AdsterraBanner: React.FC<AdsterraBannerProps> = ({
  adCode,
  title = 'Sponsored Adsterra Banner',
}) => {
  const srcDoc = useMemo(() => buildAdsterraSrcDoc(adCode), [adCode]);

  if (!adCode.trim()) return null;

  return (
    <iframe
      title={title}
      srcDoc={srcDoc}
      width="300"
      height="250"
      frameBorder="0"
      scrolling="no"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
      referrerPolicy="no-referrer-when-downgrade"
      style={{ border: 'none', overflow: 'hidden', display: 'block' }}
    />
  );
};
