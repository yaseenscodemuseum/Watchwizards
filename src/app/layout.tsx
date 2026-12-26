import type { Metadata, Viewport } from 'next';
import { Playfair_Display, Roboto, Yusei_Magic } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

const body = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--body', display: 'swap' });
const title = Playfair_Display({ subsets: ['latin'], weight: ['600', '700'], variable: '--title', display: 'swap' });
const magic = Yusei_Magic({ subsets: ['latin'], weight: '400', variable: '--magic', display: 'swap', preload: false });

export const metadata: Metadata = {
  title: { default: 'WatchWizards', template: '%s · WatchWizards' },
  description: 'Describe your mood and get five films or shows worth watching, with where to stream them. Alone or with friends.'
};
export const viewport: Viewport = { themeColor: '#1b1446' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${title.variable} ${magic.variable}`}>
      <head>
        <link rel="stylesheet" href="https://fonts.cdnfonts.com/css/chetkiy" />
      </head>
      <body>
        {children}
        <footer className="footer">
          <a href="https://yaseensportfolio.vercel.app" target="_blank" rel="noopener noreferrer">
            <img src="/background/logo.svg" alt="Yaseen's portfolio" width={48} height={48} loading="lazy" />
          </a>
          <p>
            This product uses the <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">TMDB</a> API
            but is not endorsed or certified by TMDB. Streaming availability by <a href="https://www.justwatch.com/" target="_blank" rel="noopener noreferrer">JustWatch</a>.
          </p>
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
