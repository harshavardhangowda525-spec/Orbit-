/**
 * Orbit's Terms of Service: one version for the whole app (the consent screen, /terms and the API).
 * Bump TERMS_VERSION when the text changes in a way people must agree to again: everyone is asked once more.
 * DRAFT: to be reviewed by a lawyer; [bracketed] parts need the company's real details.
 */
export const TERMS_VERSION = '1.1';
export const TERMS_DATE = '2026-12-22';

export interface TermsSection {
  id: string;
  title: string;
  paras: string[];
}

export const TERMS_SECTIONS: TermsSection[] = [
  {
    id: "agree",
    title: "Who we are and this agreement",
    paras: [
      "Orbit is provided by [Company legal name], [registered address], India (“Orbit”, “we”). These Terms are an agreement between us and the business that signs up (“you”).",
      "By ticking “I agree” you confirm you are at least 18 and allowed to accept these Terms for your business. If you do not agree, do not use Orbit.",
    ],
  },
  {
    id: "account",
    title: "Your account",
    paras: [
      "Give accurate details and keep them up to date. Keep your password safe; you are responsible for what happens in your account, including what your staff do with access you give them.",
      "Tell us at once at [support email] if you think someone else is using your account.",
    ],
  },
  {
    id: "crew",
    title: "What Orbit and the Crew do",
    paras: [
      "Orbit’s Crew (Orbit, Aria, Vox, Nudge, Ledger, Spark, Muse, Khata) uses AI to reply to your customers, book appointments, send reminders, prepare invoices, prepare social media posts for you to approve and file bills for you, based on the information and rules you give it.",
      "AI can make mistakes. Messages, bookings, prices and invoices the Crew sends are sent in your business’s name and you are responsible for them. Check what the Crew shows you, keep your prices, hours and policies up to date, and use the approval settings for anything you want to see first. You can undo many actions within the time shown in the app.",
      "The Crew does not give legal, tax, medical or financial advice. GST and accounting figures are prepared for you to check; confirm them with your accountant before filing.",
    ],
  },
  {
    id: "plans",
    title: "Plans, payments and refunds",
    paras: [
      "Paid plans are billed in advance, monthly or yearly, through Razorpay, in Indian rupees plus GST. Plans renew automatically until you cancel. You can cancel any time; your plan stays active until the end of the period you paid for.",
      "Payments are not refundable for a period already started, except where the law requires a refund or we tell you otherwise in writing.",
      "If a renewal payment fails, you keep your plan for [7] days while we remind you, then the business moves to the Free plan. Your data is not deleted.",
      "We will give at least 30 days’ notice of a price increase. Each plan has allowances (for example conversations, calls and messages) shown on the Plans page; when an allowance runs out the Crew pauses that work until it resets or you upgrade.",
    ],
  },
  {
    id: "data",
    title: "Your customers and their data",
    paras: [
      "You decide which customer data goes into Orbit and why. Under India’s Digital Personal Data Protection Act, 2023 you act as the Data Fiduciary for your customers’ data and Orbit processes it on your behalf, only to provide Orbit to you. Our Privacy Policy explains how.",
      "To write replies, read photos and understand calls, Orbit sends the messages, photos and call audio involved to its AI providers: Groq and Anthropic (USA) and Sarvam AI (India). They are sent only to do that work for you. The Privacy page lists every company that handles your data.",
      "You confirm you have your customers’ permission to contact them by WhatsApp, SMS, email and phone, and that you will stop when they ask. Orbit adds opt-out handling, but you remain responsible for consent.",
      "Phone calls answered by Vox may be recorded and transcribed. You must tell callers this, for example in your greeting, which Orbit plays by default.",
    ],
  },
  {
    id: "rules",
    title: "Rules of use",
    paras: [
      "Do not use Orbit to send spam or bulk unsolicited messages; to sell or promote anything illegal; to harass, deceive or impersonate anyone; to break WhatsApp, Meta, Google or TRAI (DLT) rules; or to try to break, copy or overload Orbit.",
      "We may pause messages or suspend an account that breaks these rules or puts other businesses at risk, and will tell you why unless the law prevents it.",
    ],
  },
  {
    id: "third",
    title: "Other services you connect",
    paras: [
      "Orbit works with services run by others, such as WhatsApp, Instagram and Messenger (Meta), Google, Microsoft, Razorpay, Exotel, MSG91, Zoho and Sarvam. Their own terms apply when you connect them. We are not responsible for their outages, decisions (for example a blocked WhatsApp number) or changes they make.",
    ],
  },
  {
    id: "pilot",
    title: "Tasks on a cloud computer (Pilot)",
    paras: [
      "If your plan includes Pilot, Orbit can do web tasks for you on a private cloud computer that is wiped after each task. Pilot always asks you before it buys anything, signs in to an account, or sends anything outside Orbit. Payments are approved and completed by you on your own phone; Pilot never sees your UPI PIN, card number or bank passwords.",
      "Websites can change or refuse automated use. Check orders before approving them; the seller, not Orbit, is responsible for the goods and their delivery.",
    ],
  },
  {
    id: "content",
    title: "Your content and ours",
    paras: [
      "You own your business data and content. You let us use it only to run, secure and improve Orbit for you. We do not sell it and do not use it to train AI models for other businesses.",
      "Orbit, its software, designs and the Crew’s names and characters belong to us. You may not copy or resell them.",
    ],
  },
  {
    id: "retention",
    title: "Keeping and deleting your data",
    paras: [
      "You can export your data at any time. You can delete your account at any time from Account in the app. Your businesses, customers, messages and files are removed from Orbit straight away and cannot be brought back, so download a copy first, including any invoices and tax records you must keep. Payment records held by Razorpay, and anything the law requires us to keep, stay only for as long as required.",
    ],
  },
  {
    id: "availability",
    title: "Availability and changes to Orbit",
    paras: [
      "We work to keep Orbit running all the time but cannot promise it will never be interrupted. Features marked beta may change or stop. We may improve or change Orbit; if we remove something important on your paid plan we will tell you in advance.",
    ],
  },
  {
    id: "liability",
    title: "Limits of our responsibility",
    paras: [
      "Orbit is provided “as is”, to the extent the law allows. We are not liable for indirect losses such as lost profits, lost customers or lost data you could have exported.",
      "Our total liability to you for any claim is limited to the amount you paid Orbit in the 12 months before the claim. Nothing in these Terms limits liability that cannot be limited under Indian law.",
    ],
  },
  {
    id: "indemnity",
    title: "Your responsibility to us",
    paras: [
      "If someone makes a claim against us because of content you sent through Orbit, or because you broke these Terms or the law, you will cover our reasonable costs of dealing with it.",
    ],
  },
  {
    id: "end",
    title: "Ending this agreement",
    paras: [
      "You can stop using Orbit and close your account at any time from Settings. We may end the agreement with 30 days’ notice, or at once if you seriously break these Terms.",
    ],
  },
  {
    id: "law",
    title: "Law, disputes and grievances",
    paras: [
      "These Terms are governed by the laws of India. Courts in [Bengaluru, Karnataka] have jurisdiction.",
      "Grievance Officer: [name], [email], [address]. We will acknowledge complaints within 24 hours and resolve them within 15 days.",
    ],
  },
  {
    id: "changes",
    title: "Changes to these Terms",
    paras: [
      "We may update these Terms. For important changes we will show you what changed in the app and ask you to agree again before you continue. The version and date you agreed to are saved with your account.",
    ],
  },
];
