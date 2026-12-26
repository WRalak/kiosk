import {
  CASE_KINDS,
  CONTACT_CHANNELS,
  CONTACT_OUTCOMES,
  PRIORITIES,
  type AdminSection,
  type Subject,
} from '@kiosk/shared-types';
import { adminContacts, adminHistory, type adminCases, type AdminUser } from '@kiosk/validation';
import type { z } from 'zod';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { load, whoAmI } from '@/lib/api';
import { ksh, opensFor, recordPath, tone, when, words } from '@/lib/format';
import { Act } from './act';
import { Chip, Section, Table } from './parts';

export const REASON = {
  name: 'reason',
  label: 'Reason',
  type: 'textarea',
  max: 300,
  note: 'Kept in the audit log.',
} as const;
export const options = (list: readonly string[]) => list.map((x) => [x, words(x)] as [string, string]);

/** Shows a phone number, email or address in full, once a reason has been given. */
export const Reveal = ({
  me,
  kind,
  id,
  name,
}: {
  me: AdminUser;
  kind: 'customer' | 'business' | 'rider' | 'recipient' | 'application';
  id: string;
  name: string;
}) =>
  me.powers.includes('reveal') && (
    <Act
      action="reveal"
      label="See private details"
      fixed={{ kind, id }}
      title={`Why do you need ${name}’s details?`}
      note="Phone numbers, emails and addresses are hidden until someone needs them. Each look is recorded with your name and reason."
      fields={[{ ...REASON, note: 'For example, the ticket or order you’re working on.' }]}
      yes="Show them"
    />
  );

/** Starts an investigation about one record. */
export const OpenCase = ({
  me,
  kind,
  id,
  name,
  ticketId,
}: {
  me: AdminUser;
  kind: 'customer' | 'business' | 'rider' | 'order' | 'product' | 'payment';
  id: string;
  name: string;
  ticketId?: string;
}) =>
  me.sections.includes('safety') && (
    <Act
      action="case.open"
      label="Open a case"
      goTo="/safety"
      fixed={{ subjectKind: kind, subjectId: id, ...(ticketId && { ticketId }) }}
      title={`Open a case about ${name}`}
      note="Opening a case does nothing to anyone. It collects what is known until a person decides."
      fields={[
        { name: 'kind', label: 'What it’s about', type: 'select', options: options(CASE_KINDS) },
        { name: 'title', label: 'Title', max: 120 },
        { name: 'summary', label: 'What happened', type: 'textarea', max: 1000 },
        {
          name: 'priority',
          label: 'Priority',
          type: 'select',
          options: options(PRIORITIES),
          value: 'normal',
        },
      ]}
      done="Case opened"
    />
  );

/** Writes down a call or a message, so the next person knows. */
export const NoteContact = ({
  kind,
  id,
  name,
}: {
  kind: 'customer' | 'business' | 'rider';
  id: string;
  name: string;
}) => (
  <Act
    action="contact.add"
    label="Note a contact"
    fixed={{ kind, id }}
    title={`You contacted ${name}`}
    note="For your colleagues, so nobody asks twice. It doesn’t send anything."
    fields={[
      {
        name: 'channel',
        label: 'How',
        type: 'select',
        options: options(CONTACT_CHANNELS).map(([k, l]) => [k, { sms: 'SMS', whatsapp: 'WhatsApp' }[k] ?? l]),
      },
      { name: 'outcome', label: 'How it went', type: 'select', options: options(CONTACT_OUTCOMES) },
      { name: 'note', label: 'What was said', type: 'textarea', max: 500 },
    ]}
    done="Noted"
  />
);
export async function Contacts({ kind, id }: { kind: 'business' | 'rider'; id: string }) {
  const { rows } = await load(`/contacts?kind=${kind}&id=${id}`, adminContacts);
  return (
    <Section title="Calls and messages from staff">
      <Table
        cols={['When', 'Who', 'How it went', 'What was said']}
        count={rows.length}
        empty="Nobody has noted one."
      >
        {rows.map((c, i) => (
          <tr key={i}>
            <td className="whitespace-nowrap">{when(c.at)}</td>
            <td>{c.by}</td>
            <td>
              {words(c.outcome)}
              <div className="text-xs text-muted">{words(c.channel)}</div>
            </td>
            <td>{c.note}</td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

type Ticket = { id: string; at: string; kind: string; message: string; status: string };
export const TicketLines = ({ rows, me }: { rows: Ticket[]; me: AdminUser }) => (
  <Table cols={['When', 'What they wrote', 'Status']} count={rows.length} empty="No tickets.">
    {rows.map((t) => {
      const at: AdminSection = t.kind === 'dispute' ? 'disputes' : 'support';
      return (
        <tr key={t.id}>
          <td className="whitespace-nowrap">{when(t.at)}</td>
          <td>
            <span className="line-clamp-2">
              {me.sections.includes(at) ? (
                <Link className="link" href={`/${at}/${t.id}`}>
                  {t.message}
                </Link>
              ) : (
                t.message
              )}
            </span>
          </td>
          <td>
            <Chip tone={t.status === 'open' ? 'yellow' : 'green'}>{words(t.status)}</Chip>
          </td>
        </tr>
      );
    })}
  </Table>
);
type Case = z.output<typeof adminCases>['rows'][number];
export const CaseLines = ({ rows }: { rows: Case[] }) => (
  <Table cols={['Case', 'About', 'Status']} count={rows.length} empty="No cases.">
    {rows.map((c) => (
      <tr key={c.id}>
        <td>
          <Link className="link" href={`/safety/${c.id}`}>
            {c.number}
          </Link>
          <div className="text-xs text-muted">{when(c.at)}</div>
        </td>
        <td>
          {c.title}
          <div className="text-xs text-muted">{words(c.kind)}</div>
        </td>
        <td>
          <Chip tone={tone(c.status)}>{words(c.status)}</Chip>
        </td>
      </tr>
    ))}
  </Table>
);
type Payout = { id: string; at: string; net: number; status: string; receipt: string | null };
export const PayoutLines = ({ rows }: { rows: Payout[] }) => (
  <Table cols={['When', '#Amount', 'Receipt', 'Status']} count={rows.length} empty="No payouts yet.">
    {rows.map((p) => (
      <tr key={p.id}>
        <td className="whitespace-nowrap">{when(p.at)}</td>
        <td className="num">{ksh(p.net)}</td>
        <td>{p.receipt ?? '–'}</td>
        <td>
          <Chip tone={tone(p.status)}>{words(p.status)}</Chip>
        </td>
      </tr>
    ))}
  </Table>
);

/** What staff have done to this record, for everyone who may open it. */
export async function History({ kind, id }: { kind: Subject; id: string }) {
  const { rows } = await load(`/history?kind=${kind}&id=${id}`, adminHistory);
  return (
    <Section title="What staff did here" note="From the audit log. Nobody can change it.">
      <Table cols={['When', 'Who', 'What', 'Reason']} count={rows.length} empty="Nothing yet.">
        {rows.map((r, i) => (
          <tr key={i}>
            <td className="whitespace-nowrap">{when(r.at)}</td>
            <td>{r.actor}</td>
            <td>
              {r.action}
              {r.outcome !== 'ok' && (
                <span className="ml-2">
                  <Chip tone="red">{words(r.outcome)}</Chip>
                </span>
              )}
            </td>
            <td className="text-muted">{r.reason ?? '–'}</td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

/** A record's name, as a link for whoever may open it. */
export const Record = async ({ kind, id, children }: { kind: Subject; id: string; children: ReactNode }) => {
  const path = recordPath(kind, id);
  return path && opensFor((await whoAmI()).sections, path) ? (
    <Link className="link" href={path}>
      {children}
    </Link>
  ) : (
    <>{children}</>
  );
};
