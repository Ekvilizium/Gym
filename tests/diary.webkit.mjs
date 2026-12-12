import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, webkit } from 'playwright';

const directory = dirname(fileURLToPath(import.meta.url));
const react = resolve(process.env.GYM_NEXT_DIR ?? join(directory,'..'));
const legacyPath = process.argv[2];
const legacy = legacyPath ? resolve(legacyPath) : null;
const fixture = await readFile(join(directory,'fixtures/root-v3.json'),'utf8');
const KEY = 'gym-product-v3-protected';
const originalKey = 'gym-product-v3';
const at = new Date('2026-12-12T23:55:00Z');
const afterMidnight = new Date('2026-12-13T00:05:00Z');
const contentTypes = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.svg':'image/svg+xml', '.jpg':'image/jpeg',
  '.webmanifest':'application/manifest+json',
};
const server = createServer(async (request, response) => {
  const path = new URL(request.url,'http://localhost').pathname;
  let file;
  if (legacy && path === '/Gym/') file = join(legacy,'index.html');
  else if (path === '/Gym/next/') file = join(react,'dist/next.html');
  else if (path === '/Gym/next/sw.js') file = join(react,'preview-sw.js');
  else if (/^\/Gym\/next\/assets\/[\w.-]+$/.test(path)) file = join(react,'dist',path.slice('/Gym/next/'.length));
  else if (legacy && (/^\/Gym\/exercise-media\/(?:[\w-]+\/)?[\w.-]+$/.test(path) || /^\/Gym\/(?:diary-[\w-]+\.js|sw\.js|index\.html|icon\.svg|manifest\.webmanifest)$/.test(path))) {
    file = join(legacy,path.slice('/Gym/'.length));
  }
  if (!file) return response.writeHead(404).end();
  try {
    const bytes = await readFile(file);
    response.setHeader('Content-Type',contentTypes[extname(file)] ?? 'application/octet-stream');
    response.end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(resolveListen => server.listen(0,'127.0.0.1',resolveListen));
const url = 'http://127.0.0.1:' + server.address().port + '/Gym/';
const browser = await webkit.launch();
const device = {...devices['iPhone 13'],timezoneId:'UTC',acceptDownloads:true};
const raw = (page,key=KEY) => page.evaluate(key => localStorage.getItem(key),key);
const state = async page => JSON.parse(await raw(page));
const count = async page => Object.values((await state(page)).sessions)
  .flatMap(session => session.ex.flatMap(exercise => exercise.rows)).filter(row => row.done).length;
const openRoot = (page,screen) => page.locator('nav [data-id="'+screen+'"]').click();
const openNext = (page,name) => page.locator('.react-switch').getByRole('button',{name:new RegExp(name)}).click();
const seed = (page,key,value) => page.addInitScript(({key,value}) => {
  if (!sessionStorage.getItem('fixture-seeded')) {
    sessionStorage.setItem('fixture-seeded','yes');
    localStorage.setItem(key,value);
  }
},{key,value});
const download = async (page,button) => {
  const [file] = await Promise.all([page.waitForEvent('download'),button.click()]);
  return readFile(await file.path(),'utf8');
};
const openBackup = async page => {
  await openNext(page,'Ещё');
  await page.getByRole('button',{name:/Резервная копия/}).click();
};
const importCopy = async (page,copy) => {
  await page.locator('input[type=file]').setInputFiles({
    name:'backup.json',mimeType:'application/json',buffer:Buffer.from(copy),
  });
  const dialog = page.getByRole('dialog',{name:'Подтверждение'});
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    dialog.getByRole('button',{name:'Восстановить',exact:true}).click(),
  ]);
};
async function check(name,action,withWorkers=false) {
  const context = await browser.newContext({...device,serviceWorkers:withWorkers?'allow':'block'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(9500);
    await page.clock.setFixedTime(at);
    await action(page,context);
    console.log('PASS '+name);
  } finally {
    await context.close();
  }
}
try {
  if (legacy) await check('root: dates, two saved sets and resume after reload', async page => {
    await page.goto(url);
    await openRoot(page,'train');
    await page.clock.setFixedTime(afterMidnight);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    assert.equal(await page.locator('#date').inputValue(),'2026-12-13');
    for (let i=0;i<2;i++) {
      await page.locator('[data-row="0,'+i+',r"]').fill('8');
      await page.locator('[data-act=done][data-id="0,'+i+'"]').click();
    }
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)??'null')?.revision >= 4,KEY);
    await page.reload();
    await page.locator('[data-act=resumeDraft]').click();
    assert.equal(await page.locator('#date').inputValue(),'2026-12-13');
    assert.equal(await count(page),2);
  });

  await check('next: date updates for a new workout without reloading', async page => {
    await page.goto(url+'next/');
    await openNext(page,'Зал');
    await page.getByLabel('Повторения',{exact:true}).first().waitFor();
    await page.clock.setFixedTime(afterMidnight);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.workout-date').getByText(/13 декабря/).waitFor();
    await page.getByLabel('Вес',{exact:true}).first().fill('60');
    await page.getByLabel('Повторения',{exact:true}).first().fill('8');
    await page.getByRole('button',{name:'Отметить подход выполненным'}).first().click();
    await page.waitForFunction(key => Object.values(JSON.parse(localStorage.getItem(key)).sessions).some(s=>s.ex[0].rows[0].done),KEY);
    assert.deepEqual(Object.keys((await state(page)).sessions),['2026-12-13|base|d0']);
  });

  if (legacy) await check('both versions share protected revisions; an already loaded old app cannot replace them', async (page,context) => {
    await seed(page,originalKey,fixture);
    await page.goto(url);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)??'null')?.revision > 0,KEY);
    const next = await context.newPage();
    await next.clock.setFixedTime(at);
    await next.goto(url+'next/');
    await openNext(next,'Зал');
    await openRoot(page,'train');
    await page.locator('[data-act=day][data-id=d0]').click();
    await page.locator('[data-row="0,0,r"]').fill('9');
    await page.locator('[data-act=done][data-id="0,0"]').click();
    await next.getByRole('button',{name:'Отменить выполнение'}).first().waitFor();
    await next.getByLabel('Вес',{exact:true}).nth(1).fill('60');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).sessions['2026-12-12|base|d0']?.ex[0].rows[1].w==='60',KEY);
    const saved = await raw(page);
    const historical = JSON.parse(fixture);
    historical.rest = 120;
    await next.evaluate(([key,value]) => localStorage.setItem(key,value),[originalKey,JSON.stringify(historical)]);
    const archive = page.getByRole('button',{name:'Скачать записи старой версии'});
    assert.equal(JSON.parse(await download(page,archive)).rest,120);
    assert.equal(await raw(page),saved);
    assert.equal(await count(page),2);
  });

  let resultingCopy;
  await check('next: rejects malformed import, reads an old root copy, preserves original and photo', async page => {
    await page.goto(url+'next/');
    await openBackup(page);
    const bad = {...JSON.parse(fixture),nutritionGoals:{k:'не число'}};
    await page.locator('input[type=file]').setInputFiles({
      name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad)),
    });
    await page.getByText(/Восстановление прервано/).waitFor();
    await importCopy(page,fixture);
    const data = await state(page);
    assert.equal(data.sessions['2026-12-11|base|d0'].ex[0].rows[0].w,62.5);
    assert.equal(data.nutritionGoals.k,2500);
    const prior = JSON.parse(await download(page,page.getByRole('button',{name:'Копия до последнего импорта'})));
    assert.deepEqual(prior.state.sessions,{});
    resultingCopy = await download(page,page.getByRole('button',{name:'Скачать полную копию'}));
    assert.equal(JSON.parse(resultingCopy).photos[0].id,'fixture-photo');
  });
  await check('next: restores an exported copy in a clean browser context', async page => {
    await page.goto(url+'next/');
    await openBackup(page);
    await importCopy(page,resultingCopy);
    const secondCopy = JSON.parse(await download(page,page.getByRole('button',{name:'Скачать полную копию'})));
    const firstCopy = JSON.parse(resultingCopy);
    delete firstCopy.state.revision;
    delete secondCopy.state.revision;
    assert.deepEqual(secondCopy.state,firstCopy.state);
    assert.deepEqual(secondCopy.photos,firstCopy.photos);
  });

  await check('next: corrupt diary remains in storage and exports its exact bytes', async page => {
    const damaged = '{ unreadable diary';
    await seed(page,KEY,damaged);
    await page.goto(url+'next/');
    assert.equal(await download(page,page.getByRole('button',{name:'Скачать повреждённые данные'})),damaged);
    assert.equal(await raw(page,'gym-product-v3-recovery'),damaged);
  });

  for (const version of legacy ? ['root','next'] : ['next']) {
    await check(version+': first visit caches the shell, media and workout tools', async (page,context) => {
      const address = version === 'root' ? url : url+'next/';
      await page.goto(address);
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller),null,{timeout:20000});
      await context.setOffline(true);
      await page.reload();
      if (version === 'root') {
        await openRoot(page,'train');
        await page.locator('[data-row="0,0,r"]').fill('8');
        await page.locator('[data-act=done][data-id="0,0"]').click();
      } else {
        await openNext(page,'Ещё');
        await page.getByRole('button',{name:/^Фото/}).click();
        await page.getByRole('heading',{name:'Фото прогресса'}).waitFor();
        await openNext(page,'Зал');
        await page.getByLabel('Вес',{exact:true}).first().fill('60');
        await page.getByLabel('Повторения',{exact:true}).first().fill('8');
        await page.getByRole('button',{name:'Отметить подход выполненным'}).first().click();
      }
      await page.waitForFunction(key => Object.values(JSON.parse(localStorage.getItem(key)??'null')?.sessions??{}).some(s=>s.ex[0].rows[0].done),KEY);
      if (legacy) {
        const localPhoto = url+'exercise-media/Barbell_Bench_Press_-_Medium_Grip/0.jpg';
        assert.equal(await page.evaluate(async src => (await fetch(src)).ok,localPhoto),true);
      }
      assert.equal(await count(page),1);
    },true);
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
