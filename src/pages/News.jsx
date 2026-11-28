import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Newspaper, Bell, Tag, Info } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';

const TYPE_META = {
  inventory: { icon: Newspaper, label: 'Stock', tone: 'bg-blue-100 text-blue-700' },
  alert: { icon: Bell, label: 'Alert', tone: 'bg-red-100 text-red-700' },
  promo: { icon: Tag, label: 'Promo', tone: 'bg-green-100 text-green-700' },
  general: { icon: Info, label: 'News', tone: 'bg-amber-100 text-amber-700' },
};

export default function News() {
  const query = useQuery({
    queryKey: ['news-active'],
    queryFn: async () => {
      const all = await base44.entities.Announcement.filter({ is_active: true }, '-created_date', 50);
      return all;
    },
  });
  const items = query.data || [];

  if (query.isLoading) {
    return <div className="text-center py-20 text-muted-foreground">Loading news…</div>;
  }
  if (items.length === 0) {
    return (
      <div className="text-center py-20">
        <Newspaper className="h-10 w-10 mx-auto text-muted-foreground" />
        <p className="mt-3 text-muted-foreground">No news yet. Check back for hay arrivals and rodeo events.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      <h1 className="text-2xl font-heading font-bold">News</h1>
      {items.map((a) => {
        const meta = TYPE_META[a.type] || TYPE_META.general;
        const Icon = meta.icon;
        return (
          <Card key={a.id} className="p-4">
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${meta.tone}`}>
                <Icon className="h-3.5 w-3.5" /> {meta.label}
              </span>
              <span className="text-xs text-muted-foreground">
                {new Date(a.created_date).toLocaleDateString()}
              </span>
            </div>
            <h3 className="mt-2 font-heading font-bold text-lg">{a.title}</h3>
            <p className="mt-1 text-base">{a.message}</p>
            {a.description && <p className="mt-2 text-sm text-muted-foreground">{a.description}</p>}
          </Card>
        );
      })}
    </div>
  );
}