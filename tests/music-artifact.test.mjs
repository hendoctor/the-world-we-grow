import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {artifact} from '../tools/artifact.mjs'
async function fixture(run){
 const root=await mkdtemp(path.join(os.tmpdir(),'wwg-audio-artifact-'))
 try{
  await mkdir(path.join(root,'licenses'))
  await writeFile(path.join(root,'index.html'),'<title>The World We Grow</title>')
  for(const name of ['three','dm-sans','cormorant-garamond','materials'])await writeFile(path.join(root,'licenses',name+'.txt'),'notice '.repeat(40))
  await run(root)
 }finally{
  assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert(path.basename(root).startsWith('wwg-audio-artifact-'))
  await rm(root,{recursive:true,force:true})
 }
}
test('optional media must exactly match a reviewed, complete hash/size manifest',async()=>fixture(async root=>{
 const folder=path.join(root,'old-culvert');await mkdir(folder)
 const media=Buffer.from('original-media-fixture'),row={file:'old-culvert/menu.mp4',bytes:media.length,sha256:createHash('sha256').update(media).digest('hex')}
 await writeFile(path.join(folder,'menu.mp4'),media)
 await assert.rejects(artifact(root),/Missing optional media manifest/)
 await writeFile(path.join(folder,'manifest.json'),JSON.stringify({revision:3,files:[row]}))
 assert((await artifact(root)).version.optionalBytes>media.length)
 await writeFile(path.join(folder,'menu.mp4'),Buffer.from('changed-media-fixture!'))
 await assert.rejects(artifact(root),/Changed media/)
 await writeFile(path.join(folder,'menu.mp4'),media);await writeFile(path.join(folder,'extra.txt'),'unreviewed')
 await assert.rejects(artifact(root),/Unreviewed optional asset/)
}))
test('the existing core budget and extension restriction still apply',async()=>fixture(async root=>{
 await writeFile(path.join(root,'private.json'),'{}');await assert.rejects(artifact(root),/Unexpected file/)
 await rm(path.join(root,'private.json'));await writeFile(path.join(root,'oversized.bin'),Buffer.alloc(8*1024*1024))
 await assert.rejects(artifact(root),/Static core budget exceeded/)
}))
