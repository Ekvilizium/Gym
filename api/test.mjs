import pg from 'pg'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
if(process.env.PGDATABASE!=='gym_test') throw new Error('Use an isolated gym_test database')
const db=new pg.Client()
await db.connect()
const ids=[]
async function testUser(){
 const id=randomUUID(),token=randomBytes(32).toString('hex')
 await db.query("insert into auth.users(id,google_sub,email) values ($1,$2,'test@example.invalid')",[id,'test-'+id])
 ids.push(id)
 await db.query('insert into auth.sessions(token,owner) values ($1,$2)',[createHash('sha256').update(token).digest('hex'),id])
 return {id,token}
}
async function call(user,path,data={},status=200){
 const res=await fetch('http://127.0.0.1:18444/api/'+path,{method:'POST',headers:{'content-type':'application/json','x-gym':'1','cookie':'__Host-gym='+user.token,origin:'https://127.0.0.1:18444'},body:JSON.stringify({account:user.id,...data})})
 assert.equal(res.status,status,path)
 return res.json()
}
try{
const a=await testUser(),b=await testUser()
assert.equal((await call(a,'me')).user.id,a.id)
const patch={id:randomUUID(),records:[{key:'@settings',revision:0,value:{example:1}}]}
for(let i=0;i<2;i++)assert.equal((await call(a,'apply',patch)).status,'applied')
assert.equal((await call(a,'apply',{...patch,id:randomUUID()})).status,'conflict')
assert.equal((await call(a,'read'))['@settings'].revision,1)
assert.deepEqual(await call(b,'read'),{})
await call(b,'read',{account:a.id},401)
await call(b,'logout')
await call(b,'read',{},401)
await call(b,'google',{credential:'invalid'},401)
console.log('session, isolation, conflict, replay, logout, invalid credential OK')
}finally{
await db.query('delete from auth.users where id=any($1::uuid[])',[ids]);await db.end()
}
