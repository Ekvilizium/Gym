import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, chromium, webkit } from 'playwright';

const directory = dirname(fileURLToPath(import.meta.url));
const react = resolve(process.env.GYM_NEXT_DIR ?? join(directory,'..'));
const legacy = process.argv[2] ? resolve(process.argv[2]) : null;
const key = 'gym-product-v3-protected';
const at = new Date('2026-12-12T23:55:00Z');
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.svg':'image/svg+xml', '.jpg':'image/jpeg',
  '.webmanifest':'application/manifest+json',
};
const server = createServer(async (request, response) => {
  const path = new URL(request.url,'http://localhost').pathname;
  if (path === '/api/me' || path === '/api/config') {
    response.setHeader('Content-Type','application/json');
    return response.end(JSON.stringify(path === '/api/me' ? {user:null} : {configured:false}));
  }
  let file;
  if (path === '/Gym/next/') file = join(react,'dist/next.html');
  else if (path === '/Gym/next/sw.js') file = join(react,'preview-sw.js');
  else if (/^\/Gym\/next\/assets\/[\w.-]+$/.test(path)) file = join(react,'dist',path.slice('/Gym/next/'.length));
  else if (legacy && path === '/Gym/') file = join(legacy,'index.html');
  else if (legacy && (/^\/Gym\/exercise-media\/(?:[\w-]+\/)?[\w.-]+$/.test(path) || /^\/Gym\/(?:diary-[\w-]+\.js|sw\.js|index\.html|icon\.svg|manifest\.webmanifest)$/.test(path))) {
    file = join(legacy,path.slice('/Gym/'.length));
  }
  if (!file) return response.writeHead(404).end();
  try {
    const bytes = await readFile(file);
    response.setHeader('Content-Type',types[extname(file)] ?? 'application/octet-stream');
    response.end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(done => server.listen(0,'127.0.0.1',done));
const url = 'http://127.0.0.1:'+server.address().port+'/Gym/';
const browser = process.env.GYM_CHROMIUM ? await chromium.launch({executablePath:process.env.GYM_CHROMIUM}) : await webkit.launch();
const options = {...devices['iPhone 13'],timezoneId:'UTC',acceptDownloads:true};
const readRaw = page => page.evaluate(key => localStorage.getItem(key),key);
const seed = (page,value) => page.addInitScript(({key,value}) => {
  if (!sessionStorage.getItem('fixture-seeded')) {
    localStorage.setItem(key,value);
    sessionStorage.setItem('fixture-seeded','yes');
  }
},{key,value});

try {
  const blocked = await browser.newContext(options);
  try {
    const page = await blocked.newPage();
    const previous = await readFile(join(directory,'fixtures/root-v3.json'),'utf8');
    await seed(page,previous);
    await page.goto(url+'next/');
    await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
    await page.getByText('Вход через Google пока не настроен.').waitFor();
    assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
    assert.equal(await readRaw(page),previous);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller),null,{timeout:20000});
    await blocked.setOffline(true);
    await page.reload();
    await page.getByRole('heading',{name:'Вход в Gym',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Навигация',{exact:true}).count(),0);
    assert.equal(await readRaw(page),previous);
    console.log('PASS no guest mode, including offline and missing OAuth configuration');
  } finally { await blocked.close(); }

  if (legacy) {
    const archive = await browser.newContext(options);
    try {
      const page = await archive.newPage();
      await page.clock.setFixedTime(at);
      await page.goto(url);
      await page.locator('nav [data-id="train"]').click();
      await page.clock.setFixedTime(new Date('2026-12-13T00:05:00Z'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      assert.equal(await page.locator('#date').inputValue(),'2026-12-13');
      for (let i=0;i<2;i++) {
        await page.locator('[data-row="0,'+i+',r"]').fill('8');
        await page.locator('[data-act=done][data-id="0,'+i+'"]').click();
      }
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)??'null')?.revision >= 4,key);
      await page.reload();
      await page.locator('[data-act=resumeDraft]').click();
      assert.equal(await page.locator('#date').inputValue(),'2026-12-13');
      const state = JSON.parse(await readRaw(page));
      assert.equal(Object.values(state.sessions).flatMap(session => session.ex.flatMap(exercise => exercise.rows)).filter(row => row.done).length,2);
      console.log('PASS the retained legacy source can still read and write its diary');
    } finally { await archive.close(); }
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
