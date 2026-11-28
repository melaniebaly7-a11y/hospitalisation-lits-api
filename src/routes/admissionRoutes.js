// Routes pour les patients, admissions et sorties
const express = require('express');
const router = express.Router();
const {
  getPatients,
  createPatient,
  updatePatient,
  deletePatient,
  getAdmissions,
  createAdmission,
  dischargePatient,
  deleteAdmission,
} = require('../controllers/admissionController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

router.use(verifyToken);

// Patients
router.get('/patients', getPatients);
router.post('/patients', authorizeRoles('admin', 'staff', 'cashier'), createPatient);
router.put('/patients/:id', authorizeRoles('admin', 'staff', 'cashier'), updatePatient);
router.delete('/patients/:id', authorizeRoles('admin'), deletePatient);

// Admissions et sorties
router.get('/admissions', getAdmissions);
router.post('/admissions', authorizeRoles('admin', 'staff'), createAdmission);
router.post('/admissions/:id/discharge', authorizeRoles('admin', 'staff'), dischargePatient);
router.delete('/admissions/:id', authorizeRoles('admin'), deleteAdmission);

module.exports = router;
