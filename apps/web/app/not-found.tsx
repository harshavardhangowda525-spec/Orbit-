import { Btn, Ic } from '@/components/ui/Ui';
import { OpenPage, Title } from '@/components/ui/Open';

export default function NotFound() {
  return (
    <OpenPage foot={<Btn href="/">Go to the start</Btn>}>
      <div className="op-hero"><span className="op-done blue" aria-hidden><Ic n="search" size={36} /></span><Title center sub="The link may be old, or typed a little differently.">We could not find that page</Title></div>
    </OpenPage>
  );
}
