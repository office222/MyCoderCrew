import {test} from 'node:test';
import assert from 'node:assert/strict';
import {context,currentState,saveCurrentState} from '../accounts.js';
test('unauthenticated state access and writes fail closed',async()=>{assert.throws(()=>currentState(),/authenticated/);await assert.rejects(saveCurrentState(),/authenticated/);});
test('concurrent request contexts keep state and writes in their own accounts',async()=>{
 const writes=[];
 const make=(userId)=>({userId,state:{projects:[{id:userId}]},db:{execute:async(sql,params)=>{writes.push(params);},commit:async()=>{}}});
 const run=scope=>context.run(scope,async()=>{await new Promise(resolve=>setImmediate(resolve));assert.equal(currentState().projects[0].id,scope.userId);await saveCurrentState();});
 await Promise.all([run(make('alice')),run(make('bob'))]);
 assert.equal(writes.length,2);for(const [json,id] of writes)assert.equal(JSON.parse(json).projects[0].id,id);
});

test('disconnected requests cannot save through a released connection',async()=>{
 await context.run({closed:true,db:{execute:()=>{throw new Error('Must not reach database');}}},async()=>{await assert.rejects(saveCurrentState(),/closed/);});
});
