import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import pg from 'pg'
import {OAuth2Client} from 'google-auth-library'
import {randomBytes,createHash} from 'node:crypto'
const db=new pg.Pool({host:process.env.GYM_DB_SOCKET||process.env.HOME+'/gym-host/db',database:process.env.GYM_DB_NAME||'gym',user:'gymapi',max:8})
db.on('error',err=>console.error(err.code))
const app=Fastify({trustProxy:1,bodyLimit:8*1024*1024})
await app.register(cookie)
await app.register(rateLimit,{max:150,timeWindow:60000})
const name='__Host-gym'
const opts={secure:true,httpOnly:true,sameSite:'lax',path:'/'}
const digest=t=>createHash('sha256').update(t||'').digest('hex')
app.addHook('onRequest',async(r,res)=>{
 res.header('Cache-Control','no-store')
 if(r.headers['x-gym']!=='1'||!r.headers['content-type']?.startsWith('application/json')||
   (r.headers.origin && r.headers.origin!=='https://'+r.headers.host))
   return res.code(403).send({error:'Доступ запрещён.'})
})
app.setErrorHandler((err,r,res)=>{
 const code=err.statusCode||500
 if(code>=500) console.error(err.code)
 res.code(code).send({error:code===429?'Слишком много запросов. Попробуй позже.':'Не удалось выполнить запрос.'})
})
const clientId=process.env.GOOGLE_CLIENT_ID
const google=new OAuth2Client(clientId)
const challenge='__Host-gym-challenge'
const authLimit={bodyLimit:16384,config:{rateLimit:{max:30,timeWindow:60000}}}
app.post('/api/config',authLimit,async(r,res)=>{
 if(!clientId)return {configured:false}
 const seed=randomBytes(32).toString('hex')
 res.setCookie(challenge,seed,{...opts,maxAge:900})
 return {clientId,nonce:digest(seed)}
})
app.post('/api/google',authLimit,async(r,res)=>{
 const deny=()=>res.code(401).send({error:'Google не подтвердил вход. Обнови страницу и попробуй ещё раз.'})
 const seed=r.cookies[challenge]
 if(!clientId||!seed||typeof r.body?.credential!=='string')return deny()
 let p
 try{
 const ticket=await google.verifyIdToken({idToken:r.body.credential,audience:clientId})
 p=ticket.getPayload()
 }catch{return deny()}
 if(!p?.sub||!p.email_verified||!p.email||p.nonce!==digest(seed))return deny()
 const u=(await db.query('insert into auth.users(google_sub,email) values ($1,$2) on conflict(google_sub) do update set email=excluded.email returning id,email,release',[p.sub,p.email])).rows[0]
 const token=randomBytes(32).toString('hex')
 await db.query('delete from auth.sessions where expires<=now() or token=$1',[digest(r.cookies[name])])
 await db.query('insert into auth.sessions(token,owner) values ($1,$2)',[digest(token),u.id])
 res.clearCookie(challenge,opts)
 res.setCookie(name,token,{...opts,maxAge:2592000})
 return u
})
app.post('/api/logout',async(r,res)=>{
 await db.query('delete from auth.sessions where token=$1',[digest(r.cookies[name])])
 res.clearCookie(name,opts)
 return {}
})
app.post('/api/:route',async(r,res)=>{
 const u=(await db.query('select u.id,u.email,u.release from auth.users u join auth.sessions s on s.owner=u.id where s.token=$1 and s.expires>now()',[digest(r.cookies[name])])).rows[0]
 if(r.params.route==='me') return {user:u??null}
 if(!u||u.id!==r.body?.account)return res.code(401).send({error:'Войди в аккаунт заново.'})
 if(r.params.route==='release'){
 await db.query('update auth.users set release=greatest(release,$1) where id=$2',[r.body.release,u.id])
 return {}
 }
 const conn=await db.connect()
 try{
 await conn.query('begin')
 await conn.query("select set_config('gym.owner',$1,true)",[u.id])
 const q=r.params.route==='read'?await conn.query('select gym_read_account() result'):
 r.params.route==='apply'?await conn.query('select gym_apply_account_patch($1,$2) result',[r.body.id,JSON.stringify(r.body.records)]):null
 await conn.query('commit')
 return q?q.rows[0].result:res.code(404).send({})
 }catch(e){await conn.query('rollback');throw e}finally{conn.release()}
})
await db.query('select 1')
await app.listen({host:'127.0.0.1',port:Number(process.env.GYM_API_PORT||18443)})
