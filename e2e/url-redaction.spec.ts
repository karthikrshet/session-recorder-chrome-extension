/**
 * Page addresses are evidence too: a password-reset or sign-in link visited
 * during a recording must not carry its token into the report.
 */
import { test, expect, dispatch, tabIdForUrl } from './support';

type StartRes = { ok: boolean; session?: { id: string } };
type Session = { initialUrl: string; tabs: Array<{ url: string }> };
type Event = { type: string; payload: { url?: string } };

test('redacts tokens in recorded page URLs', async ({ background, context }) => {
  const page = await context.newPage();
  await page.goto('/?token=start-secret');
  const tabId = await tabIdForUrl(background, 'http://localhost:5319');
  const started = await dispatch<StartRes>(background, { kind: 'session/start', tabId });
  expect(started.ok).toBe(true);
  const sessionId = started.session!.id;

  await page.goto('/?code=oauth-code&next=%2Fhome');
  await page.evaluate(() => history.pushState({}, '', '/reset?token=push-secret'));
  await page.evaluate(() => {
    location.hash = 'access_token=fragment-secret&expires_in=3600';
  });
  await page.waitForTimeout(500);
  await dispatch(background, { kind: 'session/stop' });

  const { events } = await dispatch<{ events: Event[] }>(background, {
    kind: 'events/get',
    sessionId,
  });
  const { session } = await dispatch<{ session: Session }>(background, {
    kind: 'session/get',
    sessionId,
  });
  const urls = [
    session.initialUrl,
    ...session.tabs.map((t) => t.url),
    ...events.filter((e) => e.type === 'nav' || e.type === 'spa-route').map((e) => e.payload.url!),
  ];

  expect(urls.some((u) => u.includes('code=«redacted»&next=%2Fhome'))).toBe(true);
  expect(urls.some((u) => u.includes('/reset?token=«redacted»'))).toBe(true);
  expect(urls.some((u) => u.includes('#access_token=«redacted»&expires_in=3600'))).toBe(true);
  expect(session.initialUrl).toContain('token=«redacted»');
  for (const secret of ['start-secret', 'oauth-code', 'push-secret', 'fragment-secret']) {
    expect(JSON.stringify({ session, events })).not.toContain(secret);
  }
});
