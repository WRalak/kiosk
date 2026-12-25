import type { FaultKind } from '@kiosk/shared-types';
import { adminHealth } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, SECTIONS, when, whole } from '@/lib/format';
import { HEALTH } from '@/ui/now';
import { Chip, Head, Section, Table } from '@/ui/parts';
import { Refresh } from '@/ui/refresh';

export const metadata: Metadata = { title: 'System health' };

const KIND: Record<FaultKind, string> = {
  server: 'API',
  job: 'Background work',
  mpesa: 'M-Pesa',
  money: 'Money doesn’t add up',
  sms: 'SMS',
  push: 'Notifications',
  app: 'Mobile app',
  console: 'Console',
};

const percent = (n: number | null) => (n === null ? '–' : `${n}%`);

export default async function Health() {
  const [me, h] = await Promise.all([whoAmI(), load('/health', adminHealth)]);
  const open = h.incidents.filter((i) => !i.closedAt);
  const over = h.incidents.filter((i) => i.closedAt);
  const told = [
    h.alerts.webhook && 'a chat channel',
    h.alerts.phones > 0 && `${h.alerts.phones} phone${h.alerts.phones === 1 ? '' : 's'} by SMS`,
  ].filter(Boolean);
  return (
    <>
      <Refresh seconds={30} />
      <Head title="System health" note={h.version ? `Version ${h.version}` : 'Checked every minute'} />
      {told.length === 0 && (
        <p role="alert" className="card mb-5 border-red bg-red-tint font-semibold text-red-dark">
          Nobody is told when something breaks. Set ALERT_WEBHOOK_URL or ALERT_PHONES on the API.
        </p>
      )}
      <Section
        title="At a glance"
        note="Measured or counted just now. Not measured never means that all is well."
      >
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {h.board.map((b) => (
            <li key={b.name} className="card px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{b.name}</span>
                <Chip tone={HEALTH[b.state][1]}>{HEALTH[b.state][0]}</Chip>
              </div>
              <p className="mt-1 text-[13px] text-muted">{b.detail}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title="Needs a person now"
        note={told.length ? `New problems go to ${told.join(' and ')}` : undefined}
      >
        <Table cols={['Problem', 'Level', 'Since', '']} count={open.length} empty="Everything is working.">
          {open.map((i) => (
            <tr key={i.id}>
              <td>
                <p className="font-bold">{i.title}</p>
                <p className="text-[13px] text-muted">{i.detail}</p>
              </td>
              <td>
                <Chip tone={i.level === 'critical' ? 'red' : 'orange'}>
                  {i.level === 'critical' ? 'Critical' : 'Warning'}
                </Chip>
              </td>
              <td className="whitespace-nowrap">{when(i.openedAt)}</td>
              <td className="text-right">
                {i.section !== 'health' && me.sections.includes(i.section) && (
                  <Link className="link" href={SECTIONS[i.section].path}>
                    Open {SECTIONS[i.section].label}
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Repeating work" note="The API runs these by itself">
        <Table cols={['Work', 'Last run', 'Status']} count={h.work.length} empty="None.">
          {h.work.map((w) => (
            <tr key={w.name}>
              <td className="font-semibold">{w.name}</td>
              <td>{w.lastRun ? ago(w.lastRun) : 'Not yet'}</td>
              <td>
                <Chip tone={w.late ? 'red' : w.lastRun ? 'green' : 'grey'}>
                  {w.late ? 'Stopped' : w.lastRun ? 'Running' : 'Starting'}
                </Chip>
              </td>
            </tr>
          ))}
          <tr>
            <td className="font-semibold">Outside check that the API is up</td>
            <td>–</td>
            <td>
              <Chip tone={h.alerts.heartbeat ? 'green' : 'orange'}>
                {h.alerts.heartbeat ? 'Set up' : 'Not set up'}
              </Chip>
            </td>
          </tr>
        </Table>
      </Section>
      <Section title="The app on people’s phones" note="Reported by phones over the last 7 days">
        <Table
          cols={['Version', '#Starts', '#Ended well', '#Open within 3 s', '#Failed requests']}
          count={h.apps.length}
          empty="No phone has reported yet."
        >
          {h.apps.map((a) => (
            <tr key={`${a.app}-${a.platform}-${a.version}`}>
              <td className="font-semibold">
                {a.app ? `${a.app[0]!.toUpperCase()}${a.app.slice(1)}, ` : ''}
                {a.platform === 'ios' ? 'iPhone' : 'Android'} {a.version}
              </td>
              <td className="num">{whole(a.starts)}</td>
              <td className="num">{percent(a.withoutCrash)}</td>
              <td className="num">{percent(a.startedIn3s)}</td>
              <td className="num">{percent(a.failedRequests)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Connected services"
        note="Filled in means the settings are there. It doesn’t mean the service has been tested"
      >
        <Table cols={['Service', 'Without it', 'Settings']} count={h.services.length} empty="None.">
          {h.services.map((s) => (
            <tr key={s.name}>
              <td className="font-semibold">{s.name}</td>
              <td className="text-muted">{s.set ? '–' : s.without}</td>
              <td>
                <Chip tone={s.set ? 'green' : 'orange'}>{s.set ? 'Filled in' : 'Missing'}</Chip>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Errors in the last 7 days"
        note="Numbers and addresses are removed. Search the API log for the reference to see more"
      >
        <Table
          cols={['Where', 'What', '#Times', 'Last', 'Reference']}
          count={h.faults.length}
          empty="No errors."
        >
          {h.faults.map((f) => (
            <tr key={`${f.kind}-${f.message}`}>
              <td className="whitespace-nowrap">{KIND[f.kind]}</td>
              <td className="font-semibold break-words">{f.message}</td>
              <td className="num">{whole(f.count)}</td>
              <td className="whitespace-nowrap">{when(f.lastAt)}</td>
              <td className="text-xs text-muted">{f.requestId ?? f.version ?? '–'}</td>
            </tr>
          ))}
        </Table>
      </Section>
      {over.length > 0 && (
        <Section title="Recently solved">
          <Table cols={['Problem', 'Started', 'Ended']} count={over.length} empty="None.">
            {over.map((i) => (
              <tr key={i.id}>
                <td className="font-semibold">{i.title}</td>
                <td className="whitespace-nowrap">{when(i.openedAt)}</td>
                <td className="whitespace-nowrap">{when(i.closedAt!)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
    </>
  );
}
