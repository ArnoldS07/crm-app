const pool = require('../config/db');
const { buildPdf, invoicePdfDefinition } = require('../utils/pdf');

async function nextNumber(_req, res) {
  const [rows] = await pool.query(
    `SELECT MAX(CAST(invoice_no AS UNSIGNED)) AS maxNo FROM invoices`
  );
  const next = (rows[0].maxNo || 0) + 1;
  res.json({ invoice_no: String(next) });
}

async function list(req, res) {
  const {
    search = '', page = 1, limit = 10, sort = 'invoice_date', dir = 'desc',
  } = req.query;

  const SORTABLE = ['invoice_date', 'invoice_no', 'sub_amount', 'due_amount', 'created_at'];
  const sortCol = SORTABLE.includes(sort) ? sort : 'invoice_date';
  const sortDir = dir.toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const pageNum = Math.max(parseInt(page, 10) || 1, 1);
  const limitNum = Math.max(parseInt(limit, 10) || 10, 1);
  const offset = (pageNum - 1) * limitNum;
  const searchTerm = `%${search}%`;

  const [rows] = await pool.query(
    `SELECT i.*, c.companyname
     FROM invoices i
     JOIN customers c ON c.id = i.customer_id
     WHERE i.invoice_no LIKE ? OR c.companyname LIKE ? OR i.customer_contact LIKE ?
     ORDER BY i.${sortCol} ${sortDir}
     LIMIT ? OFFSET ?`,
    [searchTerm, searchTerm, searchTerm, limitNum, offset]
  );

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM invoices i
     JOIN customers c ON c.id = i.customer_id
     WHERE i.invoice_no LIKE ? OR c.companyname LIKE ? OR i.customer_contact LIKE ?`,
    [searchTerm, searchTerm, searchTerm]
  );

  res.json({ data: rows, total: countRows[0].total, page: pageNum, limit: limitNum });
}

async function getOne(req, res) {
  const [invRows] = await pool.query(
    `SELECT i.*, c.companyname, c.person_incharge, c.address AS customer_address, c.mobile_no AS customer_mobile
     FROM invoices i JOIN customers c ON c.id = i.customer_id
     WHERE i.id = ?`,
    [req.params.id]
  );
  const invoice = invRows[0];
  if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

  const [items] = await pool.query(
    `SELECT ii.*, p.productname
     FROM invoice_items ii JOIN products p ON p.id = ii.product_id
     WHERE ii.invoice_id = ?`,
    [req.params.id]
  );

  res.json({ ...invoice, items });
}

function computeTotals(items, paidAmount) {
  const subAmount = items.reduce((sum, it) => sum + Number(it.rate) * Number(it.quantity), 0);
  const dueAmount = Math.max(subAmount - Number(paidAmount || 0), 0);
  return { subAmount: Number(subAmount.toFixed(2)), dueAmount: Number(dueAmount.toFixed(2)) };
}

async function isGstBill(items) {
  if (!items.length) return false;
  const ids = items.map((it) => it.product_id);
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM products WHERE id IN (?) AND productname = 'GST'`,
    [ids]
  );
  return rows[0].cnt > 0;
}

async function create(req, res) {
  const {
    invoice_no, invoice_date, customer_id, customer_contact,
    items, paid_amount, payment_type, payment_status, status,
  } = req.body;

  if (!invoice_no || !invoice_date || !customer_id || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'invoice_no, invoice_date, customer_id and at least one item are required' });
  }

  const { subAmount, dueAmount } = computeTotals(items, paid_amount);
  const gstBill = await isGstBill(items);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [result] = await conn.query(
      `INSERT INTO invoices
        (invoice_no, invoice_date, customer_id, customer_contact,
         sub_amount, paid_amount, due_amount, payment_type, payment_status, status, is_gst_bill)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [invoice_no, invoice_date, customer_id, customer_contact || null,
        subAmount, paid_amount || 0, dueAmount, payment_type || null,
        payment_status || null, status || 'Pending', gstBill ? 1 : 0]
    );

    const invoiceId = result.insertId;
    for (const item of items) {
      const total = Number(item.rate) * Number(item.quantity);
      await conn.query(
        `INSERT INTO invoice_items (invoice_id, product_id, description, rate, quantity, total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [invoiceId, item.product_id, item.description || null, item.rate, item.quantity, total]
      );
    }

    await conn.commit();
    res.status(201).json({ id: invoiceId });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Invoice number already exists' });
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function update(req, res) {
  const {
    invoice_no, invoice_date, customer_id, customer_contact,
    items, paid_amount, payment_type, payment_status, status,
  } = req.body;

  if (!invoice_no || !invoice_date || !customer_id || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'invoice_no, invoice_date, customer_id and at least one item are required' });
  }

  const { subAmount, dueAmount } = computeTotals(items, paid_amount);
  const gstBill = await isGstBill(items);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // COALESCE keeps the stored workflow status when the caller doesn't send one -
    // editing line items must not silently knock a Paid invoice back to Pending.
    const [result] = await conn.query(
      `UPDATE invoices SET
        invoice_no = ?, invoice_date = ?, customer_id = ?, customer_contact = ?,
        sub_amount = ?, paid_amount = ?, due_amount = ?, payment_type = ?,
        payment_status = ?, status = COALESCE(?, status), is_gst_bill = ?
       WHERE id = ?`,
      [invoice_no, invoice_date, customer_id, customer_contact || null,
        subAmount, paid_amount || 0, dueAmount, payment_type || null,
        payment_status || null, status || null, gstBill ? 1 : 0, req.params.id]
    );

    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Invoice not found' });
    }

    await conn.query('DELETE FROM invoice_items WHERE invoice_id = ?', [req.params.id]);
    for (const item of items) {
      const total = Number(item.rate) * Number(item.quantity);
      await conn.query(
        `INSERT INTO invoice_items (invoice_id, product_id, description, rate, quantity, total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [req.params.id, item.product_id, item.description || null, item.rate, item.quantity, total]
      );
    }

    await conn.commit();
    res.json({ id: Number(req.params.id) });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Invoice number already exists' });
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function patchStatus(req, res) {
  const { status } = req.body;
  if (!status) return res.status(400).json({ message: 'status is required' });
  const [result] = await pool.query('UPDATE invoices SET status = ? WHERE id = ?', [status, req.params.id]);
  if (result.affectedRows === 0) return res.status(404).json({ message: 'Invoice not found' });
  res.json({ message: 'Status updated' });
}

async function remove(req, res) {
  const [result] = await pool.query('DELETE FROM invoices WHERE id = ?', [req.params.id]);
  if (result.affectedRows === 0) return res.status(404).json({ message: 'Invoice not found' });
  res.json({ message: 'Invoice deleted' });
}

async function print(req, res) {
  const [invRows] = await pool.query(
    `SELECT i.*, c.companyname, c.person_incharge, c.address AS customer_address, c.mobile_no AS customer_mobile
     FROM invoices i JOIN customers c ON c.id = i.customer_id
     WHERE i.id = ?`,
    [req.params.id]
  );
  const invoice = invRows[0];
  if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

  const [items] = await pool.query(
    `SELECT ii.*, p.productname
     FROM invoice_items ii JOIN products p ON p.id = ii.product_id
     WHERE ii.invoice_id = ?`,
    [req.params.id]
  );

  const [settingsRows] = await pool.query('SELECT * FROM company_settings LIMIT 1');
  const settings = settingsRows[0] || {};

  const pdfBuffer = await buildPdf(invoicePdfDefinition(invoice, items, settings));

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="invoice-${invoice.invoice_no}.pdf"`);
  res.send(pdfBuffer);
}

module.exports = { nextNumber, list, getOne, create, update, patchStatus, remove, print };
