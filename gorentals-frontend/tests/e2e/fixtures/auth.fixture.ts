import { test as base, BrowserContext, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const AUTH_DIR = path.resolve(__dirname, '../.auth');

export interface TestIds {
  renterId: string;
  ownerId: string;
  pendingOwnerId: string;
}

type CustomFixtures = {
  testIds: TestIds;
  renterContext: BrowserContext;
  renterPage: Page;
  ownerContext: BrowserContext;
  ownerPage: Page;
  pendingOwnerPage: Page;
};

export const test = base.extend<CustomFixtures>({
  testIds: async ({}, use) => {
    const raw = fs.readFileSync(path.join(AUTH_DIR, 'ids.json'), 'utf-8');
    await use(JSON.parse(raw) as TestIds);
  },
  renterContext: async ({ browser, contextOptions }, use) => {
    const ctx = await browser.newContext({
      ...contextOptions,
      storageState: path.join(AUTH_DIR, 'renter.json'),
    });
    await use(ctx);
    await ctx.close();
  },
  renterPage: async ({ renterContext }, use) => {
    const page = await renterContext.newPage();
    await use(page);
  },
  ownerContext: async ({ browser, contextOptions }, use) => {
    const ctx = await browser.newContext({
      ...contextOptions,
      storageState: path.join(AUTH_DIR, 'owner.json'),
    });
    await use(ctx);
    await ctx.close();
  },
  ownerPage: async ({ ownerContext }, use) => {
    const page = await ownerContext.newPage();
    await use(page);
  },
  pendingOwnerPage: async ({ browser, contextOptions }, use) => {
    const ctx = await browser.newContext({
      ...contextOptions,
      storageState: path.join(AUTH_DIR, 'owner-pending.json'),
    });
    const page = await ctx.newPage();
    await use(page);
    await ctx.close();
  },
});

export { expect } from '@playwright/test';
