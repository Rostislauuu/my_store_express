// Only same-origin paths: "/cart" is fine; "//evil.com", "/\evil.com", "https://evil.com"
// and "/<tab>/evil.com" (browsers drop tabs and line breaks from URLs) all fall back to "/".
// The browser's own URL parser decides, so no spelling it accepts can slip past a string check.
export const safeRedirect = (target: string | null | undefined) => {
  if (!target || !target.startsWith("/")) return "/";
  try {
    const url = new URL(target, window.location.origin);
    if (url.origin !== window.location.origin) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
};
