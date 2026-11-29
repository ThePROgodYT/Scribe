import katex from 'katex';

/** KaTeX for display plus MathML for screen readers (build-spec stack). */
export function Tex({ latex, display = false, label }: { latex: string; display?: boolean; label?: string }) {
  const html = katex.renderToString(latex, { output: 'htmlAndMathml', throwOnError: false, displayMode: display });
  return <span className="tex" aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}
