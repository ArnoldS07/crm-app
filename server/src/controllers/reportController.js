const pool = require('../config/db');
const { buildPdf, reportPdfDefinition } = require('../utils/pdf');
const { buildReportExcel } = require('../utils/excel');
const { buildReportCsv } = require('../utils/csv');

async function runQuery(filters) {
  const {
    company, start, end, paymentStatus, status, invoiceNo,
  } = filters;

  const clauses = [];
  const params = [];

  if (company) {
    clauses.push('c.companyname LIKE ?');
    params.push(`%${company}%`);
  }
  if (start) {
    clauses.push('i.invoice_date >= ?');
    params.push(start);
  }
  if (end) {
    clauses.push('i.invoice_date <= ?');
    params.push(end);
  }
  if (paymentStatus && paymentStatus !== 'All') {
    clauses.push('i.payment_status = ?');
    params.push(paymentStatus);
  }
  if (status && status !== 'All') {
    clauses.push('i.status = ?');
    params.push(status);
  }
  if (invoiceNo) {
    clauses.push('i.invoice_no = ?');
    params.push(invoiceNo);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT i.*, c.companyname
     FROM invoices i
     JOIN customers c ON c.id = i.customer_id
     ${where}
     ORDER BY i.invoice_date DESC`,
    params
  );

  const summary = rows.reduce(
    (acc, r) => ({
      totalAmount: acc.totalAmount + Number(r.sub_amount),
      totalDue: acc.totalDue + Number(r.due_amount),
    }),
    { totalAmount: 0, totalDue: 0 }
  );

  return { rows, summary };
}

function filenameSuffix(filters) {
  const start = filters.start || 'all';
  const end = filters.end || 'all';
  return `${start}_to_${end}`;
}

async function generate(req, res) {
  const filters = {
    company: req.query.company,
    start: req.query.start,
    end: req.query.end,
    paymentStatus: req.query.paymentStatus,
    status: req.query.status,
    invoiceNo: req.query.invoiceNo,
  };
  const format = req.query.format;

  const { rows, summary } = await runQuery(filters);

  if (!format) {
    return res.json({ data: rows, summary, count: rows.length });
  }

  const suffix = filenameSuffix(filters);

  if (format === 'pdf') {
    const pdfBuffer = await buildPdf(reportPdfDefinition(rows, filters, summary));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-report-${suffix}.pdf"`);
    return res.send(pdfBuffer);
  }

  if (format === 'xlsx') {
    const buffer = await buildReportExcel(rows, summary);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-report-${suffix}.xlsx"`);
    return res.send(buffer);
  }

  if (format === 'csv') {
    const csv = buildReportCsv(rows);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-report-${suffix}.csv"`);
    return res.send(csv);
  }

  return res.status(400).json({ message: 'Invalid format. Use pdf, xlsx, or csv.' });
}

module.exports = { generate };
