import { ensureSchema } from './index';

async function main() {
  await ensureSchema();
  console.log('Database schema initialized successfully.');
}

main().catch((err) => {
  console.error('Failed to initialize database schema:', err);
  process.exit(1);
});
