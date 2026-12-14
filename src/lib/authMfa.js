import { base44 } from '@/api/base44Client';
export async function loginWithMfa(email, password) { return base44.auth.loginWithPassword(email, password); }
export async function continueMfa() { throw new Error('MFA challenge is not wired in the sovereign preview; sign in with magic link or password.'); }
export async function loginWithSocial(provider, returnTo) { return base44.auth.loginWithProvider(provider, returnTo); }
export function loginWithGoogle(returnTo) { return loginWithSocial('google', returnTo); }
