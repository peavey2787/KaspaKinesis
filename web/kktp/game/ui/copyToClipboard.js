/**
 * copyToClipboard.js - Shared copy-to-clipboard utility
 *
 * Single Responsibility: Copy a string to the system clipboard using the
 * Clipboard API when available, with execCommand fallback for older browsers
 * and mobile. No UI or logging; callers handle feedback.
 */

/**
 * Copy text to the clipboard. Works in secure and non-secure contexts via fallback.
 * @param {string} text - Text to copy
 * @returns {Promise<void>} Resolves when copy succeeds; rejects on failure
 */
export async function copyTextToClipboard(text) {
  if (!text) {
    throw new Error("Nothing to copy");
  }

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return;
  }

  // Fallback for older browsers / mobile
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.cssText = "position: fixed; left: -9999px; top: -9999px;";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    if (!ok) throw new Error("execCommand('copy') returned false");
  } catch (err) {
    document.body.removeChild(textarea);
    throw err;
  }
}
