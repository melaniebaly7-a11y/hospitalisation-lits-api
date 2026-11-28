-- Création de la base de données
CREATE DATABASE IF NOT EXISTS hospitalisation_lits_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE hospitalisation_lits_db;

-- 1. Utilisateurs et rôles (admin, staff = médecin/infirmier, cashier = caissier/réception)
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'staff', 'cashier') NOT NULL DEFAULT 'staff',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Services hospitaliers (ex. Médecine interne, Chirurgie, Pédiatrie, Urgences)
CREATE TABLE IF NOT EXISTS services (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  daily_rate DECIMAL(10, 2) NOT NULL DEFAULT 25.00,
  alert_threshold INT NOT NULL DEFAULT 85, -- Seuil d'alerte d'occupation en %
  description TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Lits d'hospitalisation liés à un service
CREATE TABLE IF NOT EXISTS beds (
  id INT AUTO_INCREMENT PRIMARY KEY,
  service_id INT NOT NULL,
  code VARCHAR(40) NOT NULL UNIQUE,
  status ENUM('available', 'occupied', 'maintenance') NOT NULL DEFAULT 'available',
  notes VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_beds_service FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE,
  INDEX idx_beds_status (status)
);

-- 4. Dossiers patients
CREATE TABLE IF NOT EXISTS patients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) NULL,
  birth_date DATE NULL,
  gender ENUM('M', 'F', 'Autre') DEFAULT 'Autre',
  emergency_contact VARCHAR(150) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_patients_name (full_name)
);

-- 5. Admissions et sorties des patients
CREATE TABLE IF NOT EXISTS admissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  bed_id INT NOT NULL,
  admitted_by INT NOT NULL,
  discharged_by INT NULL,
  admission_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  discharge_date DATETIME NULL,
  reason VARCHAR(255) NOT NULL,
  status ENUM('active', 'discharged') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_adm_patient FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adm_bed FOREIGN KEY (bed_id) REFERENCES beds(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adm_admitted_by FOREIGN KEY (admitted_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adm_discharged_by FOREIGN KEY (discharged_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_admissions_status (status)
);

-- 6. Facturation du séjour (1 admission -> 1 facture)
CREATE TABLE IF NOT EXISTS invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  admission_id INT NOT NULL UNIQUE,
  days_count INT NOT NULL DEFAULT 1,
  daily_rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  extras_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  total_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  payment_status ENUM('unpaid', 'partial', 'paid') NOT NULL DEFAULT 'unpaid',
  paid_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  issued_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  CONSTRAINT fk_inv_admission FOREIGN KEY (admission_id) REFERENCES admissions(id) ON DELETE CASCADE
);

-- Données initiales de démonstration (services + lits + patients)
INSERT IGNORE INTO services (id, name, daily_rate, alert_threshold, description) VALUES
  (1, 'Médecine Interne', 30.00, 85, 'Prise en charge médicale générale et suivi'),
  (2, 'Chirurgie', 50.00, 80, 'Soins pré et post-opératoires'),
  (3, 'Pédiatrie', 25.00, 85, 'Hospitalisation enfants et nourrissons'),
  (4, 'Urgences', 40.00, 75, 'Observation courte et stabilisation');

INSERT IGNORE INTO beds (id, service_id, code, status, notes) VALUES
  (1, 1, 'MED-01', 'available', 'Fenêtre, prise oxygène'),
  (2, 1, 'MED-02', 'available', 'Standard'),
  (3, 1, 'MED-03', 'maintenance', 'Réparation matelas'),
  (4, 2, 'CHIR-01', 'available', 'Chambre privée'),
  (5, 2, 'CHIR-02', 'available', 'Standard'),
  (6, 3, 'PED-01', 'available', 'Lit enfant sécurisé'),
  (7, 4, 'URG-01', 'available', 'Box urgence 1');

INSERT IGNORE INTO patients (id, full_name, phone, birth_date, gender, emergency_contact) VALUES
  (1, 'Amina Mukendi', '+243 990 111 222', '1994-05-12', 'F', 'Jean Mukendi (+243 990 111 299)'),
  (2, 'David Kasereka', '+243 812 333 444', '1988-11-03', 'M', 'Claire Kasereka (+243 812 333 499)');
