const pool = require('./db');

async function runEssentialMigrations() {
    const client = await pool.connect();
    try {
        console.log("🚀 Running essential database migrations...");
        await client.query('BEGIN');

        // 1. Academic Terms Migration
        console.log("   → Checking academic_terms columns...");
        await client.query(`
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='academic_terms' AND column_name='has_summer_work') THEN
                    ALTER TABLE academic_terms ADD COLUMN has_summer_work BOOLEAN DEFAULT FALSE;
                END IF;

                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='academic_terms' AND column_name='has_winter_work') THEN
                    ALTER TABLE academic_terms ADD COLUMN has_winter_work BOOLEAN DEFAULT FALSE;
                END IF;
            END $$;
        `);

        // 2. Fee Plans Migration
        console.log("   → Checking fee_plans columns...");
        await client.query(`
            ALTER TABLE fee_plans ADD COLUMN IF NOT EXISTS applies_to_all BOOLEAN DEFAULT FALSE;
        `);

        // 3. Print Tracking & Multi-Month Migration
        console.log("   → Checking monthly_fee_slips columns...");
        await client.query(`
            ALTER TABLE monthly_fee_slips 
            ADD COLUMN IF NOT EXISTS issue_date DATE,
            ADD COLUMN IF NOT EXISTS is_family_slip BOOLEAN DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS has_multi_months BOOLEAN DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS months_list INTEGER[],
            ADD COLUMN IF NOT EXISTS is_printed BOOLEAN DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS printed_at TIMESTAMP,
            ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;

            UPDATE monthly_fee_slips SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id ASC LIMIT 1) WHERE academic_year_id IS NULL;
            CREATE INDEX IF NOT EXISTS idx_mfs_academic_year ON monthly_fee_slips(academic_year_id);
        `);

        // 4. School Settings logo_url Migration (allow storing Base64 image data in DB)
        console.log("   → Checking school_settings logo_url column type...");
        await client.query(`
            ALTER TABLE school_settings ALTER COLUMN logo_url TYPE TEXT;
        `);

        // 4.1 Admission Fee Ledger discount & discount_amount columns migration
        console.log("   → Checking admission_fee_ledger columns...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS admission_fee_ledger (
                ledger_id SERIAL PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
                total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                discount NUMERIC(10,2) DEFAULT 0,
                discount_amount NUMERIC(10,2) DEFAULT 0,
                status VARCHAR(20) NOT NULL DEFAULT 'unpaid',
                admission_date DATE,
                notes TEXT,
                academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT NOW(),
                UNIQUE(student_id)
            );

            ALTER TABLE admission_fee_ledger 
            ADD COLUMN IF NOT EXISTS discount NUMERIC(10,2) DEFAULT 0,
            ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10,2) DEFAULT 0,
            ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS annual_total NUMERIC(10,2) DEFAULT 0,
            ADD COLUMN IF NOT EXISTS annual_paid NUMERIC(10,2) DEFAULT 0,
            ADD COLUMN IF NOT EXISTS annual_discount NUMERIC(10,2) DEFAULT 0,
            ADD COLUMN IF NOT EXISTS annual_status VARCHAR(20) DEFAULT 'paid',
            ADD COLUMN IF NOT EXISTS annual_billed_slip_id INTEGER REFERENCES monthly_fee_slips(slip_id) ON DELETE SET NULL;

            UPDATE admission_fee_ledger SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id ASC LIMIT 1) WHERE academic_year_id IS NULL;
            CREATE INDEX IF NOT EXISTS idx_afl_academic_year ON admission_fee_ledger(academic_year_id);
            CREATE INDEX IF NOT EXISTS idx_afl_annual_status ON admission_fee_ledger(annual_status);
            CREATE INDEX IF NOT EXISTS idx_afl_annual_slip ON admission_fee_ledger(annual_billed_slip_id);

            ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            ALTER TABLE family_opb_payments ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            ALTER TABLE admission_fee_payments
            ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS annual_amount_paid NUMERIC(10,2) DEFAULT 0,
            ADD COLUMN IF NOT EXISTS annual_discount_amount NUMERIC(10,2) DEFAULT 0;
            ALTER TABLE students ADD COLUMN IF NOT EXISTS annual_fee NUMERIC(10,2) DEFAULT 0;
            
            UPDATE fee_payments SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id ASC LIMIT 1) WHERE academic_year_id IS NULL;
            UPDATE family_opb_payments SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id ASC LIMIT 1) WHERE academic_year_id IS NULL;
            UPDATE admission_fee_payments SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id ASC LIMIT 1) WHERE academic_year_id IS NULL;
        `);

        // 4.2 Expense tables updated_at, attachment & approved_by column migration
        console.log("   → Checking expense_categories and expenses columns...");
        await client.query(`
            ALTER TABLE expense_categories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
            ALTER TABLE expenses 
                ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                ADD COLUMN IF NOT EXISTS attachment VARCHAR(255),
                ADD COLUMN IF NOT EXISTS approved_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                ADD COLUMN IF NOT EXISTS receipt_url TEXT,
                ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            
            UPDATE expenses SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;
        `).catch(() => { /* Tables may not exist yet on fresh install, seeder will create them */ });

        console.log("   → Checking income_heads and incomes tables...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS income_heads (
                head_id SERIAL PRIMARY KEY,
                head_name VARCHAR(100) UNIQUE NOT NULL,
                description TEXT,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS incomes (
                income_id SERIAL PRIMARY KEY,
                head_id INTEGER REFERENCES income_heads(head_id) ON DELETE SET NULL,
                income_title VARCHAR(200) NOT NULL,
                amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
                income_date DATE DEFAULT CURRENT_DATE,
                payment_method VARCHAR(50) DEFAULT 'Cash',
                reference_no VARCHAR(100),
                received_from VARCHAR(150),
                status VARCHAR(20) DEFAULT 'received',
                description TEXT,
                receipt_url TEXT,
                created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL
            );
            CREATE INDEX IF NOT EXISTS idx_incomes_date ON incomes(income_date);
            CREATE INDEX IF NOT EXISTS idx_incomes_head ON incomes(head_id);

            INSERT INTO income_heads (head_name, description) VALUES
                ('Tuition / Fee Collection', 'Fee receipts not already tracked in fee module'),
                ('Donations', 'Voluntary donations and contributions'),
                ('Grants', 'Government or private grants'),
                ('Canteen / Shop', 'Canteen, uniform shop and miscellaneous sales'),
                ('Transport Charges', 'Transport income other than fee slips'),
                ('Admission Income', 'Admission related receipts'),
                ('Miscellaneous', 'Other institutional income')
            ON CONFLICT (head_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'income', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions WHERE module_name = 'expenses'
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'income.heads', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions WHERE module_name IN ('expenses.categories', 'expenses')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'income.list', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions WHERE module_name IN ('expenses.list', 'expenses')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'income.add', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions WHERE module_name IN ('expenses.add', 'expenses')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'income.edit', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions WHERE module_name IN ('expenses.edit', 'expenses')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'reports.income', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions WHERE module_name IN ('reports.expenses', 'reports')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;
        `).catch((err) => { console.error('   ⚠️ Income tables migration skipped:', err.message); });

        // 4.3 Student roles and user role assignment cleanup migration
        console.log("   → Checking Student roles and user role assignments...");
        await client.query(`
            UPDATE app_roles 
            SET dashboard_access = 'student', role_level = 10 
            WHERE LOWER(role_name) = 'student' OR LOWER(role_name) LIKE '%student%';

            UPDATE app_users 
            SET role_id = (SELECT id FROM app_roles WHERE LOWER(role_name) = 'student' LIMIT 1)
            WHERE (LOWER(username) LIKE 'stu-%' OR LOWER(username) LIKE 'fam-%')
              AND (SELECT id FROM app_roles WHERE LOWER(role_name) = 'student' LIMIT 1) IS NOT NULL;
        `).catch(() => { });

        // 4.4 Fee Heads Arrears & Line Items Migration
        console.log("   → Checking fee_heads and slip_line_items columns...");
        await client.query(`
            ALTER TABLE fee_heads ADD COLUMN IF NOT EXISTS track_arrears BOOLEAN NOT NULL DEFAULT TRUE;
            UPDATE fee_heads 
            SET track_arrears = FALSE 
            WHERE head_type = 'prev_balance' 
               OR LOWER(head_name) LIKE '%tuition%' 
               OR LOWER(head_name) LIKE '%family%';

            ALTER TABLE slip_line_items 
                ADD COLUMN IF NOT EXISTS is_carried_forward BOOLEAN NOT NULL DEFAULT FALSE,
                ADD COLUMN IF NOT EXISTS arrears_head_id INTEGER REFERENCES fee_heads(head_id) ON DELETE SET NULL,
                ADD COLUMN IF NOT EXISTS source_slip_id INTEGER REFERENCES monthly_fee_slips(slip_id) ON DELETE SET NULL,
                ADD COLUMN IF NOT EXISTS is_waived BOOLEAN NOT NULL DEFAULT FALSE,
                ADD COLUMN IF NOT EXISTS waived_at TIMESTAMP;

            CREATE INDEX IF NOT EXISTS idx_sli_arrears ON slip_line_items(arrears_head_id, is_carried_forward);

            ALTER TABLE fee_plan_heads ADD COLUMN IF NOT EXISTS fine_after_day INTEGER DEFAULT NULL;

            CREATE TABLE IF NOT EXISTS user_webauthn_credentials (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
                credential_id TEXT UNIQUE NOT NULL,
                public_key TEXT NOT NULL,
                counter BIGINT DEFAULT 0,
                credential_type VARCHAR(50) DEFAULT 'fingerprint',
                device_name TEXT,
                transports TEXT[],
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_webauthn_user ON user_webauthn_credentials(user_id);
            CREATE INDEX IF NOT EXISTS idx_webauthn_cred ON user_webauthn_credentials(credential_id);

            CREATE TABLE IF NOT EXISTS webauthn_challenges (
                challenge_id TEXT PRIMARY KEY,
                user_id INTEGER,
                challenge TEXT NOT NULL,
                type VARCHAR(30) NOT NULL,
                expires_at TIMESTAMP NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_webauthn_ch_exp ON webauthn_challenges(expires_at);
        `).catch((err) => { console.error("Error migrating fee_heads/slip_line_items/webauthn:", err.message); });



        // 5. Student Academic Records (Promotion History Table)
        console.log("   → Checking student_academic_records table...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS student_academic_records (
                id SERIAL PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
                academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
                class_id INTEGER NOT NULL REFERENCES classes(class_id) ON DELETE CASCADE,
                section_id INTEGER NOT NULL REFERENCES sections(section_id) ON DELETE CASCADE,
                roll_no VARCHAR(50),
                total_marks NUMERIC(10,2) DEFAULT 0,
                obtained_marks NUMERIC(10,2) DEFAULT 0,
                percentage NUMERIC(5,2) DEFAULT 0,
                grade VARCHAR(10),
                rank_in_class INTEGER,
                status VARCHAR(20) DEFAULT 'active',
                promotion_target_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
                promotion_target_class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
                promoted_to_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
                promoted_to_class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
                promoted_on DATE,
                promoted_at TIMESTAMP,
                promoted_by_user_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                attendance_percentage NUMERIC(5,2),
                remarks TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(student_id, academic_year_id)
            );

            ALTER TABLE student_academic_records 
            ADD COLUMN IF NOT EXISTS promotion_target_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS promotion_target_class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS promoted_at TIMESTAMP,
            ADD COLUMN IF NOT EXISTS promoted_by_user_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL;
        `);

        // 5. IMPORTANT: We do NOT use father_name to infer relation_type.
        //    Father name matching is unreliable in Pakistani naming conventions where
        //    cousins often share the same grandfather's name as their father name.
        //
        //    The student_siblings table is the ONLY source of truth for relation_type.
        //    Relationships are explicitly set when:
        //      a) A student is created with siblings (explicit relation_type)
        //      b) Families are manually linked via /families/manual-link
        //      c) Families are merged via /families/merge
        //
        //    Students in the same family with NO entry in student_siblings will have
        //    relation_type = NULL which the frontend shows as "Family Member".
        //    These should be manually linked via the family management UI.

        // 5. REPAIR: Fix any student_siblings rows incorrectly marked 'blood'
        //    where the two students have DIFFERENT father names.
        //    Blood siblings MUST share the same father different father = cousin or unrelated.
        //    This repair corrects data corrupted by a previous migration that used DO UPDATE.
        //    It is safe to run repeatedly (idempotent).
        console.log("   → Repairing incorrectly marked blood siblings...");
        const repairResult = await client.query(`
            UPDATE student_siblings ss
            SET relation_type = 'cousin'
            FROM students a, students b
            WHERE ss.student_id = a.student_id
              AND ss.sibling_id = b.student_id
              AND ss.relation_type = 'blood'
              AND COALESCE(REPLACE(LOWER(TRIM(a.father_name)), ' ', ''), '') != ''
              AND COALESCE(REPLACE(LOWER(TRIM(b.father_name)), ' ', ''), '') != ''
              AND COALESCE(REPLACE(LOWER(TRIM(a.father_name)), ' ', ''), '') 
                  != COALESCE(REPLACE(LOWER(TRIM(b.father_name)), ' ', ''), '')
        `);
        console.log(`   ✓ Repaired ${repairResult.rowCount} incorrectly marked blood sibling rows.`);

        // 6. Role Dashboard Access Migration
        console.log("   → Checking app_roles dashboard_access column...");
        await client.query(`
            ALTER TABLE app_roles ADD COLUMN IF NOT EXISTS dashboard_access VARCHAR(50) DEFAULT 'admin';

            -- Unconditionally update system roles to correct default dashboards
            UPDATE app_roles 
            SET dashboard_access = 'teacher' 
            WHERE LOWER(role_name) LIKE '%teacher%' 
               OR LOWER(role_name) LIKE '%assistant%' 
               OR (role_level >= 50 AND role_level < 90 AND LOWER(role_name) NOT LIKE '%admin%' AND LOWER(role_name) NOT LIKE '%principal%' AND LOWER(role_name) NOT LIKE '%coordinator%');

            UPDATE app_roles 
            SET dashboard_access = 'accountant' 
            WHERE LOWER(role_name) LIKE '%accountant%' 
               OR (role_level >= 20 AND role_level < 50 AND LOWER(role_name) NOT LIKE '%teacher%' AND LOWER(role_name) NOT LIKE '%assistant%');

            UPDATE app_roles 
            SET dashboard_access = 'student' 
            WHERE LOWER(role_name) LIKE '%student%' 
               OR (role_level < 20 AND LOWER(role_name) NOT LIKE '%accountant%');

            UPDATE app_roles 
            SET dashboard_access = 'admin' 
            WHERE LOWER(role_name) LIKE '%admin%' 
               OR LOWER(role_name) LIKE '%principal%' 
               OR LOWER(role_name) LIKE '%coordinator%' 
               OR role_level >= 90;
        `);

        // 7. Exam Marks & Test Papers Approval Workflow Migration
        console.log("   → Checking exam_marks & test_papers approval columns and exam_sheet_approvals table...");
        await client.query(`
            ALTER TABLE exam_marks ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'pending';
            
            ALTER TABLE test_papers 
            ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'pending',
            ADD COLUMN IF NOT EXISTS approved_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS published_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;

            CREATE TABLE IF NOT EXISTS exam_sheet_approvals (
                id SERIAL PRIMARY KEY,
                sheet_type VARCHAR(20) NOT NULL CHECK (sheet_type IN ('term_exam', 'class_test')),
                term_id INTEGER REFERENCES academic_terms(id) ON DELETE CASCADE,
                class_id INTEGER NOT NULL REFERENCES classes(class_id) ON DELETE CASCADE,
                section_id INTEGER NOT NULL REFERENCES sections(section_id) ON DELETE CASCADE,
                subject_id INTEGER REFERENCES subjects(subject_id) ON DELETE CASCADE,
                test_id INTEGER REFERENCES test_papers(test_id) ON DELETE CASCADE,
                status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'published')),
                submitted_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                approved_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                approved_at TIMESTAMP,
                published_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                published_at TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            ALTER TABLE exam_sheet_approvals ALTER COLUMN subject_id DROP NOT NULL;

            CREATE UNIQUE INDEX IF NOT EXISTS idx_uniq_sheet_term_exam ON exam_sheet_approvals (sheet_type, term_id, class_id, section_id, subject_id) WHERE sheet_type = 'term_exam';
            CREATE UNIQUE INDEX IF NOT EXISTS idx_uniq_sheet_class_test ON exam_sheet_approvals (test_id) WHERE sheet_type = 'class_test';

            -- Legacy data backfill (keep existing marks published & link active academic year)
            UPDATE exam_marks SET status = 'published' WHERE status IS NULL;
            UPDATE test_papers SET status = 'published' WHERE status IS NULL;
            UPDATE test_papers SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;

            -- Fees & Exam Collections Academic Year Migration
            ALTER TABLE exam_fee_collections ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            ALTER TABLE exam_fee_collections ADD COLUMN IF NOT EXISTS collection_source VARCHAR(20) DEFAULT 'Class';
            ALTER TABLE exam_fee_collections ADD COLUMN IF NOT EXISTS month INTEGER;
            ALTER TABLE exam_fee_collections ADD COLUMN IF NOT EXISTS year INTEGER;
            ALTER TABLE exam_fee_collections ADD COLUMN IF NOT EXISTS fee_slip_id INTEGER REFERENCES monthly_fee_slips(slip_id) ON DELETE SET NULL;
            CREATE INDEX IF NOT EXISTS idx_efc_academic_year ON exam_fee_collections(academic_year_id);
            CREATE INDEX IF NOT EXISTS idx_efc_student_month_year ON exam_fee_collections(student_id, month, year);
            CREATE INDEX IF NOT EXISTS idx_efc_source ON exam_fee_collections(collection_source);
            UPDATE exam_fee_collections SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;

            ALTER TABLE monthly_fee_slips ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            ALTER TABLE monthly_fee_slips ADD COLUMN IF NOT EXISTS class_exam_deducted NUMERIC(10,2) DEFAULT 0;
            ALTER TABLE slip_line_items ADD COLUMN IF NOT EXISTS class_exam_deducted NUMERIC(10,2) DEFAULT 0;
            CREATE INDEX IF NOT EXISTS idx_mfs_academic_year ON monthly_fee_slips(academic_year_id);
            UPDATE monthly_fee_slips SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;

            ALTER TABLE admission_fee_ledger ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            CREATE INDEX IF NOT EXISTS idx_afl_academic_year ON admission_fee_ledger(academic_year_id);
            UPDATE admission_fee_ledger SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;

            ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            ALTER TABLE family_opb_payments ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            ALTER TABLE admission_fee_payments ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
        `);

        // 8. User Sessions & Login Security Migration
        console.log("   → Checking user_sessions & security columns...");
        await client.query(`
            ALTER TABLE app_users 
            ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER DEFAULT 0,
            ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP;

            CREATE TABLE IF NOT EXISTS user_sessions (
                session_id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
                session_token TEXT UNIQUE NOT NULL,
                ip_address VARCHAR(45),
                user_agent TEXT,
                remember_me BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_activity TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                expires_at TIMESTAMP NOT NULL,
                is_revoked BOOLEAN DEFAULT FALSE
            );
            CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
            CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(session_token);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_role_permissions_role_module ON role_permissions(role_id, module_name);

            CREATE TABLE IF NOT EXISTS notifications (
                id SERIAL PRIMARY KEY,
                user_id INT NULL,
                family_id VARCHAR(50) NULL,
                student_id INT NULL,
                role VARCHAR(50) NULL,
                required_permission VARCHAR(100) NULL,
                type VARCHAR(50) NOT NULL,
                title VARCHAR(255) NOT NULL,
                message TEXT NOT NULL,
                link VARCHAR(255) NULL,
                is_read BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE notifications ADD COLUMN IF NOT EXISTS required_permission VARCHAR(100);
            CREATE INDEX IF NOT EXISTS idx_notifications_family ON notifications(family_id);
            CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
            CREATE INDEX IF NOT EXISTS idx_notifications_role ON notifications(role);
            CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(is_read);
            CREATE INDEX IF NOT EXISTS idx_notifications_required_perm ON notifications(required_permission);
            CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_notifications_family_unread ON notifications(family_id, is_read, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_notifications_student_unread ON notifications(student_id, is_read, created_at DESC);
        `);

        // 9. Attendance Settings, Holidays & Coordinator Assignments Migration
        console.log("   → Checking attendance_settings, holidays & coordinator assignments...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS attendance_settings (
                id SERIAL PRIMARY KEY,
                staff_in_time TIME DEFAULT '08:00',
                staff_out_time TIME DEFAULT '14:00',
                staff_grace_minutes INTEGER DEFAULT 15,
                staff_biometric_mode VARCHAR(50) DEFAULT 'both',
                staff_auto_absent_enabled BOOLEAN DEFAULT TRUE,
                staff_notify_in_out BOOLEAN DEFAULT TRUE,
                staff_notify_holidays BOOLEAN DEFAULT TRUE,
                student_notify_parents BOOLEAN DEFAULT TRUE,
                student_notify_holidays BOOLEAN DEFAULT TRUE,
                student_auto_absent_enabled BOOLEAN DEFAULT TRUE,
                family_notify_each_child BOOLEAN DEFAULT TRUE,
                consecutive_absent_alert_days INTEGER DEFAULT 3,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            INSERT INTO attendance_settings (id, staff_in_time, staff_out_time, staff_grace_minutes, staff_biometric_mode)
            VALUES (1, '08:00', '14:00', 15, 'both')
            ON CONFLICT (id) DO NOTHING;

            CREATE TABLE IF NOT EXISTS attendance_holidays (
                id SERIAL PRIMARY KEY,
                title VARCHAR(150) NOT NULL,
                holiday_type VARCHAR(50) DEFAULT 'staff_and_students',
                start_date DATE NOT NULL,
                end_date DATE NOT NULL,
                is_recurring_weekly BOOLEAN DEFAULT FALSE,
                recurring_day_of_week INTEGER DEFAULT 0,
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_att_holidays_dates ON attendance_holidays(start_date, end_date);

            CREATE TABLE IF NOT EXISTS attendance_coordinator_assignments (
                id SERIAL PRIMARY KEY,
                employee_id INTEGER NOT NULL REFERENCES employees(employee_id) ON DELETE CASCADE,
                class_id INTEGER NOT NULL REFERENCES classes(class_id) ON DELETE CASCADE,
                section_id INTEGER NOT NULL REFERENCES sections(section_id) ON DELETE CASCADE,
                assigned_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(employee_id, class_id, section_id)
            );
            CREATE INDEX IF NOT EXISTS idx_att_coord_emp ON attendance_coordinator_assignments(employee_id);
            CREATE INDEX IF NOT EXISTS idx_att_coord_class_sec ON attendance_coordinator_assignments(class_id, section_id);

            -- Ensure permission 'attendance.settings' exists for super admins and admins
            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'attendance.settings', TRUE, TRUE, TRUE
            FROM app_roles
            WHERE role_level >= 80 OR LOWER(role_name) LIKE '%admin%' OR LOWER(role_name) LIKE '%principal%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            -- 10. Staff Attendance Enhanced Biometrics & In/Out Columns & Academic Year Migration
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS in_verified BOOLEAN DEFAULT FALSE;
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS out_verified BOOLEAN DEFAULT FALSE;
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS in_verification_mode VARCHAR(50);
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS out_verification_mode VARCHAR(50);
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS is_in_late BOOLEAN DEFAULT FALSE;
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS is_out_early BOOLEAN DEFAULT FALSE;
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS in_marked_by INTEGER REFERENCES app_users(id);
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS out_marked_by INTEGER REFERENCES app_users(id);
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
            ALTER TABLE staff_attendance ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            CREATE INDEX IF NOT EXISTS idx_staff_att_academic_year ON staff_attendance(academic_year_id);
            UPDATE staff_attendance SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;

            ALTER TABLE student_attendance ADD COLUMN IF NOT EXISTS academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;
            CREATE INDEX IF NOT EXISTS idx_student_att_academic_year ON student_attendance(academic_year_id);
            UPDATE student_attendance SET academic_year_id = (SELECT id FROM academic_years WHERE is_active = TRUE ORDER BY id DESC LIMIT 1) WHERE academic_year_id IS NULL;

            ALTER TABLE attendance_settings
                ADD COLUMN IF NOT EXISTS qr_auto_attendance BOOLEAN DEFAULT TRUE,
                ADD COLUMN IF NOT EXISTS qr_allow_gun BOOLEAN DEFAULT TRUE,
                ADD COLUMN IF NOT EXISTS qr_allow_camera BOOLEAN DEFAULT TRUE,
                ADD COLUMN IF NOT EXISTS qr_camera_facing VARCHAR(20) DEFAULT 'environment';

            ALTER TABLE student_attendance
                ADD COLUMN IF NOT EXISTS mark_source VARCHAR(20) DEFAULT 'manual',
                ADD COLUMN IF NOT EXISTS scanner_type VARCHAR(20),
                ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7),
                ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7),
                ADD COLUMN IF NOT EXISTS location_accuracy NUMERIC(10,2),
                ADD COLUMN IF NOT EXISTS location_label TEXT,
                ADD COLUMN IF NOT EXISTS marked_at TIMESTAMP;

            ALTER TABLE staff_attendance
                ADD COLUMN IF NOT EXISTS mark_source VARCHAR(20) DEFAULT 'manual',
                ADD COLUMN IF NOT EXISTS scanner_type VARCHAR(20),
                ADD COLUMN IF NOT EXISTS in_latitude NUMERIC(10,7),
                ADD COLUMN IF NOT EXISTS in_longitude NUMERIC(10,7),
                ADD COLUMN IF NOT EXISTS in_location_label TEXT,
                ADD COLUMN IF NOT EXISTS out_latitude NUMERIC(10,7),
                ADD COLUMN IF NOT EXISTS out_longitude NUMERIC(10,7),
                ADD COLUMN IF NOT EXISTS out_location_label TEXT;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'attendance.scan', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions
            WHERE module_name IN ('attendance.students', 'attendance.staff', 'attendance')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;
        `);

        // 11. Family Fee & Sibling Monthly Fee Auto-Sync Migration
        console.log("   → Checking and synchronizing family members monthly fees...");
        await client.query(`
            UPDATE students s
            SET monthly_fee = f.family_fee
            FROM families f
            WHERE s.family_id = f.family_id
              AND (s.monthly_fee IS NULL OR s.monthly_fee <= 0)
              AND f.family_fee > 0;
        `);

        // 12. Advance Fee Management Migration
        console.log("   → Checking advance fee management columns...");
        await client.query(`
            ALTER TABLE families ADD COLUMN IF NOT EXISTS advance_balance NUMERIC(10,2) DEFAULT 0;
            ALTER TABLE students ADD COLUMN IF NOT EXISTS advance_balance NUMERIC(10,2) DEFAULT 0;
            ALTER TABLE monthly_fee_slips ADD COLUMN IF NOT EXISTS advance_adjusted NUMERIC(10,2) DEFAULT 0;
            ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS advance_surplus NUMERIC(10,2) DEFAULT 0;
        `);

        // 13. Student Reactivation & Mid-Month Billing Support
        console.log("   → Checking reactivation & deferred family adjustment tables/columns...");
        await client.query(`
            ALTER TABLE monthly_fee_slips ADD COLUMN IF NOT EXISTS generation_source VARCHAR(50) DEFAULT 'batch';
            ALTER TABLE monthly_fee_slips ADD COLUMN IF NOT EXISTS notes TEXT;

            CREATE TABLE IF NOT EXISTS pending_family_adjustments (
                adjustment_id SERIAL PRIMARY KEY,
                family_id VARCHAR(50),
                student_id INTEGER REFERENCES students(student_id) ON DELETE CASCADE,
                academic_year_id INTEGER REFERENCES academic_years(id),
                target_month INTEGER,
                target_year INTEGER,
                head_id INTEGER REFERENCES fee_heads(head_id),
                head_name VARCHAR(255) NOT NULL,
                amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
                reason TEXT,
                source_slip_id INTEGER,
                status VARCHAR(30) DEFAULT 'pending',
                applied_slip_id INTEGER,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                applied_at TIMESTAMP,
                is_carried_forward BOOLEAN NOT NULL DEFAULT FALSE
            );

            ALTER TABLE pending_family_adjustments
                ADD COLUMN IF NOT EXISTS is_carried_forward BOOLEAN NOT NULL DEFAULT FALSE;

            CREATE INDEX IF NOT EXISTS idx_pending_fam_adj_lookup
            ON pending_family_adjustments (status, family_id, student_id);

            -- Employee Attendance Recording Toggle (preserve historical records, exclude from future lists when disabled)
            ALTER TABLE employees
                ADD COLUMN IF NOT EXISTS record_attendance BOOLEAN NOT NULL DEFAULT TRUE;
            ALTER TABLE employees
                ADD COLUMN IF NOT EXISTS attendance_disabled_at DATE;

            -- Ensure slips with prior advance adjusted and remaining balance > 0 are marked 'partial' instead of 'unpaid'
            UPDATE monthly_fee_slips
            SET status = 'partial'
            WHERE COALESCE(advance_adjusted, 0) > 0
              AND total_amount > COALESCE(paid_amount, 0)
              AND LOWER(COALESCE(status, 'unpaid')) = 'unpaid';

            -- Ensure default 'Attendance Boy' role exists with 'attendance' dashboard
            INSERT INTO app_roles (role_name, description, role_level, is_system_default, is_custom, dashboard_access)
            VALUES ('Attendance Boy', 'Attendance Boy Role Student & Staff daily attendance marking', 45, TRUE, FALSE, 'attendance')
            ON CONFLICT (role_name) DO UPDATE
                SET is_system_default = TRUE,
                    is_custom = FALSE,
                    dashboard_access = COALESCE(NULLIF(app_roles.dashboard_access, ''), 'attendance');
        `);

        // Seed default Attendance Boy permissions (only if empty) & default Attendance user (non-employee)
        const attRoleRes = await client.query("SELECT id FROM app_roles WHERE role_name = 'Attendance Boy' LIMIT 1");
        if (attRoleRes.rows.length > 0) {
            const attRoleId = attRoleRes.rows[0].id;
            const permCountRes = await client.query("SELECT COUNT(*)::int AS cnt FROM role_permissions WHERE role_id = $1", [attRoleId]);
            if ((permCountRes.rows[0]?.cnt || 0) === 0) {
                await client.query(`
                    INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
                    VALUES
                        ($1, 'dashboard', TRUE, FALSE, FALSE),
                        ($1, 'attendance.students', TRUE, TRUE, FALSE),
                        ($1, 'attendance.staff', TRUE, TRUE, FALSE),
                        ($1, 'attendance.scan', TRUE, TRUE, FALSE)
                    ON CONFLICT (role_id, module_name) DO NOTHING
                `, [attRoleId]);
            }

            const attUserRes = await client.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER('Attendance') LIMIT 1");
            if (attUserRes.rows.length === 0) {
                const bcrypt = require('bcryptjs');
                const salt = await bcrypt.genSalt(10);
                const hashedPwd = await bcrypt.hash('Attendace@123', salt);
                await client.query(
                    `INSERT INTO app_users (username, password_hash, plain_password, full_name, email, role_id, is_active)
                     VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
                    ['Attendance', hashedPwd, 'Attendace@123', 'Attendance Boy', 'attendance@smartschool.com', attRoleId]
                );
            }
        }

        // 14. Announcements module
        console.log("   → Checking announcements tables...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS announcements (
                announcement_id SERIAL PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                body TEXT NOT NULL,
                priority VARCHAR(20) NOT NULL DEFAULT 'normal',
                category VARCHAR(50) NOT NULL DEFAULT 'general',
                status VARCHAR(20) NOT NULL DEFAULT 'draft',
                show_as_popup BOOLEAN NOT NULL DEFAULT TRUE,
                show_as_notification BOOLEAN NOT NULL DEFAULT TRUE,
                allow_dismiss BOOLEAN NOT NULL DEFAULT TRUE,
                is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
                starts_at TIMESTAMP,
                ends_at TIMESTAMP,
                scheduled_at TIMESTAMP,
                published_at TIMESTAMP,
                cancelled_at TIMESTAMP,
                created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                created_by_role VARCHAR(80),
                updated_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_announcements_status ON announcements(status);
            CREATE INDEX IF NOT EXISTS idx_announcements_schedule ON announcements(status, scheduled_at);
            CREATE INDEX IF NOT EXISTS idx_announcements_window ON announcements(starts_at, ends_at);
            CREATE INDEX IF NOT EXISTS idx_announcements_creator ON announcements(created_by);
            CREATE INDEX IF NOT EXISTS idx_announcements_priority ON announcements(priority);

            CREATE TABLE IF NOT EXISTS announcement_targets (
                target_id SERIAL PRIMARY KEY,
                announcement_id INTEGER NOT NULL REFERENCES announcements(announcement_id) ON DELETE CASCADE,
                target_type VARCHAR(30) NOT NULL,
                role_id INTEGER REFERENCES app_roles(id) ON DELETE CASCADE,
                department_id INTEGER REFERENCES departments(department_id) ON DELETE CASCADE,
                class_id INTEGER REFERENCES classes(class_id) ON DELETE CASCADE,
                section_id INTEGER REFERENCES sections(section_id) ON DELETE CASCADE,
                student_id INTEGER REFERENCES students(student_id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_ann_targets_ann ON announcement_targets(announcement_id);
            CREATE INDEX IF NOT EXISTS idx_ann_targets_type ON announcement_targets(target_type);
            CREATE INDEX IF NOT EXISTS idx_ann_targets_class ON announcement_targets(class_id, section_id);
            CREATE INDEX IF NOT EXISTS idx_ann_targets_role ON announcement_targets(role_id);
            CREATE INDEX IF NOT EXISTS idx_ann_targets_dept ON announcement_targets(department_id);

            CREATE TABLE IF NOT EXISTS announcement_reads (
                id SERIAL PRIMARY KEY,
                announcement_id INTEGER NOT NULL REFERENCES announcements(announcement_id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
                popup_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
                popup_dismissed_at TIMESTAMP,
                acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
                acknowledged_at TIMESTAMP,
                first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (announcement_id, user_id)
            );
            CREATE INDEX IF NOT EXISTS idx_ann_reads_user ON announcement_reads(user_id, popup_dismissed);

            CREATE TABLE IF NOT EXISTS announcement_deliveries (
                id SERIAL PRIMARY KEY,
                announcement_id INTEGER NOT NULL REFERENCES announcements(announcement_id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
                student_id INTEGER REFERENCES students(student_id) ON DELETE CASCADE,
                family_id VARCHAR(50),
                notification_id INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
                delivered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_ann_deliv_ann ON announcement_deliveries(announcement_id);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_ann_deliv_user
                ON announcement_deliveries (announcement_id, user_id) WHERE user_id IS NOT NULL;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_ann_deliv_student
                ON announcement_deliveries (announcement_id, student_id) WHERE student_id IS NOT NULL AND user_id IS NULL;

            ALTER TABLE notifications ADD COLUMN IF NOT EXISTS announcement_id INTEGER REFERENCES announcements(announcement_id) ON DELETE SET NULL;
            CREATE INDEX IF NOT EXISTS idx_notifications_announcement ON notifications(announcement_id);

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'announcements.list', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'announcements.create', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'announcements.manage', TRUE, TRUE, TRUE
            FROM app_roles
            WHERE role_level >= 90 OR LOWER(role_name) LIKE '%admin%' OR LOWER(role_name) LIKE '%principal%'
            ON CONFLICT (role_id, module_name) DO NOTHING;
        `);

        console.log("   → Checking ID card settings...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS id_card_settings (
                card_type VARCHAR(20) PRIMARY KEY,
                design_key VARCHAR(50) NOT NULL DEFAULT 'emerald',
                valid_until DATE,
                layout_json JSONB NOT NULL DEFAULT '{"showPhoto":true,"cardsPerRow":2,"nameSize":"regular"}'::jsonb,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            INSERT INTO id_card_settings (card_type, design_key)
            VALUES ('student', 'emerald'), ('employee', 'executive')
            ON CONFLICT (card_type) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'students.id-cards', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions
            WHERE module_name IN ('students.details', 'students')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'hrm.id-cards', bool_or(can_read), bool_or(can_write), bool_or(can_delete)
            FROM role_permissions
            WHERE module_name IN ('hrm.employees', 'hrm')
            GROUP BY role_id
            ON CONFLICT (role_id, module_name) DO NOTHING;
        `);

        console.log("   → Checking Planning (papers & timetable) tables...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS planning_templates (
                template_id SERIAL PRIMARY KEY,
                name VARCHAR(160) NOT NULL,
                category VARCHAR(40) NOT NULL DEFAULT 'test',
                description TEXT,
                content_html TEXT NOT NULL DEFAULT '',
                is_default BOOLEAN DEFAULT FALSE,
                created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS planning_documents (
                document_id SERIAL PRIMARY KEY,
                title VARCHAR(240) NOT NULL,
                paper_type VARCHAR(40) NOT NULL DEFAULT 'test',
                academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
                class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
                section_id INTEGER REFERENCES sections(section_id) ON DELETE SET NULL,
                subject_id INTEGER REFERENCES subjects(subject_id) ON DELETE SET NULL,
                template_id INTEGER REFERENCES planning_templates(template_id) ON DELETE SET NULL,
                total_marks NUMERIC(8,1),
                duration_minutes INTEGER,
                content_html TEXT NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'draft',
                current_step VARCHAR(30),
                reject_reason TEXT,
                created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                submitted_at TIMESTAMP,
                published_at TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS planning_document_reviews (
                review_id SERIAL PRIMARY KEY,
                document_id INTEGER NOT NULL REFERENCES planning_documents(document_id) ON DELETE CASCADE,
                action VARCHAR(20) NOT NULL,
                step VARCHAR(30),
                comment TEXT,
                actor_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS planning_timetables (
                timetable_id SERIAL PRIMARY KEY,
                name VARCHAR(160) NOT NULL,
                academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
                class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
                section_id INTEGER REFERENCES sections(section_id) ON DELETE SET NULL,
                days JSONB NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri","Sat"]'::jsonb,
                periods JSONB NOT NULL DEFAULT '[]'::jsonb,
                slots JSONB NOT NULL DEFAULT '[]'::jsonb,
                status VARCHAR(20) NOT NULL DEFAULT 'draft',
                created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_planning_docs_status ON planning_documents(status, current_step);
            CREATE INDEX IF NOT EXISTS idx_planning_docs_class ON planning_documents(class_id, section_id);
            CREATE INDEX IF NOT EXISTS idx_planning_tt_class ON planning_timetables(class_id, section_id, academic_year_id);
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS published_at TIMESTAMP;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS reject_reason TEXT;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS current_step VARCHAR(30);
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_with_students BOOLEAN DEFAULT FALSE;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_scope VARCHAR(20);
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_class_id INTEGER;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_section_id INTEGER;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS student_visible_at TIMESTAMP;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS student_notified_at TIMESTAMP;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS share_with_staff BOOLEAN DEFAULT FALSE;
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS staff_scope VARCHAR(20);
            ALTER TABLE planning_documents ADD COLUMN IF NOT EXISTS staff_notified_at TIMESTAMP;
            CREATE TABLE IF NOT EXISTS planning_document_staff (
                document_id INTEGER NOT NULL REFERENCES planning_documents(document_id) ON DELETE CASCADE,
                employee_id INTEGER NOT NULL REFERENCES employees(employee_id) ON DELETE CASCADE,
                PRIMARY KEY (document_id, employee_id)
            );

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Class Test Paper', 'test', 'Standard class test with header, instructions and answer lines',
                   '<h1 style="text-align:center">CLASS TEST</h1><p style="text-align:center"><strong>Subject:</strong> ____________ &nbsp; <strong>Class:</strong> ____________ &nbsp; <strong>Time:</strong> 40 min &nbsp; <strong>Marks:</strong> 20</p><hr/><p><strong>Name:</strong> ______________________ &nbsp; <strong>Roll No:</strong> ________</p><p><em>Instructions: Attempt all questions. Write neatly.</em></p><h3>Q1. (5 marks)</h3><p>____________________________________________________________</p><p>____________________________________________________________</p><h3>Q2. (5 marks)</h3><p>____________________________________________________________</p><h3>Q3. (10 marks)</h3><p>____________________________________________________________</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Class Test Paper');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Mid-Term Examination', 'exam', 'Formal mid-term exam paper layout',
                   '<h1 style="text-align:center">MID-TERM EXAMINATION</h1><p style="text-align:center">Academic Year ____________</p><p style="text-align:center"><strong>Subject:</strong> ____________ &nbsp; <strong>Class / Section:</strong> ____________</p><p style="text-align:center"><strong>Time allowed:</strong> 2 hours &nbsp; <strong>Total marks:</strong> 50</p><hr/><p><strong>Student name:</strong> ________________ &nbsp; <strong>Admission no:</strong> ________</p><p><strong>Instructions</strong></p><ol><li>Attempt all questions.</li><li>Marks are indicated against each question.</li><li>Mobile phones are not allowed.</li></ol><h3>Section A Short questions (20)</h3><p>1. ________________________________________________</p><p>2. ________________________________________________</p><h3>Section B Long questions (30)</h3><p>3. ________________________________________________</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Mid-Term Examination');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'School Notice', 'notice', 'Circular / notice for staff or students',
                   '<h1 style="text-align:center">SCHOOL NOTICE</h1><p style="text-align:center">Date: ____________ &nbsp; Notice No: ____________</p><hr/><p>It is hereby notified that:</p><p>________________________________________________________________</p><p>________________________________________________________________</p><p>&nbsp;</p><p>All concerned are requested to note and comply.</p><p>&nbsp;</p><p style="text-align:right">_________________________<br/>Principal / Coordinator</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'School Notice');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Worksheet', 'worksheet', 'Practice worksheet with exercises',
                   '<h1 style="text-align:center">WORKSHEET</h1><p style="text-align:center"><strong>Subject:</strong> ____________ &nbsp; <strong>Topic:</strong> ____________ &nbsp; <strong>Class:</strong> ____________</p><hr/><p><strong>Name:</strong> ________________ &nbsp; <strong>Date:</strong> ________</p><h3>Fill in the blanks</h3><p>1. ____________________</p><p>2. ____________________</p><h3>Short answers</h3><p>3. ____________________</p><h3>Activity</h3><p>4. ____________________</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Worksheet');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Official Circular', 'circular', 'Administration circular for staff and students',
                   '<h1 style="text-align:center">CIRCULAR</h1><p style="text-align:center">Circular No: ____________ &nbsp; Date: ____________</p><hr/><p><strong>To:</strong> All Staff / Students / Parents</p><p><strong>Subject:</strong> ________________________________</p><p>This is to inform all concerned that:</p><p>________________________________________________________________</p><p>________________________________________________________________</p><p>Kindly comply accordingly.</p><p>&nbsp;</p><p style="text-align:right">_________________________<br/>Principal</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Official Circular');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Parent Notification', 'notice', 'Letter / notification to parents',
                   '<h1 style="text-align:center">PARENT NOTIFICATION</h1><p>Date: ____________</p><p>Dear Parent / Guardian,</p><p>This is to inform you regarding your child ________________________ of Class ________ Section ________.</p><p>________________________________________________________________</p><p>________________________________________________________________</p><p>Your cooperation is requested.</p><p>&nbsp;</p><p>Regards,</p><p>_________________________<br/>Class Teacher / Coordinator</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Parent Notification');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Staff Notification', 'notice', 'Internal staff notification',
                   '<h1 style="text-align:center">STAFF NOTIFICATION</h1><p style="text-align:center">Date: ____________ &nbsp; Ref: ____________</p><hr/><p><strong>For:</strong> All teaching / non-teaching staff</p><p>Please note the following:</p><p>________________________________________________________________</p><p>________________________________________________________________</p><p>&nbsp;</p><p style="text-align:right">_________________________<br/>Vice Principal / Admin</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Staff Notification');

            INSERT INTO planning_templates (name, category, description, content_html, is_default)
            SELECT 'Final Term Examination', 'exam', 'Final term exam paper layout',
                   '<h1 style="text-align:center">FINAL TERM EXAMINATION</h1><p style="text-align:center">Academic Year ____________</p><p style="text-align:center"><strong>Subject:</strong> ____________ &nbsp; <strong>Class / Section:</strong> ____________</p><p style="text-align:center"><strong>Time allowed:</strong> 3 hours &nbsp; <strong>Total marks:</strong> 100</p><hr/><p><strong>Student name:</strong> ________________ &nbsp; <strong>Roll no:</strong> ________</p><p><strong>Instructions</strong></p><ol><li>Attempt all questions.</li><li>Marks are given against each question.</li><li>Neat work will be given extra credit.</li></ol><h3>Section A (20)</h3><p>Q1. ________________________________</p><h3>Section B (40)</h3><p>Q2. ________________________________</p><h3>Section C (40)</h3><p>Q3. ________________________________</p>',
                   TRUE
            WHERE NOT EXISTS (SELECT 1 FROM planning_templates WHERE name = 'Final Term Examination');

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.papers', TRUE, TRUE, TRUE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.templates', TRUE, TRUE, TRUE
            FROM app_roles
            WHERE role_level >= 75 OR LOWER(role_name) LIKE '%admin%' OR LOWER(role_name) LIKE '%principal%' OR LOWER(role_name) LIKE '%coordinator%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.approvals', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE role_level >= 75 OR LOWER(role_name) LIKE '%admin%' OR LOWER(role_name) LIKE '%principal%' OR LOWER(role_name) LIKE '%coordinator%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.print', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.timetable', TRUE, TRUE, TRUE
            FROM app_roles
            WHERE role_level >= 75 OR LOWER(role_name) LIKE '%admin%' OR LOWER(role_name) LIKE '%principal%' OR LOWER(role_name) LIKE '%coordinator%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.timetable-view', TRUE, FALSE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'planning.timetable-print', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;
        `);

        console.log("   → Checking live class tables...");
        await client.query(`
            CREATE TABLE IF NOT EXISTS live_class_settings (
                id INTEGER PRIMARY KEY DEFAULT 1,
                client_id TEXT,
                client_secret TEXT,
                calendar_api_enabled BOOLEAN DEFAULT FALSE,
                refresh_token TEXT,
                access_token TEXT,
                token_expiry TIMESTAMP,
                google_email TEXT,
                updated_by INTEGER,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            INSERT INTO live_class_settings (id) SELECT 1
            WHERE NOT EXISTS (SELECT 1 FROM live_class_settings WHERE id = 1);

            CREATE TABLE IF NOT EXISTS live_classes (
                session_id SERIAL PRIMARY KEY,
                title VARCHAR(240) NOT NULL,
                class_id INTEGER REFERENCES classes(class_id) ON DELETE SET NULL,
                section_id INTEGER REFERENCES sections(section_id) ON DELETE SET NULL,
                subject_id INTEGER REFERENCES subjects(subject_id) ON DELETE SET NULL,
                teacher_employee_id INTEGER REFERENCES employees(employee_id) ON DELETE SET NULL,
                created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
                launch_mode VARCHAR(20) NOT NULL DEFAULT 'immediate',
                status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
                start_at TIMESTAMP NOT NULL,
                end_at TIMESTAMP,
                duration_minutes INTEGER DEFAULT 40,
                meet_url TEXT,
                google_event_id TEXT,
                closing_remarks TEXT,
                syllabus_covered TEXT,
                class_strength INTEGER,
                attended_count INTEGER,
                ended_at TIMESTAMP,
                cancelled_at TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_live_classes_start ON live_classes(start_at DESC);
            CREATE INDEX IF NOT EXISTS idx_live_classes_teacher ON live_classes(teacher_employee_id, start_at DESC);
            CREATE INDEX IF NOT EXISTS idx_live_classes_status ON live_classes(status);

            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_client_id TEXT;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_client_secret TEXT;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_refresh_token TEXT;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_access_token TEXT;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_token_expiry TIMESTAMP;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_email TEXT;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_teacher_credential BOOLEAN DEFAULT FALSE;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_staff_client VARCHAR(20) DEFAULT 'web';
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_student_client VARCHAR(20) DEFAULT 'web';
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_parent_live BOOLEAN DEFAULT FALSE;
            ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS provider VARCHAR(20) DEFAULT 'google';
            ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS zoom_meeting_id TEXT;
            ALTER TABLE live_classes ADD COLUMN IF NOT EXISTS host_url TEXT;
            ALTER TABLE live_class_settings ADD COLUMN IF NOT EXISTS zoom_scopes TEXT;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'live.classes', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'live.create', TRUE, TRUE, FALSE
            FROM app_roles
            WHERE LOWER(COALESCE(dashboard_access, '')) <> 'student'
              AND LOWER(role_name) NOT LIKE '%student%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT id, 'live.settings', TRUE, TRUE, TRUE
            FROM app_roles
            WHERE role_level >= 75 OR LOWER(role_name) LIKE '%admin%' OR LOWER(role_name) LIKE '%principal%' OR LOWER(role_name) LIKE '%coordinator%'
            ON CONFLICT (role_id, module_name) DO NOTHING;

            INSERT INTO role_permissions (role_id, module_name, can_read, can_write, can_delete)
            SELECT role_id, 'reports.defaulters', can_read, can_write, can_delete
            FROM role_permissions
            WHERE module_name = 'reports.family-fee'
            ON CONFLICT (role_id, module_name) DO NOTHING;
        `);

        const { syncAllSequences } = require('./utils/sequenceSync');
        await syncAllSequences(client);

        await client.query('COMMIT');
        console.log("✅ All essential migrations completed successfully!");
    } catch (err) {
        await client.query('ROLLBACK');
        console.error("❌ Migration failed:", err.message);
        // We don't exit process here because we want the server to try and start anyway
    } finally {
        client.release();
    }
}

module.exports = { runEssentialMigrations };
