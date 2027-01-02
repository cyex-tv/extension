// The few extension APIs this code uses, typed by hand so there's no extra dependency. Chrome
// calls it `chrome`, Firefox `browser`; `src/ext.ts` picks one. Both return promises in MV3.

interface ExtStorageArea {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove?(keys: string | string[]): Promise<void>;
}

interface ExtStorageChange {
  oldValue?: unknown;
  newValue?: unknown;
}

interface ExtMessageSender {
  url?: string;
  tab?: { id?: number; url?: string; windowId?: number };
  id?: string;
}

interface ExtPermissions {
  permissions?: string[];
  origins?: string[];
  /** Firefox 140+ only: data categories from the manifest's optional data_collection_permissions. */
  data_collection?: string[];
}

interface ExtApi {
  runtime: {
    id: string;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: {
      addListener(
        cb: (message: unknown, sender: ExtMessageSender, reply: (answer: unknown) => void) => boolean | void,
      ): void;
    };
    getURL(path: string): string;
    getManifest(): { version: string };
    onInstalled: { addListener(cb: (details: { reason: string; previousVersion?: string }) => void): void };
  };
  tabs: {
    /** With `activeTab`, the current tab's `url` is visible once the user opened the popup. */
    query(info: { active: boolean; currentWindow: boolean }): Promise<{ id?: number; url?: string }[]>;
    /** Needs no permission for the extension's own pages. */
    create(props: { url: string }): Promise<unknown>;
    /** To the content scripts in a tab; needs no permission. */
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
    /** The tab an extension page runs in (the welcome page closes itself with it). */
    getCurrent?(): Promise<{ id?: number } | undefined>;
    /** Needs no permission. */
    remove?(tabId: number): Promise<void>;
    /** Switching to one of our tabs needs no permission. */
    update?(tabId: number, props: { active?: boolean }): Promise<unknown>;
  };
  windows?: { update(windowId: number, props: { focused?: boolean }): Promise<unknown> };
  /** Optional permissions (manifest `optional_permissions` / `optional_host_permissions`). */
  permissions?: {
    /** Must be called straight from a click or key press on an extension page (no await before it). */
    request(p: ExtPermissions): Promise<boolean>;
    contains(p: ExtPermissions): Promise<boolean>;
    remove(p: ExtPermissions): Promise<boolean>;
  };
  /** Only there once the optional `notifications` permission is granted. */
  notifications?: {
    create(id: string, options: { type: 'basic'; iconUrl: string; title: string; message: string }): Promise<string>;
    clear(id: string): Promise<boolean>;
    onClicked: { addListener(cb: (id: string) => void): void };
  };
  commands: { onCommand: { addListener(cb: (command: string) => void): void } };
  storage: {
    sync: ExtStorageArea;
    local: ExtStorageArea;
    onChanged: { addListener(cb: (changes: Record<string, ExtStorageChange>, area: string) => void): void };
  };
}

declare const chrome: ExtApi | undefined;
declare const browser: ExtApi | undefined;
