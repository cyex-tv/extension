// The extension API as the content script uses it. After the extension was updated, `chrome.*` calls in
// tabs that were already open throw at once instead of rejecting; here they always reject, so one
// `.catch` is enough and the old copy goes quiet.
import { ext } from '../ext';

export const send = async (message: unknown): Promise<unknown> => ext().runtime.sendMessage(message);

export const local: ExtStorageArea = {
  get: async (keys) => ext().storage.local.get(keys),
  set: async (items) => ext().storage.local.set(items),
};
