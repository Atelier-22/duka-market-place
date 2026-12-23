import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Search } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { FoundPhoto, searchPhotos } from '../../lib/photoSearch';
import { Button } from '../ui/Button';

interface PhotoFinderProps {
  name: string;
  colours: string[];
  autoFor: string | null;
  room: number;
  onAdd: (url: string, credit: string | null) => void;
}

export function PhotoFinder({ name, colours, autoFor, room, onAdd }: PhotoFinderProps) {
  const [photos, setPhotos] = useState<FoundPhoto[] | null>(null);
  const [colour, setColour] = useState('');
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [broken, setBroken] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const query = name.trim();
  const shade = colours.includes(colour) ? colour : '';

  const search = useCallback(async (wantedColour: string) => {
    const mine = ++request.current;
    setSearching(true);
    setError(null);
    try {
      const found = await searchPhotos(query, wantedColour);
      if (mine !== request.current) return;
      setPhotos(found);
      setBroken([]);
    } catch (err) {
      if (mine === request.current) setError(apiErrorMessage(err));
    } finally {
      if (mine === request.current) setSearching(false);
    }
  }, [query]);

  const autoSearch = useRef(search);
  autoSearch.current = search;
  const firstColour = useRef('');
  firstColour.current = colours[0] ?? '';
  useEffect(() => {
    if (!autoFor) return;
    setColour(firstColour.current);
    void autoSearch.current(firstColour.current);
  }, [autoFor]);

  async function add(photo: FoundPhoto) {
    setAdding(photo.id);
    setError(null);
    try {
      const { data } = await api.post('/seller/photos', { id: photo.id });
      onAdd(data.url, data.credit);
      setAdded((ids) => [...ids, photo.id]);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setAdding(null);
    }
  }

  const usable = (photos ?? []).filter((p) => !broken.includes(p.id));
  const coloured = shade ? usable.filter((p) => p.inColour) : [];
  const visible = coloured.length > 0 ? coloured : usable;

  return (
    <div className="mt-4 rounded-2xl bg-surface-2 p-3" data-testid="photo-finder">
      <Button type="button" variant="secondary" fullWidth disabled={query.length < 2 || searching} onClick={() => void search(shade)}>
        {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} {searching ? 'Finding photos…' : 'Find photos online'}
      </Button>
      {query.length < 2 && <p className="mt-2 text-center text-caption text-ink-2">Type the product name first.</p>}
      {colours.length > 0 && photos && (
        <label className="mt-3 flex items-center justify-between gap-3 text-sm text-ink">Colour
          <select value={shade} onChange={(e) => { setColour(e.target.value); void search(e.target.value); }} className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-base">
            <option value="">Any</option>
            {colours.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-brand-red">{error}</p>}
      {photos && !searching && visible.length === 0 && !error && <p className="mt-3 text-center text-sm text-ink-2">No free photo of this one. Take a picture or choose one from your phone.</p>}
      {visible.length > 0 && (
        <>
          <p className="mt-3 text-caption text-ink-2">{shade && coloured.length === 0 ? `No photo marked ${shade}. These may be other colours. ` : ''}Tap a photo to add it. Only use one that matches what you sell.</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {visible.map((photo) => {
              const used = added.includes(photo.id);
              return (
                <button key={photo.id} type="button" disabled={used || adding !== null || room <= 0} onClick={() => void add(photo)} aria-label={`Add photo: ${photo.title}`} className="relative aspect-square overflow-hidden rounded-xl bg-surface disabled:opacity-70">
                  <img src={photo.previewUrl} alt="" loading="lazy" onError={() => setBroken((ids) => [...ids, photo.id])} className="h-full w-full object-cover" />
                  {(used || adding === photo.id) && <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">{used ? <Check size={26} /> : <Loader2 size={24} className="animate-spin" />}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
