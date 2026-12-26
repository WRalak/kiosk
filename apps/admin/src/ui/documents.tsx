import type { DocumentType } from '@kiosk/shared-types';
import { date, isoDay } from '@/lib/format';
import { Act } from './act';
import { Chip } from './parts';

export const DOCUMENTS: Record<DocumentType, string> = {
  national_id: 'National ID, front',
  national_id_back: 'National ID, back',
  profile_photo: 'Photo of the rider',
  business_permit: 'Single business permit',
  shop_front: 'Shop front photo',
  driving_licence: 'Driving licence',
  insurance: 'Motor insurance',
  logbook: 'Logbook',
};
/** Links open one private file for five minutes, and each opening is audited. */
export function Documents({
  kind,
  id,
  list,
  editable,
}: {
  kind: 'business' | 'rider';
  id: string;
  list: { type: DocumentType; verified: boolean; expiresAt: string | null }[];
  editable: boolean;
}) {
  if (!list.length) return <p className="card text-muted">No documents have been sent.</p>;
  return (
    <ul className="card divide-y divide-line py-1">
      {list.map((d) => (
        <li key={d.type} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-semibold">{DOCUMENTS[d.type]}</p>
            <p className="text-xs text-muted">
              {d.expiresAt ? `Runs out ${date(d.expiresAt)}` : 'No expiry date noted'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={d.verified ? 'green' : 'orange'}>{d.verified ? 'Verified' : 'Waiting'}</Chip>
            {editable && (
              <>
                <Act action={`document.${kind}`} id={id} label="Open" fixed={{ type: d.type }} />
                <Act
                  action={`expiry.${kind}`}
                  id={id}
                  label="Expiry"
                  fixed={{ type: d.type }}
                  title={`When does the ${DOCUMENTS[d.type].toLowerCase()} run out?`}
                  fields={[
                    {
                      name: 'expiresOn',
                      label: 'Date',
                      type: 'date',
                      value: isoDay(d.expiresAt ? new Date(d.expiresAt) : new Date()),
                    },
                  ]}
                />
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
