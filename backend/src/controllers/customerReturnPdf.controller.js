const pool = require('../config/db');
const { htmlToPdfBuffer } = require('../services/invoicePdf.service');
const { renderCreditNoteHtml, renderExchangeNoteHtml } = require('../services/returnPdf.service');
const { assertReturnReadable } = require('./customerReturns.controller');

async function getReturnPdf(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const docType = (req.query.docType || 'credit').toLowerCase();

    const bundle = await assertReturnReadable(req, id);
    if (bundle.status !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'PDF is available only for approved returns',
      });
    }

    const docDate = bundle.reviewed_at
      ? new Date(bundle.reviewed_at).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    if (docType === 'credit' || docType === 'credit_note') {
      if (bundle.return_type !== 'credit') {
        return res.status(400).json({ success: false, message: 'This return is not a credit return' });
      }
      const cn = bundle.credit_note;
      if (!cn) {
        return res.status(404).json({ success: false, message: 'Credit note not found' });
      }

      const { rows: settlements } = await pool.query(
        `SELECT cns.amount_applied, ci.invoice_number
         FROM credit_note_settlements cns
         JOIN customer_invoices ci ON ci.id = cns.target_invoice_id
         WHERE cns.credit_note_id = $1
         ORDER BY cns.id`,
        [cn.id]
      );

      const html = await renderCreditNoteHtml({
        document_number: cn.document_number,
        document_date: docDate,
        customer_name: bundle.customer_name,
        original_invoice_number: bundle.invoice_number,
        total_amount: cn.total_amount,
        lines: bundle.lines,
        settlements: settlements.map((s) => ({
          invoice_number: s.invoice_number,
          amount_applied: s.amount_applied,
        })),
      });

      const pdf = await htmlToPdfBuffer(html);
      await pool.query(
        `UPDATE credit_notes SET print_count = print_count + 1 WHERE id = $1`,
        [cn.id]
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${cn.document_number}.pdf"`);
      return res.send(pdf);
    }

    if (docType === 'exchange' || docType === 'exchange_note') {
      if (bundle.return_type !== 'exchange') {
        return res.status(400).json({ success: false, message: 'This return is not an exchange return' });
      }
      const ex = bundle.exchange_note;
      if (!ex) {
        return res.status(404).json({ success: false, message: 'Exchange note not found' });
      }

      const html = await renderExchangeNoteHtml({
        document_number: ex.document_number,
        document_date: docDate,
        customer_name: bundle.customer_name,
        original_invoice_number: bundle.invoice_number,
        replacement_product_name: ex.replacement_product_name,
        replacement_qty: ex.replacement_qty,
        lines: bundle.lines,
      });

      const pdf = await htmlToPdfBuffer(html);
      await pool.query(
        `UPDATE exchange_notes SET print_count = print_count + 1 WHERE id = $1`,
        [ex.id]
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${ex.document_number}.pdf"`);
      return res.send(pdf);
    }

    return res.status(400).json({ success: false, message: 'docType must be credit or exchange' });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

module.exports = { getReturnPdf };
