import { useEffect, useRef, useState } from 'react';
import { Heart, Volume2, VolumeX } from 'lucide-react';
import { setSound, soundOn } from '../../lib/sound';
import { FeedMedia } from './types';

function Clip({ media, label, held }: { media: FeedMedia; label: string; held: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(!soundOn());

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (held) { video.pause(); return; }
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) { video.pause(); return; }
      video.muted = !soundOn();
      setMuted(!soundOn());
      if (!calm) video.play().catch(() => { video.muted = true; setMuted(true); video.play().catch(() => undefined); });
    }, { threshold: 0.6 });
    observer.observe(video);
    return () => observer.disconnect();
  }, [held]);

  function toggle() {
    const video = ref.current;
    if (!video) return;
    setSound(video.muted);
    video.muted = !soundOn();
    setMuted(!soundOn());
    if (video.paused) video.play().catch(() => undefined);
  }

  return (
    <>
      <video ref={ref} src={media.url} poster={media.posterUrl ?? undefined} loop muted playsInline preload="metadata" aria-label={label} className="h-full w-full object-cover" />
      <button type="button" onClick={(e) => { e.stopPropagation(); toggle(); }} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} className="glass glass-dark absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full text-white">
        {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
      </button>
    </>
  );
}

export function PostMedia({ media, label, held, onWatch, onLike }: { media: FeedMedia[]; label: string; held: boolean; onWatch: () => void; onLike: () => void }) {
  const [at, setAt] = useState(0);
  const [burst, setBurst] = useState(0);
  const last = useRef(0);
  const wait = useRef(0);
  const first = media[0];
  const shape = first?.width && first?.height ? Math.min(1.91, Math.max(0.8, first.width / first.height)) : 1;

  function tap() {
    const now = Date.now();
    window.clearTimeout(wait.current);
    if (now - last.current < 320) {
      last.current = 0;
      setBurst((n) => n + 1);
      onLike();
    } else {
      last.current = now;
      if (media[at]?.kind === 'video') wait.current = window.setTimeout(onWatch, 320);
    }
  }

  useEffect(() => () => window.clearTimeout(wait.current), []);

  return (
    <div className="relative" onClick={tap}>
      <div className="feed-media" style={{ aspectRatio: shape }} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {media.map((m, i) => (
          <div key={m.url} className="relative h-full w-full shrink-0 snap-center">
            {m.kind === 'video' ? <Clip media={m} label={label} held={held} /> : <img src={m.url} alt={i === 0 ? label : ''} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />}
          </div>
        ))}
      </div>
      {media.length > 1 && <span className="glass glass-dark absolute right-3 top-3 rounded-full px-2.5 py-1 text-[13px] font-semibold text-white">{at + 1}/{media.length}</span>}
      {burst > 0 && <Heart key={burst} size={110} className="feed-burst" fill="currentColor" strokeWidth={0} aria-hidden />}
    </div>
  );
}
