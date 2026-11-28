// Contrôleur pour la facturation du séjour et les statistiques du tableau de bord
const db = require('../config/db');

// GET /api/invoices?payment_status=&q= — Liste des factures avec recherche et filtre
async function getInvoices(req, res) {
  try {
    const { payment_status, q } = req.query;

    let sql = `
      SELECT
        i.id,
        i.admission_id,
        i.days_count,
        i.daily_rate,
        i.extras_amount,
        i.total_amount,
        i.paid_amount,
        GREATEST(0, ROUND(i.total_amount - i.paid_amount, 2)) AS remaining_amount,
        i.payment_status,
        i.issued_at,
        i.paid_at,
        p.full_name AS patient_name,
        p.phone AS patient_phone,
        b.code AS bed_code,
        s.name AS service_name,
        a.admission_date,
        a.discharge_date,
        a.reason
      FROM invoices i
      INNER JOIN admissions a ON a.id = i.admission_id
      INNER JOIN patients p ON p.id = a.patient_id
      INNER JOIN beds b ON b.id = a.bed_id
      INNER JOIN services s ON s.id = b.service_id
      WHERE 1=1
    `;
    const params = [];

    if (payment_status) {
      sql += ' AND i.payment_status = ?';
      params.push(payment_status);
    }

    if (q && q.trim() !== '') {
      sql += ' AND (p.full_name LIKE ? OR b.code LIKE ? OR s.name LIKE ? OR CAST(i.id AS CHAR) LIKE ?)';
      const term = `%${q.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY i.issued_at DESC';

    const [invoices] = await db.query(sql, params);
    res.json({ invoices });
  } catch (err) {
    console.error('Erreur getInvoices:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la récupération des factures' });
  }
}

// GET /api/invoices/:id — Détail d'une facture (utile aussi pour l'export PDF)
async function getInvoiceById(req, res) {
  try {
    const { id } = req.params;
    const [rows] = await db.query(
      `SELECT
         i.*,
         GREATEST(0, ROUND(i.total_amount - i.paid_amount, 2)) AS remaining_amount,
         p.full_name AS patient_name,
         p.phone AS patient_phone,
         p.birth_date,
         p.gender,
         b.code AS bed_code,
         s.name AS service_name,
         a.admission_date,
         a.discharge_date,
         a.reason
       FROM invoices i
       INNER JOIN admissions a ON a.id = i.admission_id
       INNER JOIN patients p ON p.id = a.patient_id
       INNER JOIN beds b ON b.id = a.bed_id
       INNER JOIN services s ON s.id = b.service_id
       WHERE i.id = ? OR i.admission_id = ?
       LIMIT 1`,
      [id, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Facture introuvable' });
    }

    res.json({ invoice: rows[0] });
  } catch (err) {
    console.error('Erreur getInvoiceById:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la lecture de la facture' });
  }
}

// PATCH /api/invoices/:id/pay — Enregistrer un paiement et/ou ajuster les frais supplémentaires
async function payInvoice(req, res) {
  try {
    const { id } = req.params;
    const { amount_paid, extras_amount } = req.body;

    const [rows] = await db.query('SELECT * FROM invoices WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Facture introuvable' });
    }

    const inv = rows[0];
    const newExtras = extras_amount !== undefined ? Math.max(0, Number(extras_amount)) : Number(inv.extras_amount);
    const newTotal = Number((Number(inv.days_count) * Number(inv.daily_rate) + newExtras).toFixed(2));

    let newPaid = Number(inv.paid_amount);
    if (amount_paid !== undefined) {
      const addedPayment = Number(amount_paid);
      if (isNaN(addedPayment) || addedPayment < 0) {
        return res.status(400).json({ message: 'Montant de paiement invalide' });
      }
      newPaid = Number((newPaid + addedPayment).toFixed(2));
    }

    if (newPaid > newTotal) {
      newPaid = newTotal;
    }

    let paymentStatus = 'unpaid';
    let paidAt = inv.paid_at;
    if (newPaid >= newTotal && newTotal > 0) {
      paymentStatus = 'paid';
      paidAt = inv.paid_at || new Date();
    } else if (newPaid > 0) {
      paymentStatus = 'partial';
    }

    await db.query(
      `UPDATE invoices
       SET extras_amount = ?,
           total_amount = ?,
           paid_amount = ?,
           payment_status = ?,
           paid_at = ?
       WHERE id = ?`,
      [newExtras, newTotal, newPaid, paymentStatus, paidAt, id]
    );

    res.json({
      message: 'Facture mise à jour avec succès',
      invoice: {
        id: Number(id),
        days_count: inv.days_count,
        daily_rate: Number(inv.daily_rate),
        extras_amount: newExtras,
        total_amount: newTotal,
        paid_amount: newPaid,
        remaining_amount: Number(Math.max(0, newTotal - newPaid).toFixed(2)),
        payment_status: paymentStatus,
      },
    });
  } catch (err) {
    console.error('Erreur payInvoice:', err);
    res.status(500).json({ message: 'Erreur serveur lors du paiement de la facture' });
  }
}

// GET /api/stats/dashboard — Statistiques complètes pour le tableau de bord
async function getDashboardStats(req, res) {
  try {
    const [bedRows] = await db.query(`
      SELECT
        COUNT(*) AS total_beds,
        SUM(CASE WHEN status = 'occupied' THEN 1 ELSE 0 END) AS occupied_beds,
        SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available_beds,
        SUM(CASE WHEN status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_beds
      FROM beds
    `);

    const [admissionRows] = await db.query(`
      SELECT
        COUNT(*) AS total_admissions,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_admissions,
        SUM(CASE WHEN status = 'discharged' THEN 1 ELSE 0 END) AS discharged_admissions
      FROM admissions
    `);

    const [billingRows] = await db.query(`
      SELECT
        COUNT(*) AS total_invoices,
        COALESCE(SUM(total_amount), 0) AS total_billed,
        COALESCE(SUM(paid_amount), 0) AS total_collected,
        COALESCE(SUM(GREATEST(0, total_amount - paid_amount)), 0) AS total_unpaid,
        SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
        SUM(CASE WHEN payment_status = 'partial' THEN 1 ELSE 0 END) AS partial_count,
        SUM(CASE WHEN payment_status = 'unpaid' THEN 1 ELSE 0 END) AS unpaid_count
      FROM invoices
    `);

    const [serviceStats] = await db.query(`
      SELECT
        s.id,
        s.name,
        s.alert_threshold,
        COUNT(b.id) AS total_beds,
        SUM(CASE WHEN b.status = 'occupied' THEN 1 ELSE 0 END) AS occupied_beds,
        SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS available_beds
      FROM services s
      LEFT JOIN beds b ON b.service_id = s.id
      GROUP BY s.id
      ORDER BY s.name ASC
    `);

    const totalBeds = Number(bedRows[0].total_beds) || 0;
    const occupiedBeds = Number(bedRows[0].occupied_beds) || 0;
    const occupancyRate = totalBeds > 0 ? Number(((occupiedBeds / totalBeds) * 100).toFixed(1)) : 0;

    const services = serviceStats.map((s) => {
      const t = Number(s.total_beds) || 0;
      const o = Number(s.occupied_beds) || 0;
      const rate = t > 0 ? Number(((o / t) * 100).toFixed(1)) : 0;
      const threshold = Number(s.alert_threshold) || 85;
      return {
        service_id: s.id,
        service_name: s.name,
        total_beds: t,
        occupied_beds: o,
        available_beds: Number(s.available_beds) || 0,
        occupancy_rate: rate,
        alert_triggered: t > 0 && rate >= threshold,
      };
    });

    res.json({
      occupancy: {
        total_beds: totalBeds,
        occupied_beds: occupiedBeds,
        available_beds: Number(bedRows[0].available_beds) || 0,
        maintenance_beds: Number(bedRows[0].maintenance_beds) || 0,
        occupancy_rate: occupancyRate,
      },
      admissions: {
        total: Number(admissionRows[0].total_admissions) || 0,
        active: Number(admissionRows[0].active_admissions) || 0,
        discharged: Number(admissionRows[0].discharged_admissions) || 0,
      },
      billing: {
        total_invoices: Number(billingRows[0].total_invoices) || 0,
        total_billed: Number(Number(billingRows[0].total_billed).toFixed(2)),
        total_collected: Number(Number(billingRows[0].total_collected).toFixed(2)),
        total_unpaid: Number(Number(billingRows[0].total_unpaid).toFixed(2)),
        paid_count: Number(billingRows[0].paid_count) || 0,
        partial_count: Number(billingRows[0].partial_count) || 0,
        unpaid_count: Number(billingRows[0].unpaid_count) || 0,
      },
      services,
    });
  } catch (err) {
    console.error('Erreur getDashboardStats:', err);
    res.status(500).json({ message: 'Erreur serveur lors du calcul des statistiques' });
  }
}

module.exports = {
  getInvoices,
  getInvoiceById,
  payInvoice,
  getDashboardStats,
};
