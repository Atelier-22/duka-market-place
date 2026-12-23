import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { SellerProduct } from '../../market/types';
import { useToast } from '../../components/ui/Toast';
import { Chosen, prepare, uploadAll } from '../../lib/feedMedia';

const MOST = 8;

export function NewPostPage() {
  const navigate = useNavigate();
  const { push } = useToast();
  const [params] = useSearchParams();
  const [kind, setKind] = useState<'post' | 'story'>(params.get('kind') === 'story' ? 'story' : 'post');
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [caption, setCaption] = useState('');
  const [productId, setProductId] = useState('');
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const all = useRef<Chosen[]>([]);
  all.current = chosen;

  useEffect(() => {
    api.get('/seller/products', { params: { status: 'published', limit: 100 } }).then((r) => setProducts(r.data.products)).catch(() => undefined);
    return () => all.current.forEach((c) => URL.revokeObjectURL(c.preview));
  }, []);

  async function pick(files: File[]) {
    setReading(true);
    for (const file of files.slice(0, MOST - all.current.length)) {
      try {
        const ready = await prepare(file);
        setChosen((now) => (now.length < MOST ? [...now, ready] : now));
      } catch (err) {
        push((err as Error).message, 'error');
      }
    }
    setReading(false);
  }

  function choose(id: string) {
    const before = products.find((p) => p.id === productId)?.name;
    const name = products.find((p) => p.id === id)?.name ?? '';
    setProductId(id);
    if (!caption.trim() || caption === before) setCaption(name);
  }

  async function post() {
    setProgress(0);
    try {
      const media = await uploadAll(chosen, setProgress);
      const details = { kind, caption: caption.trim() || undefined, productId: productId || null };
      let made = '';
      if (kind === 'post') made = (await api.post('/feed/posts', { ...details, media })).data.id;
      else for (const item of media) await api.post('/feed/posts', { ...details, media: [item] });
      push(kind === 'post' ? 'Posted' : 'Added to your story', 'success');
      navigate(made ? `/feed?post=${made}` : '/feed', { replace: true });
    } catch (err) {
      push(apiErrorMessage(err), 'error');
      setProgress(null);
    }
  }

  const sending = progress !== null;
  return (
    <div className="flex flex-col gap-5">
      <h1 className="app-title">New {kind === 'post' ? 'post' : 'story'}</h1>
      <div className="feed-switch" role="group" aria-label="Where to share">
        {(['post', 'story'] as const).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} disabled={sending}>{k === 'post' ? 'Post' : 'Story, 24 hours'}</button>)}
      </div>

      {chosen.length === 0 ? (
        <button type="button" onClick={() => picker.current?.click()} disabled={reading} className="feed-pick">
          {reading ? <Loader2 size={34} className="animate-spin" aria-hidden /> : <ImagePlus size={38} strokeWidth={1.6} aria-hidden />}
          <span className="mt-3 text-[17px] font-semibold">{reading ? 'Preparing' : 'Choose photos or videos'}</span>
        </button>
      ) : (
        <div className="app-shelf">
          {chosen.map((c) => (
            <div key={c.id} className="relative h-72 shrink-0 overflow-hidden rounded-[1.4rem] bg-surface-2" style={{ aspectRatio: Math.min(1.6, Math.max(0.56, c.width / c.height)) }}>
              {c.kind === 'image' ? <img src={c.preview} alt="" className="h-full w-full object-cover" /> : <video src={c.preview} muted loop autoPlay playsInline className="h-full w-full object-cover" />}
              {!sending && <button type="button" aria-label="Remove" onClick={() => { URL.revokeObjectURL(c.preview); setChosen((now) => now.filter((x) => x.id !== c.id)); }} className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"><X size={20} /></button>}
            </div>
          ))}
          {chosen.length < MOST && !sending && <button type="button" onClick={() => picker.current?.click()} disabled={reading} aria-label="Add more" className="flex h-72 w-28 shrink-0 items-center justify-center rounded-[1.4rem] bg-surface text-brand-green">{reading ? <Loader2 size={28} className="animate-spin" /> : <ImagePlus size={30} />}</button>}
        </div>
      )}
      <input ref={picker} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void pick(files); }} />

      <div className="app-group">
        <label className="app-row">
          <span className="shrink-0">Product</span>
          <select value={productId} onChange={(e) => choose(e.target.value)} disabled={sending} className="min-w-0 flex-1 truncate bg-transparent text-right text-[17px] text-ink-2 outline-none">
            <option value="">None</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} disabled={sending} maxLength={600} rows={3} placeholder="Caption, like iPhone 14 128GB, clean" aria-label="Caption" className="app-row block w-full resize-none bg-transparent !py-3.5 outline-none" />
      </div>

      <button type="button" onClick={() => void post()} disabled={sending || reading || chosen.length === 0} className="app-button w-full disabled:opacity-40">
        {sending ? `Sending ${Math.round((progress ?? 0) * 100)}%` : kind === 'post' ? 'Post' : 'Add to story'}
      </button>
    </div>
  );
}
