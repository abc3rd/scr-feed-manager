import React, { useState } from 'react';
import { Bell, Send } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useToast } from '@/components/ui/use-toast';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

export default function HayAlert() {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast({ title: 'Add a title and message', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await base44.entities.Announcement.create({
        title: title.trim(),
        message: message.trim(),
        description: details.trim() || undefined,
        type: 'alert',
        is_active: true,
      });
      toast({ title: 'Hay alert posted', description: 'Customers will see it in News.' });
      setTitle(''); setMessage(''); setDetails('');
    } catch (err) {
      toast({ title: 'Could not post alert', description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pb-4">
      <div className="flex items-center gap-2">
        <Bell className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-heading font-bold">Hay Alert</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Post a hay arrival or stock alert. It shows up in every customer's News feed right away.
      </p>

      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ha-title">Title</Label>
            <Input id="ha-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Fresh hay just landed" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ha-msg">Message</Label>
            <Input id="ha-msg" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Coastal Bermuda, 3-string bales, $14 each" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ha-det">Details (optional)</Label>
            <Textarea id="ha-det" value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Load #, lot, how long it will last…" />
          </div>
          <Button type="submit" className="w-full h-12 text-base" disabled={saving}>
            <Send className="h-5 w-5" /> {saving ? 'Posting…' : 'Post alert'}
          </Button>
        </form>
      </Card>
    </div>
  );
}