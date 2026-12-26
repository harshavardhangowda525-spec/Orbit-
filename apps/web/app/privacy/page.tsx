import '../agree/agree.css';
import Link from 'next/link';
import { List, Row, Sec } from '@/components/ui/Ui';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';
import { SupportContact } from '@/components/legal/SupportContact';

export const metadata = { title: 'Privacy and sub-processors · Orbit' };

/** Who processes data for Orbit. AI is described as "leading AI providers"; this list names them as sub-processors. */
const SUBPROCESSORS: [string, string, string][] = [
  ['Groq, Inc.', 'AI language models (customer replies, owner questions)', 'USA'],
  ['Anthropic, PBC', 'AI language models (premium plans, when enabled)', 'USA'],
  ['Sarvam AI', 'Speech recognition and voice (phone calls, voice notes)', 'India'],
  ['WorkOS', 'Sign-in: your email, name and password check, and sign-in emails', 'USA'],
  ['Neon', 'Database', 'Singapore'],
  ['Render', 'Application hosting', 'Region chosen at setup'],
  ['Meta Platforms', 'WhatsApp, Instagram and Messenger messages (when connected)', 'Global'],
  ['Google', 'Calendar, Gmail, Sheets, reviews and sign-in (when connected)', 'Global'],
  ['Microsoft', 'Outlook email and calendar (when connected)', 'Global'],
  ['Razorpay', 'Payments and plan subscriptions', 'India'],
  ['MSG91', 'SMS (when connected)', 'India'],
  ['Exotel', 'Phone calls (when connected)', 'India'],
  ['Apple', 'Sign in with Apple (when you use it)', 'Global'],
  ['Resend', 'Account emails (when enabled)', 'USA'],
];

export default function Privacy() {
  return (
    <OpenPage wide>
      <OpenTop back="/" />
      <Title>Privacy and sub-processors</Title>
      <div className="lt-text">
      <p>
        Orbit runs your business&apos;s customer conversations, bookings and follow-ups. Each business&apos;s data is kept separate from every
        other business&apos;s at the database level, and is used only to provide Orbit to that business.
      </p>
      <h2>AI in Orbit</h2>
      <p>
        Orbit and its Crew (Aria, Vox, Nudge, Ledger and Spark) use leading AI providers to understand and write messages. Orbit did not
        build its own foundation model. The providers are Groq, Anthropic and Sarvam AI. Customer messages, photos of bills and price lists, and
        call audio are sent to these providers only to produce a reply, and Orbit records how much AI each
        business uses so it can apply plan allowances.
      </p>
      </div>
      <Sec title="Sub-processors">
      <p className="u-small">Companies that process data on Orbit&apos;s behalf. Integrations marked &quot;when connected&quot; are used only if the business connects them.</p>
      <List>{SUBPROCESSORS.map(([n, p, l]) => <Row key={n} t={n} sub={p} end={<span className="u-note" style={{ flex: '0 1 auto', maxWidth: '34%', textAlign: 'right' }}>{l}</span>} />)}</List>
      </Sec>
      <div className="lt-text">
      <h2>Your choices</h2>
      <p>
        You can download your data or delete your account at any time: open the menu from your photo, then <Link href="/account">Account</Link>. Deleting
        removes your businesses, their customers and messages from Orbit straight away.
      </p>
      <SupportContact />
      </div>
    </OpenPage>
  );
}
