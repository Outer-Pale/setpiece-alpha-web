// The alpha's content policy (AN-04, OP-427). `vite preview` sends it, and the
// session helper's header must equal it (T2-06 tests that). Scripts are
// same-origin only. style-src allows inline styles because Radix adds a
// <style> element when a menu or dialog opens: research/R3-shell-and-kit.md.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
