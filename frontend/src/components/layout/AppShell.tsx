import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AppSidebar } from './AppSidebar';
import { AppTopBar } from './AppTopBar';
import { LocationPrompt } from '../domain/LocationPrompt';
import { UnreadReminder } from '../domain/UnreadReminder';
import { MobileNav, NavItem } from './MobileNav';
import { usePageMeta } from '../../hooks/usePageMeta';
import { Suspense } from 'react';
import { NativeFrame } from '../app/NativeFrame';
import { isNativeApp } from '../../lib/native';
import { SkeletonHeading, SkeletonRegion, SkeletonRows } from '../ui/Skeleton';

interface AppShellProps {
  items: NavItem[];
  roleLabel: string;
  maxWidth?: string;
}

export function AppShell({ items, roleLabel, maxWidth = 'max-w-6xl' }: AppShellProps) {
  usePageMeta({ title: `${roleLabel} · Duka`, noindex: true });
  const location = useLocation();
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(56);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const measure = () => setBarHeight(el.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const segments = location.pathname.split('/');
  const depth = segments.includes('settings') ? 3 : 4;
  const pageKey = segments.slice(0, depth).join('/');

  if (isNativeApp) {
    return (
      <NativeFrame items={items}>
        <MobileNav items={items} />
        <LocationPrompt />
        <UnreadReminder />
        <Outlet />
      </NativeFrame>
    );
  }

  return (
    <div className="min-h-screen" style={{ ['--duka-topbar' as string]: `${Math.round(barHeight)}px` }}>
      <a href="#main" className="skip-link">Skip to content</a>
      <div ref={barRef} className="sticky top-0 z-40">
        <AppTopBar roleLabel={roleLabel} />
      </div>
      <MobileNav items={items} />

      <LocationPrompt />
      <UnreadReminder />

      <div className={`mx-auto flex ${maxWidth} gap-8 px-4 py-5 sm:px-5 lg:px-8 lg:py-8`}>
        <div className="hidden lg:block">
          <AppSidebar items={items} />
        </div>

        <main id="main" className="app-main min-w-0 flex-1">
          <div key={pageKey} className="page-enter">
            <Suspense
              fallback={(
                <SkeletonRegion label="Loading page">
                  <SkeletonHeading />
                  <div className="mt-6"><SkeletonRows count={4} /></div>
                </SkeletonRegion>
              )}
            >
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
