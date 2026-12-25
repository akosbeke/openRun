declare const __APP_VERSION__: string;
// True only in the browser demo, so no other build has its code
declare const __DEMO__: boolean;
// True only in the web view that a server serves to a signed-in runner, so no other build has its code
declare const __SERVED__: boolean;
// True only in a developer's own build, which can use their personal intervals.icu key
declare const __INTERVALS_KEY__: boolean;
// The commit of a hosted build, or 'local'
declare const __BUILD_ID__: string;

// Set by the script in index.html
interface Window {
  plansaysSplash?: {
    // Shows that the app couldn't start
    fail(): void;
    // Stops the timers and the error listener, and removes a message
    ready(): void;
    // Only in the iOS app: settles once its launch screen no longer covers the page
    shown?: Promise<unknown>;
  };
  // Set by the iOS app before the page loads. languages: those of the phone, the most wanted first;
  // chosen: the language chosen in Settings, as of this launch
  plansaysPhone?: { languages: readonly string[]; chosen?: string };
}
