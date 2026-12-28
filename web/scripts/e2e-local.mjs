// Dev helper: drives the built site against the real local backend
// (wrangler pages dev on :8788, DIDIT_MODE=mock) through the sign-the-XDR
// route. Usage: node scripts/e2e-local.mjs <address> <secret> [chromiumExecutable] [Approve|Decline|Review] [expected state]
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { Keypair, TransactionBuilder } = require('@stellar/stellar-sdk');

const [ADDRESS, SECRET, EXE, DECISION = 'Review', EXPECT = 'under_review'] = process.argv.slice(2);
const BASE = process.env.BASE ?? 'http://127.0.0.1:8788';
const OUT = new URL('../.screenshots/', import.meta.url).pathname;
const kp = Keypair.fromSecret(SECRET);
let failed = 0;
const check = (c, what) => { if (!c) failed++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); };

const browser = await chromium.launch(EXE ? { executablePath: EXE } : {});
const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
page.on('pageerror', (e) => { failed++; console.log('pageerror', e.message); });

async function signIn(label) {
  await page.goto(BASE + '/');
  await page.getByTestId('manual-toggle').click();
  await page.fill('#address', ADDRESS);
  await page.locator('#address').press('Enter');
  await page.getByTestId('entitlement').waitFor();
  if (label === 'first') {
    const text = await page.getByTestId('entitlement').innerText();
    check(text.includes('1.2345678') && text.includes('USDC'), `entitlement shown: ${text.replace(/\s+/g, ' ')}`);
  }
  check(await page.getByTestId('get-challenge').isDisabled(), `[${label}] signing is gated by the privacy checkbox`);
  await page.getByTestId('consent').check();
  await page.getByTestId('get-challenge').click();
  await page.getByTestId('challenge-xdr').waitFor();
  const xdr = await page.getByTestId('challenge-xdr').inputValue();
  const passphrase = (await page.getByTestId('passphrase').innerText()).trim();
  const tx = TransactionBuilder.fromXDR(xdr, passphrase);
  check(tx.sequence === '0', `[${label}] challenge has sequence 0`);
  tx.sign(kp);
  await page.fill('#signed-xdr', tx.toXDR());
  await page.getByTestId('submit-signed').click();
  await page.getByTestId('result').waitFor();
  return (await page.getByTestId('result').getAttribute('class')) ?? '';
}

async function mockDecide(button) {
  check((await page.getByTestId('consent').count()) === 0, 'no second checkbox on the identity check card');
  await page.getByTestId('didit-link').click();
  await page.waitForURL(/\/mock-didit/);
  await page.screenshot({ path: `${OUT}e2e-mock-didit.png` });
  await page.getByRole('button', { name: button }).click();
  await page.waitForURL(/\/done/);
  check((await page.locator('body').innerText()).length > 50, `after ${button}: landed on /done`);
  const view = /decline/i.test(button) ? 'done-declined' : 'done-default';
  check((await page.getByTestId(view).count()) === 1, `after ${button}: /done shows ${view}`);
  const other = view === 'done-declined' ? 'done-default' : 'done-declined';
  check((await page.getByTestId(other).count()) === 0, `after ${button}: /done does not show ${other}`);
}

let cls = await signIn('first');
check(cls.includes('state-verification_required'), `first sign-in → verification_required (${cls})`);
await page.screenshot({ path: `${OUT}e2e-1-verification-required.png`, fullPage: true });
await mockDecide(DECISION);
cls = await signIn('second');
check(cls.includes(`state-${EXPECT}`), `after ${DECISION} → ${EXPECT} (${cls})`);
await page.screenshot({ path: `${OUT}e2e-2-${EXPECT}.png`, fullPage: true });
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all ok');
process.exit(failed ? 1 : 0);
