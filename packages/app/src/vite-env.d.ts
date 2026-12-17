declare const __APP_VERSION__: string;

// Set by the script in index.html
interface Window {
  openrunSplash?: {
    // Shows "openRun could not start."
    fail(): void;
    // Stops the timers and the error listener, and removes a message
    ready(): void;
  };
}
