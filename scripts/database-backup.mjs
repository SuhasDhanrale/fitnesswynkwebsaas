import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { appendFile, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';

function setting(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

const toolEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^(PG|.*DATABASE_URL$)/i.test(name))
);

function postgresSettings(connection, localRestore = false) {
  const url = URL.canParse(connection) ? new URL(connection) : null;
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || url.pathname.length < 2) {
    throw new Error('Use a PostgreSQL connection URL with a database name and user.');
  }

  const isLocal = url.hostname === '127.0.0.1';
  if (localRestore && !isLocal) throw new Error('Restore into a new local database at 127.0.0.1.');
  if (url.hostname.endsWith('.neon.tech') && url.hostname.includes('-pooler.')) {
    throw new Error('Use the direct Neon connection for backups.');
  }

  try {
    return {
      ...toolEnvironment,
      PGHOST: url.hostname,
      PGPORT: url.port || '5432',
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGSSLMODE: isLocal ? 'disable' : 'verify-full',
      ...(isLocal ? {} : { PGSSLROOTCERT: process.env.POSTGRES_CA_FILE || 'system', PGCHANNELBINDING: 'require' }),
      PGCONNECT_TIMEOUT: '20',
    };
  } catch {
    throw new Error('The user, database name, or password in the connection URL has invalid encoding.');
  }
}

function launch(label, executable, args, options) {
  const child = spawn(executable, args, { windowsHide: true, ...options });
  const done = new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(`Could not start ${label}.`)));
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed (exit ${code ?? 'signal'}).`));
    });
  });
  return { child, done };
}

async function runPipeline(processes, streams) {
  const completions = processes.map(({ done }) => done);
  try {
    await Promise.all([...completions, ...streams]);
  } catch (error) {
    for (const { child } of processes) child.kill();
    const results = await Promise.allSettled(completions);
    if (error.code === 'EPIPE') {
      throw results.find((result) => result.status === 'rejected')?.reason ?? error;
    }
    throw error;
  }
}

const pgTool = (name) =>
  join(setting('POSTGRES_BIN_DIR'), process.platform === 'win32' ? `${name}.exe` : name);

async function backup() {
  const env = postgresSettings(setting('BACKUP_DATABASE_URL'));
  const pgDump = pgTool('pg_dump');
  const age = setting('AGE_EXE');
  const recipient = setting('BACKUP_RECIPIENT');
  if (!/^age1[a-z0-9]+$/.test(recipient)) throw new Error('Use the public key from age-keygen.');
  const output = resolve(setting('BACKUP_OUTPUT_DIR'));
  if (!(await stat(output)).isDirectory()) throw new Error('The backup destination must be an existing folder.');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `fitnesswynk-${stamp}-${randomUUID()}.dump.age`;
  const temporary = join(output, `.${filename}.partial`);

  try {
    const dump = launch('PostgreSQL export', pgDump, ['--no-password', '--schema=public', '--format=custom'], {
      env, stdio: ['ignore', 'pipe', 'ignore'],
    });
    const encryption = launch('age encryption', age, ['--encrypt', '--recipient', recipient], {
      env: toolEnvironment, stdio: ['pipe', 'pipe', 'ignore'],
    });
    await runPipeline([dump, encryption], [
      pipeline(dump.child.stdout, encryption.child.stdin),
      pipeline(encryption.child.stdout, createWriteStream(temporary, { flags: 'wx', mode: 0o600 })),
    ]);
    const size = (await stat(temporary)).size;
    await rename(temporary, join(output, filename));
    await report(`Encrypted backup saved locally to the destination folder. ${filename} (${size} bytes)`);
  } finally {
    await rm(temporary, { force: true });
  }
}

function decrypt(archive, identity) {
  return launch('age decryption', setting('AGE_EXE'), ['--decrypt', '--identity', resolve(identity), resolve(archive)], {
    env: toolEnvironment, stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function requireArchiveAndIdentity(archive, identity) {
  if (!archive?.endsWith('.dump.age') || !identity) {
    throw new Error('Pass the encrypted .dump.age file and the separate recovery key file.');
  }
}

async function authenticate(archive, identity) {
  const decryption = decrypt(archive, identity);
  await runPipeline([decryption], [
    pipeline(decryption.child.stdout, new Writable({ write(_chunk, _encoding, callback) { callback(); } })),
  ]);
}

async function verify(archive, identity) {
  requireArchiveAndIdentity(archive, identity);
  await authenticate(archive, identity);
  const archiveData = decrypt(archive, identity);
  const archiveCheck = launch('PostgreSQL archive validation', pgTool('pg_restore'), [
    '--no-password', '--file', process.platform === 'win32' ? 'NUL' : '/dev/null',
  ], { env: toolEnvironment, stdio: ['pipe', 'ignore', 'ignore'] });
  await runPipeline([archiveData, archiveCheck], [pipeline(archiveData.child.stdout, archiveCheck.child.stdin)]);
  console.log('Encrypted file authenticated and PostgreSQL archive read successfully.');
}

async function restore(archive, identity) {
  requireArchiveAndIdentity(archive, identity);
  const env = postgresSettings(setting('RESTORE_DATABASE_URL'), true);
  if (!/^fitnesswynk_restore_[a-zA-Z0-9_]+$/.test(env.PGDATABASE)) {
    throw new Error('Use a new, empty local database named fitnesswynk_restore_<suffix>.');
  }
  const pgRestore = pgTool('pg_restore');
  const check = spawnSync(pgTool('psql'), ['-XAtw', '-v', 'ON_ERROR_STOP=1', '-c', `
    select not exists (select from pg_namespace where nspname not in ('public', 'information_schema') and nspname !~ '^pg_')
      and not exists (select from pg_class where relnamespace = to_regnamespace('public'))
      and not exists (select from pg_proc where pronamespace = to_regnamespace('public'))
      and not exists (select from pg_type where typnamespace = to_regnamespace('public'))
  `], { env, encoding: 'utf8', windowsHide: true });
  if (check.status !== 0 || check.stdout.trim() !== 't') {
    throw new Error('The local restore database must exist and contain no user schemas or objects.');
  }

  await authenticate(archive, identity);

  const decryption = decrypt(archive, identity);
  const load = launch('PostgreSQL restore', pgRestore, [
    '--no-password', '--dbname', env.PGDATABASE, '--single-transaction',
    '--exit-on-error', '--clean', '--if-exists', '--no-owner', '--no-privileges',
  ], { env, stdio: ['pipe', 'ignore', 'ignore'] });
  await runPipeline([decryption, load], [pipeline(decryption.child.stdout, load.child.stdin)]);
  console.log('Restore completed in the separate local database.');
}

const [command, archive, identity] = process.argv.slice(2);
async function report(message) {
  if (command === 'backup' && process.env.BACKUP_LOG_FILE) {
    await appendFile(process.env.BACKUP_LOG_FILE, new Date().toISOString() + ' ' + message + '\n');
  }
  console.log(message);
}

try {
  if (command === 'backup') await backup();
  else if (command === 'verify') await verify(archive, identity);
  else if (command === 'restore') await restore(archive, identity);
  else throw new Error('Run backup, or verify/restore <encrypted backup file> <recovery key file>.');
} catch (error) {
  console.error(error.message);
  if (command === 'backup' && process.env.BACKUP_LOG_FILE) {
    await appendFile(process.env.BACKUP_LOG_FILE, new Date().toISOString() + ' Backup failed.\n').catch(() => {});
  }
  process.exitCode = 1;
}
