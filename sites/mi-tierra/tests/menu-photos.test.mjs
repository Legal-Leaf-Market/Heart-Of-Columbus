import test from 'node:test';
import assert from 'node:assert/strict';
import {MENU} from '../app/menu-data.mjs';
import {MENU_PHOTOS,PHOTO_SHEETS,photoStyle} from '../app/menu-photos.mjs';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
test('every menu offering has exactly one explicit photographic cell',()=>{
 assert.equal(PHOTO_SHEETS.flat().length,MENU.length);
 assert.deepEqual(Object.keys(MENU_PHOTOS).sort(),MENU.map(x=>x.id).sort());
 const positions=new Set();
 for(const m of MENU){const p=MENU_PHOTOS[m.id],cell=p.src+':'+p.x+':'+p.y;assert.ok(!positions.has(cell));positions.add(cell);assert.ok(p.x<p.columns&&p.y<p.rows);assert.match(photoStyle(m.id),/background-image:url/);assert.ok(existsSync(fileURLToPath(new URL('../'+p.src,import.meta.url))),p.src);}
});
