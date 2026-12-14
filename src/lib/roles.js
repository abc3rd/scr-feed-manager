import {
  ShoppingBag, Package, Star, Newspaper, MessageCircle,
  ClipboardCheck, ScanLine, Bell, List as ListIcon,
  Users, UserCog, CheckSquare, DollarSign, Archive, Boxes, CalendarDays, Radio, Home, Tags,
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
  labelle: 'LaBelle (1)',
  fort_myers: 'Fort Myers (2)',
  both: 'All locations',
};

export const isCustomer = (u) => !u || u.role === ROLES.CUSTOMER;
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
  if (u.role === ROLES.ADMIN) return '/inventory';
  if (u.role === ROLES.STAFF) return '/fulfillment';
  return '/shop';
};

// Bottom-nav items per role. Icons are large, labels are short.
export const navForRole = (role) => {
  switch (role) {
    case ROLES.CUSTOMER:
      return [
        { to: '/shop', label: 'Shop', icon: ShoppingBag },
        { to: '/orders', label: 'Orders', icon: Package },
        { to: '/calendar', label: 'Events', icon: CalendarDays },
        { to: '/stars', label: 'Stars', icon: Star },
        { to: '/news', label: 'News', icon: Newspaper },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
      ];
    case ROLES.STAFF:
      return [
        { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
        { to: '/live', label: 'Live', icon: Radio },
        { to: '/inventory', label: 'Stock', icon: Boxes },
        { to: '/calendar', label: 'Events', icon: CalendarDays },
        { to: '/count', label: 'Count', icon: ScanLine },
        { to: '/today', label: 'Today', icon: ListIcon },
        { to: '/spots', label: 'Labels', icon: Tags },
        { to: '/shop', label: 'Shop', icon: ShoppingBag },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
      ];
    case ROLES.ADMIN:
      return [
        { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
        { to: '/live', label: 'Live', icon: Radio },
        { to: '/inventory', label: 'Stock', icon: Boxes },
        { to: '/calendar', label: 'Events', icon: CalendarDays },
        { to: '/count', label: 'Count', icon: ScanLine },
        { to: '/today', label: 'Today', icon: ListIcon },
        { to: '/customers', label: 'Customers', icon: Users },
        { to: '/stars', label: 'Stars', icon: Star },
        { to: '/staff-manage', label: 'Staff', icon: UserCog },
        { to: '/spots', label: 'Labels', icon: Tags },
        { to: '/shop', label: 'Shop', icon: ShoppingBag },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
      ];
    case ROLES.OWNER:
      return [
        { to: '/owner', label: 'Home', icon: Home },
        { to: '/inventory', label: 'Stock', icon: Boxes },
        { to: '/count', label: 'Count', icon: ScanLine },
        { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
        { to: '/live', label: 'Live', icon: Radio },
        { to: '/staff-manage', label: 'Staff', icon: UserCog },
        { to: '/customers', label: 'Customers', icon: Users },
        { to: '/shop', label: 'Shop', icon: ShoppingBag },
        { to: '/spots', label: 'Labels', icon: Tags },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
        { to: '/owner-list', label: 'List', icon: ListIcon },
        { to: '/approvals', label: 'Approvals', icon: CheckSquare },
        { to: '/loans', label: 'Loans', icon: DollarSign },
        { to: '/pad-archive', label: 'Pad', icon: Archive },
      ];
    default:
      return [
        { to: '/shop', label: 'Shop', icon: ShoppingBag },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
        { to: '/login', label: 'Sign in', icon: Home },
      ];
  }
};