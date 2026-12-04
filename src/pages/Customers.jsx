import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users, Star } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';
import { roleOf } from '@/lib/roles';

export default function Customers() {
  const query = useQuery({
    queryKey: ['admin-customers'],
    queryFn: async () => {
      const all = await base44.entities.User.list('-created_date', 200);
      return all;
    },
  });
  const users = (query.data || []).filter((u) => roleOf(u) === 'customer');

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center gap-2">
        <Users className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-heading font-bold">Customers</h1>
      </div>
      <p className="text-sm text-muted-foreground">{users.length} customers</p>

      {query.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {query.isError && (
        <p className="text-destructive">Couldn't load customers: {query.error?.message || 'unknown error'}</p>
      )}
      {!query.isLoading && !query.isError && users.length === 0 && (
        <p className="text-muted-foreground">No customers yet.</p>
      )}

      {users.map((u) => (
        <Card key={u.id} className="p-4">
          <p className="font-medium">{u.full_name || u.email}</p>
          {u.full_name && <p className="text-sm text-muted-foreground">{u.email}</p>}
          <div className="mt-2 flex items-center gap-3 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Star className="h-4 w-4" /> {Number(u.loyalty_points || 0).toLocaleString()}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
              {u.membership === 'paid' ? 'Paid' : 'Free'}
            </span>
          </div>
        </Card>
      ))}
    </div>
  );
}