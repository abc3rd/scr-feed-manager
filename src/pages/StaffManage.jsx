import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserCog, Shield } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { ROLES, LOCATION_LABELS } from '@/lib/roles';

const ROLE_LABELS = {
  customer: 'Customer',
  staff: 'Staff',
  admin: 'Admin',
  owner: 'Owner',
};

export default function StaffManage() {
  const { user: me } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState({});

  const query = useQuery({
    queryKey: ['admin-users'],
    queryFn: async () => {
      const all = await base44.entities.User.list({ sort: '-created_date', limit: 200 });
      return all;
    },
  });
  const all = query.data || [];
  const users = [...all.filter((u) => u.role !== 'customer'), ...all.filter((u) => u.role === 'customer')];

  const update = async (uid, role, location) => {
    setSaving((s) => ({ ...s, [uid]: true }));
    try {
      const payload = { user_id: uid, email: uid };
      if (role !== undefined) payload.role = role;
      if (location !== undefined) payload.location = location;
      await base44.functions.invoke('manage-staff', payload);
      toast({ title: 'Updated' });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      toast({ title: 'Update failed', description: err.response?.data?.error || err.message, variant: 'destructive' });
    } finally {
      setSaving((s) => ({ ...s, [uid]: false }));
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center gap-2">
        <UserCog className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-heading font-bold">Staff & Roles</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Set each person's role and location. New sign-ups are customers until you change them.
      </p>

      {query.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {query.isError && <p className="text-destructive">Staff list could not load. <button className="underline" onClick={() => query.refetch()}>Try again</button></p>}
      {!query.isLoading && users.length === 0 && (
        <p className="text-muted-foreground">No profiles yet. People appear here after their first sign-in; then set their role.</p>
      )}

      {users.map((u) => {
        const isSelf = (u.email || '').toLowerCase() === (me?.email || '').toLowerCase();
        return (
          <Card key={u.id} className="p-4 space-y-3">
            <div>
              <p className="font-medium">{u.full_name || u.email}</p>
              {u.full_name && <p className="text-sm text-muted-foreground">{u.email}</p>}
            </div>

            <div className="flex flex-wrap gap-3">
              <div className="flex-1 min-w-[140px]">
                <p className="text-xs text-muted-foreground mb-1">Role</p>
                <Select
                  value={u.role}
                  onValueChange={(v) => update(u.id, v, undefined)}
                  disabled={isSelf || saving[u.id]}
                >
                  <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.keys(ROLE_LABELS).map((r) => (
                      <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {u.role === 'staff' && (
                <div className="flex-1 min-w-[140px]">
                  <p className="text-xs text-muted-foreground mb-1">Location</p>
                  <Select
                    value={u.location || 'both'}
                    onValueChange={(v) => update(u.id, undefined, v)}
                    disabled={saving[u.id]}
                  >
                    <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.keys(LOCATION_LABELS).map((l) => (
                        <SelectItem key={l} value={l}>{LOCATION_LABELS[l]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {isSelf && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Shield className="h-3.5 w-3.5" /> You can't change your own role.
              </p>
            )}
          </Card>
        );
      })}
    </div>
  );
}