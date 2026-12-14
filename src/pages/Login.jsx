import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { loginWithMfa } from "@/lib/authMfa";
import { base44 } from "@/api/base44Client";
import { signInWithProvider } from "@/lib/authMfaFlow";
import MfaFlow from "@/components/MfaFlow";
import { MfaScreen } from "@/components/MfaParts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LogIn, Mail, Lock, Loader2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import GoogleIcon from "@/components/GoogleIcon";
import { safeReturnTo } from "@/lib/authReturnTo";
import { useAuth } from "@/lib/AuthContext";
import { homePathFor } from "@/lib/roles";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(null);
  // Post-login destination (e.g. the MCP OAuth consent page sends users here
  // with returnTo so the grant flow can resume). Same-origin paths only.
  const returnTo = safeReturnTo();
  const { user, isAuthenticated, authChecked } = useAuth();
  // Already signed in (incl. magic-link / Google landing here): go to the
  // requested page, or this role's full home — never the public landing.
  useEffect(() => {
    if (authChecked && isAuthenticated && user) {
      window.location.replace(returnTo !== "/" ? returnTo : homePathFor(user));
    }
  }, [authChecked, isAuthenticated, user, returnTo]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await loginWithMfa(email.trim().toLowerCase(), password);
      if (result?.access_token) {
        let dest = returnTo;
        if (dest === "/") { try { dest = homePathFor(await base44.auth.me()); } catch { dest = "/shop"; } }
        window.location.href = dest;
      } else if (result?.mfa_session_token) {
        setMfaChallenge(result);
      } else {
        setError("Sign-in failed. Please try again.");
      }
    } catch (err) {
      setError(err.message || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  const [magicSent, setMagicSent] = useState(false);
  const handleMagic = async () => { setError(""); if(!email){setError("Enter your email first, then tap Email me a sign-in link.");return;} setLoading(true); try{ await base44.auth.loginWithMagicLink(email, returnTo); setMagicSent(true);}catch(err){setError(err.message||"Could not send sign-in link");} finally{setLoading(false);} };
  const handleGoogle = () => {
    signInWithProvider("google", returnTo);
  };

  if (mfaChallenge) {
    return (
      <MfaScreen>
        <MfaFlow challenge={mfaChallenge} returnTo={returnTo} />
      </MfaScreen>
    );
  }

  return (
    <AuthLayout
      icon={LogIn}
      title="Staff / Admin / Customer sign-in"
      subtitle="Owners, admins, staff and customers all sign in here. You land on your own home screen."
      footer={
        <>
          Don't have an account?{" "}
          <Link
            to={"/register" + (returnTo !== "/" ? "?returnTo=" + encodeURIComponent(returnTo) : "")}
            className="text-primary font-medium hover:underline"
          >
            Create one
          </Link>
        </>
      }
    >
      <Button
        variant="outline"
        className="w-full h-12 text-sm font-medium mb-6"
        onClick={handleGoogle}
      >
        <GoogleIcon className="w-5 h-5 mr-2" />
        Continue with Google
      </Button>
      <Button variant="outline" className="w-full h-12 text-sm font-medium mb-2" style={{borderColor:'#ea00ea',color:'#a800a8'}} onClick={handleMagic} disabled={loading}>
        Email me a sign-in link instead
      </Button>
      {magicSent && <p className="mb-4 text-sm text-center">Sign-in link sent. Open it in this same browser.</p>}

      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-card px-3 text-muted-foreground">or</span>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
                            placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link to="/forgot-password" className="text-sm text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Logging in...
            </>
          ) : (
            "Log in"
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}