// Reads the repository itself: what would be published, and which file leans on which.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1e8 }).split('\0').filter(Boolean);

/** Every file that is in the repository or would be with the next commit. */
export const publishedFiles = (): string[] => {
  const gone = new Set(git('ls-files', '-dz'));
  return git('ls-files', '-coz', '--exclude-standard').filter((f) => !gone.has(f));
};
export const isText = (file: string) => !/\.(png|jpe?g|ico|woff2?|ttf|laz|wasm)$/i.test(file);

const PRIVATE: [string, RegExp][] = [
  ['a path on someone’s computer', /\b[A-Za-z]:[\\/]+(users|dev|pd|home)\b[\\/]|\/(Users|home)\/(?!node\b|runner\b)[a-z]\w+/gi],
  ['an address on a private network', /\b(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/g],
  // Home Assistant's own default address is the same for everyone.
  ['the name of a private machine', /\b(?!homeassistant\.local\b)[\w-]+\.(local|lan|ts\.net)\b(?![\w.-]*json)/gi],
  ['an e-mail address', /\b[\w.+-]+@(?!(?:[\w-]+\.)*example\b)[\w-]+(\.[\w-]+)*\.[a-z]{2,}\b/gi],
  ['a key', /\b(sk-[a-z]+-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[A-Z0-9]{16}|eyJ[\w-]{10,}\.eyJ[\w-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY/g],
];

/** The private things in the published files, as "file:line what: text". */
export function privateThings(files = publishedFiles()): string[] {
  return files.filter(isText).flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) =>
    PRIVATE.flatMap(([what, re]) => [...line.matchAll(re)].map((m) => `${file}:${i + 1} ${what}: ${m[0]}`))));
}

export interface Source {
  file: string;
  text: string;
  lines: number;
  /** What it imports: a path in the repository, or the name of a package. */
  imports: string[];
}

export function sources(): Source[] {
  return publishedFiles().filter((f) => /^(src|server|scripts)\/.*\.tsx?$/.test(f)).map((file) => {
    const text = readFileSync(file, 'utf8');
    const names = [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*'([\w@./-]+)'|\bnew URL\(\s*'(\.[\w./-]+)'/g)].map((m) => m[1] ?? m[2]);
    return {
      file, text, lines: text.split('\n').length - 1,
      imports: names.map((name) => (name.startsWith('.') ? posix.join(dirname(file), name) : name)),
    };
  });
}

/** The folders of the core, innermost first: each may use itself and those before it. */
export const CORE_ORDER = ['shared', 'model', 'site', 'weather', 'crops', 'sun', 'water', 'planning', 'scene', 'care', 'today', 'gardenfile'];

/** Imports that point the wrong way. */
export function wrongWay(all = sources()): string[] {
  const rank = (path: string) => CORE_ORDER.indexOf(path.split('/')[2]);
  return all.flatMap(({ file, imports }) => imports.flatMap((to) => {
    const allowed = file.startsWith('src/core/') ? to.startsWith('src/core/') && rank(to) >= 0 && rank(to) <= rank(file)
      : file.startsWith('src/ui/') ? !to.startsWith('server/') && !to.startsWith('node:')
        : file.startsWith('server/') ? !to.startsWith('src/ui/') : true;
    return allowed ? [] : [`${file} → ${to}`];
  }));
}
