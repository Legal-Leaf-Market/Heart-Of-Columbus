// Keep the functions, database migrations, tests and source outside the published directory.
import {mkdir,cp,rm,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await rm('dist',{recursive:true,force:true});
await mkdir('dist',{recursive:true});
for(const p of ['index.html','culture.html','dashboard.html','driver.html','driver-app-release.json','merchant-tablet.html','delivery-network.html','network-operations.html','hoc-pay.html','driver.webmanifest','driver-sw.js','delivery-demo.html','wedding-catering','brand','app'])await cp(p,'dist/'+p,{recursive:true});
const shared=await readFile(new URL('../../public/js/attribution.js',import.meta.url));
await mkdir('dist/js',{recursive:true});
await writeFile('dist/js/attribution.js',shared);
const html=await readFile('dist/index.html','utf8');
await writeFile('dist/index.html',html.replaceAll('__HOC_ATTR_VERSION__',createHash('sha256').update(shared).digest('hex').slice(0,10)));
