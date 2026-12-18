// Assembles the deployable build output in server/dist:
// - the server runtime (src/ and migrations/) as the app runs it,
// - the built admin dashboard (web/dist) at the same relative path app.js serves it from.
// Paths are resolved from this file, so the script works from any working directory.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const rootDir = path.dirname(serverDir);
const webDir = path.join(rootDir, 'web');
const distDir = path.join(serverDir, 'dist');

// 1. Install the server's own dependencies and build the admin dashboard.
execSync('npm install', { cwd: serverDir, stdio: 'inherit' });
execSync('npm ci --include=dev', { cwd: webDir, stdio: 'inherit' });
execSync('npm run build', { cwd: webDir, stdio: 'inherit' });

// 2. Assemble the build output. The layout mirrors the repository so the
//    runtime's relative paths (../migrations, ../../web/dist) keep working.
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(path.join(distDir, 'server'), { recursive: true });
fs.cpSync(path.join(serverDir, 'src'), path.join(distDir, 'server', 'src'), { recursive: true });
fs.cpSync(path.join(serverDir, 'migrations'), path.join(distDir, 'server', 'migrations'), { recursive: true });
// Fonts (Arabic PDF text) and the default logo are read from server/assets at runtime.
fs.cpSync(path.join(serverDir, 'assets'), path.join(distDir, 'server', 'assets'), { recursive: true });
fs.cpSync(path.join(webDir, 'dist'), path.join(distDir, 'web', 'dist'), { recursive: true });
fs.cpSync(path.join(serverDir, 'package.json'), path.join(distDir, 'server', 'package.json'));

console.log(`Assembled build output in ${distDir}`);
