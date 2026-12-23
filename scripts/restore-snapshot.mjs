import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const digest=value=>createHash('sha256').update(value).digest('hex');
const tableNames=['cases','items','jobs','leads','audit','conversations'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

// Always restores to a NEW directory and SQLite file. No network, live writes,
// account credentials or execution of queued jobs. Suitable for recovery drills.
export async function restoreSnapshot(input,output){
 const destination=path.resolve(output);await mkdir(destination,{recursive:false,mode:0o700});
 let db;try{
  let manifest,files=0;const seen=new Set();
  for await(const line of createInterface({input:createReadStream(input),crlfDelay:Infinity})){
   if(!line.trim())continue;
   const record=JSON.parse(line);
   if(!manifest){
    if(record.type!=='manifest'||record.manifest?.format!=='casepilot-matter-snapshot'||record.manifest.version!==1||digest(JSON.stringify(record.manifest))!==record.sha256)throw new Error('Invalid or corrupted snapshot manifest.');
    manifest=record.manifest;
    if(!uuid.test(manifest.id)||!uuid.test(manifest.caseId)||typeof manifest.tenant!=='string'||!Array.isArray(manifest.objects)||manifest.objects.length>100||Object.keys(manifest.tables).sort().join()!==tableNames.toSorted().join())throw new Error('Unsupported snapshot scope.');
    if(manifest.tables.cases.length!==1||manifest.tables.cases[0].id!==manifest.caseId||manifest.tables.items.filter(r=>r.kind==='document'||r.kind==='evidence_attachment').length!==manifest.objects.length)throw new Error('Incomplete matter snapshot.');
    db=new DatabaseSync(path.join(destination,'recovery.sqlite'));db.exec('PRAGMA foreign_keys=ON');
    const journal=JSON.parse(await readFile(path.join(root,'drizzle/meta/_journal.json'),'utf8'));
    for(const entry of journal.entries)db.exec(await readFile(path.join(root,'drizzle',entry.tag+'.sql'),'utf8'));
    db.exec('BEGIN');
    for(const table of tableNames){
     const allowed=new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name));
     for(const row of manifest.tables[table]){
      if(row.tenant!==manifest.tenant||(table!=='cases'&&row.case_id!==manifest.caseId))throw new Error('Cross-matter snapshot row rejected.');
      const columns=Object.keys(row);if(!columns.length||columns.some(c=>!allowed.has(c)))throw new Error('Unsupported snapshot column.');
      db.prepare(`INSERT INTO ${table} (${columns.map(c=>'"'+c+'"').join(',')}) VALUES (${columns.map(()=>'?').join(',')})`).run(...columns.map(c=>row[c]));
     }
    }
    db.exec('COMMIT');await mkdir(path.join(destination,'objects'),{mode:0o700});
    continue;
   }
   if(record.type!=='object'||seen.has(record.documentId))throw new Error('Unexpected or repeated snapshot object.');
   const expected=manifest.objects.find(o=>o.documentId===record.documentId);
   const document=manifest.tables.items.find(o=>o.id===record.documentId&&(o.kind==='document'||o.kind==='evidence_attachment'));
   if(!expected||!document||!uuid.test(record.documentId))throw new Error('Unexpected evidence file.');
   const metadata=JSON.parse(document.body),bytes=Buffer.from(record.data,'base64');
   const extension=document.kind==='document'?'pdf':metadata.extension;
   if(!['pdf','jpg','png','webp'].includes(extension)||bytes.length!==expected.bytes||bytes.length>8*1024*1024||digest(bytes)!==expected.sha256||expected.sha256!==metadata.sha||expected.key!==metadata.key)throw new Error('Evidence file integrity check failed.');
   await writeFile(path.join(destination,'objects',record.documentId+'.'+extension),bytes,{mode:0o600,flag:'wx'});seen.add(record.documentId);files++;
  }
  if(!manifest||files!==manifest.objects.length)throw new Error('Snapshot is incomplete.');
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Restored database integrity check failed.');
  const report={offlineOnly:true,caseId:manifest.caseId,snapshotId:manifest.id,tables:Object.fromEntries(tableNames.map(t=>[t,db.prepare(`SELECT count(*) n FROM ${t}`).get().n])),documentsVerified:files,verifiedAt:new Date().toISOString()};
  await writeFile(path.join(destination,'manifest.json'),JSON.stringify(manifest,null,2),{mode:0o600});
  await writeFile(path.join(destination,'verification.json'),JSON.stringify(report,null,2),{mode:0o600});
  db.close();db=undefined;return report;
 }catch(error){db?.close();await rm(destination,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&path.basename(process.argv[1])==='restore-snapshot.mjs'&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [input,output]=process.argv.slice(2);if(!input||!output){console.error('Usage: node scripts/restore-snapshot.mjs <snapshot.ndjson> <NEW-directory>');process.exitCode=1;}
 else try{console.log(JSON.stringify(await restoreSnapshot(input,output),null,2));}catch(e){console.error(e.message);process.exitCode=1;}
}
