import React from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Mail, Phone } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export default function TalkToCowboy() {
  return (
    <div className="space-y-6 py-6">
      <div className="text-center">
        <div className="h-16 w-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
          <MessageCircle className="h-8 w-8 text-primary" />
        </div>
        <h1 className="mt-4 text-3xl font-heading font-bold">Talk to the Cowboy</h1>
        <p className="mt-2 text-lg text-muted-foreground">
          Questions about an order, a hay delivery, or the Stars Club? Send a message and we'll get back to you.
        </p>
      </div>

      <div className="space-y-3">
        <Button asChild size="lg" className="w-full h-16 text-lg">
          <Link to="/contact">
            <Mail className="h-6 w-6" /> Send a message
          </Link>
        </Button>
        <Button asChild size="lg" variant="outline" className="w-full h-16 text-lg">
          <Link to="/contact">
            <Phone className="h-6 w-6" /> Call the store
          </Link>
        </Button>
      </div>

      <Card className="p-4 text-sm text-muted-foreground">
        We answer messages in the order they come in, usually the same day during store hours.
      </Card>
    </div>
  );
}