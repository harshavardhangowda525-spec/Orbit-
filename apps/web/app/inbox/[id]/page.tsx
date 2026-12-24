'use client';

import { useParams } from 'next/navigation';
import { InboxView } from '@/components/InboxView';
import { AppPage } from '@/components/ui/AppPage';
import { usePhone } from '@/lib/use-phone';
import { Thread } from '@/components/inbox/Thread';

/** One conversation: the whole screen on a phone, beside the list on a laptop. */
export default function Conversation() {
  const { id } = useParams<{ id: string }>();
  const phone = usePhone();
  return <AppPage active="inbox" noDock noAsk={phone}>{phone ? <Thread key={id} id={id} phone /> : <InboxView selected={id} />}</AppPage>;
}
