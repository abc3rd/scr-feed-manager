import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useCart } from '@/lib/CartContext';
import { useToast } from '@/components/ui/use-toast';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import OrderStatusBadge from '@/components/OrderStatusBadge';
import FulfillmentProgress from '@/components/FulfillmentProgress';
import { Package, RotateCw, Plus, Repeat2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import PullToRefresh from '@/components/PullToRefresh';
import BuyAgain from '@/components/BuyAgain';
import RepeatLastOrder from '@/components/RepeatLastOrder';
import OrderFulfillmentBadge from '@/components/OrderFulfillmentBadge';
import { availableQty } from '@/lib/stock';

const CATEGORY_LABELS = { hay: 'Hay', feed: 'Feed', grain: 'Grain', supplements: 'Supplement', bedding: 'Bedding', equipment: 'Equipment', other: 'Other' };
const CATEGORY_STYLES = {
  hay: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  feed: 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  grain: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300',
  supplements: 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300',
  bedding: 'bg-purple-100 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300',
  equipment: 'bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300',
  other: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
};
const categoryLabel = (c) => CATEGORY_LABELS[c] || c;
const categoryStyle = (c) => CATEGORY_STYLES[c] || CATEGORY_STYLES.other;

function monthKey(d) {
  const date = new Date(d);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export default function Orders() {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { addItem } = useCart();
  const { toast } = useToast();

  const ordersQuery = useQuery({
    queryKey: ['orders', user?.id],
    enabled: !!isAuthenticated && !!user?.id,
    queryFn: async () => {
      const [myOrders, myTickets] = await Promise.all([
        base44.entities.Order.filter({ user_id: user.id }, '-created_date', 50),
        base44.entities.PickTicket.filter({ user_id: user.id }, '-created_date', 200),
      ]);
      const productIds = [...new Set(myOrders.flatMap((o) => (o.items || []).map((i) => i.product_id)).filter((id) => /^[a-f0-9]{24}$/i.test(String(id))))];
      const products = productIds.length
        ? await base44.entities.Product.filter({ id: { $in: productIds } }, '-created_date', productIds.length)
        : [];
      const ticketMap = {};
      for (const t of myTickets) (ticketMap[t.order_id] ||= []).push(t);
      const stockMap = {};
      for (const p of products) stockMap[p.id] = p;
      return { orders: myOrders, ticketsByOrder: ticketMap, stockMap };
    },
  });

  const orders = ordersQuery.data?.orders || [];
  const ticketsByOrder = ordersQuery.data?.ticketsByOrder || {};
  const stockMap = ordersQuery.data?.stockMap || {};
  const loading = ordersQuery.isLoading;
  const refreshing = ordersQuery.isFetching;
  const refresh = () => ordersQuery.refetch();

  const reorderItem = (item) => {
    const product = stockMap[item.product_id];
    const available = product && product.is_active !== false ? availableQty(product) : 0;
    if (!product || available <= 0) {
      toast({ title: 'Unavailable', description: `${item.name} is out of stock.`, variant: 'destructive' });
      return;
    }
    addItem({ id: product.id, name: product.name, unit_of_measure: product.unit_of_measure, price: product.price }, 1);
    toast({ title: 'Added to cart', description: item.name });
  };

  const addItems = (items, emptyMsg = 'All selected items are unavailable.') => {
    let added = 0;
    const skipped = [];
    for (const item of items) {
      const product = stockMap[item.product_id];
      const available = product && product.is_active !== false ? availableQty(product) : 0;
      if (!product || available <= 0) { skipped.push(item.name); continue; }
      addItem({ id: product.id, name: product.name, unit_of_measure: product.unit_of_measure, price: product.price }, Number(item.quantity) || 1);
      added++;
    }
    if (added > 0) {
      toast({
        title: `${added} item${added === 1 ? '' : 's'} added to cart`,
        description: skipped.length ? `Skipped (unavailable): ${skipped.join(', ')}` : undefined,
      });
      navigate('/cart');
    } else {
      toast({ title: 'Nothing to reorder', description: emptyMsg, variant: 'destructive' });
    }
  };

  const reorderAll = (order) => addItems(order.items || [], 'All items from this order are unavailable.');

  const groups = {};
  for (const o of orders) (groups[monthKey(o.created_date)] ||= []).push(o);
  const groupKeys = Object.keys(groups).sort((a, b) => b.localeCompare(a));

  if (!isAuthenticated) {
    return (
      <div className="text-center py-20 space-y-4">
        <Package className="h-12 w-12 text-muted-foreground mx-auto" />
        <p className="text-muted-foreground">Sign in to view your orders.</p>
        <Button onClick={() => navigate('/login')}>Sign In</Button>
      </div>
    );
  }

  if (loading) {
    return <div className="text-center py-20 text-muted-foreground">Loading orders…</div>;
  }

  if (orders.length === 0) {
    return (
      <div className="text-center py-20 space-y-4">
        <Package className="h-12 w-12 text-muted-foreground mx-auto" />
        <p className="text-muted-foreground">No orders yet.</p>
        <Button onClick={() => navigate('/')}>Start Shopping</Button>
      </div>
    );
  }

  return (
    <PullToRefresh onRefresh={refresh}>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-heading font-bold text-xl">My Orders</h2>
          <button onClick={refresh} className="h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Refresh orders">
            <RotateCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
          </button>
        </div>

        <RepeatLastOrder order={orders[0]} onRepeat={reorderAll} />

        <BuyAgain orders={orders} stockMap={stockMap} onAdd={reorderItem} onAddMany={addItems} />

        {groupKeys.map((key) => (
          <div key={key} className="space-y-2">
            <div className="sticky top-app-header z-10 -mx-1 px-1 py-1 bg-background">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{monthLabel(key)}</p>
            </div>
            {groups[key].map((order) => {
              const tickets = ticketsByOrder[order.id] || [];
              return (
                <Card key={order.id} className="p-4 space-y-3">
                  <Link to={`/orders/${order.id}`} className="block space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-medium">{order.order_number}</p>
                        <p className="text-sm text-muted-foreground">{new Date(order.created_date).toLocaleDateString()}</p>
                      </div>
                      <OrderStatusBadge status={order.status} />
                    </div>
                    <FulfillmentProgress tickets={tickets} />
                    <OrderFulfillmentBadge order={order} />
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{order.items?.length || 0} item(s)</span>
                      <span className="font-medium">${Number(order.total).toFixed(2)}</span>
                    </div>
                  </Link>

                  <div className="space-y-1 pt-2 border-t">
                    {order.items?.map((item, i) => {
                      const product = stockMap[item.product_id];
                      const available = product && product.is_active !== false ? availableQty(product) : 0;
                      const out = available <= 0;
                      return (
                        <div key={i} className="flex items-center justify-between text-sm gap-2">
                          <span className={cn('flex-1 truncate', out && 'text-muted-foreground line-through')}>
                            {item.quantity}× {item.name}
                          </span>
                          {product?.category && (
                            <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0', categoryStyle(product.category))}>
                              {categoryLabel(product.category)}
                            </span>
                          )}
                          {out ? (
                            <span className="text-sm md:text-xs text-muted-foreground shrink-0">unavailable</span>
                          ) : (
                            <button
                              onClick={() => reorderItem(item)}
                              className="h-11 w-11 md:h-9 md:w-9 flex items-center justify-center text-muted-foreground hover:text-primary shrink-0"
                              aria-label={`Add ${item.name} to cart`}
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <Button variant="outline" className="w-full h-11" onClick={() => reorderAll(order)}>
                    <Repeat2 className="h-4 w-4" /> Reorder all
                  </Button>
                </Card>
              );
            })}
          </div>
        ))}
      </div>
    </PullToRefresh>
  );
}