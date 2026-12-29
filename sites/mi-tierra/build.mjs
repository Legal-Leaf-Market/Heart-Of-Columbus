// Keep the functions, database migrations, tests and source outside the published directory.
import {mkdir,cp,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});
await mkdir('dist',{recursive:true});
for(const p of ['index.html','culture.html','dashboard.html','driver.html','driver-app-release.json','merchant-tablet.html','delivery-network.html','network-operations.html','driver.webmanifest','driver-sw.js','delivery-demo.html','wedding-catering','brand','app'])await cp(p,'dist/'+p,{recursive:true});
