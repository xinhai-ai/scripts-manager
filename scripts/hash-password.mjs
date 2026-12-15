#!/usr/bin/env node
import crypto from 'node:crypto';
import readline from 'node:readline';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const WEAK_PASSWORDS = new Set([
  'admin',
  'admin123',
  'password',
  '123456',
  '12345678',
  'your-password-here',
]);

function printUsage() {
  console.log(`Usage: node scripts/hash-password.mjs [options]

Generate a scrypt password hash compatible with ADMIN_PASSWORD_HASH.

Options:
  --password <value>   Password to hash (or pipe via stdin for automation)
  --raw                Print only the raw scrypt$<salt>$<key> hash value
  -h, --help           Show this help message

Examples:
  npm run hash-password
  printf '%s\\n' 'MyStrongPass!123' | node scripts/hash-password.mjs
  node scripts/hash-password.mjs --password 'MyStrongPass!123'
`);
}

function parseArgs(argv) {
  let password = null;
  let raw = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--raw') {
      raw = true;
    } else if (arg === '--password') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --password');
      }
      password = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--password=')) {
      password = arg.slice('--password='.length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { password, raw, help };
}

function readFromStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    process.stdin.on('error', reject);
    process.stdin.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      resolve(text.replace(/\r?\n$/, ''));
    });
  });
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Interactive prompt requires a TTY.'));
      return;
    }

    process.stderr.write(question);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;

    if (typeof stdin.setRawMode === 'function') {
      stdin.setRawMode(true);
    }
    stdin.resume();

    let value = '';

    const cleanup = () => {
      stdin.removeListener('data', onData);
      if (typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(Boolean(wasRaw));
      }
      stdin.pause();
    };

    const onData = (buf) => {
      const str = buf.toString('utf8');
      for (const ch of str) {
        if (ch === '\u0003') {
          cleanup();
          process.stderr.write('\n');
          process.exit(130);
        } else if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stderr.write('\n');
          resolve(value);
          return;
        } else if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
        } else {
          value += ch;
        }
      }
    };

    stdin.on('data', onData);
  });
}

async function promptPasswordInteractive() {
  if (typeof process.stdin.setRawMode === 'function') {
    const first = await promptHidden('Enter admin password (min 8 chars): ');
    const second = await promptHidden('Confirm admin password: ');
    if (first !== second) {
      throw new Error('Passwords do not match.');
    }
    return first;
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr,
  });

  try {
    const answer = await new Promise((resolve) => {
      rl.question('Enter admin password (min 8 chars): ', resolve);
    });
    return answer;
  } finally {
    rl.close();
  }
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`);
  }
  if (WEAK_PASSWORDS.has(password.toLowerCase())) {
    throw new Error('Password is too weak. Choose a stronger, unique password.');
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function main() {
  const { password: argPassword, raw, help } = parseArgs(process.argv.slice(2));
  if (help) {
    printUsage();
    return;
  }

  let password = argPassword;
  const interactive = password === null && Boolean(process.stdin.isTTY);

  if (password === null) {
    password = process.stdin.isTTY ? await promptPasswordInteractive() : await readFromStdin();
  }

  validatePassword(password);
  const hash = hashPassword(password);

  if (raw) {
    process.stdout.write(`${hash}\n`);
    return;
  }

  process.stdout.write(`ADMIN_PASSWORD_HASH="${hash}"\n`);

  if (interactive) {
    const escapedForNextEnv = hash.replace(/\$/g, '\\$');
    process.stderr.write('\nNote:\n');
    process.stderr.write(
      `  - Docker Compose (.env): use single quotes -> ADMIN_PASSWORD_HASH='${hash}'\n`
    );
    process.stderr.write(
      `  - Local Next.js (.env):  escape '$' as '\\$' -> ADMIN_PASSWORD_HASH="${escapedForNextEnv}"\n`
    );
  }
}

main().catch((err) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
