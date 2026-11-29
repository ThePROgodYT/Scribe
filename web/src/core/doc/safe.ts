// Shared safety helpers for the export renderers. All text is the student's, so it
// is always data: it can never become markup, a command or a file read.

/** Control characters and lone surrogates become U+FFFD (visible, never silently dropped). ZWJ/ZWNJ stay: Indic scripts need them. */
export function cleanText(s: string): string {
  return String(s)
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff]/g, '\ufffd')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd');
}

/** One line of text: a line break inside a run of text is a space, so it can never end a block. */
export const oneLine = (s: string): string => cleanText(s).replace(/[\n\t\u0085\u2028\u2029]+/g, ' ');

const COMMANDS = new Set(
  (
    'frac dfrac tfrac sqrt sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan ln log exp lim max min int iint oint sum prod infty partial nabla ' +
    'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega ' +
    'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega ' +
    'cdot times div pm mp le leq ge geq ne neq approx equiv sim propto to rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow mapsto ' +
    'uparrow downarrow in notin subset subseteq cup cap forall exists neg land lor therefore because angle circ prime perp parallel ' +
    'left right big Big bigg Bigg bigl bigr Bigl Bigr lvert rvert lVert rVert vert Vert langle rangle lfloor rfloor lceil rceil lbrace rbrace lbrack rbrack ' +
    'text mathrm mathbf mathit mathsf mathtt operatorname boldsymbol vec hat bar dot ddot tilde overline underline overrightarrow overbrace underbrace ' +
    'quad qquad ldots cdots dots vdots ddots hbar ell displaystyle textstyle limits nolimits begin end mid star ast bullet oplus otimes'
  ).split(' '),
);
const ENVIRONMENTS = new Set(['aligned', 'matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'cases']);
const SYMBOLS = new Set([...'{}%$&#_|,;:! \\']);

/**
 * Whether a maths string may be handed to TeX. An allowlist: only known maths commands,
 * balanced braces and environments, and no character that can leave maths or reach the
 * file system (\input, \write, ^^ notation, $, #, %, ~ ...). Anything else is printed as text.
 */
export function safeTex(tex: string): boolean {
  if (!tex.trim() || tex !== cleanText(tex) || /\n\s*\n/.test(tex) || tex.includes('^^')) return false;
  const open: string[] = []; // braces, environments and \left…\right
  let i = 0;
  while (i < tex.length) {
    const c = tex[i];
    if (c === '\\') {
      const word = /^\\([A-Za-z]+)/.exec(tex.slice(i))?.[1];
      if (!word) {
        const s = tex[i + 1];
        if (s === undefined || !SYMBOLS.has(s)) return false;
        if (s === '\\' && !open.some((o) => o.startsWith('env:'))) return false;
        i += 2;
        continue;
      }
      if (!COMMANDS.has(word)) return false;
      i += word.length + 1;
      if (word === 'begin' || word === 'end') {
        const env = /^\{([a-z]+)\}/.exec(tex.slice(i))?.[1];
        if (!env || !ENVIRONMENTS.has(env)) return false;
        if (word === 'begin') open.push(`env:${env}`);
        else if (open.pop() !== `env:${env}`) return false;
        i += env.length + 2;
      } else if (word === 'left' || word === 'right') {
        const d = /^\s*(\\[{}|]|\\(?:langle|rangle|lvert|rvert|lVert|rVert|vert|Vert|lfloor|rfloor|lceil|rceil|lbrace|rbrace)(?![A-Za-z])|[()[\]|./<>])/.exec(tex.slice(i));
        if (!d) return false;
        if (word === 'left') open.push('left');
        else if (open.pop() !== 'left') return false;
        i += d[0].length;
      }
      continue;
    }
    if (c === '{') {
      open.push(/\\text\s*$/.test(tex.slice(0, i)) ? '{text' : '{');
    } else if (c === '}') {
      if (!open.pop()?.startsWith('{')) return false;
    } else if ((c === '_' || c === '^') && open.includes('{text')) {
      return false; // not allowed in text
    } else if (c === '&') {
      if (!open.length || !open[open.length - 1].startsWith('env:')) return false;
    } else if ('$#%~`"'.includes(c)) return false;
    i++;
  }
  return open.length === 0;
}

/** A language tag, or "en" when it is not one. */
export const langTag = (s: string): string => (/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(s) ? s : 'en');

/** Base64 PNG data with any data: prefix removed, or undefined when it is not base64. */
export function pngData(b64: string | undefined): string | undefined {
  const s = b64?.replace(/^data:image\/png;base64,/, '').replace(/\s+/g, '');
  return s && /^[A-Za-z0-9+/]+={0,2}$/.test(s) ? s : undefined;
}

/** An image as a data: URI for an <img>, where an SVG cannot run scripts or load anything. */
export function imageUri(b: { png_base64?: string; svg?: string }): string | undefined {
  const png = pngData(b.png_base64);
  if (png) return `data:image/png;base64,${png}`;
  if (!b.svg?.trim()) return undefined;
  const bytes = new TextEncoder().encode(b.svg);
  let bin = '';
  for (const x of bytes) bin += String.fromCharCode(x);
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}
