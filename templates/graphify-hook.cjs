/**
 * Rebuilds the graphify knowledge graph in the background. Invoked by the
 * post-commit and post-checkout hooks. Installed by `npx graphify-setup`.
 *
 * Graphify is opt-in per developer: if it is not installed, this exits quietly
 * and the hook never blocks the git operation.
 *
 * Usage: node tools/scripts/graphify-hook.cjs post-commit
 *        node tools/scripts/graphify-hook.cjs post-checkout <prev> <new> <isBranchCheckout>
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT_DIR = 'graphify-out';
const PROBE = "import importlib.util, sys; sys.exit(0 if importlib.util.find_spec('graphify') else 1)";

function git(...args) {
	const result = spawnSync('git', args, { encoding: 'utf8' });
	return result.status === 0 ? result.stdout.trim() : '';
}

function pythonCandidates() {
	const home = os.homedir();

	if (process.platform === 'win32') {
		const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
		return [
			path.join(appData, 'uv', 'tools', 'graphifyy', 'Scripts', 'python.exe'),
			path.join(home, 'pipx', 'venvs', 'graphifyy', 'Scripts', 'python.exe'),
			'python',
			'python3'
		];
	}

	const dataHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
	return [
		path.join(dataHome, 'uv', 'tools', 'graphifyy', 'bin', 'python'),
		path.join(home, '.local', 'pipx', 'venvs', 'graphifyy', 'bin', 'python'),
		'python3',
		'python'
	];
}

function resolvePython() {
	return (
		pythonCandidates().find((candidate) => {
			if (candidate.includes(path.sep) && !fs.existsSync(candidate)) return false;
			return spawnSync(candidate, ['-c', PROBE], { stdio: 'ignore' }).status === 0;
		}) || null
	);
}

function hintOnce(gitDir) {
	const marker = path.join(gitDir, 'graphify-hint-shown');
	if (fs.existsSync(marker)) return;
	console.error('[graphify] not installed, skipping graph reindex. To install: npx graphify-setup');
	try {
		fs.writeFileSync(marker, '');
	} catch {
		// Read-only .git dir: showing the hint again is preferable to failing the hook.
	}
}

function changedFiles(hook, prevRef, newRef) {
	const diff =
		hook === 'post-checkout'
			? git('diff', '--name-only', prevRef, newRef)
			: git('diff', '--name-only', 'HEAD~1', 'HEAD') || git('diff', '--name-only', 'HEAD');

	return diff
		.split('\n')
		.map((file) => file.trim())
		.filter((file) => file && !file.startsWith(`${OUT_DIR}/`));
}

const [hook, prevRef, newRef, isBranchCheckout] = process.argv.slice(2);

// post-checkout also fires on `git checkout <file>`, where the graph cannot have changed.
if (hook === 'post-checkout' && isBranchCheckout !== '1') process.exit(0);
if (process.env.GRAPHIFY_SKIP_HOOK === '1') process.exit(0);

// A rebuild leaves the worktree dirty, which blocks `rebase --continue` and friends.
const gitDir = git('rev-parse', '--absolute-git-dir');
if (!gitDir) process.exit(0);
const inProgress = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD'];
if (inProgress.some((entry) => fs.existsSync(path.join(gitDir, entry)))) process.exit(0);
if (gitDir !== git('rev-parse', '--path-format=absolute', '--git-common-dir')) process.exit(0);

// Only refresh an existing graph: building one from scratch is a deliberate, slower step.
if (!fs.existsSync(path.join(OUT_DIR, 'graph.json'))) process.exit(0);

const changed = changedFiles(hook, prevRef, newRef);
if (changed.length === 0) process.exit(0);

const python = resolvePython();
if (!python) {
	hintOnce(gitDir);
	process.exit(0);
}

// Private API, but the entry point upstream's own hook uses: the public
// `graphify update` cannot be told what changed and re-extracts the whole tree
// on every commit.
const REBUILD = `
import os
from pathlib import Path
from graphify.watch import _rebuild_code, _apply_resource_limits

_apply_resource_limits()
_rebuild_code(Path('.'), changed_paths=[Path(p) for p in os.environ['GRAPHIFY_CHANGED'].splitlines()])
`;

const logPath = path.join(os.homedir(), '.cache', 'graphify-rebuild.log');
fs.mkdirSync(path.dirname(logPath), { recursive: true });
const log = fs.openSync(logPath, 'a');

// Detached so the commit returns immediately; a rebuild can take minutes.
spawn(python, ['-c', REBUILD], {
	detached: true,
	stdio: ['ignore', log, log],
	env: {
		...process.env,
		GRAPHIFY_CHANGED: changed.join('\n'),
		// networkx louvain iterates string-keyed sets, so community ids churn between
		// runs unless the hash seed is pinned.
		PYTHONHASHSEED: '0'
	}
}).unref();

console.log(`[graphify] reindexing ${changed.length} file(s) in the background (log: ${logPath})`);
