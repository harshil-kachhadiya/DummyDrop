import type { Rng } from './rng';

/**
 * Compile an HTML `pattern` attribute the way browsers do (anchored, `v` flag
 * first, falling back to `u`, then no flags). Returns null if it is invalid.
 */
export function compilePattern(pattern: string): RegExp | null {
  for (const flags of ['v', 'u', '']) {
    try {
      return new RegExp(`^(?:${pattern})$`, flags);
    } catch {
      /* try the next flag set */
    }
  }
  return null;
}

/**
 * Repeats inside a repeat, like `([a-z]+ ?)+`: such a pattern can take exponentially long to refuse a text.
 */
export function isSlowPattern(pattern: string): boolean {
  return /\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)(?:[+*]|\{\d+,)/.test(pattern);
}

type Node =
  | { t: 'set'; chars: string }
  | { t: 'seq'; items: Node[] }
  | { t: 'alt'; options: Node[] }
  | { t: 'rep'; node: Node; min: number; max: number };

const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const PRINTABLE = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).join('');
const UNBOUNDED = Number.POSITIVE_INFINITY;

function classChars(esc: string): string | null {
  switch (esc) {
    case 'd':
      return '0123456789';
    case 'w':
      return `${ALNUM}_`;
    case 's':
      return ' ';
    case 'D':
      return ALNUM.replace(/[0-9]/g, '');
    case 'W':
      return '-.@!#';
    case 'S':
      return ALNUM;
    default:
      return null;
  }
}

function escapedLiteral(c: string): string {
  switch (c) {
    case 'n':
      return '\n';
    case 't':
      return '\t';
    default:
      return c;
  }
}

/** Minimal recursive-descent parser; throws on unsupported syntax. */
class Parser {
  private i = 0;
  /** Character sets required by `(?=.*[...])` lookaheads. */
  readonly required: string[] = [];

  constructor(private readonly src: string) {}

  parse(): Node {
    const n = this.alt();
    if (this.i < this.src.length) throw new Error('unbalanced');
    return n;
  }

  private alt(): Node {
    const options: Node[] = [this.seq()];
    while (this.src[this.i] === '|') {
      this.i++;
      options.push(this.seq());
    }
    return options.length === 1 ? (options[0] as Node) : { t: 'alt', options };
  }

  private seq(): Node {
    const items: Node[] = [];
    while (this.i < this.src.length && this.src[this.i] !== '|' && this.src[this.i] !== ')') {
      const atom = this.atom();
      if (atom) items.push(this.quantifier(atom));
    }
    return { t: 'seq', items };
  }

  private quantifier(node: Node): Node {
    const c = this.src[this.i];
    let min: number;
    let max: number;
    if (c === '*') {
      min = 0;
      max = UNBOUNDED;
      this.i++;
    } else if (c === '+') {
      min = 1;
      max = UNBOUNDED;
      this.i++;
    } else if (c === '?') {
      min = 0;
      max = 1;
      this.i++;
    } else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(this.src.slice(this.i));
      if (!m) return node;
      min = Number(m[1]);
      max = m[2] === undefined ? min : m[3] === '' ? UNBOUNDED : Number(m[3]);
      this.i += m[0].length;
    } else return node;
    if (this.src[this.i] === '?') this.i++; // lazy quantifier: same language
    return { t: 'rep', node, min, max };
  }

  private atom(): Node | null {
    const c = this.src.charAt(this.i++);
    switch (c) {
      case '^':
      case '$':
        return null;
      case '.':
        return { t: 'set', chars: ALNUM };
      case '(':
        return this.group();
      case '[':
        return this.charClass();
      case '\\': {
        const e = this.src.charAt(this.i++);
        const set = classChars(e);
        return { t: 'set', chars: set ?? escapedLiteral(e) };
      }
      default:
        return { t: 'set', chars: c };
    }
  }

  private group(): Node | null {
    if (this.src.startsWith('?=', this.i) || this.src.startsWith('?!', this.i)) {
      const positive = this.src.charAt(this.i + 1) === '=';
      this.i += 2;
      const start = this.i;
      const inner = this.alt();
      const text = this.src.slice(start, this.i);
      this.i++; // ')'
      if (positive) {
        const m = /^\.\*(.+)$/.exec(text);
        if (m && m[1]) this.required.push(m[1]);
      }
      void inner;
      return null;
    }
    if (this.src.startsWith('?:', this.i)) this.i += 2;
    else if (this.src.startsWith('?<', this.i) && !/^\?<[=!]/.test(this.src.slice(this.i, this.i + 3))) {
      this.i = this.src.indexOf('>', this.i) + 1;
    } else if (this.src[this.i] === '?') throw new Error('unsupported group');
    const n = this.alt();
    if (this.src[this.i] !== ')') throw new Error('unbalanced');
    this.i++;
    return n;
  }

  private charClass(): Node {
    let negate = false;
    if (this.src[this.i] === '^') {
      negate = true;
      this.i++;
    }
    let chars = '';
    let first = true;
    while (this.i < this.src.length && (this.src[this.i] !== ']' || first)) {
      first = false;
      let c = this.src.charAt(this.i++);
      if (c === '\\') {
        const e = this.src.charAt(this.i++);
        const set = classChars(e);
        if (set !== null) {
          chars += set;
          continue;
        }
        c = escapedLiteral(e);
      }
      if (this.src[this.i] === '-' && this.src[this.i + 1] !== ']' && this.i + 1 < this.src.length) {
        let end = this.src.charAt(this.i + 1);
        this.i += 2;
        if (end === '\\') {
          end = escapedLiteral(this.src.charAt(this.i++));
        }
        for (let code = c.charCodeAt(0); code <= end.charCodeAt(0); code++) chars += String.fromCharCode(code);
      } else chars += c;
    }
    if (this.src[this.i] !== ']') throw new Error('unbalanced class');
    this.i++;
    if (negate) {
      const banned = new Set(chars);
      chars = [...ALNUM, ...PRINTABLE].filter((ch) => !banned.has(ch)).join('');
    }
    if (chars === '') throw new Error('empty class');
    return { t: 'set', chars };
  }
}

function render(node: Node, rng: Rng, cap: number): string {
  switch (node.t) {
    case 'set':
      return node.chars.charAt(rng.int(0, node.chars.length - 1));
    case 'seq':
      return node.items.map((n) => render(n, rng, cap)).join('');
    case 'alt':
      return render(rng.pick(node.options), rng, cap);
    case 'rep': {
      const hi = node.max === UNBOUNDED ? node.min + cap : Math.min(node.max, node.min + cap + 2);
      const n = rng.int(node.min, Math.max(node.min, hi));
      let s = '';
      for (let k = 0; k < n; k++) s += render(node.node, rng, cap);
      return s;
    }
  }
}

export interface PatternLimits {
  minLength?: number;
  maxLength?: number;
}

/**
 * Generate a string matching an HTML `pattern`. The result is always verified
 * against the compiled regex and the length limits; returns null when no match
 * could be produced (unsupported or contradictory pattern).
 */
export function synthesizeFromPattern(pattern: string, rng: Rng, limits: PatternLimits = {}): string | null {
  const re = compilePattern(pattern);
  if (!re) return null;
  let parser: Parser;
  let ast: Node;
  try {
    parser = new Parser(pattern);
    ast = parser.parse();
  } catch {
    return null;
  }
  const min = limits.minLength ?? 0;
  const max = limits.maxLength ?? Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < 400; attempt++) {
    // Longer repeats when the field needs a long value.
    const cap = min > 14 ? Math.ceil((min * (1 + (attempt % 14))) / 8) : attempt % 14;
    let candidate = render(ast, rng, cap);
    // Satisfy `(?=.*[class])` lookaheads by overwriting random positions.
    if (parser.required.length > 0 && candidate.length >= parser.required.length) {
      const chars = candidate.split('');
      const slots = rng.shuffle(chars.map((_, idx) => idx));
      parser.required.forEach((cls, k) => {
        const probe = new Parser(`[${cls.replace(/^\[|\]$/g, '')}]`);
        try {
          const set = probe.parse();
          chars[slots[k] as number] = render(set, rng, 0);
        } catch {
          /* ignore unsupported lookahead */
        }
      });
      candidate = chars.join('');
    }
    if (candidate.length >= min && candidate.length <= max && re.test(candidate)) return candidate;
  }
  return null;
}
