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
const pages = process.env.GYM_PAGES_DIR;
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
      const expiry = Math.max(now, Math.floor(time.getTime()/1000)) + 86400;
      const user = {id:login.id,email:login.id===first?'one@example.test':'two@example.test',aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'google'},user_metadata:{}};
      const encode = part => Buffer.from(JSON.stringify(part)).toString('base64url');
      const access = encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:login.id,iat:now,exp:expiry,role:'authenticated'})+'.fixture';
      tokens.set(access,user);
      return json(response,{access_token:access,refresh_token:'fixture-refresh-'+login.id,expires_in:expiry-now,expires_at:expiry,token_type:'bearer',user});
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
    if (pages && ['/Gym/','/Gym/index.html'].includes(path)) {
      const html = await readFile(join(dist,'next.html'),'utf8');
      response.setHeader('Content-Type',mime.html);
      response.end(html.replaceAll('./assets/gym.webmanifest','./manifest.webmanifest').replaceAll('./assets/','./next/assets/'));
      return;
    }
    const file = pages && ['/Gym/manifest.webmanifest','/Gym/icon.svg'].includes(path) ? join(pages,basename(path))
      : ['/Gym/next/','/Gym/next/index.html'].includes(path) ? join(dist,'next.html')
      : path === '/Gym/next/sw.js' || (pages && path === '/Gym/sw.js') ? join(root,'preview-sw.js')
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

async function pageFor(context,account,address=start) {
  await context.addCookies([{name:'fixture-account',value:account,url:origin}]);
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  await page.goto(address);
  return page;
}

async function signIn(page,email) {
  await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
  await accountPanel(page).getByRole('button',{name:'Войти через Google'}).click();
  await profile(page);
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

  const page = await pageFor(context,'a',pages ? origin+'/Gym/' : start);
  if (pages) {
    await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/Gym/');
    assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
    console.log('PASS public root opens the required login screen');
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/Gym/sw.js'),null,{timeout:20000});
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
    await context.setOffline(false);
    console.log('PASS an offline revisit to the public root also requires sign-in');
  }
  const localBeforeLogin = await page.evaluate(key => localStorage.getItem(key),original);
  assert.equal(localBeforeLogin,legacy);
  await signIn(page,'one@example.test');
  console.log('PASS Google PKCE callback with a local OAuth fixture');
  assert.deepEqual(records.get(first),{});
  const [localDownload] = await Promise.all([
    page.waitForEvent('download'),
    accountPanel(page).getByRole('button',{name:'Скачать локальный дневник'}).click(),
  ]);
  const localCopy = JSON.parse(await readFile(await localDownload.path(),'utf8'));
  assert.equal(localCopy.state.progressPhotos[0].id,'fixture-photo');
  await accountPanel(page).getByRole('button',{name:/Перенести локальный дневник/}).click();
  await page.getByRole('dialog',{name:'Подтверждение'}).getByRole('button',{name:'Перенести',exact:true}).click();
  await accountPanel(page).getByText(/Перенос готов/).waitFor();
  await accountPanel(page).getByText('Сохранено в облаке',{exact:true}).waitFor();
  assert.ok(records.get(first)['2026-12-11|base|d0']);
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/Gym/next/sw.js'),null,{timeout:20000});
  await context.setOffline(true);
  await nav(page,'Зал');
  await page.getByLabel('Вес',{exact:true}).first().fill('65');
  await page.getByLabel('Повторения',{exact:true}).first().fill('8');
  await page.getByRole('button',{name:'Отметить подход выполненным'}).first().click();
  await page.reload();
  await page.getByRole('button',{name:'Отменить выполнение'}).first().waitFor();
  assert.equal(records.get(first)[newWorkout],undefined);
  await page.getByRole('button',{name:/Пошаговая тренировка/}).click();
  const offlineFocus = page.getByRole('dialog',{name:'Пошаговая тренировка'});
  await offlineFocus.getByRole('button',{name:'Выйти в список'}).waitFor();
  assert.ok(await page.evaluate(async () => (await document.fonts.load('700 16px Manrope','Подход')).length > 0));
  await offlineFocus.getByRole('button',{name:'Выйти в список'}).click();
  await context.setOffline(false);
  await profile(page);
  await accountPanel(page).getByText('Сохранено в облаке',{exact:true}).waitFor();
  assert.equal(records.get(first)[newWorkout].value.ex[0].rows[0].done,true);
  console.log('PASS local import, offline write, reload and sync to the account');

  await accountPanel(page).getByRole('button',{name:'Выйти из аккаунта'}).click();
  await accountPanel(page).getByRole('button',{name:'Войти через Google'}).waitFor();
  assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
  await context.addCookies([{name:'fixture-account',value:'b',url:origin}]);
  await signIn(page,'two@example.test');
  await page.clock.setFixedTime(new Date('2026-12-12T23:55:00Z'));
  await nav(page,'Зал');
  assert.equal(await page.getByRole('button',{name:'Отменить выполнение'}).count(),0);
  assert.deepEqual(records.get(second),{});
  console.log('PASS distinct accounts on the same device do not share workouts');
  await page.clock.setFixedTime(new Date('2026-12-13T00:05:00Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.locator('.workout-date').getByText(/13 декабря/).waitFor();
  await page.getByLabel('Вес',{exact:true}).first().fill('60');
  await page.getByLabel('Повторения',{exact:true}).first().fill('8');
  await page.getByRole('button',{name:'Отметить подход выполненным'}).first().click();
  await profile(page);
  await accountPanel(page).getByText('Сохранено в облаке',{exact:true}).waitFor();
  assert.equal(records.get(second)['2026-12-13|base|d0'].value.ex[0].rows[0].done,true);
  assert.equal(records.get(second)[newWorkout],undefined);
  console.log('PASS a new workout is saved under the new date after midnight');
  const [token,user] = [...tokens.entries()].find(([,value]) => value.id === second);
  const nonGoogle = await browser.newContext({...devices['iPhone 13'],timezoneId:'UTC'});
  await nonGoogle.addInitScript(({token,user}) => {
    localStorage.setItem('gym-google-session-v1', JSON.stringify({
      access_token:token, refresh_token:'different-sign-in-provider', expires_at:Math.floor(Date.now()/1000)+3600,
      token_type:'bearer', user:{...user,app_metadata:{provider:'email',providers:['email']}},
    }));
  },{token,user});
  const emailPage = await pageFor(nonGoogle,'b');
  await emailPage.getByText('Для Gym нужен вход через Google.').waitFor();
  assert.equal(await emailPage.getByLabel('Навигация',{exact:true}).count(),0);
  await nonGoogle.close();
  console.log('PASS an existing email-only session cannot open the diary');
  await context.close();

  const fresh = await browser.newContext({...devices['iPhone 13'],timezoneId:'UTC'});
  const newPage = await pageFor(fresh,'a');
  await signIn(newPage,'one@example.test');
  await nav(newPage,'Зал');
  await newPage.getByRole('button',{name:'Отменить выполнение'}).first().waitFor();
  assert.equal(await newPage.getByLabel('Повторения',{exact:true}).first().inputValue(),'8');
  console.log('PASS cloud diary restores on a device with no prior storage');

  await newPage.emulateMedia({reducedMotion:'reduce'});
  await newPage.getByRole('button',{name:/Пошаговая тренировка/}).click();
  const focus = newPage.getByRole('dialog',{name:'Пошаговая тренировка'});
  await newPage.evaluate(() => {document.documentElement.dataset.theme='light';});
  const submit = focus.getByRole('button',{name:'Записать подход',exact:true});
  assert.equal(await submit.evaluate(button => getComputedStyle(button).backgroundColor),'rgb(192, 55, 21)');
  await newPage.evaluate(() => {document.documentElement.dataset.theme='dark';});
  await focus.getByRole('button',{name:'Увеличить вес',exact:true}).click();
  await focus.getByRole('button',{name:'Увеличить повторения',exact:true}).click();
  assert.equal(await focus.getByRole('spinbutton',{name:'Вес',exact:true}).inputValue(),'67.5');
  assert.equal(await focus.getByRole('spinbutton',{name:'Повторения',exact:true}).inputValue(),'9');
  assert.equal(await newPage.evaluate(() => document.activeElement?.tagName === 'INPUT'),false);
  await focus.getByRole('button',{name:'Записать подход',exact:true}).click();
  await focus.getByRole('heading',{name:'Время отдыха'}).waitFor();
  await focus.getByRole('button',{name:'Пропустить отдых'}).click();
  await focus.getByRole('heading',{name:'Упражнение выполнено'}).waitFor();
  await focus.getByRole('button',{name:'Добавить ещё подход'}).click();
  await focus.getByRole('button',{name:'Действия с упражнением'}).click();
  const actions = focus.getByRole('dialog',{name:'Действия с упражнением'});
  await actions.getByRole('button',{name:'Написать заметку'}).click();
  const notes = focus.getByRole('dialog',{name:'Заметка',exact:true});
  await notes.getByRole('textbox',{name:'Заметка к упражнению'}).fill('Тестовая заметка');
  await notes.getByRole('button',{name:'Сохранить заметку'}).click();
  await focus.getByRole('button',{name:'Записать подход',exact:true}).click();
  await focus.getByRole('button',{name:'Пропустить отдых'}).click();
  await focus.getByRole('button',{name:'К итогам тренировки'}).click();
  await focus.getByRole('button',{name:'Завершить тренировку',exact:true}).click();
  await focus.getByRole('heading',{name:'Тренировка завершена'}).waitFor();
  await focus.getByRole('button',{name:'Выйти в список'}).click();
  await profile(newPage);
  await accountPanel(newPage).getByText('Сохранено в облаке',{exact:true}).waitFor();
  const savedExercise = records.get(first)[newWorkout].value.ex[0];
  assert.equal(savedExercise.rows[1].done,true);
  assert.equal(savedExercise.note,'Тестовая заметка');
  assert.equal(records.get(first)[newWorkout].value.finished,true);
  console.log('PASS the redesigned workout records a set with buttons and saves a note with reduced motion');
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  if (dirname(resolve(dist)) === parent && basename(dist).startsWith(prefix)) {
    await rm(dist,{recursive:true,force:true,maxRetries:2});
  }
}
