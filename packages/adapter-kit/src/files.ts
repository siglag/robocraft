import { realpath, stat } from 'node:fs/promises';

/**
 * Files Friday may send as attachments (WhatsApp, Discord, email): only from a Downloads
 * folder, so a prompt can never talk it into sending config, keys or the app's own code.
 */
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;

/** A Windows path ("C:\Users\me\Downloads\x.pdf") as this machine (WSL) sees it, else as given. */
export function localPath(path: string): string {
  const win = /^([a-z]):[\\/](.*)$/i.exec(path.trim());
  return win ? `/mnt/${win[1]?.toLowerCase()}/${win[2]?.replace(/\\/g, '/')}` : path.trim();
}

/** The real path of a file Friday may send, or an error that says why not. */
export async function shareableFile(
  path: string,
  maxBytes = MAX_ATTACHMENT_BYTES,
): Promise<string> {
  const real = await realpath(localPath(path)).catch(() => {
    throw new Error(`No file at ${path}`);
  });
  if (!/\/Downloads\/[^/]/i.test(real))
    throw new Error(
      'Friday only sends files from a Downloads folder. Ask the owner to put it there.',
    );
  const info = await stat(real);
  if (!info.isFile()) throw new Error(`${path} is not a file`);
  if (info.size > maxBytes)
    throw new Error(`That file is over ${Math.round(maxBytes / 1024 / 1024)} MB, too big to send`);
  return real;
}

const TYPES: Record<string, string> = {
  apk: 'application/vnd.android.package-archive',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  md: 'text/markdown',
  mov: 'video/quicktime',
  svg: 'image/svg+xml',
  wav: 'audio/wav',
  webm: 'video/webm',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  png: 'image/png',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  webp: 'image/webp',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

/** The file's media type from its extension, so photos show as photos. */
export function mediaType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return TYPES[ext] ?? 'application/octet-stream';
}

/** A file a tool wants shown in chat (a screenshot, a report): core stores it and adds it to Friday's reply. */
export interface ToolMedia {
  /** A local file. */
  readonly path: string;
  readonly name?: string;
  readonly mime?: string;
}

/** Where a tool's output carries its files. Core takes them out before the model sees the output. */
export const MEDIA_KEY = '_media';

/** A tool's output plus files to show the owner in chat. */
export function withMedia<T extends object>(output: T, media: readonly ToolMedia[]): T {
  return { ...output, [MEDIA_KEY]: media };
}
