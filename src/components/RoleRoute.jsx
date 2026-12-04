import { Navigate } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { homePathFor, roleOf } from '@/lib/roles';

// Wrap a page element so only the listed roles can view it.
// Unauthenticated -> login. Wrong role -> that role's home.
export default function RoleRoute({ allow, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!allow.includes(roleOf(user))) return <Navigate to={homePathFor(user)} replace />;
  return children;
}