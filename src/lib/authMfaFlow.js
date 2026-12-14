import { base44 } from '@/api/base44Client';
export class MfaError extends Error { constructor(m, s) { super(m); this.status = s; } get mustSignInAgain() { return this.status === 401; } }
const unavailable = async () => { throw new MfaError('MFA management is not wired in the sovereign preview yet.', 501); };
export function mfaSession() { return { verify: unavailable, sendSignInCode: unavailable, setupAuthenticator: unavailable, confirmAuthenticator: unavailable, sendPhoneCode: unavailable, confirmPhone: unavailable, status: async () => ({ factors: [], mfa_policy: 'optional' }), sendProofCode: unavailable, removeMethod: unavailable, forgetDevices: unavailable }; }
export async function signInToManageMfa(email, password) { return base44.auth.loginWithPassword(email, password); }
export async function resumeMfa() { return null; }
export async function loadSignInOptions() { return { auth_config: { mfa_policy: 'optional', methods: ['password', 'magic_link', 'google'] } }; }
export async function signInWithProvider(provider, returnTo) { return base44.auth.loginWithProvider(provider, returnTo); }
export function finishSignIn(accessToken, returnTo) { window.location.href = returnTo || '/'; }
