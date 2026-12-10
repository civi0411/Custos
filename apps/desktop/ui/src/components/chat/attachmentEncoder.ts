const TEXT_FILE_RE = /\.(txt|md|csv|ts|tsx|js|json|py|rs|yaml|yml|toml|log|xml|html|css)$/i;
const IMAGE_FILE_RE = /\.(png|jpe?g|webp|gif)$/i;

export type VisionAttachState = 'none' | 'ready' | 'paired_local' | 'warn_unverified' | 'too_large';

export function inspectVisionAttachmentState(
  files: File[],
  selectedModel?: string,
): VisionAttachState {
  const images = files.filter((f) => f.type.startsWith('image/') || IMAGE_FILE_RE.test(f.name));
  if (images.length === 0) return 'none';
  if (images.some((f) => f.size > 5 * 1024 * 1024)) return 'too_large';
  const m = (selectedModel || '').toLowerCase();
  if (/vision|vl|pixtral|llava|gemma-3|gemini|claude|gpt-4o|gpt-5|gpt-6/.test(m)) {
    return m.startsWith('native:') ? 'paired_local' : 'ready';
  }
  return m.startsWith('native:') ? 'warn_unverified' : 'ready';
}

export async function encodeComposerAttachments(files: File[]): Promise<string[]> {
  return Promise.all(
    files.map(async (file) => {
      if (file.type.startsWith('image/') || IMAGE_FILE_RE.test(file.name)) {
        if (file.size > 5 * 1024 * 1024) {
          throw new Error(`Image ${file.name} exceeds the 5 MiB attachment limit.`);
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Failed reading ${file.name}`));
          reader.readAsDataURL(file);
        });
        return `![${file.name}](${dataUrl})`;
      }
      if (file.size > 100_000) {
        throw new Error(`File ${file.name} exceeds the text attachment limit.`);
      }
      if (!/^(text\/|application\/(json|xml|javascript))/.test(file.type) && !TEXT_FILE_RE.test(file.name)) {
        throw new Error(`Unsupported binary attachment: ${file.name}. Attach text files or PNG/JPG/WEBP images.`);
      }
      return `--- Attached File: ${file.name} ---\n${await file.text()}`;
    }),
  );
}
