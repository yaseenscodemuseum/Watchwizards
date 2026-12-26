import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'WatchWizards', short_name: 'WatchWizards', start_url: '/', display: 'standalone',
    description: 'Find something worth watching, alone or together.',
    background_color: '#120d30', theme_color: '#1b1446',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }]
  };
}
