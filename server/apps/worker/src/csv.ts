import type { Payment } from '@app/proto/payment';

// A spreadsheet app would run a text that starts with one of these characters as a formula
const isFormula = (text: string) => /^[=+\-@\t\r]/.test(text);

const cell = (text: string) => `"${(isFormula(text) ? `'${text}` : text).replaceAll('"', '""')}"`;

export function toCsv(payments: Payment[]) {
  const rows = payments.map(({ id, createdAt, status, amount, currency, description }) => [
    id,
    createdAt,
    status,
    (amount / 100).toFixed(2),
    currency,
    description,
  ]);
  const header = ['id', 'created_at', 'status', 'amount', 'currency', 'description'];
  return [header, ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}
