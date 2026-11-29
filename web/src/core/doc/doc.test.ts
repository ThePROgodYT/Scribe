// Export renderers: the student's text is always data.
import { parseMath } from '../math/parser';
import { toLatex as mathLatex } from '../math/print';
import { ExportDoc, DocBlock, Inline, latexAssets, latexEscape, markdownEscape, safeTex, toHtml, toLatex, toMarkdown } from './index';

const T = (s: string): Inline[] => [{ t: 'text', s }];
const doc = (...blocks: DocBlock[]): ExportDoc => ({ title: 'Answer', lang: 'en', blocks });
const body = (tex: string) => tex.slice(tex.indexOf('\\maketitle') + 10, tex.indexOf('\\end{document}'));

const NASTY = [
  'costs $5 and $x$ and 50% of #1 & a_b ~ {c}^2 \\',
  '\\input{/etc/passwd} \\write18{rm -rf} ^^5cinput{x}',
  '<script>alert(1)</script><img src=x onerror=alert(1)>',
  '``` ` `` code fence ``` ~~~',
  'a | b || c \\| d',
  '\\end{document}\\begin{document}',
  '\\end{verbatim} \\end{lstlisting} \\end{longtable}',
  '[link](javascript:alert(1)) ![img](x) [^1]',
  '[*optional] * starred',
  'கூட்டல் சமம் हिन्दी వందనం',
  '# heading\n\n- list\n1. one\n> quote\n---',
  '"quoted" \'single\' -- --- ?` !`',
  'null\u0000 bell\u0007 lone \ud800 surrogate',
];

/** Every block kind, with the text in every slot. */
const everywhere = (s: string): ExportDoc => ({
  title: s,
  lang: s,
  blocks: [
    { k: 'heading', level: 1, inlines: T(s) },
    { k: 'para', inlines: [{ t: 'text', s }, { t: 'strong', s }, { t: 'em', s }, { t: 'code', s }, { t: 'math', tex: s }] },
    { k: 'list', ordered: true, items: [T(s), T(s)] },
    { k: 'list', ordered: false, items: [T(s)] },
    { k: 'math', tex: s, alt: s },
    { k: 'code', lang: s, text: s },
    { k: 'table', header: [T(s), T('h')], rows: [[T(s), [{ t: 'code', s }]], [T('x')]], caption: s },
    { k: 'image', alt: s, svg: `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>${s}</text></svg>` },
    { k: 'image', alt: s },
  ],
});

/** A small TeX scan: every control sequence in the body, as TeX would read it. */
function controls(tex: string): string[] {
  return [...tex.matchAll(/\\([A-Za-z]+|[^A-Za-z])/g)].map((m) => m[1]);
}
const ALLOWED = new Set([
  ...'section subsection subsubsection par begin end item mbox textbf emph texttt ttfamily raggedright hline dimexpr linewidth tabcolsep relax fbox parbox'.split(' '),
  ...'IfFileExists includegraphics textheight textbackslash textasciicircum textasciitilde textless textgreater textbar textquotedbl textasciigrave textquotesingle'.split(' '),
  ...'scribetamil scribedevanagari scribebengali scribegurmukhi scribegujarati scribetelugu scribekannada scribemalayalam text'.split(' '),
  '{', '}', '$', '&', '#', '%', '_', '\\', ' ', '(', ')', '[', ']',
]);

describe('LaTeX', () => {
  for (const s of NASTY) {
    it(`cannot be escaped by ${JSON.stringify(s).slice(0, 40)}`, () => {
      const out = toLatex(everywhere(s));
      // maths that passed the allowlist is TeX by design: checked by the safeTex tests
      const b = body(out).replace(/\\\(.*?\\\)|\\\[\n.*?\n\\\]/gs, (m) => {
        expect(safeTex(m.slice(2, -2).replace(/\\scribe[a-z]+ /g, ''))).toBe(true);
        return '';
      });
      for (const c of controls(b)) expect(ALLOWED, `\\${c}`).toContain(c);
      expect(out.match(/\\end\{document\}/g)).toHaveLength(1);
      expect(out.match(/\\begin\{document\}/g)).toHaveLength(1);
      expect(b).not.toMatch(/\^\^/);
      const bare = b.replace(/\\[^A-Za-z]/g, '');
      expect(bare).not.toMatch(/[$#~"`]/); // only escaped forms are left
      expect(bare.replace(/\\[A-Za-z]+/g, '')).not.toMatch(/[%^_]/);
      let depth = 0;
      for (const c of bare) {
        if (c === '{') depth++;
        if (c === '}') depth--;
        expect(depth).toBeGreaterThanOrEqual(0);
      }
      expect(depth).toBe(0);
      const stack: string[] = [];
      for (const m of b.matchAll(/\\(begin|end)\{(\w+)\}/g)) {
        if (m[1] === 'begin') stack.push(m[2]);
        else expect(stack.pop()).toBe(m[2]);
      }
      expect(stack).toEqual([]);
    });
  }
  it('escapes each special character', () => {
    expect(latexEscape('\\')).toBe('\\textbackslash{}');
    expect(latexEscape('a_b & 50% #1 $2 {x} ~ ^')).toBe('a\\_b \\& 50\\% \\#1 \\$2 \\{x\\} \\textasciitilde{} \\textasciicircum{}');
    expect(latexEscape('a -- b')).toBe('a -{}- b');
    expect(latexEscape('[x]')).toBe('{[}x{]}');
  });
  it('is a standalone xelatex document and says so', () => {
    const out = toLatex(doc({ k: 'para', inlines: T('hi') }));
    expect(out).toMatch(/^% .*xelatex/);
    expect(out).toContain('\\documentclass');
    expect(out).toContain('\\usepackage{fontspec}');
    expect(out).not.toMatch(/\\(input|include|write|openout|immediate)\b/);
  });
  it('wraps Indic runs in their font, in text and in maths', () => {
    expect(latexEscape('விசை F')).toBe('{\\scribetamil விசை} F');
    expect(toLatex(doc({ k: 'math', tex: 'x = \\text{விசை}' }))).toContain('\\text{\\text{\\scribetamil விசை}}');
  });
  it('code lines keep indentation, blank lines and leading stars or brackets', () => {
    const b = body(toLatex(doc({ k: 'code', text: 'if x:\n    *y\n\n[z]' })));
    expect(b).toContain('\\mbox{}\\ \\ \\ \\ *y\\\\');
    expect(b).toContain('\\mbox{}\\\\');
    expect(b).toContain('\\mbox{}{[}z{]}');
  });
  it('no row and no cell is dropped, whatever the header length', () => {
    const b = body(toLatex(doc({ k: 'table', header: [T('A')], rows: [[T('one'), T('two'), T('three')]] })));
    for (const w of ['A', 'one', 'two', 'three']) expect(b).toContain(w);
  });
  it('figures: PNGs become assets, anything else prints its description', () => {
    const d = doc({ k: 'image', alt: 'A block', png_base64: 'data:image/png;base64,iVBORw0K' }, { k: 'image', alt: 'Graph', svg: '<svg/>' }, { k: 'image', alt: 'Bad', png_base64: '}\\input{x}' });
    expect(latexAssets(d)).toEqual([{ name: 'figure1.png', base64: 'iVBORw0K' }]);
    const b = body(toLatex(d));
    expect(b).toContain('figure1.png');
    expect(b).not.toContain('figure2.png');
    expect(b).not.toContain('\\input');
  });
});

describe('safeTex: the maths allowlist', () => {
  it('accepts what SCRIBE’s own printer writes', () => {
    for (const s of ['x squared plus 2 x plus 1', 'integral of x e to the x dx', 'x over open bracket x minus one close bracket', 'square root of sin theta', 'a equals g open bracket sin theta minus mu cos theta close bracket', 'd by dx of x cubed', 'half m v squared', 'ln x plus log y']) {
      const tex = mathLatex(parseMath(s));
      expect(safeTex(tex), tex).toBe(true);
    }
    expect(safeTex('\\begin{aligned} a &= b \\\\ c &= \\left(\\frac{1}{2}\\right) \\end{aligned}')).toBe(true);
    expect(safeTex('\\left|x\\right| \\le 5\\% \\, \\text{m s}')).toBe(true);
  });
  for (const bad of ['', '\\input{x}', '\\include x', '\\write18{ls}', '\\def\\x{}', '\\catcode`\\$=1', '^^5cinput', 'x^^M', '$', 'a $ b', '#1', 'a % b', '\\)', '\\] \\input', '{', '}', '}{', '\\begin{verbatim}x\\end{verbatim}', '\\begin{matrix}', '\\end{matrix}', '{\\begin{matrix}}\\end{matrix}', '\\left(x', 'x\\right)', '\\left', 'a & b', 'a \\\\ b', '\\', 'a\n\nb', '\\csname input\\endcsname', '\\text{a_b}', '\\href{javascript:x}{y}', '\\unicode{x}', '\\newcommand{\\x}{}', 'a\u0000b', '\\begin {matrix}'])
    it(`refuses ${JSON.stringify(bad)}`, () => expect(safeTex(bad)).toBe(false));
  it('refused maths is printed as text, not lost', () => {
    const d = doc({ k: 'math', tex: '\\input{secret}' }, { k: 'para', inlines: [{ t: 'math', tex: '\\write18{x}' }] });
    expect(toLatex(d)).toContain('\\textbackslash{}input\\{secret\\}');
    expect(toMarkdown(d)).toContain('```\n\\input{secret}\n```');
    expect(toMarkdown(d)).toContain('`\\write18{x}`');
    expect(toHtml(d)).toContain('<code>\\input{secret}</code>');
  });
});

describe('Markdown', () => {
  const md = (s: string) => toMarkdown(doc({ k: 'para', inlines: T(s) }));
  it('escapes markup and HTML', () => {
    expect(md('<script>alert(1)</script>')).not.toContain('<');
    expect(md('a *b* _c_ `d` [e](f) $g$ ~~h~~ | i')).toBe('# Answer\n\na \\*b\\* \\_c\\_ \\`d\\` \\[e\\](f) \\$g\\$ \\~\\~h\\~\\~ \\| i\n');
    expect(markdownEscape('a & b')).toBe('a &amp; b');
  });
  it('text cannot start a block or end one', () => {
    for (const s of ['# h', '- x', '+ x', '1. x', '2) x', '> q', '---', '===', '    code', ': def', '```', '~~~', '| a |', '![x](y)']) {
      const line = md(s).split('\n')[2];
      expect(line, s).not.toMatch(/^( {4}|#|[-+>=:]|\d+[.)]|```|~~~|\||!)/);
    }
    expect(md('a\n\n# b').split('\n').filter((l) => l.startsWith('#'))).toEqual(['# Answer']);
  });
  it('code spans and fences are longer than any run of backticks inside', () => {
    const out = toMarkdown(doc({ k: 'code', lang: 'py`thon\n# x', text: 'a ```` b\n```' }, { k: 'para', inlines: [{ t: 'code', s: '`x``' }] }));
    expect(out).toContain('`````\na ```` b\n```\n`````');
    expect(out).toContain('``` `x`` ```');
  });
  it('adjacent code or maths spans do not merge', () => {
    expect(toMarkdown(doc({ k: 'para', inlines: [{ t: 'code', s: 'a' }, { t: 'code', s: 'b' }, { t: 'math', tex: 'x' }, { t: 'math', tex: 'y' }] }))).toContain('`a` `b` $x$ $y$');
  });
  it('pipes cannot break a table, in text, code or maths', () => {
    const out = toMarkdown(doc({ k: 'table', header: [T('a|b'), T('c')], rows: [[[{ t: 'code', s: 'x|y\\|z' }], [{ t: 'math', tex: '|x| + \\left\\|y\\right\\|' }]], [T('only\none')]] }));
    const rows = out.split('\n').filter((l) => l.startsWith('|'));
    expect(rows).toHaveLength(4);
    for (const r of rows) expect(r.replace(/\\./g, '').match(/\|/g), r).toHaveLength(3);
    expect(out).toContain('&#124;');
  });
  it('a maths span cannot be ended from inside', () => {
    expect(toMarkdown(doc({ k: 'para', inlines: [{ t: 'math', tex: 'a \\$ b' }] }))).toContain('`a \\$ b`');
  });
  it('keeps Tamil, and emphasis hugs its words', () => {
    expect(md('கூட்டல் சமம்')).toContain('கூட்டல் சமம்');
    expect(toMarkdown(doc({ k: 'para', inlines: [{ t: 'strong', s: ' hi ' }, { t: 'em', s: '' }] }))).toContain('**hi**');
  });
  for (const s of NASTY)
    it(`no raw HTML from ${JSON.stringify(s).slice(0, 40)}`, () => {
      // code fences and spans show text literally; everything outside them must hold no tag
      const out = toMarkdown(everywhere(s))
        .replace(/^(`{3,})[^\n]*\n[\s\S]*?\n\1$/gm, '')
        .replace(/(?<![`\\])(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, '');
      expect(out.replace(/<\/?code>/g, '')).not.toMatch(/<[a-z!/]/i);
    });
});

describe('HTML', () => {
  for (const s of NASTY)
    it(`no markup from ${JSON.stringify(s).slice(0, 40)}`, () => {
      const out = toHtml(everywhere(s));
      expect(out).not.toMatch(/<script/i);
      expect(out.replace(/="[^"]*"/g, '')).not.toMatch(/<[^>]*\son\w+\s*=/i);
      expect(out).not.toMatch(/(href|src)="(?!data:image\/)/i);
      expect(out).not.toMatch(/<svg/i); // figures are images: an SVG there cannot run anything
      expect(out).toMatch(/^<!doctype html>/);
      const open = (t: string) => (out.match(new RegExp(`<${t}[ >]`, 'g')) ?? []).length;
      const close = (t: string) => (out.match(new RegExp(`</${t}>`, 'g')) ?? []).length;
      for (const t of ['main', 'p', 'li', 'td', 'th', 'code', 'h1', 'h2', 'table']) expect(open(t), t).toBe(close(t));
    });
  it('maths is MathML, with no dependence on fonts or scripts', () => {
    const out = toHtml(doc({ k: 'math', tex: '\\frac{1}{2}', alt: 'one "half"' }));
    expect(out).toContain('<math');
    expect(out).toContain('<mfrac>');
    expect(out).toContain('aria-label="one &quot;half&quot;"');
  });
  it('KaTeX cannot emit links, images or raw HTML', () => {
    for (const tex of ['\\href{javascript:alert(1)}{x}', '\\includegraphics{http://x/y.png}', '\\htmlData{a=b}{x}', '\\url{javascript:x}']) {
      const out = toHtml(doc({ k: 'math', tex }));
      expect(out).not.toMatch(/<a |<img|data-a=|href="/);
    }
  });
  it('bad language tags and code languages cannot break out', () => {
    const out = toHtml({ title: 't', lang: '"><script>', blocks: [{ k: 'code', lang: '"><b>', text: 'x' }] });
    expect(out).toContain('<html lang="en">');
    expect(out).toContain('<pre><code>x');
    expect(toHtml({ title: 't', lang: 'ta-IN', blocks: [] })).toContain('lang="ta-IN"');
  });
  it('forbids scripts by policy, and images carry their description', () => {
    const out = toHtml(doc({ k: 'image', alt: 'A "block"', png_base64: 'iVBORw0K' }));
    expect(out).toContain("default-src 'none'");
    expect(out).toContain('src="data:image/png;base64,iVBORw0K" alt="A &quot;block&quot;"');
  });
});

it('nothing is lost: plain words survive every renderer', () => {
  const d = everywhere('plain words');
  for (const out of [toLatex(d), toMarkdown(d), toHtml(d)]) expect(out.match(/plain(\\ | )words/g)!.length).toBeGreaterThanOrEqual(12);
  for (const out of [toLatex, toMarkdown, toHtml]) expect(out({ title: '', lang: 'en', blocks: [] })).toBeTruthy();
});
