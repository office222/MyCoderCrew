import {test} from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {tokenHash} from '../security.js';

test('MariaDB integration: actual server routes and persistent account isolation', {skip: !process.env.CC_INTEGRATION_DB_PORT, timeout:60000}, async t=>{
 let db;
 for(let attempt=0;attempt<50;attempt++){try{db=await mysql.createConnection({host:'127.0.0.1',port:Number(process.env.CC_INTEGRATION_DB_PORT),user:'root',multipleStatements:true});break;}catch(error){if(attempt===49)throw error;await new Promise(resolve=>setTimeout(resolve,100));}}
 const database='cc_test_'+Date.now();
 const dbUser=database,dbPassword=randomBytes(24).toString('hex');
 const origin='http://127.0.0.1:33317';
 let server;
 const start=async()=>{
  server=spawn(process.execPath,['server.js'],{cwd:new URL('..',import.meta.url),env:{...process.env,DB_HOST:'127.0.0.1',DB_PORT:process.env.CC_INTEGRATION_DB_PORT,DB_USER:dbUser,DB_PASSWORD:dbPassword,DB_NAME:database,APP_ORIGIN:origin,NODE_ENV:'test',PORT:'33317',OPENAI_API_KEY:''},stdio:['ignore','pipe','pipe']});
  let errors='';server.stderr.on('data',chunk=>errors+=chunk);
  await Promise.race([new Promise(resolve=>server.stdout.on('data',chunk=>{if(String(chunk).includes('running'))resolve();})),once(server,'exit').then(([code])=>{throw new Error('Server exited '+code+' '+errors);}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Startup timed out '+errors)),10000);timer.unref();})]);
 };
 const stop=async()=>{if(server&&server.exitCode===null){const closed=once(server,'exit');server.kill();await closed;}};
 const request=async(path,{cookie,method='GET',body,requestOrigin=origin}={})=>{
  const res=await fetch(origin+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(method!=='GET'?{'Content-Type':'application/json',Origin:requestOrigin}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  return {status:res.status,headers:res.headers,body:await res.json()};
 };
 let alice,bob,aliceProject,bobProject,aliceThread;
 const password='this is a test password 456';
 try{
  await db.query('CREATE DATABASE '+database+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await db.query("CREATE USER '"+dbUser+"'@'127.0.0.1' IDENTIFIED BY '"+dbPassword+"'");await db.query("GRANT SELECT, INSERT, UPDATE, DELETE ON "+database+".* TO '"+dbUser+"'@'127.0.0.1'");
  await db.query('USE '+database);await db.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
  await start();
  await t.test('reject unauthenticated access and foreign origins',async()=>{
   assert.equal((await request('/api/state')).status,401);
   assert.equal((await request('/api/auth/register',{method:'POST',body:{},requestOrigin:'https://other.example'})).status,403);
  });
  await t.test('email migration upgrades the earlier account schema without losing users',async()=>{
   const migrationDB=database+'_migration';
   await db.query('CREATE DATABASE '+migrationDB+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
   try{
    await db.query('USE '+migrationDB);
    const latest=await readFile(new URL('../schema.sql',import.meta.url),'utf8');
    const earlier=latest.split('CREATE TABLE cc_email_tokens')[0].replace(' verified_at DATETIME NULL,\n','');
    await db.query(earlier);
    await db.execute('INSERT INTO cc_users(id,email,password_hash,display_name) VALUES(?,?,?,?)',['migration-test','migration@example.com','fixture','Existing test user']);
    await db.query(await readFile(new URL('../migration-002-email.sql',import.meta.url),'utf8'));
    const [users]=await db.query('SELECT display_name,verified_at FROM cc_users');assert.equal(users[0].display_name,'Existing test user');assert.equal(users[0].verified_at,null);
   }finally{await db.query('USE '+database);await db.query('DROP DATABASE '+migrationDB);}
  });
  await t.test('registration creates distinct empty workspaces and rejects duplicates',async()=>{
   for(const email of ['alice@example.com','bob@example.com'])assert.equal((await request('/api/auth/register',{method:'POST',body:{name:'Test 🧪',email,password}})).status,201);
   assert.equal((await request('/api/auth/register',{method:'POST',body:{name:'Duplicate',email:'ALICE@example.com',password}})).status,409);
   const [rows]=await db.query('SELECT COUNT(*) AS n FROM cc_workspaces');assert.equal(rows[0].n,2);
  });
  await t.test('wrong password denied, successful logins set protected cookies and store hashed sessions',async()=>{
   assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'alice@example.com',password:'wrong'}})).status,401);
   for(const email of ['alice@example.com','bob@example.com']){
    const r=await request('/api/auth/login',{method:'POST',body:{email,password}});assert.equal(r.status,200);
    const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);
    if(email.startsWith('alice'))alice=cookie.split(';')[0];else bob=cookie.split(';')[0];
   }
   const [rows]=await db.execute('SELECT token_hash FROM cc_sessions WHERE token_hash=?',[tokenHash(alice.split('=')[1])]);assert.equal(rows.length,1);
  });
  await t.test('only own projects visible; demo records absent',async()=>{
   const a=(await request('/api/state',{cookie:alice})).body,b=(await request('/api/state',{cookie:bob})).body;
   aliceProject=a.projects[0].id;bobProject=b.projects[0].id;aliceThread=a.projects[0].threads[0].id;
   assert.notEqual(aliceProject,bobProject);
   for(const state of [a,b]){assert.equal(state.projects.length,1);for(const field of ['files','approvals','uploads','library'])assert.deepEqual(state.projects[0][field],[]);assert.deepEqual(state.projects[0].threads[0].messages,[]);}
  });
  await t.test('cross-account project IDs cannot select, chat, save notes, or move messages',async()=>{
   for(const [suffix,body] of [['select',{}],['chat',{message:'unauthorized'}],['library',{content:'unauthorized'}],['threads',{name:'unauthorized'}],['approvals/unknown/toggle',{}]])assert.equal((await request('/api/projects/'+aliceProject+'/'+suffix,{cookie:bob,method:'POST',body})).status,404);
   const chat=await request('/api/projects/'+aliceProject+'/chat',{cookie:alice,method:'POST',body:{message:'test',threadId:aliceThread}});assert.equal(chat.status,200);
   const messageId=chat.body.state.projects[0].threads[0].messages[0].id;
   assert.equal((await request('/api/projects/'+aliceProject+'/messages/'+messageId+'/move',{cookie:alice,method:'POST',body:{targetProjectId:bobProject}})).status,404);
  });
  await t.test('concurrent writes persist without lost updates, including Unicode',async()=>{
   const results=await Promise.all(Array.from({length:12},(_,i)=>request('/api/projects',{cookie:alice,method:'POST',body:{name:'Project '+i+' café 🍕'}})));
   for(const r of results)assert.equal(r.status,200);
   const state=(await request('/api/state',{cookie:alice})).body;assert.equal(state.projects.length,13);assert.equal(new Set(state.projects.map(p=>p.id)).size,13);
   assert.equal((await request('/api/state',{cookie:bob})).body.projects.length,1);
  });
  await t.test('saved work survives Node restart',async()=>{await stop();await start();assert.equal((await request('/api/state',{cookie:alice})).body.projects.length,13);});
  if(process.env.CC_PLAYWRIGHT_MODULE)await t.test('browser registration, login, chat and logout on desktop and mobile',async()=>{
   const {chromium}=await import(process.env.CC_PLAYWRIGHT_MODULE);
   const browser=await chromium.launch({headless:true,executablePath:process.env.CC_BROWSER_EXECUTABLE,args:['--no-sandbox']});
   try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin);await page.waitForURL('**/login');
    await page.getByRole('link',{name:'Create an account',exact:true}).click();await page.getByLabel('Your name').fill('Browser Test');await page.getByLabel('Email',{exact:true}).fill('browser@example.com');await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Create account',exact:true}).click();await page.getByText('Account created. You can now log in.').waitFor();
    await page.getByRole('button',{name:'Log in',exact:true}).click();await page.waitForURL(origin+'/');await page.locator('#chatTitle').filter({hasText:'Idea Shaping'}).waitFor();
    await page.locator('#messageInput').fill('Browser test');await page.locator('#sendBtn').click();await page.getByText('OpenAI is not configured yet on the server.',{exact:false}).waitFor();
    await page.getByRole('button',{name:'Log out',exact:true}).click();await page.waitForURL('**/login');
    await page.setViewportSize({width:390,height:844});await page.getByRole('link',{name:'Forgot your password?',exact:true}).click();await page.getByRole('button',{name:'Send reset link',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
   }finally{await browser.close();}
  });
  await t.test('expired sessions and logged-out sessions are denied',async()=>{
   await db.execute('UPDATE cc_sessions SET expires_at=? WHERE token_hash=?',[new Date(Date.now()-60000),tokenHash(bob.split('=')[1])]);
   assert.equal((await request('/api/state',{cookie:bob})).status,401);
   const r=await request('/api/auth/logout',{cookie:alice,method:'POST'});assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/Max-Age=0/);
   assert.equal((await request('/api/state',{cookie:alice})).status,401);
  });
 }finally{await stop();await db.query('DROP DATABASE IF EXISTS '+database);await db.query("DROP USER IF EXISTS '"+dbUser+"'@'127.0.0.1'");await db.end();}
});
