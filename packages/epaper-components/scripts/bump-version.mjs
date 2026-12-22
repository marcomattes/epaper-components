import { readFileSync } from 'node:fs';
import process from 'node:process';
import { runCommand, captureCommand } from './lib/run-command.mjs';

const input = process.argv[2];
if (!input) {
  console.error(
    'Usage: npm run bump-version -- <patch|minor|major|prepatch|preminor|premajor|prerelease|x.y.z>',
  );
  process.exit(1);
}

const allowedRanges = ['patch', 'minor', 'major', 'prepatch', 'preminor', 'premajor', 'prerelease'];
const VERSION_ARG_RE = /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
const isExactVersion = VERSION_ARG_RE.test(input);
if (!allowedRanges.includes(input) && !isExactVersion) {
  console.error(`Invalid version argument: ${input}`);
  console.error(
    'Use patch|minor|major|prepatch|preminor|premajor|prerelease or an exact semver version.',
  );
  process.exit(1);
}

// `main` is protected by a ruleset that requires a pull request, so the bump
// lands through a PR and has to start on a release branch. Checked before
// anything is written, so a refusal leaves the working tree as it was.
const branch = captureCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
const BRANCH_RE = /^[\w./-]+$/;
if (!BRANCH_RE.test(branch)) {
  console.error(`Unexpected characters in current branch name: ${branch}`);
  process.exit(1);
}
const defaultBranch = 'main';
if (branch === defaultBranch) {
  console.error(`${defaultBranch} is protected and does not accept a direct push.`);
  console.error('Run this on a release branch, e.g. `git switch -c release/vx.y.z`.');
  process.exit(1);
}

// `input` is now provably one of `allowedRanges` or matches VERSION_ARG_RE — it is
// never passed to runCommand unchecked beyond this point.
runCommand('npm', ['version', input, '--no-git-tag-version']);

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
if (typeof pkg.version !== 'string' || !SEMVER_RE.test(pkg.version)) {
  console.error(`package.json version is not a valid semver string: ${pkg.version}`);
  process.exit(1);
}
const version = pkg.version;
const commitMessage = `chore(release): bump version to v${version}`;

runCommand('npm', ['run', 'build']);
// Exactly the two files `npm version` writes, whatever else is modified or
// staged. `npm run build` only touches the ignored dist/. The script runs in the
// package directory; the lockfile is at the repository root.
runCommand('git', ['commit', '-m', commitMessage, '--', 'package.json', '../../package-lock.json']);

// No tag here: a squash or rebase merge rewrites this commit, and the tag would
// point at an object that never reaches `main`. It is created after the merge.
console.log(`\n✅ Bumped to v${version} and committed on ${branch} (not tagged).`);
console.log('   Next:');
console.log(`     git push -u origin ${branch}`);
console.log(`     gh pr create --base ${defaultBranch} --title "${commitMessage}"`);
console.log('     gh pr merge <n> --merge      # a merge commit keeps this commit reachable');
console.log(`     git checkout ${defaultBranch} && git pull`);
console.log(`     git tag -a v${version} -m "Release v${version}" && git push origin v${version}`);
