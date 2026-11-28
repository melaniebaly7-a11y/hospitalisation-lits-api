// Contrôleur pour les patients, les admissions et les sorties (avec transaction SQL)
const db = require('../config/db');

// ==========================================
// 1. GESTION DES PATIENTS (CRUD + RECHERCHE)
// ==========================================

// GET /api/patients?q=
async function getPatients(req, res) {
  try {
    const { q } = req.query;
    let sql = 'SELECT * FROM patients WHERE 1=1';
    const params = [];

    if (q && q.trim() !== '') {
      sql += ' AND (full_name LIKE ? OR phone LIKE ? OR emergency_contact LIKE ?)';
      const term = `%${q.trim()}%`;
      params.push(term, term, term);
    }

    sql += ' ORDER BY full_name ASC';
    const [patients] = await db.query(sql, params);
    res.json({ patients });
  } catch (err) {
    console.error('Erreur getPatients:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la récupération des patients' });
  }
}

// POST /api/patients
async function createPatient(req, res) {
  try {
    const { full_name, phone, birth_date, gender, emergency_contact } = req.body;
    if (!full_name || full_name.trim() === '') {
      return res.status(400).json({ message: 'Le nom complet du patient est requis' });
    }

    const validGender = ['M', 'F', 'Autre'].includes(gender) ? gender : 'Autre';

    const [result] = await db.query(
      `INSERT INTO patients (full_name, phone, birth_date, gender, emergency_contact)
       VALUES (?, ?, ?, ?, ?)`,
      [
        full_name.trim(),
        phone || null,
        birth_date || null,
        validGender,
        emergency_contact || null,
      ]
    );

    res.status(201).json({
      message: 'Patient enregistré avec succès',
      patient: {
        id: result.insertId,
        full_name: full_name.trim(),
        phone: phone || null,
        birth_date: birth_date || null,
        gender: validGender,
        emergency_contact: emergency_contact || null,
      },
    });
  } catch (err) {
    console.error('Erreur createPatient:', err);
    res.status(500).json({ message: 'Erreur serveur lors de l’enregistrement du patient' });
  }
}

// PUT /api/patients/:id
async function updatePatient(req, res) {
  try {
    const { id } = req.params;
    const { full_name, phone, birth_date, gender, emergency_contact } = req.body;

    const [existing] = await db.query('SELECT id FROM patients WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Patient introuvable' });
    }

    await db.query(
      `UPDATE patients
       SET full_name = COALESCE(?, full_name),
           phone = COALESCE(?, phone),
           birth_date = COALESCE(?, birth_date),
           gender = COALESCE(?, gender),
           emergency_contact = COALESCE(?, emergency_contact)
       WHERE id = ?`,
      [
        full_name ? full_name.trim() : null,
        phone !== undefined ? phone : null,
        birth_date !== undefined ? birth_date : null,
        gender || null,
        emergency_contact !== undefined ? emergency_contact : null,
        id,
      ]
    );

    res.json({ message: 'Dossier patient mis à jour' });
  } catch (err) {
    console.error('Erreur updatePatient:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la mise à jour du patient' });
  }
}

// DELETE /api/patients/:id
async function deletePatient(req, res) {
  try {
    const { id } = req.params;
    const [active] = await db.query(
      "SELECT id FROM admissions WHERE patient_id = ? AND status = 'active'",
      [id]
    );
    if (active.length > 0) {
      return res.status(400).json({
        message: 'Impossible de supprimer un patient actuellement hospitalisé',
      });
    }

    const [result] = await db.query('DELETE FROM patients WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Patient introuvable' });
    }
    res.json({ message: 'Patient supprimé avec succès' });
  } catch (err) {
    console.error('Erreur deletePatient:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la suppression du patient' });
  }
}

// ==========================================
// 2. ADMISSIONS ET SORTIES DES PATIENTS
// ==========================================

// GET /api/admissions?status=&service_id=&q=
async function getAdmissions(req, res) {
  try {
    const { status, service_id, q } = req.query;

    let sql = `
      SELECT
        a.id,
        a.patient_id,
        p.full_name AS patient_name,
        p.phone AS patient_phone,
        a.bed_id,
        b.code AS bed_code,
        s.id AS service_id,
        s.name AS service_name,
        s.daily_rate,
        a.admission_date,
        a.discharge_date,
        a.reason,
        a.status,
        u1.full_name AS admitted_by_name,
        u2.full_name AS discharged_by_name,
        i.id AS invoice_id,
        i.total_amount,
        i.payment_status
      FROM admissions a
      INNER JOIN patients p ON p.id = a.patient_id
      INNER JOIN beds b ON b.id = a.bed_id
      INNER JOIN services s ON s.id = b.service_id
      INNER JOIN users u1 ON u1.id = a.admitted_by
      LEFT JOIN users u2 ON u2.id = a.discharged_by
      LEFT JOIN invoices i ON i.admission_id = a.id
      WHERE 1=1
    `;
    const params = [];

    if (status) {
      sql += ' AND a.status = ?';
      params.push(status);
    }

    if (service_id) {
      sql += ' AND s.id = ?';
      params.push(Number(service_id));
    }

    if (q && q.trim() !== '') {
      sql += ' AND (p.full_name LIKE ? OR b.code LIKE ? OR s.name LIKE ? OR a.reason LIKE ?)';
      const term = `%${q.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY a.admission_date DESC';

    const [admissions] = await db.query(sql, params);
    res.json({ admissions });
  } catch (err) {
    console.error('Erreur getAdmissions:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la récupération des admissions' });
  }
}

// POST /api/admissions — Admettre un patient et occuper le lit (transaction)
async function createAdmission(req, res) {
  const conn = await db.getConnection();
  try {
    const { patient_id, bed_id, reason, admission_date } = req.body;

    if (!patient_id || !bed_id || !reason || reason.trim() === '') {
      conn.release();
      return res.status(400).json({
        message: 'Le patient, le lit et le motif d’admission sont obligatoires',
      });
    }

    await conn.beginTransaction();

    // 1. Vérifier que le patient existe et n'est pas déjà hospitalisé
    const [patients] = await conn.query('SELECT id, full_name FROM patients WHERE id = ?', [patient_id]);
    if (patients.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ message: 'Patient introuvable' });
    }

    const [alreadyAdmitted] = await conn.query(
      "SELECT id FROM admissions WHERE patient_id = ? AND status = 'active'",
      [patient_id]
    );
    if (alreadyAdmitted.length > 0) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ message: 'Ce patient a déjà une hospitalisation en cours' });
    }

    // 2. Verrouiller le lit et vérifier qu'il est disponible
    const [beds] = await conn.query(
      'SELECT id, code, status FROM beds WHERE id = ? FOR UPDATE',
      [bed_id]
    );
    if (beds.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ message: 'Lit introuvable' });
    }
    if (beds[0].status !== 'available') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({
        message: `Le lit ${beds[0].code} n’est pas disponible (statut actuel : ${beds[0].status})`,
      });
    }

    // 3. Créer l'admission et passer le lit en "occupied"
    const admDate = admission_date ? new Date(admission_date) : new Date();
    const [result] = await conn.query(
      `INSERT INTO admissions (patient_id, bed_id, admitted_by, admission_date, reason, status)
       VALUES (?, ?, ?, ?, ?, 'active')`,
      [Number(patient_id), Number(bed_id), req.user.id, admDate, reason.trim()]
    );

    await conn.query("UPDATE beds SET status = 'occupied' WHERE id = ?", [Number(bed_id)]);

    await conn.commit();
    conn.release();

    res.status(201).json({
      message: `Admission enregistrée : ${patients[0].full_name} affecté au lit ${beds[0].code}`,
      admission_id: result.insertId,
    });
  } catch (err) {
    await conn.rollback();
    conn.release();
    console.error('Erreur createAdmission:', err);
    res.status(500).json({ message: 'Erreur serveur lors de l’admission du patient' });
  }
}

// POST /api/admissions/:id/discharge — Sortie du patient, libération du lit et génération de facture
async function dischargePatient(req, res) {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    const { discharge_date, extras_amount } = req.body || {};

    await conn.beginTransaction();

    // 1. Récupérer l'admission active et le tarif journalier du service
    const [rows] = await conn.query(
      `SELECT a.*, b.code AS bed_code, s.daily_rate
       FROM admissions a
       INNER JOIN beds b ON b.id = a.bed_id
       INNER JOIN services s ON s.id = b.service_id
       WHERE a.id = ? FOR UPDATE`,
      [id]
    );

    if (rows.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ message: 'Admission introuvable' });
    }

    const admission = rows[0];
    if (admission.status === 'discharged') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ message: 'Ce patient est déjà sorti' });
    }

    // 2. Calculer la durée du séjour (minimum 1 jour facturé)
    const start = new Date(admission.admission_date);
    const end = discharge_date ? new Date(discharge_date) : new Date();
    const diffMs = Math.max(0, end.getTime() - start.getTime());
    const daysCount = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

    const dailyRate = Number(admission.daily_rate) || 0;
    const extras = Number(extras_amount) || 0;
    const totalAmount = Number((daysCount * dailyRate + extras).toFixed(2));

    // 3. Clôturer l'admission et libérer le lit
    await conn.query(
      `UPDATE admissions
       SET status = 'discharged',
           discharge_date = ?,
           discharged_by = ?
       WHERE id = ?`,
      [end, req.user.id, id]
    );

    await conn.query("UPDATE beds SET status = 'available' WHERE id = ?", [admission.bed_id]);

    // 4. Créer automatiquement la facture du séjour
    const [invResult] = await conn.query(
      `INSERT INTO invoices (admission_id, days_count, daily_rate, extras_amount, total_amount, payment_status)
       VALUES (?, ?, ?, ?, ?, 'unpaid')`,
      [id, daysCount, dailyRate, extras, totalAmount]
    );

    await conn.commit();
    conn.release();

    res.json({
      message: `Sortie enregistrée, lit ${admission.bed_code} libéré et facture générée`,
      invoice: {
        id: invResult.insertId,
        admission_id: Number(id),
        days_count: daysCount,
        daily_rate: dailyRate,
        extras_amount: extras,
        total_amount: totalAmount,
        payment_status: 'unpaid',
      },
    });
  } catch (err) {
    await conn.rollback();
    conn.release();
    console.error('Erreur dischargePatient:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la sortie du patient' });
  }
}

// DELETE /api/admissions/:id — Supprimer une admission (admin) et libérer le lit si active
async function deleteAdmission(req, res) {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const [rows] = await conn.query('SELECT * FROM admissions WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ message: 'Admission introuvable' });
    }

    if (rows[0].status === 'active') {
      await conn.query("UPDATE beds SET status = 'available' WHERE id = ?", [rows[0].bed_id]);
    }

    await conn.query('DELETE FROM admissions WHERE id = ?', [id]);
    await conn.commit();
    conn.release();

    res.json({ message: 'Admission supprimée avec succès' });
  } catch (err) {
    await conn.rollback();
    conn.release();
    console.error('Erreur deleteAdmission:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la suppression de l’admission' });
  }
}

module.exports = {
  getPatients,
  createPatient,
  updatePatient,
  deletePatient,
  getAdmissions,
  createAdmission,
  dischargePatient,
  deleteAdmission,
};
