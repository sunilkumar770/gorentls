import { Page, Locator, expect } from '@playwright/test';

export class SearchPage {
  readonly page: Page;
  readonly keywordInput: Locator;
  readonly resultsGrid: Locator;
  readonly locationTrigger: Locator;
  readonly resetFiltersBtn: Locator;
  readonly listingCards: Locator;

  constructor(page: Page) {
    this.page = page;
    this.keywordInput = page.getByTestId('search-keyword-input');
    this.resultsGrid = page.getByTestId('search-results-grid');
    this.locationTrigger = page.getByRole('button', { name: /Hyderabad|Bengaluru|Goa|Choose Location/i }).first();
    this.resetFiltersBtn = page.getByRole('button', { name: /Reset Filters/i });
    this.listingCards = this.resultsGrid.locator('a[href^="/listings/"]');
  }

  async goto(query = '') {
    await this.page.goto(`/search${query ? `?${query}` : ''}`);
  }

  async searchKeyword(keyword: string) {
    const input = (await this.keywordInput.isVisible().catch(() => false))
      ? this.keywordInput
      : this.page.locator('input[placeholder*="Search"]:visible').first();
    await input.fill(keyword);
    await input.press('Enter');
  }

  async selectCity(cityName: string) {
    await this.locationTrigger.click();
    await this.page.getByRole('button', { name: new RegExp(cityName, 'i') }).first().click();
    await expect(this.page).toHaveURL(new RegExp(`city=${encodeURIComponent(cityName)}`, 'i'));
  }

  async selectCategory(label: string) {
    await this.page.getByRole('button', { name: new RegExp(label, 'i') }).first().click();
  }

  async selectDriveMode(mode: 'Self Drive' | 'With Driver') {
    await this.page.getByRole('button', { name: new RegExp(mode, 'i') }).first().click();
  }
}
