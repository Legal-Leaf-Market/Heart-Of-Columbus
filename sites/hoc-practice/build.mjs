import {cp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {LATER,laterSql,practiceSchema} from './src/schema.mjs';
process.chdir(new URL('.',import.meta.url).pathname);
const APP='../mi-tierra/',BAR='<p class="practice-bar">PRACTICE ONLY. No real orders or money.</p>';
await rm('dist',{recursive:true,force:true});await mkdir('dist/app',{recursive:true});
const page=async(from,to)=>{const s=await readFile(from,'utf8'),t=s.replace(/<body([^>]*)>/,`<body$1>\n${BAR}`).replace('</head>','<link rel="stylesheet" href="practice.css">\n</head>');if(!t.includes(BAR))throw Error('No practice bar on '+to);await writeFile('dist/'+to,t)};
await page(APP+'driver.html','driver.html');
// The real tablet page. Its inline style moves to a file, because this site allows no inline code.
{const s=await readFile(APP+'merchant-tablet.html','utf8'),css=/<style>([\s\S]*?)<\/style>/.exec(s);if(!css)throw Error('No tablet style');await writeFile('dist/tablet.css',css[1]);
 const main='<script type="module" src="app/merchant-tablet.mjs">',panel='<section class="ops-panel cookie-panel" id="pretend" hidden></section>';if(!s.includes(main)||!s.includes('</main>'))throw Error('Tablet page changed');
 await writeFile('dist/tablet-source.html',s.replace(css[0],'<link rel="stylesheet" href="tablet.css">').replace('</main>',panel+'</main>').replace(main,'<script type="module" src="cookie.mjs"></script>'+main));
 await page('dist/tablet-source.html','merchant-tablet.html');await rm('dist/tablet-source.html')}
await page('host.html','host.html');await page('index.html','index.html');
for(const f of ['practice.css','host.mjs','cookie.mjs'])await cp(f,'dist/'+f);
for(const f of ['driver-sw.js','driver.webmanifest','brand'])await cp(APP+f,'dist/'+f,{recursive:true});
await writeFile('dist/driver-app-release.json','{}');
for(const f of ['staff-session','delivery-core','pickup-core','driver','driver-ops-core','driver-trip-core','driver-gps-source','driver-vault','driver-ui','menu-data','merchant-tablet','merchant-payment','merchant-checkout'])await cp(APP+`app/${f}.mjs`,`dist/app/${f}.mjs`);
// The app's own migrations and the invented people, as one migration for the practice database.
await mkdir('netlify/database/migrations',{recursive:true});await writeFile('netlify/database/migrations/20261229000000_practice.sql',await practiceSchema());
for(const [name,f] of LATER)await writeFile(`netlify/database/migrations/${name}.sql`,await laterSql(f));
