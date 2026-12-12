import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, webkit } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const parent = resolve(tmpdir());
const prefix = 'gym-cloud-browser-';
const dist = await mkdtemp(join(parent,prefix));
const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const original = 'gym-product-v3-protected';
const newWorkout = '2026-12-12|base|d0';
const records = new Map([[first,{}],[second,{}]]);
const codes = new Map();
const tokens = new Map();
const applied = new Set();
const json = (response,value) => {
  response.setHeader('Content-Type','application/json');
  response.end(JSON.stringify(value));
};
function fail(response,status) {
  response.writeHead(status,{'Content-Type':'application/json'});
  response.end(JSON.stringify({message:'Fixture rejected the request'}));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const mime = {html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',webmanifest:'application/manifest+json'};
const server = createServer(async (request,response) => {
  const url = new URL(request.url,origin);
  const path = url.pathname;
  try {
    if (path === '/auth/v1/authorize') {
      assert.equal(url.searchParams.get('provider'),'google');
      assert.equal(url.searchParams.get('code_challenge_method'),'s256');
      const callback = new URL(url.searchParams.get('redirect_to'));
      assert.equal(callback.origin,origin);
      assert.equal(callback.pathname,'/Gym/next/');
      const id = request.headers.cookie?.includes('fixture-account=b') ? second : first;
      const code = 'fixture-code-'+(codes.size+1)+'-'+id;
      codes.set(code,{id,challenge:url.searchParams.get('code_challenge')});
      callback.searchParams.set('code',code);
      response.writeHead(302,{location:callback.href}).end();
      return;
    }
    if (path === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
      const body = await readJson(request);
      const login = codes.get(body.auth_code);
      if (!login) return fail(response,400);
      assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'),login.challenge);
      codes.delete(body.auth_code);
      const now = Math.floor(Date.now()/1000);
      const user = {id:login.id,email:login.id===first?'one@example.test':'two@example.test',aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'google'},user_metadata:{}};
      const encode = part => Buffer.from(JSON.stringify(part)).toString('base64url');
      const access = encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:login.id,iat:now,exp:now+3600,role:'authenticated'})+'.fixture';
      tokens.set(access,user);
      return json(response,{access_token:access,refresh_token:'fixture-refresh-'+login.id,expires_in:3600,expires_at:now+3600,token_type:'bearer',user});
    }
    if (path.startsWith('/auth/v1/') || path.startsWith('/rest/v1/')) {
      const owner = tokens.get(request.headers.authorization?.replace(/^Bearer /i,''));
      if (!owner) return fail(response,401);
      if (path === '/auth/v1/user') return json(response,owner);
      if (path === '/auth/v1/logout') return response.writeHead(204).end();
      const shared = records.get(owner.id);
      if (path === '/rest/v1/rpc/gym_read_account') return json(response,shared);
      if (path === '/rest/v1/rpc/gym_apply_account_patch') {
        const patch = await readJson(request);
        const mutation = owner.id+':'+patch.p_mutation_id;
        if (applied.has(mutation)) return json(response,{status:'applied'});
        const keys = patch.p_records.filter(item=>(shared[item.key]?.revision??0)!==item.revision).map(item=>item.key);
        if (keys.length) return json(response,{status:'conflict',keys});
        assert.ok(!JSON.stringify(patch).includes('progressPhotos'));
        for (const item of patch.p_records) shared[item.key]={revision:item.revision+1,value:item.value};
        applied.add(mutation);
        return json(response,{status:'applied'});
      }
    }
    const file = path === '/Gym/next/' ? join(dist,'next.html')
      : path === '/Gym/next/sw.js' ? join(root,'preview-sw.js')
      : /^\/Gym\/next\/assets\/[\w.-]+$/.test(path) ? join(dist,path.slice('/Gym/next/'.length)) : null;
    if (!file) return fail(response,404);
    response.setHeader('Content-Type',mime[extname(file).slice(1)]??'application/octet-stream');
    response.end(await readFile(file));
  } catch (error) {
    console.error('Fixture failure:',error.message);
    fail(response,500);
  }
});

await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin = 'http://127.0.0.1:'+server.address().port;
const start = origin+'/Gym/next/';
const accountPanel = page => page.getByRole('region',{name:'Облачный дневник'});
const profile = page => page.getByRole('button',{name:'Профиль',exact:true}).click();
const nav = (page,name) => page.locator('.react-switch').getByRole('button',{name:new RegExp(name)}).click();
const time = new Date('2026-12-12T12:00:00Z');
let browser;

async function pageFor(context,account) {
  await context.addCookies([{name:'fixture-account',value:account,url:origin}]);
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  await page.goto(start);
  return page;
}

async function signIn(page,email) {
  await profile(page);
  await accountPanel(page).getByRole('button',{name:'Войти через Google'}).click();
  await accountPanel(page).getByText(email,{exact:true}).waitFor({timeout:14000});
  await accountPanel(page).getByText('Сохранено в облаке',{exact:true}).waitFor({timeout:14000});
  assert.ok(!new URL(page.url()).searchParams.has('code'));
}

try {
  execFileSync(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'build','--outDir',dist],{
    cwd:root,
    env:{...process.env,VITE_GYM_SUPABASE_URL:origin,VITE_GYM_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_browser_fixture'},
    stdio:'inherit',
  });
  browser = await webkit.launch();
  const context = await browser.newContext({...devices['iPhone 13'],timezoneId:'UTC'});
  const legacy = await readFile(join(root,'tests/fixtures/root-v3.json'),'utf8');
  await context.addInitScript(({key,snapshot}) => {
    if (!sessionStorage.getItem('fixture-seeded')) {
      sessionStorage.setItem('fixture-seeded','1');
      localStorage.setItem(key,snapshot);
    }
  },{key:original,snapshot:legacy});

  const page = await pageFor(context,'a');
  await signIn(page,'one@example.test');
  console.log('PASS Google PKCE callback with a local OAuth fixture');
  assert.deepEqual(records.get(first),{});
  await accountPanel(page).getByRole('button',{name:/Перенести локальный дневник/}).click();
  await page.getByRole('dialog',{name:'Подтверждение'}).getByRole('button',{name:'Перенести',exact:true}).click();
  await accountPanel(page).getByText(/Перенос готов/).waitFor();
  await accountPanel(page).getByText('Сохранено в облаке',{exact:true}).waitFor();
  assert.ok(records.get(first)['2026-12-11|base|d0']);
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),null,{timeout:20000});
  await context.setOffline(true);
  await nav(page,'Зал');
  await page.getByLabel('Вес',{exact:true}).first().fill('65');
  await page.getByLabel('Повторения',{exact:true}).first().fill('8');
  await page.getByRole('button',{name:'Отметить подход выполненным'}).first().click();
  await page.reload();
  await page.getByRole('button',{name:'Отменить выполнение'}).first().waitFor();
  assert.equal(records.get(first)[newWorkout],undefined);
  await context.setOffline(false);
  await profile(page);
  await accountPanel(page).getByText('Сохранено в облаке',{exact:true}).waitFor();
  assert.equal(records.get(first)[newWorkout].value.ex[0].rows[0].done,true);
  console.log('PASS local import, offline write, reload and sync to the account');

  await accountPanel(page).getByRole('button',{name:'Выйти из аккаунта'}).click();
  await accountPanel(page).getByRole('button',{name:'Войти через Google'}).waitFor();
  await context.addCookies([{name:'fixture-account',value:'b',url:origin}]);
  await signIn(page,'two@example.test');
  await nav(page,'Зал');
  assert.equal(await page.getByRole('button',{name:'Отменить выполнение'}).count(),0);
  assert.deepEqual(records.get(second),{});
  console.log('PASS distinct accounts on the same device do not share workouts');
  await context.close();

  const fresh = await browser.newContext({...devices['iPhone 13'],timezoneId:'UTC'});
  const newPage = await pageFor(fresh,'a');
  await signIn(newPage,'one@example.test');
  await nav(newPage,'Зал');
  await newPage.getByRole('button',{name:'Отменить выполнение'}).first().waitFor();
  assert.equal(await newPage.getByLabel('Повторения',{exact:true}).first().inputValue(),'8');
  console.log('PASS cloud diary restores on a device with no prior storage');
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  if (dirname(resolve(dist)) === parent && basename(dist).startsWith(prefix)) {
    await rm(dist,{recursive:true,force:true,maxRetries:2});
  }
}
