// Point d'entrée principal de l'API REST Express
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const db = require('./src/config/db');
const authRoutes = require('./src/routes/authRoutes');
const hospitalRoutes = require('./src/routes/hospitalRoutes');
const admissionRoutes = require('./src/routes/admissionRoutes');
const billingRoutes = require('./src/routes/billingRoutes');

const app = express();

app.use(cors());
app.use(express.json());

// Route de vérification rapide (santé API + MySQL)
app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', message: 'API et MySQL opérationnels' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// Routes principales
app.use('/api/auth', authRoutes);
app.use('/api', hospitalRoutes);
app.use('/api', admissionRoutes);
app.use('/api', billingRoutes);

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Serveur démarré sur http://localhost:${PORT}`);
});
