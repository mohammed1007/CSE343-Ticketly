// Run only against a local test database. Creates synthetic accounts and cancelled events.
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
  const credentials = { role, name: 'Test', email: role + randomUUID() + '@example.test', password: randomUUID() };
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

// Independent buyers competing for two ticket tiers.
const buyers = await Promise.all(
  Array.from({length:6}, () => register('attendee'))
);

const tiers = [
  {name:'Floor', price:10, quantity:17},
  {name:'Box', price:25, quantity:23}
];

const {data:show} = await call(
  'POST','/events',org,{...input,title:'Race ' + run,ticketTypes:tiers}
);

const route = '/events/' + show.id;
const [floor, box] = show.ticketTypes;

const buy = (i, tier, quantity, status = [200,409]) =>
  call('POST','/bookings',buyers[i % buyers.length].token,
    {eventId:show.id,ticketTypeId:tier.id,quantity},status);

const edit = (ticketTypes, status) =>
  call('PUT',route,org,{...show,ticketTypes},status);

const race = (n, fn) =>
  Promise.all(Array.from({length:n}, (_,i) => fn(i)));

async function reconcile() {
  const {data:rows} = await call('GET',route + '/bookings',org);
  const active = rows.map(r => r.booking).filter(b => !b.cancelled);
  const {data:current} = await call('GET',route);
  const live = current.event.ticketTypes;

  assert.deepEqual(live.map(t => t.id),[floor.id,box.id]);
  assert.ok(active.every(b => live.some(t => t.id === b.ticketTypeId)));

  for (const [i,t] of live.entries()) {
    const sold = active
      .filter(b => b.ticketTypeId === t.id)
      .reduce((sum,b) => sum + b.quantity,0);

    assert.equal(t.quantity,tiers[i].quantity,'Capacity changed');
    assert.ok(Number.isInteger(t.remaining),'Invalid remaining count');
    assert.ok(t.remaining >= 0,'Negative remaining inventory');
    assert.ok(sold <= t.quantity,'Oversold ticket tier');
    assert.equal(sold + t.remaining,t.quantity,'Inventory mismatch');
  }

  for (const booking of active) {
    assert.ok(booking.quantity >= 1 && booking.quantity <= 10);
    assert.equal(booking.tickets.length,booking.quantity);
  }

  const codes = active.flatMap(b => b.tickets.map(t => t.code));
  assert.equal(new Set(codes).size,codes.length,'Duplicate ticket codes');

  return active;
}

try {
  for (const q of [0,-1,11]) {
    await buy(0,floor,q,400);
  }

  console.log('Invalid quantities rejected');

  // Mixed quantities competing for 17 seats.
  const wave = await race(72,i => buy(i,floor,1 + i%4));
  const accepted = wave.filter(r => r.status === 200);

  assert.equal(
    accepted.reduce((sum,r) => sum + r.data.quantity,0),
    17,
    'Floor sales must equal capacity'
  );

  await buy(1,floor,1,409);

  const rows = await reconcile();

  assert.equal(rows.length,accepted.length);
  assert.ok(rows.every(b => b.ticketTypeId === floor.id));

  assert.deepEqual(
    rows.map(b => b.id).sort(),
    accepted.map(r => r.data.id).sort(),
    'Successful bookings differ from persisted bookings'
  );

  console.log('72 concurrent requests sold exactly 17 Floor tickets');

  // Organizer cannot invalidate sold inventory.
  await edit([{...floor,quantity:16},box],400);
  await edit([box],400);
  await edit([floor,floor,box],400);

  await reconcile();

  console.log('Invalid capacity edits rejected');

  // Double cancellation while another tier is being purchased.
  const first = rows[0];
  const owner = buyers.find(b => b.user.id === first.attendeeId);

  assert.ok(owner,'Booking owner missing');

  const cancel = () =>
    call('POST','/bookings/' + first.id + '/cancel',
      owner.token,null,[204,400]);

  const [a,b,operations] = await Promise.all([
    cancel(),
    cancel(),
    race(30,i => i%5 === 0
      ? edit([floor,box],[200,409])
      : buy(i,box,1))
  ]);

  assert.deepEqual([a.status,b.status].sort(),[204,400]);

  const boxPurchases = operations.filter((_,i) => i%5 !== 0);

  assert.equal(
    boxPurchases.filter(r => r.status === 200).length,
    23,
    'Box sales must equal capacity'
  );

  const afterCancel = await reconcile();

  assert.equal(
    afterCancel.filter(b => b.ticketTypeId === floor.id)
      .reduce((sum,b) => sum + b.quantity,0),
    17 - first.quantity
  );

  assert.equal(
    afterCancel.filter(b => b.ticketTypeId === box.id)
      .reduce((sum,b) => sum + b.quantity,0),
    23
  );

  console.log('Concurrent edits, Box sales and duplicate cancellation passed');

  // Only the released tickets may be resold.
  const refill = await race(16,i => buy(i,floor,1));

  assert.equal(
    refill.filter(r => r.status === 200).length,
    first.quantity,
    'Incorrect number of released tickets resold'
  );

  await buy(0,floor,1,409);
  await buy(1,box,1,409);

  const finalRows = await reconcile();

  assert.equal(
    finalRows.reduce((sum,b) => sum + b.quantity,0),
    40,
    'Combined capacity must be exactly 40'
  );

  console.log('Final reconciliation passed: 40 of 40 tickets sold');
} finally {
  await call('POST',route + '/cancel',org,null,204);
}

console.log('Ticketly integration checks passed');
