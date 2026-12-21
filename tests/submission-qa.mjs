// Local disposable Ticketly stack only. Leaves synthetic records and a cancelled event.
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const browser = await chromium.launch();
const title = 'Cairo Music Festival QA ' + randomUUID();
async function login(port) {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  await page.goto('http://localhost:' + port);
  for (const action of ['register', 'login']) {
    if (action === 'register') {
      await page.getByText(/Register/).click();
      await page.getByPlaceholder('Full name').fill('QA Guest');
    }
    await page.getByPlaceholder('Email').fill(email);
    await page.getByPlaceholder('Password').fill(password);
    const response = page.waitForResponse(r => r.url().endsWith('/auth/' + action));
    await page.locator('button[type=submit]').click();
    const result = await response;
    assert.equal(result.status(), 200);
    const logout = page.getByText(/Log out/);
    await logout.waitFor();
    if (action === 'login') return {page, ...await result.json()};
    await logout.click();
  }
}
async function api(path, actor, body, status = 200) {
  const res = await fetch('http://127.0.0.1:5080/api' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {Authorization: 'Bearer ' + actor.token, 'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  });
  assert.equal(res.status, status, path + ' status ' + res.status);
  if (status === 200) return res.json();
}
let org, path;
try {
  org = await login(3001);
  const guest = await login(3000);
  const other = await login(3001);
  console.log('PASS both UI registrations, logout and login');
  const png = await org.page.screenshot({clip:{x:0,y:0,width:64,height:64}});
  const form = new FormData();
  form.append('file', new Blob([png], {type:'image/png'}), 'test.png');
  const base = 'http://127.0.0.1:5080';
  const upload = await fetch(base + '/api/images', {method:'POST', body:form,
    headers:{Authorization:'Bearer ' + org.token}, redirect:'error'});
  assert.equal(upload.status, 200);
  const {url:imageUrl} = await upload.json();
  const image = await fetch(base + imageUrl, {redirect:'error'});
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  const start = Date.now() + 30000;
  const event = await api('/events', org, {title, imageUrl, venue:'Hall', category:'Music',
    description:'Synthetic QA', date:new Date(start).toISOString(),
    ticketTypes:[{name:'General', price:15, quantity:2}]});
  path = '/events/' + event.id;
  const p = guest.page;
  const filter = async (name, value, present) => {
    const field = p.locator('[name=' + name + ']');
    const loaded = p.waitForResponse(r => {
      const url = new URL(r.url());
      return url.pathname === '/api/events' && (url.searchParams.get(name) || '').startsWith(value);
    });
    if (name === 'category') await field.selectOption(value);
    else await field.fill(value);
    await loaded;
    await (present ? p.getByText(title) : p.getByText(/No matching events/)).waitFor();
  };
  await filter('q', title.toLowerCase(), true);
  await p.locator('a[href="' + path + '"] img').evaluate(img => img.decode());
  await filter('category', 'Tech', false);
  await filter('category', 'Music', true);
  await filter('from', '2099-01-01', false);
  await filter('from', '', true);
  await filter('to', '2000-01-01', false);
  await filter('to', '', true);
  console.log('PASS PNG upload, display, search, category and dates');
  await api('/bookings', guest, {eventId:event.id, ticketTypeId:event.ticketTypes[0].id, quantity:1});
  await api(path + '/bookings', other, undefined, 404);
  await api(path + '/checkin', other, {code:'invalid'}, 404);
  await api(path + '/cancel', other, {}, 404);
  console.log('PASS cross-organizer restrictions');
  const noShow = status => api('/flags', org, {eventId:event.id, targetUserId:guest.user.id, reason:'No-show'}, status);
  await noShow(400);
  await p.getByText(title).click();
  await p.locator('select').selectOption({label:'Misrepresented the event'});
  await p.getByRole('button',{name:'Flag',exact:true}).click();
  await p.getByText(/organizer has been flagged/).waitFor();
  assert.equal((await api(path,guest)).organizerFlags,1);
  for (const text of ['Excellent music.', 'Long entrance queue.']) {
    await p.locator('textarea').fill(text);
    await p.getByText('Post comment').click();
    await p.getByText(text).waitFor();
  }
  await p.getByText(/Summarize comments/).click();
  await p.locator('section > blockquote').filter({hasNot:p.locator('footer')}).filter({hasText:/music|queue|entrance/i}).waitFor({timeout:120000});
  console.log('PASS attendee flag, comments and AI summary UI');
  await sleep(Math.max(0,start+1200-Date.now()));
  await noShow(204);
  await noShow(204);
  const rows = await api(path + '/bookings', org);
  assert.equal(rows[0].attendeeFlags,1);
  console.log('PASS no-show timing and duplicate count');
  await api(path + '/cancel',org,{},204);
  path = undefined;
  assert.equal((await api('/bookings/mine', guest))[0].eventCancelled,true);
  console.log('PASS cancellation propagated');
} finally {
  try { if (path) await api(path + '/cancel',org,{},204); }
  finally { await browser.close(); }
}
