// Gestion de la connexion et du profil utilisateur
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

// POST /api/auth/login
async function login(req, res) {
  try {
    const { email, password } = req.body;

    // Validation des champs obligatoires
    if (!email || !password) {
      return res.status(400).json({ message: 'Email et mot de passe requis' });
    }

    // Recherche de l'utilisateur actif par email
    const [rows] = await db.query(
      'SELECT id, full_name, email, password_hash, role, is_active FROM users WHERE email = ? LIMIT 1',
      [email.trim().toLowerCase()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: 'Identifiants incorrects' });
    }

    const user = rows[0];

    if (!user.is_active) {
      return res.status(403).json({ message: 'Compte désactivé, contactez l’administrateur' });
    }

    // Comparaison sécurisée du mot de passe avec le hash en base
    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) {
      return res.status(401).json({ message: 'Identifiants incorrects' });
    }

    // Génération du jeton JWT valable 24 heures
    const token = jwt.sign(
      { id: user.id, full_name: user.full_name, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    return res.json({
      message: 'Connexion réussie',
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('Erreur login:', err);
    return res.status(500).json({ message: 'Erreur serveur lors de la connexion' });
  }
}

// GET /api/auth/me (route protégée)
async function me(req, res) {
  return res.json({ user: req.user });
}

module.exports = { login, me };
