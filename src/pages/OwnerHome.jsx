import React from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, DollarSign, Boxes, UserCog, ClipboardCheck, ScanLine, Radio, ShoppingBag, Users, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';

const MONEY_URL = 'https://admin.shopify.com/store/scrfeed/reports';

export default function OwnerHome() {
  const { user } = useAuth();
  const first = (user?.full_name || '').trim().split(' ')[0];
  const greeting = first && first.toLowerCase() !== user?.email?.split('@')[0]?.toLowerCase() ? `Hi ${first}` : 'Hi Al';
  const big = [
    { to: '/inventory', label: 'Stock / Inventory', icon: Boxes },
    { to: '/staff-manage', label: 'Staff', icon: UserCog },
    { to: '/talk', label: 'Talk to Cowboy', icon: MessageCircle },
    { to: '/fulfillment', label: 'Pick tickets', icon: ClipboardCheck },
    { to: '/count', label: 'Count stock', icon: ScanLine },
    { to: '/live', label: 'Live orders', icon: Radio },
  ];
  return (
    <div className="space-y-6 py-6">
      <div>
        <h1 className="text-3xl font-heading font-bold">{greeting}</h1>
        <p className="text-lg text-muted-foreground">What do you need today?</p>
        <p className="text-sm text-muted-foreground mt-1">LaBelle Mon–Fri 8–6, Sat 8–4 · Fort Myers Mon–Fri 8–6, closed Sat</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {big.map(({ to, label, icon: Icon }) => (
          <Button key={to} asChild size="lg" className="w-full h-20 text-xl">
            <Link to={to}><Icon className="h-7 w-7" /> {label}</Link>
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" className="h-11"><Link to="/customers"><Users className="h-4 w-4" /> Customers</Link></Button>
        <Button asChild variant="outline" className="h-11"><Link to="/shop"><ShoppingBag className="h-4 w-4" /> Shop</Link></Button>
        <Button asChild variant="outline" className="h-11"><Link to="/spots"><Tags className="h-4 w-4" /> Shelf labels / QR</Link></Button>
        <Button asChild variant="outline" className="h-11"><Link to="/sales">Sales</Link></Button>
        <Button asChild variant="outline" className="h-11">
          <a href={MONEY_URL} target="_blank" rel="noopener noreferrer"><DollarSign className="h-4 w-4" /> Money</a>
        </Button>
      </div>
      <p className="text-xs text-muted-foreground text-center">Signed in as {user?.email} · {user?.role}</p>
    </div>
  );
}
