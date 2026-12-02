/** @typedef {'bash' | 'powershell' | 'cmd'} Dialect */
/** @typedef {{ text: string, dynamic: boolean, startsQuoted: boolean }} Word */
/** @typedef {{ op: string, target: Word }} Redirect */
/**
 * @typedef {{
 *   kind: 'command',
 *   words: Word[],
 *   redirects: Redirect[],
 *   heredocs: string[],
 *   pipedFrom: Command | null,
 *   next: string,
 *   call: boolean,
 * }} Command
 */
/** @typedef {Command | { kind: 'open' } | { kind: 'close' }} Item */
/** @typedef {{ delimiter: string, stripTabs: boolean, expands: boolean, into: string[] }} Heredoc */

const MAX_NESTING = 20;
const ESCAPE = { bash: '\\', powershell: '`', cmd: '^' };

/**
 * Splits a command line into the simple commands it would run, including those inside
 * substitutions. Quoted text and heredoc bodies stay data. Throws on anything unterminated.
 * @param {string} source
 * @param {Dialect} dialect
 * @returns {Item[]}
 */
export function parseShell(source, dialect) {
  /** @type {Item[]} */
  const items = [];
  scan(source, 0, dialect, null, items, 0);
  return items;
}

/**
 * @param {string} source
 * @param {number} start
 * @param {Dialect} dialect
 * @param {')' | '`' | null} closer
 * @param {Item[]} out
 * @param {number} depth
 * @returns {number} the index after the closer
 */
function scan(source, start, dialect, closer, out, depth) {
  if (depth > MAX_NESTING) throw new Error('commands are nested too deeply');
  /** @type {Word | null} */
  let word = null;
  /** @type {Word[]} */
  let words = [];
  /** @type {Redirect[]} */
  let redirects = [];
  /** @type {string[]} */
  let heredocs = [];
  /** @type {Heredoc[]} */
  let pending = [];
  /** @type {string | null} */
  let redirect = null;
  /** @type {Command | null} */
  let previous = null;
  let piped = false;
  let call = false;
  let parens = 0;

  /**
   * @param {string} text
   * @param {{ dynamic?: boolean, quoted?: boolean }} [flags]
   */
  const grow = (text, flags = {}) => {
    word ??= { text: '', dynamic: false, startsQuoted: flags.quoted === true };
    word.text += text;
    if (flags.dynamic === true) word.dynamic = true;
  };

  const endWord = () => {
    if (!word) return;
    if (dialect === 'bash' && !word.startsQuoted && /\{[^{}]*(,|\.\.)[^{}]*\}/.test(word.text)) {
      word.dynamic = true;
    }
    if (redirect === null) words.push(word);
    else redirects.push({ op: redirect, target: word });
    redirect = null;
    word = null;
  };

  /** A leading file descriptor, as in `2>`, belongs to the redirection. */
  const endBeforeRedirect = () => {
    if (word && /^(\d+|\*)$/.test(word.text)) word = null;
    else endWord();
  };

  /** @param {string} separator */
  const endCommand = (separator) => {
    endWord();
    if (redirect !== null) throw new Error('a redirection has no target');
    const declaresHeredoc = pending.some((heredoc) => heredoc.into === heredocs);
    if (words.length > 0 || redirects.length > 0 || heredocs.length > 0 || declaresHeredoc) {
      /** @type {Command} */
      const command = {
        kind: 'command',
        words,
        redirects,
        heredocs,
        pipedFrom: piped ? previous : null,
        next: separator,
        call,
      };
      out.push(command);
      previous = command;
      words = [];
      redirects = [];
      heredocs = [];
      piped = false;
      call = false;
    }
    if (separator === '|') piped = true;
    else if (separator !== '\n') piped = false;
  };

  /**
   * @param {string} text
   * @param {number} from index of the first character inside the substitution
   * @param {')' | '`'} end
   */
  const substitute = (text, from, end) => {
    /** @type {Item[]} */
    const inner = [];
    const after = scan(text, from, dialect, end, inner, depth + 1);
    out.push({ kind: 'open' }, ...inner, { kind: 'close' });
    return after;
  };

  /** @param {string} body text that the shell expands without running it as a command */
  const expand = (body) => {
    for (let at = 0; at < body.length; at += 1) {
      if (body[at] === ESCAPE[dialect]) at += 1;
      else if (body.startsWith('$(', at)) at = substitute(body, at + 2, ')') - 1;
      else if (dialect === 'bash' && body[at] === '`') at = substitute(body, at + 1, '`') - 1;
    }
  };

  /** @param {number} from index of the newline that ends the command line */
  const readHeredocs = (from) => {
    let position = from + 1;
    for (const heredoc of pending) {
      /** @type {string[]} */
      const lines = [];
      let closed = false;
      while (!closed && position < source.length) {
        const newline = source.indexOf('\n', position);
        const end = newline === -1 ? source.length : newline;
        const line = source.slice(position, end).replace(/\r$/, '');
        position = end + 1;
        closed = (heredoc.stripTabs ? line.replace(/^\t+/, '') : line) === heredoc.delimiter;
        if (!closed) lines.push(line);
      }
      if (!closed) throw new Error('a heredoc is not terminated');
      const body = lines.join('\n');
      heredoc.into.push(body);
      if (heredoc.expands) expand(body);
    }
    pending = [];
    return position;
  };

  /** @param {number} from index of the opening double quote */
  const readDoubleQuoted = (from) => {
    grow('', { quoted: true });
    let at = from + 1;
    while (at < source.length) {
      const char = source[at] ?? '';
      const next = source[at + 1] ?? '';
      if (char === '"') {
        if (dialect !== 'powershell' || next !== '"') return at + 1;
        grow('"');
        at += 2;
      } else if (dialect === 'bash' && char === '\\' && '$`"\\\n'.includes(next)) {
        grow(next === '\n' ? '' : next);
        at += 2;
      } else if (dialect === 'powershell' && char === '`') {
        grow(next);
        at += 2;
      } else if (dialect !== 'cmd' && char === '$' && next === '(') {
        grow('$()', { dynamic: true });
        at = substitute(source, at + 2, ')');
      } else if (dialect === 'bash' && char === '`') {
        grow('$()', { dynamic: true });
        at = substitute(source, at + 1, '`');
      } else {
        const variable = readVariable(source, at, dialect);
        grow(variable ?? char, { dynamic: variable !== null });
        at += variable?.length ?? 1;
      }
    }
    throw new Error('a quote is not terminated');
  };

  let i = start;
  while (i < source.length) {
    const char = source[i] ?? '';
    const next = source[i + 1] ?? '';
    if (closer === char && (closer === '`' || parens === 0)) {
      endCommand(char);
      if (pending.length > 0) throw new Error('a heredoc is not terminated');
      return i + 1;
    }
    if (char === ESCAPE[dialect]) {
      const continuation = /^\r?\n/.exec(source.slice(i + 1, i + 3));
      if (continuation) i += 1 + continuation[0].length;
      else {
        if (next !== '') grow(next);
        i += 2;
      }
    } else if (char === ' ' || char === '\t' || char === '\r') {
      endWord();
      i += 1;
    } else if (char === '\n') {
      endWord();
      const after = pending.length > 0 ? readHeredocs(i) : i + 1;
      endCommand('\n');
      i = after;
    } else if (char === '#' && word === null && dialect !== 'cmd') {
      const newline = source.indexOf('\n', i);
      i = newline === -1 ? source.length : newline;
    } else if (dialect === 'powershell' && char === '<' && next === '#') {
      const end = source.indexOf('#>', i + 2);
      if (end === -1) throw new Error('a block comment is not terminated');
      i = end + 2;
    } else if (dialect === 'powershell' && /^@["'][ \t]*\r?\n/.test(source.slice(i, i + 40))) {
      const from = source.indexOf('\n', i) + 1;
      const end = source.indexOf(`\n${next}@`, from - 1);
      if (end === -1) throw new Error('a here-string is not terminated');
      const body = source.slice(from, end);
      grow(body, { quoted: true, dynamic: next === '"' && body.includes('$') });
      if (next === '"') expand(body);
      i = end + 3;
    } else if (char === "'" && dialect !== 'cmd') {
      grow('', { quoted: true });
      let at = i + 1;
      for (;;) {
        const end = source.indexOf("'", at);
        if (end === -1) throw new Error('a quote is not terminated');
        grow(source.slice(at, end));
        at = end + 1;
        if (dialect !== 'powershell' || source[at] !== "'") break;
        grow("'");
        at += 1;
      }
      i = at;
    } else if (char === '"') {
      i = readDoubleQuoted(i);
    } else if (dialect === 'bash' && char === '$' && next === "'") {
      let end = i + 2;
      while (end < source.length && source[end] !== "'") end += source[end] === '\\' ? 2 : 1;
      if (end >= source.length) throw new Error('a quote is not terminated');
      const body = source.slice(i + 2, end);
      grow(body, { quoted: true, dynamic: body.includes('\\') });
      i = end + 1;
    } else if (dialect === 'bash' && char === '$' && next === '"') {
      i += 1;
    } else if (dialect === 'bash' && source.startsWith('$((', i)) {
      const end = source.indexOf('))', i + 3);
      if (end === -1) throw new Error('arithmetic is not terminated');
      grow('$(())', { dynamic: true });
      i = end + 2;
    } else if (dialect !== 'cmd' && char === '$' && next === '(') {
      grow('$()', { dynamic: true });
      i = substitute(source, i + 2, ')');
    } else if (dialect === 'bash' && char === '`') {
      grow('$()', { dynamic: true });
      i = substitute(source, i + 1, '`');
    } else if (dialect === 'bash' && (char === '<' || char === '>') && next === '(') {
      grow('$()', { dynamic: true });
      i = substitute(source, i + 2, ')');
    } else if (char === '<' || char === '>') {
      endBeforeRedirect();
      let op = char;
      i += 1;
      while (source[i] === char && op.length < 3) {
        op += char;
        i += 1;
      }
      if (dialect === 'bash' && op === '<<') {
        const declaration = /^(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|([^\s;|&<>()]+))/.exec(
          source.slice(i),
        );
        if (!declaration) throw new Error('a heredoc has no delimiter');
        const [matched, dash, single, double, bare] = declaration;
        pending.push({
          delimiter: single ?? double ?? (bare ?? '').replaceAll('\\', ''),
          stripTabs: dash === '-',
          expands: bare !== undefined && !bare.includes('\\'),
          into: heredocs,
        });
        i += matched.length;
        continue;
      }
      const duplicate = /^&(\d+|-)/.exec(source.slice(i, i + 4));
      if (duplicate) i += duplicate[0].length;
      else {
        if (source[i] === '&' || source[i] === '|') i += 1;
        redirect = op;
      }
    } else if (char === '&' && next === '>') {
      endWord();
      i += source[i + 2] === '>' ? 3 : 2;
      redirect = '>';
    } else if (char === '&' && next === '&') {
      endCommand('&&');
      i += 2;
    } else if (char === '&') {
      const callOperator =
        dialect === 'powershell' &&
        word === null &&
        (words.length === 0 || words.at(-1)?.text === '=');
      if (callOperator) call = true;
      else endCommand('&');
      i += 1;
    } else if (char === '|') {
      endCommand(next === '|' ? '||' : '|');
      i += next === '|' || next === '&' ? 2 : 1;
    } else if (char === ';' && dialect !== 'cmd') {
      endCommand(';');
      i += 1;
    } else if (char === '(') {
      if (call && words.length === 0 && word === null) grow('$()', { dynamic: true });
      endCommand('(');
      out.push({ kind: 'open' });
      parens += 1;
      i += 1;
    } else if (char === ')') {
      endCommand(')');
      if (parens > 0) {
        parens -= 1;
        out.push({ kind: 'close' });
      }
      i += 1;
    } else if (
      (char === '{' || char === '}') &&
      (dialect === 'powershell' || (dialect === 'bash' && word === null && /^(\s|;|$)/.test(next)))
    ) {
      endCommand(char);
      call = false;
      i += 1;
    } else if (dialect === 'powershell' && char === ',') {
      endWord();
      i += 1;
    } else if (dialect === 'powershell' && char === '=' && words.length === 0 && isVariable(word)) {
      endWord();
      words.push({ text: '=', dynamic: false, startsQuoted: false });
      i += 1;
    } else {
      const variable = readVariable(source, i, dialect);
      grow(variable ?? char, { dynamic: variable !== null });
      i += variable?.length ?? 1;
    }
  }
  if (closer !== null) throw new Error('a substitution is not terminated');
  endCommand('');
  if (pending.length > 0) throw new Error('a heredoc is not terminated');
  if (parens > 0) throw new Error('a parenthesis is not closed');
  return source.length;
}

/** @param {Word | null} word */
const isVariable = (word) => word?.text.startsWith('$') === true;

/**
 * @param {string} source
 * @param {number} at
 * @param {Dialect} dialect
 * @returns {string | null} the variable reference starting at `at`
 */
function readVariable(source, at, dialect) {
  const rest = source.slice(at, at + 200);
  const pattern =
    dialect === 'cmd' ? /^(%[^%\s]+%|![^!\s]+!)/ : /^\$(\{[^}]*\}|(env:)?\w+|[?@*#$!])/i;
  return pattern.exec(rest)?.[0] ?? null;
}
