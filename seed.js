// Script d'insertion des utilisateurs de test (admin, staff, cashier)
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./src/config/db');

async function seedUsers() {
  const users = [
    ['Admin Hopital', 'admin@hopital.cd', 'admin123', 'admin'],
    ['Infirmier Chef', 'staff@hopital.cd', 'staff123', 'staff'],
    ['Caissier Principal', 'cashier@hopital.cd', 'cashier123', 'cashier'],
  ];

  for (const [fullName, email, password, role] of users) {
    const hash = await bcrypt.hash(password, 10);
    await db.query(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         full_name = VALUES(full_name),
         password_hash = VALUES(password_hash),
         role = VALUES(role)`,
      [fullName, email, hash, role]
    );
  }

  console.log('Utilisateurs de test créés : admin, staff, cashier');
  await db.end();
}

seedUsers().catch((err) => {
  console.error('Erreur seed:', err);
  process.exit(1);
});
