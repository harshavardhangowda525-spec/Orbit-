import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import './space-theme.css';
import './liquid-theme.css';
import { Opening } from '@/components/ui/Opening';
import { Providers } from './providers';

// Self-hosted at build time (no request to Google from the customer's phone).
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-jakarta', display: 'swap' });
// Liquid's type: Inter, tight and legible at small sizes (also self-hosted).
const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Orbit', template: '%s · Orbit' },
  description: 'Orbit runs your front office: answers customers, books appointments, follows up and briefs you every morning.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/orbit.svg', apple: '/icons/orbit-192.png' },
  appleWebApp: { capable: true, title: 'Orbit', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f2f3f7' },
    { media: '(prefers-color-scheme: dark)', color: '#f2f3f7' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${inter.variable}`}>
      <head>
        {/* Public runtime settings (API address, sign-in buttons); tiny and cached. */}
        <script src="/runtime-config" />
      </head>
      <body>
        <Opening />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
