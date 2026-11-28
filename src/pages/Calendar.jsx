import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import EventEditor from '@/components/EventEditor';
import { CalendarDays, Truck, Calendar as CalIcon, Plus, Pencil, MapPin, Users, Lock, Star, Bell } from 'lucide-react';
import { LOCATION_LABELS, matchesLocation, seesAllLocations, isStaffRole } from '@/lib/roles';
import { cn } from '@/lib/utils';

export default function Calendar() {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const staff = isStaffRole(user);
  const isPaidStars = user?.membership === 'paid';

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  const eventsQuery = useQuery({
    queryKey: ['calendar-events'],
    queryFn: async () => {
      const all = await base44.entities.CalendarEvent.filter({}, 'start_time', 200);
      return all;
    },
  });

  const productsQuery = useQuery({
    queryKey: ['cal-products'],
    queryFn: async () => base44.entities.Product.filter({ is_active: true }, 'name', 200),
  });

  const myReservationsQuery = useQuery({
    queryKey: ['my-reservations'],
    queryFn: async () => base44.entities.Reservation.filter({ user_id: user?.id }, '-created_date', 50),
    enabled: !staff && !!user?.id,
  });

  const events = (eventsQuery.data || [])
    .filter((e) => staff ? matchesLocation(e, user) : true)
    .filter((e) => new Date(e.start_time) >= new Date(Date.now() - 24 * 3600 * 1000));

  const grouped = useMemo(() => {
    const map = {};
    for (const e of events) {
      const key = new Date(e.start_time).toDateString();
      (map[key] ||= []).push(e);
    }
    return Object.entries(map).sort((a, b) => new Date(a[0]) - new Date(b[0]));
  }, [events]);

  const productById = (id) => (productsQuery.data || []).find((p) => p.id === id);
  const myReservedEventIds = new Set((myReservationsQuery.data || []).map((r) => r.event_id));

  const toggleVisibility = async (e) => {
    const next = e.visibility === 'staff_only' ? 'customers_and_staff' : 'staff_only';
    try {
      await base44.entities.CalendarEvent.update(e.id, { visibility: next });
      qc.invalidateQueries(['calendar-events']);
      toast({ title: next === 'customers_and_staff' ? 'Now visible to customers' : 'Staff only' });
    } catch (err) {
      toast({ title: 'Could not update', description: err.message, variant: 'destructive' });
    }
  };

  const setArrivalStatus = async (e, status) => {
    try {
      await base44.entities.CalendarEvent.update(e.id, { arrival_status: status });
      qc.invalidateQueries(['calendar-events']);
      toast({ title: `Marked ${status}` });
    } catch (err) {
      toast({ title: 'Could not update', description: err.message, variant: 'destructive' });
    }
  };

  const reserve = async (e) => {
    if (!isPaidStars) {
      toast({ title: 'Stars members only', description: 'Join the Stars Club to reserve limited stock.', variant: 'destructive' });
      return;
    }
    try {
      await base44.entities.Reservation.create({
        event_id: e.id,
        product_id: e.product_id || null,
        user_id: user.id,
        quantity: 1,
        status: 'pending',
      });
      qc.invalidateQueries(['my-reservations']);
      toast({ title: 'Reserved! You have first priority on this load.' });
    } catch (err) {
      toast({ title: 'Could not reserve', description: err.message, variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5" />
          <h1 className="font-heading font-bold text-xl">Calendar</h1>
        </div>
        {staff && (
          <Button size="sm" onClick={() => { setEditing(null); setEditorOpen(true); }}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        )}
      </div>

      {user?.location && staff && (
        <p className="text-sm text-muted-foreground flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" />
          {seesAllLocations(user) ? 'All locations' : LOCATION_LABELS[user.location] || user.location}
        </p>
      )}

      {eventsQuery.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {!eventsQuery.isLoading && events.length === 0 && (
        <div className="text-center py-16">
          <CalIcon className="h-10 w-10 mx-auto text-muted-foreground" />
          <p className="mt-3 text-muted-foreground">No upcoming events.</p>
        </div>
      )}

      {grouped.map(([day, items]) => (
        <div key={day} className="space-y-2">
          <h2 className="font-heading font-semibold text-sm uppercase tracking-wide text-muted-foreground">
            {formatDay(day)}
          </h2>
          {items.map((e) => (
            <EventCard
              key={e.id}
              event={e}
              product={e.product_id ? productById(e.product_id) : null}
              staff={staff}
              isPaidStars={isPaidStars}
              reserved={myReservedEventIds.has(e.id)}
              onEdit={() => { setEditing(e); setEditorOpen(false); setTimeout(() => setEditorOpen(true), 0); }}
              onToggleVisibility={() => toggleVisibility(e)}
              onStatus={(s) => setArrivalStatus(e, s)}
              onReserve={() => reserve(e)}
            />
          ))}
        </div>
      ))}

      <EventEditor open={editorOpen} onOpenChange={setEditorOpen} editing={editing} onSaved={() => qc.invalidateQueries(['calendar-events'])} />
    </div>
  );
}

function EventCard({ event, product, staff, isPaidStars, reserved, onEdit, onToggleVisibility, onStatus, onReserve }) {
  const isHay = event.type === 'hay_arrival';
  const Icon = isHay ? Truck : CalIcon;
  const visLabel = event.visibility === 'customers_and_staff' ? 'Customers + Staff' : 'Staff only';
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-muted p-2">
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-medium">{event.title}</p>
            {isHay && (
              <StatusBadge status={event.arrival_status} />
            )}
          </div>
          <p className="text-sm text-muted-foreground">{formatTime(event.start_time)}{event.end_time ? ` – ${formatTime(event.end_time)}` : ''}</p>
          {event.location && (
            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
              <MapPin className="h-3 w-3" />
              {LOCATION_LABELS[event.location] || event.location}
            </p>
          )}
          {product && (
            <p className="text-sm mt-1">
              {product.name}
              {event.expected_quantity > 0 && <span className="text-muted-foreground"> · {event.expected_quantity} {product.unit_of_measure}</span>}
            </p>
          )}
          {event.notes && <p className="text-sm text-muted-foreground mt-1">{event.notes}</p>}
        </div>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className={cn(
          'text-xs px-2 py-1 rounded-full font-medium inline-flex items-center gap-1',
          event.visibility === 'customers_and_staff'
            ? 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300'
            : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
        )}>
          {event.visibility === 'customers_and_staff' ? <Users className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
          {visLabel}
        </span>

        {staff ? (
          <div className="flex items-center gap-2">
            {isHay && (
              <select
                value={event.arrival_status}
                onChange={(e) => onStatus(e.target.value)}
                className="h-9 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                <option value="scheduled">Scheduled</option>
                <option value="delayed">Delayed</option>
                <option value="arrived">Arrived</option>
              </select>
            )}
            <Button size="sm" variant="outline" onClick={onToggleVisibility}>
              <Bell className="h-3.5 w-3.5" /> {event.visibility === 'staff_only' ? 'Share' : 'Hide'}
            </Button>
            <Button size="icon" variant="ghost" onClick={onEdit}><Pencil className="h-4 w-4" /></Button>
          </div>
        ) : (
          isHay && event.limited_supply && event.product_id && (
            reserved ? (
              <span className="text-sm font-medium text-green-600 dark:text-green-400 inline-flex items-center gap-1">
                <Star className="h-4 w-4" /> Reserved
              </span>
            ) : (
              <Button size="sm" onClick={onReserve} disabled={!isPaidStars}>
                <Star className="h-4 w-4" /> {isPaidStars ? 'Reserve' : 'Stars only'}
              </Button>
            )
          )
        )}
      </div>
    </Card>
  );
}

function StatusBadge({ status }) {
  const map = {
    scheduled: 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
    delayed: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
    arrived: 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300',
  };
  return (
    <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium capitalize', map[status] || map.scheduled)}>
      {status}
    </span>
  );
}

function formatDay(dayStr) {
  const d = new Date(dayStr);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
function formatTime(iso) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}