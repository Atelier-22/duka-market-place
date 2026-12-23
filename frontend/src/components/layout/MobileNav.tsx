import { CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { LogOut, LucideIcon, MoreHorizontal, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useConversations } from '../../hooks/useConversations';
import { NavStyle, useNavStyle } from '../../hooks/useNavStyle';
import { AccountToggle } from './AccountToggle';
import { useSignOut } from '../../hooks/useSignOut';
import { useRefraction } from '../../lib/refraction';
import { isNativeApp } from '../../lib/native';
import { useShellEvent } from '../../lib/shell';
import {
  INDICATOR_INSET,
  NAVIGATION_SPRING,
  NAV_BAR_HEIGHT,
  NAV_COLOR_DURATION,
  NAV_ICON_BOX,
  NAV_LABEL_GAP,
  NAV_LABEL_HEIGHT,
  springTransition,
} from '../../config/motion';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: 'messages';
}

interface MobileNavProps {
  items: NavItem[];
}

const TAB_COUNT = isNativeApp ? 4 : 5;

function isActivePath(to: string, pathname: string): boolean {
  if (to.split('/').length <= 2) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

interface SlotProps {
  icon: LucideIcon;
  label: string;
  count: number;
  isActive: boolean;
}

function Slot({ icon: Icon, label, count, isActive }: SlotProps) {
  const iconStyle: CSSProperties = {
    width: NAV_ICON_BOX,
    height: NAV_ICON_BOX,
    transition: `color ${NAV_COLOR_DURATION}ms ease`,
  };

  return (
    <>
      <span className="duka-nav__press">
        <span className={`duka-nav__icon ${isActive ? 'is-active' : ''}`} style={iconStyle}>
          <Icon size={22} strokeWidth={isActive ? 2.2 : 1.8} />
          {count > 0 && (
            <span className="duka-nav__badge">{count > 9 ? '9+' : count}</span>
          )}
        </span>
      </span>
      <span
        className="duka-nav__label"
        style={{ height: NAV_LABEL_HEIGHT, lineHeight: `${NAV_LABEL_HEIGHT}px` }}
      >
        {label}
      </span>
    </>
  );
}

export function MobileNav({ items }: MobileNavProps) {
  const { user } = useAuth();
  const signOut = useSignOut();
  const { totalUnread } = useConversations(!!user);
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navStyle] = useNavStyle();

  const tabs = items.slice(0, TAB_COUNT);
  const overflow = items.slice(TAB_COUNT);
  const hasMore = overflow.length > 0;
  const overflowActive = overflow.some((i) => isActivePath(i.to, location.pathname));
  const slotCount = tabs.length + (hasMore ? 1 : 0);

  const tabIndex = tabs.findIndex((i) => isActivePath(i.to, location.pathname));
  const activeIndex = tabIndex >= 0 ? tabIndex : overflowActive ? tabs.length : -1;

  const spring = springTransition(NAVIGATION_SPRING);

  const barRef = useRefraction<HTMLDivElement>();
  const slotRefs = useRef<(HTMLElement | null)[]>([]);
  const [slotWidth, setSlotWidth] = useState(0);
  const [centers, setCenters] = useState<number[]>([]);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => {
      setSlotWidth(slotRefs.current[0]?.offsetWidth ?? 0);
      const next = slotRefs.current
        .slice(0, slotCount)
        .map((el) => (el ? el.offsetLeft + el.offsetWidth / 2 : 0));
      setCenters((prev) =>
        prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [slotCount]);

  useEffect(() => {
    if (ready || centers.length === 0) return;
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [centers, ready]);

  useShellEvent('more', () => setMenuOpen(true));

  useEffect(() => setMenuOpen(false), [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [menuOpen]);

  function badgeFor(item: NavItem) {
    return item.badge === 'messages' ? totalUnread : 0;
  }

  const hasTarget = activeIndex >= 0 && centers[activeIndex] !== undefined;
  const indicatorX = hasTarget ? centers[activeIndex] - slotWidth / 2 : 0;

  const indicatorStyle: CSSProperties = {
    width: slotWidth,
    top: INDICATOR_INSET,
    bottom: INDICATOR_INSET,
    transform: `translate3d(${indicatorX}px, 0, 0)`,
    opacity: hasTarget ? 1 : 0,
    transition: ready
      ? `transform ${spring.duration}ms ${spring.easing}, opacity ${NAV_COLOR_DURATION}ms ease`
      : 'none',
  };

  const barStyle: CSSProperties = { height: NAV_BAR_HEIGHT, paddingInline: INDICATOR_INSET };
  const slotStyle: CSSProperties = { gap: NAV_LABEL_GAP };

  return (
    <>
      {!isNativeApp && <nav
        className="fixed z-40 lg:hidden"
        style={{
          left: '0.75rem',
          right: '0.75rem',
          bottom: 'calc(0.75rem + env(safe-area-inset-bottom))',
        }}
        aria-label="Main"
      >
        <div
          ref={barRef}
          className={`glass duka-nav ${navStyle === 'dark' ? 'glass-dark duka-nav--dark' : ''}`}
          style={barStyle}
        >
          <span aria-hidden className="duka-nav__indicator" style={indicatorStyle} />

          {tabs.map((item, i) => (
            <NavLink
              key={item.to}
              ref={(el) => { slotRefs.current[i] = el; }}
              to={item.to}
              end={item.to.split('/').length <= 2}
              className={({ isActive }) => `duka-nav__slot ${isActive ? 'is-active' : ''}`}
              style={slotStyle}
            >
              {({ isActive }) => (
                <Slot
                  icon={item.icon}
                  label={item.label}
                  count={badgeFor(item)}
                  isActive={isActive}
                />
              )}
            </NavLink>
          ))}

          {hasMore && (
            <button
              ref={(el) => { slotRefs.current[tabs.length] = el; }}
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="More"
              aria-expanded={menuOpen}
              className={`duka-nav__slot ${overflowActive ? 'is-active' : ''}`}
              style={slotStyle}
            >
              <Slot
                icon={MoreHorizontal}
                label="More"
                count={0}
                isActive={overflowActive}
              />
            </button>
          )}
        </div>
      </nav>}

      {menuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-[rgb(var(--overlay-bg)_/_0.3)] p-3 lg:hidden"
          onClick={() => setMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass w-full animate-sheet-up overflow-hidden rounded-[2rem]"
            style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="max-h-[80dvh] overflow-y-auto overscroll-contain p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{user?.fullName}</p>
                <p className="truncate text-xs text-ink-3">{user?.phone}</p>
              </div>
              <button
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/5 text-ink-3 transition-transform hover:bg-ink/10 active:scale-95"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {overflow.map((item) => {
                const Icon = item.icon;
                const count = badgeFor(item);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      [
                        'flex items-center gap-2.5 rounded-2xl px-3 py-3 text-sm font-medium transition-[background-color,transform] active:scale-[0.97]',
                        isActive
                          ? 'bg-brand-green text-white'
                          : 'bg-ink/5 text-ink-2',
                      ].join(' ')
                    }
                  >
                    <Icon size={18} strokeWidth={1.75} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                    {count > 0 && (
                      <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand-red px-1 text-[11px] font-bold text-white">
                        {count > 9 ? '9+' : count}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>

            <AccountToggle />

            <button
              type="button"
              onClick={() => { setMenuOpen(false); void signOut(); }}
              className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-3 rounded-2xl border border-line text-sm font-semibold text-brand-red transition-[background-color,transform] hover:bg-danger-soft/40 active:scale-[0.99]"
            >
              <LogOut size={18} strokeWidth={1.9} /> Log out
            </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export type { NavStyle };
