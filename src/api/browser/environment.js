/**
 * Detects whether the extension is running in Firefox.
 * @returns {Promise<boolean>} True if Firefox is detected; false otherwise, including when detection fails.
 */
export async function isFirefox() {
  try {
    // browser.runtime.getBrowserInfo is a Firefox-exclusive API.
    // @ts-ignore
    const info = await browser.runtime.getBrowserInfo();
    return info?.name === 'Firefox';
  } catch {
    return false;
  }
}
