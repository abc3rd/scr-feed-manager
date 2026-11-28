import {
  ShoppingBag, Package, Star, Newspaper, MessageCircle,
  ClipboardCheck, ScanLine, Bell, List as ListIcon,
  Users, UserCog, CheckSquare, DollarSign, Archive,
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

export const isCustomer = (u) => !u || u.role === ROLES.CUSTOMER;
export const isStaffRole = (u) => !!u && [ROLES.STAFF, ROLES.ADMIN, ROLES.OWNER].includes(u.role);
export const isAdminRole = (u) => !!u && [ROLES.ADMIN, ROLES.OWNER].includes(u.role);
export const isOwnerRole = (u) => !!u && u.role === ROLES.OWNER;

// Staff see all locations when owner/admin or when their location is 'both'.
// Otherwise they only see tickets for their assigned store. Tickets without a
// location set (legacy/intake) are shown to everyone so nothing is hidden.
export const seesAllLocations = (u) =>
  !!u && (isAdminRole(u) || u.location === 'both');

export const ticketMatchesLocation = (ticket, u) => {
  if (!u) return false;
  if (seesAllLocations(u)) return true;
  const loc = u.location;
  if (!loc) return true;
  return !ticket?.location || ticket.location === loc;
};

export const homePathFor = (u) => {
  if (!u) return '/login';
  if (u.role === ROLES.OWNER) return '/owner';
  if (u.role === ROLES.ADMIN || u.role === ROLES.STAFF) return '/fulfillment';
  return '/shop';
};

// Bottom-nav items per role. Icons are large, labels are short.
export const navForRole = (role) => {
  switch (role) {
    case ROLES.CUSTOMER:
      return [
        { to: '/shop', label: 'Shop', icon: ShoppingBag },
        { to: '/orders', label: 'Orders', icon: Package },
        { to: '/stars', label: 'Stars', icon: Star },
        { to: '/news', label: 'News', icon: Newspaper },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
      ];
    case ROLES.STAFF:
      return [
        { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
        { to: '/count', label: 'Count', icon: ScanLine },
        { to: '/hay-alert', label: 'Hay', icon: Bell },
        { to: '/today', label: 'Today', icon: ListIcon },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
      ];
    case ROLES.ADMIN:
      return [
        { to: '/fulfillment', label: 'Pick', icon: ClipboardCheck },
        { to: '/count', label: 'Count', icon: ScanLine },
        { to: '/hay-alert', label: 'Hay', icon: Bell },
        { to: '/today', label: 'Today', icon: ListIcon },
        { to: '/customers', label: 'Customers', icon: Users },
        { to: '/staff-manage', label: 'Staff', icon: UserCog },
        { to: '/talk', label: 'Cowboy', icon: MessageCircle },
      ];
    case ROLES.OWNER:
      return [
        { to: '/owner-list', label: 'List', icon: ListIcon },
        { to: '/approvals', label: 'Approvals', icon: CheckSquare },
        { to: '/loans', label: 'Loans', icon: DollarSign },
        { to: '/pad-archive', label: 'Pad', icon: Archive },
      ];
    default:
      return [];
  }
};