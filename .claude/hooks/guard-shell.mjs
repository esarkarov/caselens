import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';

import {
  RELEASE_AGE,
  REPO_ROOT,
  fileName,
  isAbsolutePath,
  isInside,
  isSecretEnvFile,
  normalizePath,
  relativeToRoot,
  resolvePath,
  runGuard,
  strictest,
} from './hook-io.mjs';
import { parseShell } from './shell-parser.mjs';

/** @typedef {import('./hook-io.mjs').Verdict} Verdict */
/** @typedef {import('./shell-parser.mjs').Command} Command */
/** @typedef {import('./shell-parser.mjs').Dialect} Dialect */
/** @typedef {import('./shell-parser.mjs').Item} Item */
/** @typedef {import('./shell-parser.mjs').Word} Word */
/**
 * @typedef {{
 *   dialect: Dialect,
 *   script: readonly Item[],
 *   cwds: string[] | null,
 *   scratch: string | null,
 *   production: boolean,
 *   gitEnvironment: boolean,
 *   depth: number,
 *   verdicts: Verdict[],
 * }} Scope
 */

const set = (/** @type {string} */ names) => new Set(names.split(' '));

const READ_ONLY_GIT = set(
  'blame branch cat-file check-attr check-ignore describe diff grep help log ls-files ls-tree merge-base name-rev rev-list rev-parse shortlog show status version',
);
const GIT_FLAGS = set(
  '--bare --help --literal-pathspecs --no-optional-locks --no-pager --no-replace-objects --paginate --version -P -h -p -v',
);
const BRANCH_LISTING = set(
  '--all --color --list --no-color --remotes --show-current --verbose -a -r -v -vv',
);
const GH_READS = set('checks diff list status view watch');
const SHELLS = set('bash dash ksh sh zsh');
const INTERPRETERS = set('bun deno node nodejs perl py python python3 ruby');
const DOWNLOADERS = set('curl invoke-restmethod invoke-webrequest irm iwr wget');
const PRINTERS = set('echo printf write-host write-output');
const NAMES_ONLY = set(
  '[ [[ del dir erase get-childitem ls printf rd remove-item rimraf rm rmdir stat test test-path',
);
const DELETERS = set('del erase rd remove-item rimraf rm rmdir');
const SEARCHES = set('ag egrep fgrep findstr grep rg select-string');
const COPIERS = set('copy copy-item cp install move move-item mv robocopy xcopy');
const WRITERS = set('add-content new-item out-file set-content tee tee-object');
const DUMPERS = set('base64 cat get-content head less more nl od strings tac tail xxd');
const READERS = new Set([...DUMPERS, '.', 'awk', 'sed', 'source']);
const BUILD_OUTPUTS = set('.next .turbo coverage dist playwright-report test-results');
const WRAPPERS = set(
  '! busybox builtin call command do elif else env exec if ionice nice nohup stdbuf sudo doas then time timeout until while winpty wsl xargs',
);
const POWERSHELL_ALIASES = new Map(
  Object.entries({
    ac: 'add-content',
    cat: 'get-content',
    cd: 'set-location',
    chdir: 'set-location',
    copy: 'copy-item',
    cp: 'copy-item',
    cpi: 'copy-item',
    curl: 'invoke-webrequest',
    del: 'remove-item',
    dir: 'get-childitem',
    erase: 'remove-item',
    gc: 'get-content',
    gci: 'get-childitem',
    iex: 'invoke-expression',
    irm: 'invoke-restmethod',
    iwr: 'invoke-webrequest',
    ls: 'get-childitem',
    mi: 'move-item',
    move: 'move-item',
    mv: 'move-item',
    nal: 'set-alias',
    'new-alias': 'set-alias',
    popd: 'pop-location',
    pushd: 'set-location',
    'push-location': 'set-location',
    rd: 'remove-item',
    ri: 'remove-item',
    rm: 'remove-item',
    rmdir: 'remove-item',
    sal: 'set-alias',
    saps: 'start-process',
    sc: 'set-content',
    sl: 'set-location',
    start: 'start-process',
    type: 'get-content',
    wget: 'invoke-webrequest',
  }),
);

/**
 * @param {Scope} scope
 * @param {string} reason
 */
const deny = (scope, reason) => void scope.verdicts.push({ decision: 'deny', reason });
/**
 * @param {Scope} scope
 * @param {string} reason
 */
const ask = (scope, reason) => void scope.verdicts.push({ decision: 'ask', reason });

/** @param {readonly Word[]} words */
const texts = (words) => words.map((word) => word.text);

/** @param {Word} word */
function programName(word) {
  const base = word.text.split(/[\\/]/).at(-1) ?? '';
  if (word.dynamic && /[$%!`{]/.test(base)) return null;
  if (base.length > 1 && /[*?]/.test(base)) return null;
  return base.toLowerCase().replace(/\.(bat|cmd|com|exe|ps1)$/, '');
}

/**
 * @param {readonly Word[]} args
 * @param {ReadonlySet<string>} [valued] flags whose value is the next argument
 */
function positionals(args, valued = new Set()) {
  /** @type {Word[]} */
  const found = [];
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (!word) continue;
    if (word.text.startsWith('-') && word.text.length > 1) {
      if (valued.has(word.text)) i += 1;
    } else found.push(word);
  }
  return found;
}

/**
 * @param {string} source
 * @param {Dialect} dialect
 * @param {Scope} parent
 */
function inspectScript(source, dialect, parent) {
  if (parent.depth > 6) {
    deny(parent, 'shells are nested too deeply to check');
    return;
  }
  const script = parseShell(source, dialect);
  const scope = { ...parent, dialect, script, depth: parent.depth + 1 };
  /** @type {(string[] | null)[]} */
  const saved = [];
  for (const item of script) {
    if (item.kind === 'open') saved.push(scope.cwds);
    else if (item.kind === 'close') scope.cwds = saved.pop() ?? null;
    else inspectCommand(item, scope);
  }
  if (dialect === 'powershell') inspectDotNet(source, scope);
}

const ENV_FORM =
  'Only .env.example may be read. One write is allowed, as the whole Bash command: cp "<folder>/.env.example" "<folder>/.env", with the full path of the same existing folder twice, outside this repository';
const ENV_USE = `names a local environment file. ${ENV_FORM}`;
const ENV_WRITE = `could create, change, move or delete a local environment file. ${ENV_FORM}`;

/**
 * @param {string} source
 * @param {Scope} scope
 */
function inspectDotNet(source, scope) {
  if (
    /(::\s*(Append|Copy|Create|Delete|Move|New|Open|Read|Replace|Write)\w*\s*\([^)]*|\bNew-Object\b[^;|\n]*)\.env(?!\.example)\b/i.test(
      source,
    )
  ) {
    deny(scope, ENV_USE);
  }
  if (/\[[\w.]*(File|Directory)\]::\s*Delete\s*\(/i.test(source)) {
    ask(scope, 'deletes files through .NET, where the target cannot be checked');
  }
}

/**
 * Hands a command that another program will run to the same checks.
 * @param {readonly Word[]} words
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectNested(words, command, scope) {
  if (words.length === 0) return;
  inspectCommand({ ...command, words: [...words], redirects: [], heredocs: [] }, scope);
}

/**
 * @param {string} name
 * @param {Word | undefined} value
 * @param {Scope} scope
 */
function inspectAssignment(name, value, scope) {
  const variable = name.replace(/^\$?(env:)?/i, '').toUpperCase();
  const text = value?.text ?? '';
  inspectDatabaseUrls([text], scope);
  if (RELEASE_AGE.test(variable)) deny(scope, 'overrides the pnpm release-age gate (ADR 0009)');
  if (variable === 'UPDATE_SNAPSHOT') ask(scope, 'rewrites snapshots; Gate A review comes first');
  if (variable === 'NODE_ENV' && text === 'production') scope.production = true;
  if (variable.startsWith('GIT_')) scope.gitEnvironment = true;
  if (value && namesEnvFile(value, scope.dialect)) deny(scope, ENV_USE);
  if (!/^(DATABASE(_ADMIN)?_URL|PGHOST(ADDR)?)$/.test(variable) || text === '') return;
  if (value?.dynamic === true) deny(scope, `sets ${variable} to a value that cannot be checked`);
  else if (variable.startsWith('PG') && !isLoopback(text)) {
    deny(scope, 'points a database client at a host that is not this machine');
  }
}

/**
 * @param {Word[]} words
 * @param {Scope} scope
 */
function takeAssignments(words, scope) {
  if (scope.dialect === 'powershell') {
    const [target, operator] = words;
    if (target?.text.startsWith('$') && (operator?.text === '=' || operator?.text === '+=')) {
      inspectAssignment(target.text, words[2], scope);
      words.splice(0, 2);
    }
    return;
  }
  for (let word = words[0]; word && !word.startsQuoted; word = words[0]) {
    const match = /^([A-Za-z_]\w*)(\[[^\]]*\])?\+?=(.*)$/s.exec(word.text);
    if (!match) return;
    inspectAssignment(match[1] ?? '', { ...word, text: match[3] ?? '' }, scope);
    words.shift();
  }
}

/**
 * @param {Word[]} words
 * @param {Scope} scope
 * @returns {boolean} whether more arguments arrive on standard input
 */
function stripWrappers(words, scope) {
  let fromInput = false;
  for (let head = words[0]; head; head = words[0]) {
    const name = programName(head);
    if (name === null || !WRAPPERS.has(name)) return fromInput;
    if (name === 'command' && /^-[vV]$/.test(words[1]?.text ?? '')) {
      words.length = 0;
      return fromInput;
    }
    words.shift();
    if (name === 'xargs') {
      fromInput = true;
      while (words[0]?.text.startsWith('-')) {
        const flag = words.shift()?.text ?? '';
        if (/^-[IinPdEsL]$/.test(flag)) words.shift();
      }
    } else if (
      ['env', 'sudo', 'doas', 'nice', 'timeout', 'stdbuf', 'ionice', 'wsl'].includes(name)
    ) {
      while (words[0]?.text.startsWith('-')) {
        const flag = words.shift()?.text ?? '';
        if (/^(-[uncdk]|--user|--unset|--distribution)$/.test(flag)) words.shift();
      }
      if (name === 'timeout') words.shift();
      takeAssignments(words, scope);
    }
  }
  return fromInput;
}

/** @param {string} host */
const isLoopback = (host) => /^(localhost|127(\.\d+){3}|::1|\[::1\])?$/i.test(host);

/**
 * @param {readonly string[]} values
 * @param {Scope} scope
 */
function inspectDatabaseUrls(values, scope) {
  for (const value of values) {
    for (const match of value.matchAll(/postgres(?:ql)?:\/\/([^/?#\s"']*)/gi)) {
      const authority = (match[1] ?? '').split('@').at(-1) ?? '';
      const host = authority.startsWith('[')
        ? authority.slice(0, authority.indexOf(']') + 1)
        : (authority.split(':')[0] ?? '');
      if (!isLoopback(host)) deny(scope, 'uses a database URL whose host is not this machine');
    }
  }
}

/**
 * @param {Word} target
 * @param {Scope} scope
 */
function inspectOverwrite(target, scope) {
  if (namesEnvFile(target, scope.dialect)) deny(scope, ENV_WRITE);
}

/**
 * @param {string} text a path as written in the command
 * @param {string} name the file it must end in
 * @returns {string | null} the normalized folder, or null when it depends on anything else
 */
function folderOf(text, name) {
  const windows = process.platform === 'win32';
  if (/[*?[\]{}~]/.test(text) || (!windows && text.includes('\\'))) return null;
  const slashed = text.replaceAll('\\', '/');
  if (!slashed.endsWith(`/${name}`)) return null;
  const folder = slashed.slice(0, -name.length - 1);
  const full = windows ? /^([a-z]:|\/[a-z])\/[^/]/i : /^\/(?!proc\/)[^/]/;
  if (!full.test(folder) || folder.split('/').some((part) => part === '..')) return null;
  return normalizePath(folder);
}

/**
 * An existing folder that no link leads back from into this repository.
 * @param {string} folder
 */
function isOutsideRepository(folder) {
  try {
    const real = normalizePath(realpathSync.native(folder));
    const root = normalizePath(realpathSync.native(REPO_ROOT));
    const target = lstatSync(`${folder}/.env`, { throwIfNoEntry: false });
    return (
      statSync(real).isDirectory() && !isInside(root, real) && target?.isSymbolicLink() !== true
    );
  } catch {
    return false;
  }
}

/**
 * The one allowed way to write a local environment file, for a clean copy: a relative path would
 * depend on where the shell stands, and a chain on what ran before it.
 * @param {Command} command
 * @param {Scope} scope
 */
function isCleanCopyForm(command, scope) {
  const { words, redirects, heredocs, next } = command;
  const [program, source, target] = words;
  if (
    scope.depth !== 1 ||
    scope.dialect !== 'bash' ||
    scope.script.length !== 1 ||
    scope.script[0] !== command ||
    next !== '' ||
    redirects.length > 0 ||
    heredocs.length > 0 ||
    words.length !== 3 ||
    words.some((word) => word.dynamic) ||
    program?.text !== 'cp' ||
    source?.startsQuoted !== true ||
    target?.startsQuoted !== true
  ) {
    return false;
  }
  const folder = folderOf(target.text, '.env');
  return (
    folder !== null &&
    folder === folderOf(source.text, '.env.example') &&
    isOutsideRepository(folder)
  );
}

/**
 * @param {Word} word
 * @param {Dialect} dialect
 */
function namesEnvFile(word, dialect) {
  const { text } = word;
  if (!word.startsQuoted && /\{.*\}/.test(text) && /\.env(?!\.example)\b/i.test(text)) return true;
  const candidates = [
    text,
    text.slice(text.lastIndexOf('=') + 1),
    text.replace(/^@/, ''),
    text.replace(/^-\w/, ''),
    text.replace(/^[a-z]:/i, ''),
  ];
  const revision = /^(?![a-z]:)[^:]+:(.+)$/i.exec(text)?.[1];
  if (revision !== undefined) candidates.push(revision);
  return candidates.some((candidate) => {
    if (isSecretEnvFile(candidate)) return true;
    const name = candidate.split(/[\\/]/).at(-1) ?? '';
    if (!/[*?[]/.test(name)) return false;
    // In Bash a leading dot has to be written out; elsewhere `*.env` finds the file too.
    if (!name.startsWith('.') && (dialect === 'bash' || !/[a-z]/i.test(name))) return false;
    const pattern = name
      .replace(/[.+^${}()|\\]/g, '\\$&')
      .replaceAll('*', '.*')
      .replaceAll('?', '.');
    return ['.env', '.env.local'].some((file) => new RegExp(`^${pattern}$`, 'i').test(file));
  });
}

/** @param {Word} word */
const hasUnknownName = (word) =>
  word.dynamic && /[$%`]/.test(word.text.split(/[\\/]/).at(-1) ?? '');

/**
 * A file name held in a variable could be a local environment file.
 * @param {string} name
 * @param {readonly Word[]} sources
 * @param {boolean} fromInput
 * @param {Scope} scope
 */
function inspectUnknownSources(name, sources, fromInput, scope) {
  if (!READERS.has(name) && !COPIERS.has(name)) return;
  if (fromInput && DUMPERS.has(name))
    ask(scope, 'reads files whose names arrive from another command');
  const valued = set(
    '-Delimiter -Encoding -First -Last -Tail -TotalCount -c -n -v --bytes --lines',
  );
  const files = positionals(sources, valued);
  if ((name === 'awk' || name === 'sed') && !sources.some((a) => /^-[ef]/.test(a.text))) {
    files.shift();
  }
  if (files.some(hasUnknownName)) ask(scope, 'reads a file whose name cannot be determined');
}

/**
 * @param {string} name
 * @param {readonly Word[]} args
 * @param {boolean} fromInput
 * @param {Scope} scope
 */
function inspectEnvFiles(name, args, fromInput, scope) {
  if (NAMES_ONLY.has(name) || PRINTERS.has(name)) return;
  if (name === 'git' && args.some((a) => ['check-ignore', 'ls-files', 'status'].includes(a.text))) {
    return;
  }
  let sources = [...args];
  if (SEARCHES.has(name) && !args.some((a) => /^(-e|-f|--regexp|-pattern)/i.test(a.text))) {
    const pattern = positionals(args)[0];
    sources = sources.filter((word) => word !== pattern);
  }
  if (COPIERS.has(name)) {
    const named = args.findIndex((a) => /^-destination$/i.test(a.text));
    const plain = positionals(args);
    const destination =
      named === -1 ? (plain.length > 1 ? plain.at(-1) : undefined) : args[named + 1];
    if (destination) inspectOverwrite(destination, scope);
    sources = sources.filter((word) => word !== destination);
  }
  if (WRITERS.has(name)) {
    for (const word of args) inspectOverwrite(word, scope);
    return;
  }
  inspectUnknownSources(name, sources, fromInput, scope);
  if (sources.some((word) => namesEnvFile(word, scope.dialect))) deny(scope, ENV_USE);
  const writesFromScript =
    name === 'sed'
      ? /(^|[\s;}/])w\s*[^\s;]*\.env(?!\.example)\b/i
      : name === 'awk'
        ? />\s*"[^"]*\.env(?!\.example)\b/i
        : null;
  if (writesFromScript !== null && texts(args).some((text) => writesFromScript.test(text))) {
    deny(scope, ENV_WRITE);
  }
}

/**
 * Targets that only show further up the line: a name that arrives through a pipe, or a copy of the
 * example to a name held in a variable.
 * @param {string} name
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {boolean} fromInput
 * @param {Scope} scope
 */
function inspectEnvTargets(name, command, args, fromInput, scope) {
  /** @type {Word[]} */
  const upstream = [];
  for (let from = command.pipedFrom; from; from = from.pipedFrom) upstream.push(...from.words);
  const takesNames =
    fromInput || DELETERS.has(name) || COPIERS.has(name) || ['%', 'foreach-object'].includes(name);
  if (takesNames && upstream.some((word) => namesEnvFile(word, scope.dialect))) {
    deny(scope, ENV_WRITE);
  }
  const targets = command.redirects
    .filter(({ op }) => op.startsWith('>'))
    .map(({ target }) => target);
  if (COPIERS.has(name) || WRITERS.has(name)) targets.push(...args);
  if (
    targets.some(hasUnknownName) &&
    [...upstream, ...args].some((word) => fileName(word.text) === '.env.example')
  ) {
    deny(scope, ENV_WRITE);
  }
}

/**
 * @param {string} name
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {Scope} scope
 */
function inspectWorkspaceWrite(name, command, args, scope) {
  if (SEARCHES.has(name) || name === 'get-content' || name === 'cat' || name === 'git') return;
  const all = [
    ...texts(args),
    ...texts(command.redirects.map((r) => r.target)),
    ...command.heredocs,
  ];
  const upstream = command.pipedFrom ? texts(command.pipedFrom.words) : [];
  if (
    all.some((text) => fileName(text) === 'pnpm-workspace.yaml') &&
    [...all, ...upstream].some((text) => RELEASE_AGE.test(text))
  ) {
    deny(scope, 'writes a release-age setting into pnpm-workspace.yaml (ADR 0009)');
  }
}

/**
 * @param {string} name
 * @param {readonly Word[]} args
 */
function readsCodeFromInput(name, args) {
  const flags = texts(args).map((text) => text.toLowerCase());
  if (SHELLS.has(name)) {
    if (flags.some((flag) => /^-[a-z]*c$/.test(flag))) return false;
    return flags.includes('-s') || positionals(args).length === 0;
  }
  if (name === 'cmd') return !flags.some((flag) => /^\/\/?[ck]/.test(flag));
  if (name === 'powershell' || name === 'pwsh') {
    return flags.every((flag) => flag === '-' || /^-(nol|nop|noni|noe|c$|command$)/.test(flag));
  }
  if (!INTERPRETERS.has(name)) return false;
  if (flags.some((flag) => /^(-c|-e|-p|-m|--eval|--print)$/.test(flag))) return false;
  return positionals(args).every((word) => word.text === '-');
}

/**
 * @param {string} name
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {Scope} scope
 */
function inspectInput(name, command, args, scope) {
  const runsCode =
    SHELLS.has(name) || INTERPRETERS.has(name) || ['cmd', 'powershell', 'pwsh'].includes(name);
  if (!runsCode) return;
  for (let from = command.pipedFrom; from; from = from.pipedFrom) {
    const source = from.words[0] ? programName(from.words[0]) : null;
    if (source !== null && DOWNLOADERS.has(source)) {
      deny(scope, 'pipes a download into a shell or interpreter');
    }
  }
  if (!readsCodeFromInput(name, args)) return;
  if (command.pipedFrom) {
    deny(scope, 'pipes text into a shell or interpreter, so what runs cannot be checked');
    return;
  }
  const hereString = command.redirects.find((redirect) => redirect.op === '<<<')?.target;
  if (hereString?.dynamic === true) deny(scope, 'feeds a shell text that cannot be checked');
  const bodies = [...command.heredocs, ...(hereString ? [hereString.text] : [])];
  for (const body of bodies) {
    if (SHELLS.has(name)) inspectScript(body, 'bash', scope);
    else if (INTERPRETERS.has(name)) inspectInlineCode(body, scope);
    else inspectScript(body, name === 'cmd' ? 'cmd' : 'powershell', scope);
  }
}

/**
 * @param {string} code
 * @param {Scope} scope
 */
function inspectInlineCode(code, scope) {
  if (
    /child_process|\b(execSync|execFileSync|spawnSync|shell_exec)\b|\b(spawn|system|popen)\s*\(|\bsubprocess\b/.test(
      code,
    )
  ) {
    deny(scope, 'inline code starts other processes, so what runs cannot be checked');
  }
  if (/\b(rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|rmtree)\s*\(|\bos\.remove\b/.test(code)) {
    ask(scope, 'inline code deletes files');
  }
  if (/(^|[^\w$.])\.env(?!\.example\b)(\.[\w-]+)*(?![\w])/i.test(code)) deny(scope, ENV_USE);
  inspectDatabaseUrls([code], scope);
}

const ARCHIVE_FORM =
  'git archive runs only as `git archive <commit sha> | tar -x -C <directory>` or `git archive --output=<file> <commit sha>`, into the scratchpad, with nothing chained (ADR 0014, D12)';
const COMMIT_SHA = /^[0-9a-f]{7,40}$/;

/**
 * @param {Word} word
 * @param {Scope} scope
 */
function isInScratch(word, scope) {
  const { scratch, cwds } = scope;
  if (word.dynamic || scratch === null || word.text.split(/[\\/]/).includes('..')) return false;
  if (isAbsolutePath(word.text)) return isInside(scratch, normalizePath(word.text));
  return (
    cwds !== null &&
    cwds.length > 0 &&
    cwds.every((cwd) => isInside(scratch, resolvePath(cwd, word.text)))
  );
}

/**
 * `tar` reading the archive from standard input and writing below one scratch directory.
 * @param {Command} tar
 * @param {Scope} scope
 */
function isScratchExtraction(tar, scope) {
  const [head, ...args] = tar.words;
  if (!head || programName(head) !== 'tar' || tar.redirects.length > 0) return false;
  let extracts = false;
  /** @type {Word | null} */
  let directory = null;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (!word || word.dynamic) return false;
    const { text } = word;
    if (/^-?xf?$/.test(text) || text === '-f') {
      extracts ||= text.includes('x');
      if (text.endsWith('f')) {
        i += 1;
        if (args[i]?.text !== '-') return false;
      }
    } else if ((text === '-C' || text === '--directory') && directory === null) {
      i += 1;
      directory = args[i] ?? null;
      if (directory === null) return false;
    } else if (text.startsWith('--directory=') && directory === null) {
      directory = { ...word, text: text.slice('--directory='.length) };
    } else return false;
  }
  return extracts && directory !== null && isInScratch(directory, scope);
}

/**
 * The one allowed form of `git archive`: one commit, written or extracted inside the scratchpad,
 * as the whole command line.
 * @param {readonly Word[]} args the words after `archive`
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectArchive(args, command, scope) {
  const { script } = scope;
  const [first, second, ...more] = script;
  const head = command.words[0];
  if (
    scope.depth !== 1 ||
    first !== command ||
    more.length > 0 ||
    !head ||
    programName(head) !== 'git' ||
    command.redirects.length > 0 ||
    command.heredocs.length > 0
  ) {
    deny(scope, ARCHIVE_FORM);
    return;
  }
  /** @type {Word | null} */
  let output = null;
  let commits = 0;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (!word || word.dynamic) {
      deny(scope, ARCHIVE_FORM);
      return;
    }
    if (word.text === '--format=tar') continue;
    if ((word.text === '-o' || word.text === '--output') && output === null) {
      i += 1;
      output = args[i] ?? null;
    } else if (word.text.startsWith('--output=') && output === null) {
      output = { ...word, text: word.text.slice('--output='.length) };
    } else if (COMMIT_SHA.test(word.text)) commits += 1;
    else {
      deny(scope, ARCHIVE_FORM);
      return;
    }
  }
  const written =
    output !== null && second === undefined && command.next === '' && isInScratch(output, scope);
  const extracted =
    output === null &&
    second?.kind === 'command' &&
    second.pipedFrom === command &&
    second.next === '' &&
    isScratchExtraction(second, scope);
  if (commits !== 1 || !(written || extracted)) deny(scope, ARCHIVE_FORM);
}

/**
 * @param {readonly Word[]} args
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectGit(args, command, scope) {
  if (scope.gitEnvironment)
    deny(scope, 'runs git with GIT_ variables, which can change what it runs');
  let i = 0;
  for (; args[i]?.text.startsWith('-'); i += 1) {
    const flag = args[i]?.text ?? '';
    if (flag === '-C') i += 1;
    else if (!GIT_FLAGS.has(flag)) {
      deny(scope, `git option ${flag.split('=')[0] ?? flag} is not allowed`);
      return;
    }
  }
  const subcommand = args[i];
  if (!subcommand) return;
  if (subcommand.text === 'archive' && !subcommand.dynamic) {
    if (i === 0) inspectArchive(args.slice(1), command, scope);
    else deny(scope, ARCHIVE_FORM);
    return;
  }
  const rest = texts(args.slice(i + 1));
  if (subcommand.dynamic || !READ_ONLY_GIT.has(subcommand.text)) {
    deny(
      scope,
      'only read-only git runs here. The owner runs every other git command: give them a commit plan',
    );
    return;
  }
  if (rest.some((a) => /^--(output|ext-diff|no-verify|open-files-in-pager)(=|$)/.test(a))) {
    deny(scope, 'this git option writes a file or runs another program');
  }
  if (subcommand.text === 'grep' && rest.some((a) => a.startsWith('-O'))) {
    deny(scope, 'git grep -O runs another program');
  }
  if (subcommand.text !== 'branch') return;
  const filtered = rest.some((a) => /^(--list|--contains|--merged|--no-merged)$/.test(a));
  const writes = rest.some((a) =>
    a.startsWith('-')
      ? !BRANCH_LISTING.has(a) && !/^--(contains|merged|no-merged)$/.test(a)
      : !filtered,
  );
  if (writes) deny(scope, 'only listing forms of git branch are read-only');
}

/**
 * @param {readonly Word[]} args
 * @param {Scope} scope
 */
function inspectGitHub(args, scope) {
  const [group, verb] = texts(positionals(args, set('-r --repo -R')));
  const flags = texts(args);
  if (
    flags.includes('--show-token') ||
    (group === 'auth' && (verb === 'token' || flags.includes('-t')))
  ) {
    deny(scope, 'prints a credential');
  } else if (group === undefined || ['help', 'search', 'status', 'version'].includes(group)) {
    return;
  } else if (group === 'api') {
    const method = flags[flags.findIndex((f) => f === '-X' || f === '--method') + 1];
    const named = flags.some((f) => f === '-X' || f === '--method');
    if (
      (named && method?.toUpperCase() !== 'GET') ||
      flags.some((f) => /^(-f|-F|--field|--raw-field|--input|--method=(?!GET))/.test(f))
    ) {
      ask(scope, 'sends a GitHub API request that can write');
    }
  } else if (verb === undefined || !GH_READS.has(verb)) {
    ask(scope, 'this gh command can change something on GitHub');
  }
}

/**
 * @param {string} script
 * @param {readonly string[]} rest
 * @param {Scope} scope
 */
function inspectScriptName(script, rest, scope) {
  if (script.startsWith('db:') && (scope.production || rest.includes('NODE_ENV=production'))) {
    deny(scope, 'runs a database script against production');
  }
  if (script === 'db:reset') ask(scope, 'db:reset destroys all local data');
  if (script === 'db:migrate')
    ask(scope, 'db:migrate changes the database and the application role');
  if (script.startsWith('test') && updatesSnapshots(rest)) {
    ask(scope, 'rewrites snapshots; Gate A review comes first');
  }
}

/** @param {readonly string[]} args */
const updatesSnapshots = (args) =>
  args.some((a) => /^(-u|--update|--updateSnapshot|--update-snapshots)(=|$)/.test(a));

/**
 * @param {readonly Word[]} args
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectPnpm(args, command, scope) {
  if (texts(args).some((a) => RELEASE_AGE.test(a))) {
    deny(scope, 'overrides the pnpm release-age gate (ADR 0009)');
  }
  const valued = set('-C --dir -F --filter --filter-prod --loglevel --reporter');
  let i = 0;
  for (; args[i]?.text.startsWith('-'); i += 1) {
    if (valued.has(args[i]?.text ?? '')) i += 1;
  }
  const subcommand = args[i];
  if (!subcommand) return;
  if (subcommand.dynamic) {
    deny(scope, 'the pnpm command cannot be determined');
    return;
  }
  const rest = args.slice(i + 1);
  const name = subcommand.text;
  if (['add', 'i', 'install', 'up', 'update', 'upgrade'].includes(name)) {
    const specs = positionals(rest, valued);
    if (specs.some((spec) => spec.dynamic || /^(@[^/@]+\/)?[^@]+@.+/.test(spec.text))) {
      ask(
        scope,
        'names a version. The release-age gate can silently write an exclusion for a young one; ADR 0009 allows only an older version',
      );
    }
  } else if (['remove', 'rm', 'un', 'uninstall', 'dlx', 'create'].includes(name)) {
    ask(scope, `pnpm ${name} changes dependencies or runs downloaded code`);
  } else if (name === 'exec') {
    const shell = rest.findIndex((a) => a.text === '-c' || a.text === '--shell-mode');
    if (shell === -1) {
      const start = rest.findIndex((a) => !a.text.startsWith('-'));
      if (start !== -1) inspectNested(rest.slice(start), command, scope);
    } else inspectScript(texts(rest.slice(shell + 1)).join(' '), scope.dialect, scope);
  } else if (name === 'run') {
    const [script, ...others] = texts(positionals(rest, valued));
    if (script !== undefined) inspectScriptName(script, [...others, ...texts(rest)], scope);
  } else if (
    ['drizzle-kit', 'git', 'node', 'rimraf', 'rm', 'tsx', 'turbo', 'vitest', 'playwright'].includes(
      name,
    )
  ) {
    inspectNested(args.slice(i), command, scope);
  } else {
    inspectScriptName(name, texts(rest), scope);
  }
}

/**
 * @param {string} name
 * @param {readonly Word[]} args
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectOtherPackageManager(name, args, command, scope) {
  if (texts(args).some((a) => RELEASE_AGE.test(a))) deny(scope, 'overrides the release-age gate');
  const [subcommand, script] = texts(positionals(args));
  const installs = set('add ci i install link remove rm un uninstall up update upgrade');
  if (subcommand === undefined ? name === 'yarn' && args.length === 0 : installs.has(subcommand)) {
    deny(scope, `this repository installs with pnpm only, not ${name}`);
  } else if (subcommand === 'exec' || subcommand === 'dlx' || subcommand === 'x') {
    ask(scope, `${name} ${subcommand} runs downloaded code`);
    inspectNested(positionals(args).slice(1), command, scope);
  } else if (subcommand === 'run' && script !== undefined) {
    inspectScriptName(script, texts(args), scope);
  }
}

/**
 * @param {string} directory
 * @param {Scope} scope
 * @returns {Verdict | null}
 */
function judgeDeletion(directory, scope) {
  const relative = relativeToRoot(directory);
  const segments = directory.toLowerCase().split('/');
  if (
    /^([a-z]:)?\/?$/i.test(directory) ||
    /^([a-z]:)?\/(home|users)(\/[^/]+)?$/i.test(directory) ||
    directory === '/root' ||
    isInside(directory, REPO_ROOT) ||
    segments.includes('.git')
  ) {
    return {
      decision: 'deny',
      reason: 'recursively deletes the repository, .git, a home directory or a drive root',
    };
  }
  if (scope.scratch !== null && isInside(scope.scratch, directory)) return null;
  const parts = relative?.split('/') ?? [];
  if (parts.some((part) => BUILD_OUTPUTS.has(part)) || relative?.includes('node_modules/.cache')) {
    return null;
  }
  return {
    decision: 'ask',
    reason: 'recursively deletes something that is not a build output or in the scratch directory',
  };
}

/**
 * @param {Word} target
 * @param {Scope} scope
 */
function inspectDeletionTarget(target, scope) {
  const text = target.text.replaceAll('\\', '/');
  if (target.dynamic) {
    deny(scope, 'recursively deletes a path that cannot be determined. Write the path out');
    return;
  }
  if (
    /^(\.\/)?(\*|\.\*|\*\.\*|\*\*|\.\[!\.\]\*)\/?$/.test(text) ||
    /(^|\/)\.\.\/?\*?$/.test(text)
  ) {
    deny(scope, 'recursively deletes a bare wildcard or a parent directory');
    return;
  }
  if (text.startsWith('~')) {
    if (/^~[^/]*\/?\*?$/.test(text)) deny(scope, 'recursively deletes a home directory');
    else ask(scope, 'recursively deletes inside a home directory');
    return;
  }
  const segments = text.split('/');
  const first = segments.findIndex((segment) => /[*?[]/.test(segment));
  const fixed =
    first === -1 ? text : segments.slice(0, first).join('/') || (text.startsWith('/') ? '/' : '.');
  const pattern = first === -1 ? '' : (segments[first] ?? '');
  if (pattern.startsWith('.g')) {
    deny(scope, 'recursively deletes a pattern that can match .git');
    return;
  }
  if (!isAbsolutePath(fixed) && scope.cwds === null) {
    deny(scope, 'recursively deletes a relative path from an unknown directory. Use a full path');
    return;
  }
  const bases = isAbsolutePath(fixed) ? [''] : (scope.cwds ?? []);
  for (const base of bases) {
    const verdict = judgeDeletion(
      base === '' ? normalizePath(fixed) : resolvePath(base, fixed),
      scope,
    );
    if (!verdict) continue;
    const everything = first === -1 || /^\*+$/.test(pattern);
    if (everything) scope.verdicts.push(verdict);
    else ask(scope, 'recursively deletes files matching a pattern');
  }
}

/**
 * @param {string} name
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {boolean} fromInput
 * @param {Scope} scope
 */
function inspectDeletion(name, command, args, fromInput, scope) {
  /** @type {Word[]} */
  const targets = [];
  let recursive = name === 'rimraf';
  let literal = false;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (!word) continue;
    const flag = word.text.toLowerCase();
    if (scope.dialect === 'cmd' && /^\/[a-z](:.*)?$/.test(flag)) {
      recursive ||= flag === '/s';
    } else if (!literal && flag === '--') {
      literal = true;
    } else if (!literal && flag.startsWith('-')) {
      const option = flag.slice(1).split(':')[0] ?? '';
      if (scope.dialect === 'powershell') {
        recursive ||= option !== '' && ('recurse'.startsWith(option) || /^(rf|fr)$/.test(option));
        if (
          /^(erroraction|ea|errorvariable|include|exclude|filter)$/.test(option) &&
          !flag.includes(':')
        ) {
          i += 1;
        }
      } else recursive ||= flag === '--recursive' || /^-[a-z]*r/.test(flag);
    } else targets.push(word);
  }
  const attached = args.filter((word) => /^-[a-z]+:/i.test(word.text));
  for (const target of [...targets, ...attached]) inspectOverwrite(target, scope);
  const piped = command.pipedFrom;
  const upstreamRecurses = piped?.words.some((word) =>
    /^-r(e|ec|ecu|ecur|ecurs|ecurse)?$/i.test(word.text),
  );
  if (targets.length === 0 && (fromInput || piped)) {
    if (recursive || upstreamRecurses === true) {
      deny(scope, 'recursively deletes paths that arrive from another command');
    } else ask(scope, 'deletes paths that arrive from another command');
  } else if (recursive) {
    if (fromInput) deny(scope, 'recursively deletes paths that arrive from another command');
    for (const target of targets) inspectDeletionTarget(target, scope);
  }
}

/**
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {Scope} scope
 */
function inspectFind(command, args, scope) {
  const end = args.findIndex((a) => /^[-!(]/.test(a.text));
  const starts = args.slice(0, end === -1 ? args.length : end);
  const actions = args.slice(starts.length);
  let deletes = actions.some((a) => a.text === '-delete');
  for (let i = 0; i < actions.length; i += 1) {
    if (!/^-(exec|execdir|ok|okdir)$/.test(actions[i]?.text ?? '')) continue;
    const stop = actions.findIndex((a, at) => at > i && (a.text === ';' || a.text === '+'));
    const inner = actions.slice(i + 1, stop === -1 ? actions.length : stop);
    const program = inner[0] ? programName(inner[0]) : null;
    if (program === 'rm' || program === 'rmdir') deletes = true;
    else inspectNested(inner, command, scope);
  }
  const acts = deletes || actions.some((a) => /^-(exec|execdir|ok|okdir)$/.test(a.text));
  // find matches a leading dot with `*`, unlike the shell.
  if (acts && actions.some((a) => namesEnvFile(a, 'powershell'))) deny(scope, ENV_WRITE);
  if (!deletes) return;
  if (actions.some((a) => /^-(i?name|i?path|i?regex|newer|mtime|empty)$/.test(a.text))) {
    ask(scope, 'deletes the files find matches');
    return;
  }
  const roots = starts.length > 0 ? starts : [{ text: '.', dynamic: false, startsQuoted: false }];
  for (const root of roots) inspectDeletionTarget(root, scope);
}

/**
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {Scope} scope
 */
function changeDirectory(command, args, scope) {
  const target = positionals(args).find((word) => !/^\/d$/i.test(word.text));
  if (!target || target.dynamic || target.text === '-' || target.text.startsWith('~')) {
    scope.cwds = null;
    return;
  }
  if (isAbsolutePath(target.text)) {
    const next = normalizePath(target.text);
    scope.cwds =
      existsSync(next) || command.next === '&&' || !scope.cwds ? [next] : [...scope.cwds, next];
    return;
  }
  if (!scope.cwds) return;
  scope.cwds = scope.cwds.flatMap((cwd) => {
    const next = resolvePath(cwd, target.text);
    return existsSync(next) || command.next === '&&' ? [next] : [cwd, next];
  });
}

/**
 * @param {readonly Word[]} rest
 * @param {Dialect} dialect
 * @param {Scope} scope
 */
function inspectShellArgument(rest, dialect, scope) {
  if (rest.some((word) => word.dynamic)) {
    deny(scope, 'passes a shell a command that cannot be determined');
    return;
  }
  const source =
    rest.length === 1
      ? (rest[0]?.text ?? '')
      : texts(rest)
          .map((text) => (/\s/.test(text) ? `"${text}"` : text))
          .join(' ');
  inspectScript(source, dialect, scope);
}

/**
 * @param {string} name
 * @param {readonly Word[]} args
 * @param {Scope} scope
 */
function inspectShell(name, args, scope) {
  if (SHELLS.has(name)) {
    const at = args.findIndex((a) => /^-[a-z]*c$/.test(a.text));
    if (at === -1) {
      if (positionals(args)[0]?.dynamic === true)
        deny(scope, 'runs a script that cannot be determined');
      return;
    }
    const script = positionals(args.slice(at + 1))[0];
    if (script) inspectShellArgument([script], 'bash', scope);
    return;
  }
  if (name === 'cmd') {
    const at = args.findIndex((a) => /^\/\/?[ck]/i.test(a.text));
    const flag = args[at];
    if (!flag) return;
    const attached = flag.text.replace(/^\/\/?[ck]/i, '');
    const rest = args.slice(at + 1);
    inspectShellArgument(
      attached === '' ? rest : [{ ...flag, text: attached }, ...rest],
      'cmd',
      scope,
    );
    return;
  }
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i]?.text.toLowerCase() ?? '';
    if (!/^[-/]./.test(flag)) {
      if (!flag.endsWith('.ps1')) inspectShellArgument(args.slice(i), 'powershell', scope);
      return;
    }
    const option = flag.slice(1);
    if ('encodedcommand'.startsWith(option) || option === 'ec') {
      deny(scope, 'runs an encoded command, which cannot be checked');
      return;
    }
    if ('command'.startsWith(option)) {
      const rest = args.slice(i + 1);
      if (rest[0]?.text === '-') deny(scope, 'reads a command from input, which cannot be checked');
      else inspectShellArgument(rest, 'powershell', scope);
      return;
    }
    if ('file'.startsWith(option)) return;
    if (
      /^(ex|ep|w|v|wd|executionpolicy|windowstyle|version|workingdirectory|inputformat|outputformat|configurationname)/.test(
        option,
      )
    ) {
      i += 1;
    }
  }
}

/**
 * @param {readonly Word[]} args
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectDocker(args, command, scope) {
  const valued = set(
    '-f --file -p --project-name --env-file --profile --project-directory -H --host --context',
  );
  const plain = positionals(args, valued);
  const compose = plain[0]?.text === 'compose';
  const [verb, object] = texts(compose ? plain.slice(1) : plain);
  const flags = texts(args);
  const volumes = flags.some((f) => f === '--volumes' || /^-[a-z]*v/.test(f));
  if (compose || command.words.some((w) => programName(w) === 'docker-compose')) {
    const action = compose ? verb : plain[0]?.text;
    if (action === 'config' || action === 'convert') {
      deny(scope, 'prints the resolved configuration, including values from .env');
    } else if ((action === 'down' || action === 'rm') && volumes) {
      ask(scope, 'removes database volumes');
    } else if (action === 'exec' || action === 'run') {
      const at = args.findIndex((a) => a.text === action);
      const inner = positionals(args.slice(at + 1), set('-u --user -e --env -w --workdir'));
      const service = inner[0];
      if (service) inspectNested(args.slice(args.indexOf(service) + 1), command, scope);
    }
    return;
  }
  if (
    (verb === 'volume' && (object === 'rm' || object === 'prune')) ||
    (verb === 'system' && object === 'prune')
  ) {
    ask(scope, 'removes Docker volumes or data');
  } else if (verb === 'exec') {
    const at = args.findIndex((a) => a.text === 'exec');
    const inner = positionals(args.slice(at + 1), set('-u --user -e --env -w --workdir'));
    const container = inner[0];
    if (container) inspectNested(args.slice(args.indexOf(container) + 1), command, scope);
  }
}

/**
 * @param {string} name
 * @param {Command} command
 * @param {readonly Word[]} args
 * @param {boolean} fromInput
 * @param {Scope} scope
 */
function dispatch(name, command, args, fromInput, scope) {
  const values = texts(args);
  if (name === 'git') inspectGit(args, command, scope);
  else if (name === 'gh') inspectGitHub(args, scope);
  else if (name === 'pnpm') inspectPnpm(args, command, scope);
  else if (name === 'corepack') inspectNested(args, command, scope);
  else if (name === 'npm' || name === 'yarn' || name === 'bun') {
    inspectOtherPackageManager(name, args, command, scope);
  } else if (name === 'npx' || name === 'bunx' || name === 'pnpx') {
    ask(scope, `${name} can download and run a package`);
    const start = args.findIndex((a) => !a.text.startsWith('-'));
    if (start !== -1) inspectNested(args.slice(start), command, scope);
  } else if (
    ['del', 'erase', 'rd', 'remove-item', 'rimraf', 'rm'].includes(name) ||
    (name === 'rmdir' && scope.dialect !== 'bash')
  ) {
    inspectDeletion(name, command, args, fromInput, scope);
  } else if (name === 'find' && scope.dialect === 'bash') inspectFind(command, args, scope);
  else if (['cd', 'pushd', 'set-location'].includes(name)) changeDirectory(command, args, scope);
  else if (name === 'popd' || name === 'pop-location') scope.cwds = null;
  else if (SHELLS.has(name) || name === 'cmd' || name === 'powershell' || name === 'pwsh') {
    inspectShell(name, args, scope);
  } else if (name === 'eval') inspectShellArgument(args, 'bash', scope);
  else if (name === 'invoke-expression') deny(scope, 'runs text as code, which cannot be checked');
  else if (name === 'source' || name === '.') {
    if (args[0]?.dynamic === true) deny(scope, 'sources a script that cannot be determined');
  } else if (name === 'set-alias' || (name === 'alias' && values.some((a) => a.includes('=')))) {
    deny(scope, 'defines an alias, which would hide the command that runs');
  } else if (['declare', 'export', 'set', 'setx', 'typeset'].includes(name)) {
    for (const word of args) {
      const match = /^([A-Za-z_]\w*)=(.*)$/s.exec(word.text);
      if (match) inspectAssignment(match[1] ?? '', { ...word, text: match[2] ?? '' }, scope);
    }
  } else if (name === 'start-process' || (name === 'start' && scope.dialect === 'cmd')) {
    const guarded = set('bash cmd del git node npm pnpm powershell pwsh rd rm sh yarn');
    const hidden = args.some((a) => a.dynamic || guarded.has(programName(a) ?? ''));
    if (hidden) deny(scope, 'starts a guarded program indirectly. Run it directly');
  } else if (INTERPRETERS.has(name)) {
    const at = values.findIndex(
      (a) => /^(-c|-e|-p|-pe|--eval|--print)$/.test(a) || (name === 'deno' && a === 'eval'),
    );
    if (at !== -1) inspectInlineCode(values[at + 1] ?? '', scope);
    if (values.some((a) => /db-(migrate|reset|seed)\.ts$/.test(a))) {
      ask(scope, 'runs a database script directly');
    }
  } else if (name === 'tsx') {
    if (values.some((a) => /db-(migrate|reset|seed)\.ts$/.test(a)))
      ask(scope, 'runs a database script directly');
  } else if (name === 'docker' || name === 'docker-compose') inspectDocker(args, command, scope);
  else if (name === 'drizzle-kit') {
    if (values.some((a) => /^(drop|migrate|push)$/.test(a))) {
      deny(scope, 'migrations run only through the repository scripts (ADR 0007)');
    }
  } else if (['createdb', 'dropdb', 'dropuser', 'pg_restore', 'psql'].includes(name)) {
    const at = values.findIndex((a) => a === '-h' || a === '--host');
    const host = at === -1 ? /^--host=(.*)$/m.exec(values.join('\n'))?.[1] : values[at + 1];
    if (host !== undefined && !isLoopback(host))
      deny(scope, 'connects to a database that is not on this machine');
    else ask(scope, `${name} can change or destroy a database`);
  } else if (name === 'vitest' || name === 'playwright' || name === 'turbo') {
    if (updatesSnapshots(values)) ask(scope, 'rewrites snapshots; Gate A review comes first');
    for (const script of values.filter((a) => a.startsWith('db:')))
      inspectScriptName(script, values, scope);
  } else if (name === 'robocopy' && values.some((a) => /^\/(mir|purge)$/i.test(a))) {
    ask(scope, 'robocopy deletes files in the destination');
  }
}

/**
 * @param {Command} command
 * @param {Scope} scope
 */
function inspectCommand(command, scope) {
  if (isCleanCopyForm(command, scope)) return;
  const words = [...command.words];
  takeAssignments(words, scope);
  for (const { op, target } of command.redirects) {
    if (op.startsWith('>')) inspectOverwrite(target, scope);
    else if (op === '<' && namesEnvFile(target, scope.dialect)) deny(scope, ENV_USE);
    else if (op === '<' && hasUnknownName(target)) {
      ask(scope, 'reads a file whose name cannot be determined');
    }
  }
  const fromInput = stripWrappers(words, scope);
  let head = words[0];
  let call = command.call;
  if (scope.dialect === 'powershell' && head?.text === '.' && words.length > 1) {
    words.shift();
    head = words[0];
    call = true;
  }
  if (!head) {
    inspectWorkspaceWrite('', command, [], scope);
    return;
  }
  if (
    scope.dialect === 'powershell' &&
    !call &&
    (head.startsQuoted || /^[$[@\d+!-]/.test(head.text))
  ) {
    return;
  }
  let name = programName(head);
  if (name === null) {
    deny(scope, 'the program that would run cannot be determined. Write the command out');
    return;
  }
  if (scope.dialect === 'powershell') name = POWERSHELL_ALIASES.get(name) ?? name;
  const args = words.slice(1);
  if (!PRINTERS.has(name) && !SEARCHES.has(name)) inspectDatabaseUrls(texts(args), scope);
  inspectEnvFiles(name, args, fromInput, scope);
  inspectEnvTargets(name, command, args, fromInput, scope);
  inspectWorkspaceWrite(name, command, args, scope);
  inspectInput(name, command, args, scope);
  dispatch(name, command, args, fromInput, scope);
}

await runGuard('guard-shell', (payload) => {
  const dialects = /** @type {Record<string, Dialect>} */ ({
    Bash: 'bash',
    PowerShell: 'powershell',
  });
  const dialect = dialects[payload.tool_name];
  const { command } = payload.tool_input;
  if (dialect === undefined || typeof command !== 'string') {
    throw new Error('this is not a shell command the guard understands');
  }
  /** @type {Verdict[]} */
  const verdicts = [];
  const scratch = payload.scratchpad_dir;
  inspectScript(command, dialect, {
    dialect,
    script: [],
    cwds: [normalizePath(payload.cwd)],
    scratch: typeof scratch === 'string' && scratch !== '' ? normalizePath(scratch) : null,
    production: false,
    gitEnvironment: false,
    depth: 0,
    verdicts,
  });
  return strictest(verdicts);
});
