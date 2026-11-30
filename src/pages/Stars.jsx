import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Star, Sparkles, Truck, Bell, Calendar, MessageCircle, Crown } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import OmegaUiCard from '@/components/OmegaUiCard';
import { MEMBERSHIP_TIERS, shownMembership } from '@/lib/loyalty';
import { isAdminRole } from '@/lib/roles';

const FOUNDING_CAP = 81;

const PERKS = [
  { icon: Truck, title: 'Priority delivery', desc: 'Your orders move to the front of the truck list.' },
  { icon: Star, title: 'Stars points', desc: 'Earn a Star for every dollar you spend.' },
  { icon: Bell, title: 'Early updates', desc: 'First to hear when hay arrives and stock lands.' },
  { icon: Calendar, title: 'Events', desc: 'Invites to rodeos, clinics, and store days.' },
];

export default function Stars() {
  const { user } = useAuth();
  const points = Number(user?.loyalty_points || 0);
  const lifetime = Number(user?.lifetime_points || 0);
  const canPreview = isAdminRole(user);
  const [preview, setPreview] = useState(user?.membership === 'paid' ? 'paid' : 'free');
  const isPaid = shownMembership(user, preview) === 'paid';
  const wrCode = user?.barn_qr_id;

  // Live count of founding members (active Barn QR members as the signal).
  const countQuery = useQuery({
    queryKey: ['stars-founding-count'],
    queryFn: () => base44.entities.StarsMember.count({ status: 'active' }),
  });
  const memberCount = Number(countQuery.data || 0);
  const foundingSpotsLeft = Math.max(0, FOUNDING_CAP - memberCount);
  const foundingOpen = foundingSpotsLeft > 0;
  const monthlyPrice = foundingOpen ? 9.99 : 14.99;
  const yearlyPrice = foundingOpen ? 100 : 120;

  return (
    <div className="space-y-5 pb-4">
      {/* Admin tier preview */}
      {canPreview && (
        <Card className="p-4">
          <p className="text-sm font-medium">Preview as a member</p>
          <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Preview tier">
            {MEMBERSHIP_TIERS.map((t) => (
              <Button
                key={t.value}
                type="button"
                variant={preview === t.value ? 'default' : 'outline'}
                aria-pressed={preview === t.value}
                className="h-12"
                onClick={() => setPreview(t.value)}
              >
                {t.label}
              </Button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Only you see this switch. It changes nothing on your account.
          </p>
        </Card>
      )}

      {/* Points summary */}
      <Card className="p-5 bg-primary text-primary-foreground">
        <div className="flex items-center gap-2 text-sm opacity-90">
          <Star className="h-4 w-4" /> Your Stars
        </div>
        <div className="mt-1 text-5xl font-bold font-heading">{points.toLocaleString()}</div>
        <div className="mt-2 flex items-center justify-between text-sm opacity-90">
          <span>Lifetime: {lifetime.toLocaleString()}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-foreground/15 px-3 py-1 font-medium">
            {isPaid ? 'Paid Member' : 'Free Member'}
          </span>
        </div>
      </Card>

      {/* WR (Barn) code */}
      {wrCode && (
        <Card className="p-5">
          <p className="text-sm text-muted-foreground">Your Barn (WR) code</p>
          <p className="mt-1 text-3xl font-bold tracking-wider font-heading">{wrCode}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Show this at the counter or scan it from your Barn QR sticker for quick reordering.
          </p>
        </Card>
      )}

      {/* Stars Club membership */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Crown className="h-5 w-5 text-primary" />
          <h2 className="text-xl font-heading font-bold">Stars Club</h2>
        </div>
        <Card className="p-5">
          {foundingOpen && (
            <div className="mb-4 rounded-lg bg-primary/10 border border-primary/20 px-4 py-3 text-center">
              <div className="text-3xl font-bold text-primary">{foundingSpotsLeft}</div>
              <div className="text-sm font-medium">founding spots left</div>
              <div className="text-xs text-muted-foreground mt-1">
                {memberCount} of {FOUNDING_CAP} founding members claimed
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border p-4 text-center">
              <div className="text-xs text-muted-foreground">Monthly</div>
              <div className="text-3xl font-bold">${monthlyPrice}</div>
              <div className="text-xs text-muted-foreground">/month</div>
            </div>
            <div className="rounded-lg border p-4 text-center">
              <div className="text-xs text-muted-foreground">Yearly</div>
              <div className="text-3xl font-bold">${yearlyPrice}</div>
              <div className="text-xs text-muted-foreground">/year</div>
            </div>
          </div>

          {foundingOpen ? (
            <p className="mt-3 text-center text-sm font-medium text-primary">
              Founding price — first {FOUNDING_CAP} members only
            </p>
          ) : (
            <p className="mt-3 text-center text-sm text-muted-foreground">
              Founding spots are full. Standard membership pricing applies.
            </p>
          )}

          <ul className="mt-5 space-y-3">
            {PERKS.map((p) => {
              const Icon = p.icon;
              return (
                <li key={p.title} className="flex items-start gap-3">
                  <div className="h-9 w-9 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <p className="font-medium">{p.title}</p>
                    <p className="text-sm text-muted-foreground">{p.desc}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="mt-4 text-xs text-muted-foreground">
            No discounts or free items. Stars are rewards and perks, never a markdown on your order.
          </p>

          {!isPaid && (
            <Button asChild className="w-full h-12 mt-4 text-base">
              <Link to="/talk">
                <MessageCircle className="h-5 w-5" /> Talk to the Cowboy to join
              </Link>
            </Button>
          )}
        </Card>
        <OmegaUiCard />
      </div>
    </div>
  );
}
