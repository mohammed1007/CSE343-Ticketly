import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const run = randomUUID();
async function request(path, session, body) {
  const res = await fetch('http://127.0.0.1:5080/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(session && {Authorization: 'Bearer ' + session.token}) },
    body: JSON.stringify(body)
  });
  assert.ok(res.ok, path + ' ' + res.status);
  return res.status === 204 ? null : res.json();
}
const register = role => request('/auth/register', null, {
  role, name:'Demo Guest', email:role + run + '@example.test', password: randomUUID()
});
const org = await register('organizer');
const guest = await register('attendee');
const event = await request('/events', org, {
  title:run, description:'Test', venue:'Hall', category:'Music',
  date:new Date(Date.now()+86400000).toISOString(),
  ticketTypes:[{name:'General',price:15,quantity:2}]
});
const path = '/events/' + event.id;
try {
  await request('/bookings', guest, { eventId:event.id, ticketTypeId:event.ticketTypes[0].id, quantity:1 });
  if (process.argv[2] === 'summary') {
    for (const text of ['The music was excellent but the queue was long.', 'I loved the music. The entrance line was slow.'])
      await request(path + '/comments', guest, {text});
    for (let i=0; i<30; i++) {
      const {summary} = await request(path + '/summary', guest);
      if (summary && !summary.includes('unavailable')) {
        console.log('Model output:',summary);
        assert.match(summary,/music|queue|line|entrance|sound/i);
        break;
      }
      assert.ok(i < 29, 'AI server did not become ready');
      await delay(4000);
    }
  } else {
    const browser = await chromium.launch();
    try {
      const wallet = await browser.newPage();
      await wallet.addInitScript(s => localStorage.setItem('session', JSON.stringify(s)), guest);
      await wallet.goto('http://localhost:3000/bookings');
      const qr = await wallet.locator('figure svg').screenshot();
      const gate = await browser.newPage();
      gate.on('pageerror', err => console.error(err.message));
      await gate.addInitScript(({s, png}) => {
        localStorage.setItem('session', JSON.stringify(s));
        navigator.mediaDevices.getUserMedia = async () => {
          const img = new Image();
          img.src = 'data:image/png;base64,' + png;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 640;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = false;
          const stream = canvas.captureStream(10);
          const timer = setInterval(() => {
            if (stream.getVideoTracks()[0].readyState === 'ended') return clearInterval(timer);
            ctx.fillStyle = 'white';
            ctx.fillRect(0,0,640,640);
            ctx.drawImage(img,160,160,320,320);
          },100);
          return stream;
        };
      }, { s:org, png:qr.toString('base64') });
      await gate.goto('http://localhost:3001' + path);
      for (const message of [/Demo Guest checked in/, /already used/]) {
        await gate.getByRole('button',{name:/Scan QR/}).click();
        await gate.getByText(message).waitFor({timeout:15000});
      }
      await wallet.reload();
      await wallet.locator('figcaption').getByText(/Checked in/).waitFor();
      console.log('QR recognized, duplicate rejected and wallet updated');
    } finally { await browser.close(); }
  }
} finally {
  await request(path + '/cancel',org,{});
}
