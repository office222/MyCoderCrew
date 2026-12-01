import {newToken,tokenHash,hashPassword} from './security.js';
export function installRecovery(app,pool,{origin,sendEmail}){
 const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 const accepted='If that address has an account, an email will be sent with the next step.';
 async function issue(user,purpose){
  if(!sendEmail) return false;
  const token=newToken();
  const expires=new Date(Date.now()+(purpose==='verify'?24*60:30)*60000);
  await pool.execute('INSERT INTO cc_email_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,?,?)',[tokenHash(token),user.id,purpose,expires]);
  const url=origin+'/login#'+purpose+'='+token;
  try{
   await sendEmail({to:user.email,subject:purpose==='verify'?'Verify your MyCoderCrew email':'Reset your MyCoderCrew password',text:(purpose==='verify'?'Confirm your email address':'Choose a new password')+' by opening this link:\n\n'+url+'\n\n'+(purpose==='verify'?'This link expires in 24 hours.':'This link expires in 30 minutes.')+' If you did not request this, you can ignore this email.'});
   return true;
  }catch{
   await pool.execute('DELETE FROM cc_email_tokens WHERE token_hash=?',[tokenHash(token)]);
   console.error('Account email delivery failed. Check mail service configuration.');return false;
  }
 }
 for(const [route,purpose] of [['resend-verification','verify'],['forgot-password','reset']]){
  app.post('/api/auth/'+route,wrap(async(req,res)=>{
   const email=String(req.body?.email||'').trim().toLowerCase();
   const [users]=await pool.execute('SELECT id,email,verified_at FROM cc_users WHERE email=?',[email]);
   if(users[0]&&(purpose!=='verify'||!users[0].verified_at))await issue(users[0],purpose);
   res.json({ok:true,message:accepted});
  }));
 }
 for(const [route,purpose] of [['verify-email','verify'],['reset-password','reset']]){
  app.post('/api/auth/'+route,wrap(async(req,res)=>{
   const token=String(req.body?.token||'');
   if(!/^[a-f0-9]{64}$/.test(token))return res.status(400).json({error:'This link is invalid or has expired.'});
   let passwordHash;
   if(purpose==='reset')try{passwordHash=await hashPassword(req.body?.password);}catch(e){return res.status(400).json({error:e.message});}
   const [candidate]=await pool.execute('SELECT user_id FROM cc_email_tokens WHERE token_hash=? AND purpose=?',[tokenHash(token),purpose]);
   if(!candidate[0])return res.status(400).json({error:'This link is invalid or has expired.'});
   for(let attempt=0;attempt<3;attempt++){
    const db=await pool.getConnection();
    try{
     await db.beginTransaction();
     // Acquire the same account lock first for every consumption request.
     await db.execute('SELECT id FROM cc_users WHERE id=? FOR UPDATE',[candidate[0].user_id]);
     const [tokens]=await db.execute('SELECT user_id FROM cc_email_tokens WHERE token_hash=? AND purpose=? AND expires_at>UTC_TIMESTAMP() FOR UPDATE',[tokenHash(token),purpose]);
     if(!tokens[0]){await db.rollback();return res.status(400).json({error:'This link is invalid or has expired.'});}
     const userId=tokens[0].user_id;
     if(purpose==='verify')await db.execute('UPDATE cc_users SET verified_at=COALESCE(verified_at,UTC_TIMESTAMP()) WHERE id=?',[userId]);
     else{
      await db.execute('UPDATE cc_users SET password_hash=? WHERE id=?',[passwordHash,userId]);
      await db.execute('DELETE FROM cc_sessions WHERE user_id=?',[userId]);
     }
     await db.execute('DELETE FROM cc_email_tokens WHERE user_id=? AND purpose=?',[userId,purpose]);
     await db.commit();return res.json({ok:true});
    }catch(error){
     await db.rollback();
     if(error.code==='ER_LOCK_DEADLOCK'&&attempt<2)continue;
     throw error;
    }finally{db.release();}
   }
  }));
 }
 return issue;
}
