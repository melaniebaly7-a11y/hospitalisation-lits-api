// Routes pour les services, les lits et les statistiques d'occupation
const express = require('express');
const router = express.Router();
const {
  getServices,
  createService,
  updateService,
  deleteService,
  getBeds,
  createBed,
  updateBed,
  deleteBed,
  getOccupancyStats,
} = require('../controllers/hospitalController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

router.use(verifyToken);

// Services
router.get('/services', getServices);
router.post('/services', authorizeRoles('admin'), createService);
router.put('/services/:id', authorizeRoles('admin'), updateService);
router.delete('/services/:id', authorizeRoles('admin'), deleteService);

// Lits (recherche & filtres via query params : ?service_id=&status=&q=)
router.get('/beds', getBeds);
router.post('/beds', authorizeRoles('admin', 'staff'), createBed);
router.put('/beds/:id', authorizeRoles('admin', 'staff'), updateBed);
router.delete('/beds/:id', authorizeRoles('admin'), deleteBed);

// Taux d'occupation global et par service
router.get('/stats/occupancy', getOccupancyStats);

module.exports = router;
