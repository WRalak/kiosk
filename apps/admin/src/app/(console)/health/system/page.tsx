import { adminSystem } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { ago, bytes, ksh, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Facts, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Database and jobs' };
const ms = (n: number | null) => (n === null ? '–' : `${Math.round(n)} ms`);

export default async function System() {
  const [s, me] = await Promise.all([load('/system', adminSystem), whoAmI()]);
  const a = s.answers;
  return (
    <>
      <Head
        title="Database and jobs"
        note={`${s.version ? `Version ${s.version}` : 'No version set'} · running for ${ago(s.upSince)}`}
      />
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Database">
          <div className="card">
            <Facts
              rows={[
                ['Answers in', `${s.database.ms} ms`],
                ['Size', bytes(s.database.bytes)],
                ['Connections', `${s.database.connections} of ${s.database.maxConnections}`],
                ['Uploaded files', `${whole(s.files.count)}, ${bytes(s.files.bytes)}`],
              ]}
            />
          </div>
        </Section>
        <Section title="Backups">
          <div className="card">
            <Facts
              rows={[
                [
                  'Last backup',
                  <Chip key="b" tone={s.backups.late ? 'red' : s.backups.last ? 'green' : 'orange'}>
                    {s.backups.last ? when(s.backups.last) : 'None reported'}
                  </Chip>,
                ],
                [
                  'Last test of restoring one',
                  <Chip key="r" tone={s.backups.restored ? 'green' : 'orange'}>
                    {s.backups.restored ? when(s.backups.restored) : 'Never'}
                  </Chip>,
                ],
              ]}
            />
            <p className="mt-2 text-xs text-muted">
              The backup scripts report here themselves. A backup made another way, such as by your database
              host, isn’t seen.
            </p>
          </div>
        </Section>
      </div>
      <Section
        title="How the API is answering"
        note={`The last ${a.minutes} minutes: ${whole(a.requests)} requests, ${whole(a.errors)} errors, ${whole(a.refused)} refused. Half answered within ${ms(a.half)}, 95% within ${ms(a.slowest)}.`}
      >
        <Table
          cols={['Route', '#Requests', '#Errors', '#95% within']}
          count={a.routes.length}
          empty="No requests yet."
        >
          {a.routes.map((r) => (
            <tr key={r.route}>
              <td className="font-mono text-xs">{r.route}</td>
              <td className="num">{whole(r.requests)}</td>
              <td className={`num ${r.errors ? 'font-bold text-red-dark' : ''}`}>{whole(r.errors)}</td>
              <td className="num">{ms(r.p95)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Work that is waiting">
        <Table cols={['Work', '#Waiting', 'Oldest', '']} count={s.waiting.length} empty="">
          {s.waiting.map((w) => (
            <tr key={w.name}>
              <td className="font-semibold">{w.name}</td>
              <td className="num">{whole(w.count)}</td>
              <td className="whitespace-nowrap">{w.oldest ? ago(w.oldest) : '–'}</td>
              <td className="text-muted">{w.detail}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Run work now"
        note="Only work that is safe to repeat. None of it sends money or pays anyone twice."
      >
        <Table cols={['Work', 'What it does', '']} count={s.jobs.length} empty="">
          {s.jobs.map((j) => (
            <tr key={j.key}>
              <td className="font-semibold">{j.name}</td>
              <td className="text-muted">{j.detail}</td>
              <td className="text-right">
                {me.powers.includes('jobs') && <Act action="job.run" id={j.key} label="Run now" />}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Largest tables">
          <Table cols={['Table', '#Rows, about', '#Size']} count={s.database.tables.length} empty="">
            {s.database.tables.map((t) => (
              <tr key={t.name}>
                <td className="font-mono text-xs">{t.name}</td>
                <td className="num">{whole(t.rows)}</td>
                <td className="num">{bytes(t.bytes)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <div>
          <Section title="Versions released">
            <Table
              cols={['Version', 'First started']}
              count={s.releases.length}
              empty="No version has been named."
            >
              {s.releases.map((r) => (
                <tr key={r.version}>
                  <td className="font-mono text-xs">{r.version}</td>
                  <td>{when(r.at)}</td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section title="Running costs" note="From expenses recorded in Money, not from a provider.">
            <Table cols={['Month', 'What', '#Amount']} count={s.costs.length} empty="No expenses recorded.">
              {s.costs.map((c) => (
                <tr key={c.month + c.what}>
                  <td>{c.month}</td>
                  <td>{words(c.what)}</td>
                  <td className="num">{ksh(c.amount)}</td>
                </tr>
              ))}
            </Table>
          </Section>
          {s.costEach.length > 0 && (
            <Section
              title="Cost for each customer"
              note="A month’s costs divided by the customers who got an order in it."
            >
              <Table cols={['Month', '#Costs', '#Customers', '#Each']} count={s.costEach.length} empty="">
                {s.costEach.map((c) => (
                  <tr key={c.month}>
                    <td>{c.month}</td>
                    <td className="num">{ksh(c.total)}</td>
                    <td className="num">{whole(c.customers)}</td>
                    <td className="num">{c.each === null ? '–' : ksh(c.each)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}
        </div>
      </div>
      <Section title="Not watched from here">
        <Table cols={['What', 'Why']} count={s.notWatched.length} empty="">
          {s.notWatched.map((n) => (
            <tr key={n.name}>
              <td className="font-semibold">{n.name}</td>
              <td className="text-muted">{n.why}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}
