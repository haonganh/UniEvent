function cell(value) {
  const text = String(value ?? '');
  // Treat user-supplied values that resemble formulas as text on import.
  const startsWithFormula = /^[=+\-@＝＋－＠]/u.test(text.trimStart());
  const safe = startsWithFormula || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

const headings = ['Name', 'Email', 'Status', 'Registered at (UTC)', 'Checked in at (UTC)'];

function registrationCsv(registrations) {
  const lines = [headings.map(cell).join(',')];
  for (const record of registrations) {
    const values = [
      record.name,
      record.email,
      record.status,
      record.registeredAt?.toISOString(),
      record.checkedInAt?.toISOString(),
    ];
    lines.push(values.map(cell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

module.exports = { registrationCsv };
