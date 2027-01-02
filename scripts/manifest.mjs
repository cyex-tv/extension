// The Manifest V3 for each browser. Chrome runs the background as a service worker; Firefox
// as an event page (`background.scripts`) and needs its add-on ID. Everything else is shared.

const HOSTS = ['https://api.cyex.tv/*', 'https://7tv.io/*', 'https://api.betterttv.net/*', 'https://api.frankerfacez.com/*', 'https://api.cyex.app/badges/v1/*'];
const SITES = ['https://www.twitch.tv/*', 'https://kick.com/*'];
/**
 * Asked for only when the user switches the feature on (src/permissions.ts keeps the same list):
 * chat history (recent-messages.zneix.eu, and logs.cyex.app for its gaps), link previews (cyex's
 * resolver embed.cyex.app, Chatterino's braize.pajlada.com), translation (translate.googleapis.com).
 */
export const OPTIONAL_HOSTS = [
  'https://recent-messages.zneix.eu/*',
  'https://logs.cyex.app/*',
  'https://embed.cyex.app/*',
  'https://braize.pajlada.com/*',
  'https://translate.googleapis.com/*',
  // The user card's lookups (api.ivr.fi, roles.tv) and the extra badge sets (FFZ:AP, Chatsen,
  // DankChat, Chatterino Homies), each asked for on its own switch.
  'https://api.ivr.fi/*',
  'https://roles.tv/*',
  'https://api.ffzap.com/*',
  'https://raw.githubusercontent.com/*',
  'https://flxrs.com/*',
  'https://chatterinohomies.com/*',
  'https://itzalex.github.io/*',
  'https://satorino.satos.cc/*',
];
/**
 * Firefox's data declaration (owner decision 2026/12/11). Required: browsing activity, because
 * loading a channel's emotes tells api.cyex.tv, 7TV, BTTV and FFZ which channel is open. Optional:
 * website content, asked for with the switch of a feature that sends what's on the page elsewhere
 * (link previews, Translate, the user card's lookups). Optional too: authentication info and
 * website activity, asked for on "Sync favorites" (a sign-in, and the emotes you save, go to your
 * cyex.tv account). src/permissions.ts asks for them.
 */
export const DATA_COLLECTION = { required: ['browsingActivity'], optional: ['websiteContent', 'authenticationInfo', 'websiteActivity'] };
/** Desktop notifications (mentions, a followed channel going live, the bell), asked for on the switch. */
export const OPTIONAL_PERMISSIONS = ['notifications'];

/**
 * @param {'chrome' | 'firefox'} target
 * @param {string} version
 * @param {{ beta?: boolean, api?: string }} [flavour] beta: the nightly ("cyex.tv beta", its own ID so it
 *   installs next to the store build); api: a local beta's API origin, added to the host permissions.
 */
export function manifest(target, version, { beta = false, api = '' } = {}) {
  const name = beta ? (api ? 'cyex.tv beta (local)' : 'cyex.tv beta') : 'cyex.tv';
  const hosts = api ? [...HOSTS, `${new URL(api).protocol}//${new URL(api).hostname}/*`] : HOSTS;
  const base = {
    manifest_version: 3,
    name,
    short_name: name,
    description: `${beta ? 'Nightly beta. ' : ''}Emotes, badges and name paints from cyex.tv, 7TV, BTTV and FFZ in Twitch and Kick chat.`,
    version,
    // activeTab: the popup reads the open tab's address (to switch a channel off) after a click.
    permissions: ['storage', 'activeTab'],
    host_permissions: hosts,
    // Nothing here is asked for at install; see OPTIONAL_HOSTS.
    optional_permissions: OPTIONAL_PERMISSIONS,
    optional_host_permissions: OPTIONAL_HOSTS,
    content_scripts: [
      { matches: ['https://cyex.tv/*'], js: ['dashboard.js'], run_at: 'document_start' },
      // Isolated styling only, including creator tools and embedded Twitch panels.
      { matches: ['https://*.twitch.tv/*'], js: ['appearance.js'], run_at: 'document_end', all_frames: true },
      // Reads the sites' React props (sender and channel IDs) into data attributes; see src/main.
      { matches: SITES, js: ['main.js'], run_at: 'document_idle', world: 'MAIN' },
      { matches: SITES, js: ['content.js'], run_at: 'document_idle' },
    ],
    action: { default_title: name, default_popup: 'popup.html', default_icon: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png' } },
    commands: { 'selector-check': { suggested_key: { default: 'Alt+Shift+H' }, description: 'Check which parts of the page the extension can find' } },
    // The settings menu, imported by the content script on the first press of its button. Only
    // the two sites may load it; it is the same code as the options page, nothing secret.
    web_accessible_resources: [{ resources: ['menu.js', 'permission.html'], matches: SITES }],
    options_ui: { page: 'options.html', open_in_tab: true },
    icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
  };
  if (target === 'chrome') return { ...base, background: { service_worker: 'background.js' }, minimum_chrome_version: '116' };
  return {
    ...base,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: {
        id: beta ? 'extension-beta@cyex.tv' : 'extension@cyex.tv',
        // 140: the first Firefox with built-in data consent (and the current ESR).
        strict_min_version: '140.0',
        data_collection_permissions: DATA_COLLECTION,
      },
      // Firefox for Android only reads data_collection_permissions from 142 on. Not offered
      // there yet; this keeps the add-on validator from flagging the key.
      gecko_android: { strict_min_version: '142.0' },
    },
  };
}
