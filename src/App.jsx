import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { ThemeProvider } from 'next-themes';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import React, { lazy, Suspense } from 'react';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import AppLayout from './components/AppLayout';
import { CartProvider } from './lib/CartContext';

const Landing = lazy(() => import('./pages/Landing'));
const About = lazy(() => import('./pages/About'));
const Contact = lazy(() => import('./pages/Contact'));
const Receipt = lazy(() => import('./pages/Receipt'));
const BarnProfile = lazy(() => import('./pages/BarnProfile'));
const ProductQr = lazy(() => import('./pages/ProductQr'));
const Shop = lazy(() => import('./pages/Shop'));
const Cart = lazy(() => import('./pages/Cart'));
const OrderSuccess = lazy(() => import('./pages/OrderSuccess'));
const Orders = lazy(() => import('./pages/Orders'));
const OrderDetail = lazy(() => import('./pages/OrderDetail'));
const Fulfillment = lazy(() => import('./pages/Fulfillment'));
const FulfillmentDetail = lazy(() => import('./pages/FulfillmentDetail'));
const Sales = lazy(() => import('./pages/Sales'));
const Count = lazy(() => import('./pages/Count'));
const ShelfSpots = lazy(() => import('./pages/ShelfSpots'));
const SpotScan = lazy(() => import('./pages/SpotScan'));
const LiveOrders = lazy(() => import('./pages/LiveOrders'));
const LiveOrder = lazy(() => import('./pages/LiveOrder'));
const Incoming = lazy(() => import('./pages/Incoming'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const Mfa = lazy(() => import('./pages/Mfa'));
const OAuthConsent = lazy(() => import('./pages/OAuthConsent'));
const Stars = lazy(() => import('./pages/Stars'));
const OwnerHome = lazy(() => import('./pages/OwnerHome'));
const News = lazy(() => import('./pages/News'));
const TalkToCowboy = lazy(() => import('./pages/TalkToCowboy'));
const TodayList = lazy(() => import('./pages/TodayList'));
const HayAlert = lazy(() => import('./pages/HayAlert'));
const Customers = lazy(() => import('./pages/Customers'));
const StaffManage = lazy(() => import('./pages/StaffManage'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Calendar = lazy(() => import('./pages/Calendar'));
const OwnerList = lazy(() => import('./pages/OwnerList'));
const Approvals = lazy(() => import('./pages/Approvals'));
const Loans = lazy(() => import('./pages/Loans'));
const PadArchive = lazy(() => import('./pages/PadArchive'));
import RoleRoute from './components/RoleRoute';

const PageLoader = () => (
  <div className="fixed inset-0 flex items-center justify-center">
    <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
  </div>
);

// Pages inside the app shell (header + bottom menu). Navigating between them
// keeps the shell mounted, so the menu stays still and each tab remembers its
// last screen; AppLayout fades in only the page content.
const STANDALONE = ['/login', '/register', '/forgot-password', '/reset-password', '/mfa', '/oauth', '/about', '/contact', '/barn/', '/q/', '/r/', '/s/'];
const isStandalone = (path) => path === '/' || STANDALONE.some((p) => path === p || path.startsWith(p.endsWith('/') ? p : p + '/'));

const AnimatedRoutes = () => {
  const location = useLocation();
  const transitionKey = isStandalone(location.pathname) ? location.pathname : 'app-shell';
  const navType = useNavigationType();
  const reduce = useReducedMotion();
  const direction = navType === 'POP' ? -1 : 1;
  const offsetX = reduce ? 0 : 24;
  const variants = {
    enter: (dir) => ({ x: dir > 0 ? offsetX : -offsetX, opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (dir) => ({ x: dir > 0 ? -offsetX : offsetX, opacity: 0 }),
  };
  return (
    <AnimatePresence mode="wait" custom={direction}>
      <motion.div
        key={transitionKey}
        custom={direction}
        variants={variants}
        initial="enter"
        animate="center"
        exit="exit"
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        <Suspense fallback={<PageLoader />}>
          <Routes location={location}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/mfa" element={<Mfa />} />
            <Route path="/oauth/consent" element={<OAuthConsent />} />
            <Route path="/" element={<Landing />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/barn/:token" element={<BarnProfile />} />
            <Route path="/q/:productId" element={<ProductQr />} />
            <Route path="/r/:token" element={<Receipt />} />
            <Route path="/s/:code" element={<SpotScan />} />
            <Route element={<AppLayout />}>
              <Route path="/shop" element={<Shop />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/order-success" element={<OrderSuccess />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/orders/:id" element={<OrderDetail />} />
              <Route path="/stars" element={<RoleRoute allow={['customer','admin','owner']}><Stars /></RoleRoute>} />
              <Route path="/news" element={<RoleRoute allow={['customer','admin','owner']}><News /></RoleRoute>} />
              <Route path="/talk" element={<TalkToCowboy />} />
              <Route path="/fulfillment" element={<RoleRoute allow={['staff','admin','owner']}><Fulfillment /></RoleRoute>} />
              <Route path="/fulfillment/:ticketId" element={<RoleRoute allow={['staff','admin','owner']}><FulfillmentDetail /></RoleRoute>} />
              <Route path="/sales" element={<RoleRoute allow={['staff','admin','owner']}><Sales /></RoleRoute>} />
              <Route path="/count" element={<RoleRoute allow={['staff','admin','owner']}><Count /></RoleRoute>} />
              <Route path="/spots" element={<RoleRoute allow={['staff','admin','owner']}><ShelfSpots /></RoleRoute>} />
              <Route path="/incoming" element={<RoleRoute allow={['staff','admin','owner']}><Incoming /></RoleRoute>} />
              <Route path="/live" element={<RoleRoute allow={['staff','admin','owner']}><LiveOrders /></RoleRoute>} />
              <Route path="/live/:id" element={<LiveOrder />} />
              <Route path="/inventory" element={<RoleRoute allow={['staff','admin','owner']}><Inventory /></RoleRoute>} />
              <Route path="/calendar" element={<RoleRoute allow={['customer','staff','admin','owner']}><Calendar /></RoleRoute>} />
              <Route path="/today" element={<RoleRoute allow={['staff','admin','owner']}><TodayList /></RoleRoute>} />
              <Route path="/hay-alert" element={<RoleRoute allow={['staff','admin','owner']}><HayAlert /></RoleRoute>} />
              <Route path="/customers" element={<RoleRoute allow={['admin','owner']}><Customers /></RoleRoute>} />
              <Route path="/staff-manage" element={<RoleRoute allow={['admin','owner']}><StaffManage /></RoleRoute>} />
              <Route path="/owner" element={<RoleRoute allow={['owner']}><OwnerHome /></RoleRoute>} />
              <Route path="/owner-list" element={<RoleRoute allow={['owner']}><OwnerList /></RoleRoute>} />
              <Route path="/approvals" element={<RoleRoute allow={['owner']}><Approvals /></RoleRoute>} />
              <Route path="/loans" element={<RoleRoute allow={['owner']}><Loans /></RoleRoute>} />
              <Route path="/pad-archive" element={<RoleRoute allow={['owner']}><PadArchive /></RoleRoute>} />
            </Route>
            <Route path="*" element={<PageNotFound />} />
          </Routes>
        </Suspense>
      </motion.div>
    </AnimatePresence>
  );
};

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin, checkAppState } = useAuth();

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      navigateToLogin();
      return null;
    } else {
      return (
        <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
          <h1 className="text-xl font-bold">Unable to connect to the store</h1>
          <p>Please try again. If this continues, contact the store for assistance.</p>
          <button className="rounded-lg bg-primary px-4 py-3 text-primary-foreground" onClick={checkAppState}>Try again</button>
        </div>
      );
    }
  }

  return <AnimatedRoutes />;
};


function App() {

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <CartProvider>
        <Router>
          <ScrollToTop />
          <AuthenticatedApp />
        </Router>
        </CartProvider>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
    </ThemeProvider>
  )
}

export default App