// Run only against a local test database. Uses synthetic accounts and leaves a cancelled event.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const run = randomUUID();
async function call(method, path, token, body, expected = 200) {
  const response = await fetch('http://localhost:5080/api' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
  });
  const data = await response.text();
  assert.ok([expected].flat().includes(response.status), method + ' ' + path + ' returned ' + response.status);
  return { status: response.status, data: data ? JSON.parse(data) : null };
}
async function register(role) {
  const credentials = { role, name: 'Test', email: role + run + '@example.test', password: randomUUID() };
  await call('POST', '/auth/register', null, credentials);
  return (await call('POST', '/auth/login', null, credentials)).data;
}
const { token: org } = await register('organizer');
const { token: guest, user } = await register('attendee');
const input = { title: run, description: 'Capacity test', category: 'Tech', venue: 'Hall',
  date: new Date(Date.now() + 86400000).toISOString(), ticketTypes: [{ name: 'General', price: 10, quantity: 1 }] };
await call('POST', '/events', guest, input, 403);
const { data: event } = await call('POST', '/events', org, input);
const path = '/events/' + event.id;
try {
  const book = () => call('POST', '/bookings', guest,
    { eventId: event.id, ticketTypeId: event.ticketTypes[0].id, quantity: 1 }, [200, 409]);
  const race = await Promise.all(Array.from({length:16}, book));
  const winners = race.filter(r => r.status === 200);
  assert.equal(winners.length, 1);
  const cancel = () => call('POST', '/bookings/' + winners[0].data.id + '/cancel', guest, null, [204,400]);
  assert.deepEqual((await Promise.all([cancel(),cancel()])).map(r => r.status).sort(), [204,400]);
  assert.equal((await call('GET', path)).data.event.ticketTypes[0].remaining, 1);
  const {data: booking} = await book();
  assert.equal(booking.total, 10);
  await call('PUT', path, org, {...event, title:'Updated ' + run});
  assert.equal((await call('GET','/bookings/mine',guest)).data[0].eventTitle, 'Updated ' + run);
  await call('POST','/flags',org,{eventId:event.id,targetUserId:user.id,reason:'No-show'},400);
  await call('PUT',path + '/rating',guest,{stars:5},204);
  assert.equal((await call('GET',path)).data.rating,5);
  assert.ok((await call('GET',path + '/summary',guest)).data.summary);
  await call('POST',path + '/comments',guest,{text:'Excellent sound'});
  assert.equal((await call('GET',path + '/comments')).data[0].text,'Excellent sound');
  const scan = () => call('POST',path + '/checkin',org,{code:booking.tickets[0].code},[200,400]);
  assert.deepEqual((await Promise.all([scan(),scan()])).map(r => r.status).sort(),[200,400]);
  await call('POST','/bookings/' + booking.id + '/cancel',guest,null,400);
} finally {
  await call('POST',path + '/cancel',org,null,204);
}
await call('POST',path + '/checkin',org,{code:'invalid'},409);
assert.ok((await call('GET','/bookings/mine',guest)).data.every(b => b.eventCancelled));
console.log('Ticketly integration checks passed');
