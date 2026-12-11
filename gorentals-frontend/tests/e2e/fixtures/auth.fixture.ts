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
  testIds: async ({}, provide) => {
    const raw = fs.readFileSync(path.join(AUTH_DIR, 'ids.json'), 'utf-8');
    await provide(JSON.parse(raw) as TestIds);
  },
  renterContext: async ({ browser, contextOptions }, provide) => {
    const ctx = await browser.newContext({
      ...contextOptions,
      storageState: path.join(AUTH_DIR, 'renter.json'),
    });
    await provide(ctx);
    await ctx.close();
  },
  renterPage: async ({ renterContext }, provide) => {
    const page = await renterContext.newPage();
    await provide(page);
  },
  ownerContext: async ({ browser, contextOptions }, provide) => {
    const ctx = await browser.newContext({
      ...contextOptions,
      storageState: path.join(AUTH_DIR, 'owner.json'),
    });
    await provide(ctx);
    await ctx.close();
  },
  ownerPage: async ({ ownerContext }, provide) => {
    const page = await ownerContext.newPage();
    await provide(page);
  },
  pendingOwnerPage: async ({ browser, contextOptions }, provide) => {
    const ctx = await browser.newContext({
      ...contextOptions,
      storageState: path.join(AUTH_DIR, 'owner-pending.json'),
    });
    const page = await ctx.newPage();
    await provide(page);
    await ctx.close();
  },
});

export { expect } from '@playwright/test';
