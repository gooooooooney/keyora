import assert from 'node:assert/strict';
import {createVaultTransport} from '../../../../src/adapters/http/vault/client.ts';
import {accountVaultSchema} from '../../../../src/contracts/vault.ts';
import {encryptObject,decryptObject} from '../../../../src/core/crypto/vault.ts';
import {encodeUtf8} from '../../../../src/core/crypto/encoding.ts';
import {createVaultRuntime} from '../../../../src/web/session/vault-runtime.ts';
import fixture from '/root/.t3/worktrees/keyora/t3-d9457a41-39581ea42541a48d/tests/integration/vault/fixtures/encrypted-vaults.json';
const key=Uint8Array.from(Buffer.from(fixture.vaultKeyHex,'hex'));
const header={vaultId:fixture.command.vaultId,generationId:fixture.command.generationId,vaultRevision:1,keyRevision:1,masterEnvelope:fixture.command.masterEnvelope,recoveryEnvelope:fixture.command.recoveryEnvelope,objects:[],trash:[]};
const record=(id='recheck-record')=>({id,revision:1,name:'recheck marker',username:'',password:'fictional-recheck-secret',website:'',notes:'',folderId:null,favorite:false,deletedAt:null});
async function object(kind='record',field='',value=kind==='record'?record():{id:'recheck-folder',name:'fictional-recheck-folder'}) {
 const plaintext=encodeUtf8(JSON.stringify(value));
 const obj=await encryptObject({vaultKey:key,vaultId:header.vaultId,generationId:header.generationId,...(field?{[field]:'00000000-0000-4000-8000-000000000009'}:{}),objectId:value.id,kind,revision:1,plaintext});
 assert.deepEqual(await decryptObject(key,obj),plaintext); return obj;
}
let checks=0;
async function probe(label,raw,valid=false) {
 let candidate=raw;
 const runtime=createVaultRuntime(createVaultTransport(async()=>Response.json(candidate)));
 try {
 const reply=await runtime.execute('unlock',{kind:'unlock',masterPassword:fixture.masterPassword});
 if(valid) {assert.equal(reply.kind,'result'); assert.equal(reply.view.kind,'open'); assert.equal(reply.view.data.records.length,raw.objects.filter(o=>o.kind==='record').length); assert.deepEqual(reply.view.data.records,await Promise.all(raw.objects.filter(o=>o.kind==='record').map(async o=>JSON.parse(new TextDecoder().decode(await decryptObject(key,o))))));}
 else {assert.equal(reply.kind,'error'); assert.equal(reply.view.kind,'locked'); assert.ok(!JSON.stringify(reply).includes('fictional-recheck'));}
 console.log(JSON.stringify({label,parse:accountVaultSchema.safeParse(raw).success,result:reply.kind,code:reply.code,view:reply.view.kind,objects:raw.objects.length})); checks++;
 if(valid) {
 candidate={...raw,objects:[...raw.objects,await object('folder','generationId')]};
 const refresh=await runtime.execute('refresh',{kind:'refresh',cleanup:false});
 assert.equal(refresh.kind,'error');assert.equal(refresh.code,'integrity');assert.equal(refresh.view.kind,'locked');assert.ok(!JSON.stringify(refresh).includes('fictional-recheck'));checks++;
 console.log(JSON.stringify({label:label+' then mixed refresh',result:refresh.kind,code:refresh.code,view:refresh.view.kind}));
 }
 } finally {runtime.dispose();}
}
const good=await object();
for(const kind of ['record','folder']) for(const field of ['vaultId','generationId']) await probe(kind+' foreign '+field,{...header,objects:[good,await object(kind,field)]});
await probe('coherent record and folder',{...header,objects:[good,await object('folder')]},true);
for(const field of ['vaultId','generationId']) await probe('root '+field,{...header,[field]:'00000000-0000-4000-8000-000000000009',objects:[good]});
await probe('envelope key revision',{...header,keyRevision:2,objects:[good]});
await probe('duplicate object',{...header,objects:[good,good]});
await probe('trash dangling',{...header,objects:[good],trash:[{objectId:'missing',deletedAt:1,purgeAt:2592000001}]});
await probe('inner revision mismatch',{...header,objects:[good,await object('record','',{...record('bad'),revision:2})]});
await probe('missing folder reference',{...header,objects:[good,await object('record','',{...record('bad'),folderId:'missing'})]});
await probe('unknown domain field',{...header,objects:[good,await object('record','',{...record('bad'),extra:'bad'})]});
await probe('trash plaintext mismatch',{...header,objects:[good],trash:[{objectId:'recheck-record',deletedAt:1,purgeAt:2592000001}]});
const bulk=[];for(let i=0;i<1000;i++)bulk.push(await object('record','',record('bulk-'+i)));
await probe('coherent 1000 record control',{...header,objects:bulk},true);
console.log(JSON.stringify({checks,head:'ba077801e49114e0ebf8d38af99f53cb913952c3'}));
