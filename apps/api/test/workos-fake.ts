import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';

interface Person { id: string; email: string; password?: string; verified: boolean; first?: string }

/** A stand-in for WorkOS's API: same addresses, answers and one-use codes, kept in memory. Records what it was asked. */
export class FakeWorkos {
  people = new Map<string, Person>();
  calls: { path: string; body: any; auth?: string }[] = [];
  /** Emails it "sent": the code or the link's token. */
  mail: { to: string; code?: string; token?: string }[] = [];
  down = false;
  /** Who a Google/Microsoft/Apple button signs in next (when opened in a browser). */
  next: { email: string; first?: string; verified?: boolean } = { email: 'social@example.com', first: 'Asha', verified: true };
  private codes = new Map<string, { id: string; challenge: string }>();
  private pendings = new Map<string, { id: string; code: string }>();
  private resets = new Map<string, string>();
  private server!: Server;
  url = '';

  async start(port = 0) {
    this.server = createServer(async (req, res) => {
      const u = new URL(req.url!, 'http://x');
      let raw = '';
      for await (const c of req) raw += c;
      const body = raw ? JSON.parse(raw) : {};
      const send = (status: number, data?: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
      if (req.method === 'GET' && u.pathname === '/user_management/authorize') {
        const q = u.searchParams;
        const code = this.allow(this.next.email, q.get('code_challenge')!, this.next.verified ?? true, this.next.first);
        res.writeHead(302, { location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}` });
        return res.end();
      }
      this.calls.push({ path: `${req.method} ${u.pathname}`, body, auth: req.headers.authorization });
      if (this.down) return send(500, { message: 'down' });
      const user = (p: Person) => ({ object: 'user', id: p.id, email: p.email, email_verified: p.verified, first_name: p.first ?? null, last_name: null, name: null, profile_picture_url: null, last_sign_in_at: null, locale: null, external_id: null, metadata: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      const signedIn = (p: Person) => {
        if (p.verified) return send(200, { user: user(p), access_token: 'a.b.c', refresh_token: 'r' });
        const pending = randomBytes(8).toString('hex');
        const code = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000));
        this.pendings.set(pending, { id: p.id, code });
        this.mail.push({ to: p.email, code });
        return send(403, { code: 'email_verification_required', message: 'Email ownership must be verified before authentication.', email: p.email, pending_authentication_token: pending });
      };
      const weak = (pw: string) => /password|12345/i.test(pw);
      const strength = () => send(400, { code: 'password_strength_error', message: 'Password does not meet strength requirements.', errors: [{ code: 'password_too_weak', message: 'x' }] });
      if (u.pathname === '/user_management/authenticate') {
        if (body.client_secret !== 'sk_test_fake' || body.client_id !== 'client_fake') return send(401, { message: 'Unauthorized' });
        if (body.grant_type === 'password') {
          const p = this.by(body.email);
          if (!p || !p.password || p.password !== body.password) return send(400, { code: 'invalid_credentials', message: 'Invalid credentials.' });
          return signedIn(p);
        }
        if (body.grant_type === 'authorization_code') {
          const c = this.codes.get(body.code);
          this.codes.delete(body.code);
          if (!c || createHash('sha256').update(body.code_verifier ?? '').digest('base64url') !== c.challenge) return send(400, { error: 'invalid_grant', error_description: 'The code has expired or is invalid.' });
          return signedIn(this.people.get(c.id)!);
        }
        const v = this.pendings.get(body.pending_authentication_token);
        if (!v || v.code !== body.code) return send(400, { code: 'email_verification_code_incorrect', message: 'Wrong code.' });
        this.pendings.delete(body.pending_authentication_token);
        this.people.get(v.id)!.verified = true;
        return signedIn(this.people.get(v.id)!);
      }
      if (req.method === 'POST' && u.pathname === '/user_management/users') {
        if (this.by(body.email)) return send(422, { message: 'Could not create user.', code: 'user_creation_error', errors: [{ code: 'email_not_available', message: 'x' }] });
        if (body.password && weak(body.password)) return strength();
        return send(201, user(this.add(body.email, body.password, false)));
      }
      if (req.method === 'DELETE') return this.people.delete(u.pathname.split('/').pop()!) ? send(204) : send(404, { message: 'Not found', code: 'entity_not_found' });
      if (u.pathname === '/user_management/password_reset') {
        const p = this.by(body.email);
        if (!p) return send(404, { message: 'User not found', code: 'entity_not_found' });
        const token = randomBytes(12).toString('hex');
        this.resets.set(token, p.id);
        this.mail.push({ to: p.email, token });
        return send(201, { object: 'password_reset', id: 'pr', user_id: p.id, email: p.email, password_reset_token: token, password_reset_url: 'x', expires_at: new Date().toISOString(), created_at: new Date().toISOString() });
      }
      if (u.pathname === '/user_management/password_reset/confirm') {
        const p = this.people.get(this.resets.get(body.token) ?? '');
        if (!p) return send(404, { message: 'Token not found', code: 'password_reset_token_not_found' });
        if (weak(body.new_password)) return strength();
        this.resets.delete(body.token);
        p.password = body.new_password;
        p.verified = true;
        return send(200, { user: user(p) });
      }
      return send(404, { message: 'no such address' });
    });
    await new Promise<void>((r) => this.server.listen(port, '127.0.0.1', () => r()));
    this.url = `http://127.0.0.1:${(this.server.address() as any).port}`;
    return this;
  }
  stop() {
    return new Promise((r) => this.server.close(r));
  }
  by(email: string) {
    return [...this.people.values()].find((p) => p.email === String(email).toLowerCase());
  }
  add(email: string, password: string | undefined, verified: boolean, first?: string): Person {
    const p = { id: `user_${randomBytes(8).toString('hex')}`, email: email.toLowerCase(), password, verified, first };
    this.people.set(p.id, p);
    return p;
  }
  /** What the provider's page does after the person says yes: a one-use code for this browser. */
  allow(email: string, challenge: string, verified = true, first?: string) {
    const p = this.by(email) ?? this.add(email, undefined, verified, first);
    if (verified) p.verified = true;
    const code = randomBytes(8).toString('hex');
    this.codes.set(code, { id: p.id, challenge });
    return code;
  }
  lastCode(to: string) {
    return this.mail.filter((m) => m.to === to && m.code).pop()?.code;
  }
  lastToken(to: string) {
    return this.mail.filter((m) => m.to === to && m.token).pop()?.token;
  }
}
