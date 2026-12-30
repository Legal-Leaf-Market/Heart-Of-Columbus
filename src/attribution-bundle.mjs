// One source of attribution logic, bundled into the existing entry points.
// These entry points must still work if a separate network request is blocked.
import {readFile,writeFile} from 'node:fs/promises';
export async function bundleAttribution(out){
  const source=await readFile(new URL('js/attribution.js',out),'utf8');
  for(const file of ['site.js','cart.js']){
    const path=new URL('js/'+file,out);
    await writeFile(path,source+'\n'+await readFile(path,'utf8'));
  }
}
