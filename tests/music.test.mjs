import assert from 'node:assert/strict'
import test from 'node:test'
import { MusicDirector } from '../src/engine/musicDirector.ts'
import { FeedbackGate } from '../src/engine/progressFeedback.ts'
import { phaseAt, loopBuffer } from '../src/engine/music.ts'
import { initial } from '../src/game/chapter.ts'
const base={phase:'listen',location:'Trail',obstacle:false,waterCleared:false,seedProgress:0,discoveryBits:0}
const event=(kind,at=1)=>({kind,at})
test('score responds to sustained actual obstacles, with hold and exit hysteresis',()=>{
 const d=new MusicDirector()
 assert.equal(d.update(base,0),'exploration')
 for(let t=1;t<17;t++)assert.equal(d.update({...base,obstacle:t%2===0},t),'exploration')
 d.update(base,17)
 assert.equal(d.update({...base,obstacle:true},20),'exploration')
 assert.equal(d.update({...base,obstacle:true},22),'challenge')
 assert.equal(d.update(base,23),'challenge')
 assert.equal(d.update({...base,obstacle:true},26),'challenge')
 assert.equal(d.update(base,33),'challenge')
 assert.equal(d.update(base,41),'exploration')
})
test('saved phase selects appropriate score without needing a repeated reward event',()=>{
 for(const [s,wanted] of [[{...base,phase:'open'},'challenge'],[{...base,phase:'carry',waterCleared:true},'restoration'],[{...base,phase:'roam',waterCleared:true,seedProgress:2},'restoration']]){
  const d=new MusicDirector();assert.equal(d.update(s,0),wanted);assert.equal(d.update(s,100),wanted)
 }
})
test('new places debounce; repeated visits and waterline/sprint-like changes do not restart score',()=>{
 const d=new MusicDirector();d.update(base,0)
 d.update({...base,location:'Arch'},20)
 assert.equal(d.update(base,20.5),'exploration')
 d.update({...base,location:'Arch'},21)
 assert.equal(d.update({...base,location:'Arch'},23),'discovery')
 assert.equal(d.update({...base,location:'Arch'},44),'exploration')
 for(let t=45;t<80;t++)assert.equal(d.update({...base,location:t%2?'Trail':'Arch',speed:t%2?0:9,waterline:t%2},t),'exploration')
})
test('completion gates distinguish cancel, actual success and flowing water; reload seeds all guards',()=>{
 const gate=new FeedbackGate();const story={...initial,started:true};gate.reset(story,0)
 assert.equal(gate.collect(story,0,[event('miss'),event('peel')]),undefined)
 const peeled={...story,peel:true}
 assert.equal(gate.collect(peeled,0,[event('peel')]),'milestone')
 assert.equal(gate.collect(peeled,0,[event('peel')]),undefined)
 const flowing={...peeled,brace:true}
 assert.equal(gate.collect(flowing,0,[event('brace'),event('flow')]),'water')
 assert.equal(gate.collect(flowing,0,[event('flow')]),undefined)
 const planted={...flowing,seed:'planted'};gate.reset(planted,7)
 assert.equal(gate.collect(planted,7,['brace','peel','flow','take','sow','bloom'].map(k=>event(k))),undefined)
 assert.equal(gate.grab(81),true);assert.equal(gate.grab(81),false);assert.equal(gate.grab(91),true)
})
test('codec guards extract the exact period at native sample rates, reject incomplete data',()=>{
 for(const sr of [24000,44100,48000]){
  const len=72*sr,guard=.25*sr,a=Float32Array.from({length:len+2*guard},(_,i)=>i%997),channels=[]
  const ctx={createBuffer:(n,length,rate)=>({length,sampleRate:rate,copyToChannel:(data,c)=>channels[c]=new Float32Array(data)})}
  const decoded={numberOfChannels:2,length:a.length,sampleRate:sr,getChannelData:()=>a}
  const b=loopBuffer(ctx,decoded,{loopSeconds:72,guardSeconds:.25})
  assert.equal(b.length,len);assert.equal(channels[0][0],a[guard]);assert.equal(channels[1].at(-1),a[guard+len-1])
  assert.throws(()=>loopBuffer(ctx,{...decoded,length:len},{loopSeconds:72,guardSeconds:.25}),/Incomplete/)
 }
 assert.equal(phaseAt(74,2,72),0);assert.equal(phaseAt(1,2,72),71)
})
