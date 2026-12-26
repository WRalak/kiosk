import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { rows } from '../src/db';
import { sql } from 'drizzle-orm';
import { AdminUser, AuditLog } from '../src/models/admin';
import { Job, Upload } from '../src/models/delivery';
import { Account, RoleGrant } from '../src/models/identity';
import { Business, Rider } from '../src/models/marketplace';
import { Application, ApplicationEvent, Notice } from '../src/models/registration';
import { dropOldDrafts } from '../src/services/registration-record';
import { offersFor } from '../src/services/jobs';
import { purgeDeletedAccounts } from '../src/services/purge';
import {
  businessForm,
  CHECKED,
  createAdmin,
  createOrder,
  fillIn,
  openRole,
  register,
  riderForm,
  riderRegistration,
  sendPhoto,
  settled,
  shopRegistration,
  signIn,
  testDeps,
  waitingId,
} from './helpers';

const setup = () => {
  const deps = testDeps();
  return { deps, app: createApp(deps) };
};
type Setup = ReturnType<typeof setup>;
const staffOf = async ({ deps, app }: Setup, role: string, who = role) =>
  (await createAdmin(deps, role, who)).signIn(app);
type Staff = Awaited<ReturnType<typeof staffOf>>;
const act = (staff: Staff, id: string, body: object) => staff.post(`/v1/admin/applications/${id}/act`, body);
const codeOf = async (res: PromiseLike<{ body: { error?: { code: string } } }>) =>
  (await res).body.error?.code;
const mine = async (who: Awaited<ReturnType<typeof signIn>>, role: string) =>
  (await who.call('get', `/v1/me/registration/${role}`).expect(200)).body;
/** Registers, is reviewed and approved. */
async function approved(at: Setup, staff: Staff, phone: string, role: 'business' | 'rider', extra = {}) {
  const who = await signIn(at.app, phone, role === 'business' ? 'Wanjiku Kamau' : 'Kevin Otieno');
  await register(at.app, who, role, extra);
  const id = await waitingId(staff, role);
  await act(staff, id, { do: 'start' }).expect(200);
  await act(staff, id, { do: 'approve', checked: CHECKED[role] }).expect(200);
  await who.call('post', '/v1/me/role', { role }).expect(200);
  return { who, id };
}

describe('registering', () => {
  it('saves a half-filled form, to go on with on another phone', async () => {
    const { app } = setup();
    const owner = await signIn(app, '0722000001');
    const path = '/v1/me/registration/business/registration';
    const key = await sendPhoto(app, owner, 'document');
    await owner
      .call('put', path, {
        step: 1,
        form: { name: 'Mama', till: '12' },
        documents: [{ type: 'shop_front', key }],
      })
      .expect(200);
    const again = await signIn(app, '0722000001');
    const { registration } = await mine(again, 'business');
    expect(registration).toMatchObject({
      status: 'draft',
      step: 1,
      form: { name: 'Mama', till: '12' },
      documents: ['shop_front'],
      idEnds: null,
      events: [],
    });
    expect(registration.reference).toMatch(/^KB-[2-9A-Z]{8}$/);
    // Nothing was made, and nobody was told.
    expect(await Business.count()).toBe(0);
    expect(await RoleGrant.count({ role: 'business' })).toBe(0);
    const res = await again.call('post', `${path}/submit`).expect(400);
    expect(Object.keys(res.body.error.fields)).toEqual(
      expect.arrayContaining(['ownerName', 'pin', 'till', 'idNumber', 'national_id', 'business_permit']),
    );
    // Nobody can name a status, an owner or a fee, here either.
    for (const extra of [
      { status: 'approved' },
      { form: { businessId: 'x' } },
      { form: { commissionPct: 0 } },
    ])
      await again.call('put', path, { step: 1, form: {}, documents: [], ...extra }).expect(400);
  });

  it('goes in as waiting, with a reference, messages and its history, and opens nothing', async () => {
    const at = setup();
    const owner = await signIn(at.app, '0722000001', 'Wanjiku Kamau');
    const sent = await register(at.app, owner, 'business');
    expect(sent).toMatchObject({ status: 'pending_review', idEnds: '756', note: null });
    expect(sent.events.map((e) => e.status)).toEqual(['submitted', 'pending_review']);
    // The number itself never comes back, and is not in the database as typed.
    expect(JSON.stringify(sent)).not.toContain('29384756');
    expect(JSON.stringify(await rows(sql`select * from applications`))).not.toContain('29384756');
    expect((await Business.findOne())!).toMatchObject({ status: 'pending', open: false });
    expect(await codeOf(owner.call('post', '/v1/me/role', { role: 'business' }))).toBe('ROLE_PENDING');
    await owner.call('get', '/v1/business/orders').expect(403);
    await settled();
    expect(at.deps.sent.at(-1)!.message).toContain(sent.reference);
    const { body } = await owner.call('get', '/v1/me/notices').expect(200);
    // Kept for the app it is about.
    expect(body.notices).toEqual([]);
    expect(await Notice.count({ app: 'business', accountId: owner.me.id })).toBe(1);
    // It can't be changed while somebody looks at it, or sent twice.
    expect(
      await codeOf(
        owner.call('put', '/v1/me/registration/business/registration', { step: 0, form: {}, documents: [] }),
      ),
    ).toBe('ALREADY_PENDING');
    expect(await codeOf(owner.call('post', '/v1/me/registration/business/registration/submit'))).toBe(
      'ALREADY_PENDING',
    );
  });

  it('goes in once when it is sent twice at the same moment', async () => {
    const { app } = setup();
    const rider = await signIn(app, '0798551220');
    await fillIn(app, rider, 'rider');
    const both = await Promise.all(
      [1, 2].map(() => rider.call('post', '/v1/me/registration/rider/registration/submit')),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Rider.count()).toBe(1);
    expect(await ApplicationEvent.count({ to: 'submitted' })).toBe(1);
  });

  it('asks a motorbike rider for a licence and plate, and someone on foot for neither', async () => {
    const { app } = setup();
    const rider = await signIn(app, '0798551220');
    await fillIn(app, rider, 'rider', {
      form: { plate: '' },
      papers: ['national_id', 'national_id_back', 'profile_photo'],
    });
    const submit = () => rider.call('post', '/v1/me/registration/rider/registration/submit');
    const res = await submit().expect(400);
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['driving_licence', 'insurance', 'plate']);
    await rider
      .call('put', '/v1/me/registration/rider/registration', {
        step: 5,
        form: { ...riderRegistration, vehicle: 'on_foot', plate: '', model: '' },
        documents: [],
      })
      .expect(200);
    await submit().expect(200);
    expect((await Rider.findOne())!).toMatchObject({ vehicle: 'on_foot', payPhone: '254798551220' });
  });

  it('takes only your own finished photos and PDFs, and deletes one you replace', async () => {
    const { app } = setup();
    const a = await signIn(app, '0722000001');
    const b = await signIn(app, '0722000002');
    const path = '/v1/me/registration/rider/registration';
    const save = (who: typeof a, key: string) =>
      who.call('put', path, { step: 0, form: {}, documents: [{ type: 'national_id', key }] });
    const first = await sendPhoto(app, a, 'document');
    expect(await codeOf(save(b, first))).toBe('BAD_FILE');
    await a
      .call('post', '/v1/uploads', { purpose: 'document', contentType: 'text/html', size: 10 })
      .expect(400);
    await a
      .call('post', '/v1/uploads', { purpose: 'document', contentType: 'image/jpeg', size: 50_000_000 })
      .expect(400);
    await save(a, first).expect(200);
    await save(a, await sendPhoto(app, a, 'document')).expect(200);
    expect(await Upload.exists({ key: first })).toBeFalsy();
  });

  it('stops a second registration with the same ID, and tells staff what else is shared', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    await register(at.app, await signIn(at.app, '0722000001', 'Wanjiku Kamau'), 'business');
    const other = await signIn(at.app, '0722000002', 'Someone Else');
    await fillIn(at.app, other, 'business');
    const res = await other.call('post', '/v1/me/registration/business/registration/submit').expect(409);
    expect(res.body.error.code).toBe('ALREADY_REGISTERED');
    expect(res.body.error.message).not.toMatch(/ID|Wanjiku/);
    // With another ID it goes in, and a person decides about the rest.
    await register(at.app, other, 'business', { idNumber: '11112222' });
    const { body } = await staff.get('/v1/admin/applications?role=business').expect(200);
    const second = body.rows.find((r: { applicant: string }) => r.applicant === 'Someone Else');
    const detail = (await staff.get(`/v1/admin/applications/${second.id}`).expect(200)).body;
    expect(detail.flags.map((f: { title: string }) => f.title)).toEqual(
      expect.arrayContaining([
        'Their M-Pesa number is on another registration',
        'Another business is paid to the same number',
        'Another business has the same KRA PIN',
      ]),
    );
    expect(detail.flags.every((f: { innocent: string }) => f.innocent)).toBe(true);
  });

  it('keeps the old short form working, and files it as incomplete', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const rider = await signIn(at.app, '0798551220', 'Kevin Otieno');
    await rider.call('post', '/v1/me/applications', riderForm).expect(201);
    const id = await waitingId(staff, 'rider');
    await act(staff, id, { do: 'start' }).expect(200);
    expect(await codeOf(act(staff, id, { do: 'approve', checked: CHECKED.rider }))).toBe('DOCUMENTS_MISSING');
    expect((await RoleGrant.findOne({ role: 'rider' }))!.status).toBe('pending');
  });
});

describe('deciding', () => {
  it('approves after a review with every check done, once, and writes down who and when', async () => {
    const at = setup();
    const owner = await signIn(at.app, '0722000001', 'Wanjiku Kamau');
    await register(at.app, owner, 'business');
    const staff = await staffOf(at, 'verification');
    const list = (await staff.get('/v1/admin/applications?role=business').expect(200)).body;
    expect(list).toMatchObject({ total: 1, counts: { pending_review: 1, approved: 0 } });
    expect(list.rows[0]).toMatchObject({
      title: 'Mama Wanjiku Kiosk',
      applicant: 'Wanjiku Kamau',
      phone: '0722 ••• 001',
      missing: 0,
    });
    const { id } = list.rows[0];
    expect((await staff.get('/v1/admin/me').expect(200)).body.applications).toEqual({
      business: 1,
      rider: 0,
    });
    const yes = { do: 'approve', checked: CHECKED.business };
    expect(await codeOf(act(staff, id, yes))).toBe('NOT_REVIEWED');
    await act(staff, id, { do: 'start' }).expect(200);
    expect(await codeOf(act(staff, id, { do: 'approve', checked: ['identity'] }))).toBe('NOT_CHECKED');
    const both = await Promise.all([1, 2].map(() => act(staff, id, yes)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);

    expect((await Business.findOne())!).toMatchObject({ status: 'active' });
    expect((await Business.findOne())!.documents.every((d) => d.verified)).toBe(true);
    const detail = (await staff.get(`/v1/admin/applications/${id}`).expect(200)).body;
    expect(detail).toMatchObject({
      status: 'approved',
      decidedBy: 'verification@kiosk.co.ke',
      grant: 'approved',
    });
    expect(detail.events[0]).toMatchObject({
      status: 'approved',
      from: 'under_verification',
      by: 'verification@kiosk.co.ke',
      detail: 'Checked: identity, shop, permit, payment',
    });
    // The applicant sees what happened, not who did it.
    expect(JSON.stringify(await mine(owner, 'business'))).not.toContain('verification@');
    expect(
      await AuditLog.count({ actor: 'verification@kiosk.co.ke', action: 'Approved business application' }),
    ).toBe(1);
    await settled();
    expect(at.deps.sent.filter((s) => s.message.includes('is approved'))).toHaveLength(1);
    await owner.call('post', '/v1/me/role', { role: 'business' }).expect(200);
    await owner.call('get', '/v1/business/me').expect(200);
    const { body } = await owner.call('get', '/v1/me/notices').expect(200);
    expect(body.unread).toBe(3);
    expect((await owner.call('post', '/v1/me/notices/read').expect(200)).body.unread).toBe(0);
  });

  it('asks for more, takes it back in, and starts the review again', async () => {
    const at = setup();
    const rider = await signIn(at.app, '0798551220', 'Kevin Otieno');
    await register(at.app, rider, 'rider');
    const staff = await staffOf(at, 'rider_ops');
    const id = await waitingId(staff, 'rider');
    await act(staff, id, { do: 'ask', note: 'x', asked: [] }).expect(400);
    await act(staff, id, {
      do: 'ask',
      note: 'Your licence photo is blurred.',
      asked: ['driving_licence'],
    }).expect(200);
    expect((await mine(rider, 'rider')).registration).toMatchObject({
      status: 'info_required',
      asked: ['driving_licence'],
      note: 'Your licence photo is blurred.',
    });
    expect(await codeOf(rider.call('post', '/v1/me/role', { role: 'rider' }))).toBe('ROLE_PENDING');
    expect(await codeOf(act(staff, id, { do: 'approve', checked: CHECKED.rider }))).toBe('ALREADY_DECIDED');
    const again = await register(at.app, rider, 'rider', { papers: ['driving_licence'] });
    expect(again).toMatchObject({ status: 'pending_review', asked: [], note: null });
    expect(again.documents).toHaveLength(5);
    expect(await Rider.count()).toBe(1);
  });

  it('rejects with a reason they can act on, and lets them apply again', async () => {
    const at = setup();
    const rider = await signIn(at.app, '0798551220', 'Kevin Otieno');
    await register(at.app, rider, 'rider');
    const staff = await staffOf(at, 'rider_ops');
    const id = await waitingId(staff, 'rider');
    await act(staff, id, { do: 'reject' }).expect(400);
    await act(staff, id, { do: 'reject', note: 'The licence has expired.' }).expect(200);
    const me = await rider.call('get', '/v1/me').expect(200);
    expect(me.body.roles[1]).toMatchObject({ status: 'rejected', note: 'The licence has expired.' });
    await rider.call('post', '/v1/me/role', { role: 'rider' }).expect(403);
    await register(at.app, rider, 'rider');
    const detail = (await staff.get(`/v1/admin/applications/${id}`).expect(200)).body;
    expect(detail.status).toBe('pending_review');
    expect(detail.flags.map((f: { title: string }) => f.title)).toContain('It was turned down once before');
  });

  it('is only for staff with that permission; every refusal is recorded', async () => {
    const at = setup();
    await register(at.app, await signIn(at.app, '0722000001'), 'business');
    await register(at.app, await signIn(at.app, '0798551220'), 'rider', { idNumber: '11112222' });
    const boss = await staffOf(at, 'super_admin');
    const ids = { business: await waitingId(boss, 'business'), rider: await waitingId(boss, 'rider') };
    const refused = async (role: string, kind: 'business' | 'rider') => {
      const staff = await staffOf(at, role);
      expect((await act(staff, ids[kind], { do: 'start' })).status, `${role} ${kind}`).toBe(403);
      await staff.post(`/v1/admin/applications/${ids[kind]}/document`, { type: 'national_id' }).expect(403);
    };
    await refused('rider_ops', 'business');
    await refused('verification', 'rider');
    // Can open the page, and read. That's all.
    await refused('read_only', 'rider');
    await refused('finance', 'business');
    expect(await AuditLog.count({ outcome: 'denied' })).toBeGreaterThanOrEqual(8);
    expect(await RoleGrant.count({ status: 'approved', role: { $ne: 'customer' } })).toBe(0);
  });

  it('won’t let staff decide their own registration', async () => {
    const at = setup();
    await register(at.app, await signIn(at.app, '0722000001'), 'business');
    const { user, signIn: open } = await createAdmin(at.deps, 'verification');
    const phone = (await Account.findOne({ phone: '254722000001' }))!.phone;
    await AdminUser.updateOne({ id: user.id }, { $set: { phone } });
    const staff = await open(at.app);
    expect(await codeOf(act(staff, await waitingId(staff, 'business'), { do: 'start' }))).toBe('YOUR_OWN');
  });

  it('hides private details until someone gives a reason, and records each document opened', async () => {
    const at = setup();
    await register(at.app, await signIn(at.app, '0798551220', 'Kevin Otieno'), 'rider');
    const staff = await staffOf(at, 'super_admin');
    const id = await waitingId(staff, 'rider');
    const detail = JSON.stringify((await staff.get(`/v1/admin/applications/${id}`).expect(200)).body);
    for (const secret of ['29384756', '733000002', 'kevin@example.test', 'Links Road', 'fileKey'])
      expect(detail).not.toContain(secret);
    const seen = await staff
      .post('/v1/admin/reveal', { kind: 'application', id, reason: 'Calling the next of kin' })
      .expect(200);
    expect(JSON.stringify(seen.body)).toMatch(/29384756/);
    await staff.post(`/v1/admin/applications/${id}/document`, { type: 'national_id' }).expect(200);
    expect(await AuditLog.count({ sensitive: true })).toBe(2);
    expect(JSON.stringify(await AuditLog.find())).not.toContain('29384756');
  });

  it('keeps a history nobody can change', async () => {
    const at = setup();
    await register(at.app, await signIn(at.app, '0722000001'), 'business');
    await expect(rows(sql`update application_events set note = 'x'`)).rejects.toThrow('can only be added to');
    await expect(rows(sql`delete from application_events`)).rejects.toThrow('can only be added to');
  });
});

describe('after approval', () => {
  it('suspends and brings back a business, from either page', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const { who, id } = await approved(at, staff, '0722000001', 'business');
    const shop = (await Business.findOne())!;
    await act(staff, id, { do: 'suspend', note: 'Complaints about old milk' }).expect(200);
    expect((await Business.findById(shop.id))!).toMatchObject({ status: 'suspended', open: false });
    expect((await mine(who, 'business')).registration.status).toBe('suspended');
    await who.call('patch', '/v1/business/me', { open: true }).expect((r) => expect(r.status).not.toBe(200));
    await staff
      .post(`/v1/admin/businesses/${shop.id}/status`, { status: 'active', reason: 'They fixed it' })
      .expect(200);
    expect((await Application.findById(id))!.status).toBe('approved');
    expect((await Business.findById(shop.id))!.status).toBe('active');
    expect(
      await ApplicationEvent.count({ applicationId: id, to: 'suspended', by: 'super_admin@kiosk.co.ke' }),
    ).toBe(1);
  });

  it('closes a rider for good, not while they hold cash, and only staff open it again', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const { who, id } = await approved(at, staff, '0798551220', 'rider');
    await Rider.updateMany({}, { $set: { cashInHand: 100 } });
    const close = { do: 'deactivate', note: 'Moved to another town' };
    expect(await codeOf(act(staff, id, close))).toBe('CASH_HELD');
    await Rider.updateMany({}, { $set: { cashInHand: 0 } });
    await act(staff, id, close).expect(200);
    await who.call('get', '/v1/rider/me').expect(403);
    await who.call('post', '/v1/me/role', { role: 'rider' }).expect(403);
    expect(await codeOf(who.call('post', '/v1/me/applications', riderForm))).toBe('CLOSED');
    const rider = (await Rider.findOne())!;
    await staff
      .post(`/v1/admin/riders/${rider.id}/suspend`, { suspended: false, reason: 'Try this way' })
      .expect(409);
    await act(staff, id, { do: 'reactivate', note: 'They are back' }).expect(200);
    await who.call('post', '/v1/me/role', { role: 'rider' }).expect(200);
    await who.call('get', '/v1/rider/me').expect(200);
  });

  it('won’t close a business with orders in progress; closing shuts the app for its staff', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const { who, id } = await approved(at, staff, '0722000001', 'business');
    const shop = (await Business.findOne())!;
    const order = await createOrder(shop.id, who.me.id, { status: 'preparing' });
    const close = { do: 'deactivate', note: 'The shop has closed down' };
    expect(await codeOf(act(staff, id, close))).toBe('ORDERS_OPEN');
    await rows(sql`update orders set status = 'cancelled' where id = ${order.id}`);
    await act(staff, id, close).expect(200);
    await who.call('get', '/v1/business/me').expect(403);
  });

  it('checks new details before they count, and keeps the old ones until then', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const { who, id } = await approved(at, staff, '0722000001', 'business');
    const path = '/v1/me/registration/business/change';
    const save = (form: object) => who.call('put', path, { step: 1, form, documents: [] });
    await save(shopRegistration).expect(200);
    expect(await codeOf(who.call('post', `${path}/submit`))).toBe('NO_CHANGE');
    // What it sells decides its commission, so that can't be slipped in here.
    await save({ ...shopRegistration, till: '7654321', category: 'pharmacy' }).expect(200);
    await who.call('post', `${path}/submit`).expect(200);
    expect((await Business.findOne())!).toMatchObject({ till: '5123456', status: 'active' });
    await who.call('get', '/v1/business/me').expect(200);

    const change = await waitingId(staff, 'business');
    expect(change).not.toBe(id);
    const detail = (await staff.get(`/v1/admin/applications/${change}`).expect(200)).body;
    expect(detail.facts.filter((f: { before: string | null }) => f.before)).toEqual([
      expect.objectContaining({ key: 'till', value: '7654321', before: '5123456' }),
    ]);
    await act(staff, change, { do: 'start' }).expect(200);
    await act(staff, change, { do: 'approve', checked: CHECKED.business }).expect(200);
    expect((await Business.findOne())!).toMatchObject({ till: '7654321', category: 'groceries' });
    expect(await mine(who, 'business')).toMatchObject({
      registration: { status: 'approved', form: { till: '7654321' } },
      change: null,
    });
    // One that is dropped changes nothing.
    await save({ ...shopRegistration, till: '1111111' }).expect(200);
    expect((await mine(who, 'business')).change.status).toBe('draft');
    await who.call('delete', path).expect(200);
    expect(await mine(who, 'business')).toMatchObject({
      change: null,
      registration: { form: { till: '7654321' } },
    });
  });

  it('doesn’t put back an old phone number when other details are approved', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const { who } = await approved(at, staff, '0722000001', 'business');
    // The shop changes its public number on its own page, which needs no check.
    await Business.updateMany({}, { $set: { phone: '254733000009' } });
    const { form } = (await mine(who, 'business')).registration;
    expect(form.phone).toMatch(/733000009$/);
    const path = '/v1/me/registration/business/change';
    await who.call('put', path, { step: 1, form: { ...form, till: '7654321' }, documents: [] }).expect(200);
    await who.call('post', `${path}/submit`).expect(200);
    const change = await waitingId(staff, 'business');
    await act(staff, change, { do: 'start' }).expect(200);
    await act(staff, change, { do: 'approve', checked: CHECKED.business }).expect(200);
    expect((await Business.findOne())!).toMatchObject({ till: '7654321', phone: '254733000009' });
  });

  it('turns new details down without closing the account', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    const { who } = await approved(at, staff, '0798551220', 'rider');
    const path = '/v1/me/registration/rider/change';
    await who
      .call('put', path, { step: 1, form: { ...riderRegistration, payPhone: '0711000000' }, documents: [] })
      .expect(200);
    await who.call('post', `${path}/submit`).expect(200);
    const change = await waitingId(staff, 'rider');
    await act(staff, change, { do: 'reject', note: 'That number isn’t in your name.' }).expect(200);
    expect((await Rider.findOne())!.payPhone).toBe('254798551220');
    await who.call('get', '/v1/rider/me').expect(200);
    expect(await mine(who, 'rider')).toMatchObject({
      registration: { status: 'approved' },
      change: { status: 'rejected' },
    });
  });

  it('offers a rider only trips in the areas they chose, and short ones on foot', async () => {
    const at = setup();
    const staff = await staffOf(at, 'super_admin');
    await approved(at, staff, '0798551220', 'rider');
    const owner = await signIn(at.app, '0722000001');
    await openRole(owner, businessForm);
    const shop = (await Business.findOne())!;
    await Rider.updateMany({}, { $set: { status: 'online' } });
    const job = await Job.create({
      businessId: shop.id,
      estate: 'Bamburi',
      pickup: { type: 'Point', coordinates: [39.7167, -3.9989] },
      drops: [],
      distanceKm: 4,
      earnings: 100,
      earningLines: [],
      review: false,
    });
    const offers = async () => (await offersFor((await Rider.findOne())!, false)).length;
    expect(await offers()).toBe(1);
    await Rider.updateMany({}, { $set: { areas: ['Nyali'] } });
    expect(await offers()).toBe(0);
    await Rider.updateMany({}, { $set: { areas: [], vehicle: 'on_foot' } });
    expect(await offers()).toBe(0);
    await Job.updateOne({ id: job.id }, { $set: { distanceKm: 2 } });
    expect(await offers()).toBe(1);
  });
});

describe('what is kept', () => {
  it('deletes what they typed 30 days after they leave, and old drafts after 90', async () => {
    const at = setup();
    const rider = await signIn(at.app, '0798551220', 'Kevin Otieno');
    await register(at.app, rider, 'rider');
    const other = await signIn(at.app, '0722000001');
    await fillIn(at.app, other, 'business', { idNumber: '11112222' });
    await rider.call('delete', '/v1/me', { confirmPhone: '0798551220' }).expect(200);
    expect((await Application.findOne({ role: 'rider' }))!).toMatchObject({ status: 'deactivated' });
    expect(await Notice.count({ accountId: rider.me.id })).toBe(0);
    await purgeDeletedAccounts(at.deps, new Date(Date.now() + 31 * 86_400_000));
    const left = (await Application.findOne({ role: 'rider' }))!;
    expect(left).toMatchObject({ form: {}, documents: [] });
    expect(left.idHash).toBeUndefined();
    expect(await dropOldDrafts(at.deps)).toBe(0);
    expect(await dropOldDrafts(at.deps, new Date(Date.now() + 91 * 86_400_000))).toBe(1);
    expect(await Application.count({ role: 'business' })).toBe(0);
  });

  it('files registrations for whoever was here before, as they stood', async () => {
    const { app } = setup();
    await openRole(await signIn(app, '0722000001'), businessForm);
    await rows(sql`truncate application_events, applications`);
    await rows(sql`select file_registrations()`);
    await rows(sql`select file_registrations()`);
    expect((await Application.find()).map((a) => [a.role, a.status, a.form.till])).toEqual([
      ['business', 'approved', '5123456'],
    ]);
    expect(await ApplicationEvent.count()).toBe(1);
  });

  it('keeps each app to its own registration', async () => {
    const { app } = setup();
    const rider = await signIn(app, '0798551220', 'Kevin', 'rider');
    await rider.call('get', '/v1/me/registration/rider').expect(200);
    await rider.call('get', '/v1/me/registration/business').expect(403);
    await request(app as Express)
      .get('/v1/me/registration/rider')
      .expect(401);
  });
});
