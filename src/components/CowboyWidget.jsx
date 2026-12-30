import { useEffect } from 'react';

// Real SCR Cowboy chat (HighLevel, SCR location). Same public widget that
// runs on sweetcypressranch.com: heading "Cowboy", greeting
// "Hi, thanks for visiting. How can I help you?", text-first; voice notes
// only when the visitor taps the mic inside the chat. The loader is
// injected once app-wide so Cowboy is present on every screen.
export const COWBOY_WIDGET_ID = '6b178c34f0e572cea7dca25c';

let injected = false;
export function loadCowboy() {
  if (injected || document.querySelector('script[data-cowboy-loader]')) { injected = true; return; }
  injected = true;
  const s = document.createElement('script');
  s.src = 'https://widgets.leadconnectorhq.com/loader.js';
  s.setAttribute('data-resources-url', 'https://widgets.leadconnectorhq.com/chat-widget/loader.js');
  s.setAttribute('data-widget-id', COWBOY_WIDGET_ID);
  s.setAttribute('data-cowboy-loader', '1');
  document.body.appendChild(s);
}

// Best-effort open: the widget renders a <chat-widget> element; its prompt
// bubble lives in shadow DOM on some builds, light DOM on others. If we
// can't click it programmatically, the bubble itself is on screen.
export function openCowboy() {
  loadCowboy();
  const tryClick = () => {
    const el = document.querySelector('chat-widget');
    if (!el) return false;
    const root = el.shadowRoot || el;
    const btn = root.querySelector('button, [role="button"], .chat-widget-prompt, [class*="prompt"]');
    if (btn) { btn.click(); return true; }
    el.click?.();
    return false;
  };
  if (!tryClick()) {
    let tries = 0;
    const t = setInterval(() => { tries += 1; if (tryClick() || tries > 20) clearInterval(t); }, 500);
  }
}

export default function CowboyWidget() {
  useEffect(() => { loadCowboy(); }, []);
  return null;
}
