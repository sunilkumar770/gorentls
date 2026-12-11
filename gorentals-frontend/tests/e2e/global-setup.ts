import { chromium, FullConfig } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { ensureTestUser } from './fixtures/test-data.factory';

const AUTH_DIR = path.resolve(__dirname, '.auth');

async function saveStorageState(
  baseURL: string,
  email: string,
  password: string,
  outputPath: string
) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();

  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input#email').waitFor({ state: 'visible', timeout: 20_000 });
  await page
    .getByRole('button', { name: /accept|essential only/i })
    .first()
    .click({ timeout: 5_000 })
    .catch(() => {});
  await page.locator('input#email').fill(email);
  await page.locator('input#password').fill(password);
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]');
        return Boolean(el && el.value && el.value.length > 0);
      },
      { timeout: 10_000 }
    )
    .catch(() => {});
  await page.locator('button[type="submit"]').click();

  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
  await context.storageState({ path: outputPath });
  await browser.close();
}

function loadEnvLocal() {
  const envPath = path.resolve(__dirname, '../../.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

export default async function globalSetup(config: FullConfig) {
  if (process.env.PLAYWRIGHT_PROD_SMOKE === 'true') return;
  loadEnvLocal();
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.warn('[global-setup] SUPABASE_SERVICE_ROLE_KEY not set — skipping seed & auth state generation.');
    return;
  }

  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const baseURL = config.projects[0]?.use?.baseURL || 'http://localhost:3000';

  const renterEmail = process.env.E2E_RENTER_EMAIL || 'e2e.renter@gorentls.test';
  const renterPassword = process.env.E2E_RENTER_PASSWORD || 'GoRentls#E2E2026!';
  const ownerEmail = process.env.E2E_OWNER_EMAIL || 'e2e.owner@gorentls.test';
  const ownerPassword = process.env.E2E_OWNER_PASSWORD || 'GoRentls#E2E2026!';
  const pendingOwnerEmail = process.env.E2E_PENDING_OWNER_EMAIL || 'e2e.owner.pending@gorentls.test';
  const pendingOwnerPassword = process.env.E2E_PENDING_OWNER_PASSWORD || 'GoRentls#E2E2026!';

  const [renterId, ownerId, pendingOwnerId] = await Promise.all([
    ensureTestUser({ email: renterEmail, password: renterPassword, role: 'RENTER', fullName: 'E2E Renter' }),
    ensureTestUser({ email: ownerEmail, password: ownerPassword, role: 'OWNER', fullName: 'E2E Verified Owner', kycApproved: true }),
    ensureTestUser({ email: pendingOwnerEmail, password: pendingOwnerPassword, role: 'OWNER', fullName: 'E2E Pending Owner', kycApproved: false }),
  ]);

  fs.writeFileSync(
    path.join(AUTH_DIR, 'ids.json'),
    JSON.stringify({ renterId, ownerId, pendingOwnerId }, null, 2)
  );

  await saveStorageState(baseURL, renterEmail, renterPassword, path.join(AUTH_DIR, 'renter.json'));
  await saveStorageState(baseURL, ownerEmail, ownerPassword, path.join(AUTH_DIR, 'owner.json'));
  await saveStorageState(baseURL, pendingOwnerEmail, pendingOwnerPassword, path.join(AUTH_DIR, 'owner-pending.json'));
}
