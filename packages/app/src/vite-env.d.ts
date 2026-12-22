declare const __APP_VERSION__: string;

// Set by the script in index.html
interface Window {
  openrunSplash?: {
    // Shows that the app couldn't start
    fail(): void;
    // Stops the timers and the error listener, and removes a message
    ready(): void;
    // Only in the iOS app: settles once its launch screen no longer covers the page
    shown?: Promise<unknown>;
  };
}
