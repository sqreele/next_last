// Isolated UI harness: real consent components, fake receipt API in the browser.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'staymaint-ads-consent-preview-'));
fs.mkdirSync(path.join(root, 'app/[[...path]]'), { recursive: true });
for (const name of ['node_modules', 'app/components', 'app/lib']) {
  fs.symlinkSync(path.join(source, name), path.join(root, name), 'dir');
}
for (const name of ['app/globals.css', 'tailwind.config.ts']) fs.copyFileSync(path.join(source, name), path.join(root, name));
fs.appendFileSync(path.join(root, 'app/globals.css'), `\n@source "${path.join(source, 'app/components/marketing/PublicAnalytics.tsx')}";\n`);
fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'staymaint-ads-consent-preview', private: true }));
fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: {
  target: 'ES2017', lib: ['dom', 'esnext'], strict: true, noEmit: true, esModuleInterop: true,
  module: 'esnext', moduleResolution: 'bundler', jsx: 'preserve', baseUrl: '.',
  paths: { '@/*': ['./*'] }, skipLibCheck: true,
}, include: ['**/*.ts', '**/*.tsx'], exclude: ['node_modules'] }));
fs.writeFileSync(path.join(root, 'next.config.mjs'), 'export default { devIndicators: false, experimental: { cpus: 1 } };\n');
fs.writeFileSync(path.join(root, 'postcss.config.mjs'), 'export default { plugins: { "@tailwindcss/postcss": {} } };\n');
fs.writeFileSync(path.join(root, 'app/layout.tsx'), 'import "./globals.css"; export default function Layout({children}: {children: React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }\n');
fs.writeFileSync(path.join(root, 'app/[[...path]]/page.tsx'), `"use client";
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PublicAnalytics } from '@/app/components/marketing/PublicAnalytics';
import { GoogleTracking } from '@/app/components/analytics/GoogleTracking';
const config={production:true,adsId:'AW-875711646',analyticsId:'G-7G6742V1NE'};
export default function Page(){const thai=useSearchParams().get('locale')==='th';const query=thai?'?locale=th':'';return <main><h1>Consent fixture</h1><Link href={'/demo/'+query}>Demo fixture page</Link><Link href={'/next/'+query}>Next fixture page</Link><Link href={'/demo/?_dbg=1'+(thai?'&locale=th':'')}>Debug fixture page</Link><GoogleTracking config={config}/><PublicAnalytics locale={thai?'th':'en'}/></main>;}

`);
const child = spawn(process.execPath, [path.join(source, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', process.env.ADS_CONSENT_PREVIEW_PORT || '3148'], { cwd: root, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => { process.exitCode = code || 0; });
