import type { BrowserDescriptor } from './browserTypes.js';

/**
 * Browser Registry — registers discovered installed browsers prioritized as:
 * 1. Microsoft Edge
 * 2. Google Chrome
 * 3. Firefox (where supported)
 * 4. Built-in Safe Local HTTP/DOM Engine (honestly labelled non-rendering)
 * Never pretends an uninstalled browser is available.
 */
export class BrowserRegistry {
  private browsers = new Map<string, BrowserDescriptor>();

  constructor() {
    this.registerBuiltinHttpDomFallback();
  }

  private registerBuiltinHttpDomFallback(): void {
    this.browsers.set('aetheris-http-dom', {
      browserId: 'aetheris-http-dom',
      family: 'http-dom',
      displayName: 'Aetheris Safe HTTP/DOM Inspector',
      executablePath: null,
      version: '1.0.0',
      installed: true,
      priority: 99,
      platform: typeof process !== 'undefined' ? process.platform : 'browser',
      capabilities: {
        canLaunchNative: false,
        canNavigate: true,
        canInspectDom: true,
        canExtractText: true,
        canInteractElements: true,
        canManageTabs: true,
        canScreenshot: false,
        supportsDownloads: true,
        automationProtocol: 'http-dom',
      },
      notes: [
        'Deterministic HTTP/HTML DOM engine without native JavaScript rendering or screenshots.',
        'Ideal for local loopback inspection, static docs, research extraction, and offline verification.',
      ],
      discoveredAt: Date.now(),
    });
  }

  register(descriptor: BrowserDescriptor): { ok: true; browser: BrowserDescriptor } | { ok: false; error: string } {
    if (!descriptor.browserId?.trim()) {
      return { ok: false, error: 'browserId is required.' };
    }
    const clean: BrowserDescriptor = {
      ...descriptor,
      capabilities: { ...descriptor.capabilities },
      notes: [...descriptor.notes],
    };
    this.browsers.set(clean.browserId, clean);
    return { ok: true, browser: clean };
  }

  syncDiscovered(list: BrowserDescriptor[]): void {
    const fallback = this.browsers.get('aetheris-http-dom');
    this.browsers.clear();
    if (fallback) this.browsers.set(fallback.browserId, fallback);
    for (const b of list) {
      this.browsers.set(b.browserId, {
        ...b,
        capabilities: { ...b.capabilities },
        notes: [...b.notes],
      });
    }
  }

  get(browserId: string): BrowserDescriptor | undefined {
    const b = this.browsers.get(browserId);
    return b ? { ...b, capabilities: { ...b.capabilities }, notes: [...b.notes] } : undefined;
  }

  list(): BrowserDescriptor[] {
    return Array.from(this.browsers.values())
      .sort((a, b) => a.priority - b.priority || a.displayName.localeCompare(b.displayName))
      .map((b) => ({ ...b, capabilities: { ...b.capabilities }, notes: [...b.notes] }));
  }

  listInstalled(): BrowserDescriptor[] {
    return this.list().filter((b) => b.installed);
  }

  getPreferred(): BrowserDescriptor | undefined {
    const installedNative = this.listInstalled().find((b) => b.family !== 'http-dom');
    return installedNative ?? this.browsers.get('aetheris-http-dom');
  }
}

export const browserRegistry = new BrowserRegistry();
