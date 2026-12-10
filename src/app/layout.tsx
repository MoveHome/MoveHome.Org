import type { Metadata, Viewport } from 'next';
import { ThemeProvider } from '@/components/ThemeProvider';
import MoveHomeChatWidget from '@/components/MoveHomeChatWidget';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://movehome.org'),
  title: 'MoveHome.org — Free ICANN & DNS Directory for Real Estate AI Agents',
  description: 'The Free ICANN & DNS Directory for Real Estate AI Agents. Free B2C discovery portal & open A2A protocol directory for high-street agencies and institutional owners.',
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: 'MoveHome.org — Free ICANN & DNS Directory for Real Estate AI Agents',
    description: 'The Free ICANN & DNS Directory for Real Estate AI Agents. Free B2C discovery portal & open A2A protocol directory with zero portal rent.',
    siteName: 'MoveHome.org',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'MoveHome.org — Free ICANN & DNS Directory for Real Estate AI Agents',
    description: 'The Free ICANN & DNS Directory for Real Estate AI Agents. Free B2C discovery portal & open A2A protocol directory with zero portal rent.',
  },
  icons: {
    icon: '/branding/icon.svg',
  },
  manifest: '/manifest.json',
};

// Full-viewport deck on mobile: cover-safe 100dvh, no pinch-zoom surprises.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0A0F0D',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={true}>
          {children}
          <MoveHomeChatWidget />
        </ThemeProvider>
      </body>
    </html>
  );
}
