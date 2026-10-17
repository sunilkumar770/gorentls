// gorentals-frontend/__tests__/remediation/r3-form-resilience.test.tsx
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Tier 1: R3 Form Progression & Silent Failure Remediation', () => {
  const frontendSrcDir = path.resolve(__dirname, '../../src');

  it('R3-1: should verify desktop checkout renders an authoritative submission CTA inside invoice summary', () => {
    const checkoutPagePath = path.join(frontendSrcDir, 'app/checkout/page.tsx');
    const content = fs.readFileSync(checkoutPagePath, 'utf-8');

    // Extract the desktop invoice summary column (lg:col-span-5)
    const desktopSummaryMatch = content.match(/<div className="[^"]*lg:col-span-5[^"]*"[\s\S]*?WhatsApp Support Entry Point/);
    expect(desktopSummaryMatch, 'Must find desktop invoice summary container in checkout page').not.toBeNull();

    if (desktopSummaryMatch) {
      const summaryContent = desktopSummaryMatch[0];
      // Must contain a submission button calling handleBookingSubmit on desktop
      expect(summaryContent, 'Desktop summary must contain a submit button calling handleBookingSubmit').toMatch(/onClick=\{handleBookingSubmit\}|<button[^>]*handleBookingSubmit/);
    }
  });

  it('R3-2: should verify mobile checkout bottom bar is hidden on desktop viewports via lg:hidden', () => {
    const checkoutPagePath = path.join(frontendSrcDir, 'app/checkout/page.tsx');
    const content = fs.readFileSync(checkoutPagePath, 'utf-8');

    // Locate the fixed bottom bar
    const bottomBarMatch = content.match(/<div\s+className="([^"]*fixed\s+bottom-0[^"]*pb-safe[^"]*)"/);
    expect(bottomBarMatch, 'Must find fixed bottom checkout bar').not.toBeNull();

    if (bottomBarMatch) {
      const bottomBarClasses = bottomBarMatch[1];
      expect(bottomBarClasses, 'Mobile bottom bar must have lg:hidden to avoid colliding with desktop CTA').toContain('lg:hidden');
    }
  });

  it('R3-3: should verify /book page booking button handles zero days with interactive toast error instead of pointer-events-none', () => {
    const bookPagePath = path.join(frontendSrcDir, 'app/book/page.tsx');
    const content = fs.readFileSync(bookPagePath, 'utf-8');

    // Inspect CTA buttons on /book
    // Must NOT have pointer-events-none disabling clicks when days === 0
    expect(content, 'Booking CTA must not use pointer-events-none to silently freeze on zero days').not.toMatch(/days\s*===\s*0\s*\?\s*['"][^'"]*pointer-events-none/);
    
    // Should provide guidance on zero days
    expect(content, 'Should include click validation or toast on zero days').toMatch(/toast\.error|toast\.custom|alert/);
  });

  it('R3-4: should verify item detail page /listings/[id] notifies user via error toast when booking without selecting dates', () => {
    const listingDetailPath = path.join(frontendSrcDir, 'app/(public)/listings/[id]/ListingDetailClient.tsx');
    const content = fs.readFileSync(listingDetailPath, 'utf-8');

    // Find date validation inside booking click handler
    const dateCheckMatch = content.match(/if\s*\(!selectedRange\?\.from\s*\|\|\s*!selectedRange\?\.to\)\s*\{([\s\S]*?)\}/);
    expect(dateCheckMatch, 'Must find missing dates validation check in ListingDetailClient').not.toBeNull();

    if (dateCheckMatch) {
      const checkBlock = dateCheckMatch[1];
      expect(checkBlock, 'Missing dates check must fire toast.error notification').toContain('toast.error');
    }
  });

  it('R3-5: should verify KYC Review step submit button is not hard-disabled without guidance', () => {
    const kycReviewPath = path.join(frontendSrcDir, 'app/(dashboard)/dashboard/kyc/review/page.tsx');
    const content = fs.readFileSync(kycReviewPath, 'utf-8');

    // Locate the submit button disabled attribute
    const disabledAttrMatch = content.match(/disabled=\{([^}]+)\}/g);
    expect(disabledAttrMatch, 'Must find disabled attributes in review page').not.toBeNull();

    // Submit button should NOT be hard-disabled purely by missing consent, preventing user feedback
    expect(content, 'Submit button should not be hard-disabled without guidance by !finalConsentAccepted').not.toMatch(/disabled=\{submitting\s*\|\|\s*!finalConsentAccepted/);
  });

  it('R3-6: should verify owner listing edit form calls smooth scroll on validation failure', () => {
    const editListingPath = path.join(frontendSrcDir, 'app/(dashboard)/owner/listings/[id]/edit/page.tsx');
    const content = fs.readFileSync(editListingPath, 'utf-8');

    // Form submission validation
    expect(content, 'Edit listing form must use scrollIntoView or scrollToField on validation errors').toMatch(/scrollIntoView|scrollToField/);
  });

  it('R3-7: should verify dispute submission form prevents silent return and replaces native alert with toast', () => {
    const disputePagePath = path.join(frontendSrcDir, 'app/(protected)/my-rentals/[id]/dispute/page.tsx');
    const content = fs.readFileSync(disputePagePath, 'utf-8');

    // In handleSubmitDispute
    const submitHandlerMatch = content.match(/handleSubmitDispute\s*=\s*async\s*\([^)]*\)\s*=>\s*\{([\s\S]*?)\};/);
    expect(submitHandlerMatch, 'Must find handleSubmitDispute in dispute page').not.toBeNull();

    if (submitHandlerMatch) {
      const handlerBody = submitHandlerMatch[1];
      // Must NOT silently return on empty description
      expect(handlerBody, 'Must not return silently on empty description without feedback').not.toMatch(/if\s*\(!description\.trim\(\)\)\s*return;/);
      // Must not use browser native alert(...)
      expect(handlerBody, 'Must use toast.error rather than native alert()').not.toContain('alert(');
      expect(handlerBody, 'Must use toast.error').toContain('toast.error');
    }
  });

  it('R3-8: should verify contact form does not silently return when fields are missing or Turnstile pending', () => {
    const contactFormPath = path.join(frontendSrcDir, 'app/(public)/contact/ContactForm.tsx');
    const content = fs.readFileSync(contactFormPath, 'utf-8');

    // In handleSubmit
    const submitHandlerMatch = content.match(/handleSubmit\s*=\s*async\s*\([^)]*\)\s*=>\s*\{([\s\S]*?)\n\s*\};/);
    expect(submitHandlerMatch, 'Must find handleSubmit in ContactForm').not.toBeNull();

    if (submitHandlerMatch) {
      const handlerBody = submitHandlerMatch[1];
      // Must not have silent return without status or toast
      expect(handlerBody, 'Must not have silent return on missing input fields').not.toMatch(/if\s*\(!name\s*\|\|\s*!email\s*\|\|\s*!message\)\s*return;/);
    }
  });
});
