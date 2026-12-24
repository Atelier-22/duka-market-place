import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Search } from 'lucide-react';
import { apiErrorMessage } from '../../services/api';
import { FoundPhoto, searchPhotos, takePhoto } from '../../lib/photoSearch';
import { Button } from '../ui/Button';

const ADD_FIRST = 3;

interface PhotoFinderProps {
  name: string;
  colours: string[];
  lookalikes: string[];
  autoFor: string | null;
  room: number;
  onAdd: (url: string, credit: string | null) => void;
}

export function PhotoFinder({ name, colours, lookalikes, autoFor, room, onAdd }: PhotoFinderProps) {
  const [photos, setPhotos] = useState<FoundPhoto[] | null>(null);
  const [colour, setColour] = useState('');
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [broken, setBroken] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const query = name.trim();

  async function add(photo: FoundPhoto) {
    setAdding((ids) => [...ids, photo.id]);
    setError(null);
    try {
      onAdd(await takePhoto(photo), photo.credit);
      setAdded((ids) => [...ids, photo.id]);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setAdding((ids) => ids.filter((id) => id !== photo.id));
    }
  }

  const search = useCallback(async (addFirst: boolean) => {
    const mine = ++request.current;
    setSearching(true);
    setError(null);
    setPhotos(null);
    setAdded([]);
    setBroken([]);
    try {
      const found = await searchPhotos({ name: query, colours, lookalikes });
      if (mine !== request.current) return;
      setPhotos(found);
      if (addFirst) for (const photo of found.slice(0, ADD_FIRST)) await add(photo);
    } catch (err) {
      if (mine === request.current) setError(apiErrorMessage(err));
    } finally {
      if (mine === request.current) setSearching(false);
    }
  }, [query, colours, lookalikes]);

  const autoSearch = useRef(search);
  autoSearch.current = search;
  const autoDone = useRef<string | null>(null);
  useEffect(() => {
    if (!autoFor || autoDone.current === autoFor) return;
    autoDone.current = autoFor;
    void autoSearch.current(true);
  }, [autoFor]);

  const usable = (photos ?? []).filter((p) => !broken.includes(p.id));
  const shades = [...new Set(usable.map((p) => p.colour).filter((c): c is string => c !== null))];
  const shade = shades.includes(colour) ? colour : '';
  const visible = shade ? usable.filter((p) => p.colour === shade) : usable;

  return (
    <div className="mt-4 rounded-2xl bg-surface-2 p-3" data-testid="photo-finder">
      <Button type="button" variant="secondary" fullWidth disabled={query.length < 2 || searching} onClick={() => void search(false)}>
        {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} {searching ? 'Finding and checking photos…' : 'Find photos online'}
      </Button>
      {query.length < 2 && <p className="mt-2 text-center text-caption text-ink-2">Type the product name first.</p>}
      {shades.length > 1 && (
        <label className="mt-3 flex items-center justify-between gap-3 text-sm text-ink">Colour
          <select value={shade} onChange={(e) => setColour(e.target.value)} className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-base">
            <option value="">Any</option>
            {shades.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-brand-red">{error}</p>}
      {photos && !searching && visible.length === 0 && !error && <p className="mt-3 text-center text-sm text-ink-2">There is no free photo of this exact product yet. Take a picture or choose one from your phone.</p>}
      {visible.length > 0 && (
        <>
          <p className="mt-3 text-caption text-ink-2">Duka checked that these show the {query}. Tap a photo to add it.</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {visible.map((photo) => {
              const used = added.includes(photo.id);
              const loading = adding.includes(photo.id);
              return (
                <button key={photo.id} type="button" disabled={used || loading || room <= 0} onClick={() => void add(photo)} aria-label={`Add photo: ${photo.title}`} className="relative aspect-square overflow-hidden rounded-xl bg-surface disabled:opacity-70">
                  <img src={photo.previewUrl} alt="" loading="lazy" onError={() => setBroken((ids) => [...ids, photo.id])} className="h-full w-full object-cover" />
                  {(used || loading) && <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">{used ? <Check size={26} /> : <Loader2 size={24} className="animate-spin" />}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
