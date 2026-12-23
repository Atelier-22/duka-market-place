import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { PublicProduct } from '../../market/types';

export interface SearchReply { available: boolean; answer: string; products: PublicProduct[] }

export function SearchAnswer({ q, reply }: { q: string; reply: SearchReply | null }) {
  return (
    <section className="search-answer surface" aria-live="polite" data-state={!reply ? 'asking' : reply.available ? 'yes' : 'no'}>
      <span className="search-answer__mark" aria-hidden>{!reply ? null : reply.available ? <Check size={20} strokeWidth={3} /> : <X size={20} strokeWidth={3} />}</span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[20px] font-bold leading-tight tracking-tight text-ink">{!reply ? 'Checking every store' : reply.available ? 'Available' : 'Not available'}</h2>
        <p className="mt-1 text-[16px] leading-snug text-ink-2">{reply ? reply.answer : `Looking for “${q}”`}</p>
        {reply && !reply.available && <Link to="/app/requests/new" className="app-button mt-4 px-5">Ask a shopper to find it</Link>}
      </div>
    </section>
  );
}
