import { ServerConnect } from '../sync/serverConnect';
import type { ServerConnectPlugin } from '../sync/serverConnect';
import type { Access } from './client';

type Keychain = Pick<ServerConnectPlugin, 'getKey' | 'setKey' | 'deleteKey'>;
export type AccessStore = {
  read(): Promise<Access | undefined>;
  save(access: Access): Promise<void>;
  delete(): Promise<void>;
};

const of = 'intervals';

function parsed(stored: string): Access | undefined {
  try {
    const { kind, value } = JSON.parse(stored) as Partial<Access>;
    return (kind === 'token' || kind === 'key') && typeof value === 'string'
      ? { kind, value }
      : undefined;
  } catch {
    // Its message would hold the access
    return undefined;
  }
}

// The access to intervals.icu, only in the Keychain of this phone
export const accessStore = (keychain: Keychain = ServerConnect): AccessStore => ({
  async read() {
    const { key } = await keychain.getKey({ of });
    return key === undefined ? undefined : parsed(key);
  },
  save: (access) => keychain.setKey({ key: JSON.stringify(access), of }),
  delete: () => keychain.deleteKey({ of }),
});
