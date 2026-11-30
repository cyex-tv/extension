// Types for manifest.mjs, so TypeScript tests can check the manifest against src/permissions.ts.
export const OPTIONAL_HOSTS: string[];
export const OPTIONAL_PERMISSIONS: string[];
export function manifest(
  target: 'chrome' | 'firefox',
  version: string,
  flavour?: { beta?: boolean; api?: string },
): { permissions: string[]; host_permissions: string[]; optional_permissions: string[]; optional_host_permissions: string[] } & Record<string, unknown>;
