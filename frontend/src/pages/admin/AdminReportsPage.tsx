import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Flag } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { SkeletonHeading, SkeletonRegion, SkeletonRows } from '../../components/ui/Skeleton';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';

interface Report {
  id: string;
  reason: string;
  details: string | null;
  status: 'open' | 'closed';
  created_at: string;
  order_id: string | null;
  post_id: string | null;
  comment_id: string | null;
  comment_body: string | null;
  post_caption: string | null;
  post_picture: string | null;
  store_name: string | null;
  reporter_name: string;
  reported_id: string;
  reported_name: string;
  reported_role: string;
}

export function AdminReportsPage() {
  const { push } = useToast();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  function load() {
    api.get('/admin/reports').then((r) => setReports(r.data.reports)).catch((err) => push(apiErrorMessage(err), 'error')).finally(() => setLoading(false));
  }
  useEffect(load, [push]);

  async function close(id: string) {
    setBusy(id);
    try {
      await api.post(`/admin/reports/${id}/close`);
      push('Report closed', 'success');
      load();
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function remove(r: Report) {
    setBusy(r.id);
    try {
      await api.delete(r.comment_id ? `/feed/comments/${r.comment_id}` : `/feed/posts/${r.post_id}`);
      if (r.status === 'open') await api.post(`/admin/reports/${r.id}/close`);
      push(r.comment_id ? 'Comment removed' : 'Post removed', 'success');
      load();
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return <SkeletonRegion label="Loading" className="pb-10"><SkeletonHeading /><div className="mt-6"><SkeletonRows count={3} /></div></SkeletonRegion>;
  }

  return (
    <div className="pb-10">
      <PageHeader title="Reports" subtitle="People, posts and comments reported by users. Open the person to suspend them." />
      {reports.length === 0 ? (
        <EmptyState icon={<Flag />} title="No reports" description="Nobody has reported anything." />
      ) : (
        <div className="flex flex-col gap-4">
          {reports.map((r) => (
            <Card key={r.id} hover={false}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold first-letter:uppercase text-brand-green-deep">{r.reason}</p>
                  <p className="mt-0.5 text-caption text-ink-3">{r.reporter_name} reported {r.reported_name} · {new Date(r.created_at).toLocaleString()}</p>
                </div>
                <StatusBadge status={r.status} />
              </div>
              {r.post_id && (
                <div className="mt-3 flex gap-3">
                  {r.post_picture && <img src={r.post_picture} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />}
                  <p className="min-w-0 break-words text-small text-ink-2">{r.comment_body ? `Comment on ${r.store_name ?? 'a post'}: ${r.comment_body}` : `Post by ${r.store_name ?? 'a shop'}${r.post_caption ? `: ${r.post_caption}` : ''}`}</p>
                </div>
              )}
              {r.details && <p className="mt-3 whitespace-pre-line text-small text-ink-2">{r.details}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-line pt-4 text-small font-medium text-brand-green">
                <Link to={`/admin/${r.reported_role === 'shopper' ? 'shoppers' : 'customers'}/${r.reported_id}`} className="hover:underline">Open {r.reported_name}</Link>
                {r.order_id && <Link to={`/admin/orders/${r.order_id}`} className="hover:underline">Open the order</Link>}
                {r.post_id && <Button size="sm" variant="secondary" disabled={busy === r.id} onClick={() => void remove(r)}>{r.comment_id ? 'Remove comment' : 'Remove post'}</Button>}
                {r.status === 'open' && <Button size="sm" variant="secondary" disabled={busy === r.id} onClick={() => void close(r.id)}>Close report</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
