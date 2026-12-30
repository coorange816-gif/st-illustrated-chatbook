import * as esbuild from 'esbuild-wasm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

await esbuild.initialize();

try {
    const result = await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['src/index.js'],
        outfile: path.join(dist, 'index.js'),
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: ['es2022'],
        minify: true,
        legalComments: 'none',
        logLevel: 'info',
        banner: { js: '/* 图文楼层册 v1.4.0 · SillyTavern extension · built from src/ */' },
    });
    const warnings = result.warnings || [];
    if (warnings.length) {
        console.log('WARNINGS', warnings.length);
        for (const warning of warnings.slice(0, 20)) console.log(' ', warning.text);
    }
} finally {
    await esbuild.stop();
}

fs.copyFileSync(path.join(root, 'src', 'style.css'), path.join(dist, 'style.css'));

const fontSourceCandidates = [
    path.join(root, 'assets', 'NotoSerifSC-Regular.ttf'),
    path.join(root, '..', 'dist', 'NotoSerifSC-Regular.ttf'),
    'C:/Windows/Fonts/NotoSerifSC-Regular.ttf',
];
const fontTarget = path.join(dist, 'NotoSerifSC-Regular.ttf');
if (!fs.existsSync(fontTarget) || fs.statSync(fontTarget).size < 1000000) {
    const source = fontSourceCandidates.find(file => fs.existsSync(file));
    if (!source) throw new Error('找不到 NotoSerifSC-Regular.ttf，请把字体放到 assets/ 下');
    fs.mkdirSync(path.dirname(fontTarget), { recursive: true });
    fs.copyFileSync(source, fontTarget);
}

fs.copyFileSync(path.join(root, 'manifest.json'), path.join(dist, '..', 'manifest.json'));

const files = ['index.js', 'style.css', 'NotoSerifSC-Regular.ttf'];
for (const file of files) {
    const full = path.join(dist, file);
    console.log(file.padEnd(24), (fs.statSync(full).size / 1024).toFixed(1) + ' KB');
}
console.log('Build complete:', dist);
