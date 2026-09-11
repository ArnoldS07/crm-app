function csvEscape(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildReportCsv(rows) {
  const headers = [
    'Invoice No', 'Invoice Date', 'Company', 'Contact',
    'Sub Amount', 'Paid', 'Due', 'Payment Status', 'Status',
  ];

  const lines = [headers.join(',')];

  rows.forEach((r) => {
    lines.push([
      csvEscape(r.invoice_no),
      csvEscape(String(r.invoice_date).slice(0, 10)),
      csvEscape(r.companyname),
      csvEscape(r.customer_contact),
      csvEscape(Number(r.sub_amount).toFixed(2)),
      csvEscape(Number(r.paid_amount).toFixed(2)),
      csvEscape(Number(r.due_amount).toFixed(2)),
      csvEscape(r.payment_status),
      csvEscape(r.status),
    ].join(','));
  });

  return lines.join('\n');
}

module.exports = { buildReportCsv };
