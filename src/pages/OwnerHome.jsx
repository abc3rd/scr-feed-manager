import React from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, DollarSign, List as ListIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';

// Shopify admin reports. Opens in a new tab so the owner keeps the app open.
const MONEY_URL = 'https://admin.shopify.com/store/scrfeed/reports';

export default function OwnerHome() {
  const { user } = useAuth();

  return (
    <div className="space-y-8 py-6">
      <div>
        <h1 className="text-3xl font-heading font-bold">Hi Al</h1>
        <p className="text-lg text-muted-foreground">What do you need today?</p>
      </div>

      <div className="space-y-4">
        <Button asChild size="lg" className="w-full h-20 text-xl">
          <Link to="/talk">
            <MessageCircle className="h-7 w-7" /> Talk to Pablo
          </Link>
        </Button>

        <Button asChild size="lg" variant="secondary" className="w-full h-20 text-xl">
          <a href={MONEY_URL} target="_blank" rel="noopener noreferrer">
            <DollarSign className="h-7 w-7" /> Money
          </a>
        </Button>
      </div>

      <div className="rounded-xl border bg-muted/30 p-5">
        <div className="flex items-center gap-2 text-muted-foreground">
          <ListIcon className="h-5 w-5" />
          <span className="text-sm">Quick links</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link to="/fulfillment">Pick tickets</Link></Button>
          <Button asChild variant="outline"><Link to="/sales">Sales</Link></Button>
          <Button asChild variant="outline"><Link to="/customers">Customers</Link></Button>
          <Button asChild variant="outline"><Link to="/staff-manage">Staff</Link></Button>
          <Button asChild variant="outline"><Link to="/shop">Shop</Link></Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground text-center">
        Signed in as {user?.email}
      </p>
    </div>
  );
}