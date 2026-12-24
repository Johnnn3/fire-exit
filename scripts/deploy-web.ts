// npm run deploy:web [-- --project <name>]
//
// Builds the web app HERE and uploads only apps/web/dist to Vercel (production).
// Why here: a build on Vercel's servers from an uploaded copy has no .git folder and no commit variable, so the
// first hosted copy's footer said "build dev". Built here, the footer shows the commit (apps/web/commit-label.ts).
// It refuses uncommitted or unpushed work, so the footer hash is the commit on GitHub main.
// The Vercel project defaults to "fire-exit" (https://fire-exit-blush.vercel.app/). The first time, log in with
// `npx vercel login`. No key or secret is read or sent: only the built static files in apps/web/dist.
import { execSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const p = argv.indexOf('--project');
const project = p >= 0 ? argv[p + 1] : 'fire-exit';
if (!project || project.startsWith('-')) stop('Give a project name after --project.');

const git = (args: string) =>
  execSync('git ' + args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trimEnd();

function stop(why: string): never {
  console.error('deploy:web stopped: ' + why);
  process.exit(1);
}

function run(cmd: string, args: string[]) {
  console.log('\n> ' + [cmd, ...args].join(' '));
  // shell on Windows only, where npm and npx are .cmd files
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) stop(cmd + ' ' + args[0] + ' failed (exit ' + r.status + ').');
}

// 1. the build must be a commit that is on GitHub main
const changed = git('status --porcelain --untracked-files=no');
if (changed) stop('uncommitted changes. Commit and push first, so the footer shows a real commit:\n' + changed);
try {
  git('fetch --quiet origin main');
} catch {
  stop('could not read GitHub main (git fetch origin main failed). Check the network.');
}
const head = git('rev-parse HEAD');
const main = git('rev-parse origin/main');
if (head !== main) stop(`this folder is at ${head.slice(0, 7)} but GitHub main is at ${main.slice(0, 7)}. Push (or pull) first.`);
const short = head.slice(0, 7);
console.log(`commit ${short} = GitHub main`);

// 2. build here, then check the hash is in the built page
run('npm', ['run', 'build', '-w', 'apps/web']);
const assets = 'apps/web/dist/assets';
const withHash = readdirSync(assets).filter((f) => f.endsWith('.js') && readFileSync(join(assets, f), 'utf8').match(new RegExp('[`"\']' + short + '[`"\']')));
if (withHash.length === 0) stop(`the built page does not contain the commit ${short}.`);
console.log(`built: the footer will say "build ${short}" (${withHash.join(', ')})`);

// 3. upload only the built folder to the existing project (--yes: never create a new project by mistake)
run('npx', ['vercel', 'deploy', 'apps/web/dist', '--prod', '--project', project, '--yes']);
console.log(`\nDeployed commit ${short} to the Vercel project "${project}". Open the site: the footer should say "build ${short}".`);
