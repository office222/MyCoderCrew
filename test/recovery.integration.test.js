import {test} from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import express from 'express';
import {readFile} from 'node:fs/promises';
import {installAccounts,currentState} from '../accounts.js';
import {tokenHash} from '../security.js';

test('MariaDB email verification and password recovery', {skip:!process.env.CC_INTEGRATION_DB_PORT,timeout:30000},async t=>{
 const pool=mysql.createPool({host:'127.0.0.1',port:Number(process.env.CC_INTEGRATION_DB_PORT),user:'root',multipleStatements:true,timezone:'Z'});
 const db=await pool.getConnection();const database='cc_recovery_'+Date.now();let server;
 try{
  await db.query('CREATE DATABASE '+database+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');await db.query('USE '+database);await db.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
  // Every pool connection selects this isolated test database.
  const appPool=mysql.createPool({host:'127.0.0.1',port:Number(process.env.CC_INTEGRATION_DB_PORT),user:'root',database,timezone:'Z'});
  const outbox=[];process.env.APP_ORIGIN='http://127.0.0.1:33318';
  const app=express();app.use(express.json());installAccounts(app,appPool,()=>({projects:[]}),{requireVerified:true,sendEmail:async message=>{outbox.push(message);}});
  app.get('/api/state',(req,res)=>res.json(currentState()));app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
  server=app.listen(33318,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const request=async(route,body,cookie)=>{const res=await fetch(process.env.APP_ORIGIN+route,{method:body?'POST':'GET',headers:{Origin:process.env.APP_ORIGIN,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};};
  const email='verified@example.com',password='a good testing password 456',replacement='a different long password 789';
  let verifyToken,resetToken,oldCookie;
  const mailToken=purpose=>outbox.at(-1).text.match(new RegExp('#'+purpose+'=([a-f0-9]{64})'))[1];
  await t.test('new accounts must verify; token hash only is stored',async()=>{
   const reg=await request('/api/auth/register',{email,password,name:'Verified user'});assert.equal(reg.status,201);assert.equal(reg.body.verificationRequired,true);assert.equal(outbox.length,1);verifyToken=mailToken('verify');
   const [rows]=await db.execute('SELECT token_hash FROM cc_email_tokens');assert.equal(rows[0].token_hash,tokenHash(verifyToken));assert.notEqual(rows[0].token_hash,verifyToken);
   assert.equal((await request('/api/auth/login',{email,password})).status,403);
  });
  await t.test('verification is single-use and enables login',async()=>{
   assert.equal((await request('/api/auth/verify-email',{token:verifyToken})).status,200);
   assert.equal((await request('/api/auth/verify-email',{token:verifyToken})).status,400);
   const login=await request('/api/auth/login',{email,password});assert.equal(login.status,200);oldCookie=login.cookie;
  });
  await t.test('recovery response does not disclose whether an account exists',async()=>{
   const known=await request('/api/auth/forgot-password',{email});resetToken=mailToken('reset');const unknown=await request('/api/auth/forgot-password',{email:'unknown@example.com'});assert.deepEqual(known.body,unknown.body);
   assert.equal((await request('/api/auth/verify-email',{token:resetToken})).status,400);
  });
  await t.test('password reset consumes the link and revokes existing sessions',async()=>{
   assert.equal((await request('/api/auth/reset-password',{token:resetToken,password:replacement})).status,200);
   assert.equal((await request('/api/state',null,oldCookie)).status,401);
   assert.equal((await request('/api/auth/reset-password',{token:resetToken,password:replacement})).status,400);
   assert.equal((await request('/api/auth/login',{email,password})).status,401);
   assert.equal((await request('/api/auth/login',{email,password:replacement})).status,200);
  });
  await t.test('expired reset links and invalid tokens fail',async()=>{
   await request('/api/auth/forgot-password',{email});const token=mailToken('reset');await db.execute('UPDATE cc_email_tokens SET expires_at=?',[new Date(Date.now()-60000)]);
   assert.equal((await request('/api/auth/reset-password',{token,password})).status,400);
   assert.equal((await request('/api/auth/reset-password',{token:'bad',password})).status,400);
  });
  await t.test('two concurrent reset links allow only one successful reset',async()=>{
   await request('/api/auth/forgot-password',{email});const a=mailToken('reset');await request('/api/auth/forgot-password',{email});const b=mailToken('reset');
   const results=await Promise.all([request('/api/auth/reset-password',{token:a,password}),request('/api/auth/reset-password',{token:b,password:replacement})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,400],JSON.stringify(results));
  });
  await new Promise(resolve=>server.close(resolve));server=null;await appPool.end();
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.query('DROP DATABASE IF EXISTS '+database);db.release();await pool.end();}
});
