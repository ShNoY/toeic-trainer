/** A question or a shadowing script is on screen: don't reload or leave the page now. */
export const studying = () => /^#\/(practice|nonstop|item|shadow\?id)/.test(location.hash)
