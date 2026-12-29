/**
 * Detects whether the extension is running in Firefox.
 * @returns {Promise<boolean>} True if Firefox is detected; false otherwise, including when detection fails.
 */
export async function isFirefox() {
  try {
    // browser.runtime.getBrowserInfo is a Firefox-exclusive API.
    const runtime = /** @type {{ getBrowserInfo(): Promise<{ name?: string }> }} */ (
      /** @type {unknown} */ (browser.runtime)
    );
    const info = await runtime.getBrowserInfo();
    return info?.name === 'Firefox';
  } catch {
    return false;
  }
}
