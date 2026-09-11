const pool = require('../config/db');

async function summary(_req, res) {
  const [[customers]] = await pool.query('SELECT COUNT(*) AS total FROM customers');
  const [[products]] = await pool.query('SELECT COUNT(*) AS total FROM products');
  const [[invoices]] = await pool.query('SELECT COUNT(*) AS total FROM invoices');
  const [[gstBills]] = await pool.query('SELECT COUNT(*) AS total FROM invoices WHERE is_gst_bill = 1');
  const [[revenue]] = await pool.query('SELECT COALESCE(SUM(paid_amount), 0) AS total FROM invoices');
  const [[outstanding]] = await pool.query('SELECT COALESCE(SUM(due_amount), 0) AS total FROM invoices');

  const [recent] = await pool.query(
    `SELECT i.id, i.invoice_no, i.invoice_date, i.sub_amount, i.due_amount,
            i.payment_status, i.status, c.companyname
     FROM invoices i
     JOIN customers c ON c.id = i.customer_id
     ORDER BY i.invoice_date DESC, i.id DESC
     LIMIT 6`
  );

  const [breakdown] = await pool.query(
    `SELECT COALESCE(payment_status, 'Unspecified') AS payment_status, COUNT(*) AS count
     FROM invoices GROUP BY payment_status`
  );

  const [[settings]] = await pool.query(
    'SELECT default_currency FROM company_settings LIMIT 1'
  );

  res.json({
    totalClients: customers.total,
    totalProducts: products.total,
    totalInvoices: invoices.total,
    totalGstBills: gstBills.total,
    totalRevenue: Number(revenue.total).toFixed(2),
    totalOutstanding: Number(outstanding.total).toFixed(2),
    currency: settings?.default_currency || 'SGD',
    recentInvoices: recent,
    paymentBreakdown: breakdown,
  });
}

module.exports = { summary };
