import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, ChevronRight, MapPin } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { LOCATION_LABELS, ticketMatchesLocation, seesAllLocations } from '@/lib/roles';

export default function TodayList() {
  const { user } = useAuth();
  const ticketsQuery = useQuery({
    queryKey: ['today-pick-tickets'],
    queryFn: async () => {
      const all = await base44.entities.PickTicket.filter({}, '-created_date', 100);
      return all
        .filter((t) => t.status === 'open' || t.status === 'in_progress')
        .filter((t) => ticketMatchesLocation(t, user));
    },
  });
  const tickets = ticketsQuery.data || [];

  return (
    <div className="space-y-4 pb-4">
      <h1 className="text-2xl font-heading font-bold">Today's List</h1>
      {user?.location && (
        <p className="text-sm text-muted-foreground flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" />
          {seesAllLocations(user)
            ? 'All locations'
            : `Showing ${LOCATION_LABELS[user.location] || user.location}`}
        </p>
      )}

      {ticketsQuery.isLoading && <p className="text-muted-foreground">Loading tickets…</p>}
      {!ticketsQuery.isLoading && tickets.length === 0 && (
        <div className="text-center py-16">
          <ClipboardCheck className="h-10 w-10 mx-auto text-muted-foreground" />
          <p className="mt-3 text-muted-foreground">No open pick tickets right now.</p>
        </div>
      )}

      {tickets.map((t) => (
        <Link key={t.id} to={`/fulfillment/${t.id}`}>
          <Card className="p-4 flex items-center justify-between hover:bg-accent">
            <div>
              <p className="font-heading font-bold text-lg">{t.ticket_number || 'Ticket'}</p>
              <p className="text-sm text-muted-foreground capitalize">
                {t.status.replace('_', ' ')} · {t.pick_items?.length || 0} items
              </p>
              {t.location && (
                <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  {LOCATION_LABELS[t.location] || t.location}
                </p>
              )}
            </div>
            <ChevronRight className="h-5 w-5 text-muted-foreground" />
          </Card>
        </Link>
      ))}
    </div>
  );
}