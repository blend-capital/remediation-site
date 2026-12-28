// Dev helper: walks the UI states of a mock build in headless Chromium and
// writes screenshots to .screenshots/. Usage:
//   VITE_API_MOCK=1 npx vite build --outDir .mock-dist
//   npx vite preview --outDir .mock-dist --port 4173 &
//   node scripts/shots.mjs [baseUrl] [chromiumExecutable]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173';
const EXE = process.argv[3];
const OUT = new URL('../.screenshots/', import.meta.url).pathname;
const ADDRESS = 'G' + 'A'.repeat(55);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch(EXE ? { executablePath: EXE } : {});
const problems = [];
const external = new Set();
const check = (cond, what) => {
  if (!cond) problems.push(what);
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
};

for (const [name, viewport] of [
  ['desktop', { width: 1100, height: 900 }],
  ['mobile', { width: 390, height: 844 }],
]) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  console.error [${name}]: ${m.text()}`);
  });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== BASE && u.protocol.startsWith('http')) external.add(`${u.origin} (${r.resourceType()})`);
  });
  const shot = (label) => page.screenshot({ path: `${OUT}${name}-${label}.png`, fullPage: true });
  const noOverflow = async (label) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 0, `[${name}] ${label}: no horizontal overflow (${over}px)`);
  };

  // Home
  await page.goto(BASE + '/');
  await page.getByTestId('connect').waitFor();
  await shot('01-home');
  await noOverflow('home');

  // Wallet kit initialises and opens its picker without throwing
  await page.getByTestId('connect').click();
  await page.waitForTimeout(2500);
  await shot('02-wallet-modal');
  const listed = async (label) => (await page.getByText(label, { exact: true }).count()) > 0;
  check((await listed('Freighter')) && (await listed('xBull')) && (await listed('Ledger')), `[${name}] wallet picker lists wallets`);
  console.log(`  [${name}] WalletConnect listed: ${await listed('Wallet Connect') || await listed('WalletConnect')}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.getByTestId('connect').isDisabled()) {
    // no Escape handling in the kit: close with its button
    await page.mouse.click(viewport.width / 2, 5);
    await page.waitForTimeout(500);
  }
  check(await page.getByTestId('connect').isEnabled(), `[${name}] closing the picker returns to the idle state`);
  check((await page.getByTestId('failure').count()) === 0, `[${name}] closing the picker shows no error`);

  // Direct route helper
  const manual = async (query, address = ADDRESS) => {
    await page.goto(`${BASE}/${query}`);
    await page.getByTestId('manual-toggle').click();
    await page.locator('#address').fill(address);
    await page.getByRole('button', { name: 'Look up address' }).click();
  };
  const toChallenge = async (query) => {
    await manual(query);
    await page.getByTestId('entitlement').waitFor();
    await page.getByTestId('consent').check();
    await page.getByTestId('get-challenge').click();
    await page.getByTestId('challenge-xdr').waitFor();
  };

  // Invalid address, typed
  await manual('', 'not-an-address');
  await page.getByTestId('failure').waitFor();
  await shot('03-invalid-address');

  // Not payable
  await manual('?payable=0');
  await page.getByTestId('not-payable').waitFor();
  await shot('04-not-payable');
  await noOverflow('not payable');

  // Entitlement + challenge panel
  await toChallenge('');
  const amounts = await page.getByTestId('entitlement').innerText();
  check(amounts.includes('1,234.5678901') && amounts.includes('USDC'), `[${name}] amounts formatted: ${amounts.replace(/\n/g, ' ')}`);
  await page.getByTestId('copy-xdr').click();
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check(clip === (await page.getByTestId('challenge-xdr').inputValue()), `[${name}] copy button copies the XDR`);
  await shot('05-challenge');
  await noOverflow('challenge');

  // Each verify state
  for (const state of ['verification_required', 'under_review', 'cleared', 'needs_review']) {
    await toChallenge(`?state=${state}`);
    await page.getByTestId('signed-xdr').fill('AAAAsigned' + 'A'.repeat(300));
    await page.getByTestId('submit-signed').click();
    await page.getByTestId('result').waitFor();
    const text = await page.getByTestId('result').innerText();
    const expected = {
      verification_required: 'Continue to the identity check',
      under_review: 'Under review',
      cleared: 'on the list for the next payout round',
      needs_review: 'was declined',
    }[state];
    check(text.includes(expected), `[${name}] state ${state} shown`);
    if (state === 'verification_required') {
      const href = await page.getByTestId('didit-link').getAttribute('href');
      check(href === `${BASE}/mock-didit?session=mock-1`, `[${name}] didit link: ${href}`);
    }
    await shot(`06-state-${state}`);
    await noOverflow(`state ${state}`);
  }

  // Retry after a decline: same card, red title
  await toChallenge('?declined=1');
  await page.getByTestId('signed-xdr').fill('AAAAsigned' + 'A'.repeat(300));
  await page.getByTestId('submit-signed').click();
  await page.getByTestId('result').waitFor();
  check((await page.getByTestId('result').innerText()).includes('Declined: Try again'), `[${name}] retry after a decline shown`);
  check((await page.getByTestId('didit-link').count()) === 1, `[${name}] retry keeps the continue button`);
  await shot('06-state-declined-retry');

  // Each verify error
  for (const error of ['invalid_challenge', 'expired', 'bad_signature', 'didit_unavailable', 'not_payable']) {
    await toChallenge(`?error=${error}`);
    await page.getByTestId('signed-xdr').fill('AAAAsigned');
    await page.getByTestId('submit-signed').click();
    await page.getByTestId(error === 'not_payable' ? 'not-payable' : 'failure').waitFor();
    await shot(`07-error-${error}`);
    if (error === 'expired') {
      await page.getByTestId('new-challenge').click();
      await page.waitForTimeout(600);
      check((await page.getByTestId('failure').count()) === 0 && (await page.getByTestId('signed-xdr').inputValue()) === '', `[${name}] expired: new challenge clears the error`);
    }
  }

  // Challenge errors
  for (const error of ['invalid_address', 'not_payable']) {
    await manual(`?challenge_error=${error}`);
    await page.getByTestId('entitlement').waitFor();
    await page.getByTestId('consent').check();
    await page.getByTestId('get-challenge').click();
    await page.getByTestId(error === 'not_payable' ? 'not-payable' : 'failure').waitFor();
    await shot(`08-challenge-error-${error}`);
  }

  // Done page, loaded directly
  const res = await page.goto(BASE + '/done');
  check(res.status() === 200, `[${name}] /done loads directly (${res.status()})`);
  await page.getByRole('heading', { name: 'Verification submitted' }).waitFor();
  await shot('09-done');
  await noOverflow('done');

  const storage = await page.evaluate(() => ({ cookies: document.cookie, keys: Object.keys(localStorage) }));
  console.log(`  [${name}] cookies: "${storage.cookies}", localStorage keys: ${JSON.stringify(storage.keys)}`);
  await context.close();
}

await browser.close();
console.log('\nExternal requests seen:', [...external].sort());
if (problems.length) {
  console.log('\nPROBLEMS:\n' + problems.join('\n'));
  process.exit(1);
}
console.log('\nAll checks passed.');
