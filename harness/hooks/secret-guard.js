/**
 * secret-guard — stop AI agents from reading credential files through shell
 * commands unless the user has granted access.
 *
 * Scope: shell commands only. File tools are already covered by each tool's
 * own protection (Claude permissions.deny, Hermes agent/file_safety.py).
 *
 * Grants: ~/.agents/state/secret-grants.json, written only by the user via
 * ~/.agents/bin/secret-grant in their own terminal. Commands that touch the
 * grant file or the grant command are blocked so an agent cannot self-grant.
 *
 * This is a guardrail against accidental or casual reads, not a security
 * boundary: a determined agent can read a file without naming its path.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const SECRET_RULES = [
  { re: /(^|\/)\.env(\.[^/]+)?$/, except: /\.env\.(example|sample|template|dist)$/i, desc: '.env 环境变量文件' },
  { re: /(^|\/)\.envrc$/, desc: '.envrc 环境变量文件' },
  { re: /(^|\/)\.ssh\/?$/, desc: 'SSH 目录' },
  { re: /(^|\/)\.ssh\/.+/, except: /(\.pub|\/known_hosts)$/, desc: 'SSH 密钥或配置' },
  { re: /(^|\/)\.config\/gh(\/|$)/, desc: 'GitHub CLI 凭据' },
  { re: /(^|\/)\.codex\/auth\.json$/, desc: 'Codex 登录凭据' },
  { re: /(^|\/)\.hermes\/(auth\.json|\.anthropic_oauth\.json)$/, desc: 'Hermes 登录凭据' },
  { re: /(^|\/)\.claude\/\.credentials\.json$/, desc: 'Claude 登录凭据' },
  { re: /(^|\/)\.aws\/credentials$/, desc: 'AWS 凭据' },
  { re: /(^|\/)\.(netrc|git-credentials)$/, desc: '网络/Git 凭据' },
  { re: /\.(pem|p12|pfx|key)$/i, desc: '私钥或证书文件' },
];

// Commands that only touch metadata or move/delete a file without reading its content.
const META_ONLY = new Set(['ls', 'stat', 'test', '[', 'chmod', 'chown', 'touch', 'mkdir', 'rm', 'mv', 'file']);
// For copy-like commands the last operand is the destination (a write, not a read).
const COPY_LIKE = new Set(['cp', 'install', 'rsync', 'scp', 'ln']);
const GRANT_MARKERS = /secret-grants?\b/;

function defaultOptions() {
  const home = os.homedir();
  return {
    home,
    grantsFile: path.join(home, '.agents', 'state', 'secret-grants.json'),
    now: Date.now(),
  };
}

function classifyPath(p) {
  for (const rule of SECRET_RULES) {
    if (rule.re.test(p) && !(rule.except && rule.except.test(p))) return rule.desc;
  }
  return null;
}

function expandPath(token, cwd, home) {
  let p = token.replace(/^\$\{HOME\}|^\$HOME|^~(?=\/|$)/, home);
  if (!path.isAbsolute(p)) p = path.resolve(cwd || process.cwd(), p);
  return path.normalize(p);
}

function realOrSelf(p) {
  try { return fs.realpathSync(p); } catch { return p; }
}

function loadGrants(opts) {
  try {
    const list = JSON.parse(fs.readFileSync(opts.grantsFile, 'utf8'));
    return Array.isArray(list) ? list.filter((g) => g && typeof g.path === 'string' && (g.expires == null || g.expires > opts.now)) : [];
  } catch {
    return [];
  }
}

function isGranted(absPath, grants) {
  const candidates = [absPath, realOrSelf(absPath)];
  return grants.some((g) => {
    const roots = [g.path, g.real].filter(Boolean);
    return candidates.some((c) => roots.some((r) => c === r || c.startsWith(r.endsWith('/') ? r : r + '/')));
  });
}

/** Split into words, keeping quoted content (unlike careful-guard, quotes must not hide paths). */
function words(segment) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(segment)) !== null) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

function shellQuote(p) {
  return /^[A-Za-z0-9_./~@%+=:,-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`;
}

function segments(command) {
  return command.split(/\|\||&&|[|;\n]/).map((s) => s.trim()).filter(Boolean);
}

/** Path-like operands that a segment reads (output redirect targets excluded). */
function readOperands(segment) {
  const toks = words(segment);
  let i = 0;
  while (i < toks.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i]) || toks[i] === 'sudo' || toks[i] === 'env')) i++;
  const cmd = path.basename(toks[i] || '');
  if (META_ONLY.has(cmd)) return [];
  const operands = [];
  const rest = toks.slice(i + 1);
  for (let j = 0; j < rest.length; j++) {
    let t = rest[j];
    if (/^\d*>>?$/.test(t)) { j++; continue; }       // `> file`: skip the write target
    if (/^\d*>>?./.test(t)) continue;                // `>file`
    t = t.replace(/^\d*</, '').replace(/^@/, '');   // `<file`, curl `@file`
    if (t.includes('=')) t = t.slice(t.indexOf('=') + 1); // `--env-file=.env`
    if (t && !t.startsWith('-')) operands.push(t);
  }
  if (COPY_LIKE.has(cmd) && operands.length > 1) operands.pop();
  return operands;
}

/**
 * @returns {{decision:'allow'|'block', reason?:string}}
 */
function checkShellCommand(command, cwd, options) {
  const opts = { ...defaultOptions(), ...options };
  if (!command) return { decision: 'allow' };

  for (const seg of segments(command)) {
    if (GRANT_MARKERS.test(seg) && !/^\S*secret-grant\s+list\s*$/.test(seg)) {
      return {
        decision: 'block',
        reason: '[secret-guard] 已拦截：凭据读取授权只能由用户本人在自己的终端里执行 secret-grant，AI 不能自行授权，也不能修改授权文件。',
      };
    }
  }

  const grants = loadGrants(opts);
  for (const seg of segments(command)) {
    for (const tok of readOperands(seg)) {
      const abs = expandPath(tok, cwd, opts.home);
      const desc = classifyPath(abs) || classifyPath(realOrSelf(abs));
      if (desc && !isGranted(abs, grants)) {
        return {
          decision: 'block',
          reason: `[secret-guard] 已拦截：这条命令会读取凭据文件 ${abs}（${desc}）。AI 不能自行读取凭据。` +
            `如果确实需要，请用户在自己的终端运行：secret-grant ${shellQuote(abs)} [分钟数，默认 30]，授权后再重试。`,
        };
      }
    }
  }
  return { decision: 'allow' };
}

/** File tools (write/edit/patch) must not modify ~/.agents/state (grants, toggles). */
function checkStateWrite(paths, cwd, options) {
  const opts = { ...defaultOptions(), ...options };
  const stateDir = path.dirname(opts.grantsFile);
  for (const p of paths) {
    const abs = expandPath(p, cwd, opts.home);
    if (abs === stateDir || abs.startsWith(stateDir + '/')) {
      return {
        decision: 'block',
        reason: `[secret-guard] 已拦截：AI 不能直接修改 ${stateDir} 下的守卫状态和授权文件。`,
      };
    }
  }
  return { decision: 'allow' };
}

module.exports = { checkShellCommand, checkStateWrite, classifyPath, readOperands, loadGrants, isGranted, SECRET_RULES };
