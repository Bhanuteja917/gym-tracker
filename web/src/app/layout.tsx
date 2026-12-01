import type { Metadata, Viewport } from 'next';

import { ServiceWorker } from '@/components/service-worker';
import { Toaster } from '@/components/ui/sonner';

import '@fontsource-variable/big-shoulders';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SetStack', template: '%s · SetStack' },
  description: 'A personal workout log.',
  applicationName: 'SetStack',
  appleWebApp: {
    capable: true,
    title: 'SetStack',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#101010',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className="dark h-full antialiased">
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster position="top-center" />
        <ServiceWorker />
      </body>
    </html>
  );
}
