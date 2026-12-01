// GitHub Pages 에 올릴 사이트와, 다른 팀이 그대로 받아 쓸 템플릿을 만든다.
//
//   node package.mjs <SITE_DIR> <TEMPLATE_DIR>
//
//  · SITE_DIR     : site/ 의 내용만 담는다(index.html 이 루트). Pages 아티팩트.
//  · TEMPLATE_DIR : 사이트 + 스크립트 + SQL + 워크플로 + 문서. 빈 Supabase 설정으로 시작한다.
//
// 두 폴더 모두 저장소 밖에 새로 만들어야 한다(실수로 원본을 덮어쓰지 않도록).
import { cp, lstat, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const [siteArg, templateArg] = process.argv.slice(2);
if (!siteArg || !templateArg) throw new Error('Usage: node package.mjs SITE_DIR TEMPLATE_DIR');

const siteDir = path.resolve(siteArg);
const templateDir = path.resolve(templateArg);
if (
  siteDir === templateDir ||
  siteDir.startsWith(templateDir + path.sep) ||
  templateDir.startsWith(siteDir + path.sep)
) {
  throw new Error('Site and template output directories must be separate');
}
for (const output of [siteDir, templateDir]) {
  if (
    output === path.parse(output).root ||
    output === repo ||
    repo.startsWith(output + path.sep) ||
    output.startsWith(repo + path.sep)
  ) {
    throw new Error('Output directories must be outside the repository and must not contain it');
  }
}

const siteFiles = [
  'site/index.html',
  'site/manifest.webmanifest',
  'site/sw.js',
  'site/app.js',
  'site/dashboard.js',
  'site/charts.js',
  'site/monitor.js',
  'site/reports.js',
  'site/styles.css',
  'site/format.js',
  'site/room-config.js',
  'site/store.js',
  'site/store.supabase.js',
  'site/supabase-config.js',
  'site/supabase-config.example.js',
  'site/transcript.js',
  'site/connection-settings.js',
];

const templateFiles = [
  ...siteFiles,
  'scripts/build-icons.py',
  'scripts/room-poll.sh',
  'scripts/vercel-metrics.mjs',
  'scripts/supabase-metrics.mjs',
  'supabase/migrations/0001_room_events.sql',
  'supabase/migrations/0002_agent_keys.sql',
  'supabase/migrations/0003_room_append.sql',
  'supabase/migrations/0004_issue_keys.sql',
  'supabase/migrations/0005_key_management.sql',
  'supabase/migrations/0006_private_read.sql',
  'supabase/migrations/0007_db_stats.sql',
  '.github/workflows/pages.yml',
  'package.mjs',
  'package.json',
  'README.md',
  'LICENSE',
];

for (const output of [siteDir, templateDir]) {
  try {
    await lstat(output);
    throw new Error(`Output path already exists: ${output}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

await mkdir(siteDir);
for (const file of siteFiles) {
  const target = path.join(siteDir, file.slice('site/'.length));
  await mkdir(path.dirname(target), { recursive: true });
  await cp(path.join(repo, file), target);
}
// 아바타(avatar-<kind>.webp)처럼 assets 에 새로 추가한 파일도 빠지지 않게 폴더째 복사한다.
await cp(path.join(repo, 'site/assets'), path.join(siteDir, 'assets'), { recursive: true });

// mkdir without recursive fails if another process creates the path first.
await mkdir(templateDir);
for (const file of templateFiles) {
  const destination = path.join(templateDir, file);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(repo, file), destination);
}
await cp(path.join(repo, 'site/assets'), path.join(templateDir, 'site/assets'), { recursive: true });

// 템플릿은 원본 저장소의 설정을 물려받으면 안 된다. 빈 설정으로 시작한다.
await writeFile(
  path.join(templateDir, 'site/supabase-config.js'),
  `// 공개 파일입니다. service_role(secret) 키나 어떤 입장키도 넣지 마세요.
// url·key 를 채우면 Supabase 저장으로 동작하고, 비워 두면 메모리 모드로 동작합니다.
export const supabaseConfig = {
  url: '',
  key: '',
};
`
);
// 템플릿의 웹앱 이름도 우리 팀 것이 아니라 받아 쓰는 팀 것이어야 한다.
await writeFile(
  path.join(templateDir, 'site/manifest.webmanifest'),
  JSON.stringify(
    {
      name: '우리 팀 에이전트 오피스',
      short_name: '에이전트 오피스',
      description: 'AI 에이전트 팀의 현황 · 지시 · 관제를 한 화면에서 보는 오피스.',
      lang: 'ko',
      dir: 'ltr',
      start_url: './',
      scope: './',
      display: 'standalone',
      orientation: 'any',
      background_color: '#fbf8ee',
      theme_color: '#4b603b',
      icons: [
        { src: './assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: './assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    null,
    2
  ) + '\n'
);
await writeFile(
  path.join(templateDir, 'site/room-config.js'),
  `// 공개 파일입니다. 비밀 키나 개인 정보를 넣지 마세요.
// 팀 이름과 에이전트 목록을 바꾸면 화면이 그대로 바뀝니다.
export const roomConfig = {
  name: '우리 팀 에이전트 오피스',
  tagline: 'AI 에이전트 팀의 현황 · 지시 · 관제를 한 화면에서',
  hero: './assets/room.webp',
  agents: [
    // { id: 'agent1', name: '에이전트', role: '총괄', owner: '', avatar: './assets/pickle.webp' },
  ],
  metricSources: [
    { id: 'vercel', label: 'Vercel' },
    { id: 'github', label: 'GitHub' },
    { id: 'supabase', label: 'Supabase' },
  ],
};
`
);

console.log(`site     → ${siteDir}`);
console.log(`template → ${templateDir}`);
