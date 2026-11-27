import type { Metadata } from 'next';
import './globals.css';
import Providers from './providers';
import AppNav from '@/components/site/AppNav';

export const metadata: Metadata = {
  title: 'Azzurro Review Insights',
  description: 'Booking.com review insights dashboard for Azzurro Hotels',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('vc-theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}document.documentElement.setAttribute('data-theme',t);}catch(e){}})();`,
          }}
        />
      </head>
      <body className="vc-shell antialiased">
        <Providers>
          <AppNav />
          <div className="vc-main">{children}</div>
        </Providers>
      </body>
    </html>
  );
}
