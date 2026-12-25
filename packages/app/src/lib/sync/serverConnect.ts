import { registerPlugin } from '@capacitor/core';

// Whose key it is: the runner's server when left out
type KeyOf = { of?: 'server' | 'intervals' };

export type ServerConnectPlugin = {
  signIn(o: { url: string; callbackScheme: string }): Promise<{ url: string }>;
  getKey(o?: KeyOf): Promise<{ key?: string }>;
  setKey(o: { key: string } & KeyOf): Promise<void>;
  deleteKey(o?: KeyOf): Promise<void>;
};

// The keys live only in the Keychain. On the web every method rejects
export const ServerConnect = registerPlugin<ServerConnectPlugin>('ServerConnect');
