import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { URL } from 'node:url';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const value = process.env.MYSQL_TEST_DATABASE_URL;
if (!value) fail('MYSQL_TEST_DATABASE_URL is required. Start the isolated local DB or point this variable at a dedicated loopback businessos_test database.');

let testUrl;
try {
  testUrl = new URL(value);
} catch {
  fail('MYSQL_TEST_DATABASE_URL must be a valid mysql:// URL.');
}

const testDatabase = decodeURIComponent(testUrl.pathname.slice(1));
if (!['mysql:', 'mariadb:'].includes(testUrl.protocol) || !['localhost', '127.0.0.1', '::1'].includes(testUrl.hostname) || testDatabase !== 'businessos_test') {
  fail('Safety guard: MySQL integration tests only run against the loopback database named businessos_test.');
}

if (process.env.DATABASE_URL) {
  try {
    const configuredUrl = new URL(process.env.DATABASE_URL);
    if (configuredUrl.hostname === testUrl.hostname && configuredUrl.port === testUrl.port && configuredUrl.pathname === testUrl.pathname) {
      fail('Safety guard: MYSQL_TEST_DATABASE_URL must not equal DATABASE_URL.');
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Safety guard:')) throw error;
    fail('DATABASE_URL must be a valid URL before running isolated MySQL tests.');
  }
}

const packageManager = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const env = { ...process.env, DATABASE_URL: value, BUSINESSOS_MYSQL_TEST: '1', BUSINESSOS_EXPECTED_MYSQL_TEST_DB: testDatabase };

function run(args) {
  const result = spawnSync(packageManager, args, {
    cwd: process.cwd(),
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) fail(`Unable to run ${args.join(' ')}: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// migrate deploy applies pending migration files only; it never resets the test schema.
run(['exec', 'prisma', 'migrate', 'deploy']);
run(['exec', 'vitest', 'run', 'src/server/mysql.integration.test.ts', '--maxWorkers=1']);
