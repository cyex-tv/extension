import { describe, expect, it } from 'vitest';
import { manifest } from './manifest.mjs';

describe('manifest flavours', () => {
  it.each(['chrome', 'firefox'])('limits extra Twitch domains to styling in %s', (target) => {
    const scripts = manifest(target, '0.1.2').content_scripts;
    expect(scripts.filter(s => s.matches.includes('https://*.twitch.tv/*'))).toEqual([
      { matches: ['https://*.twitch.tv/*'], js: ['appearance.js'], run_at: 'document_end', all_frames: true },
    ]);
    expect(scripts.find(s => s.js.includes('dashboard.js'))?.matches).toEqual(['https://cyex.tv/*']);
    for (const s of scripts.filter(s => !s.js.includes('appearance.js') && !s.js.includes('dashboard.js'))) {
      expect(s.matches).toEqual(['https://www.twitch.tv/*', 'https://kick.com/*']);
      expect(s.all_frames).toBeFalsy();
    }
  });

  it('store build is unchanged', () => {
    const m = manifest('firefox', '0.1.0');
    expect(m.name).toBe('cyex.tv');
    expect(m.browser_specific_settings.gecko.id).toBe('extension@cyex.tv');
    expect(m.host_permissions.some((h) => h.startsWith('http://'))).toBe(false);
  });

  it('beta installs next to it, with its own name and ID', () => {
    const m = manifest('firefox', '0.1.0.330', { beta: true });
    expect(m.name).toBe('cyex.tv beta');
    expect(m.version).toBe('0.1.0.330');
    expect(m.browser_specific_settings.gecko.id).toBe('extension-beta@cyex.tv');
  });

  it('a local beta may reach its local API, any port', () => {
    const m = manifest('chrome', '0.1.0.330', { beta: true, api: 'http://localhost:8787' });
    expect(m.name).toBe('cyex.tv beta (local)');
    expect(m.host_permissions).toContain('http://localhost/*');
  });

  it.each(['chrome', 'firefox'])('limits the menu module and permission button to the two sites on %s', (target) => {
    const m = manifest(target, '0.1.0');
    expect(m.web_accessible_resources).toEqual([{ resources: ['menu.js', 'permission.html'], matches: ['https://www.twitch.tv/*', 'https://kick.com/*'] }]);
  });
});

describe('optional permissions', () => {
  for (const target of ['chrome', 'firefox']) {
    it(`${target}: the install prompt doesn't grow; the new features ask on their switch`, () => {
      const m = manifest(target, '0.1.0');
      expect(m.permissions).toEqual(['storage', 'activeTab']);
      expect(m.host_permissions).not.toContain('<all_urls>');
      expect(m.optional_permissions).toEqual(['notifications']);
      expect(m.optional_host_permissions).toEqual([
        'https://recent-messages.zneix.eu/*',
        'https://logs.cyex.app/*',
        'https://embed.cyex.app/*',
        'https://braize.pajlada.com/*',
        'https://translate.googleapis.com/*',
        'https://api.ivr.fi/*',
        'https://roles.tv/*',
        'https://api.ffzap.com/*',
        'https://raw.githubusercontent.com/*',
        'https://flxrs.com/*',
        'https://chatterinohomies.com/*',
        'https://itzalex.github.io/*',
        'https://satorino.satos.cc/*',
      ]);
      // Narrow: one https host each, no wildcards.
      for (const h of m.optional_host_permissions) expect(h).toMatch(/^https:\/\/[a-z0-9.-]+\/\*$/);
    });
  }

  it('declares its data for Firefox, and only for Firefox', () => {
    const gecko = manifest('firefox', '0.1.0').browser_specific_settings.gecko;
    expect(gecko.data_collection_permissions).toEqual({ required: ['browsingActivity'], optional: ['websiteContent', 'authenticationInfo', 'websiteActivity'] });
    expect(gecko.strict_min_version).toBe('140.0');
    expect(manifest('chrome', '0.1.0').browser_specific_settings).toBeUndefined();
  });
});
