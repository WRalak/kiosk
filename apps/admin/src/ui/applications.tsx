import { formatPhone } from '@kiosk/utilities';
import { applicationsResponse } from '@kiosk/validation';
import { load } from '@/lib/api';
import { ago, categoryLabel, tone, words } from '@/lib/format';
import { Act } from './act';
import { DOCUMENTS } from './documents';
import { Chip, Filters } from './parts';

export async function Applications({
  role,
  path,
  view,
}: {
  role: 'business' | 'rider';
  path: string;
  view: string;
}) {
  const status = ['pending', 'approved', 'rejected'].includes(view) ? view : 'pending';
  const { applications } = await load(`/applications?role=${role}&status=${status}`, applicationsResponse);
  return (
    <>
      <Filters
        path={path}
        query={{ q: '', view: status, page: 1 }}
        searchable={false}
        views={[
          ['pending', 'Waiting'],
          ['approved', 'Approved'],
          ['rejected', 'Rejected'],
        ]}
      />
      {!applications.length && <p className="card py-10 text-center text-muted">Nothing here.</p>}
      <div className="space-y-3">
        {applications.map((a) => (
          <article key={a.id} className="card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2>{a.business?.name ?? a.applicant.name}</h2>
                <p className="text-muted">
                  {a.applicant.name} · {formatPhone(a.applicant.phone)}
                </p>
                <p className="text-[13px] text-muted">
                  {a.business
                    ? `${categoryLabel(a.business.category)} · ${a.business.estate} · ${a.business.landmark}`
                    : `${words(a.rider!.vehicle)}${a.rider!.plate ? ` · ${a.rider!.plate}` : ''} · ${a.rider!.estate}`}
                  {` · ${status === 'pending' ? 'sent' : 'decided'} ${ago(a.submittedAt)} ago`}
                </p>
              </div>
              <Chip tone={tone(a.status)}>{status === 'pending' ? 'Waiting' : words(a.status)}</Chip>
            </div>
            <div className="my-3 flex flex-wrap gap-2">
              {a.documents.map((d) => (
                <Act
                  key={d}
                  action={`document.${role}`}
                  id={a.subjectId}
                  label={DOCUMENTS[d]}
                  fixed={{ type: d }}
                />
              ))}
              {a.business && <Chip tone="navy">{`KRA PIN ${a.business.kraPin}`}</Chip>}
              {a.business && <Chip tone="navy">{a.business.till}</Chip>}
              {a.missing.map((d) => (
                <Chip key={d} tone="red">{`Missing: ${DOCUMENTS[d]}`}</Chip>
              ))}
            </div>
            {a.note && <p className="mb-3 text-[13px]">Told them: {a.note}</p>}
            {status === 'pending' && (
              <div className="flex gap-2">
                <Act
                  action="application.decide"
                  id={a.id}
                  label="Approve"
                  kind="green"
                  why={
                    a.missing.length > 0 &&
                    `Still missing: ${a.missing.map((d) => DOCUMENTS[d]).join(', ')}. Ask for it with Reject.`
                  }
                  fixed={{ decision: 'approve' }}
                  title={`Approve ${a.business?.name ?? a.applicant.name}?`}
                  note="You’ve opened each document and the names match. They get an SMS and can start straight away."
                  done="Approved"
                />
                <Act
                  action="application.decide"
                  id={a.id}
                  label="Reject"
                  fixed={{ decision: 'reject' }}
                  kind="red"
                  title="What do they need to fix?"
                  fields={[
                    {
                      name: 'note',
                      label: 'Message to the applicant',
                      type: 'textarea',
                      max: 300,
                      note: 'Sent by SMS. They can apply again.',
                    },
                  ]}
                  done="Rejected"
                />
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
