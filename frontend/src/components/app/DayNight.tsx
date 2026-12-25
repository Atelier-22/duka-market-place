import { KeyboardEvent, MouseEvent, PointerEvent, useCallback, useEffect, useRef } from 'react';
import { usePreferences } from '../../context/PreferencesContext';
import { eclipseOn, setEclipse } from '../../lib/eclipse';
import { tapPhone } from '../../lib/shell';

type Mood = 'light' | 'eclipse' | 'dark';

const RUN = 1900;
const MOODS: Mood[] = ['light', 'eclipse', 'dark'];
const PLACE: Record<Mood, number> = { light: 0, eclipse: 0.5, dark: 1 };
const NAMES: Record<Mood, string> = { light: 'Light', eclipse: 'Eclipse', dark: 'Dark' };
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
  show('dusk', step(0.34, 0.5, p) * (1 - step(0.5, 0.68, p)));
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

const moodNow = (): Mood => {
  const root = document.documentElement;
  if (root.getAttribute('data-mood') === 'eclipse') return 'eclipse';
  return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
};

const nearest = (p: number): Mood => MOODS[Math.round(p * 2)];

function changeMood(mood: Mood) {
  if (moodNow() === mood) return;
  const root = document.documentElement;
  const apply = () => {
    const theme = mood === 'light' ? 'light' : 'dark';
    root.setAttribute('data-theme-mode', theme);
    root.setAttribute('data-theme', theme);
    if (mood === 'eclipse') root.setAttribute('data-mood', 'eclipse');
    else root.removeAttribute('data-mood');
  };
  const page = document as Document & { startViewTransition?: (change: () => void) => { finished: Promise<void> } };
  if (!page.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(); return; }
  root.classList.add('mood-change');
  page.startViewTransition(apply).finished.catch(() => undefined).finally(() => root.classList.remove('mood-change'));
}

export function DayNight() {
  const { preferences, update } = usePreferences();
  const dark = preferences.theme === 'dark' || (preferences.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const mood: Mood = !dark ? 'light' : preferences.theme === 'dark' && eclipseOn() ? 'eclipse' : 'dark';
  const scene = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const place = useRef(PLACE[mood]);
  const frame = useRef(0);
  const running = useRef(false);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const cameFrom = useRef<Mood>('light');

  const move = useCallback((p: number) => {
    place.current = p;
    if (scene.current) paint(scene.current, p);
  }, []);

  const go = useCallback((next: Mood, save: boolean) => {
    cancelAnimationFrame(frame.current);
    const goal = PLACE[next];
    const from = place.current;
    const turn = Math.abs(goal - from) > 0.6 ? 0.5 : 0.66;
    scene.current?.removeAttribute('data-rest');
    const finish = () => {
      running.current = false;
      if (next === 'eclipse') scene.current?.setAttribute('data-rest', 'eclipse');
      if (!save) return;
      changeMood(next);
      tapPhone();
      setEclipse(next === 'eclipse');
      void update({ theme: next === 'light' ? 'light' : 'dark' });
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
      if (save && Math.abs(place.current - from) >= Math.abs(goal - from) * turn) changeMood(next);
      if (t < 1) frame.current = requestAnimationFrame(tick); else finish();
    };
    frame.current = requestAnimationFrame(tick);
  }, [move, update]);

  useEffect(() => {
    if (!running.current && !drag.current && place.current !== PLACE[mood]) go(mood, false);
  }, [mood, go]);

  useEffect(() => {
    move(place.current);
    if (place.current === 0.5) scene.current?.setAttribute('data-rest', 'eclipse');
    const sized = new ResizeObserver(() => move(place.current));
    if (scene.current) sized.observe(scene.current);
    return () => { sized.disconnect(); cancelAnimationFrame(frame.current); running.current = false; };
  }, [move]);

  function down(event: PointerEvent<HTMLDivElement>) {
    if (running.current || !event.isPrimary) return;
    dragged.current = false;
    drag.current = { x: event.clientX, from: place.current, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function slide(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current;
    if (!held || !track.current) return;
    const by = event.clientX - held.x;
    if (!held.moved && Math.abs(by) < 6) return;
    if (!held.moved) scene.current?.removeAttribute('data-rest');
    held.moved = true;
    move(clamp(held.from + by / (track.current.offsetWidth * 0.482)));
  }

  function up() {
    const held = drag.current;
    drag.current = null;
    if (!held?.moved) return;
    dragged.current = true;
    cameFrom.current = nearest(held.from);
    go(nearest(place.current), true);
  }

  function choose(next: Mood) {
    const here = nearest(place.current);
    if (running.current || next === here) return;
    cameFrom.current = here;
    tapPhone();
    go(next, true);
  }

  function tap(event: MouseEvent<HTMLDivElement>) {
    if (dragged.current) { dragged.current = false; return; }
    const box = event.currentTarget.getBoundingClientRect();
    const here = nearest(place.current);
    const touched = MOODS[Math.min(2, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * 3)))];
    if (touched !== here) choose(touched);
    else if (here === 'eclipse') choose(cameFrom.current === 'dark' ? 'light' : 'dark');
    else choose('eclipse');
  }

  function press(event: KeyboardEvent<HTMLDivElement>) {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    choose(MOODS[Math.min(2, Math.max(0, MOODS.indexOf(nearest(place.current)) + by))]);
  }

  return (
    <div ref={scene} className="daynight">
      <span data-part="night" className="daynight__silk daynight__silk--night" aria-hidden />
      <span data-part="pool" className="daynight__silk daynight__silk--pool" aria-hidden />
      <span data-part="day" className="daynight__silk daynight__silk--day" aria-hidden />
      <span data-part="dusk" className="daynight__silk daynight__silk--dusk" aria-hidden />
      <div ref={track} role="slider" tabIndex={0} aria-label="Light, eclipse or dark" aria-valuemin={0} aria-valuemax={2} aria-valuenow={MOODS.indexOf(mood)} aria-valuetext={NAMES[mood]} onKeyDown={press} className="daynight__track" onPointerDown={down} onPointerMove={slide} onPointerUp={up} onPointerCancel={up} onClick={tap}>
        <span data-part="track-night" className="daynight__glass daynight__glass--night" aria-hidden />
        <span data-part="track-day" className="daynight__glass daynight__glass--day" aria-hidden />
        <svg data-part="next-sun" className="daynight__next daynight__next--sun" viewBox="-60 -60 120 120" aria-hidden>
          <circle r="23" />
          {RAYS.map((turn) => <line key={turn} y1="-40" y2="-53" transform={`rotate(${turn})`} />)}
        </svg>
        <svg data-part="next-moon" className="daynight__next daynight__next--moon" viewBox="-60 -60 120 120" aria-hidden>
          <path d="M8 -55 A56 56 0 1 0 55 2 A38 38 0 1 1 8 -55Z" />
        </svg>
        <svg className="daynight__next daynight__side daynight__side--sun" viewBox="-60 -60 120 120" aria-hidden>
          <circle r="23" />
          {RAYS.map((turn) => <line key={turn} y1="-40" y2="-53" transform={`rotate(${turn})`} />)}
        </svg>
        <svg className="daynight__next daynight__side daynight__side--moon" viewBox="-60 -60 120 120" aria-hidden>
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
      </div>
    </div>
  );
}
