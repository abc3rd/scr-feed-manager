import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Phone } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { loadCowboy, openCowboy } from '@/components/CowboyWidget';

// Real Cowboy chat: the same HighLevel Cowboy widget as
// sweetcypressranch.com (SCR location), text-first. Voice notes only if
// the visitor taps the mic inside the chat — nothing speaks on its own.
export default function TalkToCowboy() {
  useEffect(() => { loadCowboy(); }, []);
  return (
    <div className="space-y-6 py-6">
      <div className="text-center">
        <div className="h-16 w-16 mx-auto rounded-full bg-fuchsia-600/10 flex items-center justify-center">
          <MessageCircle className="h-8 w-8 text-fuchsia-600" />
        </div>
        <h1 className="mt-4 text-3xl font-heading font-bold">Talk to Cowboy</h1>
        <p className="mt-2 text-lg text-muted-foreground">
          Hi, thanks for visiting. How can I help you?
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          LaBelle Mon–Fri 8–6, Sat 8–4 · Fort Myers Mon–Fri 8–6, closed Sat
        </p>
      </div>
      <Button size="lg" className="w-full h-16 text-lg bg-fuchsia-600 hover:bg-fuchsia-700 text-white" onClick={openCowboy}>
        <MessageCircle className="h-6 w-6" /> Open Cowboy chat
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Cowboy also rides along at the bottom of every screen — tap his bubble anytime.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Button asChild size="lg" variant="outline" className="h-14">
          <a href="tel:+12397851232"><Phone className="h-5 w-5" /> Call store</a>
        </Button>
        <Button asChild size="lg" variant="outline" className="h-14">
          <Link to="/contact">Contact page</Link>
        </Button>
      </div>
      <Card className="p-4 text-sm text-muted-foreground">
        Type your question — order, hay delivery, Stars Club, either store. Voice is your choice inside the chat; Cowboy never talks first.
      </Card>
    </div>
  );
}
