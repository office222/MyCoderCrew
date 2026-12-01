import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,normalizeEmail,newToken,tokenHash,sessionToken,sameOrigin} from '../security.js';
test('password hashing uses independent salts and verifies exact passwords',async()=>{const a=await hashPassword('a sufficiently long password');const b=await hashPassword('a sufficiently long password');assert.notEqual(a,b);assert.equal(await verifyPassword('a sufficiently long password',a),true);assert.equal(await verifyPassword('wrong password',a),false);assert.equal(await verifyPassword('x','broken'),false);});
test('reject short and oversized passwords',async()=>{await assert.rejects(hashPassword('short'));await assert.rejects(hashPassword('x'.repeat(257)));});
test('normalize emails and reject malformed values',()=>{assert.equal(normalizeEmail(' Person@Example.COM '),'person@example.com');for(const value of ['abc','x@y','a b@c.com','','ü@example.com'])assert.throws(()=>normalizeEmail(value));});
test('session tokens are random and cookie parsing is exact',()=>{const a=newToken();assert.notEqual(a,newToken());assert.equal(tokenHash(a).length,64);assert.notEqual(tokenHash(a),a);assert.equal(sessionToken('other=1; cc_session='+a),a);assert.equal(sessionToken('evilcc_session='+a),null);assert.equal(sessionToken('cc_session='+a+'bad'),null);});
test('mutations require the exact configured origin',()=>{assert.equal(sameOrigin({headers:{origin:'https://mycodercrew.com'}},'https://mycodercrew.com'),true);assert.equal(sameOrigin({headers:{origin:'https://evil.example'}},'https://mycodercrew.com'),false);assert.equal(sameOrigin({headers:{}},'https://mycodercrew.com'),false);});

test('malformed stored hash is rejected without throwing',async()=>{assert.equal(await verifyPassword('a valid long password','scrypt:bad:'+ 'zz'.repeat(64)),false);});

test('email validation rejects recipient lists and header syntax',()=>{
 for(const email of ['a,b@example.com','name <a@example.com>','a@example.com,b@example.com','a(comment)@example.com','a..b@example.com','.a@example.com','a@-example.com'])assert.throws(()=>normalizeEmail(email));
 assert.equal(normalizeEmail('Craig+crew@example.com'),'craig+crew@example.com');
});
