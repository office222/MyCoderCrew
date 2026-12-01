import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
import {configuredMailer} from './mail.js';
import {installRecovery} from './recovery.js';
import {normalizeEmail,hashPassword,verifyPassword,newToken,tokenHash,sessionToken,sameOrigin} from './security.js';
export const context=new AsyncLocalStorage();
export function installAccounts(app,pool,makeState,options={}){
 const origin=process.env.APP_ORIGIN;
 if(!origin||new URL(origin).origin!==origin) throw new Error('Set APP_ORIGIN to the exact site origin, without a trailing slash.');
 const secure=origin.startsWith('https://');
 if(process.env.NODE_ENV==='production'&&!secure) throw new Error('Production requires an HTTPS APP_ORIGIN.');
 const requireVerified=process.env.NODE_ENV==='production'||options.requireVerified===true;
 const sendEmail=options.sendEmail||configuredMailer();
 if(requireVerified&&!sendEmail)throw new Error('Email verification requires SMTP_HOST and MAIL_FROM.');
 const cookie=(res,token,maxAge)=>res.setHeader('Set-Cookie',`cc_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`);
 const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 const attempts=new Map();
 app.use('/api',(req,res,next)=>{
  res.setHeader('Cache-Control','no-store');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!sameOrigin(req,origin)) return res.status(403).json({error:'Request origin denied.'});
  next();
 });
 app.use('/api/auth',(req,res,next)=>{
  const now=Date.now();
  for(const [key,item] of attempts) if(item.until<now) attempts.delete(key);
  const key=req.ip; const item=attempts.get(key)||{count:0,until:now+15*60*1000};
  if(++item.count>30) return res.status(429).json({error:'Too many account requests. Please try later.'});
  attempts.set(key,item);next();
 });
 const issueEmail=installRecovery(app,pool,{origin,sendEmail});
 app.post('/api/auth/register',wrap(async(req,res)=>{
  let email,passwordHash;
  try{email=normalizeEmail(req.body?.email);passwordHash=await hashPassword(req.body?.password);}catch(e){return res.status(400).json({error:e.message});}
  const name=String(req.body?.name||'').trim();
  if(!name||name.length>120) return res.status(400).json({error:'Enter a name up to 120 characters.'});
  const db=await pool.getConnection();
  try{
   await db.beginTransaction();const id=randomUUID();
   await db.execute('INSERT INTO cc_users(id,email,password_hash,display_name) VALUES(?,?,?,?)',[id,email,passwordHash,name]);
   await db.execute('INSERT INTO cc_workspaces(user_id,state_json) VALUES(?,?)',[id,JSON.stringify(makeState())]);
   await db.commit();
   const emailSent=await issueEmail({id,email},'verify');
   res.status(201).json({ok:true,verificationRequired:requireVerified,message:requireVerified?(emailSent?'Account created. Check your email to verify it.':'Account created, but the verification email could not be delivered. Please request a new link shortly.'):'Account created. You can now log in.'});
  }catch(e){await db.rollback();if(e.code==='ER_DUP_ENTRY') return res.status(409).json({error:'Unable to create account. Try signing in.'});throw e;}finally{db.release();}
 }));
 app.post('/api/auth/login',wrap(async(req,res)=>{
  let email;try{email=normalizeEmail(req.body?.email);}catch{return res.status(401).json({error:'Email or password incorrect.'});}
  const [users]=await pool.execute('SELECT id,password_hash,verified_at FROM cc_users WHERE email=?',[email]);
  // Perform password work even for an unknown email.
  const fallback='scrypt:00000000000000000000000000000000:'+ '00'.repeat(64);
  const valid=await verifyPassword(req.body?.password,users[0]?.password_hash||fallback);
  if(!users[0]||!valid) return res.status(401).json({error:'Email or password incorrect.'});
  if(requireVerified&&!users[0].verified_at)return res.status(403).json({error:'Please verify your email before signing in.',verificationRequired:true});
  const token=newToken();
  await pool.execute('INSERT INTO cc_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',[tokenHash(token),users[0].id,new Date(Date.now()+7*86400000)]);
  cookie(res,token,7*86400);res.json({ok:true});
 }));
 app.post('/api/auth/logout',wrap(async(req,res)=>{
  const token=sessionToken(req.headers.cookie);if(token) await pool.execute('DELETE FROM cc_sessions WHERE token_hash=?',[tokenHash(token)]);
  cookie(res,'',0);res.json({ok:true});
 }));
 app.use('/api',wrap(async(req,res,next)=>{
  const token=sessionToken(req.headers.cookie);if(!token) return res.status(401).json({error:'Please sign in.'});
  const [sessions]=await pool.execute(`SELECT s.user_id FROM cc_sessions s JOIN cc_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP()${requireVerified?' AND u.verified_at IS NOT NULL':''}`,[tokenHash(token)]);
  if(!sessions[0]) return res.status(401).json({error:'Please sign in.'});
  // Row lock serializes writes within an account, including multiple Node processes.
  const db=await pool.getConnection();
  try{
   await db.beginTransaction();
   const [rows]=await db.execute('SELECT state_json FROM cc_workspaces WHERE user_id=? FOR UPDATE',[sessions[0].user_id]);
   if(!rows[0]) throw new Error('Workspace missing.');
   const scope={db,userId:sessions[0].user_id,state:JSON.parse(rows[0].state_json),closed:false,saving:false};
   let closed=false;
   const release=async()=>{scope.closed=true;if(closed||scope.saving)return;closed=true;try{await db.rollback();}finally{db.release();}};
   scope.cleanup=release;
   res.once('finish',()=>{release().catch(console.error);});res.once('close',()=>{release().catch(console.error);});
   context.run(scope,next);
  }catch(e){await db.rollback();db.release();throw e;}
 }));
}
export function currentState(){const scope=context.getStore();if(!scope)throw new Error('No authenticated workspace.');return scope.state;}
export async function saveCurrentState(){
 const scope=context.getStore();if(!scope)throw new Error('No authenticated workspace.');
 if(scope.closed)throw new Error('Request closed before saving.');
 scope.saving=true;
 try{
  await scope.db.execute('UPDATE cc_workspaces SET state_json=? WHERE user_id=?',[JSON.stringify(scope.state),scope.userId]);
  await scope.db.commit();
 }finally{scope.saving=false;if(scope.closed)await scope.cleanup();}
}
