import type { Metadata, Viewport } from 'next'
import { SessionProvider } from '@/components/scribe/session-provider'
import { ThemeProvider } from '@/components/scribe/theme-provider'
import './globals.css'

export const metadata: Metadata = {
  title: 'SCRIBE — Think it. Explain it. SCRIBE it.',
  description: 'A voice-first academic knowledge compiler. Turn natural explanations into structured, editable academic artefacts across disciplines.',
  applicationName: 'SCRIBE',
  generator: 'v0.app',
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f7f5' },
    { media: '(prefers-color-scheme: dark)', color: '#171817' },
  ],
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        {/* Vercel Analytics is off on purpose: the API has no consent field yet, so nothing may load without one. */}
        <ThemeProvider><SessionProvider>{children}</SessionProvider></ThemeProvider>
      </body>
    </html>
  )
}
