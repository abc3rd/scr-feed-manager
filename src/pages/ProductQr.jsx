import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useCart } from '@/lib/CartContext';
import { availableQty, tracksStock } from '@/lib/stock';
import { storeProductUrl } from '@/lib/orderTag';
import { useAuth } from '@/lib/AuthContext';
import { isStaffRole } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader2, AlertCircle, ShoppingCart, ScanLine, MessageCircle } from 'lucide-react';

// Product QR (/q/:id): never a dead end.
// - Staff/admin/owner: count it or view stock.
// - Signed-in customer: add to cart when available.
// - Signed-out: see the product, sign in to order, or talk to Cowboy.
export default function ProductQr() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const { addItem } = useCart();
  const { user, isAuthenticated, isLoadingAuth } = useAuth();
  const [product, setProduct] = useState(null);
  const [error, setError] = useState(null);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    base44.entities.Product.get(productId)
      .then((p) => { if (!cancelled) setProduct(p); })
      .catch(() => { if (!cancelled) setError('This code is not linked to a product yet.'); });
    return () => { cancelled = true; };
  }, [productId]);

  if (!product && !error) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>;
  }
  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center">
        <AlertCircle className="h-10 w-10 text-fuchsia-600" />
        <p className="font-medium">{error}</p>
        <p className="text-sm text-muted-foreground">LaBelle Mon–Fri 8–6, Sat 8–4 · Fort Myers Mon–Fri 8–6, closed Sat</p>
        <div className="grid grid-cols-2 gap-2 w-full max-w-sm">
          <Button variant="outline" className="h-11" onClick={() => navigate('/shop')}>Browse shop</Button>
          <Button className="h-11" onClick={() => navigate('/talk')}><MessageCircle className="h-4 w-4" /> Cowboy</Button>
        </div>
      </div>
    );
  }
  const avail = availableQty(product);
  const canOrder = product.is_active !== false && Number(product.price) > 0 && avail > 0;
  const staff = isStaffRole(user);
  const storeLabel = product.location === 'fort_myers' ? 'Fort Myers' : product.location === 'labelle' ? 'LaBelle' : 'LaBelle & Fort Myers';
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md p-6 space-y-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Sweet Cypress Ranch · {storeLabel}</p>
          <h1 className="font-heading font-bold text-2xl mt-1">{product.name}</h1>
          <p className="text-muted-foreground capitalize">{product.unit_of_measure || 'each'}{product.sku ? ` · SKU ${product.sku}` : ''}</p>
          <p className="mt-2 text-lg font-semibold">{Number(product.price) > 0 ? `$${Number(product.price).toFixed(2)}` : 'Price at the counter'}</p>
          <p className="text-sm text-muted-foreground">{!tracksStock(product) ? 'Available at the ranch — staff count pending.' : avail > 0 ? `${avail} available` : 'Not in stock right now — ask Cowboy about the next load.'}</p>
        </div>
        {added && <p className="text-sm font-medium text-green-700">Added to your cart.</p>}
        <div className="space-y-2">
          {staff ? (
            <>
              <Button className="w-full h-12 bg-fuchsia-600 hover:bg-fuchsia-700 text-white" onClick={() => navigate(`/count?product=${encodeURIComponent(product.id)}`)}>
                <ScanLine className="h-5 w-5" /> Count this item
              </Button>
              <Button variant="outline" className="w-full h-11" onClick={() => navigate('/inventory')}>View stock</Button>
            </>
          ) : isAuthenticated ? (
            <>
              <Button className="w-full h-12" disabled={!canOrder} onClick={() => { addItem(product, 1); setAdded(true); }}>
                <ShoppingCart className="h-5 w-5" /> {canOrder ? 'Add to cart' : 'Not available to order'}
              </Button>
              {added && <Button variant="outline" className="w-full h-11" onClick={() => navigate('/cart')}>Go to cart</Button>}
            </>
          ) : (
            <>
              <Button asChild className="w-full h-12">
                <Link to={`/login?returnTo=${encodeURIComponent(`/q/${productId}`)}`}>Sign in to order</Link>
              </Button>
              {storeProductUrl(product) && (
                <Button asChild variant="outline" className="w-full h-11">
                  <a href={storeProductUrl(product)}>View this item on scrfeed.com</a>
                </Button>
              )}
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" onClick={() => navigate('/shop')}>Browse shop</Button>
            <Button variant="outline" className="h-11" onClick={() => navigate('/talk')}><MessageCircle className="h-4 w-4" /> Cowboy</Button>
          </div>
        </div>
        {isLoadingAuth && <p className="text-xs text-muted-foreground text-center">Checking your sign-in…</p>}
      </Card>
    </div>
  );
}
