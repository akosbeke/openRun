import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { AppSettings } from '@plansays/capacitor-watch';
import { isNotFound } from '../fileStorage';
import { OLD_EXPORT_FOLDER } from '../oldNames';

export type ExportFile = {
  readonly name: string;
  readonly type: 'application/json' | 'text/csv';
};

export const EXPORT_FOLDER = 'plansays-export';
// UTF-16 units per write, so the bridge never carries a string of several MB
const PIECE = 1_000_000;
// A browser may still be reading the file after the click
const REVOKE_AFTER_MS = 60_000;

async function* pieces(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let buffer = '';
  let yielded = false;
  for await (const chunk of chunks) {
    buffer += chunk;
    while (buffer.length >= PIECE) {
      // Keep both halves of a surrogate pair together
      const high = buffer.charCodeAt(PIECE - 1);
      const cut = high >= 0xd800 && high <= 0xdbff ? PIECE - 1 : PIECE;
      yield buffer.slice(0, cut);
      yielded = true;
      buffer = buffer.slice(cut);
    }
  }
  // An export with no text still makes a file
  if (buffer !== '' || !yielded) yield buffer;
}

async function removeFolder(path = EXPORT_FOLDER): Promise<void> {
  try {
    await Filesystem.rmdir({ path, directory: Directory.Cache, recursive: true });
  } catch (e) {
    if (!isNotFound(e)) console.warn('Could not remove the export folder.', e);
  }
}

// Removes files left by an app that was killed while sharing; never throws
export async function clearExports(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await removeFolder();
  await removeFolder(OLD_EXPORT_FOLDER);
}

async function shareNatively(file: ExportFile, chunks: AsyncIterable<string>): Promise<boolean> {
  await removeFolder();
  try {
    const path = `${EXPORT_FOLDER}/${file.name}`;
    let first = true;
    for await (const data of pieces(chunks)) {
      const options = { path, data, directory: Directory.Cache, encoding: Encoding.UTF8 };
      if (first) await Filesystem.writeFile({ ...options, recursive: true });
      else await Filesystem.appendFile(options);
      first = false;
    }
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    const { completed } = await AppSettings.shareFile({ path: uri });
    if (typeof completed !== 'boolean') throw new Error('The share sheet gave no answer');
    return completed;
  } finally {
    await removeFolder();
  }
}

async function download(file: ExportFile, chunks: AsyncIterable<string>): Promise<boolean> {
  const parts: string[] = [];
  for await (const chunk of chunks) parts.push(chunk);
  const url = URL.createObjectURL(new Blob(parts, { type: file.type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  return true;
}

// Native: the share sheet, where the runner picks where the file goes. Web: a download.
// Resolves when the sheet closes: true when the runner completed the share, false when they closed
// it without; rejects when it cannot open or fails. The web download has no cancel signal: it
// always resolves true.
export function saveFile(file: ExportFile, chunks: AsyncIterable<string>): Promise<boolean> {
  return Capacitor.isNativePlatform() ? shareNatively(file, chunks) : download(file, chunks);
}
