'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BarChart3,
  Compass,
  GitCompare,
  Lightbulb,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDataSourceMeta } from '@/hooks/useReviewsData';
import ThemeToggle from './ThemeToggle';

const PRIMARY = [
  { href: '/overview', label: 'Overview', icon: BarChart3 },
  { href: '/comparison', label: 'Comparison', icon: GitCompare },
  { href: '/explorer', label: 'Explorer', icon: Compass },
  { href: '/insights', label: 'Insights', icon: Lightbulb },
];

const ACCOUNT = [{ href: '/overview#sync', label: 'Data & Sync', icon: Settings }];

function reviewsStatusLabel(meta: {
  mode: 'demo' | 'live';
  connectionStatus: string;
} | undefined): { text: string; color: string } {
  if (!meta || meta.mode === 'demo') {
    return { text: 'Demo', color: 'var(--vc-warning)' };
  }
  if (meta.connectionStatus === 'connection_error') {
    return { text: 'Live · Error', color: 'var(--vc-error)' };
  }
  if (meta.connectionStatus === 'sync_delayed') {
    return { text: 'Live · Delayed', color: 'var(--vc-warning)' };
  }
  if (meta.connectionStatus === 'partial') {
    return { text: 'Live · Partial', color: 'var(--vc-warning)' };
  }
  return { text: 'Live', color: 'var(--vc-success)' };
}

export default function AppNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { data: dataSourceMeta } = useDataSourceMeta();
  const status = reviewsStatusLabel(dataSourceMeta);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <header className="vc-topbar">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="vc-icon-btn vc-drawer-toggle"
            aria-label={open ? 'Close navigation' : 'Open navigation'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={18} strokeWidth={1.5} /> : <Menu size={18} strokeWidth={1.5} />}
          </button>

          <Link href="/overview" className="flex items-center gap-2">
            <span
              className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-sm font-semibold text-white"
              style={{ background: 'var(--vc-brand-700)' }}
            >
              A
            </span>
            <span
              className="text-[22px] leading-none tracking-wide"
              style={{ fontFamily: 'var(--vc-font-brand)', color: 'var(--vc-text)' }}
            >
              Azzurro
            </span>
          </Link>

          <nav className="vc-top-links ml-6 flex items-center gap-4">
            {PRIMARY.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="text-sm font-semibold"
                style={{
                  color:
                    pathname === l.href || pathname.startsWith(l.href + '/')
                      ? 'var(--vc-text)'
                      : 'var(--vc-text-2)',
                }}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden text-sm font-semibold sm:block" style={{ color: 'var(--vc-text)' }}>
            Reviews:{' '}
            <span className="vc-num" style={{ color: status.color }}>
              {status.text}
            </span>
          </div>
          <ThemeToggle />
        </div>
      </header>

      {open ? (
        <button
          type="button"
          className="vc-sidebar-scrim"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <aside className="vc-sidebar" data-open={open ? 'true' : 'false'} aria-label="Sidebar">
        <div className="mb-3 flex items-center gap-3 px-3 py-2">
          <div
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
            style={{ background: 'var(--vc-brand-700)' }}
          >
            A
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold" style={{ color: 'var(--vc-text)' }}>
              Azzurro Hotels
            </div>
            <div className="text-xs" style={{ color: 'var(--vc-text-2)' }}>
              Review Insights
            </div>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5">
          {PRIMARY.map((l) => {
            const Icon = l.icon;
            const active = pathname === l.href || pathname.startsWith(l.href + '/');
            return (
              <Link key={l.href} href={l.href} className="vc-nav-row" data-active={active ? 'true' : 'false'}>
                <Icon size={16} strokeWidth={1.5} />
                <span>{l.label}</span>
              </Link>
            );
          })}

          <div className="vc-section-label">Account</div>
          {ACCOUNT.map((l) => {
            const Icon = l.icon;
            return (
              <Link key={l.href} href={l.href} className="vc-nav-row" data-active="false">
                <Icon size={16} strokeWidth={1.5} />
                <span>{l.label}</span>
              </Link>
            );
          })}
        </nav>

      </aside>

    </>
  );
}
