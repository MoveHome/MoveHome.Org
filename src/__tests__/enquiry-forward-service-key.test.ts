import { describe, expect, it } from 'vitest';
import { forwardRequestInit, RAIA_SERVICE_ORIGIN } from '@/lib/enquiry';

// estateaigents/raia#6023: the EstateAigents enquiry route requires an internal
// service credential. It must reach that origin and no other host.
describe('forwardRequestInit', () => {
  const EA = `${RAIA_SERVICE_ORIGIN}/api/raia/enquire`;

  it('attaches the service key for the EstateAigents enquiry route and refuses redirects', () => {
    const init = forwardRequestInit(EA, 'secret-123');
    expect(init.headers['X-RAIA-Service-Key']).toBe('secret-123');
    expect(init.redirect).toBe('error');
  });

  it('never sends the key to another agent endpoint', () => {
    for (const other of [
      'https://agency.example.com/api/raia/enquire',
      'https://app.estateaigents.com.evil.example/api/raia/enquire',
      'https://estateaigents.com/api/raia/enquire',
      'http://app.estateaigents.com/api/raia/enquire',
      'not a url'
    ]) {
      const init = forwardRequestInit(other, 'secret-123');
      expect(init.headers['X-RAIA-Service-Key'], other).toBeUndefined();
      expect(init.redirect, other).toBe('follow');
    }
  });

  it('trims a trailing newline from the env value', () => {
    expect(forwardRequestInit(EA, 'secret-123\n').headers['X-RAIA-Service-Key']).toBe('secret-123');
  });

  it('sends no header when the key is unset or blank', () => {
    expect(forwardRequestInit(EA, undefined).headers['X-RAIA-Service-Key']).toBeUndefined();
    expect(forwardRequestInit(EA, '  \n').headers['X-RAIA-Service-Key']).toBeUndefined();
  });

  it('keeps the existing content headers', () => {
    const init = forwardRequestInit(EA, 'k');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers['User-Agent']).toBe('movehome.org/0.1');
  });
});
