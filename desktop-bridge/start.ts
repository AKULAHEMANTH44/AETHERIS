import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
} from '../src/core/desktop/desktopProtocol.js';
import { createDesktopBridgeServer } from './server.js';

async function main() {
  const port = Number(process.env.AETHERIS_BRIDGE_PORT || DEFAULT_BRIDGE_PORT);
  const pairingToken = process.env.AETHERIS_BRIDGE_PAIRING_TOKEN || undefined;

  const instance = await createDesktopBridgeServer({
    host: DEFAULT_BRIDGE_HOST,
    port: Number.isFinite(port) ? port : DEFAULT_BRIDGE_PORT,
    security: {
      pairingToken,
    },
  });

  // Pairing token is shown once in local terminal ONLY — never persisted or logged to files.
  console.log('======================================================');
  console.log(' AETHERIS DESKTOP BRIDGE (LOCAL LOOPBACK ONLY)');
  console.log(` URL:           ${instance.url}`);
  console.log(` Platform:      ${instance.adapter.platform}`);
  console.log(` Pairing Token: ${instance.policy.pairingToken}`);
  console.log(' Security:      Loopback 127.0.0.1 | Shell=FALSE | No Cloud/LLMs');
  console.log('======================================================');

  const shutdown = () => {
    console.log('\nShutting down Aetheris Desktop Bridge...');
    void instance.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start Aetheris Desktop Bridge:', err);
  process.exit(1);
});
