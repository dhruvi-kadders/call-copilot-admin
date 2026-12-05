import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import './markdown.css'

export const metadata: Metadata = {
  title: { default: 'Call Copilot Admin', template: '%s · Call Copilot Admin' },
  robots: { index: false, follow: false }
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
