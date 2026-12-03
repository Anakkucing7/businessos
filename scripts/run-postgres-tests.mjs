import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { URL } from 'node:url';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const value = process.env.POSTGRES_TEST_DATABASE_URL;
if (!value) fail('POSTGRES_TEST_DATABASE_URL is required. Start the isolated local PostgreSQL service or configure its dedicated test database.');

let testUrl;
try { testUrl = new URL(value); } catch { fail('POSTGRES_TEST_DATABASE_URL must be a valid PostgreSQL URL.'); }
const database = decodeURIComponent(testUrl.pathname.slice(1));
if (!['postgres:', 'postgresql:'].includes(testUrl.protocol) || !['localhost', '127.0.0.1', '::1'].includes(testUrl.hostname) || database !== 'businessos_test') {
  fail('Safety guard: integration tests only run against loopback PostgreSQL database businessos_test.');
}
if (process.env.DATABASE_URL) {
  try {
    const configured = new URL(process.env.DATABASE_URL);
    if (configured.hostname === testUrl.hostname && configured.port === testUrl.port && configured.pathname === testUrl.pathname) fail('Safety guard: test and runtime database URLs must be different.');
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Safety guard:')) throw error;
    fail('DATABASE_URL must be a valid URL before running isolated PostgreSQL tests.');
  }
}

const packageManager = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const env = { ...process.env, DATABASE_URL: value, BUSINESSOS_POSTGRES_TEST: '1', BUSINESSOS_EXPECTED_POSTGRES_TEST_DB: database };
function run(args) {
  const result = spawnSync(packageManager, args, { cwd: process.cwd(), env, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) fail(`Unable to run ${args.join(' ')}: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(['exec', 'prisma', 'migrate', 'deploy']);
run(['exec', 'vitest', 'run', 'src/server/postgres.integration.test.ts', '--maxWorkers=1']);
