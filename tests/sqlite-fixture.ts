// Socket-free test adapter for restricted environments. This exercises real SQL
// and transactional batches, but does not replace Cloudflare D1/R2 runtime QA.
import {DatabaseSync} from 'node:sqlite';
export function sqliteFixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 const prepare=(sql:string,args:any[]=[])=>({bind:(...values:any[])=>prepare(sql,values),async first(column?:string){const row=db.prepare(sql).get(...args) as any;return row?(column?row[column]:{...row}):null;},async all(){return {results:db.prepare(sql).all(...args).map(r=>({...r})),success:true,meta:{}};},async run(){const q=db.prepare(sql);if(q.columns().length){const results=q.all(...args);const changes=(db.prepare('SELECT changes() n').get() as any).n;return {results:results.map(r=>({...r})),success:true,meta:{changes}};}const r=q.run(...args);return {results:[],success:true,meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}});
 // D1 serializes transactional batches. Keep concurrent requests from opening a second
 // transaction on the fixture's single SQLite connection.
 let previousBatch:Promise<unknown>=Promise.resolve();
 const DB={prepare,batch(statements:any[]){
  const batch=previousBatch.then(async()=>{
   db.exec('BEGIN');
   try{
    const results=[];
    for(const statement of statements)results.push(await statement.run());
    db.exec('COMMIT');
    return results;
   }catch(error){db.exec('ROLLBACK');throw error;}
  });
  previousBatch=batch.catch(()=>undefined);
  return batch;
 }};
 const objects=new Map<string,Uint8Array>();
 const BUCKET={async put(key:string,value:ArrayBuffer|Uint8Array){objects.set(key,new Uint8Array(value).slice());},async get(key:string){const bytes=objects.get(key);if(!bytes)return null;return {body:new ReadableStream({start(c){c.enqueue(bytes);c.close();}}),arrayBuffer:async()=>bytes.slice().buffer};},async delete(key:string){objects.delete(key);}};
 return {DB,BUCKET,dispose:()=>db.close()};
}
