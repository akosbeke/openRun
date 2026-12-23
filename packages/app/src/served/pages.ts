// The server's own pages. scripts/checkBuild.ts looks for these paths in the other builds
export const SIGN_IN_PAGE = '/signin?next=/';

// In the language of the app
export const accountPage = (locale: string): string =>
  `/account?ui_locales=${encodeURIComponent(locale)}`;

// Not a page to come back to, as its training is gone
export const openSignIn = (): void => window.location.replace(SIGN_IN_PAGE);

export const reloadPage = (): void => window.location.reload();
