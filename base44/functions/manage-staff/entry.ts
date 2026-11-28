import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Admin/owner only: set another user's role and/or location.
// Uses the service role to bypass the User.role/location field locks
// (those locks stop a customer from self-elevating via updateMe).
const VALID_ROLES = ['customer', 'staff', 'admin', 'owner'];
const VALID_LOCATIONS = ['homestead', 'labelle', 'fort_myers', 'both'];

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const caller = await base44.auth.me();
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (caller.role !== 'admin' && caller.role !== 'owner') {
      return Response.json({ error: 'Only admins can manage roles' }, { status: 403 });
    }

    let body = {};
    try {
      body = await req.json();
    } catch (e) {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { user_id, role, location } = body as any;
    if (!user_id) return Response.json({ error: 'user_id is required' }, { status: 400 });
    if (user_id === caller.id) {
      return Response.json({ error: "You cannot change your own role" }, { status: 400 });
    }

    const update: any = {};
    if (role !== undefined) {
      if (!VALID_ROLES.includes(role)) return Response.json({ error: 'Invalid role' }, { status: 400 });
      // Only the owner can grant the owner role.
      if (role === 'owner' && caller.role !== 'owner') {
        return Response.json({ error: 'Only the owner can grant the owner role' }, { status: 403 });
      }
      update.role = role;
      // Staff without a location don't need one; non-staff roles have it cleared.
      if (role !== 'staff') update.location = null;
    }
    if (location !== undefined) {
      if (location === null) {
        update.location = null;
      } else {
        if (!VALID_LOCATIONS.includes(location)) return Response.json({ error: 'Invalid location' }, { status: 400 });
        update.location = location;
      }
    }

    if (Object.keys(update).length === 0) {
      return Response.json({ error: 'Nothing to update' }, { status: 400 });
    }

    const admin = base44.asServiceRole;
    await admin.entities.User.update(user_id, update);
    return Response.json({ success: true });
  } catch (error) {
    console.error('manage-staff failed:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}