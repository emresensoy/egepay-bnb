import type { Role } from './App';

type Access = 'yes' | 'no' | 'own';

interface Row {
  value: string;
  access: Record<Role | 'gateway', Access>;
}

const ROWS: Row[] = [
  { value: 'Tariff (cUSD per kWh)', access: { owner: 'yes', driver: 'yes', auditor: 'yes', gateway: 'no' } },
  { value: 'Energy of a session', access: { owner: 'yes', driver: 'own', auditor: 'yes', gateway: 'no' } },
  {
    value: 'Cost and unpaid debt of a session',
    access: { owner: 'yes', driver: 'own', auditor: 'yes', gateway: 'no' },
  },
  { value: 'Lifetime energy of a charge point', access: { owner: 'yes', driver: 'no', auditor: 'yes', gateway: 'no' } },
  { value: 'Income of a charge point', access: { owner: 'yes', driver: 'no', auditor: 'yes', gateway: 'no' } },
  { value: 'Escrow balance', access: { owner: 'no', driver: 'own', auditor: 'no', gateway: 'no' } },
  { value: 'cUSD token balance', access: { owner: 'own', driver: 'own', auditor: 'own', gateway: 'own' } },
];

const LABELS: Record<Access, string> = { yes: '✓', own: 'own', no: '—' };
const COLUMNS: { key: Role | 'gateway'; title: string }[] = [
  { key: 'owner', title: 'Owner' },
  { key: 'driver', title: 'Driver' },
  { key: 'auditor', title: 'Auditor' },
  { key: 'gateway', title: 'Gateway' },
];

/** What is encrypted and who can decrypt it, with the current role's column highlighted. */
export function ConfidentialityPanel({ role, cleartext }: { role: Role; cleartext: boolean }) {
  return (
    <aside className="panel confidentiality">
      <h2>What is encrypted, who can decrypt</h2>
      {cleartext && (
        <p className="warning">
          Local development chain: the FHEVM stack runs in cleartext mode, so values are not really encrypted here. The
          access rules are enforced the same way.
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>Encrypted value</th>
            {COLUMNS.map((column) => (
              <th key={column.key} className={column.key === role ? 'you' : undefined}>
                {column.title}
                {column.key === role && <small> (you)</small>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.value}>
              <td>{row.value}</td>
              {COLUMNS.map((column) => (
                <td key={column.key} className={`${row.access[column.key]}${column.key === role ? ' you' : ''}`}>
                  {LABELS[row.access[column.key]]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        ✓ decrypts · own: only their own · — no access. An auditor reads values shared while appointed.
      </p>
      <p>
        <strong>Public on-chain:</strong> addresses of owners, gateways, drivers and auditors; charge-point labels;
        which driver is approved where; when sessions start and stop; how many readings a gateway sent. Events carry no
        amounts.
      </p>
      <p>
        The gateway encrypts each reading but cannot read any total back. Access is granted per encrypted value and
        cannot be withdrawn: removing an auditor or a driver stops access to new values only.
      </p>
    </aside>
  );
}
