import { Page, Locator } from '@playwright/test';

export class ListingDetailPage {
  readonly page: Page;
  readonly enquiryBtn: Locator;
  readonly wishlistBtn: Locator;

  constructor(page: Page) {
    this.page = page;
    this.enquiryBtn = page.locator('button:visible').filter({ hasText: /Enquire|Send Enquiry|Request Callback|Request a Quote/i }).first();
    this.wishlistBtn = page.locator('button:visible').filter({ hasText: /Save|Wishlist/i }).first();
  }

  private isMobileViewport(): boolean {
    return (this.page.viewportSize()?.width ?? 1280) < 1024;
  }

  get mobileBookingBar(): Locator {
    return this.page.getByTestId('mobile-booking-bar');
  }

  get mobileBookingDrawer(): Locator {
    return this.page.getByTestId('mobile-booking-drawer');
  }

  get bookingScope(): Locator {
    return this.isMobileViewport()
      ? this.mobileBookingDrawer.getByTestId('booking-widget')
      : this.page.getByTestId('booking-widget').first();
  }

  get pickupBtn(): Locator {
    return this.bookingScope.getByRole('button', { name: /Pickup/i });
  }

  get dropoffBtn(): Locator {
    return this.bookingScope.getByRole('button', { name: /Drop-off/i });
  }

  get bookNowBtn(): Locator {
    return this.bookingScope.getByTestId('booking-submit-cta');
  }

  async goto(listingId: string) {
    await this.page.goto(`/listings/${listingId}`);
  }

  async openMobileBookingDrawerIfNeeded() {
    if (!this.isMobileViewport()) return;
    if (await this.mobileBookingDrawer.isVisible().catch(() => false)) return;

    await this.mobileBookingBar.waitFor({ state: 'visible' });
    await this.mobileBookingBar.getByRole('button', { name: /Check Dates & Reserve/i }).click();
    await this.mobileBookingDrawer.waitFor({ state: 'visible' });
  }

  async selectFutureDateRange(startDayOffset = 5, endDayOffset = 7) {
    if (!this.isMobileViewport()) {
      await this.page.evaluate(() => window.scrollTo(0, 0));
    }

    await this.openMobileBookingDrawerIfNeeded();
    await this.pickupBtn.waitFor({ state: 'visible' });
    await this.pickupBtn.click();

    const start = new Date();
    start.setDate(start.getDate() + startDayOffset);
    const end = new Date();
    end.setDate(end.getDate() + endDayOffset);

    const startDay = this.bookingScope
      .locator('[role="gridcell"] button:not([disabled])')
      .filter({ hasText: new RegExp(`^${start.getDate()}$`) })
      .first();
    if (!this.isMobileViewport()) {
      await startDay.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    } else {
      await startDay.scrollIntoViewIfNeeded();
    }
    await startDay.click();

    const endDay = this.bookingScope
      .locator('[role="gridcell"] button:not([disabled])')
      .filter({ hasText: new RegExp(`^${end.getDate()}$`) })
      .first();
    if (!(await endDay.isVisible().catch(() => false))) {
      await this.dropoffBtn.click();
    }
    if (!this.isMobileViewport()) {
      await endDay.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    } else {
      await endDay.scrollIntoViewIfNeeded();
    }
    await endDay.click();
  }

  async submitEnquiry(data: { name: string; phone: string; email: string; city: string; consent: boolean }) {
    await this.enquiryBtn.click();
    await this.page.getByPlaceholder('e.g. Rahul Sharma').fill(data.name);
    await this.page.getByPlaceholder('9876543210').fill(data.phone);
    await this.page.getByPlaceholder('rahul@example.com').fill(data.email);
    await this.page.getByPlaceholder(/Hyderabad, Secunderabad/i).fill(data.city);
    if (data.consent) {
      await this.page.locator('input[type="checkbox"]').check();
    }
    await this.page.getByRole('button', { name: /Submit Enquiry|Send Enquiry/i }).click();
  }
}
