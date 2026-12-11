import { Page, Locator } from '@playwright/test';

export class AvailabilityPage {
  readonly page: Page;
  readonly manageFleetBtn: Locator;
  readonly blockDatesBtn: Locator;

  constructor(page: Page) {
    this.page = page;
    this.manageFleetBtn = page.getByRole('button', { name: /Manage Fleet|Fleet Units/i });
    this.blockDatesBtn = page.getByRole('button', { name: /Block Selected Dates|Block Dates/i });
  }

  async addFleetUnit(label: string, plate: string) {
    await this.manageFleetBtn.click();
    await this.page.getByPlaceholder('e.g. Swift Dzire #2').fill(label);
    await this.page.getByPlaceholder('e.g. TS07UA1002').fill(plate);
    await this.page.getByRole('button', { name: /Add Vehicle Unit|Add Unit|Save Unit/i }).click();
  }
}
