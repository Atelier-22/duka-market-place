import { useEffect, useRef, useState } from 'react';
import { Heart, Volume2, VolumeX } from 'lucide-react';
import { autoplayOn, setSound, soundOn } from '../../lib/sound';
import { startVideo } from '../../lib/video';
import { FeedMedia } from './types';

function Clip({ media, label, held }: { media: FeedMedia; label: string; held: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  const [muted, setMuted] = useState(!soundOn());
  const ready = near && !held;

  useEffect(() => {
    if (held || !box.current) return;
    const observer = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), { rootMargin: '700px 0px' });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [held]);

  useEffect(() => {
    const video = ref.current;
    if (!ready || !video) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches || !autoplayOn();
    let timer = 0;
    const observer = new IntersectionObserver((entries) => {
      window.clearTimeout(timer);
      if (!entries[entries.length - 1].isIntersecting) { if (!video.paused) video.pause(); return; }
      timer = window.setTimeout(() => {
        setMuted(!soundOn());
        if (calm) video.muted = !soundOn();
        else startVideo(video, !soundOn(), () => setMuted(true));
      }, 160);
    }, { threshold: 0.6 });
    observer.observe(video);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [ready, media.url]);

  function toggle() {
    const video = ref.current;
    if (!video) return;
    setSound(video.muted);
    setMuted(!soundOn());
    startVideo(video, !soundOn(), () => setMuted(true));
  }

  return (
    <div ref={box} className="relative h-full w-full">
      {media.posterUrl && <img src={media.posterUrl} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />}
      {ready && <video key={media.url} ref={ref} src={media.url} poster={media.posterUrl ?? undefined} loop muted playsInline preload="metadata" aria-label={label} className="absolute inset-0 h-full w-full object-cover" />}
      <button type="button" onClick={(e) => { e.stopPropagation(); toggle(); }} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} className="glass glass-dark over-video absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full text-white">
        {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
      </button>
    </div>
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
      {media.length > 1 && <span className="glass glass-dark over-video absolute right-3 top-3 rounded-full px-2.5 py-1 text-[13px] font-semibold text-white">{at + 1}/{media.length}</span>}
      {burst > 0 && <Heart key={burst} size={110} className="feed-burst" fill="currentColor" strokeWidth={0} aria-hidden />}
    </div>
  );
}
