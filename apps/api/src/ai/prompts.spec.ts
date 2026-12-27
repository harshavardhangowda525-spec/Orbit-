import { plainText } from './prompts';

describe('replies to customers', () => {
  it('drops Markdown that Instagram, Messenger and WhatsApp would show as symbols', () => {
    expect(plainText('We offer:\n\n- **Appointment** – 30 min.  \n* **Enquiry** – free\n## Hours\n10 - 7')).toBe('We offer:\n\n• Appointment – 30 min.\n• Enquiry – free\nHours\n10 - 7');
  });
  it('leaves ordinary text, links and UPI details alone', () => {
    for (const t of ['2 * 3 * 4', 'https://a.example/x_y-z?q=1#top', 'Call 080-123', 'ನಾಳೆ 10:00 AM']) expect(plainText(t)).toBe(t);
  });
});
