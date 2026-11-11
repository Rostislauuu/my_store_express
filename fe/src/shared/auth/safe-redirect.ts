// Only same-origin paths: "/cart" is fine, "//evil.com", "/\evil.com" and
// "https://evil.com" all fall back to "/".
export const safeRedirect = (target: string | null | undefined) => {
  if (!target || !target.startsWith("/")) return "/";
  if (target.startsWith("//") || target.startsWith("/\\")) return "/";
  return target;
};
