import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const errorLogPath = path.resolve(__dirname, '../errors.log');

function ensureLogFileDir() {
  return fs.mkdir(path.dirname(errorLogPath), { recursive: true });
}

function formatErrorEntry(error) {
  const timestamp = new Date().toISOString();
  const message = error?.message || String(error);
  const stack = error?.stack ? `\n${error.stack}` : '';
  return `[${timestamp}] ${message}${stack}\n\n`;
}

export async function logError(error) {
  await ensureLogFileDir();
  const entry = formatErrorEntry(error);
  try {
    await fs.appendFile(errorLogPath, entry, 'utf8');
  } catch (writeError) {
    console.error('Failed to write error log:', writeError);
    console.error('Original error:', error);
  }
}

export const errorLogFile = errorLogPath;
