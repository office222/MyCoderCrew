import {randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
export function normalizeEmail(value){
 const email=String(value||'').trim().toLowerCase();
 const parts=email.split('@');
 const local=parts[0],domain=parts[1];
 const valid=parts.length===2&&local.length<=64&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)&&!local.startsWith('.')&&!local.endsWith('.')&&!local.includes('..')&&domain.length<=253&&domain.includes('.')&&domain.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
 if(email.length>254||!valid)throw new Error('Enter a valid email address.');
 return email;
}
export async function hashPassword(password){
 if(typeof password!=='string'||password.length<12||password.length>256) throw new Error('Use a password between 12 and 256 characters.');
 const salt=randomBytes(16).toString('hex');
 const key=await scrypt(password,salt,64);
 return `scrypt:${salt}:${key.toString('hex')}`;
}
export async function verifyPassword(password,stored){
 if(typeof password!=='string'||password.length>256) return false;
 const [algorithm,salt,hex]=String(stored).split(':');
 if(algorithm!=='scrypt'||!/^[a-f0-9]{32}$/.test(salt||'')||!/^[a-f0-9]{128}$/.test(hex||'')) return false;
 const key=await scrypt(password,salt,64);
 return timingSafeEqual(key,Buffer.from(hex,'hex'));
}
export const newToken=()=>randomBytes(32).toString('hex');
export const tokenHash=token=>createHash('sha256').update(token).digest('hex');
export function sessionToken(cookie=''){
 const match=cookie.match(/(?:^|;\s*)cc_session=([a-f0-9]{64})(?:;|$)/);
 return match?.[1]||null;
}
export function sameOrigin(req,origin){return req.headers.origin===origin;}
