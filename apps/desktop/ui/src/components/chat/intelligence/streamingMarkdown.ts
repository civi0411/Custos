/**
 * Zero-dependency streaming markdown stabilizer (inspired by Vercel Streamdown).
 * Auto-closes unterminated fenced code blocks and KaTeX display math blocks
 * while tokens are streaming so slow local models (15-40 tok/s) never cause layout jitter.
 */
export function stabilizeStreamingMarkdown(text: string, isStreaming: boolean): string {
  if (!isStreaming || !text) return text;
  let out = text;

  // 1. Balance triple-backtick fences (ignoring inline code)
  const fenceMatches = out.match(/(^|\n)```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    out = `${out}\n\`\`\``;
  }

  // 2. Balance KaTeX display math $$ ... $$ only outside code fences
  const outsideCode = out.replace(/```[\s\S]*?```/g, '');
  const displayMathMatches = outsideCode.match(/\$\$/g);
  if (displayMathMatches && displayMathMatches.length % 2 === 1) {
    out = `${out}\n$$`;
  }

  return out;
}
