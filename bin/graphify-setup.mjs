#!/usr/bin/env node
import * as p from '@clack/prompts';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pc from 'picocolors';

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
const HOOK_SCRIPT = 'tools/scripts/graphify-hook.cjs';
const LEGACY_HOOK_SCRIPT = 'tools/scripts/graphify-hook.js';
const HOOKS = ['post-commit', 'post-checkout'];
const CURSOR_RULE = '.cursor/rules/graphify.mdc';
const CURSOR_RULE_MARKER = '<!-- graphify-setup -->';
const CURSOR_PERMISSIONS = '.cursor/permissions.json';
const CLAUDE_SETTINGS = '.claude/settings.json';
const GRAPH = 'graphify-out/graph.json';
const SH_MARKERS = { start: '# graphify:start', end: '# graphify:end' };
const MD_MARKERS = { start: '<!-- graphify:start -->', end: '<!-- graphify:end -->' };
const TARGETS = { cursor: ['cursor'], claude: ['claude'], both: ['cursor', 'claude'] };
const TARGET_LABELS = { cursor: 'Cursor', claude: 'Claude Code', both: 'Cursor + Claude Code' };
const WRITE_ACTIONS = new Set(['create', 'update', 'delete']);
const ACTIONS = {
	create: ['+', pc.green],
	update: ['~', pc.yellow],
	delete: ['-', pc.red],
	run: ['›', pc.cyan],
	ok: ['✔', pc.dim],
	unchanged: ['=', pc.dim],
	skip: ['○', pc.dim],
	pending: ['…', pc.yellow],
	warn: ['!', pc.yellow],
	fail: ['✖', pc.red]
};

const HELP = `Usage: npx graphify-setup [options]

Set up graphify in the current git repository.

Options:
  --target cursor|claude|both  target editor (prompts if omitted)
  --dry-run                    show planned changes only
  --yes, -y                    apply without confirmation
  --skip-extract               skip initial graph extraction
  --uninstall                  remove graphify-setup additions
  --help, -h                   show this help`;

const BANNER = [
	'╔═╗╦═╗╔═╗╔═╗╦ ╦╦╔═╗╦ ╦  ╔═╗╔═╗╔╦╗╦ ╦╔═╗',
	'║ ╦╠╦╝╠═╣╠═╝╠═╣║╠╣ ╚╦╝  ╚═╗║╣  ║ ║ ║╠═╝',
	'╚═╝╩╚═╩ ╩╩  ╩ ╩╩╚   ╩   ╚═╝╚═╝ ╩ ╚═╝╩  '
];
const GRADIENT = { from: [0, 210, 255], to: [210, 80, 255] };

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

function fail(message) {
	if (interactive) p.cancel(message);
	else console.error(`\n[graphify-setup] ${message}`);
	process.exit(1);
}

function parseArgs(argv) {
	const opts = { target: null, dry: false, yes: false, skipExtract: false, uninstall: false, help: false };

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--target') opts.target = argv[++i];
		else if (arg.startsWith('--target=')) opts.target = arg.slice('--target='.length);
		else if (arg === '--dry-run') opts.dry = true;
		else if (arg === '--yes' || arg === '-y') opts.yes = true;
		else if (arg === '--skip-extract') opts.skipExtract = true;
		else if (arg === '--uninstall') opts.uninstall = true;
		else if (arg === '--help' || arg === '-h') opts.help = true;
		else fail(`Unknown option: ${arg}\n\n${HELP}`);
	}

	if (opts.target !== null && !TARGETS[opts.target]) fail(`--target must be cursor, claude, or both (got: ${opts.target})`);
	return opts;
}

// ---------------------------------------------------------------- report

function show(file) {
	const home = os.homedir();
	const shown = file.startsWith(home) ? `~${file.slice(home.length)}` : file;
	return shown.replaceAll('\\', '/');
}

function section(ctx, title) {
	ctx.report.push({ title });
}

function log(ctx, action, file, note = '') {
	ctx.report.push({ action, file, note });
}

function renderReport(report) {
	return report
		.map((entry, index) => {
			if (entry.title) return `${index > 0 ? '\n' : ''}${pc.bold(entry.title)}`;
			const [symbol, color] = ACTIONS[entry.action];
			const file = color === pc.dim ? pc.dim(show(entry.file)) : show(entry.file);
			return `${color(symbol)} ${file}${entry.note ? pc.dim(`  ${entry.note}`) : ''}`;
		})
		.join('\n');
}

function printBanner() {
	const truecolor = process.stdout.hasColors?.(2 ** 24);
	const width = BANNER[0].length;
	const paint = (char, column) => {
		if (!truecolor) return pc.cyan(char);
		const [r, g, b] = GRADIENT.from.map((start, i) => Math.round(start + ((GRADIENT.to[i] - start) * column) / (width - 1)));
		return `\x1b[38;2;${r};${g};${b}m${char}\x1b[39m`;
	};

	console.log(`\n${BANNER.map((line) => `  ${[...line].map(paint).join('')}`).join('\n')}`);
	console.log(pc.dim('  Graph integrated into your workflow\n'));
}

function printNote(body, title) {
	if (interactive) p.note(body, title);
	else console.log(`\n${title}\n${body}`);
}

function printStep(kind, message) {
	if (interactive) p.log[kind](message);
	else console.log(message);
}

// ---------------------------------------------------------------- io

function read(file) {
	return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function template(name) {
	return fs.readFileSync(path.join(TEMPLATES, name), 'utf8');
}

function write(ctx, file, content) {
	const previous = read(file);
	if (previous === content) return log(ctx, 'unchanged', file);
	log(ctx, previous === null ? 'create' : 'update', file);
	if (ctx.dry) return;
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
}

function remove(ctx, file) {
	if (!fs.existsSync(file)) return;
	log(ctx, 'delete', file);
	if (!ctx.dry) fs.rmSync(file, { recursive: true, force: true });
}

function git(...args) {
	const result = spawnSync('git', args, { encoding: 'utf8' });
	return result.status === 0 ? result.stdout.trim() : '';
}

function commandExists(command) {
	return !spawnSync(command, ['--version'], { stdio: 'ignore' }).error;
}

function exec(command, args) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { env: { ...process.env, PYTHONHASHSEED: '0' } });
		let output = '';
		child.stdout.on('data', (chunk) => (output += chunk));
		child.stderr.on('data', (chunk) => (output += chunk));
		child.on('error', (error) => resolve({ ok: false, output: `${output}${error.message}` }));
		child.on('close', (code) => resolve({ ok: code === 0, output }));
	});
}

// Async spawn so the spinner keeps animating during long installs and extractions.
async function task(ctx, label, command, args, successLabel = () => label) {
	if (ctx.dry) {
		log(ctx, 'run', label);
		return { ok: true, output: '' };
	}

	const spin = interactive ? p.spinner() : null;
	if (spin) spin.start(label);
	else console.log(`› ${label}...`);

	const result = await exec(command, args);
	const message = result.ok ? successLabel(result.output) : `${label}: failed`;
	if (!spin) console.log(`${result.ok ? '✔' : '✖'} ${message}`);
	else if (result.ok) spin.stop(message);
	else spin.error(message);

	if (!result.ok) printNote(pc.dim(result.output.trim().split('\n').slice(-12).join('\n')), 'Output');
	return result;
}

// ---------------------------------------------------------------- marked blocks

function blockPattern(markers) {
	const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`${escape(markers.start)}[\\s\\S]*?${escape(markers.end)}\\n?`);
}

function upsertBlock(content, markers, body) {
	const block = `${markers.start}\n${body.trim()}\n${markers.end}\n`;
	const pattern = blockPattern(markers);
	if (pattern.test(content)) return content.replace(pattern, block);
	const base = content.trimEnd();
	return base ? `${base}\n\n${block}` : block;
}

function stripBlock(content, markers) {
	return `${content.replace(blockPattern(markers), '').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

function jsonIndent(raw) {
	return raw && /^\t/m.test(raw) ? '\t' : 2;
}

function editJsonList(ctx, file, keys, value, add) {
	const raw = read(file);
	if (raw === null && !add) return;

	let data;
	try {
		data = JSON.parse(raw ?? '{}');
	} catch {
		return log(ctx, 'warn', file, 'invalid JSON, fix manually');
	}

	let node = data;
	for (const key of keys.slice(0, -1)) node = node[key] ??= {};
	const last = keys.at(-1);
	const list = node[last] ?? [];

	if (list.includes(value) === add) {
		if (add) log(ctx, 'ok', file, `already includes ${value}`);
		return;
	}

	node[last] = add ? [...list, value] : list.filter((item) => item !== value);
	write(ctx, file, `${JSON.stringify(data, null, jsonIndent(raw))}\n`);
}

// ---------------------------------------------------------------- steps

async function ensureGraphify(ctx) {
	if (commandExists('graphify')) return log(ctx, 'ok', 'graphify', 'installed');

	if (!commandExists('uv')) {
		const installer =
			process.platform === 'win32'
				? ['powershell', ['-NoProfile', '-ExecutionPolicy', 'ByPass', '-Command', 'irm https://astral.sh/uv/install.ps1 | iex']]
				: ['sh', ['-c', 'curl -LsSf https://astral.sh/uv/install.sh | sh']];
		const result = await task(ctx, 'Installing uv', ...installer);
		if (!result.ok) fail('Could not install uv. Install manually: https://docs.astral.sh/uv/');
	}

	const result = await task(ctx, 'Installing graphify', 'uv', ['tool', 'install', 'graphifyy']);
	if (!result.ok) fail('Could not install graphify (uv tool install graphifyy).');
	await task(ctx, 'Adding graphify to PATH', 'uv', ['tool', 'update-shell']);
	ctx.freshInstall = true;
}

function ensurePrepareScript(ctx) {
	const raw = read('package.json');
	if (raw === null) return;

	const pkg = JSON.parse(raw);
	const prepare = pkg.scripts?.prepare ?? '';
	if (/hookspath/i.test(prepare)) return;

	const command = 'git config core.hooksPath .githooks';
	pkg.scripts = { ...pkg.scripts, prepare: prepare ? `${prepare} && ${command}` : command };
	write(ctx, 'package.json', `${JSON.stringify(pkg, null, jsonIndent(raw))}\n`);
}

function hasActiveGitHooks(dir) {
	return fs.existsSync(dir) && fs.readdirSync(dir).some((name) => !name.endsWith('.sample'));
}

function resolveHooksDir(ctx) {
	if (fs.existsSync('.husky')) return '.husky';

	const configured = git('config', 'core.hooksPath');
	if (configured) return configured;

	// Switching core.hooksPath would silently disable hooks other tools already wrote here.
	const defaultDir = git('rev-parse', '--git-path', 'hooks');
	if (hasActiveGitHooks(defaultDir)) return defaultDir;

	log(ctx, 'run', 'git config core.hooksPath .githooks');
	if (!ctx.dry) git('config', 'core.hooksPath', '.githooks');
	ensurePrepareScript(ctx);
	return '.githooks';
}

function installHooks(ctx) {
	const hooksDir = resolveHooksDir(ctx);
	const script = fs.existsSync(LEGACY_HOOK_SCRIPT) && !fs.existsSync(HOOK_SCRIPT) ? LEGACY_HOOK_SCRIPT : HOOK_SCRIPT;

	for (const hook of HOOKS) {
		const file = path.join(hooksDir, hook);
		const previous = read(file) ?? '#!/bin/sh\n';

		if (previous.includes('graphify-hook') && !previous.includes(SH_MARKERS.start)) {
			log(ctx, 'ok', file, 'already configured');
			continue;
		}

		const args = hook === 'post-checkout' ? ' "$@"' : '';
		write(ctx, file, upsertBlock(previous, SH_MARKERS, `node ${script} ${hook}${args} || true`));
		if (!ctx.dry) fs.chmodSync(file, 0o755);
	}

	if (script === LEGACY_HOOK_SCRIPT) log(ctx, 'ok', script, 'existing');
	else write(ctx, HOOK_SCRIPT, template('graphify-hook.cjs'));

	return hooksDir;
}

function ensureGitignore(ctx) {
	const previous = read('.gitignore') ?? '';
	if (/^\/?graphify-out\/?\s*$/m.test(previous)) return log(ctx, 'ok', '.gitignore', 'already ignores graphify-out/');
	write(ctx, '.gitignore', upsertBlock(previous, SH_MARKERS, 'graphify-out/'));
}

function ensureAgentSection(ctx, file, create) {
	const previous = read(file);
	if (previous === null && !create) return;

	const base = previous ?? `# ${file}\n`;
	if (!base.includes(MD_MARKERS.start) && base.includes('graphify query')) return log(ctx, 'ok', file, 'already documents graphify');
	write(ctx, file, upsertBlock(base, MD_MARKERS, template('claude-section.md')));
}

function ensureCursorRule(ctx) {
	const previous = read(CURSOR_RULE);
	if (previous !== null && !previous.includes(CURSOR_RULE_MARKER)) return log(ctx, 'ok', CURSOR_RULE, 'exists, left unchanged');
	write(ctx, CURSOR_RULE, template('graphify.mdc'));
}

function skillDir(editor) {
	return path.join(os.homedir(), editor === 'cursor' ? '.cursor' : '.claude', 'skills', 'graphify-setup');
}

async function firstExtraction(ctx) {
	if (ctx.skipExtract) return log(ctx, 'skip', 'initial extraction', '--skip-extract');
	if (fs.existsSync(GRAPH)) return log(ctx, 'ok', GRAPH, 'already exists');

	const extract = await task(ctx, 'Extracting graph (may take a few minutes)', 'graphify', ['extract', '.', '--code-only'], (output) => {
		const stats = output.match(/(\d+) nodes, (\d+) edges/);
		return stats ? `Graph extracted: ${stats[1]} nodes, ${stats[2]} edges` : 'Graph extracted';
	});
	if (!extract.ok) return;
	await task(ctx, 'Clustering communities', 'graphify', ['cluster-only', '.', '--no-label'], () => 'Communities clustered');
}

function verify(hooksDir) {
	const ctx = { report: [] };
	for (const hook of HOOKS) {
		const file = path.join(hooksDir, hook);
		log(ctx, read(file)?.includes('graphify-hook') ? 'ok' : 'fail', file);
	}

	if (!fs.existsSync(GRAPH)) log(ctx, 'pending', GRAPH, 'run: graphify extract . --code-only');
	else {
		const query = spawnSync('graphify', ['query', 'project structure', '--budget', '200'], { stdio: 'ignore' });
		log(ctx, query.status === 0 ? 'ok' : 'fail', 'graphify query');
	}
	printNote(renderReport(ctx.report), 'Verification');
}

// ---------------------------------------------------------------- flows

async function install(ctx) {
	section(ctx, 'Dependencies');
	await ensureGraphify(ctx);

	section(ctx, 'Repository');
	ctx.hooksDir = installHooks(ctx);
	ensureGitignore(ctx);
	ensureAgentSection(ctx, 'AGENTS.md', false);

	if (ctx.editors.includes('cursor')) {
		ensureCursorRule(ctx);
		editJsonList(ctx, CURSOR_PERMISSIONS, ['terminalAllowlist'], 'graphify', true);
	}
	if (ctx.editors.includes('claude')) {
		ensureAgentSection(ctx, 'CLAUDE.md', true);
		editJsonList(ctx, CLAUDE_SETTINGS, ['permissions', 'allow'], 'Bash(graphify:*)', true);
	}

	section(ctx, 'Skill /graphify-setup');
	for (const editor of ctx.editors) write(ctx, path.join(skillDir(editor), 'SKILL.md'), template('skill/SKILL.md'));

	section(ctx, 'Graph');
	await firstExtraction(ctx);
}

async function uninstall(ctx) {
	const hooksDir = fs.existsSync('.husky') ? '.husky' : git('config', 'core.hooksPath') || git('rev-parse', '--git-path', 'hooks');

	section(ctx, 'Repository');
	for (const hook of HOOKS) {
		const file = path.join(hooksDir, hook);
		const previous = read(file);
		if (previous?.includes(SH_MARKERS.start)) write(ctx, file, stripBlock(previous, SH_MARKERS));
	}
	remove(ctx, HOOK_SCRIPT);

	for (const [file, markers] of [['.gitignore', SH_MARKERS], ['CLAUDE.md', MD_MARKERS], ['AGENTS.md', MD_MARKERS]]) {
		const previous = read(file);
		if (previous?.includes(markers.start)) write(ctx, file, stripBlock(previous, markers));
	}

	if (read(CURSOR_RULE)?.includes(CURSOR_RULE_MARKER)) remove(ctx, CURSOR_RULE);
	editJsonList(ctx, CURSOR_PERMISSIONS, ['terminalAllowlist'], 'graphify', false);
	editJsonList(ctx, CLAUDE_SETTINGS, ['permissions', 'allow'], 'Bash(graphify:*)', false);

	section(ctx, 'Skill /graphify-setup');
	for (const editor of TARGETS.both) remove(ctx, skillDir(editor));
}

async function askTarget() {
	const hasCursor = fs.existsSync('.cursor');
	const hasClaude = fs.existsSync('.claude') || fs.existsSync('CLAUDE.md');
	const initialValue = hasCursor && !hasClaude ? 'cursor' : hasClaude && !hasCursor ? 'claude' : 'both';

	const target = await p.select({
		message: 'Which editor?',
		initialValue,
		options: [
			{ value: 'both', label: TARGET_LABELS.both, hint: initialValue === 'both' ? 'recommended' : undefined },
			{ value: 'cursor', label: TARGET_LABELS.cursor, hint: initialValue === 'cursor' ? 'found .cursor/' : undefined },
			{ value: 'claude', label: TARGET_LABELS.claude, hint: initialValue === 'claude' ? 'found .claude/' : undefined }
		]
	});
	if (p.isCancel(target)) fail('Cancelled.');
	return target;
}

async function confirmApply() {
	const answer = await p.confirm({ message: 'Apply these changes?' });
	return !p.isCancel(answer) && answer;
}

async function main() {
	const opts = parseArgs(process.argv.slice(2));
	if (opts.help) return console.log(HELP);

	const root = git('rev-parse', '--show-toplevel');
	if (!root) fail('Run this command inside a git repository.');
	process.chdir(root);
	process.env.PATH = [path.join(os.homedir(), '.local', 'bin'), process.env.PATH].join(path.delimiter);

	if (interactive) {
		printBanner();
		p.intro(opts.uninstall ? pc.red('Uninstall') : '');
	}
	printStep('info', `Repository: ${pc.bold(pc.cyan(path.basename(root)))}\n${pc.dim(show(root))}`);

	let target = 'both';
	if (!opts.uninstall) {
		target = opts.target ?? (interactive ? await askTarget() : fail('Non-interactive terminal: pass --target cursor|claude|both.'));
		if (opts.target) printStep('info', `Editor: ${pc.cyan(TARGET_LABELS[target])}`);
	}

	const flow = opts.uninstall ? uninstall : install;
	const newContext = (dry) => ({ ...opts, dry, editors: TARGETS[target], report: [] });

	const preview = newContext(true);
	await flow(preview);
	printNote(renderReport(preview.report), 'Planned changes');

	if (opts.dry) {
		if (interactive) p.outro('Dry run: nothing was written.');
		return;
	}

	if (!preview.report.some((entry) => WRITE_ACTIONS.has(entry.action) || entry.action === 'run')) {
		const message = opts.uninstall ? 'Nothing to uninstall.' : 'Already fully configured.';
		if (interactive) p.outro(pc.green(message));
		else console.log(`\n${message}`);
		return;
	}

	if (!opts.yes) {
		if (!interactive) fail('Non-interactive terminal: pass --yes to apply.');
		if (!(await confirmApply())) fail('Cancelled.');
	}

	const ctx = newContext(false);
	await flow(ctx);

	const written = ctx.report.filter((entry) => WRITE_ACTIONS.has(entry.action)).length;
	if (written) printStep('success', `${written} file(s) ${opts.uninstall ? 'cleaned up' : 'configured'}`);
	for (const entry of ctx.report.filter((item) => item.action === 'warn')) printStep('warn', `${show(entry.file)}: ${entry.note}`);

	if (opts.uninstall) {
		if (interactive) p.outro('graphify-setup uninstalled. graphify-out/ was kept.');
		return;
	}

	verify(ctx.hooksDir);

	const nextSteps = [
		'The graph will refresh automatically on every commit and branch switch.',
		`Try it: ${pc.cyan('graphify query "project structure"')}`
	];
	if (ctx.freshInstall) nextSteps.push(pc.yellow('Open a new terminal so graphify is on your PATH.'));
	printNote(nextSteps.join('\n'), 'Next steps');
	if (interactive) p.outro(pc.green('Done.'));
}

main();
