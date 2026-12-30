import '@testing-library/jest-dom/vitest';

// next-themes (used by the Chakra color-mode provider) and Chakra responsive
// hooks call matchMedia on mount. Always install a deterministic stub so tests
// default to the mobile/base breakpoint; tests that need a desktop viewport can
// temporarily override window.matchMedia.
if (typeof window !== 'undefined') {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;
}

// jsdom does not implement scrollIntoView; ResultsContainer calls it on mount.
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom does not implement scrollTo either (some Chakra transitions use it).
if (typeof window !== 'undefined' && !window.scrollTo) {
  window.scrollTo = () => {};
}