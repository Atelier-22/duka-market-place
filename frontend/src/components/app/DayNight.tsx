import { PointerEvent, useCallback, useEffect, useRef } from 'react';
import { usePreferences } from '../../context/PreferencesContext';
import { tapPhone } from '../../lib/shell';

const RUN = 1700;
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const step = (a: number, b: number, n: number) => { const t = clamp((n - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const pace = (t: number) => t - 0.055 * Math.sin(4 * Math.PI * t);

function timeAt(place: number): number {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i += 1) {
    const middle = (low + high) / 2;
    if (pace(middle) < place) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

function paint(scene: HTMLElement, p: number) {
  const part = (name: string) => scene.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
  const show = (name: string, value: number) => { part(name).style.opacity = value.toFixed(3); };
  const unit = scene.clientWidth / 1440;
  const day = 1 - step(0.1, 0.42, p);
  show('night', clamp(p * 25));
  show('day', 1 - step(0.06, 0.32, p));
  show('pool', p > 0 ? 1 - step(0.22, 0.48, p) : 0);
  show('track-day', day);
  show('track-night', 1 - day);
  show('lens-day', day);
  show('rim-day', day);
  show('rim-night', 1 - day);
  show('next-moon', 1 - step(0.05, 0.28, p));
  show('next-sun', step(0.72, 0.95, p));
  show('halo', step(0.36, 0.5, p) * (1 - step(0.56, 0.78, p)));
  show('ring', step(0.37, 0.45, p) * (1 - step(0.6, 0.76, p)));
  show('flare', step(0.42, 0.5, p) * (1 - step(0.51, 0.59, p)));
  part('thumb').style.transform = `translate3d(${(p * 595 * unit).toFixed(2)}px, 0, 0) scale(${(1 + 0.03 * Math.sin(Math.PI * p)).toFixed(4)})`;
  part('lens').style.transform = `translate3d(${((-60 - 690 * p) * unit).toFixed(2)}px, 0, 0)`;

  const core = mix(mix(41, 65, step(0, 0.33, p)), 74, step(0.33, 0.45, p));
  const gold = step(0.33, 0.39, p);
  part('core').setAttribute('r', core.toFixed(2));
  part('core').setAttribute('fill', gold > 0.5 ? '#060505' : '#1c1916');
  part('core').setAttribute('opacity', (1 - step(0.58, 0.78, p)).toFixed(3));
  part('rays').setAttribute('opacity', (1 - step(0.42, 0.46, p)).toFixed(3));
  part('rays').setAttribute('stroke', gold > 0.5 ? '#ffe2a0' : '#2a2520');
  const inner = mix(mix(60, 82, step(0, 0.33, p)), 74, step(0.36, 0.44, p));
  const outer = mix(mix(82, 102, step(0, 0.33, p)), 74, step(0.36, 0.45, p));
  scene.querySelectorAll('[data-part="rays"] line').forEach((ray) => { ray.setAttribute('y1', (-inner).toFixed(2)); ray.setAttribute('y2', (-outer).toFixed(2)); });
  const open = step(0.56, 0.82, p);
  part('moon').setAttribute('opacity', step(0.54, 0.6, p).toFixed(3));
  part('bite').setAttribute('cx', (48 * open).toFixed(2));
  part('bite').setAttribute('cy', (-46 * open).toFixed(2));
  part('bite').setAttribute('r', mix(76, 66, open).toFixed(2));
}

function changeMood(dark: boolean) {
  const root = document.documentElement;
  const theme = dark ? 'dark' : 'light';
  if (root.getAttribute('data-theme') === theme) return;
  const apply = () => { root.setAttribute('data-theme-mode', theme); root.setAttribute('data-theme', theme); };
  const page = document as Document & { startViewTransition?: (change: () => void) => { finished: Promise<void> } };
  if (!page.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(); return; }
  root.classList.add('mood-change');
  page.startViewTransition(apply).finished.catch(() => undefined).finally(() => root.classList.remove('mood-change'));
}

export function DayNight() {
  const { preferences, update } = usePreferences();
  const dark = preferences.theme === 'dark' || (preferences.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const scene = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLButtonElement>(null);
  const place = useRef(dark ? 1 : 0);
  const frame = useRef(0);
  const running = useRef(false);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  const move = useCallback((p: number) => {
    place.current = p;
    if (scene.current) paint(scene.current, p);
  }, []);

  const go = useCallback((night: boolean, save: boolean) => {
    cancelAnimationFrame(frame.current);
    const goal = night ? 1 : 0;
    const finish = () => {
      running.current = false;
      if (!save) return;
      changeMood(night);
      tapPhone();
      void update({ theme: night ? 'dark' : 'light' });
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { move(goal); finish(); return; }
    running.current = true;
    const start = timeAt(place.current);
    const length = Math.abs(goal - start) * RUN;
    let last = 0;
    let spent = 0;
    const tick = (now: number) => {
      spent += last ? Math.min(34, now - last) : 0;
      last = now;
      const t = length ? clamp(spent / length) : 1;
      move(t === 1 ? goal : pace(mix(start, goal, t)));
      if (save && (night ? place.current >= 0.47 : place.current <= 0.47)) changeMood(night);
      if (t < 1) frame.current = requestAnimationFrame(tick); else finish();
    };
    frame.current = requestAnimationFrame(tick);
  }, [move, update]);

  useEffect(() => {
    if (!running.current && !drag.current && place.current !== (dark ? 1 : 0)) go(dark, false);
  }, [dark, go]);

  useEffect(() => {
    move(place.current);
    const sized = new ResizeObserver(() => move(place.current));
    if (scene.current) sized.observe(scene.current);
    return () => { sized.disconnect(); cancelAnimationFrame(frame.current); running.current = false; };
  }, [move]);

  function down(event: PointerEvent<HTMLButtonElement>) {
    if (running.current || !event.isPrimary) return;
    dragged.current = false;
    drag.current = { x: event.clientX, from: place.current, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function slide(event: PointerEvent<HTMLButtonElement>) {
    const held = drag.current;
    if (!held || !track.current) return;
    const by = event.clientX - held.x;
    if (!held.moved && Math.abs(by) < 6) return;
    held.moved = true;
    move(clamp(held.from + by / (track.current.offsetWidth * 0.482)));
  }

  function up() {
    const held = drag.current;
    drag.current = null;
    if (!held?.moved) return;
    dragged.current = true;
    go(place.current > 0.5, true);
  }

  function tap() {
    if (dragged.current) { dragged.current = false; return; }
    if (running.current) return;
    tapPhone();
    go(place.current < 0.5, true);
  }

  return (
    <div ref={scene} className="daynight">
      <span data-part="night" className="daynight__silk daynight__silk--night" aria-hidden />
      <span data-part="pool" className="daynight__silk daynight__silk--pool" aria-hidden />
      <span data-part="day" className="daynight__silk daynight__silk--day" aria-hidden />
      <button ref={track} type="button" role="switch" aria-checked={dark} aria-label="Dark mode" className="daynight__track" onPointerDown={down} onPointerMove={slide} onPointerUp={up} onPointerCancel={up} onClick={tap}>
        <span data-part="track-night" className="daynight__glass daynight__glass--night" aria-hidden />
        <span data-part="track-day" className="daynight__glass daynight__glass--day" aria-hidden />
        <svg data-part="next-sun" className="daynight__next daynight__next--sun" viewBox="-60 -60 120 120" aria-hidden>
          <circle r="23" />
          {RAYS.map((turn) => <line key={turn} y1="-40" y2="-53" transform={`rotate(${turn})`} />)}
        </svg>
        <svg data-part="next-moon" className="daynight__next daynight__next--moon" viewBox="-60 -60 120 120" aria-hidden>
          <path d="M8 -55 A56 56 0 1 0 55 2 A38 38 0 1 1 8 -55Z" />
        </svg>
        <span data-part="thumb" className="daynight__thumb" aria-hidden>
          <span data-part="lens" className="daynight__lens">
            <span className="daynight__lens-night" />
            <span data-part="lens-day" className="daynight__lens-day" />
          </span>
          <span data-part="halo" className="daynight__halo" />
          <svg viewBox="-130 -130 260 260">
            <defs>
              <mask id="daynight-moon"><circle r="74" fill="#fff" /><circle data-part="bite" r="76" fill="#000" /></mask>
              <linearGradient id="daynight-ring" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#f5a524" /><stop offset="1" stopColor="#fff6dd" /></linearGradient>
              <radialGradient id="daynight-flare"><stop offset="0" stopColor="#fff" /><stop offset=".25" stopColor="#ffe9b8" stopOpacity=".9" /><stop offset="1" stopColor="#ffc24a" stopOpacity="0" /></radialGradient>
            </defs>
            <circle data-part="core" r="41" fill="#1c1916" />
            <g data-part="rays" strokeWidth="11" strokeLinecap="round">{RAYS.map((turn) => <line key={turn} y1="-60" y2="-82" transform={`rotate(${turn})`} />)}</g>
            <circle data-part="ring" r="75" className="daynight__ring" stroke="url(#daynight-ring)" />
            <circle cx="53" cy="-53" r="34" data-part="flare" fill="url(#daynight-flare)" />
            <g data-part="moon"><circle r="74" fill="#fffdf8" mask="url(#daynight-moon)" /></g>
          </svg>
          <span data-part="rim-night" className="daynight__rim daynight__rim--night" />
          <span data-part="rim-day" className="daynight__rim daynight__rim--day" />
        </span>
      </button>
    </div>
  );
}
