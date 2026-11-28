#!/usr/bin/env node
/**
 * pre-shell.js — the one shell-command hook shared by every agent tool.
 *
 * Wire protocol (the de-facto standard used by Claude Code, Codex hooks,
 * Hermes shell hooks, Cursor):
 *   stdin  : JSON. The command is read from tool_input.command or
 *            tool_input.cmd (string or argv array), a string tool_input, or a
 *            top-level command field, so the shell tool's name (Bash /
 *            exec_command / terminal …) does not matter. File-editing tools
 *            (apply_patch, write, edit …) are ignored, so this hook can be
 *            registered without a matcher.
 *   block  : stdout {"decision":"block","reason":...}, reason on stderr, exit 2.
 *   advise : stdout {"hookSpecificOutput":{"hookEventName":"PreToolUse",
 *            "additionalContext":...}}, exit 0. Tools that don't know this
 *            envelope ignore it.
 *   pass   : no output, exit 0.
 *
 * Checks (rules unchanged from the original hooks):
 *   1. careful-guard   — destructive commands (toggle: careful skill).
 *   2. secret-guard    — shell reads of credential files, unless the user
 *                        granted access with secret-grant. Independent of
 *                        the careful toggle. Also stops file tools from
 *                        writing ~/.agents/state (no self-granting).
 *   3. fix-depth-check — `git commit` that claims a fix without a root cause.
 */
'use strict';

const fs = require('fs');
const careful = require('./hooks/careful-guard');
const secrets = require('./hooks/secret-guard');
const fixDepth = require('./hooks/fix-depth-check');

function block(text) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: text }));
  process.stderr.write(text + '\n');
  process.exit(2);
}

function readPayload() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

// File-editing tools carry file content, not commands; never scan it.
const NON_SHELL_TOOL = /apply_patch|patch|write|edit|read|view|search|fetch/i;
const SHELL_TOOL = /bash|shell|exec|terminal|command/i;

// A command may arrive as a string or as an argv array (["bash", "-lc", "..."]).
function asCommand(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value.join(' ');
  return '';
}

function extractCommand(payload) {
  const tool = String(payload.tool_name || '');
  if (NON_SHELL_TOOL.test(tool)) return '';
  const ti = payload.tool_input;
  if (ti && typeof ti === 'object' && !Array.isArray(ti)) {
    const cmd = asCommand(ti.command) || asCommand(ti.cmd);
    if (cmd) return cmd;
  }
  if (typeof ti === 'string' && (!tool || SHELL_TOOL.test(tool))) return ti;
  return asCommand(payload.command);
}

const WRITE_TOOL = /apply_patch|patch|write|edit/i;

/** Target paths of a file-writing tool call (Claude file_path, Hermes path, Codex patch headers). */
function writeTargets(payload) {
  const ti = payload.tool_input;
  const out = [];
  if (ti && typeof ti === 'object' && !Array.isArray(ti)) {
    for (const k of ['file_path', 'path', 'filePath', 'notebook_path']) if (typeof ti[k] === 'string') out.push(ti[k]);
  }
  const patchText = typeof ti === 'string' ? ti
    : ti && typeof ti === 'object' ? [ti.input, ti.patch, ti.content].find((v) => typeof v === 'string') : '';
  if (patchText) {
    for (const m of patchText.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)) out.push(m[1].trim());
  }
  return out;
}

function fixDepthAdvice(command) {
  if (!command.includes('git commit')) return null;
  const msg = fixDepth.extractCommitMessage(command);
  if (!msg) return null;
  const isFix = fixDepth.FIX_INDICATORS.test(msg) || fixDepth.FIX_INDICATORS_CN.test(msg);
  if (!isFix || fixDepth.ROOT_CAUSE_INDICATORS.test(msg)) return null;
  return '[fix-depth-check] 这个提交声称修复了问题，但提交信息里没有根因说明。' +
    '请在提交信息里写清根因（root cause / because / 原因 / 根因），以及同类问题为什么不会再发生；' +
    '如果确实只是症状修复，请明确标注「症状修复，根因 = X」。';
}

function main() {
  const payload = readPayload();
  const cwd = payload.cwd || (payload.tool_input && payload.tool_input.cwd) || process.cwd();

  if (WRITE_TOOL.test(String(payload.tool_name || ''))) {
    const state = secrets.checkStateWrite(writeTargets(payload), cwd);
    if (state.decision === 'block') block(state.reason);
    return;
  }

  const command = extractCommand(payload).trim();
  if (!command) return;

  if (careful.isEnabled()) {
    const { decision, reason } = careful.classifyCommand(command, { cwd });
    if (decision === 'block') {
      block(`[careful-guard] 已拦截：${reason}\n命令：${command}\n` +
        '如确属有意操作，请让用户自己执行，或由用户用 careful skill 临时关闭守卫。');
    }
  }

  const secret = secrets.checkShellCommand(command, cwd);
  if (secret.decision === 'block') block(secret.reason);

  const advice = fixDepthAdvice(command);
  if (advice) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: advice },
    }));
  }
}

try {
  main();
} catch (err) {
  // Fail open on internal errors; tools that need fail-closed set it in their own config.
  process.stderr.write(`[pre-shell] internal error: ${err && err.message}\n`);
  process.exit(0);
}
