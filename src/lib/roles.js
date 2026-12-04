import {
  ShoppingBag, Package, Star, Newspaper, MessageCircle,
  ClipboardCheck, ScanLine, Bell, List as ListIcon,
  Users, UserCog, CheckSquare, DollarSign, Archive, Boxes, CalendarDays, Radio,
  ShoppingCart, Home, LogIn, Info, Phone, Tags, Truck, BarChart3,
} from 'lucide-react';

export const ROLES = {
  CUSTOMER: 'customer',
  STAFF: 'staff',
  ADMIN: 'admin',
  OWNER: 'owner',
};

// Staff locations. homestead = Location 0, labelle = Location 1, fort_myers = Location 2.
export const STAFF_LOCATIONS = ['homestead', 'labelle', 'fort_myers', 'both'];

export const LOCATION_LABELS = {
  homestead: 'Homestead (0)',
  labelle: 'Labelle (1)',
  fort_myers: 'Fort Myers (2)',
  both: 'All locations',
};

// The platform gives new sign-ups the role 'user'. Anyone who is not staff,
// admin or owner is a customer, so new members get the customer menu and pages.
export const roleOf = (u) => {
  if (!u) return null;
  return [ROLES.STAFF, ROLES.ADMIN, ROLES.OWNER].includes(u.role) ? u.role : ROLES.CUSTOMER;
};

export const isCustomer = (u) => !u || roleOf(u) === ROLES.CUSTOMER;
export const isStaffRole = (u) => !!u && [ROLES.STAFF, ROLES.ADMIN, ROLES.OWNER].includes(u.role);
export const isAdminRole = (u) => !!u && [ROLES.ADMIN, ROLES.OWNER].includes(u.role);
export const isOwnerRole = (u) => !!u && u.role === ROLES.OWNER;

// Staff see all locations when owner/admin or when their location is 'both'.
// Otherwise they only see tickets for their assigned store. Tickets without a
// location set (legacy/intake) are shown to everyone so nothing is hidden.
export const seesAllLocations = (u) =>
  !!u && (isAdminRole(u) || u.location === 'both');

// Matches any record (ticket, product, …) that carries a `location` field
// against the user's assigned store. Unassigned records (null) are shown to
// everyone so legacy data is never hidden.
export const matchesLocation = (item, u) => {
  if (!u) return false;
  if (seesAllLocations(u)) return true;
  const loc = u.location;
  if (!loc) return true;
  return !item?.location || item.location === loc;
};

export const ticketMatchesLocation = (ticket, u) => matchesLocation(ticket, u);

export const homePathFor = (u) => {
  if (!u) return '/login';
  if (u.role === ROLES.OWNER) return '/owner';
  if (u.role === ROLES.ADMIN || u.role === ROLES.STAFF) return '/fulfillment';
  return '/shop';
};

// Bottom menu per role: at most 4 main tabs (icon + word) plus "More".
// Everything else lives in the More sheet, grouped so it is easy to find.
// Each item: { to, label, icon, hint? }. Routes are unchanged.
const HELP = { to: '/talk', label: 'Help', icon: MessageCircle, hint: 'Ask the Cowboy or reach the store' };

export const navForRole = (role) => {
  switch (role) {
    case null:
    case undefined:
      return {
        main: [
          { to: '/shop', label: 'Shop', icon: ShoppingBag },
          { to: '/cart', label: 'Cart', icon: ShoppingCart, cart: true },
          { to: '/login', label: 'Sign in', icon: LogIn },
        ],
        more: [
          { title: 'Store', items: [
            { to: '/about', label: 'About', icon: Info, hint: 'Who we are' },
            { to: '/contact', label: 'Contact', icon: Phone, hint: 'Hours, phone and directions' },
          ] },
        ],
      };
    case ROLES.CUSTOMER:
      return {
        main: [
          { to: '/shop', label: 'Shop', icon: ShoppingBag },
          { to: '/cart', label: 'Cart', icon: ShoppingCart, cart: true },
          { to: '/orders', label: 'Orders', icon: Package },
          { to: '/stars', label: 'Stars', icon: Star },
        ],
        more: [
          { title: 'Around the store', items: [
            { to: '/calendar', label: 'Events', icon: CalendarDays, hint: 'Rentals and store events' },
            { to: '/news', label: 'News', icon: Newspaper, hint: 'What just came in' },
            HELP,
          ] },
        ],
      };
    case ROLES.STAFF:
      return {
        main: [
          { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
          { to: '/live', label: 'Live', icon: Radio },
          { to: '/inventory', label: 'Stock', icon: Boxes },
          { to: '/count', label: 'Count', icon: ScanLine },
        ],
        more: [
          { title: 'Daily work', items: [
            { to: '/today', label: "Today's list", icon: ListIcon, hint: 'Open pick tickets for your store' },
            { to: '/calendar', label: 'Events', icon: CalendarDays, hint: 'Rentals and bookings' },
          ] },
          { title: 'Stock tools', items: [
            { to: '/incoming', label: 'Incoming stock', icon: Truck, hint: 'Check in a delivery' },
            { to: '/spots', label: 'Shelf labels', icon: Tags, hint: 'Shelf spot QR labels' },
            { to: '/hay-alert', label: 'Hay alert', icon: Bell, hint: 'Hay arrival notice' },
          ] },
          { title: 'Help', items: [HELP] },
        ],
      };
    case ROLES.ADMIN:
      return {
        main: [
          { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
          { to: '/live', label: 'Live', icon: Radio },
          { to: '/inventory', label: 'Stock', icon: Boxes },
          { to: '/count', label: 'Count', icon: ScanLine },
        ],
        more: [
          { title: 'Daily work', items: [
            { to: '/today', label: "Today's list", icon: ListIcon, hint: 'Open pick tickets' },
            { to: '/calendar', label: 'Events', icon: CalendarDays, hint: 'Rentals and bookings' },
            { to: '/sales', label: 'Sales', icon: BarChart3, hint: 'Store sales' },
          ] },
          { title: 'People', items: [
            { to: '/customers', label: 'Customers', icon: Users, hint: 'Members and their stars' },
            { to: '/stars', label: 'Stars Club', icon: Star, hint: 'Membership tiers' },
            { to: '/staff-manage', label: 'Staff', icon: UserCog, hint: 'Roles and store locations' },
          ] },
          { title: 'Stock tools', items: [
            { to: '/incoming', label: 'Incoming stock', icon: Truck, hint: 'Check in a delivery' },
            { to: '/spots', label: 'Shelf labels', icon: Tags, hint: 'Shelf spot QR labels' },
            { to: '/hay-alert', label: 'Hay alert', icon: Bell, hint: 'Hay arrival notice' },
            { to: '/shop', label: 'Shop view', icon: ShoppingBag, hint: 'See the store as a customer' },
          ] },
          { title: 'Help', items: [HELP] },
        ],
      };
    case ROLES.OWNER:
      return {
        main: [
          { to: '/owner', label: 'Home', icon: Home },
          { to: '/live', label: 'Live', icon: Radio },
          { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
          { to: '/sales', label: 'Sales', icon: BarChart3 },
        ],
        more: [
          { title: 'People', items: [
            { to: '/customers', label: 'Customers', icon: Users, hint: 'Members and their stars' },
            { to: '/staff-manage', label: 'Staff', icon: UserCog, hint: 'Roles and store locations' },
            { to: '/stars', label: 'Stars Club', icon: Star, hint: 'Membership tiers' },
          ] },
          { title: 'Store', items: [
            { to: '/inventory', label: 'Stock', icon: Boxes, hint: 'What is on hand' },
            { to: '/calendar', label: 'Events', icon: CalendarDays, hint: 'Rentals and bookings' },
            { to: '/shop', label: 'Shop view', icon: ShoppingBag, hint: 'See the store as a customer' },
            HELP,
          ] },
          { title: 'Not built yet', items: [
            { to: '/owner-list', label: 'List', icon: ListIcon, hint: 'Empty page for now' },
            { to: '/approvals', label: 'Approvals', icon: CheckSquare, hint: 'Empty page for now' },
            { to: '/loans', label: 'Loans', icon: DollarSign, hint: 'Empty page for now' },
            { to: '/pad-archive', label: 'Pad', icon: Archive, hint: 'Empty page for now' },
          ] },
        ],
      };
    default:
      return { main: [], more: [] };
  }
};
