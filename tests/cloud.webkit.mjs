import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, chromium, webkit } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const pages = process.env.GYM_PAGES_DIR;
const captures = process.env.GYM_SCREEN_CAPTURES;
const parent = resolve(tmpdir());
const prefix = 'gym-cloud-browser-';
const dist = await mkdtemp(join(parent,prefix));
const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const original = 'gym-product-v3-protected';
let offlineFixture=false;
const seen = new Map();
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
  if(offlineFixture && path.startsWith('/rest/v1/'))return request.socket.destroy();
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
      if (path === '/auth/v1/user') {
        if(request.method==='PUT')seen.set(owner.id,(await readJson(request)).data.gym_release);
        owner.user_metadata={gym_release:seen.get(owner.id)};
        return json(response,owner)
      }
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
const nav = page => page.getByRole('navigation',{name:'Навигация',exact:true});
async function workout(page) {
  if (!await nav(page).isVisible()) await page.getByRole('button',{name:'Назад',exact:true}).click();
  await nav(page).getByRole('button',{name:'Сегодня',exact:true}).click();
  await page.getByRole('button',{name:'Открыть журнал подходов'}).click();
  await page.getByRole('button',{name:/Пошаговая тренировка/}).waitFor();
  assert.equal(await nav(page).count(),0);
}

async function capture(page,file) {
  if (!captures) return;
  await mkdir(captures,{recursive:true});
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(captures,file+'.png'),animations:'disabled',scale:'css'});
}
const time = new Date('2026-12-12T12:00:00Z');
let browser;

async function pageFor(context,account,address=start) {
  await context.addCookies([{name:'fixture-account',value:account,url:origin}]);
  const page = await context.newPage();
  page.setDefaultTimeout(18000); page.on("pageerror",e=>console.error(e.message));
  await page.clock.setFixedTime(time);
  await page.goto(address);
  return page;
}

async function signIn(page,email) {
  await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
  await accountPanel(page).getByRole('button',{name:'Войти через Google'}).click();
  const notes=page.getByRole('dialog',{name:'Что нового в Gym'});
  const id=email.startsWith('one')?first:second;
  if(!seen.has(id)){
    await notes.waitFor();await capture(page,'release');
    await notes.getByRole('button',{name:'Понятно'}).click();
    await notes.waitFor({state:'hidden'});
  }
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
  browser = process.env.GYM_CHROMIUM ? await chromium.launch({executablePath:process.env.GYM_CHROMIUM}) : await webkit.launch();
  const context = await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},timezoneId:'UTC'});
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
    const loginButton=accountPanel(page).getByRole('button',{name:'Войти через Google'});
    assert.equal(await loginButton.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(255, 91, 46)');
    const appleIcon=page.locator('link[rel="apple-touch-icon"]');
    assert.equal(await appleIcon.getAttribute('href'),'./next/assets/gym-apple-touch.png');
    console.log('PASS public root opens the required login screen');
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/Gym/sw.js'),null,{timeout:20000});
    offlineFixture=true; await context.setOffline(true);
  if(process.env.GYM_CHROMIUM)await context.route("**/rest/v1/**",route=>route.abort("internetdisconnected"));
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
    offlineFixture=false; await context.setOffline(false);
  if(process.env.GYM_CHROMIUM)await context.unroute("**/rest/v1/**");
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
  offlineFixture=true; await context.setOffline(true);
  if(process.env.GYM_CHROMIUM)await context.route("**/rest/v1/**",route=>route.abort("internetdisconnected"));
  await workout(page);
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
  offlineFixture=false; await context.setOffline(false);
  if(process.env.GYM_CHROMIUM)await context.unroute("**/rest/v1/**");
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
  await workout(page);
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
  const nonGoogle = await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},timezoneId:'UTC'});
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

  const fresh = await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},timezoneId:'UTC'});
  const newPage = await pageFor(fresh,'a');
  await signIn(newPage,'one@example.test');
  assert.equal(await newPage.getByRole('dialog',{name:'Что нового в Gym'}).count(),0);
  await newPage.getByRole('button',{name:/История обновлений/}).click();
  await newPage.getByRole('button',{name:'Готово',exact:true}).click();
  console.log('PASS release notes per account, cross-device dismissal and manual history');
  await workout(newPage);
  await newPage.getByRole('button',{name:'Отменить выполнение'}).first().waitFor();
  assert.equal(await newPage.getByLabel('Повторения',{exact:true}).first().inputValue(),'8');
  console.log('PASS cloud diary restores on a device with no prior storage');

  await newPage.locator('.workout-date').click();
  const dateSheet=newPage.getByRole('dialog',{name:'Календарь тренировок'});
  await dateSheet.getByRole('button',{name:'Выбрать 12.12.2026'}).waitFor();
  await dateSheet.getByRole('button',{name:'Закрыть',exact:true}).click();
  await newPage.getByRole('button',{name:'+ Добавить упражнение',exact:true}).click();
  const exerciseSheet=newPage.getByRole('dialog',{name:'Добавить упражнение',exact:true});
  await exerciseSheet.getByRole('button',{name:'Сохранить',exact:true}).waitFor();
  await exerciseSheet.getByRole('button',{name:'Закрыть',exact:true}).click();
  console.log('PASS the detailed workout opens the redesigned calendar and exercise sheets');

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

  const bottom = nav(newPage);
  assert.deepEqual(await bottom.getByRole('button').allTextContents(),['Сегодня','Программы','В зал','Прогресс','Профиль']);
  await bottom.getByRole('button',{name:'Сегодня',exact:true}).click();
  await newPage.getByRole('heading',{name:'Сегодня',exact:true}).waitFor();
  await capture(newPage,'01-today');
  await bottom.getByRole('button',{name:'Прогресс',exact:true}).click();
  await newPage.getByRole('heading',{name:'Прогресс',exact:true}).waitFor();
  assert.equal(await newPage.locator('.gym-heatmap span').count(),84);
  await capture(newPage,'02-progress');
  await newPage.getByRole('button',{name:'История упражнения',exact:true}).click();
  const historyPanel = newPage.getByRole('dialog',{name:'История упражнения'});
  await historyPanel.getByRole('button',{name:'Закрыть',exact:true}).click();
  await newPage.getByRole('button',{name:'Календарь тренировок'}).click();
  await newPage.getByRole('heading',{name:'Календарь тренировок'}).waitFor();
  await capture(newPage,'03-calendar');
  await newPage.getByRole('button',{name:'Назад',exact:true}).click();
  await newPage.getByRole('button',{name:/^Нагрузка по мышцам/}).click();
  await newPage.getByRole('heading',{name:'Анатомия нагрузки'}).waitFor();
  await capture(newPage,'10-muscles');

  await bottom.getByRole('button',{name:'Программы',exact:true}).click();
  await newPage.getByRole('heading',{name:'Программы',exact:true}).waitFor();
  await capture(newPage,'04-programs');
  await newPage.getByRole('button',{name:'Шаблоны',exact:true}).click();
  await newPage.getByRole('button',{name:'Посмотреть',exact:true}).first().click();
  await newPage.getByRole('dialog',{name:'Старт в зале'}).getByRole('button',{name:'Закрыть',exact:true}).click();
  await capture(newPage,'11-templates');
  await newPage.getByRole('button',{name:'Мои программы',exact:true}).click();
  await newPage.getByRole('button',{name:/^Библиотека упражнений/}).click();
  await newPage.getByRole('heading',{name:'Упражнения',exact:true}).waitFor();
  await newPage.getByRole('searchbox',{name:'Поиск упражнения'}).fill('Жим штанги лёжа');
  const search=newPage.getByRole('searchbox',{name:'Поиск упражнения'});
  await search.fill('хаммер грудь');
  await newPage.getByRole('button',{name:/^Жим в Хаммере одной рукой/}).waitFor();
  await search.fill('Bench Press');
  await newPage.getByRole('button',{name:/^Жим штанги лёжа/}).first().waitFor();
  await search.fill('Тренажёр номер 19');
  await newPage.getByRole('button',{name:'Добавить своё упражнение'}).click();
  const creator=newPage.getByRole('dialog',{name:'Своё упражнение'});
  await creator.getByRole('button',{name:'Сохранить упражнение'}).click();
  await newPage.getByRole('button',{name:/^Тренажёр номер 19/}).waitFor();
  await newPage.getByRole('button',{name:'Все упражнения',exact:true}).click();
  await search.fill('Жим штанги лёжа');
  await capture(newPage,'05-library');
  await newPage.getByRole('button',{name:/^Жим штанги лёжа/}).first().click();
  const techniquePanel=newPage.getByRole('dialog',{name:'Жим штанги лёжа',exact:true});
  await techniquePanel.getByRole('button',{name:'В избранное'}).click();
  await techniquePanel.getByRole('button',{name:'Закрыть',exact:true}).click();

  await profile(newPage);
  await newPage.getByRole('heading',{name:'Профиль',exact:true}).waitFor();
  await capture(newPage,'06-profile');
  await newPage.getByRole('button',{name:'Фото прогресса',exact:true}).click();
  await newPage.getByRole('heading',{name:'Фото прогресса',exact:true}).waitFor();
  assert.equal(await newPage.getByRole('img',{name:'Фото прогресса',exact:true}).count(),0);
  await newPage.getByLabel('Открыть файлы').setInputFiles({name:'gym-local.json',mimeType:'application/json',buffer:Buffer.from(legacy)});
  await newPage.getByRole('img',{name:'Фото прогресса',exact:true}).waitFor();
  await capture(newPage,'12-photos');
  await newPage.getByRole('button',{name:'Назад',exact:true}).click();
  for (const [link,heading] of [['Замеры тела','Замеры тела'],['Питание','Питание'],['Помощник','Помощник'],['Резервная копия','Резервная копия']]) {
    await newPage.getByRole('button',{name:link,exact:true}).click();
    await newPage.getByRole('heading',{name:heading,exact:true}).waitFor();
    await capture(newPage,{'Замеры тела':'13-measurements','Питание':'14-nutrition','Помощник':'15-coach','Резервная копия':'16-backup'}[link]);
    await newPage.getByRole('button',{name:'Назад',exact:true}).click();
  }
  await newPage.getByRole('button',{name:'Настройки',exact:true}).click();
  await newPage.getByRole('button',{name:'Светлая',exact:true}).click();
  await newPage.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  await capture(newPage,'07-settings-light');
  await bottom.getByRole('button',{name:'Сегодня',exact:true}).click();
  const cta=newPage.locator('.gym-home .gym-page-action .gym-button--primary');
  assert.equal(await cta.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(192, 55, 21)');
  assert.ok((await cta.boundingBox()).y > 844*2/3);
  await capture(newPage,'08-today-light');
  if(captures) {
    for(const [tab,shot] of [['Прогресс','after-progress-light'],['Программы','after-programs-light']]) {
      await bottom.getByRole('button',{name:tab,exact:true}).click();
      await newPage.getByRole('heading',{name:tab,exact:true}).waitFor();
      await capture(newPage,shot);
    }
    await profile(newPage);
    await newPage.getByRole('heading',{name:'Профиль',exact:true}).waitFor();
    await capture(newPage,'after-profile-light');
  }
  console.log('PASS redesigned sections, profile routes, private photo preview, mobile navigation and light theme with reduced motion');

  await bottom.getByRole('button',{name:'Программы',exact:true}).click();
  await newPage.getByRole('button',{name:'Копировать',exact:true}).first().click();
  await newPage.getByRole('textbox',{name:'Название программы'}).fill('Проверка редактора');
  await newPage.getByRole('button',{name:/^Выбрать упражнение/}).click();
  const picker=newPage.getByRole('dialog',{name:'Выбор упражнения'});
  await picker.getByRole('textbox',{name:'Поиск упражнения'}).fill('Тренажёр номер 19');
  await picker.getByRole('button',{name:/^Тренажёр номер 19/}).waitFor();
  assert.equal(records.get(first)['@settings'].value.training.custom[0].name,'Тренажёр номер 19');
  console.log('PASS Russian and English search and personal exercises in cloud and editor');
  await picker.getByRole('textbox',{name:'Поиск упражнения'}).fill('Жим ногами');
  await picker.getByRole('button',{name:/^Жим ногами/}).first().click();
  await picker.getByRole('button',{name:/^Добавить выбранные/}).click();
  const items=newPage.locator('[data-sort-row]');
  const firstExercise=items.nth(0).locator('.plan-ex-title');
  assert.match(await firstExercise.innerText(),/^Жим штанги лёжа/);
  const handle=items.nth(0).getByRole('button',{name:/^Перетащить/});
  await handle.scrollIntoViewIfNeeded();
  const from=await handle.boundingBox();
  const target=await items.nth(1).boundingBox();
  await newPage.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await newPage.mouse.down();
  await newPage.mouse.move(from.x+from.width/2,target.y+target.height/2,{steps:6});
  await newPage.mouse.up();
  await firstExercise.getByText('Жим ногами',{exact:true}).waitFor();
  await capture(newPage,'09-plan-editor');
  await newPage.getByRole('button',{name:'Настройки Жим ногами',exact:true}).click();
  await newPage.getByLabel('Тип упражнения').selectOption('time');
  await newPage.getByRole('button',{name:'Сохранить программу'}).click();
  await newPage.getByRole('heading',{name:'Проверка редактора',exact:true}).waitFor();
  await profile(newPage);
  await accountPanel(newPage).getByText('Сохранено в облаке',{exact:true}).waitFor();
  const edited=records.get(first)['@settings'].value.plans.find(plan=>plan.name==='Проверка редактора');
  assert.deepEqual(edited.days[0].ex.map(exercise=>exercise.name),['Жим ногами','Жим штанги лёжа']);
  assert.equal(edited.days[0].ex[0].mode,'time');
  console.log('PASS drag reorders an exercise and the saved program keeps the new order');

  await bottom.getByRole('button',{name:'Сегодня',exact:true}).click();
  await newPage.getByRole('button',{name:'Начать тренировку',exact:true}).click();
  const timed = newPage.getByRole('dialog',{name:'Пошаговая тренировка'});
  await timed.getByRole('heading',{name:'Жим ногами',exact:true}).waitFor();
  await timed.getByLabel('Фактическое время, сек.').fill('12');
  await timed.getByRole('button',{name:'Записать подход',exact:true}).click();
  await timed.getByRole('heading',{name:'Время отдыха'}).waitFor();
  const countdown=timed.locator('.gym-rest-clock');
  const seconds=async()=>Number((await countdown.getAttribute('aria-label')).match(/\d+/)[0]);
  const initial=await seconds();
  await newPage.clock.setFixedTime(new Date(+time+15000));
  await newPage.reload();
  await timed.getByRole('heading',{name:'Время отдыха'}).waitFor({timeout:8000});
  assert.equal(await seconds(),initial-15);
  await newPage.clock.setFixedTime(new Date(+time+1200000));
  await newPage.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await timed.getByRole('heading',{name:'Время отдыха'}).waitFor({state:'hidden',timeout:2000});
  console.log('PASS rest survives reload and expires after suspended clock jump');
  await timed.getByRole('button',{name:'Выйти в список'}).click();
  await profile(newPage);
  await accountPanel(newPage).getByText('Сохранено в облаке',{exact:true}).waitFor();
  assert.equal(records.get(first)['2026-12-12|'+edited.id+'|'+edited.days[0].id].value.ex[0].rows[0].seconds,12);
  console.log('PASS the redesigned timed exercise saves the elapsed seconds');
  await bottom.getByRole('button',{name:'Сегодня',exact:true}).click();
  await newPage.getByRole('button',{name:/Выбрать время или свободную/}).click();
  const separate=newPage.getByRole('dialog',{name:'Новая тренировка'});
  await separate.waitFor(); await capture(newPage,"separate");
  await separate.getByLabel('Время',{exact:true}).selectOption('30');
  await separate.getByRole('button',{name:'Начать отдельную тренировку'}).click();
  await timed.getByRole('heading',{name:'Жим ногами',exact:true}).waitFor();
  await timed.getByRole('button',{name:'Действия с упражнением'}).click();
  await timed.getByRole('button',{name:'Калькулятор блинов'}).click();
  await timed.getByText('На каждую сторону').waitFor();
  assert.ok(Object.keys(records.get(first)).some(key=>key.includes('|run-')));
  assert.equal(records.get(first)[newWorkout].value.finished,true);
  console.log('PASS independent same-day workout and plate calculator');
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  if (dirname(resolve(dist)) === parent && basename(dist).startsWith(prefix)) {
    await rm(dist,{recursive:true,force:true,maxRetries:2});
  }
}
