// Contrôleur pour les services, les lits (CRUD, recherche, filtres) et le taux d'occupation
const db = require('../config/db');

// GET /api/services — Liste des services avec le résumé des lits et seuil d'alerte
async function getServices(req, res) {
  try {
    const [rows] = await db.query(`
      SELECT
        s.id,
        s.name,
        s.daily_rate,
        s.alert_threshold,
        s.description,
        COUNT(b.id) AS total_beds,
        SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS available_beds,
        SUM(CASE WHEN b.status = 'occupied' THEN 1 ELSE 0 END) AS occupied_beds,
        SUM(CASE WHEN b.status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_beds
      FROM services s
      LEFT JOIN beds b ON b.service_id = s.id
      GROUP BY s.id
      ORDER BY s.name ASC
    `);

    const data = rows.map((s) => {
      const total = Number(s.total_beds) || 0;
      const occupied = Number(s.occupied_beds) || 0;
      const threshold = Number(s.alert_threshold) || 85;
      const occupancyRate = total > 0 ? Number(((occupied / total) * 100).toFixed(1)) : 0;

      return {
        ...s,
        total_beds: total,
        available_beds: Number(s.available_beds) || 0,
        occupied_beds: occupied,
        maintenance_beds: Number(s.maintenance_beds) || 0,
        occupancy_rate: occupancyRate,
        alert_triggered: total > 0 && occupancyRate >= threshold,
      };
    });

    res.json({ services: data });
  } catch (err) {
    console.error('Erreur getServices:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la récupération des services' });
  }
}

// POST /api/services — Créer un service (admin)
async function createService(req, res) {
  try {
    const { name, daily_rate, alert_threshold, description } = req.body;
    if (!name || daily_rate === undefined) {
      return res.status(400).json({ message: 'Le nom et le tarif journalier sont requis' });
    }

    const [result] = await db.query(
      `INSERT INTO services (name, daily_rate, alert_threshold, description)
       VALUES (?, ?, ?, ?)`,
      [name.trim(), Number(daily_rate), Number(alert_threshold) || 85, description || null]
    );

    res.status(201).json({
      message: 'Service créé avec succès',
      service: {
        id: result.insertId,
        name: name.trim(),
        daily_rate: Number(daily_rate),
        alert_threshold: Number(alert_threshold) || 85,
        description: description || null,
      },
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Ce nom de service existe déjà' });
    }
    console.error('Erreur createService:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la création du service' });
  }
}

// PUT /api/services/:id — Modifier un service (admin)
async function updateService(req, res) {
  try {
    const { id } = req.params;
    const { name, daily_rate, alert_threshold, description } = req.body;

    const [existing] = await db.query('SELECT id FROM services WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Service introuvable' });
    }

    await db.query(
      `UPDATE services
       SET name = COALESCE(?, name),
           daily_rate = COALESCE(?, daily_rate),
           alert_threshold = COALESCE(?, alert_threshold),
           description = COALESCE(?, description)
       WHERE id = ?`,
      [
        name ? name.trim() : null,
        daily_rate !== undefined ? Number(daily_rate) : null,
        alert_threshold !== undefined ? Number(alert_threshold) : null,
        description !== undefined ? description : null,
        id,
      ]
    );

    res.json({ message: 'Service mis à jour avec succès' });
  } catch (err) {
    console.error('Erreur updateService:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la mise à jour du service' });
  }
}

// DELETE /api/services/:id — Supprimer un service (admin)
async function deleteService(req, res) {
  try {
    const { id } = req.params;
    const [result] = await db.query('DELETE FROM services WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Service introuvable' });
    }
    res.json({ message: 'Service supprimé avec succès' });
  } catch (err) {
    console.error('Erreur deleteService:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la suppression du service' });
  }
}

// GET /api/beds?service_id=&status=&q= — Liste filtrée et recherchée des lits
async function getBeds(req, res) {
  try {
    const { service_id, status, q } = req.query;

    let sql = `
      SELECT
        b.id,
        b.service_id,
        b.code,
        b.status,
        b.notes,
        s.name AS service_name,
        s.daily_rate
      FROM beds b
      INNER JOIN services s ON s.id = b.service_id
      WHERE 1=1
    `;
    const params = [];

    if (service_id) {
      sql += ' AND b.service_id = ?';
      params.push(Number(service_id));
    }

    if (status) {
      sql += ' AND b.status = ?';
      params.push(status);
    }

    if (q && q.trim() !== '') {
      sql += ' AND (b.code LIKE ? OR s.name LIKE ? OR b.notes LIKE ?)';
      const term = `%${q.trim()}%`;
      params.push(term, term, term);
    }

    sql += ' ORDER BY s.name ASC, b.code ASC';

    const [beds] = await db.query(sql, params);
    res.json({ beds });
  } catch (err) {
    console.error('Erreur getBeds:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la récupération des lits' });
  }
}

// POST /api/beds — Ajouter un lit (admin, staff)
async function createBed(req, res) {
  try {
    const { service_id, code, status, notes } = req.body;
    if (!service_id || !code) {
      return res.status(400).json({ message: 'Le service et le code du lit sont requis' });
    }

    const [services] = await db.query('SELECT id FROM services WHERE id = ?', [service_id]);
    if (services.length === 0) {
      return res.status(404).json({ message: 'Service introuvable' });
    }

    const bedStatus = ['available', 'occupied', 'maintenance'].includes(status) ? status : 'available';

    const [result] = await db.query(
      'INSERT INTO beds (service_id, code, status, notes) VALUES (?, ?, ?, ?)',
      [Number(service_id), code.trim().toUpperCase(), bedStatus, notes || null]
    );

    res.status(201).json({
      message: 'Lit ajouté avec succès',
      bed: {
        id: result.insertId,
        service_id: Number(service_id),
        code: code.trim().toUpperCase(),
        status: bedStatus,
        notes: notes || null,
      },
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Ce code de lit existe déjà' });
    }
    console.error('Erreur createBed:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la création du lit' });
  }
}

// PUT /api/beds/:id — Modifier un lit (admin, staff)
async function updateBed(req, res) {
  try {
    const { id } = req.params;
    const { service_id, code, status, notes } = req.body;

    const [beds] = await db.query('SELECT * FROM beds WHERE id = ?', [id]);
    if (beds.length === 0) {
      return res.status(404).json({ message: 'Lit introuvable' });
    }

    if (beds[0].status === 'occupied' && status && status !== 'occupied') {
      return res.status(400).json({
        message: 'Impossible de modifier le statut d’un lit occupé : effectuez d’abord la sortie du patient',
      });
    }

    await db.query(
      `UPDATE beds
       SET service_id = COALESCE(?, service_id),
           code = COALESCE(?, code),
           status = COALESCE(?, status),
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        service_id ? Number(service_id) : null,
        code ? code.trim().toUpperCase() : null,
        status || null,
        notes !== undefined ? notes : null,
        id,
      ]
    );

    res.json({ message: 'Lit mis à jour avec succès' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Ce code de lit est déjà utilisé' });
    }
    console.error('Erreur updateBed:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la mise à jour du lit' });
  }
}

// DELETE /api/beds/:id — Supprimer un lit (admin)
async function deleteBed(req, res) {
  try {
    const { id } = req.params;
    const [beds] = await db.query('SELECT status FROM beds WHERE id = ?', [id]);
    if (beds.length === 0) {
      return res.status(404).json({ message: 'Lit introuvable' });
    }
    if (beds[0].status === 'occupied') {
      return res.status(400).json({ message: 'Impossible de supprimer un lit actuellement occupé' });
    }

    await db.query('DELETE FROM beds WHERE id = ?', [id]);
    res.json({ message: 'Lit supprimé avec succès' });
  } catch (err) {
    console.error('Erreur deleteBed:', err);
    res.status(500).json({ message: 'Erreur serveur lors de la suppression du lit' });
  }
}

// GET /api/stats/occupancy — Calcul global et par service du taux d'occupation
async function getOccupancyStats(req, res) {
  try {
    const [globalRows] = await db.query(`
      SELECT
        COUNT(*) AS total_beds,
        SUM(CASE WHEN status = 'occupied' THEN 1 ELSE 0 END) AS occupied_beds,
        SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available_beds,
        SUM(CASE WHEN status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_beds
      FROM beds
    `);

    const g = globalRows[0];
    const totalBeds = Number(g.total_beds) || 0;
    const occupiedBeds = Number(g.occupied_beds) || 0;
    const availableBeds = Number(g.available_beds) || 0;
    const maintenanceBeds = Number(g.maintenance_beds) || 0;
    const globalOccupancyRate =
      totalBeds > 0 ? Number(((occupiedBeds / totalBeds) * 100).toFixed(1)) : 0;

    const [serviceRows] = await db.query(`
      SELECT
        s.id,
        s.name,
        s.alert_threshold,
        COUNT(b.id) AS total_beds,
        SUM(CASE WHEN b.status = 'occupied' THEN 1 ELSE 0 END) AS occupied_beds,
        SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS available_beds,
        SUM(CASE WHEN b.status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_beds
      FROM services s
      LEFT JOIN beds b ON b.service_id = s.id
      GROUP BY s.id
      ORDER BY s.name ASC
    `);

    const byService = serviceRows.map((s) => {
      const total = Number(s.total_beds) || 0;
      const occupied = Number(s.occupied_beds) || 0;
      const threshold = Number(s.alert_threshold) || 85;
      const rate = total > 0 ? Number(((occupied / total) * 100).toFixed(1)) : 0;

      return {
        service_id: s.id,
        service_name: s.name,
        total_beds: total,
        occupied_beds: occupied,
        available_beds: Number(s.available_beds) || 0,
        maintenance_beds: Number(s.maintenance_beds) || 0,
        occupancy_rate: rate,
        alert_threshold: threshold,
        alert_triggered: total > 0 && rate >= threshold,
      };
    });

    res.json({
      global: {
        total_beds: totalBeds,
        occupied_beds: occupiedBeds,
        available_beds: availableBeds,
        maintenance_beds: maintenanceBeds,
        occupancy_rate: globalOccupancyRate,
      },
      by_service: byService,
    });
  } catch (err) {
    console.error('Erreur getOccupancyStats:', err);
    res.status(500).json({ message: 'Erreur serveur lors du calcul du taux d’occupation' });
  }
}

module.exports = {
  getServices,
  createService,
  updateService,
  deleteService,
  getBeds,
  createBed,
  updateBed,
  deleteBed,
  getOccupancyStats,
};
