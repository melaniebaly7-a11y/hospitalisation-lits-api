// Middleware de vérification du jeton JWT et des rôles autorisés
const jwt = require('jsonwebtoken');

// Vérifie que la requête contient un jeton Bearer valide
function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Format: "Bearer <token>"

  if (!token) {
    return res.status(401).json({ message: 'Accès refusé : jeton manquant' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // Contient { id, email, role, full_name }
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Jeton invalide ou expiré' });
  }
}

// Vérifie que le rôle de l'utilisateur fait partie des rôles autorisés
function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: 'Accès interdit : privilèges insuffisants pour ce rôle',
      });
    }
    next();
  };
}

module.exports = { verifyToken, authorizeRoles };
