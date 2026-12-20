import { registerPlugin } from '@capacitor/core';

export type ServerConnectPlugin = {
  signIn(o: { url: string; callbackScheme: string }): Promise<{ url: string }>;
  getKey(): Promise<{ key?: string }>;
  setKey(o: { key: string }): Promise<void>;
  deleteKey(): Promise<void>;
};

// The device key lives only in the Keychain. On the web every method rejects
export const ServerConnect = registerPlugin<ServerConnectPlugin>('ServerConnect');
