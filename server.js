import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServerContext } from './src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_PORT = Number(process.env.PORT || 4321);

let ctx = null;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n  Shutting down PCxMobile (${signal})...`);
  try {
    if (ctx) await ctx.close();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});

async function main() {
  ctx = await createServerContext({ rootDir: __dirname, basePort: BASE_PORT });
  const { port, shareUrl } = await ctx.listen();
  const hostUrl = `http://127.0.0.1:${port}`;

  console.log('');
  console.log('  ================================================');
  console.log('   PCxMobile — Offline LAN File & Media Bridge');
  console.log('  ================================================');
  console.log(`   Home Page    : ${hostUrl}`);
  console.log(`   PC Transfer  : ${hostUrl}/transfer`);
  console.log(`   Guide & FAQ  : ${hostUrl}/guide`);
  console.log(`   Mobile QR    : ${shareUrl}`);
  console.log('  ================================================');
  console.log('');

  if (process.argv.includes('--open') && process.platform === 'win32') {
    const child = spawn('cmd', ['/c', 'start', '', hostUrl], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  }
}

main().catch((err) => {
  console.error('Failed to start PCxMobile:', err);
  process.exit(1);
});
