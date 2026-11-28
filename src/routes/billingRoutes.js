// Routes de facturation du séjour et de statistiques du tableau de bord
const express = require('express');
const router = express.Router();
const {
  getInvoices,
  getInvoiceById,
  payInvoice,
  getDashboardStats,
} = require('../controllers/billingController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

router.use(verifyToken);

// Facturation (consultation ouverte aux rôles authentifiés, paiement réservé à admin et cashier)
router.get('/invoices', getInvoices);
router.get('/invoices/:id', getInvoiceById);
router.patch('/invoices/:id/pay', authorizeRoles('admin', 'cashier'), payInvoice);

// Statistiques globales pour le tableau de bord
router.get('/stats/dashboard', getDashboardStats);

module.exports = router;
